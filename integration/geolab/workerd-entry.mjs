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
        for (const text of ['\u00a0' + raw, raw + '\u2029']) {
            const bad = await request(text, 'contributor', 'transport');
            ensure(bad.status === 400 && (await bad.json()).code === 'JSON', 'JSON boundary');
        }
        const large = await request(raw.padEnd(40001), 'contributor', 'transport');
        ensure(large.status === 413 && (await large.json()).code === 'SIZE', 'upload size');
        let cancelled = 0;
        const partial = new ReadableStream({
            start(c) { c.enqueue(new TextEncoder().encode('{"version":1,')); },
            cancel() { cancelled++; },
        });
        const slow = await request(partial, 'contributor', 'transport');
        ensure(slow.status === 408 && (await slow.json()).code === 'TIMEOUT' && cancelled === 1, 'timeout');
        ensure(slow.headers.get('Access-Control-Allow-Origin') === 'https://staff.invalid', 'timeout origin');
        ensure(slow.headers.get('Cache-Control') === 'no-store', 'timeout cache');
        const retry = await request(raw, 'contributor', 'transport');
        ensure(retry.status === 200 && (await retry.json()).ok, 'retry');
        console.log('PASS workerd upload: strict JSON, size, partial stream 408, cancellation, origin and retry');
        for (let i = 0; i < 60; i++) {
            const response = await request('bad', 'contributor', 'budget');
            ensure(response.status === 400, 'count');
            await response.text();
        }
        const last = await request('bad', 'contributor', 'budget');
        ensure(last.status === 429 && Number(last.headers.get('Retry-After')) > 0, 'limit');
        console.log('PASS workerd fixture:', valid.length, 'drawings,', errors.length, 'synthetic inputs, role, origin and rate checks');
    },
};
