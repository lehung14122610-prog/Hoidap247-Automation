import { WEB_ORIGINS } from './constants.js';

export class HttpError extends Error {
    /** `extra` (object) được trộn vào JSON lỗi; truyền chuỗi sẽ được hiểu là `code`. */
    constructor(status, message, extra) {
        super(message);
        this.status = status;
        if (typeof extra === 'string') this.extra = { code: extra };
        else if (extra && typeof extra === 'object') this.extra = extra;
    }
}
// `env` của Worker là cùng một object cho mọi request trong isolate nên có thể giữ ở module.
let runtimeEnv = {};
export function configureHttp(env) { runtimeEnv = env || {}; }

function isDev() { return runtimeEnv.ENVIRONMENT && runtimeEnv.ENVIRONMENT !== 'production'; }

function extensionAllowed(origin) {
    if (!origin.startsWith('chrome-extension://')) return false;
    const list = String(runtimeEnv.ALLOWED_EXTENSION_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!list.length) return true; // chưa cấu hình → cho mọi extension (token vẫn là lớp bảo vệ chính)
    return list.includes(origin.slice('chrome-extension://'.length).replace(/\/.*$/, ''));
}

export function getCorsHeaders(request) {
    const origin = request?.headers?.get('Origin') || '';
    const isSpecificOrigin = origin && origin !== 'null';
    const allowed = isSpecificOrigin ? origin : '*';
    const headers = {
        'Access-Control-Allow-Origin': allowed,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Accept, Cache-Control, X-Accel-Buffering',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin'
    };
    if (isSpecificOrigin) {
        headers['Access-Control-Allow-Credentials'] = 'true';
    }
    return headers;
}

export function jsonResponse(request, data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...getCorsHeaders(request), ...extraHeaders }
    });
}

export function preflight(request) {
    return new Response(null, { status: 204, headers: getCorsHeaders(request) });
}

export function readJson(request) {
    return request.json().catch(() => { throw new HttpError(400, 'JSON không hợp lệ.'); });
}

export function safeText(value, maximum = 4000) {
    return typeof value === 'string' ? value.trim().slice(0, maximum) : '';
}

export function docPath(collection, id) { return `${collection}/${encodeURIComponent(id)}`; }

export function clampLimit(value, fallback = 50) { return Math.max(1, Math.min(Number(value) || fallback, 100)); }

export function getCoordinatorStub(env) {
    if (!env.METRICS_COORDINATOR) throw new Error('METRICS_COORDINATOR is not configured');
    return env.METRICS_COORDINATOR.get(env.METRICS_COORDINATOR.idFromName('global'));
}

/** Phản hồi JSON có mã trạng thái tuỳ chọn (handler trả về thay cho Response thô). */
export class Reply {
    constructor(body, status = 200, headers = {}) { this.body = body; this.status = status; this.headers = headers; }
}
export const reply = (body, status = 200, headers = {}) => new Reply(body, status, headers);
