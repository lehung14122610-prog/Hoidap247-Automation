import assert from 'node:assert/strict';
import test from 'node:test';
import { validateManualGeometry } from '../src/lib/geolab-manual.js';
import { catalog } from '../../geometry-lab-v2/catalog.mjs';
import { manualSummary, prepareManual } from '../../geometry-lab-v2/manual.mjs';

const route = 'https://fixture.invalid/api/v2/admin/geometry/validate';
function check(body, headers = {}, method = 'POST') {
    return validateManualGeometry(new Request(route, {
        method, headers: { 'Content-Type': 'application/json', ...headers },
        ...(method === 'POST' && { body, duplex: 'half' }),
    }));
}

test('All manual examples produce the same summary on the server and in the editor', async () => {
    let count = 0;
    for (const { samples } of Object.values(catalog)) for (const { spec } of samples) {
        const raw = JSON.stringify(spec);
        const result = await check(raw, { 'Content-Type': 'application/json; charset=utf-8' });
        assert.equal(result.status, 200);
        assert.deepEqual(result.body, manualSummary(prepareManual(raw)));
        assert.deepEqual(Object.keys(result.body).sort(), [
            'assumptions', 'checks', 'family', 'frame', 'marks', 'mode', 'ok', 'points', 'version', 'warnings',
        ]);
        count++;
    }
    assert.ok(count >= 82);
});

test('Reject commands, duplicate fields, forged ASTs and contradictions without echoing user text', async () => {
    for (const [raw, expected] of [
        ['{"version":1,"version":1,"template":{"kind":"square"}}', 'DUPLICATE_KEY'],
        ['{"version":1,"commands":["Delete(A)"]}', 'SCHEMA'],
        ['{"version":1,"family":"graph","objects":[{"id":"f","type":"function","expr":"x","tree":["x"]}]}', 'SCHEMA'],
        ['{"version":1,"family":"graph","objects":[{"id":"f","type":"function","expr":"x);Delete(A)"}]}', 'SCHEMA'],
        ['{"version":1,"question":"private-prompt"}', 'CLARIFY'],
        ['{"version":1,"unsupported":"private-prompt"}', 'UNSUPPORTED'],
        ['{"version":1,"template":{"kind":"cube"}}', 'SCHEMA'],
        ['{"version":1,"template":{"kind":"square","side":3},"assertions":[{"type":"length","args":["A","B"],"value":4}]}', 'CONTRADICTION'],
    ]) {
        const { status, body } = await check(raw);
        assert.ok([400, 422].includes(status));
        assert.equal(body.code, expected, raw);
        assert.doesNotMatch(JSON.stringify(body), /private-prompt|Delete\(|commands/);
    }
});

test('Bound streaming input and reject non-JSON, invalid encoding and unexpected methods', async () => {
    assert.equal((await check('', {}, 'GET')).status, 405);
    assert.equal((await check('{}', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await check('{}', { 'content-encoding': 'gzip' })).status, 415);
    assert.equal((await check(new Uint8Array([123, 0xc3, 125]))).status, 400);
    assert.equal((await check('{}', { 'content-length': '9999999' })).status, 413);
    let cancelled = false;
    const stream = new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(8192).fill(32)); },
        cancel() { cancelled = true; },
    });
    assert.equal((await check(stream)).status, 413);
    assert.equal(cancelled, true);
});
