/**
 * Phát hành extension (zip) trong KV.
 *
 *   release:<version>   → nội dung zip
 *   release:latest      → con trỏ JSON { version, filename, size, uploadedAt }
 *
 * Tên khoá KV KHÔNG BAO GIỜ lấy trực tiếp từ client: bản cũ cho phép `?file=<bất kỳ khoá KV nào>` nên có thể đọc
 * cả khoá bí mật. Ở đây chỉ nhận `version` hợp lệ (regex) hoặc tên tệp bản phát hành theo mẫu cố định.
 * Dữ liệu cũ (`latest.zip`, `latest_version`, `latest_filename`) vẫn được đọc như phương án dự phòng.
 */
import { MAX_RELEASE_SIZE } from './constants.js';
import { HttpError, getCorsHeaders } from './http.js';

const VERSION_PATTERN = /^\d{1,3}(\.\d{1,3}){1,3}$/;
const FILENAME_PATTERN = /^Hoidap247Automation-V(\d{1,3}(?:\.\d{1,3}){1,3})\.zip$/;
const LATEST_POINTER = 'release:latest';

export const releaseFilename = version => `Hoidap247Automation-V${version}.zip`;

function requireKv(env) {
    if (!env.EXTENSION_KV) throw new HttpError(503, 'Kho lưu trữ bản phát hành chưa được cấu hình (EXTENSION_KV).');
    return env.EXTENSION_KV;
}

/** Chuyển giá trị `file`/`version` do client gửi thành version hợp lệ; null = bản mới nhất. */
export function resolveRequestedVersion({ version, file } = {}) {
    if (version) {
        if (!VERSION_PATTERN.test(version)) throw new HttpError(400, 'Phiên bản không hợp lệ.');
        return version;
    }
    const match = typeof file === 'string' ? file.match(FILENAME_PATTERN) : null;
    return match ? match[1] : null;
}

export async function uploadRelease(request, env, version) {
    if (!VERSION_PATTERN.test(version || '')) throw new HttpError(400, 'Phiên bản không hợp lệ (ví dụ: 1.2.3).');
    const kv = requireKv(env);
    const declared = Number(request.headers.get('Content-Length') || 0);
    if (declared > MAX_RELEASE_SIZE) throw new HttpError(413, `Tệp quá lớn (tối đa ${Math.round(MAX_RELEASE_SIZE / 1024 / 1024)}MB).`);
    const data = await request.arrayBuffer();
    if (!data.byteLength) throw new HttpError(400, 'Tệp tải lên rỗng.');
    if (data.byteLength > MAX_RELEASE_SIZE) throw new HttpError(413, `Tệp quá lớn (tối đa ${Math.round(MAX_RELEASE_SIZE / 1024 / 1024)}MB).`);
    // Zip hợp lệ bắt đầu bằng "PK".
    const head = new Uint8Array(data, 0, 2);
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new HttpError(400, 'Tệp không phải định dạng .zip.');

    const filename = releaseFilename(version);
    const pointer = { version, filename, size: data.byteLength, uploadedAt: new Date().toISOString() };
    await kv.put(`release:${version}`, data);
    await kv.put(LATEST_POINTER, JSON.stringify(pointer));
    return pointer;
}

export async function getLatestRelease(env) {
    const kv = requireKv(env);
    const pointer = await kv.get(LATEST_POINTER, 'json');
    if (pointer?.version) return pointer;
    // Dữ liệu cũ
    const [version, filename] = await Promise.all([kv.get('latest_version'), kv.get('latest_filename')]);
    return version ? { version, filename: filename || releaseFilename(version), size: null, uploadedAt: null, legacy: true } : null;
}

export async function latestReleaseInfo(env, origin) {
    const latest = await getLatestRelease(env);
    if (!latest) return { release: null };
    return { release: { ...latest, downloadUrl: `${origin}/api/v2/releases/download?version=${encodeURIComponent(latest.version)}` } };
}

export async function downloadRelease(request, env, { version, file } = {}) {
    const kv = requireKv(env);
    const wanted = resolveRequestedVersion({ version, file });
    let body = null;
    let filename = null;
    if (wanted) {
        body = await kv.get(`release:${wanted}`, 'arrayBuffer');
        if (body) filename = releaseFilename(wanted);
    }
    if (!body) {
        const latest = await getLatestRelease(env);
        if (latest && !latest.legacy) {
            body = await kv.get(`release:${latest.version}`, 'arrayBuffer');
            filename = latest.filename;
        }
    }
    if (!body) { // bản đã upload trước khi đổi cấu trúc khoá
        body = await kv.get('latest.zip', 'arrayBuffer');
        filename = (await kv.get('latest_filename')) || 'extension.zip';
    }
    if (!body) throw new HttpError(404, 'Chưa có bản phát hành extension nào trên máy chủ. Vui lòng phát hành từ Dashboard Admin.');
    const headers = {
        ...getCorsHeaders(request),
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${String(filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`,
        'Content-Length': String(body.byteLength),
        'Cache-Control': 'public, max-age=300'
    };
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
}
