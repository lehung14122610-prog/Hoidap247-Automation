import test from 'node:test';
import assert from 'node:assert/strict';
import { startSite } from './site-fixture.mjs';
import { path } from './worker-fixture.mjs';

test('Fixture quản trị chỉ nối bản nhập JSON với tuyến kiểm tra Worker', async t => {
    const { server, origin } = await startSite(0);
    t.after(() => { server.close(); server.closeAllConnections(); });
    const get = endpoint => fetch(origin + endpoint);
    const post = (endpoint, body) => fetch(origin + endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    const ui = await (await get('/geo-labs.mjs')).text();
    assert.match(ui, /adminV2\(endpoint,/);
    assert.doesNotMatch(ui, /innerHTML|new Function|eval\(|draw-geometry|authToken|localStorage|sessionStorage/);
    const bootstrap = await (await get('/bootstrap.mjs')).text();
    assert.match(bootstrap, /mountManualGeoLab\(\)/);
    assert.doesNotMatch(bootstrap, /GeoSandbox|runGeometrySandbox|rerenderLastSandbox/);
    assert.equal((await get('/admin.js')).status, 404);
    assert.equal((await get('/firebase-config.js')).status, 404);
    assert.equal((await post('/api/v2/ai/draw-geometry', '{}')).status, 404);
    assert.equal((await post(path, '{"version":1,"version":1}')).status, 400);
    const response = await post(path, '{"version":1,"template":{"kind":"square","side":4}}');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).points, 4);
});
