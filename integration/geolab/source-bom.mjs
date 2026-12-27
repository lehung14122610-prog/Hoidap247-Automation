// Source/build inventory only. Never merge this with the manual ZIP's file BOM.
// The input is the two reviewed npm lockfiles. No installs, fetching or scripts.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { digest, outputPath, report } from './kit-integrity.mjs';
import { legacyLicense, notice } from './license-evidence.mjs';
import { summarize } from './dependency-report.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const prop = (name, value) => ({ name: 'geolab:' + name, value: String(value) });
const pkg = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i;
const reviewed = new Set(['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'ISC', '0BSD',
    'BlueOak-1.0.0', 'CC0-1.0', 'LGPL-3.0-or-later', 'MIT OR Apache-2.0',
    'Apache-2.0 AND LGPL-3.0-or-later', 'Apache-2.0 AND LGPL-3.0-or-later AND MIT']);
const id = (group, location = '') => 'source:' + group + (location ? '/' + location : '');

export function resolveDependency(packages, scope, name) {
    if (!pkg.test(name)) throw Error('Invalid package name');
    // Resolve an installed dependency using npm's closest ancestor node_modules.
    for (;;) {
        const path = (scope ? scope + '/' : '') + 'node_modules/' + name;
        if (Object.hasOwn(packages, path)) return path;
        if (!scope) return null;
        const split = scope.lastIndexOf('/node_modules/');
        scope = split < 0 ? '' : scope.slice(0, split);
    }
}

function dependencyRefs(packages, group, location, dep) {
    const names = { ...dep.dependencies, ...dep.optionalDependencies, ...dep.peerDependencies,
        ...(!location && dep.devDependencies) };
    const refs = [], omitted = [];
    for (const name of Object.keys(names).sort()) {
        const target = resolveDependency(packages, location, name);
        if (target) refs.push(id(group, target));
        else if (Object.hasOwn(dep.optionalDependencies ?? {}, name) ||
            (dep.peerDependenciesMeta?.[name]?.optional === true && !Object.hasOwn(dep.dependencies ?? {}, name))) {
            omitted.push(name);
        } else throw Error('Missing required dependency for ' + id(group, location));
    }
    return { refs: [...new Set(refs)].sort(), omitted };
}

function component(group, location, dep, text) {
    const name = location.split('node_modules/').at(-1);
    if (!pkg.test(name) || !/^\d+\.\d+\.\d+(?:[-+][0-9a-z.+-]+)?$/i.test(dep.version) ||
        (dep.name && dep.name !== name)) throw Error('Unreviewed package identity');
    const licenseRecord = legacyLicense(group, location, dep, text);
    const expression = dep.license || licenseRecord?.license;
    if (!reviewed.has(expression)) throw Error('Missing or unreviewed license declaration for ' + name);
    const details = [prop('scope', group), prop('lock-location', location), prop('dev', dep.dev === true),
        prop('optional', dep.optional === true), prop('install-script', dep.hasInstallScript === true),
        prop('license-evidence', licenseRecord ? 'verified upstream licenses[0].type and LICENSE' : 'npm lock declaration')];
    if (licenseRecord) {
        details.push(prop('license-sha256', licenseRecord.noticeSha256));
        details.push(prop('package-json-sha256', licenseRecord.packageSha256));
    }
    return {
        type: 'library', 'bom-ref': id(group, location), name, version: dep.version,
        purl: 'pkg:npm/' + name.replace(/^@/, '%40') + '@' + dep.version,
        hashes: [{ alg: 'SHA-512', content: Buffer.from(dep.integrity.slice(7), 'base64').toString('hex') }],
        licenses: [{ expression }], properties: details,
        ...(licenseRecord ? { copyright: licenseRecord.copyright } : {}),
    };
}

export async function sourceBill() {
    const text = await notice();
    const rootId = 'geolab:source-inputs';
    const groups = ['extension', 'server'];
    const components = [], dependencies = [{ ref: rootId, dependsOn: groups.map(group => id(group)) }];
    for (const group of groups) {
        const load = name => readFile(resolve(root, group, name), 'utf8');
        const manifest = JSON.parse(await load('package.json'));
        const raw = (await load('package-lock.json')).replaceAll('\r\n', '\n');
        const lock = JSON.parse(raw);
        const meta = summarize(manifest, lock);
        if (meta.nonstandardSource.length || meta.missingSha512.length ||
            Object.values(meta.direct).some(x => x.range === 'REVIEW_RANGE')) throw Error('Review sources before generating an inventory.');
        for (const location of Object.keys(lock.packages).sort(compare)) {
            const dep = lock.packages[location];
            const data = location ? component(group, location, dep, text) : {
                type: 'application', name: group, 'bom-ref': id(group),
                properties: [prop('lock-sha256-lf', digest(Buffer.from(raw))),
                    prop('manifest-license', manifest.license || 'NOASSERTION')],
            };
            const { refs, omitted } = dependencyRefs(lock.packages, group, location, dep);
            if (omitted.length) data.properties.push(prop('optional-not-locked', omitted.join(',')));
            components.push(data);
            dependencies.push({ ref: data['bom-ref'], dependsOn: refs });
        }
    }
    const graph = new Map(dependencies.map(({ ref, dependsOn }) => [ref, dependsOn]));
    const todo = [rootId], seen = new Set();
    while (todo.length) {
        const node = todo.pop();
        if (seen.has(node)) continue;
        if (!graph.has(node)) throw Error('Dangling BOM reference');
        seen.add(node);
        todo.push(...graph.get(node));
    }
    if (seen.size !== graph.size || graph.size !== dependencies.length) throw Error('Unreachable or duplicate lock entries');
    return {
        bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
        metadata: { component: { type: 'application', name: 'GeoLab project build inputs', 'bom-ref': rootId,
            properties: [
                prop('scope', 'npm lock locations for extension and Worker, including optional platform variants'),
                prop('exclusions', 'Installed-state inventory, source code, remote services and manual ZIP payload'),
                prop('assurance', 'Declared metadata only. No legal, vulnerability or release clearance.'),
            ] } },
        components, dependencies,
    };
}

async function main(args) {
    if (args.length !== 2 || args[0] !== '--out' || !args[1].endsWith('.cdx.json')) {
        throw Error('Usage: node integration/geolab/source-bom.mjs --out <new-file.cdx.json>');
    }
    const path = await outputPath(root, args[1]);
    const bill = await sourceBill();
    const bytes = Buffer.from(JSON.stringify(bill, null, 2) + '\n');
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ locations: bill.components.filter(v => v.type === 'library').length,
        applications: 2, bytes: bytes.length, sha256: digest(bytes) }));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main(process.argv.slice(2)).catch(report);
}
