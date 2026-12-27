/**
 * Xác thực & phân quyền.
 *
 *  - Firebase ID token được xác minh CỤC BỘ (RS256 + JWKS của securetoken) → 0 round-trip/request.
 *    Chỉ khi không tải được JWKS mới dùng accounts:lookup như phương án dự phòng vận hành.
 *  - Hồ sơ người dùng đọc bằng service account, cache 15s/isolate (ban có hiệu lực ≤ 15s).
 *  - Mức quyền do bảng route quyết định (router.js); handler không tự kiểm.
 */
import { ADMIN_EMAIL, FIREBASE_API_KEY, FIREBASE_PROJECT_ID } from './lib/constants.js';
import { HttpError, docPath } from './lib/http.js';
import { firestore } from './lib/db.js';
import { firestoreDocumentToObject } from './lib/firestore-codec.js';
import { fromBase64Url } from './lib/crypto-service.js';

const JWKS_URL = 'https://www.googleapis.com/robot/v1/metadata/jwk/securetoken@system.gserviceaccount.com';
const JWKS_TTL_MS = 60 * 60 * 1000;
const PROFILE_TTL_MS = 15 * 1000;
const decoder = new TextDecoder();

let jwksCache = { at: 0, keys: new Map() };
const cryptoKeyCache = new Map();
const profileCache = new Map();

async function loadJwks(force = false) {
    if (!force && jwksCache.keys.size && Date.now() - jwksCache.at < JWKS_TTL_MS) return jwksCache.keys;
    const response = await fetch(JWKS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } });
    if (!response.ok) throw new Error(`JWKS fetch failed (${response.status})`);
    const { keys = [] } = await response.json();
    jwksCache = { at: Date.now(), keys: new Map(keys.map(k => [k.kid, k])) };
    cryptoKeyCache.clear();
    return jwksCache.keys;
}

async function importJwk(kid, jwk) {
    if (!cryptoKeyCache.has(kid)) {
        cryptoKeyCache.set(kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    return cryptoKeyCache.get(kid);
}

/** Kiểm tra claim của payload đã giải mã. Thuần hàm → dễ test. */
export function validateTokenClaims(payload, now = Date.now(), projectId = FIREBASE_PROJECT_ID) {
    const seconds = Math.floor(now / 1000);
    if (!payload || typeof payload !== 'object') return false;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return false;
    if (payload.aud !== projectId) return false;
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) return false;
    if (typeof payload.exp !== 'number' || payload.exp <= seconds) return false;
    if (typeof payload.iat !== 'number' || payload.iat > seconds + 60) return false;
    return true;
}

function identityFromClaims(payload) {
    return {
        uid: payload.sub,
        email: payload.email || '',
        emailVerified: payload.email_verified === true,
        displayName: payload.name || '',
        photoURL: payload.picture || ''
    };
}

async function verifyLocally(idToken) {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    let header, payload;
    try {
        header = JSON.parse(decoder.decode(fromBase64Url(parts[0])));
        payload = JSON.parse(decoder.decode(fromBase64Url(parts[1])));
    } catch { return null; }
    if (header.alg !== 'RS256' || !header.kid) return null;
    if (!validateTokenClaims(payload)) return null;

    let keys = await loadJwks();
    if (!keys.has(header.kid)) keys = await loadJwks(true); // key vừa được xoay
    const jwk = keys.get(header.kid);
    if (!jwk) return null;
    const ok = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5', await importJwk(header.kid, jwk),
        fromBase64Url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    return ok ? identityFromClaims(payload) : null;
}

async function verifyViaLookup(idToken) {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken })
    });
    if (!response.ok) return null;
    const user = (await response.json()).users?.[0];
    if (!user?.localId) return null;
    return { uid: user.localId, email: user.email || '', emailVerified: user.emailVerified === true, displayName: user.displayName || '', photoURL: user.photoUrl || '' };
}

export async function verifyFirebaseToken(idToken) {
    if (!idToken || idToken.length > 4096) return null;
    try {
        return await verifyLocally(idToken);
    } catch (error) {
        console.warn('Local token verification unavailable, using accounts:lookup:', error?.message || error);
        try { return await verifyViaLookup(idToken); } catch { return null; }
    }
}

// ---------------------------------------------------------------------------
// Vai trò (RBAC)
// ---------------------------------------------------------------------------

/** Bảng quyền: mỗi vai trò kèm cấp độ. Super Admin chỉ dành cho email đã xác minh. */
export const ROLE_LEVEL = { user: 0, contributor: 1, ctv: 1, admin: 2, superadmin: 3 };
export const ASSIGNABLE_ROLES = ['user', 'contributor', 'ctv', 'admin'];

export function getRoleState(identity, profile, adminEmail = ADMIN_EMAIL) {
    // The email owner must be explicitly verified, including after account lookup.
    const isSuperAdmin = Boolean(identity?.email) && identity.email === adminEmail && identity.emailVerified === true;
    const role = profile?.role || 'user';
    const isAdmin = isSuperAdmin || role === 'admin';
    const isContributor = role === 'contributor' || role === 'ctv';
    return {
        role: isSuperAdmin ? 'superadmin' : role,
        isSuperAdmin,
        isAdmin,
        isContributor,
        isUncapped: isAdmin || isContributor || profile?.isUnlimited === true
    };
}

/** Thuần hàm: `actor` có được đổi `target` sang `nextRole` không? Trả về chuỗi lỗi hoặc null. */
export function checkUserMutation(actorRoles, target, body, adminEmail = ADMIN_EMAIL) {
    if (!actorRoles.isAdmin) return 'Bạn không có quyền quản trị.';
    if (!actorRoles.isSuperAdmin && (target.role === 'admin' || target.email === adminEmail)) {
        return 'Admin không thể thay đổi tài khoản Admin/Super Admin.';
    }
    if (body.role !== undefined) {
        if (!ASSIGNABLE_ROLES.includes(body.role)) return 'Role không hợp lệ.';
        if (body.role === 'admin' && !actorRoles.isSuperAdmin) return 'Chỉ Super Admin được cấp role admin.';
    }
    return null;
}

export function normalizeProfile(data = {}) {
    const accounts = Array.isArray(data.hoidap247Users) ? data.hoidap247Users : (Array.isArray(data.hoidap247Accounts) ? data.hoidap247Accounts : []);
    return {
        role: data.role || 'user',
        isPro: data.isPro === true,
        isUnlimited: data.isUnlimited === true,
        isBanned: data.isBanned === true,
        blogChatBanned: data.blogChatBanned === true,
        blogChatBanReason: typeof data.blogChatBanReason === 'string' ? data.blogChatBanReason : '',
        blogChatBanUntil: data.blogChatBanUntil || null,
        proExpiresAt: data.proExpiresAt || null,
        displayName: data.displayName || '',
        email: data.email || '',
        hoidap247User: data.hoidap247User || accounts[0] || '',
        hoidap247Users: accounts,
        referralCode: data.referralCode || '',
        customDailyCredits: Number(data.customDailyCredits || data.customCreditsDaily || 0) || 0
    };
}

/** Kiểm tra user có đang bị cấm bình luận/chat trên Blog hay không. */
export function isBlogChatBanned(profile, now = new Date()) {
    if (!profile?.blogChatBanned) return false;
    if (!profile.blogChatBanUntil) return true;
    const until = new Date(profile.blogChatBanUntil);
    if (Number.isNaN(until.getTime())) return true;
    return until > now;
}

export async function loadProfile(env, uid, { fresh = false } = {}) {
    let state = profileCache.get(uid);
    if (!fresh && state?.profile && Date.now() - state.at < PROFILE_TTL_MS) return state.profile;

    // Cache only plain state, never another Worker's pending I/O. Parallel
    // misses may share a generation. A forced read, invalidation or eviction
    // replaces it and prevents an old response from restoring revoked roles.
    if (fresh || !state || state.profile) {
        state = { issued: 0, applied: 0, pending: 0 };
        profileCache.delete(uid);
        profileCache.set(uid, state);
        if (profileCache.size > 500) profileCache.delete(profileCache.keys().next().value);
    }
    const sequence = ++state.issued;
    state.pending++;
    try {
        const document = await firestore.tryGet(env, docPath('users', uid));
        if (profileCache.get(uid) !== state ||
            (sequence < state.applied && Date.now() - state.at >= PROFILE_TTL_MS)) {
            throw new HttpError(503, 'Hồ sơ vừa thay đổi. Vui lòng thử lại.', 'PROFILE_CHANGED');
        }
        if (sequence > state.applied) {
            state.profile = normalizeProfile(firestoreDocumentToObject(document) || {});
            state.applied = sequence;
            state.at = Date.now();
        }
        return state.profile;
    } finally {
        state.pending--;
        if (!state.pending && !state.profile && profileCache.get(uid) === state) profileCache.delete(uid);
    }
}

export function invalidateProfile(uid) { profileCache.delete(uid); }

// ---------------------------------------------------------------------------
// Cổng xác thực theo bảng route
// ---------------------------------------------------------------------------

export async function authenticate(request, env) {
    const header = request.headers.get('Authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const identity = await verifyFirebaseToken(idToken);
    if (!identity) return null;
    const profile = await loadProfile(env, identity.uid);
    return { identity, idToken, profile, roles: getRoleState(identity, profile) };
}

const LEVELS = {
    user: () => true,
    contributor: roles => roles.isAdmin || roles.isContributor,
    admin: roles => roles.isAdmin,
    superadmin: roles => roles.isSuperAdmin
};
const DENIED = {
    contributor: 'Bạn không có quyền Contributor.',
    admin: 'Bạn không có quyền quản trị.',
    superadmin: 'Chỉ Super Admin được thực hiện thao tác này.'
};

/** Trả về user context; ném HttpError nếu không đủ quyền. level = 'user' | 'contributor' | 'admin' | 'superadmin'. */
export async function requireLevel(request, env, level = 'user') {
    const user = await authenticate(request, env);
    if (!user) throw new HttpError(401, 'Cần đăng nhập lại để thực hiện thao tác này.');
    if (user.profile.isBanned) throw new HttpError(403, 'Tài khoản đã bị khóa.');
    if (!LEVELS[level](user.roles)) throw new HttpError(403, DENIED[level] || 'Không đủ quyền.');
    return user;
}
