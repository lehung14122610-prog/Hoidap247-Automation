import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalServers, start } from '../../geometry-lab-v2/local-servers.mjs';

async function boot(t, mode) {
    // Avoid reusing a pooled keep-alive socket from the previous closed server.
    const first = mode === 'geogebra-test' ? 47831 : 47811;
    for (let port = first; port < first + 20; port += 2) {
        try {
            const live = await start(port, mode);
            t.after(live.close);
            return live;
        } catch (e) {
            if (e.code !== 'EADDRINUSE') throw e;
        }
    }
    assert.fail('No free temporary loopback pair');
}

test('A fresh kit starts with an offline renderer that cannot serve the GeoGebra loader', async t => {
    const { editorOrigin, frameOrigin } = await boot(t);
    const frame = await fetch(frameOrigin + '/applet.html');
    assert.equal(frame.status, 200);
    const policy = frame.headers.get('content-security-policy');
    assert.match(policy, /script-src 'self'; connect-src 'none'/);
    assert.doesNotMatch(policy, /geogebra|unsafe|chrome-extension/);
    assert.match(await frame.text(), /draft-frame\.mjs/);
    const code = await (await fetch(frameOrigin + '/draft-frame.mjs')).text();
    assert.match(code, /acceptsHello\(event, parent/);
    assert.doesNotMatch(code, /fetch\(|https:|\.onmessage/);
    for (const path of ['applet.mjs', 'app.mjs', 'commands.mjs', 'index.html', 'local-servers.mjs', 'manual-policy.json'])
        assert.equal((await fetch(frameOrigin + '/' + path)).status, 404);
    assert.equal((await fetch(editorOrigin + '/local-servers.mjs')).status, 404);
    assert.equal((await fetch(editorOrigin + '/app.mjs')).status, 200);
    assert.equal((await fetch(frameOrigin + '/applet.html', { method: 'POST', body: 'no' })).status, 404);
});

test('Opt-in renderer remains on its own origin and only the official test loader is configured', async t => {
    const { editorOrigin, frameOrigin } = await boot(t, 'geogebra-test');
    const frame = await fetch(frameOrigin + '/applet.html');
    assert.match(await frame.text(), /applet\.mjs/);
    assert.match(frame.headers.get('content-security-policy'), /https:\/\/www\.geogebra\.org\/apps\//);
    assert.equal((await fetch(frameOrigin + '/draft-frame.mjs')).status, 404);
    assert.equal((await fetch(editorOrigin + '/applet.mjs')).status, 404);
    const js = await (await fetch(frameOrigin + '/applet.mjs')).text();
    assert.equal(js.match(/https:\/\//g).length, 1);
    assert.match(js, /https:\/\/www\.geogebra\.org\/apps\/deployggb\.js/);
});

test('Unknown modes, deployment environments and implicit production builds fail closed', async t => {
    for (const mode of ['pro', 'production', null, 'custom', 1, 'https://fixture.invalid/'])
        assert.throws(() => createLocalServers(4173, mode), /nội bộ/);
    const root = await mkdtemp(join(tmpdir(), 'kit-production-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const output = join(root, 'package');
    const run = args => execFileSync(process.execPath, args, {
        cwd: new URL('../../', import.meta.url), env: { ...process.env, NODE_ENV: 'production' },
        stdio: 'pipe', timeout: 4500,
    });
    assert.throws(() => run(['extension/build.js', '--geolab-only', output]), /nội bộ/);
    assert.throws(() => run(['geometry-lab-v2/serve.mjs', '47871']), /nội bộ/);
    await assert.rejects(readFile(join(output, 'manifest.json')), { code: 'ENOENT' });
});
