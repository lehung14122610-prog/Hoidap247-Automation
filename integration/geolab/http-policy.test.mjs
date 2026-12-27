import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureWorker, path } from './worker-fixture.mjs';
const { createManualBudget } = await import('../../server/src/lib/geolab-policy.js');

const same = 'https://staging.invalid';
const staff = 'https://staff.invalid';
const body = '{"version":1,"template":{"kind":"square","side":2}}';

function fetchManual({ origin, method = 'POST', role = 'contributor', route = path, raw = body,
    requestMethod = 'POST', requested = 'Authorization, Content-Type', env = {} } = {}) {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (origin !== undefined) headers.set('Origin', origin);
    if (role) headers.set('X-Fixture-Role', role);
    if (method === 'OPTIONS') {
        headers.set('Access-Control-Request-Method', requestMethod);
        headers.set('Access-Control-Request-Headers', requested);
    }
    return fixtureWorker.fetch(new Request(same + route, { method, headers, ...(method === 'POST' && { body: raw }) }),
        env, {});
}

function checkHeaders(response, status, origin = null) {
    assert.equal(response.status, status);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.equal(response.headers.get('access-control-allow-credentials'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('vary'), /Origin/);
}

test('Manual CORS only accepts the exact staff website or same origin, including empty path segments', async () => {
    for (const route of [path, path + '/', path.replace('/admin/', '//admin//')]) {
        for (const origin of ['null', 'https://other.invalid', 'https://staff.invalid.example', 'http://staff.invalid',
            'https://staff.invalid:8080', 'https://staff.invalid/', 'chrome-extension://test']) {
            for (const method of ['OPTIONS', 'POST']) {
                const response = await fetchManual({ origin, route, method });
                checkHeaders(response, 403);
                assert.equal((await response.json()).code, 'ORIGIN');
            }
        }
        for (const origin of [staff, same]) {
            const preflight = await fetchManual({ origin, route, method: 'OPTIONS', role: null });
            checkHeaders(preflight, 204, origin);
            assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST');
            assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/);
            checkHeaders(await fetchManual({ origin, route }), 200, origin);
        }
    }
});

test('Manual preflight rejects unknown headers and methods, untrusted origins and missing origins', async () => {
    for (const override of [{ requestMethod: 'DELETE' }, { requested: 'Authorization, X-Unexpected' },
        { origin: undefined }]) {
        checkHeaders(await fetchManual({ origin: staff, method: 'OPTIONS', ...override }), 403);
    }
    const env = { GEOLAB_ADMIN_ORIGINS: ' https://second.invalid, * ' };
    checkHeaders(await fetchManual({ env, origin: staff }), 403);
    checkHeaders(await fetchManual({ env, origin: 'https://other.invalid' }), 403);
    checkHeaders(await fetchManual({ env, origin: 'https://second.invalid' }), 200, 'https://second.invalid');
});

test('The origin gate never grants a role and never reinstates wildcard CORS on errors', async () => {
    checkHeaders(await fetchManual({ role: null }), 401);
    checkHeaders(await fetchManual({}), 200);
    for (const [status, options] of [
        [401, { role: null, raw: 'bad' }], [403, { role: 'user' }], [405, { method: 'GET' }],
        [400, { raw: 'bad' }], [422, { raw: '{"version":1,"question":"test"}' }],
    ]) checkHeaders(await fetchManual({ origin: staff, ...options }), status, staff);
});

// No network requests. The fixture supplies an identity in the same shape as
// requireLevel, leaving the actual dispatcher and manual handler in place.
test('Count only authenticated validation attempts, before reading malformed input', async () => {
    const send = (user, role = 'contributor', data = body) => fixtureWorker.fetch(new Request(same + path, {
        method: 'POST', headers: { Origin: staff, 'Content-Type': 'application/json',
            'X-Fixture-Role': role, 'X-Fixture-User': user }, body: data,
    }), {}, {});
    checkHeaders(await send('budget-a', 'user'), 403, staff);
    for (let i = 0; i < 59; i++) {
        const response = await send('budget-a', 'contributor', 'bad');
        checkHeaders(response, 400, staff);
        await response.text();
    }
    checkHeaders(await send('budget-a'), 200, staff);
    const response = await send('budget-a', 'admin', 'bad');
    checkHeaders(response, 429, staff);
    assert.equal((await response.json()).code, 'RATE_LIMIT');
    assert.ok(Number(response.headers.get('retry-after')) > 0);
    checkHeaders(await send('budget-b'), 200, staff);
});

test('Expire the per-account window precisely, including retry delay', () => {
    const consume = createManualBudget();
    for (const uid of [null, '', 'x'.repeat(129)]) assert.equal(consume(uid, 0).status, 403);
    for (let n = 0; n < 60; n++) assert.equal(consume('alpha', 0).status, 200);
    assert.deepEqual(consume('alpha', 0), { status: 429, retry: 60 });
    assert.deepEqual(consume('alpha', 59999), { status: 429, retry: 1 });
    assert.equal(consume('alpha', 60000).status, 200);
});

test('A full table retains active accounts and admits new ones when the oldest expires', () => {
    const consume = createManualBudget();
    for (let n = 0; n < 2048; n++) assert.equal(consume('user' + n, n).status, 200);
    assert.equal(consume('extra', 2048).status, 429);
    assert.equal(consume('user0', 2048).status, 200);
    assert.equal(consume('extra', 60000).status, 200);
    assert.equal(consume('other', 60000).status, 429);
    assert.equal(consume('other', 60001).status, 200);
});

test('Interleaved staff sessions get independent counters, summaries and no reflected input', async () => {
    // All requests go to the in-memory Worker with synthetic identity hooks.
    const cases = [
        { id: 'fixture-square-01', role: 'admin', points: 4, doc: body },
        { id: 'fixture-triangle-02', role: 'contributor', points: 3,
            doc: '{"version":1,"template":{"kind":"equilateral_triangle","side":5}}' },
    ];
    const attempt = async ({ id, role, points, doc }) => {
        const response = await fixtureWorker.fetch(new Request(same + path, {
            method: 'POST', headers: { Origin: staff, 'Content-Type': 'application/json',
                'X-Fixture-Role': role, 'X-Fixture-User': id }, body: doc,
        }), {}, {});
        checkHeaders(response, response.status, staff);
        const text = await response.text();
        for (const session of cases) assert.ok(!text.includes(session.id));
        assert.doesNotMatch(text, /"template"|"objects"|"commands"|"uid"/);
        const result = JSON.parse(text);
        if (response.status === 200) {
            assert.equal(result.ok, true);
            assert.equal(result.points, points);
            assert.equal(response.headers.get('Retry-After'), null);
        } else {
            assert.equal(response.status, 429, text);
            assert.equal(result.code, 'RATE_LIMIT');
            const seconds = Number(response.headers.get('Retry-After'));
            assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 60);
        }
        return [id, response.status];
    };
    const results = await Promise.all(Array.from({ length: 62 }, () => cases.map(attempt)).flat());
    for (const { id } of cases) {
        assert.equal(results.filter(([subject, status]) => subject === id && status === 200).length, 60);
        assert.equal(results.filter(([subject, status]) => subject === id && status === 429).length, 2);
    }
});
