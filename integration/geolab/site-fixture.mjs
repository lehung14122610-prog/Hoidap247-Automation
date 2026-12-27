// Test-only staff page with synthetic identity. No admin dashboard, storage,
// providers or remote configuration are loaded.
import { createServer } from 'node:http';
import { siteModules } from './site-modules.mjs';
import { pathToFileURL } from 'node:url';
import { fixtureWorker, path } from './worker-fixture.mjs';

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

export async function startSite(port = 4175, bundle = null) {
    const host = '127.0.0.1';
    const modules = bundle ? new Map([['/site-demo.mjs', bundle.site]]) : await siteModules();
    const worker = bundle?.worker ?? fixtureWorker;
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
            const headers = { 'Content-Type': 'application/json', 'X-Fixture-Role': 'contributor' };
            if (req.headers.origin) headers.Origin = req.headers.origin;
            const target = 'http://' + host + ':' + server.address().port + path;
            const response = await worker.fetch(new Request(target, {
                method: 'POST', headers, body: Buffer.concat(chunks),
            }), {}, {});
            res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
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
    let bundle;
    if (process.argv[2] === '--esbuild') {
        const { bundleFixtures } = await import('./bundle-fixture.mjs');
        bundle = await bundleFixtures(process.argv[3]);
    }
    const { origin } = await startSite(4175, bundle);
    console.log(origin + '/');
}
