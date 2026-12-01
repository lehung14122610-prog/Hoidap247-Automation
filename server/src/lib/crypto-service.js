const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value) {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function encryptionKey(env) {
    if (!env.KEY_ENCRYPTION_SECRET) throw new Error('KEY_ENCRYPTION_SECRET is not configured');
    const material = await crypto.subtle.digest('SHA-256', encoder.encode(env.KEY_ENCRYPTION_SECRET));
    return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(env, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(env), encoder.encode(plaintext));
    return { v: 1, iv: toBase64Url(iv), ciphertext: toBase64Url(new Uint8Array(cipher)) };
}

export async function decryptSecret(env, envelope) {
    if (!envelope?.iv || !envelope?.ciphertext) throw new Error('Invalid encrypted secret envelope');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(envelope.iv) }, await encryptionKey(env), fromBase64Url(envelope.ciphertext));
    return decoder.decode(plain);
}

export async function hmacMatches(env, rawBody, signature) {
    if (!env.FIRESTORE_WEBHOOK_SECRET || !signature) return false;
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.FIRESTORE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
    const expected = toBase64Url(new Uint8Array(digest));
    if (expected.length !== signature.length) return false;
    let difference = 0;
    for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
    return difference === 0;
}

/**
 * Token kín (AES-GCM, có xác thực) cho dữ liệu ngắn hạn như solveToken: client chỉ giữ chuỗi mờ,
 * không đọc được nội dung (vd. tên model thật) và không thể giả mạo.
 */
export async function sealPayload(env, payload) {
    const envelope = await encryptSecret(env, JSON.stringify(payload));
    return `${envelope.iv}.${envelope.ciphertext}`;
}

export async function openPayload(env, token) {
    if (typeof token !== 'string' || token.length > 2000) return null;
    const [iv, ciphertext] = token.split('.');
    if (!iv || !ciphertext) return null;
    try { return JSON.parse(await decryptSecret(env, { v: 1, iv, ciphertext })); } catch { return null; }
}

export { toBase64Url, fromBase64Url };