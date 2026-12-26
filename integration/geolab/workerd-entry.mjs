// workerd test only. All requests are in-memory. No listening socket or external binding.
import worker from './worker.mjs';
import data from './cases.json';

const { valid, errors } = JSON.parse(data);
function ensure(ok, name) {
    if (!ok) throw Error('Manual Worker fixture: ' + name);
}
async function request(raw, role, user, origin = 'https://staff.invalid') {
    const headers = new Headers({ 'Content-Type': 'application/json', Origin: origin });
    if (role) headers.set('X-Fixture-Role', role);
    if (user) headers.set('X-Fixture-User', user);
    return worker.fetch(new Request('https://staging.invalid/api/v2/admin/geometry/validate', {
        method: 'POST', headers, body: raw,
    }), {}, {});
}
export default {
    async test() {
        const raw = JSON.stringify(valid[0]);
        ensure((await request(raw, null)).status === 401, '401');
        ensure((await request(raw, 'user')).status === 403, '403');
        ensure((await request(raw, 'admin', 'admin', 'https://other.invalid')).status === 403, 'origin');
        for (const spec of valid) {
            const family = spec.family || 'geometry';
            const response = await request(JSON.stringify(spec), 'contributor', 'samples-' + family);
            ensure(response.status === 200 && response.headers.get('Cache-Control') === 'no-store', family);
            ensure(response.headers.get('Access-Control-Allow-Origin') === 'https://staff.invalid', 'CORS');
            const body = await response.json();
            ensure(body.ok && body.family === family && !body.commands, 'summary');
        }
        for (const sample of errors) {
            const response = await request(sample.raw, 'contributor', 'sample-errors');
            const body = await response.json();
            ensure((body.code || 'OK') === sample.server && (response.status === 200) === (sample.server === 'OK'), sample.name);
        }
        for (let i = 0; i < 60; i++) {
            const response = await request('bad', 'contributor', 'budget');
            ensure(response.status === 400, 'count');
            await response.text();
        }
        const last = await request('bad', 'contributor', 'budget');
        ensure(last.status === 429 && Number(last.headers.get('Retry-After')) > 0, 'limit');
        console.log('PASS workerd fixture: 94 drawings, 32 synthetic inputs, role, origin and rate checks');
    },
};
