// Offline source inventory, deliberately separate from the manual payload SBOM.
// Read manifests as data. Do not install, execute or resolve dependency code.
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { digest } from './kit-integrity.mjs';
import { legacyLicense, notice } from './license-evidence.mjs';

const root = new URL('../../', import.meta.url);
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const stable = obj => Object.fromEntries(Object.keys(obj).sort().map(key => [key, obj[key]]));
const declared = obj => stable(Object.assign({}, ...dependencyFields.map(field => obj[field] ?? {})));
const read = async name => JSON.parse(await readFile(new URL(name, root), 'utf8'));
const canonical = obj => JSON.stringify(obj, Object.keys(obj).sort());
const versionRange = value => typeof value === 'string' && /^[~^]?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(value)
    ? value : 'REVIEW_RANGE';
const showDeclared = manifest => Object.fromEntries(Object.entries(declared(manifest))
    .map(([name, range]) => [name, versionRange(range)]));

export function summarize(manifest, lock) {
    if (![2, 3].includes(lock.lockfileVersion) || !lock.packages?.['']) throw Error('Missing npm lock root');
    for (const field of dependencyFields) {
        if (canonical(lock.packages[''][field] ?? {}) !== canonical(manifest[field] ?? {}))
            throw Error('Manifest and lock differ in ' + field);
    }
    const packages = Object.entries(lock.packages).filter(([location]) => location);
    const licenses = new Map(), versions = new Set();
    const unclassified = [], badIntegrity = [], otherSource = [];
    let dev = 0;
    for (const [path, item] of packages) {
        const name = path.split('node_modules/').at(-1);
        const id = name + '@' + item.version;
        versions.add(id);
        if (item.dev === true) dev++;
        const license = typeof item.license === 'string' && item.license.trim() ? item.license : 'NOASSERTION';
        licenses.set(license, (licenses.get(license) ?? 0) + 1);
        if (license === 'NOASSERTION') unclassified.push(id);
        if (!/^sha512-[a-zA-Z0-9+/]{86}==$/.test(item.integrity ?? '')) badIntegrity.push(id);
        // Do not print registry URLs. They can include private credentials.
        let standard = false;
        try {
            const url = new URL(item.resolved);
            standard = url.origin === 'https://registry.npmjs.org' &&
                !url.username && !url.password && !url.search && !url.hash;
        } catch { /* not a registry tarball */ }
        if (!standard) otherSource.push(id);
    }
    const direct = {};
    for (const [name, range] of Object.entries(showDeclared(manifest))) {
        const locked = lock.packages['node_modules/' + name];
        if (!locked?.version) throw Error('Missing direct dependency');
        direct[name] = { range, version: locked.version, license: locked.license ?? 'NOASSERTION' };
    }
    return {
        format: lock.lockfileVersion, direct, locations: packages.length, uniqueNameVersion: versions.size,
        devOnlyLocations: dev, licenses: stable(Object.fromEntries(licenses)), missingLicense: unclassified.sort(),
        missingSha512: badIntegrity.sort(), nonstandardSource: otherSource.sort(),
    };
}

async function audit(dir) {
    const manifest = await read(dir + '/package.json');
    const out = { declared: showDeclared(manifest), manifestLicense: manifest.license ?? 'NOASSERTION', lock: null };
    let bytes;
    try { bytes = await readFile(new URL(dir + '/package-lock.json', root)); }
    catch (e) {
        if (e.code === 'ENOENT') return out;
        throw e;
    }
    const lock = JSON.parse(bytes);
    out.lock = { sha256: digest(bytes), ...summarize(manifest, lock) };
    // Surface evidence alongside the original npm fields. A raw lock gap is
    // still a gap for --strict, even after the upstream license is identified.
    if (dir === 'extension') {
        const name = 'node_modules/prelude-ls';
        const evidence = legacyLicense(dir, name, lock.packages[name], await notice());
        out.reviewedUpstream = evidence ? [{
            name: evidence.name, version: evidence.version, license: evidence.license,
            copyright: evidence.copyright, tarSha256: evidence.tarSha256, noticeSha256: evidence.noticeSha256,
        }] : [];
    }
    return out;
}

export async function report() {
    const result = {
        scope: 'Source declarations only. No installation, registry call, vulnerability or legal clearance.',
        extension: await audit('extension'), server: await audit('server'),
    };
    const issues = [];
    for (const group of ['extension', 'server']) {
        const { lock, manifestLicense } = result[group];
        if (Object.values(result[group].declared).includes('REVIEW_RANGE')) issues.push(group + ': review dependency source');
        if (manifestLicense === 'NOASSERTION') issues.push(group + ': manifest license not declared');
        if (!lock) issues.push(group + ': no package-lock.json in checkout');
        else for (const key of ['missingLicense', 'missingSha512', 'nonstandardSource']) {
            if (lock[key].length) issues.push(group + ': ' + key);
        }
    }
    return { ...result, issues };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== '--strict')) {
        throw Error('Usage: node ' + fileURLToPath(import.meta.url) + ' [--strict]');
    }
    const info = await report();
    console.log(JSON.stringify(info, null, 2));
    if (args.length && info.issues.length) process.exitCode = 78;
}
