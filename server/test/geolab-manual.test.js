import assert from 'node:assert/strict';
import test from 'node:test';
import { validateManualGeometry } from '../src/lib/geolab-manual.js';
import { catalog } from '../../geometry-lab-v2/catalog.mjs';
import { manualSummary, prepareManual } from '../../geometry-lab-v2/manual.mjs';

const route = 'https://fixture.invalid/api/v2/admin/geometry/validate';
function check(body, headers = {}, method = 'POST') {
    const fields = new Headers(headers);
    if (!fields.has('Content-Type')) fields.set('Content-Type', 'application/json');
    return validateManualGeometry(new Request(route, {
        method, headers: fields,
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
    assert.equal((await check('{}', { 'content-type': 'application/json, application/json' })).status, 415);
    assert.equal((await check('{}', { 'content-encoding': 'gzip' })).status, 415);
    assert.equal((await check('{}', { 'content-type': 'application/json; charset="utf-8' })).status, 415);
    assert.equal((await check('{}', { 'content-type': 'application/json; charset=utf-8"' })).status, 415);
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

test('Decode UTF-8 split across chunks and enforce the same 40,000 character limit as the editor', async () => {
    const msg = '{"version":1,"question":"Thiếu đường kính?"}';
    const pieces = new ReadableStream({
        start(controller) {
            for (const byte of new TextEncoder().encode(msg)) controller.enqueue(Uint8Array.of(byte));
            controller.close();
        },
    });
    const split = await check(pieces, { 'content-type': 'application/json; charset="UTF-8"' });
    assert.equal(split.status, 422);
    assert.equal(split.body.code, 'CLARIFY');
    const raw = '{"version":1,"template":{"kind":"square","side":3}}';
    assert.equal((await check(raw.padEnd(40000))).status, 200);
    assert.equal((await check(raw.padEnd(40001))).status, 413);
});

const nextTurn = () => new Promise(resolve => setImmediate(resolve));

test('HTTP permits only JSON whitespace around the object and keeps editor paste conveniences local', async () => {
    const raw = '{"version":1,"template":{"kind":"square","side":2}}';
    const ws = ' \t\n\r';
    assert.equal((await check(ws + raw + ws)).status, 200);
    for (const ch of ['\u00a0', '\f', '\v', '\u2028', '\u2029']) {
        // The manual editor can still clean up text copied from rich content.
        assert.equal(prepareManual(ch + raw + ch).points.length, 4);
        for (const text of [ch + raw, raw + ch]) {
            const r = await check(text);
            assert.equal(r.status, 400);
            assert.equal(r.body.code, 'JSON');
        }
    }
});

test('Bad uploads are cancelled without waiting for transport cleanup to settle', async () => {
    for (const [chunk, status] of [[new Uint8Array(40001).fill(32), 413], [Uint8Array.of(255), 400]]) {
        let cancelled = 0, release, result;
        const cleanup = new Promise(done => { release = done; });
        const pending = check(new ReadableStream({
            start(c) { c.enqueue(chunk); },
            cancel() { cancelled++; return cleanup; },
        })).then(r => { result = r; });
        await nextTurn();
        const beforeCleanup = result;
        release();
        await pending;
        assert.equal(cancelled, 1);
        assert.equal(beforeCleanup?.status, status);
    }
});

test('An unfinished upload times out even after a partial read and is cancelled once', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let controller, cancelled = 0, result;
    const pending = check(new ReadableStream({
        start(c) { controller = c; },
        cancel() { cancelled++; },
    })).then(r => { result = r; });
    await nextTurn();
    t.mock.timers.tick(9999);
    controller.enqueue(new TextEncoder().encode('{"version":1,'));
    await nextTurn();
    assert.equal(result, undefined);
    t.mock.timers.tick(1);
    await nextTurn();
    const atDeadline = result;
    if (!cancelled) controller.close();
    await pending;
    assert.equal(atDeadline?.status, 408);
    assert.equal(atDeadline.body.code, 'TIMEOUT');
    assert.equal(cancelled, 1);
    assert.doesNotMatch(JSON.stringify(atDeadline.body), /version/);
    assert.equal((await check('{"version":1,"template":{"kind":"square","side":2}}')).status, 200);
});
