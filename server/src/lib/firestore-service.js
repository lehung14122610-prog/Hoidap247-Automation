/**
 * Firestore server client.
 *
 * The service account JSON is intentionally a Wrangler secret.  No browser
 * receives it and all privileged Firestore access is routed through this file.
 */
import { fromFirestoreValue } from './firestore-codec.js';

const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_SKEW_MS = 5 * 60 * 1000;
let cachedAccessToken = null;
let cachedAccessTokenExpiresAt = 0;

export function getServiceAccountFormat(env) {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) return 'missing';
    try {
        const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
        if (!account.client_email || !account.token_uri) return 'fields-missing';
        if (typeof account.private_key !== 'string') return 'private-key-missing';
        return account.private_key.includes('-----BEGIN PRIVATE KEY-----') && account.private_key.includes('-----END PRIVATE KEY-----')
            ? 'valid-shape'
            : 'private-key-malformed';
    } catch {
        return 'json-invalid';
    }
}

function base64UrlEncode(value) {
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem) {
    const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

async function getAccessToken(env) {
    if (cachedAccessToken && Date.now() < cachedAccessTokenExpiresAt - TOKEN_SKEW_MS) return cachedAccessToken;
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured');

    let account;
    try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON'); }
    if (!account.client_email || !account.private_key || !account.token_uri) throw new Error('Service account is missing required fields');

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64UrlEncode(JSON.stringify({
        iss: account.client_email,
        scope: FIRESTORE_SCOPE,
        aud: account.token_uri,
        iat: now,
        exp: now + 3600
    }));
    const unsignedJwt = `${header}.${claims}`;
    let privateKey;
    try {
        privateKey = await crypto.subtle.importKey('pkcs8', pemToArrayBuffer(account.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    } catch {
        throw new Error('Service account private key could not be imported');
    }
    let signature;
    try {
        signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(unsignedJwt));
    } catch {
        throw new Error('Service account JWT signing failed');
    }
    const assertion = `${unsignedJwt}.${base64UrlEncode(signature)}`;

    const tokenAbort = new AbortController();
    const tokenTimeout = setTimeout(() => tokenAbort.abort(), 8_000);
    let tokenResponse;
    try {
        tokenResponse = await fetch(account.token_uri, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
            signal: tokenAbort.signal
        });
    } catch (error) {
        if (tokenAbort.signal.aborted) throw new Error('Service account token exchange timed out');
        throw new Error('Service account token exchange request failed');
    } finally {
        clearTimeout(tokenTimeout);
    }
    const token = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !token.access_token) throw new Error(`Service account token exchange rejected: ${token.error || tokenResponse.status}`);
    cachedAccessToken = token.access_token;
    cachedAccessTokenExpiresAt = Date.now() + (Number(token.expires_in || 3600) * 1000);
    return cachedAccessToken;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function whereOf(filters) {
    if (!filters?.length) return undefined;
    return filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } };
}

export function fieldFilter(fieldPath, op, value) {
    return { fieldFilter: { field: { fieldPath }, op, value } };
}

function encodeCursor(data) {
    return base64UrlEncode(JSON.stringify(data));
}
function decodeCursor(value) {
    try {
        const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
    } catch { return null; }
}

export function createFirestoreService(projectId) {
    const root = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const resourceRoot = `projects/${projectId}/databases/(default)/documents`;

    async function request(env, path, options = {}) {
        const accessToken = await getAccessToken(env);
        const response = await fetch(`${root}${path}`, {
            ...options,
            headers: { Authorization: `Bearer ${accessToken}`, ...(options.headers || {}) }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(data.error?.message || `Firestore request failed (${response.status})`);
            error.status = response.status;
            error.firestoreStatus = data.error?.status || '';
            throw error;
        }
        return data;
    }

    const post = (env, path, body) => request(env, path, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

    /** Đường dẫn đầy đủ của tài liệu (dùng trong commit). */
    const docName = path => `${resourceRoot}/${path}`;

    /** Tạo một write cho commit(). Hỗ trợ precondition và field transform (increment…). */
    function buildWrite(path, { fields, mask, exists, updateTime, transforms } = {}) {
        const write = { update: { name: docName(path), fields: fields || {} } };
        if (mask) write.updateMask = { fieldPaths: mask };
        else if (fields) write.updateMask = { fieldPaths: Object.keys(fields) };
        if (exists !== undefined) write.currentDocument = { exists };
        if (updateTime) write.currentDocument = { updateTime };
        if (transforms?.length) write.updateTransforms = transforms;
        return write;
    }

    const service = {
        probe: async env => {
            const accessToken = await getAccessToken(env);
            const response = await fetch(`${root}/config/main`, { headers: { Authorization: `Bearer ${accessToken}` } });
            // Thiếu config là hợp lệ khi mới migrate; 401/403 thì không.
            if (!response.ok && response.status !== 404) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.error?.message || `Firestore probe failed (${response.status})`);
            }
            return true;
        },
        get: (env, path) => request(env, `/${path}`),
        tryGet: async (env, path) => {
            try { return await request(env, `/${path}`); } catch (error) {
                if (error.status === 404) return null;
                throw error;
            }
        },
        create: (env, collection, id, fields) => post(env, `/${collection}?documentId=${encodeURIComponent(id)}`, { fields }),
        patch: (env, path, fields, fieldPaths = Object.keys(fields)) => {
            const query = fieldPaths.map(field => `updateMask.fieldPaths=${encodeURIComponent(field)}`).join('&');
            return request(env, `/${path}?${query}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ fields }) });
        },
        delete: (env, path) => request(env, `/${path}`, { method: 'DELETE' }),
        query: (env, body) => post(env, ':runQuery', body),
        commit: (env, writes) => post(env, ':commit', { writes }),
        docName,
        buildWrite,
        fieldFilter,

        /** runQuery → mảng document thô. */
        runQuery: async (env, structuredQuery) => {
            const rows = await post(env, ':runQuery', { structuredQuery });
            return (Array.isArray(rows) ? rows : []).filter(row => row.document).map(row => row.document);
        },

        /** COUNT aggregation. */
        count: async (env, collectionId, filters = []) => {
            try {
                const data = await post(env, ':runAggregationQuery', {
                    structuredAggregationQuery: {
                        structuredQuery: { from: [{ collectionId }], ...(filters.length ? { where: whereOf(filters) } : {}) },
                        aggregations: [{ alias: 'count', count: {} }]
                    }
                });
                const result = (Array.isArray(data) ? data : [data]).find(r => r.result);
                if (result?.result?.aggregateFields?.count?.integerValue !== undefined) {
                    return Number(result.result.aggregateFields.count.integerValue || 0);
                }
            } catch (err) {
                console.warn(`[Firestore.count] aggregation failed for ${collectionId}:`, err?.message || err);
            }
            return 0;
        },

        /** Xoá hàng loạt (tối đa 500 write mỗi commit). */
        batchDelete: async (env, docPaths) => {
            for (let i = 0; i < docPaths.length; i += 500) {
                await post(env, ':commit', { writes: docPaths.slice(i, i + 500).map(p => ({ delete: docName(p) })) });
            }
        },

        /**
         * Phân trang MỘT chiến lược duy nhất: orderBy (field, __name__) + startAfter.
         * Con trỏ là chuỗi mờ do server tạo. Trả về { docs, nextCursor }.
         */
        queryPage: async (env, collectionId, { orderField, direction = 'DESCENDING', limit = 50, cursor = null, filters = [] } = {}) => {
            const take = Math.max(1, Math.min(Number(limit) || 50, 300));
            const orderBy = orderField
                ? [{ field: { fieldPath: orderField }, direction }, { field: { fieldPath: '__name__' }, direction }]
                : undefined;
            const structuredQuery = { from: [{ collectionId }], limit: take + 1, ...(orderBy ? { orderBy } : {}) };
            if (filters.length) structuredQuery.where = whereOf(filters);
            if (cursor && orderBy) {
                const decoded = decodeCursor(cursor);
                if (decoded?.v && decoded?.n) {
                    structuredQuery.startAt = { values: [decoded.v, { referenceValue: decoded.n }], before: false };
                }
            }
            try {
                const docs = await service.runQuery(env, structuredQuery);
                const hasMore = docs.length > take;
                const page = hasMore ? docs.slice(0, take) : docs;
                let nextCursor = null;
                if (hasMore && orderField) {
                    const last = page[page.length - 1];
                    const value = last.fields?.[orderField];
                    if (value) nextCursor = encodeCursor({ v: value, n: last.name });
                }
                // Collection cũ có thể thiếu orderField → trang đầu rỗng: liệt kê trực tiếp (không phân trang).
                if (!page.length && !cursor && !filters.length) {
                    const listed = await request(env, `/${collectionId}?pageSize=${take}&showMissing=true`).catch(() => null);
                    if (listed?.documents?.length) return { docs: listed.documents, nextCursor: null };
                }
                return { docs: page, nextCursor };
            } catch (error) {
                // Thiếu composite index: lấy không sắp xếp rồi sắp xếp trong bộ nhớ (không phân trang).
                if (error.status === 400 && /index/i.test(error.message)) {
                    const docs = await service.runQuery(env, { from: [{ collectionId }], limit: 300, ...(filters.length ? { where: whereOf(filters) } : {}) });
                    if (orderField) {
                        const timeOf = d => new Date(fromFirestoreValue(d.fields?.[orderField] || {}) || d.createTime || 0).getTime();
                        docs.sort((a, b) => timeOf(b) - timeOf(a));
                    }
                    return { docs: docs.slice(0, take), nextCursor: null };
                }
                throw error;
            }
        }
    };
    return service;
}

/** Lỗi do precondition (updateTime/exists) không thoả — tức là có tranh chấp ghi đồng thời. */
export function isConflict(error) {
    return error?.status === 409 || error?.status === 412 ||
        ['ABORTED', 'ALREADY_EXISTS', 'FAILED_PRECONDITION'].includes(error?.firestoreStatus);
}
