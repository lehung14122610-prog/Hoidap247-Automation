import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkDates, checkVersions, fixtureEnv, platformPackages } from './locked-stage.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('../../server/package.json'));
const lock = JSON.parse(await read('../../server/package-lock.json'));
const fixture = await read('./staging.capnp');
const config = 'compatibility_date = "2026-01-01"';

test('Linux, macOS and Windows mappings resolve to pinned platform entries without install scripts', () => {
    for (const [os, cpu] of [['linux','x64'], ['linux','arm64'], ['darwin','x64'], ['darwin','arm64'], ['win32','x64']]) {
        const targets = platformPackages(os, cpu);
        assert.deepEqual(checkVersions(manifest, lock, targets), manifest.devDependencies);
        for (const [, pkg] of targets) {
            const binary = lock.packages['node_modules/' + pkg];
            assert.deepEqual(binary.os, [os]);
            assert.deepEqual(binary.cpu, [cpu]);
        }
    }
    assert.throws(() => platformPackages('win32', 'arm64'));
    assert.throws(() => platformPackages('linux', '../fixture'));
});

test('Staging refuses stale wrappers, unpinned versions, a missing platform package and new sources', () => {
    const os = platformPackages('linux', 'x64');
    for (const mutate of [
        l => delete l.packages['node_modules/@cloudflare/workerd-linux-64'],
        l => l.packages['node_modules/esbuild'].version = '0.0.1',
        l => l.packages['node_modules/wrangler'].resolved = 'https://fixture.invalid/test.tgz',
        l => l.packages['node_modules/workerd'].integrity = '',
        l => l.packages['node_modules/@esbuild/linux-x64'].dev = false,
    ]) {
        const copy = structuredClone(lock);
        mutate(copy);
        assert.throws(() => checkVersions(manifest, copy, os));
    }
    const user = structuredClone(manifest);
    user.devDependencies.wrangler = '^' + user.devDependencies.wrangler;
    assert.throws(() => checkVersions(user, lock, os));
});

test('Staging date must match the Worker, keep outbound disabled and reject the old runtime', () => {
    const version = manifest.devDependencies.workerd;
    assert.equal(checkDates(config, fixture, version), '2026-01-01');
    assert.throws(() => checkDates(config, fixture, '1.20250718.0'));
    assert.throws(() => checkDates(config.replace('2026', '2025'), fixture, version));
    assert.throws(() => checkDates(config, fixture.replace('allow = []', 'allow = ["public"]'), version));
    assert.throws(() => checkDates(config, fixture.replace('globalOutbound', 'disabled'), version));
});

test('Staging child environment contains no ambient credentials, preload hooks or proxy settings', () => {
    const safe = { TMPDIR: '/tmp', SystemRoot: 'C:\\Windows', LANG: 'C.UTF-8' };
    assert.deepEqual(fixtureEnv({ ...safe, CLOUDFLARE_API_TOKEN: 'example', FIREBASE_CONFIG: 'example',
        NODE_OPTIONS: '--example', GOOGLE_APPLICATION_CREDENTIALS: 'example', HTTP_PROXY: 'example',
        npm_config_registry: 'example', PATH: 'example', HOME: 'example' }), safe);
});
