import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { legacyLicense, notice, verifyEvidence } from './license-evidence.mjs';
import { sourceBill, resolveDependency } from './source-bom.mjs';
import { report } from './dependency-report.mjs';

const from = async name => JSON.parse(await readFile(new URL('../../' + name + '/package-lock.json', import.meta.url)));
const group = 'extension', key = 'node_modules/prelude-ls';
const locked = (await from(group)).packages[key];
const text = await notice();

test('The legacy MIT record applies only to the exact upstream bytes and lock location', () => {
    const proof = legacyLicense(group, key, locked, text);
    assert.equal(proof.license, 'MIT');
    assert.equal(proof.copyright, 'Copyright (c) George Zahariev');
    for (const overrides of [
        { version: '1.1.3' }, { integrity: '' }, { resolved: 'https://fixture.invalid/' }, { license: 'other' },
    ]) assert.equal(legacyLicense(group, key, { ...locked, ...overrides }, text), null);
    assert.equal(legacyLicense('server', key, locked, text), null);
    assert.equal(legacyLicense(group, key + '-other', locked, text), null);
    assert.equal(legacyLicense(group, key, locked, text + 'changed'), null);
    assert.throws(() => verifyEvidence(proof, Buffer.from('{}'), Buffer.from(text)));
});

test('An upstream declaration does not silently change project ownership or the strict raw metadata gate', async () => {
    const data = await report();
    assert.deepEqual(data.extension.lock.missingLicense, ['prelude-ls@1.1.2']);
    assert.equal(data.extension.reviewedUpstream[0].license, 'MIT');
    assert.ok(data.issues.includes('extension: missingLicense'));
    const manifest = JSON.parse(await readFile(new URL('../../extension/package.json', import.meta.url)));
    assert.equal(data.extension.manifestLicense, manifest.license ?? 'NOASSERTION');
    if (!manifest.license) assert.ok(data.issues.includes('extension: manifest license not declared'));
    assert.ok(!data.issues.some(v => v.startsWith('server:')));
});

test('Nearest installed npm dependency wins, missing targets and invalid input stay explicit', () => {
    const scopes = { 'node_modules/a/node_modules/x': {}, 'node_modules/x': {} };
    assert.equal(resolveDependency(scopes, 'node_modules/a/node_modules/b', 'x'), 'node_modules/a/node_modules/x');
    assert.equal(resolveDependency(scopes, 'node_modules/q', 'x'), 'node_modules/x');
    assert.equal(resolveDependency(scopes, 'node_modules/a', 'z'), null);
    assert.throws(() => resolveDependency(scopes, '', '../x'));
});

test('Build SBOM includes every lock location exactly once, preserving per-tarball digest and ancestry', async () => {
    const bill = await sourceBill();
    assert.deepEqual(bill, await sourceBill());
    const graph = new Map(bill.dependencies.map(item => [item.ref, item.dependsOn]));
    const byId = new Map(bill.components.map(c => [c['bom-ref'], c]));
    assert.equal(byId.size, bill.components.length);
    assert.equal(graph.size, byId.size + 1);
    const root = bill.metadata.component['bom-ref'];
    const reachable = new Set([root]);
    for (const id of reachable) for (const target of graph.get(id)) reachable.add(target);
    assert.equal(reachable.size, graph.size);
    let count = 0;
    for (const name of ['extension', 'server']) {
        const { packages } = await from(name);
        for (const [path, entry] of Object.entries(packages)) {
            if (!path) continue;
            const reference = 'source:' + name + '/' + path;
            const component = byId.get(reference);
            assert.ok(reachable.has(reference));
            assert.equal(component.version, entry.version);
            assert.equal(component.name, path.split('node_modules/').at(-1));
            assert.deepEqual(component.hashes, [{ alg: 'SHA-512',
                content: Buffer.from(entry.integrity.slice(7), 'base64').toString('hex') }]);
            assert.equal(component.licenses[0].expression, entry.license || (path === key ? 'MIT' : null));
            count++;
        }
    }
    assert.equal(bill.components.length, count + 2);
    assert.equal(byId.get('source:extension/' + key).copyright, 'Copyright (c) George Zahariev');
    assert.doesNotMatch(JSON.stringify(bill), /registry\.npmjs|file:\/|webhook|Authorization|[?&]token=/i);
});
