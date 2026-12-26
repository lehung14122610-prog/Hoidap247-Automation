// Auth is enforced by the router. This operation never calls a provider, reads
// credentials, persists input, spends credits or returns executable content.
import { MAX_LENGTH, DiagramError } from '../../../geometry-lab-v2/contract.mjs';
import { prepareManual, manualSummary } from '../../../geometry-lab-v2/manual.mjs';

const maxBytes = 4 * MAX_LENGTH;
const error = (status, code, message) => ({ status, body: { ok: false, code, error: message } });
const tooLarge = () => error(413, 'SIZE', 'Dữ liệu vượt giới hạn 40.000 ký tự.');

async function readSpec(request) {
    const length = request.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0, text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBytes) return null;
            text += decoder.decode(value, { stream: true });
            if (text.length > MAX_LENGTH) return null;
        }
        return text + decoder.decode();
    } finally {
        try { await reader.cancel(); } catch { /* Body already closed. */ }
        reader.releaseLock();
    }
}

export async function validateManualGeometry(request) {
    if (request.method !== 'POST') return error(405, 'METHOD', 'Chỉ hỗ trợ POST.');
    const type = request.headers.get('content-type') || '';
    if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(type.trim()) ||
        !['identity', null].includes(request.headers.get('content-encoding'))) {
        return error(415, 'CONTENT_TYPE', 'Cần gửi JSON UTF-8.');
    }
    let raw;
    try { raw = await readSpec(request); }
    catch { return error(400, 'ENCODING', 'Không đọc được dữ liệu UTF-8.'); }
    if (raw === null || raw.length > MAX_LENGTH) return tooLarge();
    // Require plain JSON over HTTP. The interactive editor also assists with
    // pasted Markdown fences. Duplicate keys are checked before compilation.
    if (!raw.trimStart().startsWith('{')) return error(400, 'JSON', 'Cần một đối tượng JSON.');
    try {
        const plan = prepareManual(raw, { width: 900, height: 600 });
        return { status: 200, body: manualSummary(plan) };
    } catch (e) {
        // Some editor diagnostics include input fragments. Never reflect them.
        if (e instanceof DiagramError) {
            const syntax = ['JSON', 'DUPLICATE_KEY', 'SCHEMA'].includes(e.code);
            return error(syntax ? 400 : 422, e.code,
                syntax ? 'JSON không đúng schema GeoLab v2.' : 'Dữ kiện không dựng được. Xem chi tiết trong trình biên tập.');
        }
        return error(500, 'GEOLAB', 'Không kiểm tra được hình lúc này.');
    }
}
