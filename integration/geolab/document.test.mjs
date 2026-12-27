import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, prepareDocument, decodeDocument } from '../../geometry-lab-v2/document.mjs';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { formatSpec } from '../../geometry-lab-v2/examples.mjs';

function largeDocument() {
    const names = Array.from({ length: 100 }, (_, i) => 'P' + String(i).padStart(15, '0'));
    return { version: 1, objects: names.map((id, i) => ({
        id, type: 'point', xy: [i + 0.123456789123, (i % 3) + 0.123456789123], hidden: i >= 4, aux: i >= 4,
    })), assertions: Array.from({ length: 100 }, () => ({
        type: 'equal_angle', args: [names[0], names[1], names[3], names[0], names[1], names[3]],
    })) };
}

test('Save and reopen a measured drawing even if indentation would exceed the import limit', () => {
    const doc = largeDocument();
    const raw = JSON.stringify(doc);
    assert.equal(raw.length, 25038);
    assert.equal(JSON.stringify(doc, null, 2).length + 1, 41258);
    assert.equal(prepareManual(raw).verified, 100);
    for (const fmt of [undefined, formatSpec]) {
        const saved = prepareDocument(raw, fmt);
        assert.ok(saved.length <= 40000);
        const reopened = decodeDocument(new TextEncoder().encode(saved));
        assert.deepEqual(parseSpec(reopened), doc);
        assert.equal(prepareManual(reopened).verified, 100);
    }
});

test('Keep the editable source valid at the exact limit, including Markdown imports', () => {
    const raw = '{"version":1,"template":{"kind":"square","side":3}}';
    const fenced = '```json\n' + raw + '\n```';
    for (const source of [raw, raw.padEnd(40000), fenced]) {
        const saved = prepareDocument(source);
        assert.deepEqual(JSON.parse(saved), JSON.parse(raw));
        assert.equal(prepareManual(saved).points.length, 4);
        assert.equal(prepareDocument(source, () => 'x'.repeat(40001)), raw);
    }
    assert.throws(() => prepareDocument(raw.padEnd(40001)), { code: 'SIZE' });
    assert.throws(() => prepareDocument('{"version":1,"version":1}'), { code: 'DUPLICATE_KEY' });
});

test('Strict text import rejects damaged UTF-8, oversize input, invalid and duplicate fields', () => {
    for (const [raw, code] of [['{', 'JSON'], ['{"version":1,"version":1}', 'DUPLICATE_KEY'],
        ['{"version":1,"url":"https://fixture.invalid"}', 'SCHEMA']]) {
        assert.throws(() => decodeDocument(new TextEncoder().encode(raw)), { code });
    }
    assert.throws(() => decodeDocument(Uint8Array.of(123, 255, 125)), { code: 'ENCODING' });
    assert.throws(() => decodeDocument(new Uint8Array(160001)), { code: 'SIZE' });
});
