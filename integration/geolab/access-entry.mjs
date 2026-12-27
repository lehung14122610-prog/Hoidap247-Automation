// Shared test subject. Run in its own process or an offline workerd test.
// No secrets. Real server code is imported only after installing fixture boundaries.
import worker from '../../server/src/worker.js';
import { firestore } from '../../server/src/lib/db.js';
import { invalidateProfile } from '../../server/src/auth-service.js';
import { toFirestoreFields, firestoreDocumentToObject } from '../../server/src/lib/firestore-codec.js';

export const routes = {
    me: '/api/v2/me', redeem: '/api/v2/pro/redeem', legacy: '/api/pro/redeem',
    manual: '/api/v2/admin/geometry/validate', issue: '/api/v2/admin/pro-codes',
};
export const square = { version: 1, template: { kind: 'square', side: 4 } };
export const project = 'demo-geolab-access';
const prefix = 'projects/' + project + '/databases/(default)/documents/';
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const encode = value => b64(enc.encode(JSON.stringify(value)));
const assertPath = path => {
    if (!/^(?:(?:users|proCodes|auditLogs|changeRequests)\/[a-zA-Z0-9_-]{1,128}|usage\/[a-zA-Z0-9_-]+\/daily\/[0-9-]+)$/.test(path))
        throw Error('outside fixture storage');
    return path;
};

export function writePath(write) {
    if (!write.update.name.startsWith(prefix)) throw Error('outside fixture project');
    return assertPath(write.update.name.slice(prefix.length));
}

// Keep the actual buildWrite implementation, masks, timestamps, codec and
// conflict detection. Replace only I/O for the lifetime of this isolated test.
export async function startSession() {
    if (firestore.docName('') !== prefix) throw Error('test-only project required');
    const algorithm = 'RSASSA-PKCS1-v1_5';
    const pair = await crypto.subtle.generateKey({ name: algorithm, hash: 'SHA-256', modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]) }, false, ['sign', 'verify']);
    const publicKey = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'access-local', alg: 'RS256', use: 'sig' };
    const original = globalThis.fetch;
    const unexpected = [];
    const localKeys = async (url, init) => {
        if (String(url) !== 'https://www.googleapis.com/robot/v1/metadata/jwk/securetoken@system.gserviceaccount.com' ||
            init?.method || init?.body) {
            unexpected.push('blocked');
            throw Error('no external traffic allowed');
        }
        return Response.json({ keys: [publicKey] });
    };
    globalThis.fetch = localKeys;
    const saved = { ...firestore };
    for (const key of Object.keys(saved)) {
        if (['docName','buildWrite','fieldFilter'].includes(key)) continue;
        firestore[key] = (env, ...args) => {
            if (!['tryGet','commit','create','patch'].includes(key) || !env.testStore) {
                unexpected.push('operation');
                throw Error('unexpected datastore operation');
            }
            return env.testStore[key](...args);
        };
    }
    async function token(uid, options = {}) {
        if (!/^[a-zA-Z0-9_-]+$/.test(uid)) throw Error('synthetic UID required');
        const now = Math.floor(Date.now() / 1000);
        const msg = encode({ alg: 'RS256', kid: publicKey.kid }) + '.' + encode({
            sub: uid, aud: project, iss: 'https://securetoken.google.com/' + project,
            email: uid + '@accounts.invalid', email_verified: options.verified !== false,
            iat: now, exp: now + (options.validFor ?? 1200),
        });
        return msg + '.' + b64(await crypto.subtle.sign(algorithm, pair.privateKey, enc.encode(msg)));
    }
    async function call(store, uid, path, data, options = {}) {
        const patch = /^\/api\/v2\/admin\/users\/[a-zA-Z0-9_-]+$/.test(path);
        if (!patch && !Object.values(routes).includes(path)) throw Error('outside account routes');
        const headers = { Origin: 'https://staff.invalid', 'Content-Type': 'application/json' };
        if (uid) headers.Authorization = 'Bearer ' + (options.token ?? await token(uid, options));
        const response = await worker.fetch(new Request('https://accounts.invalid' + path, {
            method: patch ? 'PATCH' : path === routes.me ? 'GET' : 'POST',
            headers, ...(data !== undefined && { body: JSON.stringify(data) }),
        }), { testStore: store }, {});
        return { status: response.status, body: await response.json(), cache: response.headers.get('Cache-Control'),
            deprecated: response.headers.get('Deprecation') };
    }
    return { call, token, close() {
        globalThis.fetch = original;
        Object.assign(firestore, saved);
        if (unexpected.length) throw Error('Unexpected access outside the fixture');
    } };
}

// Deterministic in-memory adapter, not a payment service. The optional emulator
// run independently checks the real Firestore preconditions and atomic writes.
export class MemoryStore {
    docs = new Map();
    version = 0;
    attempts = 0;
    commits = 0;
    reads = [];
    seed(path, fields) {
        assertPath(path);
        this.docs.set(path, { name: prefix + path, fields: toFirestoreFields(fields), updateTime: this.next() });
        if (path.startsWith('users/')) invalidateProfile(path.slice(6));
        return this;
    }
    next() { return new Date(Date.UTC(2020, 0, 1) + ++this.version).toISOString(); }
    get(path) { return firestoreDocumentToObject(this.docs.get(assertPath(path))); }
    async tryGet(path) {
        this.reads.push(assertPath(path));
        const doc = structuredClone(this.docs.get(path) ?? null);
        await this.onRead?.(path, doc);
        return doc;
    }
    async commit(writes) {
        this.attempts++;
        await this.beforeCommit?.(writes);
        const staged = new Map();
        for (const w of writes) {
            const path = writePath(w), old = this.docs.get(path), guard = w.currentDocument;
            if (staged.has(path) || w.updateTransforms) throw Error('unsupported fixture write');
            if ((guard?.updateTime && old?.updateTime !== guard.updateTime) ||
                (guard?.exists !== undefined && Boolean(old) !== guard.exists)) {
                throw Object.assign(Error('fixture version conflict'), { status: 412, firestoreStatus: 'FAILED_PRECONDITION' });
            }
            const fields = w.updateMask ? { ...old?.fields } : {};
            for (const key of w.updateMask?.fieldPaths || Object.keys(w.update.fields)) {
                if (Object.hasOwn(w.update.fields, key)) fields[key] = structuredClone(w.update.fields[key]);
                else delete fields[key];
            }
            staged.set(path, { name: prefix + path, fields, updateTime: this.next() });
        }
        for (const [path, value] of staged) this.docs.set(path, value);
        this.commits++;
        await this.afterCommit?.(writes);
        return { writeResults: writes.map(() => ({})) };
    }
    async patch(path, fields) { return this.commit([firestore.buildWrite(assertPath(path), { fields })]); }
    async create(collection, id, fields) {
        const path = assertPath(collection + '/' + id);
        if (this.docs.has(path)) throw Object.assign(Error('exists'), { status: 409 });
        this.docs.set(path, { name: prefix + path, fields, updateTime: this.next() });
    }
}
