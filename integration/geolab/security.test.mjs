import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalog } from '../../geometry-lab-v2/catalog.mjs';
import { compile, forApplet } from '../../geometry-lab-v2/geometry.mjs';
import { validateRenderRequest } from '../../geometry-lab-v2/commands.mjs';
import { acceptsHello, packageOrigins, protocol } from '../../geometry-lab-v2/origins.mjs';
import { createLocalServers, editorFiles } from '../../geometry-lab-v2/serve.mjs';
import { extraCases } from './cases.mjs';
import { precisionCases } from './precision-cases.mjs';

function request(spec, scale = 1) {
    return { plan: forApplet(compile(spec)), scale };
}

test('102 constructions have a closed wire format with ordered references and a verified scale', () => {
    const samples = [...Object.values(catalog).flatMap(group => group.samples), ...extraCases, ...precisionCases];
    assert.equal(samples.length, 102);
    for (const { spec } of samples) {
        const plan = compile(spec);
        for (const scale of [1, 2]) {
            const body = structuredClone({ plan: forApplet(plan), scale });
            const result = validateRenderRequest(body);
            assert.deepEqual(result.commands, plan.items.map(o => o.command));
            assert.equal(result.ratio, plan.family === 'space' ? scale : 1);
            assert.doesNotMatch(JSON.stringify(body), /"(?:command|commands|expr|url|prompt|source|token|authorization)":/i);
        }
    }
});

test('Drop invalid requests and commands at the applet boundary before any runtime loads', () => {
    const spec = { version: 1, template: { kind: 'square', side: 3 } };
    const { plan } = request(spec);
    const first = plan.items[0];
    for (const bad of [
        null, { plan }, { plan, scale: 3 }, { plan, scale: true },
        { plan, scale: 1, source: '{}' }, { plan: { ...plan, command: 'raw' }, scale: 1 },
        { plan: { ...plan, grid: 'true' }, scale: 1 },
    ]) assert.throws(() => validateRenderRequest(bad), { code: 'COMMAND' });
    const reject = invalid => assert.throws(() => validateRenderRequest({ plan: invalid, scale: 1 }), { code: 'COMMAND' });
    for (const extra of [{ command: 'raw' }, { token: 'fake' }, { url: 'https://invalid.example/' },
        { aux: 'false' }, { expected: [0, NaN] }, { type: 'constructor' }]) {
        reject({ ...plan, items: [{ ...first, ...extra }, ...plan.items.slice(1)] });
    }
    for (const extra of [{ scale: 1 }, { w: 600 }, { xmin: -Infinity }, { h: 0 }, { extra: true }])
        reject({ ...plan, view: { ...plan.view, ...extra } });
    for (const item of [
        { id: 'G999', type: 'line', start: first.id, end: 'P998' },
        { id: 'G999', type: 'polygon', vertices: [first.id, 'P998', 'P999'] },
        { id: 'G999', type: 'parabola', focus: first.id, directrix: 'G999' },
        { id: 'f999', type: 'function', color: 0, tree: ['x'] },
    ]) reject({ ...plan, items: [...plan.items, item] });
    const graph = request({ version: 1, family: 'graph', objects: [{ id: 'f', type: 'function', expr: 'sin(x)' }] });
    graph.plan.items[0].tree = ['unsupported', ['x']];
    assert.throws(() => validateRenderRequest(graph), { code: 'AST' });
    const source = {};
    const hello = { source, origin: packageOrigins[1], ports: [{}], data: { hello: protocol, plan } };
    assert.equal(acceptsHello(hello, source, 4174), false);
});

// Use the production HTTP handlers with an in-memory request. The default
// editor/renderer pair is also exercised through Chromium on ports 4173/4174.
function response(server, port, url) {
    const headers = {};
    return new Promise(resolve => {
        server.emit('request', { method: 'GET', headers: { host: '127.0.0.1:' + port }, url }, {
            setHeader(key, value) { headers[key.toLowerCase()] = value; },
            writeHead(status) { this.status = status; return this; },
            end(body) { resolve({ headers, body: body?.toString(), status: this.status }); },
        });
    });
}
function policy(page) {
    const headers = page.headers;
    assert.equal(page.status, 200);
    assert.equal(headers['referrer-policy'], 'no-referrer');
    assert.equal(headers['cache-control'], 'no-store');
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['access-control-allow-origin'], undefined);
    const raw = headers['content-security-policy'];
    assert.doesNotMatch(raw, /\*|unsafe-eval|wasm-unsafe-eval/);
    const entries = raw.split(';').map(part => part.trim().split(/\s+/)).filter(([key]) => key);
    const directives = Object.fromEntries(entries.map(([key, ...values]) => [key, values]));
    for (const key of ['default-src', 'base-uri', 'object-src', 'form-action'])
        assert.deepEqual(directives[key], ["'none'"]);
    return directives;
}

test('Default editor and renderer have distinct CSP policies and an exact origin allowlist', async () => {
    const { editor, renderer } = createLocalServers();
    const local = policy(await response(editor, 4173, '/'));
    assert.deepEqual(local['script-src'], ["'self'"]);
    assert.deepEqual(local['connect-src'], ["'self'"]);
    assert.deepEqual(local['frame-ancestors'], ["'none'"]);
    assert.deepEqual(local['frame-src'], ['http://127.0.0.1:4174']);
    const applet = policy(await response(renderer, 4174, '/applet.html'));
    const cdn = 'https://www.geogebra.org/apps/';
    assert.deepEqual(applet['frame-ancestors'], ['http://127.0.0.1:4173', ...packageOrigins]);
    assert.deepEqual(applet['script-src'], ["'self'", "'unsafe-inline'", cdn]);
    assert.deepEqual(applet['connect-src'], [cdn]);
    assert.deepEqual(applet['frame-src'], ["'self'", 'blob:']);
    for (const file of ['index.html', 'app.mjs', 'manual.mjs', 'SYSTEM_PROMPT.md', 'schema.json'])
        assert.equal((await response(renderer, 4174, '/' + file)).status, 404);
});

test('Manual drawing sources use no dynamic code or HTML sinks and only one fixed applet loader', () => {
    const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
    const scripts = [...editorFiles.filter(file => file.endsWith('.mjs')), 'applet.mjs']
        .map(file => 'geometry-lab-v2/' + file);
    scripts.push('website/Deploys/admin/ai/geo-labs.mjs', 'server/src/lib/geolab-manual.js');
    for (const file of scripts) {
        const code = read(file);
        assert.doesNotMatch(code, /\b(?:eval|Function|import)\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write\s*\(/, file);
        assert.doesNotMatch(code, /(?:localStorage|sessionStorage|document\.cookie|chrome\.runtime|sendBeacon)\b/, file);
        if (file.endsWith('/applet.mjs')) {
            assert.match(code, /script\.src = "https:\/\/www\.geogebra\.org\/apps\/deployggb\.js"/);
            assert.equal(code.match(/\.src\s*=/g)?.length, 1);
            assert.ok(code.indexOf('validateRenderRequest(request)') < code.indexOf('await start('));
        } else assert.doesNotMatch(code, /deployggb|createElement\(["']script/i, file);
    }
});
