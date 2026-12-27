// This launcher ships only inside the standalone internal kit.
import { mkdir, readdir, writeFile, lstat, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNode, digest, enforceProfile, kind, outputPath, report, smallFile, verifyKit, version } from './kit-integrity.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const help = 'Lệnh hợp lệ: verify | start [--renderer geogebra-test] | check <tệp.json> | backup <tệp.json> <thư mục mới> | restore <thư mục sao lưu> <tệp mới.json>';
const jsonFile = async path => {
    if (!/\.json$/i.test(path)) throw Error('Chỉ nhận tệp .json của GeoLab.');
    const data = await smallFile(path, 160000);
    const { decodeDocument } = await import('./runtime/document.mjs');
    const raw = decodeDocument(data);
    return { data, raw };
};
const meta = data => JSON.stringify({
    format: 'geolab-manual-backup', version: 1, specVersion: 1, file: 'drawing.json',
    bytes: data.byteLength, sha256: digest(data),
}, null, 2) + '\n';

async function backup(file, folder) {
    const { data } = await jsonFile(file);
    const target = await outputPath(root, folder);
    await mkdir(target, { mode: 0o700 });
    await writeFile(join(target, 'drawing.json'), data, { flag: 'wx', mode: 0o600 });
    await writeFile(join(target, 'backup.json'), meta(data), { flag: 'wx', mode: 0o600 });
    console.log('Đã sao lưu nguyên bản. SHA-256 ' + digest(data));
}

async function restore(folder, file) {
    const from = resolve(folder);
    if (!(await lstat(from)).isDirectory() || (await readdir(from)).sort().join('|') !== 'backup.json|drawing.json') {
        throw Error('Thư mục sao lưu không đúng định dạng.');
    }
    const { data } = await jsonFile(join(from, 'drawing.json'));
    const recorded = await smallFile(join(from, 'backup.json'), 2048);
    if (!recorded.equals(Buffer.from(meta(data)))) throw Error('Sai phiên bản hoặc checksum của bản sao lưu.');
    const target = await outputPath(root, file);
    if (!/\.json$/i.test(target) || dirname(target) === await realpath(from)) {
        throw Error('Chọn tệp .json mới bên ngoài thư mục sao lưu.');
    }
    await writeFile(target, data, { flag: 'wx', mode: 0o600 });
    console.log('Đã phục hồi tệp mới. SHA-256 ' + digest(data));
}

async function main([action, ...args]) {
    checkNode();
    if (action === 'production' || args.includes('production')) enforceProfile('production');
    if (action !== 'verify') enforceProfile(kind);
    const count = await verifyKit(root);
    if (action === 'verify' && !args.length) {
        console.log('PASS GeoLab ' + version + ' · ' + count + ' tệp · nội bộ, không phát hành');
        return;
    }
    if (action === 'check' && args.length === 1) {
        const { raw } = await jsonFile(args[0]);
        const { prepareManual, manualSummary } = await import('./runtime/manual.mjs');
        console.log(JSON.stringify(manualSummary(prepareManual(raw))));
        return;
    }
    if (action === 'backup' && args.length === 2) return backup(...args);
    if (action === 'restore' && args.length === 2) return restore(...args);
    if (action !== 'start' || (args.length && !(args.length === 2 &&
        args[0] === '--renderer' && args[1] === 'geogebra-test'))) throw Error(help);
    const mode = args[1] ?? 'draft';
    const { start } = await import('./runtime/local-servers.mjs');
    const live = await start(4173, mode);
    console.log('GeoLab ' + version + ' · ' + (mode === 'draft' ?
        'Bản nháp ngoại tuyến. Không tải applet.' :
        'Đánh giá phi thương mại. Chỉ bấm Dựng khi đã có quyền dùng GeoGebra.'));
    console.log('Mở ' + live.editorOrigin + '/ · Giữ cửa sổ này mở. Dừng bằng Ctrl+C.');
    process.once('SIGINT', live.close);
    process.once('SIGTERM', live.close);
}

main(process.argv.slice(2)).catch(report);
