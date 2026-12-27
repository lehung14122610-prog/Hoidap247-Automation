// Node-only, internal test entry. The toolchain comes from a clean npm ci,
// with install scripts off and platform packages included. No deploy command.
import { execFileSync } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const server = resolve(here, '../../server');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const toolNames = ['esbuild', 'workerd', 'wrangler'];

export function platformPackages(os = process.platform, arch = process.arch) {
    if (!['linux', 'darwin', 'win32'].includes(os) || !['x64', 'arm64'].includes(arch) ||
        (os === 'win32' && arch !== 'x64')) throw Error('Chưa xác nhận nền tảng này cho staging.');
    const win = os === 'win32';
    return [
        ['esbuild', '@esbuild/' + os + '-' + arch, win ? 'esbuild.exe' : 'bin/esbuild'],
        ['workerd', '@cloudflare/workerd-' + (win ? 'windows' : os) + '-' + (arch === 'x64' ? '64' : arch),
            win ? 'bin/workerd.exe' : 'bin/workerd'],
    ];
}

export function checkVersions(manifest, lock, targets = platformPackages()) {
    if (lock.lockfileVersion !== 3 || !lock.packages?.[''] || lock.packages[''].name !== manifest.name ||
        lock.packages[''].version !== manifest.version) throw Error('Cần đúng server/package-lock.json.');
    for (const [key, dep] of Object.entries(lock.packages)) {
        if (!key) continue;
        if (dep.dev !== true || !/^https:\/\/registry\.npmjs\.org\/(?:@[\w.-]+\/)?[\w.-]+\/-\/[\w.-]+\.tgz$/.test(dep.resolved) ||
            !/^sha512-[a-zA-Z0-9+/]{86}==$/.test(dep.integrity)) {
            throw Error('Cần duyệt lại nguồn, phạm vi hoặc checksum của dependency staging.');
        }
    }
    const versions = {};
    for (const name of toolNames) {
        const version = manifest.devDependencies?.[name];
        if (!/^\d+\.\d+\.\d+$/.test(version) || lock.packages[''].devDependencies?.[name] !== version ||
            lock.packages['node_modules/' + name]?.version !== version) throw Error('Sai bản ghim ' + name);
        versions[name] = version;
    }
    for (const [name, platform] of targets) {
        const binary = lock.packages['node_modules/' + platform];
        const wrapper = lock.packages['node_modules/' + name];
        if (binary?.version !== versions[name] || wrapper.optionalDependencies?.[platform] !== versions[name]) {
            throw Error('Sai bản nhị phân ' + name);
        }
    }
    return versions;
}

export function checkDates(config, fixture, runtime) {
    const date = /^\s*compatibility_date\s*=\s*"(\d{4}-\d{2}-\d{2})"/m.exec(config)?.[1];
    const staged = /\bcompatibilityDate\s*=\s*"(\d{4}-\d{2}-\d{2})"/.exec(fixture)?.[1];
    const match = /^1\.(\d{4})(\d{2})(\d{2})\.\d+$/.exec(runtime);
    if (!date || date !== staged || !match || match.slice(1).join('-') < date) {
        throw Error('Ngày của Worker, fixture và workerd không tương thích. Không hạ ngày để vượt kiểm tra.');
    }
    if (!/\bglobalOutbound\s*=\s*"offline"/.test(fixture) ||
        !/name\s*=\s*"offline"\s*,\s*network\s*=\s*\(\s*allow\s*=\s*\[\s*\]\s*\)/.test(fixture)) {
        throw Error('Fixture staging phải tắt kết nối ra ngoài.');
    }
    return date;
}

export function fixtureEnv(env) {
    // In particular, do not send the parent shell's Firebase, Cloudflare,
    // proxy, API or NODE_OPTIONS values to the isolated builder and runtime.
    const allowed = new Set(['TMPDIR','TEMP','TMP','SYSTEMROOT','WINDIR','LANG','LC_ALL','TZ']);
    return Object.fromEntries(Object.entries(env).filter(([name]) => allowed.has(name.toUpperCase())));
}

async function checkedFile(base, name) {
    const file = join(base, name);
    const resolved = await realpath(file);
    const rel = relative(base, resolved);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) ||
        relative(file, resolved) !== '' || !(await lstat(file)).isFile()) throw Error('Sai vị trí công cụ staging.');
    return resolved;
}

export async function localTools() {
    const targets = platformPackages();
    const versions = checkVersions(await json(join(server, 'package.json')), await json(join(server, 'package-lock.json')), targets);
    const date = checkDates(await readFile(join(server, 'wrangler.toml'), 'utf8'),
        await readFile(join(here, 'staging.capnp'), 'utf8'), versions.workerd);
    const dir = await realpath(server);
    const bin = {};
    const entries = [...toolNames.map(name => [name, name]), ...targets];
    for (const [name, packageName, path] of entries) {
        const root = join('node_modules', packageName);
        const installed = await json(await checkedFile(dir, join(root, 'package.json')));
        if (installed.name !== packageName || installed.version !== versions[name]) throw Error('Cần chạy lại npm ci cho staging.');
        if (path) bin[name] = await checkedFile(dir, join(root, path));
    }
    return { versions, date, bin };
}

async function main() {
    if (process.argv.length !== 2 || process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
        throw Error('Chỉ chạy lệnh test:geolab:staging trong môi trường thử.');
    }
    const { versions, date, bin } = await localTools();
    const env = fixtureEnv(process.env);
    const opts = { env, cwd: here, windowsHide: true, timeout: 15000, encoding: 'utf8' };
    const esbuild = execFileSync(bin.esbuild, ['--version'], opts).trim();
    const runtime = execFileSync(bin.workerd, ['--version'], opts).trim().split(/\r?\n/)[0];
    const expected = versions.workerd.split('.')[1].replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (esbuild !== versions.esbuild || runtime !== 'workerd ' + expected) throw Error('Sai phiên bản công cụ staging.');
    console.log('PASS pinned tools', JSON.stringify(versions), 'compatibility', date);
    execFileSync(process.execPath, [join(here, 'bundle-fixture.mjs'), bin.esbuild, bin.workerd],
        { ...opts, stdio: ['ignore','inherit','inherit'], timeout: 150000 });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main().catch(error => {
        const message = error.code === 'ENOENT' ? 'Thiếu tệp. Chạy npm ci --include=dev --include=optional --ignore-scripts trong server.' :
            error.status != null ? 'Không chạy được bộ kiểm thử staging. Xem lỗi ngay bên trên.' : error.message;
        console.error('GeoLab staging · ' + message);
        process.exitCode = 1;
    });
}
