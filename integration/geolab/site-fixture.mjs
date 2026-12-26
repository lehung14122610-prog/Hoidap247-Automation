// Test-only staff page with synthetic identity. No admin dashboard, storage,
// providers or remote configuration are loaded.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { call, path } from './worker-fixture.mjs';

const admin = new URL('../../website/Deploys/admin/ai/', import.meta.url);
const page = [
    '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>GeoLab · kiểm thử</title>',
    '<script src="/site-demo.mjs" type="module"></script></head><body>',
    '<button id="login">Xác thực giả lập</button><input type="checkbox" id="defer">',
    '<button id="logout">Kết thúc phiên thử</button><button id="release" hidden>Hoàn tất kiểm tra giả lập</button><main>',
    '<div id="preserve">Thiết lập bên cạnh</div><div id="manual">',
    '<button id="geoSandboxRunBtn">Cũ</button><button id="geoSandboxLocalBtn">Thử</button>',
    '<textarea id="geoSandboxQuestionInput"></textarea><img id="geoSandboxPreviewImg" alt="">',
    '</div><p id="geoConfigSaveStatus">Đã lưu</p></main></body></html>',
].join('');

export async function startSite(port = 4175) {
    const host = '127.0.0.1';
    const modules = new Map();
    for (const name of ['bootstrap.mjs', 'geo-labs.mjs', 'bridge.mjs']) {
        modules.set('/' + name, await readFile(new URL(name, admin), 'utf8'));
    }
    modules.set('/site-demo.mjs', await readFile(new URL('./site-demo.mjs', import.meta.url), 'utf8'));
    // Supply no-op named exports for unrelated admin modules; don't execute
    // their real startup hooks in the fixture.
    const imports = /import\s*\{([^}]+)\}\s*from\s*'\.\/([\w-]+\.mjs)'/g;
    for (const [, list, file] of modules.get('/bootstrap.mjs').matchAll(imports)) {
        if (modules.has('/' + file)) continue;
        const names = list.split(',').map(s => s.trim()).filter(Boolean);
        if (!names.every(name => /^\w+$/.test(name))) throw Error('Unexpected import in fixture');
        modules.set('/' + file, names.map(name => 'export function ' + name + '() {}').join('\n'));
    }
    const server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
        if (req.headers.host !== host + ':' + server.address().port) return res.writeHead(404).end();
        if (req.method === 'GET' && req.url === '/') {
            return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
        }
        if (req.method === 'GET' && modules.has(req.url)) {
            return res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(modules.get(req.url));
        }
        if (req.method !== 'POST' || req.url !== path || req.headers['content-type'] !== 'application/json') {
            return res.writeHead(404).end();
        }
        try {
            const chunks = [];
            let size = 0;
            for await (const chunk of req) {
                size += chunk.byteLength;
                if (size > 160000) return res.writeHead(413).end();
                chunks.push(chunk);
            }
            const response = await call(Buffer.concat(chunks), 'contributor');
            res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(await response.text());
        } catch {
            res.writeHead(500).end();
        }
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
    });
    return { server, origin: 'http://' + host + ':' + server.address().port };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const { origin } = await startSite();
    console.log(origin + '/');
}
