import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { checkPolicy, digest, kind, manifestVersion, safeMember, source, version } from './kit-integrity.mjs';
import { pack } from './kit-zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, 'package.mjs');
const raw = readFileSync(join(here, 'manual-policy.json'), 'utf8');
const policy = checkPolicy(raw);
const name = 'GeoLab-Manual-v' + version;
const drawing = Buffer.from('\ufeff{"version":1,\r\n "template":{"kind":"square","side":3}}\r\n');
const file = (dir, part) => readFileSync(join(dir, part));
const temp = t => {
    const root = mkdtempSync(join(tmpdir(), 'GeoLab kiểm thử '));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
};

function run(cmd, args, expected = 0, env = 'test') {
    const r = spawnSync(process.execPath, [cmd, ...args], {
        encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, NODE_ENV: env },
    });
    assert.ifError(r.error);
    assert.equal(r.status, expected, r.stderr || r.stdout);
    if (!expected) assert.equal(r.stderr, '');
    return expected ? r.stderr.trim() : r.stdout.trim();
}

function build(root, sub) {
    const dir = join(root, sub);
    const meta = JSON.parse(run(cli, ['build', '--profile', kind, '--out', dir]));
    const archive = join(dir, name + '.zip');
    const data = readFileSync(archive);
    assert.deepEqual(meta, { product: name, profile: kind, file: name + '.zip',
        files: meta.files, bytes: data.length, sha256: digest(data) });
    assert.equal(String(file(dir, name + '.sha256.txt')), meta.sha256 + '  ' + meta.file + '\n');
    return { dir, archive, data, meta };
}

// Inspect only trusted in-memory output from the builder started by this test.
// The independent Python smoke test additionally checks the ZIP central directory.
function unpack(root, kit) {
    const folder = join(root, name);
    mkdirSync(folder);
    const { data, meta } = kit;
    let i = 0;
    const paths = [];
    while (data.readUInt32LE(i) === 0x04034b50) {
        assert.equal(data.readUInt16LE(i + 8), 0);
        assert.equal(data.readUInt16LE(i + 10), 0);
        assert.equal(data.readUInt16LE(i + 12), 33);
        const length = data.readUInt32LE(i + 18);
        assert.equal(data.readUInt32LE(i + 22), length);
        const start = i + 30 + data.readUInt16LE(i + 26);
        const entry = data.subarray(i + 30, start).toString('utf8');
        assert.ok(entry.startsWith(name + '/'));
        const key = entry.slice(name.length + 1);
        safeMember(key);
        const bytes = data.subarray(start, start + length);
        assert.equal(data.readUInt32LE(i + 14), crc32(bytes));
        const target = join(folder, key);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes, { flag: 'wx' });
        paths.push(key);
        i = start + length;
    }
    assert.equal(data.readUInt32LE(i), 0x02014b50);
    assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50);
    assert.equal(data.readUInt16LE(data.length - 12), paths.length);
    assert.equal(paths.length, meta.files);
    assert.deepEqual(paths, [...paths].sort());
    return { paths, folder, launch: join(folder, 'launcher.mjs') };
}

test('Builder and launcher refuse commercial profiles and modified policy before creating output', t => {
    const root = temp(t);
    const dest = join(root, 'commercial');
    for (const [profile, env] of [['production','test'], ['release','test'], [kind,'Production'], [kind,' production ']]) {
        assert.match(run(cli, ['build','--profile',profile,'--out',dest], 78, env), /BLOCKED/);
        assert.ok(!existsSync(dest));
    }
    for (const changed of [{ profile: 'release' }, { evaluationSource: 'https://fixture.invalid/' },
        { commercial: { ...policy.commercial, status: 'approved' } }, { defaultRenderer: 'geogebra-test' },
        { commercial: { ...policy.commercial, licenseEvidence: 'test' } }, { extra: true }]) {
        assert.throws(() => checkPolicy(JSON.stringify({ ...policy, ...changed }, null, 2)), { exitCode: 78 });
    }
    assert.deepEqual(checkPolicy(raw.replace(/\r?\n/g, '\r\n')), policy);
    const { launch } = unpack(root, build(root, 'ok'));
    assert.match(run(launch, ['start'], 78, 'production'), /BLOCKED/);
    assert.match(run(launch, ['start','--renderer','production'], 78), /BLOCKED/);
    assert.match(run(launch, ['start','--renderer','https://fixture.invalid'], 1), /Lệnh hợp lệ/);
});

test('ZIP is deterministic across destinations and cannot overwrite source or previously built output', t => {
    const parent = temp(t);
    const a = build(parent, 'lần 1'), b = build(parent, 'lần 2');
    assert.ok(a.data.equals(b.data));
    assert.match(run(cli, ['verify','--file',a.archive,'--sha256',a.meta.sha256.toUpperCase()]), /PASS/);
    assert.match(run(cli, ['verify','--file',a.archive,'--sha256','0'.repeat(64)], 1), /không khớp/);
    assert.match(run(cli, ['build','--profile',kind,'--out',a.dir], 1), /đã tồn tại/);
    assert.match(run(cli, ['build','--profile',kind,'--out',resolve(here, 'inside')], 1), /bên ngoài/);
    assert.ok(a.data.equals(readFileSync(a.archive)));
});

test('ZIP has a minimal manual MV3 popup, local-only editor scripts and matching CycloneDX file inventory', t => {
    const root = temp(t);
    const kit = build(root, 'out');
    const { paths, folder, launch } = unpack(root, kit);
    assert.match(run(launch, ['verify']), /PASS GeoLab/);
    const manifest = JSON.parse(file(folder, 'extension/manifest.json'));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, manifestVersion);
    assert.deepEqual(Object.keys(manifest).sort(), ['action','key','manifest_version','name','version']);
    assert.deepEqual(manifest.action, { default_popup: 'popup.html' });
    assert.equal(String(file(folder, 'extension/popup.html')).match(/<a /g).length, 1);
    assert.doesNotMatch(String(file(folder, 'extension/popup.html')), /<script|https?:\/\//);
    assert.match(String(file(folder, 'extension/geolab/index.html')), /script-src 'self'/);
    assert.match(String(file(folder, 'runtime/index.html')), /id="kitMode"/);
    for (const k of paths) {
        assert.doesNotMatch(k, /(?:node_modules|deployggb|\.wasm|vendor|\.zip|\.ggb|\.env|\.exe|\.pem|\.dll|\.key|admin|worker|popup\.js|\/server\/)/i);
        if (k.startsWith('extension/') && k.endsWith('.mjs')) {
            assert.doesNotMatch(String(file(folder, k)), /\b(?:eval|Function|import)\s*\(|deployggb|GGBApplet|chrome\.runtime/);
        }
    }
    assert.match(String(file(folder, 'Start-GeoLab.cmd')), /%%~\$PATH:I/);
    assert.ok(file(folder, 'SBOM.cdx.json').equals(file(kit.dir, name + '.cdx.json')));
    const bom = JSON.parse(file(folder, 'SBOM.cdx.json'));
    assert.equal(bom.bomFormat, 'CycloneDX');
    assert.equal(bom.specVersion, '1.5');
    assert.equal(bom.metadata.component.version, version);
    assert.deepEqual(bom.services.map(x => x.endpoints), [[source]]);
    const entries = bom.components.filter(c => c.type === 'file');
    assert.deepEqual(entries.map(c => c.name), paths.filter(k => !['CONTENTS.sha256','SBOM.cdx.json'].includes(k)));
    assert.equal(bom.components.length - entries.length, 2);
    for (const c of entries) assert.deepEqual(c.hashes, [{ alg: 'SHA-256', content: digest(file(folder, c.name)) }]);
    assert.deepEqual(bom.dependencies[0].dependsOn, [...bom.components, ...bom.services].map(c => c['bom-ref']));
});

test('ZIP rejects ambiguous, reserved, absolute and duplicate Windows member names', () => {
    for (const bad of ['', '../a', '/a', 'a\\b', 'a//b', 'a/./b', 'a/../b', 'a/b/c/d/e', 'a.', 'CON.cmd',
        'd/lpt1.json', 'aux', 'C:/a', 'a:b', 'x'.repeat(161)]) assert.throws(() => safeMember(bad));
    assert.throws(() => pack(new Map([['file', drawing], ['FILE', drawing]]), name), /Trùng/);
    assert.throws(() => pack(new Map([['hey', drawing]]), '../root'));
    assert.throws(() => pack(new Map(), name));
});

test('Unpacked launcher checks the inventory before using any drawing modules', t => {
    const root = temp(t);
    const { folder, launch } = unpack(root, build(root, 'out'));
    const target = join(folder, 'runtime/manual.mjs');
    const before = readFileSync(target);
    writeFileSync(target, '// damaged file');
    assert.match(run(launch, ['start'], 1), /checksum/);
    writeFileSync(target, before);
    writeFileSync(join(folder, 'surprise.js'), '// unexpected file');
    assert.match(run(launch, ['verify'], 1), /checksum/);
});

test('CLI verifies a drawing and preserves UTF-8 BOM and CRLF through an external byte-exact backup', t => {
    const root = temp(t);
    const { folder, launch } = unpack(root, build(root, 'out'));
    const draft = join(root, 'hình gốc.json'), backup = join(root, 'bản sao'), copy = join(root, 'mở lại.json');
    writeFileSync(draft, drawing);
    const summary = JSON.parse(run(launch, ['check', draft]));
    assert.equal(summary.ok, true);
    assert.equal(summary.points, 4);
    assert.ok(!Object.hasOwn(summary, 'objects'));
    assert.match(run(launch, ['backup', draft, join(folder, 'backup')], 1), /bên ngoài/);
    assert.ok(run(launch, ['backup', draft, backup]).includes(digest(drawing)));
    assert.match(run(launch, ['backup', draft, backup], 1), /đã tồn tại/);
    assert.match(run(launch, ['restore', backup, join(backup, 'new.json')], 1), /bên ngoài/);
    assert.match(run(launch, ['restore', backup, draft], 1), /đã tồn tại/);
    assert.ok(run(launch, ['restore', backup, copy]).includes(digest(drawing)));
    assert.ok(readFileSync(copy).equals(drawing) && readFileSync(draft).equals(drawing));
    assert.equal(run(launch, ['check', draft]), run(launch, ['check', copy]));
    writeFileSync(join(backup, 'drawing.json'), Buffer.concat([drawing, Buffer.from(' ')]));
    assert.match(run(launch, ['restore', backup, join(root, 'bad.json')], 1), /checksum/);
    assert.ok(!existsSync(join(root, 'bad.json')));
});

test('CLI rejects malformed, oversize and duplicate JSON without printing submitted content', t => {
    const root = temp(t);
    const { launch } = unpack(root, build(root, 'out'));
    const draft = join(root,'test.json'), out = join(root, 'invalid');
    for (const content of [Buffer.from([255]), '{', '{"version":1,"EXAMPLE_PRIVATE":1,"EXAMPLE_PRIVATE":2}', ' '.repeat(160001)]) {
        writeFileSync(draft, content);
        const msg = run(launch, ['backup', draft, out], 1);
        assert.doesNotMatch(msg, /EXAMPLE_PRIVATE|\r|\n|\x1b/);
        assert.ok(!existsSync(out));
    }
});
