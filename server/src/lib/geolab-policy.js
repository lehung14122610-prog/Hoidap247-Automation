// Only the authenticated staff validator uses this policy. The local editor
// does not need a network bridge to the Worker and never receives a token.
import { WEB_ORIGINS } from './constants.js';

export const manualPath = '/api/v2/admin/geometry/validate';
const allowedHeaders = ['authorization', 'content-type', 'accept', 'cache-control', 'x-requested-with'];

function staffOrigin(origin, target, env) {
    if (origin === target) return true;
    // Require an exact HTTPS origin. No host prefixes, parent domains,
    // ambiguous URL forms, extensions, opaque origins or wildcard entries.
    try {
        const url = new URL(origin);
        if (url.protocol !== 'https:' || url.origin !== origin) return false;
    } catch { return false; }
    const configured = env?.GEOLAB_ADMIN_ORIGINS;
    const origins = typeof configured === 'string'
        ? configured.split(',').map(part => part.trim()) : WEB_ORIGINS;
    return Array.isArray(origins) ? origins.includes(origin) : origins instanceof Set && origins.has(origin);
}

export async function protectManualRequest(request, url, env, dispatch) {
    const origin = request.headers.get('Origin');
    const headers = new Headers({
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Vary': 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    });
    const deny = () => new Response(JSON.stringify({ ok: false, code: 'ORIGIN', error: 'Nguồn yêu cầu không hợp lệ.' }),
        { status: 403, headers });
    const preflight = request.method === 'OPTIONS';
    if (origin === null ? preflight : !staffOrigin(origin, url.origin, env)) return deny();
    if (preflight) {
        const requested = request.headers.get('Access-Control-Request-Headers') || '';
        if (request.headers.get('Access-Control-Request-Method') !== 'POST' ||
            (requested && requested.split(',').some(h => !allowedHeaders.includes(h.trim().toLowerCase())))) {
            return deny();
        }
        headers.set('Access-Control-Allow-Methods', 'POST');
        headers.set('Access-Control-Allow-Headers', allowedHeaders.join(', '));
    }
    if (origin !== null) headers.set('Access-Control-Allow-Origin', origin);
    // Authorization is an explicit bearer header. Do not opt in to sending
    // cookies. Origin checks never replace the router's contributor check.
    if (preflight) return new Response(null, { status: 204, headers });
    const result = await dispatch();
    // Drop shared CORS defaults for all statuses, including router errors.
    const retry = result.headers.get('Retry-After');
    if (retry && /^[0-9]{1,4}$/.test(retry)) headers.set('Retry-After', retry);
    return new Response(result.body, { status: result.status, headers });
}

// A bounded, per-isolate backstop for the relatively expensive compiler.
// Use the authenticated identity, never a client-provided ID, IP or body.
// Expired windows are pruned lazily. Keep first-insertion order so pruning
// is amortized O(1). A full table denies new entries without evicting users
// who already consumed their quota. A gateway can enforce a regional quota.
const period = 60_000;
const maxIdentities = 2048;
const attemptsPerWindow = 60;
export function createManualBudget() {
    const windows = new Map();
    return (uid, now = Date.now()) => {
        if (typeof uid !== 'string' || !uid || uid.length > 128) return { status: 403 };
        const limited = end => ({ status: 429, retry: Math.max(1, Math.ceil((end - now) / 1000)) });
        for (const [id, entry] of windows) {
            if (entry.end > now) break;
            windows.delete(id);
        }
        let entry = windows.get(uid);
        if (!entry) {
            if (windows.size >= maxIdentities) return limited(windows.values().next().value.end);
            entry = { used: 0, end: now + period };
            windows.set(uid, entry);
        }
        if (entry.used >= attemptsPerWindow) return limited(entry.end);
        entry.used++;
        return { status: 200 };
    };
}

export const reserveManualValidation = createManualBudget();
