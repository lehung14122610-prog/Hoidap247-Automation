// Independent manual kit only. No full extension build, obfuscator, credentials,
// API, dependency installer, publish step or executable from a third party.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import build from '../../extension/geolab-build.cjs';
import { appletFiles, editorFiles } from '../../geometry-lab-v2/local-servers.mjs';
import {
    checkNode, checkPolicy, digest, enforceProfile, inventory, inventoryName, manifestVersion,
    outputPath, readTree, report, safeMember, smallFile, source, version,
} from './kit-integrity.mjs';
import { billOfMaterials } from './kit-sbom.mjs';
import { pack } from './kit-zip.mjs';

const home = dirname(fileURLToPath(import.meta.url));
const root = join(home, '../..');
const name = 'GeoLab-Manual-v' + version;
const help = 'Dùng build --profile internal-test --out <thư mục mới> hoặc verify --file <ZIP> --sha256 <64 ký tự hex>.';
const normalize = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll('\r\n', '\n');
const from = async (dir, file) => normalize(await smallFile(join(dir, file)));
const json = obj => JSON.stringify(obj, null, 2) + '\n';

function labelEditor(html, web = false) {
    const result = html.replace('<html lang="vi">', '<html lang="vi" data-geolab-kit="test">')
        .replace('<span class="tag">v2</span>', '<span class="tag">Nội bộ · ' + version + '</span>')
        .replace(/<p id="localRenderer" hidden>[^]*?<\/p>/,
            '<p id="localRenderer" hidden>Giữ <strong>Start-GeoLab.cmd</strong> mở. Bản nháp hoạt động ngoại tuyến. ' +
            'Chỉ bật applet khi được phép theo hướng dẫn đi kèm. Nếu Chrome chặn khung, lưu JSON rồi ' +
            '<a href="http://127.0.0.1:4173/" target="_blank" rel="noopener noreferrer">mở bản web cục bộ</a>.</p>');
    if (!result.includes('data-geolab-kit="test"') || !result.includes('Start-GeoLab.cmd') ||
        !result.includes('Nội bộ · ' + version)) throw Error('Giao diện đã thay đổi. Cần kiểm tra lại hướng dẫn.');
    // The packaged web editor receives its active profile only from the loopback server.
    return web ? result.replace('<p id="localRenderer"', '<p id="kitMode" role="note">Chế độ thử nội bộ.</p>\n      <p id="localRenderer"') : result;
}

async function assemble(dir, policy) {
    const extension = join(dir, 'extension');
    await build.buildManual(extension);
    const standalone = await readTree(extension);
    const entries = new Set(['popup.html', 'manifest.json', 'geolab.css', ...editorFiles.map(f => 'geolab/' + f)]);
    if (standalone.size !== entries.size || [...standalone.keys()].some(f => !entries.has(f))) {
        throw Error('Phát hiện tệp ngoài phạm vi tiện ích thủ công.');
    }
    const manifest = JSON.parse(standalone.get('manifest.json'));
    if (manifest.version !== manifestVersion || manifest.manifest_version !== 3 ||
        Object.keys(manifest).sort().join() !== 'action,key,manifest_version,name,version' ||
        Object.keys(manifest.action).join() !== 'default_popup' || manifest.action.default_popup !== 'popup.html') {
        throw Error('Manifest không đúng cấu hình tối thiểu.');
    }
    const files = new Map();
    const put = (path, value) => {
        safeMember(path);
        if (files.has(path) || /\.(?:zip|ggb|wasm|exe|dll|node|pem|key|png)$/i.test(path))
            throw Error('Tệp không phù hợp trong gói thủ công.');
        files.set(path, Buffer.from(value));
    };
    const manual = await from(home, 'MANUAL_WINDOWS.md');
    for (const [key, data] of standalone) {
        const value = normalize(data);
        if (key.endsWith('.mjs') && /\b(?:eval|Function|import)\s*\(|deployggb|GGBApplet|chrome\.runtime/.test(value)) {
            throw Error('Không chấp nhận mã động hay trình tải applet trong MV3.');
        }
        if (key.endsWith('.html') && /<script[^>]+https?:|\son\w+=|unsafe-(inline|eval)/i.test(value)) {
            throw Error('HTML không phù hợp với CSP của tiện ích.');
        }
        if (key === 'geolab/index.html' && !value.includes("script-src 'self'")) throw Error('Thiếu CSP editor.');
        put('extension/' + key, key === 'geolab/index.html' ? labelEditor(value) : key === 'geolab/README.md' ? manual : value);
    }
    const runtime = new Set([...editorFiles, ...appletFiles, 'local-servers.mjs', 'draft-frame.mjs']);
    for (const key of runtime) {
        if (!/^[a-z0-9][a-z0-9_.-]*\.(mjs|html|json|md|css)$/i.test(key)) throw Error('Sai tệp runtime.');
        const value = await from(join(root, 'geometry-lab-v2'), key);
        if (key === 'applet.mjs' && (!value.includes('script.src = "' + source + '"') ||
            (value.match(/https:\/\//g) || []).length !== 1)) throw Error('Nguồn applet thử chưa được đối chiếu.');
        put('runtime/' + key, key === 'index.html' ? labelEditor(value, true) : key === 'README.md' ? manual : value);
    }
    put('launcher.mjs', await from(home, 'kit-launcher.mjs'));
    put('kit-integrity.mjs', await from(home, 'kit-integrity.mjs'));
    put('manual-policy.json', json(policy));
    put('MANUAL_WINDOWS.md', manual);
    put('Start-GeoLab.cmd', [
        '@echo off', 'setlocal DisableDelayedExpansion', 'set "NODE_BIN="',
        'for %%I in (node.exe) do set "NODE_BIN=%%~$PATH:I"',
        'if not defined NODE_BIN (echo Install Node.js 24 LTS on PATH. See MANUAL_WINDOWS.md. & pause & exit /b 1)',
        '"%NODE_BIN%" "%~dp0launcher.mjs" start', 'if errorlevel 1 (pause & exit /b 1)', 'exit /b 0', '',
    ].join('\r\n'));
    const sbom = json(billOfMaterials(files));
    put('SBOM.cdx.json', sbom);
    put(inventoryName, inventory(files));
    return { files, sbom };
}

async function create(profile, output) {
    enforceProfile(profile);
    const policy = checkPolicy(await from(home, 'manual-policy.json'));
    const destination = await outputPath(root, output);
    const work = await mkdtemp(join(tmpdir(), 'geolab-manual-'));
    try {
        const { files, sbom } = await assemble(work, policy);
        const bytes = pack(files, name);
        const sha256 = digest(bytes);
        const filename = name + '.zip';
        const options = { flag: 'wx', mode: 0o600 };
        await mkdir(destination, { mode: 0o700 });
        await writeFile(join(destination, name + '.sha256.txt'), sha256 + '  ' + filename + '\n', options);
        await writeFile(join(destination, name + '.cdx.json'), sbom, options);
        await writeFile(join(destination, filename), bytes, options);
        console.log(JSON.stringify({ product: name, profile, file: filename, files: files.size, bytes: bytes.length, sha256 }));
    } finally {
        await rm(work, { recursive: true, force: true });
    }
}

async function main(args) {
    checkNode();
    if (args.includes('production') || args.includes('--production')) enforceProfile('production');
    const [action, key1, value, key2, target] = args;
    if (args.length !== 5) throw Error(help);
    if (action === 'build' && key1 === '--profile' && key2 === '--out') return create(value, target);
    if (action === 'verify' && key1 === '--file' && key2 === '--sha256') {
        if (!/^[0-9a-f]{64}$/i.test(target)) throw Error(help);
        if (digest(await smallFile(value, 12 * 1024 * 1024)) !== target.toLowerCase()) throw Error('SHA-256 không khớp. Không chạy gói.');
        console.log('PASS SHA-256 ' + target.toLowerCase());
        return;
    }
    throw Error(help);
}

main(process.argv.slice(2)).catch(report);
