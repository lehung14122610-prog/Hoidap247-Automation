import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { definitionStamp } from '../../geometry-lab-v2/file-checks.mjs';
import { checkedFile, checkedPreviewProject, decodeFile } from '../../geometry-lab-v2/export.mjs';

const samples = new URL('../../geometry-lab-v2/samples/', import.meta.url);
const read = path => readFileSync(new URL(path, samples));
const bytes = path => read(path).toString('base64');
const reject = (raw, items = []) => assert.rejects(checkedFile(raw, 'ggb', undefined, items), { code: 'EXPORT' });

// Minimal stored ZIPs let us vary payloads without corrupting their checksums.
function archive(files) {
    const local = [], central = [];
    let offset = 0;
    for (const [name, content] of files) {
        const file = Buffer.from(name), body = Buffer.from(content);
        const header = Buffer.alloc(30), directory = Buffer.alloc(46);
        header.writeUInt32LE(0x04034b50);
        header.writeUInt16LE(20, 4);
        header.writeUInt32LE(crc32(body), 14);
        header.writeUInt32LE(body.length, 18);
        header.writeUInt32LE(body.length, 22);
        header.writeUInt16LE(file.length, 26);
        directory.writeUInt32LE(0x02014b50);
        header.copy(directory, 6, 4, 30);
        directory.writeUInt32LE(offset, 42);
        local.push(header, file, body);
        central.push(directory, file);
        offset += header.length + file.length + body.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(Buffer.concat(central).length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, ...central, end]).toString('base64');
}

test('Every reference PNG has valid chunks and its native GGB contains all planned objects', async () => {
    const projects = readdirSync(samples).filter(name => name.endsWith('.ggb'));
    assert.ok(projects.length >= 10);
    for (const name of projects) {
        const png = read(name.replace('.ggb', '.png'));
        const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
        // The reference images are 900x600 or 720x720 logical pixels. Mark
        // helpers are located relative to that frame, including at 2x scale.
        const options = size[0] === size[1] ? { width: 720, height: 720 } : { width: 900, height: 600 };
        const plan = prepareManual(read(name.replace('.ggb', '.json')).toString('utf8'), options);
        await checkedFile(bytes(name), 'ggb', undefined, plan.items);
        await checkedFile(png.toString('base64'), 'png', size);
    }
});

test('Reject an empty fake archive, inconsistent directory, zip traversal and expansion overflow', async () => {
    assert.throws(() => decodeFile(btoa('PK\x03\x04geogebra.xmlPK\x05\x06'), 'ggb'), { code: 'EXPORT' });
    const original = read('duong-cao.ggb');
    for (const mutate of [
        b => b.writeUInt16LE(1, 6), // encrypted or inconsistent local entry
        b => b.writeUInt32LE(0xffffffff, b.length - 6),
        b => b.writeUInt32LE(0xffffffff, b.readUInt32LE(b.length - 6) + 24),
        b => b.writeUInt16LE(1, b.length - 14),
        b => { b[70] ^= 1; },
    ]) {
        const damaged = Buffer.from(original);
        mutate(damaged);
        await reject(damaged.toString('base64'));
    }
    await reject(archive([['../geogebra.xml', 'x']]));
    await reject(archive([['geogebra.xml', 'x'], ['geogebra.xml', 'x']]));
});

test('Reject a project from a different diagram, active script and non-GeoLab attachments', async () => {
    const main = ['geogebra.xml', '<geogebra><construction><element label="P1"/></construction></geogebra>'];
    const raw = archive([main]);
    await checkedFile(raw, 'ggb', undefined, [{ id: 'P1' }]);
    await reject(raw, [{ id: 'P2' }]);
    await reject(archive([main, ['geogebra_javascript.js', 'function ggbOnInit() { return 1; }']]));
    await reject(archive([main, ['private.txt', 'unexpected']]));
    await reject(archive([[main[0], main[1].replace('<construction>', '<construction><ggbscript/>')]]));
    await reject(archive([[main[0], '<!DOCTYPE geogebra>' + main[1]]]));
});

test('CRC failure in PNG data disables the actual export path even with correct dimensions', async () => {
    const png = read('duong-cao.png');
    const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
    png[50] ^= 1;
    await assert.rejects(checkedFile(png.toString('base64'), 'png', size), { code: 'EXPORT' });
});

test('The same IDs do not authorize an older construction after dimensions change', async () => {
    const spec = JSON.parse(read('duong-cao.json'));
    const before = prepareManual(JSON.stringify(spec));
    spec.template.height = 9;
    const after = prepareManual(JSON.stringify(spec));
    assert.deepEqual(before.items.map(item => item.id), after.items.map(item => item.id));
    assert.notDeepEqual(before.items[0].expected, after.items[0].expected);
    const project = bytes('duong-cao.ggb');
    await checkedFile(project, 'ggb', undefined, before.items);
    await reject(project, after.items);
});

test('Validate homogeneous coordinates in 2D and 3D before offering a native file', async () => {
    const data = (type, xyz) => archive([['geogebra.xml', '<geogebra><construction><element type="' + type +
        '" label="P1"><coords ' + xyz + '/></element></construction></geogebra>']]);
    const plan = expected => [{ type: 'point', id: 'P1', expected }];
    const space = plan([0, -1, 4]);
    const valid = data('point3d', 'x="0" y="-1" z="4" w="1"');
    await checkedFile(valid, 'ggb', undefined, space);
    await reject(valid, plan([0, -1]));
    await reject(valid, plan([0, -1, 5]));
    for (const fields of ['x="0" y="-1" z="4" w="0"', 'x="0" y="-1" z="NaN" w="1"',
        'x="0" y="-1" z="4"', 'x="" y="-1" z="4" w="1"']) await reject(data('point3d', fields), space);
    await reject(data('point', 'x="0" y="1" z="1"'), plan([1, 1]));
});

test('A changed formula or command with the same point IDs must not reuse an older project', async () => {
    const xml = '<geogebra><construction><expression label="f2" exp="f2(x) = x + 2"/>' +
        '<element type="function" label="f2"/><element type="point" label="P1">' +
        '<coords x="0" y="0" z="1"/></element><command name="Circle">' +
        '<input a0="P1" a1="4"/><output a0="G3"/></command>' +
        '<element type="conic" label="G3"/></construction></geogebra>';
    const raw = archive([['geogebra.xml', xml]]);
    const items = [{ id: 'f2', type: 'function' }, { id: 'P1', type: 'point', expected: [0, 0] },
        { id: 'G3', type: 'circle' }];
    const live = await definitionStamp(xml);
    assert.match(live, /^[a-f0-9]{64}$/);
    await checkedPreviewProject(raw, items, live);
    for (const stamp of [null, undefined, [live], '', 'bad', await definitionStamp(xml.replace('x + 2', 'x + 3')),
        await definitionStamp(xml.replace('a1="4"', 'a1="5"')), await definitionStamp(xml.replace('conic', 'line'))]) {
        await assert.rejects(checkedPreviewProject(raw, items, stamp), { code: 'EXPORT' });
    }
    for (const input of [null, 'x', '<construction></construction>', '<construction><element/>']) {
        await assert.rejects(definitionStamp(input), { code: 'EXPORT' });
    }
});

test('Native shape fingerprints ignore unrelated UI and view metadata', async () => {
    const xml = '<geogebra><gui/><construction title="t"><element type="point" label="P1"/>' +
        '</construction></geogebra>';
    const stamp = await definitionStamp(xml);
    assert.equal(stamp, await definitionStamp(xml.replace('<gui/>', '<gui><input show="true"/></gui>')));
    assert.equal(stamp, await definitionStamp(xml.replace('title="t"', 'title="new"')));
});
