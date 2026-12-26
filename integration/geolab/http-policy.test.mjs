import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureWorker, path } from './worker-fixture.mjs';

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
