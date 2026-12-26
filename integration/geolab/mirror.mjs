// Standalone MV3 build over HTTP for browsers without an extension subsystem.
// Only the local manual build and the two public GeoLab pages are mounted.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalServers, editorFiles } from '../../geometry-lab-v2/serve.mjs';

const root = process.argv[2];
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3 || manifest.name !== 'GeoLab v2 · Thử nghiệm thủ công' ||
    manifest.permissions || manifest.background || manifest.content_scripts || manifest.host_permissions) {
    throw Error('Expected standalone manual build');
}
const { editor, renderer, editorOrigin } = createLocalServers(4173);
const files = new Set(['/popup.html', '/geolab.css', ...editorFiles.map(file => '/geolab/' + file)]);
const types = { html: 'text/html', css: 'text/css', mjs: 'text/javascript', json: 'application/json', md: 'text/plain' };
const mirror = createServer(async (req, res) => {
    if (!files.has(req.url)) return editor.emit('request', req, res);
    if (req.headers.host !== '127.0.0.1:4173' || req.method !== 'GET') return res.writeHead(404).end();
    try {
        const bytes = await readFile(join(root, req.url.slice(1)));
        res.writeHead(200, {
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'Content-Type': types[req.url.split('.').pop()] + '; charset=utf-8',
        }).end(bytes);
    } catch {
        res.writeHead(500).end();
    }
});
for (const [server, port] of [[mirror, 4173], [renderer, 4174]]) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
}
console.log(editorOrigin + '/');
