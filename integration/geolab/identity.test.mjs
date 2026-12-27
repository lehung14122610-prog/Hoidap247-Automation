// Offline, process-isolated Node tests only. These bring the real auth-service,
// router and manual validator together. The contact boundary is an in-memory
// test provider. Keys are ephemeral and have no trust outside this test.
import { registerHooks } from 'node:module';
import { webcrypto } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stubs } from './worker-stubs.mjs';

const project = 'manual-fixture.invalid';
const owner = 'example-owner@fixture.invalid';
const adapters = {
    ...stubs,
    './lib/constants.js': 'export const ADMIN_EMAIL = "' + owner + '", FIREBASE_PROJECT_ID = "' + project +
        '", FIREBASE_API_KEY = "unused-in-memory";',
    './lib/db.js': 'export const firestore = { tryGet: (env, path) => env.readTestProfile(path) };',
    './lib/firestore-codec.js': 'export const firestoreDocumentToObject = value => value;',
    './lib/crypto-service.js': 'export const fromBase64Url = value => Buffer.from(value, "base64url");',
};
delete adapters['./auth-service.js'];
const base = new URL('../../server/src/', import.meta.url).href;
const hook = registerHooks({
    resolve(name, context, next) {
        if (context.parentURL?.startsWith(base) && Object.hasOwn(adapters, name)) {
            return { url: 'data:text/javascript,' + encodeURIComponent(adapters[name]), shortCircuit: true };
        }
        return next(name, context);
    },
});
let auth, worker;
try {
    auth = await import('../../server/src/auth-service.js');
    worker = (await import('../../server/src/worker.js')).default;
} finally { hook.deregister(); }

test('Manual route verifies an ephemeral local identity and separates staff, paid users and suspended roles', async t => {
    const { subtle } = webcrypto;
    const algorithm = 'RSASSA-PKCS1-v1_5';
    const pair = await subtle.generateKey({ name: algorithm, hash: 'SHA-256', modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]) }, false, ['sign', 'verify']);
    const key = { ...await subtle.exportKey('jwk', pair.publicKey), kid: 'local-only', use: 'sig', alg: 'RS256' };
    let keysRead = 0;
    // No network passthrough, even for an unexpected service or fallback.
    const offline = t.mock.method(globalThis, 'fetch', async (url, options) => {
        keysRead++;
        assert.equal(new URL(url).hostname, 'www.googleapis.com');
        assert.ok(!options?.method && !options?.body);
        return Response.json({ keys: [key] });
    });
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const iat = Math.floor(now / 1000);
    const records = new Map(), reads = [];
    const started = Promise.withResolvers();
    const env = { readTestProfile(path) {
        reads.push(path);
        if (path === 'users/session-ending') started.resolve();
        assert.ok(records.has(path));
        return records.get(path);
    } };
    const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
    const submit = async (uid, profile, expected, overrides = {}) => {
        const headers = new Headers({ Origin: 'https://staff.invalid', 'Content-Type': 'application/json' });
        if (uid) {
            const payload = { sub: uid, email: uid + '@fixture.invalid', email_verified: true,
                aud: project, iss: 'https://securetoken.google.com/' + project, iat, exp: iat + 3600, ...overrides };
            const message = encode({ alg: 'RS256', kid: key.kid }) + '.' + encode(payload);
            const signature = await subtle.sign(algorithm, pair.privateKey, Buffer.from(message));
            headers.set('Authorization', 'Bearer ' + message + '.' + Buffer.from(signature).toString('base64url'));
            records.set('users/' + uid, profile);
        }
        const response = await worker.fetch(new Request('https://staging.invalid/api/v2/admin/geometry/validate', {
            method: 'POST', headers, body: '{"version":1,"template":{"kind":"square","side":3}}',
        }), env, {});
        assert.equal(response.status, expected);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://staff.invalid');
        const body = await response.text();
        assert.doesNotMatch(body, /Bearer|@fixture\.invalid|local-only|isPro|isBanned|isUnlimited|superadmin/);
        if (expected === 200) assert.equal(JSON.parse(body).points, 4);
        if (expected === 503) assert.equal(JSON.parse(body).code, 'PROFILE_CHANGED');
        if (expected === 429) {
            assert.equal(JSON.parse(body).code, 'RATE_LIMIT');
            assert.equal(response.headers.get('Retry-After'), '60');
        }
    };
    const user = { role: 'user' }, contributor = { role: 'contributor' };
    await submit(null, null, 401);
    await submit('expired', contributor, 401, { exp: iat - 1 });
    await submit('unrelated', contributor, 401, { aud: 'other.invalid' });
    assert.equal(keysRead, 0);
    assert.equal(reads.length, 0);
    await submit('paid', { ...user, isPro: true, isUnlimited: true }, 403);
    await submit('blocked', { role: 'admin', isBanned: true }, 403);
    await submit('staff', contributor, 200);
    await submit('editor', { role: 'ctv' }, 200);
    await submit('administrator', { role: 'admin' }, 200);
    await submit('ordinary', { role: 'superadmin' }, 403);
    await submit('not-verified', user, 403, { email: owner, email_verified: false });
    await submit('actual-boolean', user, 200, { email: owner, email_verified: true });
    await submit('string-flag', user, 403, { email: owner, email_verified: 'true' });

    now += 14999;
    await submit('staff', user, 200); // known 15 s window in one isolate
    assert.equal(reads.filter(path => path === 'users/staff').length, 1);
    now += 1;
    await submit('staff', user, 403);
    assert.equal(reads.filter(path => path === 'users/staff').length, 2);
    auth.invalidateProfile('editor');
    await submit('editor', user, 403);
    const held = Promise.withResolvers();
    const response = submit('session-ending', held.promise, 503);
    await started.promise;
    auth.invalidateProfile('session-ending');
    held.resolve(contributor);
    await response;
    await submit('session-ending', user, 403);
    // Every call has a freshly generated, fixture-only identity token. A
    // change of role, paid entitlement or re-login must not reset the UID's
    // window. Rejected roles must not consume a validation slot either.
    for (let i = 0; i < 59; i++) await submit('renewed-session', contributor, 200, { name: 'test-' + i });
    auth.invalidateProfile('renewed-session');
    await submit('renewed-session', { ...user, isPro: true }, 403);
    auth.invalidateProfile('renewed-session');
    await submit('renewed-session', { role: 'admin' }, 200);
    auth.invalidateProfile('renewed-session');
    await submit('renewed-session', contributor, 429);
    await submit('separate-account', contributor, 200);
    now += 60000;
    await submit('renewed-session', contributor, 200);
    if (process.env.GEOLAB_FIRESTORE_JAR) {
        const { testProfiles } = await import('./firestore-stage.mjs');
        await testProfiles(process.env.GEOLAB_FIRESTORE_JAR, auth, env, submit);
    }
    assert.equal(keysRead, 1);
    assert.equal(offline.mock.callCount(), 1);
});

test('A delayed profile read must not repopulate the cache after explicit invalidation', async () => {
    const uid = 'invalidated-profile';
    const pending = Promise.withResolvers();
    const old = auth.loadProfile({ readTestProfile: () => pending.promise }, uid);
    auth.invalidateProfile(uid);
    pending.resolve({ role: 'contributor' });
    await assert.rejects(old, { status: 503, extra: { code: 'PROFILE_CHANGED' } });
    const next = await auth.loadProfile({ readTestProfile: () => ({ role: 'user' }) }, uid);
    assert.equal(next.role, 'user');
});

test('A slow response must not overwrite a fresher role decision for the same user', async () => {
    const uid = 'out-of-order-profile';
    const pending = Promise.withResolvers();
    const old = auth.loadProfile({ readTestProfile: () => pending.promise }, uid);
    const latest = await auth.loadProfile({ readTestProfile: () => ({ role: 'user', isBanned: true }) },
        uid, { fresh: true });
    assert.equal(latest.isBanned, true);
    pending.resolve({ role: 'contributor' });
    await assert.rejects(old, { status: 503, extra: { code: 'PROFILE_CHANGED' } });
    const current = await auth.loadProfile({ readTestProfile: () => { throw Error('unexpected cache miss'); } }, uid);
    assert.equal(current.isBanned, true);
    assert.equal(current.role, 'user');
});

test('Parallel cold reads keep the latest completed decision without sharing pending I/O', async () => {
    const uid = 'parallel-reads';
    const a = Promise.withResolvers(), b = Promise.withResolvers();
    const first = auth.loadProfile({ readTestProfile: () => a.promise }, uid);
    const second = auth.loadProfile({ readTestProfile: () => b.promise }, uid);
    b.resolve({ role: 'user', isBanned: true });
    assert.equal((await second).isBanned, true);
    a.resolve({ role: 'admin' });
    assert.equal((await first).isBanned, true);
    const current = await auth.loadProfile({ readTestProfile: () => { throw Error('cache miss'); } }, uid);
    assert.equal(current.role, 'user');
    assert.equal(current.isBanned, true);
});

test('A failed refresh cannot retain stale staff access or delete the next successful read', async () => {
    const uid = 'refresh-failure';
    await auth.loadProfile({ readTestProfile: () => ({ role: 'admin' }) }, uid);
    const failed = { readTestProfile: () => { throw Error('fixture storage unavailable'); } };
    await assert.rejects(auth.loadProfile(failed, uid, { fresh: true }), /fixture storage unavailable/);
    const old = Promise.withResolvers();
    const pending = auth.loadProfile({ readTestProfile: () => old.promise }, uid);
    await auth.loadProfile({ readTestProfile: () => ({ role: 'user' }) }, uid, { fresh: true });
    old.reject(Error('old request failed'));
    await assert.rejects(pending, /old request failed/);
    assert.equal((await auth.loadProfile(failed, uid)).role, 'user');
});

test('The 500-entry cap also applies while reads are pending', async () => {
    const uid = 'profile-evicted';
    const pending = Promise.withResolvers();
    const first = auth.loadProfile({ readTestProfile: () => pending.promise }, uid);
    const fresh = { readTestProfile: () => ({ role: 'user' }) };
    for (let i = 0; i < 500; i++) await auth.loadProfile(fresh, 'fixture-limited-' + i);
    pending.resolve({ role: 'admin' });
    await assert.rejects(first, { status: 503 });
    assert.equal((await auth.loadProfile(fresh, uid)).role, 'user');
});
