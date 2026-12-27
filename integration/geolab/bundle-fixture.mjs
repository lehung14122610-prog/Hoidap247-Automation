// Staging fixtures only. Build a closed source tree instead of resolving the
// real provider, identity, storage or administration modules in this checkout.
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, copyFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stubs } from './worker-fixture.mjs';
import { siteModules } from './site-modules.mjs';
import { editorFiles } from '../../geometry-lab-v2/serve.mjs';
import { catalog } from '../../geometry-lab-v2/catalog.mjs';
import { extraCases } from './cases.mjs';
import { precisionCases } from './precision-cases.mjs';

const root = new URL('../../', import.meta.url);

async function copyFixtures(dir) {
    for (const sub of ['geometry-lab-v2', 'server/src/lib', 'site'])
        await mkdir(join(dir, sub), { recursive: true });
    const files = [
        'server/src/worker.js', 'server/src/router.js', 'server/src/lib/http.js',
        'server/src/lib/geolab-manual.js', 'server/src/lib/geolab-policy.js',
        ...editorFiles.filter(name => name.endsWith('.mjs')).map(name => 'geometry-lab-v2/' + name),
    ];
    for (const file of files) await copyFile(new URL(file, root), join(dir, file));
    const router = await readFile(join(dir, 'server/src/router.js'), 'utf8');
    for (const [specifier, code] of Object.entries(stubs)) {
        const name = specifier.slice(2);
        if (!/^(?:lib\/)?[a-z-]+\.js$/.test(name)) throw Error('Unexpected fixture import');
        const path = join(dir, 'server/src', name === 'constants.js' ? 'lib' : '', name);
        let content = code;
        // The real router registers unrelated routes too. Give each referenced
        // namespace export a throwing stub so a missing import is never silent.
        const ns = /^(admin|user|blog)-service\.js$/.exec(name)?.[1];
        if (ns) {
            const referenced = new Set(Array.from(router.matchAll(/\b(admin|user|blog)\.(\w+)/g))
                .filter(match => match[1] === ns).map(match => match[2]));
            for (const key of referenced) {
                if (ns === 'admin' && ['listCollection', 'deleteDocument'].includes(key)) continue;
                content += '\nexport function ' + key + '() { throw Error("Unrelated fixture handler"); }';
            }
        }
        await writeFile(path, content, { flag: 'wx' });
    }
    for (const [name, content] of await siteModules()) {
        if (!/^\/[\w-]+\.mjs$/.test(name)) throw Error('Unexpected site import');
        await writeFile(join(dir, 'site', name.slice(1)), content, { flag: 'wx' });
    }
}

function bundle(esbuild, dir, entry, output) {
    execFileSync(esbuild, [entry, '--bundle', '--platform=browser', '--format=esm', '--target=es2022',
        '--log-level=warning', '--log-override:import-is-undefined=error', '--outfile=' + output], {
        cwd: dir, stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000,
    });
}

async function testRuntime(dir, binary) {
    const samples = [...Object.values(catalog).flatMap(group => group.samples), ...extraCases, ...precisionCases];
    const errors = JSON.parse(await readFile(new URL('./weak-inputs.json', import.meta.url)));
    const cases = { valid: samples.map(item => item.spec), errors };
    if (cases.valid.length !== 102 || cases.errors.length !== 32) throw Error('Unexpected case count');
    await writeFile(join(dir, 'cases.json'), JSON.stringify(cases));
    for (const file of ['workerd-entry.mjs', 'staging.capnp'])
        await copyFile(new URL(file, import.meta.url), join(dir, file));
    execFileSync(resolve(binary), ['test', 'staging.capnp'], {
        cwd: dir, env: { ...process.env, PWD: dir }, stdio: ['ignore', 'inherit', 'inherit'], timeout: 90000,
    });
}

// Outputs are read into memory and discarded with the temporary tree. They
// contain test-only roles. Never use these files as a deployable build.
export async function bundleFixtures(esbuild, runtime) {
    if (!esbuild) throw Error('Provide the path to a local esbuild executable');
    const dir = await mkdtemp(join(tmpdir(), 'geolab-stage-'));
    try {
        await copyFixtures(dir);
        bundle(resolve(esbuild), dir, 'server/src/worker.js', 'worker.mjs');
        bundle(resolve(esbuild), dir, 'site/site-demo.mjs', 'staff.mjs');
        const workerPath = join(dir, 'worker.mjs');
        const worker = (await import(pathToFileURL(workerPath))).default;
        const site = await readFile(join(dir, 'staff.mjs'), 'utf8');
        const workerCode = await readFile(workerPath, 'utf8');
        if (typeof worker?.fetch !== 'function' || !site.includes('geoManualCheck') ||
            !workerCode.includes('X-Fixture-Role') || !workerCode.includes('/api/v2/admin/geometry/validate') ||
            /\b(?:eval|Function|import)\s*\(/.test(workerCode)) throw Error('Unexpected Worker or site build');
        if (runtime) await testRuntime(dir, runtime);
        return { worker, site, workerBytes: Buffer.byteLength(workerCode) };
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const { worker, site, workerBytes } = await bundleFixtures(process.argv[2], process.argv[3]);
    const response = await worker.fetch(new Request('https://staging.invalid/api/v2/admin/geometry/validate', {
        method: 'POST', headers: { 'X-Fixture-Role': 'contributor', 'Content-Type': 'application/json' },
        body: '{"version":1,"template":{"kind":"square","side":4}}',
    }), {}, {});
    if (response.status !== 200 || (await response.json()).points !== 4) throw Error('Bundled Worker failed');
    console.log('PASS staged Worker', workerBytes, 'bytes, staff site', Buffer.byteLength(site), 'bytes, square validated');
}
