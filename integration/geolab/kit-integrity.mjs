// Node-only integrity helpers. SHA-256 detects a changed file. Compare the outer
// ZIP digest from a trusted, separate channel before executing anything inside it.
import { createHash } from 'node:crypto';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const inventoryName = 'CONTENTS.sha256';
export const version = '2.1.0-test.2';
export const manifestVersion = '2.1.0.2';
export const source = 'https://www.geogebra.org/apps/deployggb.js';
export const kind = 'internal-test';
export const locked = 'BLOCKED · Chưa có bản thương mại. Cần kiểm tra độc lập giấy phép, nguồn GeoGebra và các điều kiện phát hành.';

export function enforceProfile(profile) {
    if (profile !== kind || process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
        throw Object.assign(new Error(locked), { exitCode: 78 });
    }
}

export function checkPolicy(raw) {
    // Pin everything, including null evidence fields. An edited JSON flag alone
    // must never grant distribution rights or select a different external URL.
    const expected = {
        format: 1, product: 'GeoLab Manual', version, manifestVersion, profile: kind,
        defaultRenderer: 'draft', evaluationSource: source,
        commercial: { status: 'blocked', licenseEvidence: null, sourceEvidence: null },
    };
    if (raw.replaceAll('\r\n', '\n').trimEnd() !== JSON.stringify(expected, null, 2)) {
        throw Object.assign(new Error(locked), { exitCode: 78 });
    }
    return expected;
}

export function checkNode() {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 15)) {
        throw Error('Cần Node.js 22.15 trở lên. Khuyến nghị Node.js 24 LTS.');
    }
}

export async function smallFile(path, max = 2 * 1024 * 1024) {
    const before = await lstat(path);
    if (!before.isFile() || before.size > max) throw Error('Tệp không hợp lệ hoặc quá lớn.');
    const handle = await open(path, 'r');
    try {
        const after = await handle.stat();
        if (!after.isFile() || after.size !== before.size || before.ino !== after.ino || before.dev !== after.dev) {
            throw Error('Tệp đã thay đổi trong lúc kiểm tra.');
        }
        const data = Buffer.alloc(after.size + 1);
        let used = 0;
        while (used < data.length) {
            const { bytesRead } = await handle.read(data, used, data.length - used, used);
            if (!bytesRead) break;
            used += bytesRead;
        }
        if (used !== after.size) throw Error('Độ dài tệp đã thay đổi.');
        return data.subarray(0, used);
    } finally { await handle.close(); }
}

export async function outputPath(root, output) {
    if (typeof output !== 'string' || !output.trim()) throw Error('Cần chỉ định đường dẫn đầu ra mới.');
    const abs = resolve(output);
    const name = basename(abs);
    if (!name || /[<>:"|?*\\\x00-\x1f]|[. ]$/.test(name) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) throw Error('Tên không phù hợp với Windows.');
    const dir = await realpath(dirname(abs));
    const dest = join(dir, name);
    const part = relative(await realpath(root), dest);
    if (!isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)) {
        throw Error('Chọn nơi lưu bên ngoài thư mục chương trình.');
    }
    return dest;
}

export function safeMember(name) {
    const parts = name.split('/');
    if (name.length > 160 || parts.length > 4 ||
        parts.some(s => !/^[a-z0-9][a-z0-9._-]*$/i.test(s) || s.endsWith('.') ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s))) {
        throw Error('Đường dẫn trong gói không hợp lệ.');
    }
}

export async function readTree(root) {
    const files = new Map(), seen = new Set();
    let bytes = 0;
    async function walk(dir, prefix) {
        const entries = await readdir(dir, { withFileTypes: true });
        if (entries.length === 0) throw Error('Thư mục trống ngoài danh mục.');
        for (const entry of entries) {
            const name = prefix + entry.name;
            safeMember(name);
            if (seen.has(name.toLowerCase()) || seen.size >= 192) throw Error('Danh sách tệp trùng hoặc quá lớn.');
            seen.add(name.toLowerCase());
            const path = join(dir, entry.name);
            if (entry.isDirectory()) await walk(path, name + '/');
            else if (entry.isFile()) {
                const data = await smallFile(path);
                bytes += data.length;
                if (bytes > 8 * 1024 * 1024) throw Error('Gói vượt kích thước cho phép.');
                files.set(name, data);
            } else throw Error('Gói không được chứa liên kết hoặc tệp đặc biệt.');
        }
    }
    await walk(root, '');
    return new Map([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

export const inventory = files => [...files.keys()].sort()
    .filter(path => path !== inventoryName)
    .map(path => digest(files.get(path)) + '  ' + path + '\n').join('');

export async function verifyKit(root) {
    const files = await readTree(root);
    const expected = files.get(inventoryName);
    if (!expected || !expected.equals(Buffer.from(inventory(files)))) {
        throw Error('Sai checksum hoặc thiếu/thừa tệp. Giải nén lại gói đã đối chiếu vào thư mục mới.');
    }
    checkPolicy(files.get('manual-policy.json')?.toString('utf8') ?? '');
    return files.size;
}

export function report(error) {
    const messages = {
        EADDRINUSE: 'Cổng 4173 hoặc 4174 đang bận. Đóng bản GeoLab cũ và kiểm tra tiến trình dùng cổng. Không tự dừng dịch vụ lạ.',
        EEXIST: 'Đích đã tồn tại. Chọn tên mới để giữ nguyên dữ liệu cũ.',
        ENOENT: 'Không tìm thấy tệp hoặc thư mục cha. Kiểm tra đường dẫn và giải nén đầy đủ.',
        EACCES: 'Không có quyền ghi hoặc đọc. Chọn thư mục thử của bạn.',
        EPERM: 'Hệ điều hành từ chối thao tác. Kiểm tra quyền, không tắt bảo vệ.',
    };
    // Editor diagnostics may contain a field name from the input. Do not echo
    // the submitted text or terminal control characters into CI logs.
    const doc = error.name === 'DiagramError' && /^[A-Z0-9_]+$/.test(error.code);
    const description = doc ? 'Bản vẽ không hợp lệ (' + error.code + '). Mở JSON trong trình biên tập để kiểm tra.' :
        messages[error.code] || error.message;
    console.error('GeoLab · ' + String(description).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 360));
    process.exitCode = error.exitCode || 1;
}
