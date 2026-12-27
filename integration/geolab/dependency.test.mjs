import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './dependency-report.mjs';

const deps = { dependencies: { sample: '^1.2.0' } };
const pkg = { version: '1.2.3', resolved: 'https://registry.npmjs.org/sample/-/sample-1.2.3.tgz',
    license: 'MIT', integrity: 'sha512-' + 'a'.repeat(86) + '==' };
const make = extra => ({ lockfileVersion: 3, packages: { '': deps, 'node_modules/sample': pkg, ...extra } });

test('Dependency gate separates install locations from name/version pairs and emits no registry credentials', () => {
    const lock = make({ 'node_modules/parent/node_modules/sample': {
        ...pkg, resolved: 'https://fixture.invalid/sample?key=NEVER_ECHO', license: null, integrity: undefined, dev: true,
    } });
    const info = summarize(deps, lock);
    assert.equal(info.locations, 2);
    assert.equal(info.devOnlyLocations, 1);
    assert.equal(info.uniqueNameVersion, 1);
    assert.deepEqual(info.licenses, { MIT: 1, NOASSERTION: 1 });
    for (const key of ['missingSha512','missingLicense','nonstandardSource']) {
        assert.deepEqual(info[key], ['sample@1.2.3']);
    }
    assert.doesNotMatch(JSON.stringify(info), /NEVER_ECHO|fixture.invalid/);
});

test('Dependency gate rejects stale declaration groups and missing lock metadata', () => {
    assert.throws(() => summarize({}, make()), /differ/);
    assert.throws(() => summarize(deps, { lockfileVersion: 1 }), /lock root/);
    assert.throws(() => summarize({ devDependencies: deps.dependencies }, make()), /differ/);
    assert.throws(() => summarize(deps, make({ 'node_modules/sample': null })));
    assert.deepEqual(summarize(deps, make()).missingLicense, []);
});

test('Dependency gate withholds a non-version direct source from the public report', () => {
    const manifest = { dependencies: { sample: 'https://fixture.invalid/a?key=NEVER_ECHO' } };
    const info = summarize(manifest, make({ '': manifest }));
    assert.equal(info.direct.sample.range, 'REVIEW_RANGE');
    assert.doesNotMatch(JSON.stringify(info), /NEVER_ECHO|fixture.invalid/);
});
