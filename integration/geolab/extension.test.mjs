import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, mkdtemp, readdir, mkdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import build from '../../extension/geolab-build.cjs';
import { forApplet } from '../../geometry-lab-v2/geometry.mjs';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { validateRenderPlan } from '../../geometry-lab-v2/commands.mjs';
import { editorFiles } from '../../geometry-lab-v2/serve.mjs';
import { acceptsHello, allowedEditors, packageOrigins, protocol, rendererOrigin } from '../../geometry-lab-v2/origins.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = join(root, 'extension');
const read = file => readFile(file, 'utf8');
const standalone = out => execFileSync(process.execPath, [join(source, 'build.js'), '--geolab-only', out],
    { cwd: root, encoding: 'utf8', stdio: 'pipe' });
async function sandbox(t) {
    const dir = await mkdtemp(join(tmpdir(), 'test-geolab-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return join(dir, 'manual');
}

test('Chặn bản dựng bị đổi loại, lặp ID hoặc chèn lệnh trước khi tải GeoGebra', () => {
    const data = forApplet(prepareManual('{"version":1,"template":{"kind":"square","side":4}}'));
    assert.ok(data.items.every(item => !('command' in item)));
    for (const plan of [
        { ...data, family: 'script' },
        { ...data, items: [...data.items, data.items[0]] },
        { ...data, items: new Array(3) },
        { ...data, items: [{ type: 'Execute', id: 'G1' }] },
        { ...data, items: [{ type: 'segment', id: 'G1', start: 'P1', end: 'P2);Delete(P1)' }] },
    ]) assert.throws(() => validateRenderPlan(plan), { code: 'COMMAND' });
});

test('Kênh dựng hình chỉ chấp nhận đúng cha, origin, giao thức và một cổng', () => {
    const caller = {};
    const event = { source: caller, ports: [{}], data: { hello: protocol } };
    for (const origin of ['http://127.0.0.1:4173', ...packageOrigins]) {
        const hello = { ...event, origin };
        assert.ok(acceptsHello(hello, caller, 4174));
        assert.equal(rendererOrigin({ origin, protocol: new URL(origin).protocol, port: new URL(origin).port }), 'http://127.0.0.1:4174');
        assert.ok(!acceptsHello(hello, {}, 4174));
        assert.ok(!acceptsHello(hello, caller, 5174));
        for (const invalid of [{ ports: [] }, { ports: [{}, {}] }, { data: { plan: {} } }, { data: { hello: 1 } }]) {
            assert.ok(!acceptsHello({ ...hello, ...invalid }, caller, 4174));
        }
    }
    for (const origin of ['null', 'https://example.invalid', 'http://localhost:4173',
        'http://127.0.0.1:4174', packageOrigins[0] + '.invalid', 'chrome-extension://' + 'a'.repeat(32)]) {
        assert.ok(!acceptsHello({ ...event, origin }, caller, 4174));
    }
    assert.deepEqual(allowedEditors(5174), ['http://127.0.0.1:5173']);
    assert.deepEqual(allowedEditors(NaN), []);
    assert.throws(() => rendererOrigin({ origin: 'null', protocol: 'chrome-extension:' }));
    assert.equal(rendererOrigin(new URL('http://127.0.0.1:5173/')), 'http://127.0.0.1:5174');
});

test('Build riêng dùng đúng popup, ID khác, không cần quyền hoặc mã dịch vụ nền', async t => {
    const out = await sandbox(t);
    assert.match(standalone(out), /GeoLab MV3/);
    const manifest = JSON.parse(await read(join(out, 'manifest.json')));
    assert.deepEqual(Object.keys(manifest).sort(), ['action', 'key', 'manifest_version', 'name', 'version']);
    assert.equal(manifest.manifest_version, 3);
    assert.equal(build.extensionOrigin(manifest.key), packageOrigins[1]);
    assert.notEqual(packageOrigins[0], packageOrigins[1]);
    assert.equal(manifest.action.default_popup, 'popup.html');
    assert.deepEqual((await readdir(out)).sort(), ['geolab', 'geolab.css', 'manifest.json', 'popup.html']);
    const popup = await read(join(out, 'popup.html'));
    assert.match(popup, /id="manualGeometryDrawBtn".*href="geolab\/index.html" target="_blank" rel="noopener noreferrer"/);
    assert.doesNotMatch(popup, /script|onclick|https?:\/\//i);
    const folder = join(out, 'geolab');
    assert.deepEqual((await readdir(folder)).sort(), [...editorFiles].sort());
    const index = await read(join(folder, 'index.html'));
    assert.match(index, /script-src 'self'.*frame-src http:\/\/127\.0\.0\.1:4174/);
    assert.doesNotMatch(index, /unsafe-|<script[^>]+https?:|on(?:click|load|error)=/i);
    for (const file of editorFiles.filter(f => f.endsWith('.mjs'))) {
        const js = await read(join(folder, file));
        assert.doesNotMatch(js, /\beval\s*\(|\bFunction\s*\(|\bimport\s*\(|deployggb|GGBApplet|chrome\.runtime/);
        for (const [, ref] of js.matchAll(/(?:from|import)\s*["']([^"']+\.mjs)["']/g)) {
            assert.ok(ref.startsWith('./') && editorFiles.includes(ref.slice(2)), file + ' → ' + ref);
        }
    }
    assert.throws(() => standalone(out), /EEXIST/);
    assert.throws(() => standalone(join(root, 'test-geolab')), /ngoài kho mã/);
    assert.equal(await read(join(out, 'popup.html')), popup);
});

test('Bộ đóng gói thanh bên chỉ chuyển hai liên kết GeoLab sang trình biên tập nội bộ', async t => {
    const out = await sandbox(t);
    await mkdir(out);
    for (const name of ['manifest.json', 'popup.html']) {
        await copyFile(join(source, name), join(out, name));
    }
    const original = await read(join(out, 'popup.html'));
    const manifest = JSON.parse(await read(join(out, 'manifest.json')));
    assert.equal(build.extensionOrigin(manifest.key), packageOrigins[0]);
    assert.equal(original.match(/data-geolab-entry/g)?.length, 2);
    await build.stageEditor(out);
    const result = await read(join(out, 'popup.html'));
    assert.equal(result.match(/href="geolab\/index.html"/g)?.length, 2);
    assert.equal(result.replaceAll('href="geolab/index.html"', 'href="http://127.0.0.1:4173/"'), original);
    assert.deepEqual(JSON.parse(await read(join(out, 'manifest.json'))), manifest);
    await writeFile(join(out, 'manifest.json'), JSON.stringify({ ...manifest, key: 'invalid' }));
    await assert.rejects(build.stageEditor(out), /ID/);
});

// Keep this source-only assertion mandatory, but independent of the actual
// packaging test so an incomplete checkout cannot hide a packaging regression.
test('GeoLab: thanh bên không còn gọi trình vẽ thủ công cũ', async () => {
    assert.doesNotMatch(await read(join(source, 'popup.js')), /runManualGeometryDrawFlow/);
});
