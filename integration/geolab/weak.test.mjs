// Handwritten error patterns. This exercises neither a provider nor a model.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareManual, manualSummary } from '../../geometry-lab-v2/manual.mjs';
import { call } from './worker-fixture.mjs';

const cases = JSON.parse(readFileSync(new URL('./weak-inputs.json', import.meta.url)));
assert.equal(new Set(cases.map(row => row.name)).size, 32);

for (const { name, raw, editor, server } of cases) test('synthetic manual input – ' + name, async () => {
    let summary;
    if (editor === 'OK') {
        summary = manualSummary(prepareManual(raw));
        if (name === 'illustration-minimal') {
            assert.equal(summary.mode, 'illustration');
            assert.ok(summary.assumptions > 0);
            assert.equal(summary.points, 3);
        } else if (name === 'reverse-references') {
            assert.equal(summary.points, 2);
        } else {
            assert.equal(summary.mode, 'measured');
            assert.equal(summary.assumptions, 0);
            assert.equal(summary.points, 4);
        }
    } else {
        assert.throws(() => prepareManual(raw), { code: editor });
    }
    const response = await call(raw, 'contributor');
    assert.match(response.headers.get('cache-control'), /no-store/);
    const result = await response.json();
    if (server === 'OK') {
        assert.equal(response.status, 200);
        assert.deepEqual(result, summary);
    } else {
        const syntax = ['SCHEMA', 'DUPLICATE_KEY', 'JSON'].includes(server);
        assert.equal(response.status, syntax ? 400 : 422);
        assert.equal(result.code, server);
        assert.equal(result.ok, false);
        assert.deepEqual(Object.keys(result).sort(), ['code', 'error', 'ok']);
        assert.doesNotMatch(JSON.stringify(result), /onerror|<img|Delete\(|https:|giao điểm nào|phối cảnh|__proto__/i);
    }
});
