/**
 * Kho khoá đa nhà cung cấp (Google AI Studio + Deploy Models + Intellavus + Groq Cloud + OpenRouter + Beeknoee)
 * — CHỈ lưu envelope AES-GCM trong KV:
 *   - Google AI Studio: `secrets:gemini-keys:v1`
 *   - Deploy Models:    `secrets:deploy-keys:v1` ($1.00 USD free/key)
 *   - Intellavus:       `secrets:intellavus-keys:v1` ($1.00 USD free/key)
 *   - Groq Cloud:       `secrets:groq-keys:v1` (RPM/RPD gói free/key)
 *   - OpenRouter:       `secrets:openrouter-keys:v1` (RPM/RPD gói free/key)
 *   - Beeknoee:         `secrets:beeknoee-keys:v1` (2.000₫ VND free/key)
 *
 *  - Không bao giờ ghi plaintext ra KV/Firestore.
 *  - `keyHash` (12 ký tự hex của sha256) là định danh công khai của key trong metrics; không đảo ngược được.
 *  - Trạng thái cooldown/RPM/RPD và sổ cái chi tiêu USD/VND nằm trong Durable Object (xem metrics-coordinator.js).
 */
import { decryptSecret, encryptSecret } from './lib/crypto-service.js';
import { sha256Hex, firestoreDocumentToObject } from './lib/firestore-codec.js';
import { firestore } from './lib/db.js';
import { HttpError } from './lib/http.js';
import {
    ALL_PROVIDERS,
    BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
    DEPLOY_DEFAULT_KEY_BUDGET_USD,
    PROVIDER_LABELS,
    isDollarQuotaProvider,
    isOpenAiCompatibleProvider,
    isVndQuotaProvider
} from './lib/models.js';

const KEYSTORE_KEYS = {
    gemini: 'secrets:gemini-keys:v1',
    deploy: 'secrets:deploy-keys:v1',
    intellavus: 'secrets:intellavus-keys:v1',
    groq: 'secrets:groq-keys:v1',
    openrouter: 'secrets:openrouter-keys:v1',
    beeknoee: 'secrets:beeknoee-keys:v1',
    ifm: 'secrets:ifm-keys:v1'
};
const MIGRATED_KEY = 'secrets:gemini-keys:migrated:v2';
const LEGACY_KV_KEY = 'config:apiKeys';
const CACHE_TTL_MS = 15_000;

const entriesCacheByProvider = {
    gemini: { at: 0, entries: null },
    deploy: { at: 0, entries: null },
    intellavus: { at: 0, entries: null },
    groq: { at: 0, entries: null },
    openrouter: { at: 0, entries: null },
    beeknoee: { at: 0, entries: null },
    ifm: { at: 0, entries: null }
};
const plaintextById = new Map();
let migrationPromise = null;

export function normalizeProvider(provider) {
    const p = String(provider || '').trim().toLowerCase();
    if (ALL_PROVIDERS.includes(p)) return p;
    if (p === 'bee') return 'beeknoee';
    if (p === 'or' || p === 'open-router') return 'openrouter';
    if (p === 'groq-cloud') return 'groq';
    if (p === 'ifm-ai') return 'ifm';
    return 'gemini';
}

export function normalizeDeployBudgetUsd(value, fallback = DEPLOY_DEFAULT_KEY_BUDGET_USD) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Number(Math.min(100_000, Math.max(0.00001, n)).toFixed(14));
}

export function normalizeBeeknoeeBudgetVnd(value, fallback = BEEKNOEE_DEFAULT_KEY_BUDGET_VND) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Number(Math.min(100_000_000, Math.max(1, n)).toFixed(4));
}

export function normalizeKey(value, provider = 'gemini') {
    const prov = normalizeProvider(provider);
    const key = typeof value === 'string' ? value.trim() : '';
    if (isOpenAiCompatibleProvider(prov)) {
        if (key.length < 12 || key.length > 512 || !/^[\x21-\x7E]+$/.test(key) || /["'\\]/.test(key)) {
            throw new HttpError(400, `${PROVIDER_LABELS[prov] || prov} API Key không hợp lệ.`);
        }
        return key;
    }
    if (key.length < 16 || key.length > 512 || !/^[A-Za-z0-9_\-]+(\.[A-Za-z0-9_\-]+)*$/.test(key)) {
        throw new HttpError(400, 'Google AI Studio key không hợp lệ.');
    }
    return key;
}

/** keyHash lấy từ fingerprint đã lưu (không cần giải mã). */
export function keyHashFromFingerprint(fingerprint) {
    return String(fingerprint || '').replace(/^sha256:/, '').slice(0, 12);
}

async function fingerprintOf(key) { return `sha256:${(await sha256Hex(key)).slice(0, 16)}`; }

async function readEntries(env, { provider = 'gemini', fresh = false } = {}) {
    const prov = normalizeProvider(provider);
    if (!env.EXTENSION_KV) return [];
    const cache = entriesCacheByProvider[prov];
    if (!fresh && cache.entries && Date.now() - cache.at < CACHE_TTL_MS) return cache.entries;
    const raw = await env.EXTENSION_KV.get(KEYSTORE_KEYS[prov], 'json');
    const entries = Array.isArray(raw?.keys) ? raw.keys : [];
    entriesCacheByProvider[prov] = { at: Date.now(), entries };
    return entries;
}

async function writeEntries(env, entries, provider = 'gemini') {
    const prov = normalizeProvider(provider);
    await env.EXTENSION_KV.put(KEYSTORE_KEYS[prov], JSON.stringify({ version: 1, provider: prov, keys: entries }));
    entriesCacheByProvider[prov] = { at: Date.now(), entries };
}

async function collectLegacyKeys(env) {
    const found = new Set();
    const accept = list => (Array.isArray(list) ? list : []).forEach(k => {
        if (typeof k === 'string' && k.trim().length >= 16) found.add(k.trim());
    });
    try { accept(JSON.parse(await env.EXTENSION_KV.get(LEGACY_KV_KEY) || '[]')); } catch { /* bỏ qua */ }
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        try {
            const secrets = firestoreDocumentToObject(await firestore.tryGet(env, 'config/secrets')) || {};
            accept(secrets.apiKeys);
            accept(secrets.serverApiKey ? [secrets.serverApiKey] : []);
        } catch { /* bỏ qua */ }
    }
    accept(String(env.GEMINI_API_KEYS || '').split(','));
    return [...found];
}

/** Chạy tối đa một lần (cờ trong KV). Chỉ xoá nguồn plaintext khi nhập thành công toàn bộ. */
async function ensureMigrated(env) {
    if (!env.EXTENSION_KV || !env.KEY_ENCRYPTION_SECRET) return;
    if (!migrationPromise) {
        migrationPromise = (async () => {
            if (await env.EXTENSION_KV.get(MIGRATED_KEY)) return;
            const legacy = await collectLegacyKeys(env);
            for (const key of legacy) await addInternal(env, key, { provider: 'gemini' });
            await env.EXTENSION_KV.delete(LEGACY_KV_KEY);
            if (env.FIREBASE_SERVICE_ACCOUNT_JSON) await firestore.delete(env, 'config/secrets').catch(() => {});
            await env.EXTENSION_KV.put(MIGRATED_KEY, new Date().toISOString());
            console.log(`[KeyStore] Đã nhập ${legacy.length} key từ nguồn cũ và xoá plaintext.`);
        })().catch(error => { migrationPromise = null; console.error('[KeyStore] Migration lỗi:', error); });
    }
    await migrationPromise;
}

export async function deduplicateKeyEntries(entries, resolveFingerprint) {
    const list = Array.isArray(entries) ? entries : [];
    const byKey = new Map();
    const kept = [];
    const removedIds = [];
    const duplicateKeyHashes = [];

    for (const entry of list) {
        let canonical = entry?.fingerprint || entry?.id;
        if (typeof resolveFingerprint === 'function') {
            try {
                const resolved = await resolveFingerprint(entry);
                if (resolved) canonical = resolved;
            } catch { /* giữ fallback theo fingerprint đã lưu */ }
        }

        const existingIdx = byKey.get(canonical);
        if (existingIdx === undefined) {
            byKey.set(canonical, kept.length);
            kept.push(entry);
            continue;
        }

        const existing = kept[existingIdx];
        const existingActive = existing?.status !== 'disabled';
        const incomingActive = entry?.status !== 'disabled';
        const existingTime = Date.parse(existing?.createdAt || '') || Number.MAX_SAFE_INTEGER;
        const incomingTime = Date.parse(entry?.createdAt || '') || Number.MAX_SAFE_INTEGER;
        const preferIncoming = (!existingActive && incomingActive) || (existingActive === incomingActive && incomingTime < existingTime);

        if (preferIncoming) {
            kept[existingIdx] = entry;
            if (existing?.id) removedIds.push(existing.id);
        } else if (entry?.id) {
            removedIds.push(entry.id);
        }
        duplicateKeyHashes.push(keyHashFromFingerprint(canonical));
    }

    return {
        entries: kept,
        totalBefore: list.length,
        totalAfter: kept.length,
        removedCount: removedIds.length,
        removedIds,
        duplicateKeyHashes: [...new Set(duplicateKeyHashes)]
    };
}

async function addInternal(env, rawKey, { rejectDuplicate = false, provider = 'gemini', initialBudgetUsd = DEPLOY_DEFAULT_KEY_BUDGET_USD, initialBudgetVnd = BEEKNOEE_DEFAULT_KEY_BUDGET_VND, label = '' } = {}) {
    const prov = normalizeProvider(provider);
    const key = normalizeKey(rawKey, prov);
    const fingerprint = await fingerprintOf(key);
    const entries = [...await readEntries(env, { provider: prov, fresh: true })];
    const existing = entries.find(entry => entry.fingerprint === fingerprint);
    if (existing) {
        if (rejectDuplicate) {
            throw new HttpError(
                409,
                'API Key này đã tồn tại trong hệ thống (không cộng thêm).',
                { code: 'DUPLICATE_API_KEY', id: existing.id, keyHash: keyHashFromFingerprint(fingerprint), status: existing.status || 'active', provider: prov }
            );
        }
        if (existing.status === 'disabled') { existing.status = 'active'; await writeEntries(env, entries, prov); }
        return publicView(existing, prov);
    }
    const id = crypto.randomUUID();
    const cleanLabel = typeof label === 'string' ? label.trim().slice(0, 80) : '';
    const record = {
        id,
        provider: prov,
        fingerprint,
        status: 'active',
        createdAt: new Date().toISOString(),
        envelope: await encryptSecret(env, key),
        ...(isDollarQuotaProvider(prov) ? {
            initialBudgetUsd: normalizeDeployBudgetUsd(initialBudgetUsd, DEPLOY_DEFAULT_KEY_BUDGET_USD),
            ...(cleanLabel ? { label: cleanLabel } : {})
        } : {}),
        ...(isVndQuotaProvider(prov) ? {
            initialBudgetVnd: normalizeBeeknoeeBudgetVnd(initialBudgetVnd, BEEKNOEE_DEFAULT_KEY_BUDGET_VND),
            ...(cleanLabel ? { label: cleanLabel } : {})
        } : {}),
        ...(!isDollarQuotaProvider(prov) && !isVndQuotaProvider(prov) && cleanLabel ? { label: cleanLabel } : {})
    };
    entries.push(record);
    await writeEntries(env, entries, prov);
    return publicView(record, prov);
}

const publicView = (entry, provider = 'gemini') => {
    const prov = normalizeProvider(entry?.provider || provider);
    return {
        id: entry.id,
        provider: prov,
        keyHash: keyHashFromFingerprint(entry.fingerprint),
        fingerprint: entry.fingerprint,
        status: entry.status || 'active',
        createdAt: entry.createdAt,
        ...(isDollarQuotaProvider(prov) ? {
            initialBudgetUsd: normalizeDeployBudgetUsd(entry.initialBudgetUsd, DEPLOY_DEFAULT_KEY_BUDGET_USD),
            label: typeof entry.label === 'string' ? entry.label : ''
        } : {}),
        ...(isVndQuotaProvider(prov) ? {
            initialBudgetVnd: normalizeBeeknoeeBudgetVnd(entry.initialBudgetVnd, BEEKNOEE_DEFAULT_KEY_BUDGET_VND),
            label: typeof entry.label === 'string' ? entry.label : ''
        } : {}),
        ...(!isDollarQuotaProvider(prov) && !isVndQuotaProvider(prov) && typeof entry.label === 'string' && entry.label ? { label: entry.label } : {})
    };
};

export const keyStore = {
    async list(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        return (await readEntries(env, { provider: prov, fresh: true })).map(e => publicView(e, prov));
    },

    /** Snapshot nhanh từ cache ngay sau lệnh ghi cùng isolate (tránh race KV eventual consistency). */
    async snapshot(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        return (await readEntries(env, { provider: prov, fresh: false })).map(e => publicView(e, prov));
    },

    /** Tự tìm provider của một ID key qua tất cả 6 kho. */
    async findProviderById(env, id) {
        const target = String(id || '').trim();
        if (!target) return null;
        await ensureMigrated(env);
        for (const prov of ALL_PROVIDERS) {
            const list = await readEntries(env, { provider: prov, fresh: true });
            if (list.some(e => e.id === target || keyHashFromFingerprint(e.fingerprint) === target)) return prov;
        }
        return null;
    },

    /** Danh sách key đang bật kèm plaintext — CHỈ dùng nội bộ trong ai-gateway. */
    async getActive(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const result = [];
        for (const entry of await readEntries(env, { provider: prov })) {
            if (entry.status === 'disabled') continue;
            if (!plaintextById.has(entry.id)) {
                try { plaintextById.set(entry.id, await decryptSecret(env, entry.envelope)); }
                catch (error) { console.error(`Không giải mã được envelope key (${prov})`, entry.id, error?.message || error); continue; }
            }
            result.push({
                id: entry.id,
                provider: prov,
                keyHash: keyHashFromFingerprint(entry.fingerprint),
                key: plaintextById.get(entry.id),
                ...(isDollarQuotaProvider(prov) ? {
                    initialBudgetUsd: normalizeDeployBudgetUsd(entry.initialBudgetUsd, DEPLOY_DEFAULT_KEY_BUDGET_USD),
                    label: typeof entry.label === 'string' ? entry.label : ''
                } : {}),
                ...(isVndQuotaProvider(prov) ? {
                    initialBudgetVnd: normalizeBeeknoeeBudgetVnd(entry.initialBudgetVnd, BEEKNOEE_DEFAULT_KEY_BUDGET_VND),
                    label: typeof entry.label === 'string' ? entry.label : ''
                } : {}),
                ...(!isDollarQuotaProvider(prov) && !isVndQuotaProvider(prov) && typeof entry.label === 'string' && entry.label ? { label: entry.label } : {})
            });
        }
        return result;
    },

    async add(env, rawKey, opts = {}) {
        if (!env.KEY_ENCRYPTION_SECRET) throw new HttpError(503, 'KEY_ENCRYPTION_SECRET chưa được cấu hình trên Worker.');
        const prov = normalizeProvider(opts?.provider || 'gemini');
        if (prov === 'gemini') await ensureMigrated(env);
        return addInternal(env, rawKey, {
            rejectDuplicate: true,
            provider: prov,
            initialBudgetUsd: opts?.initialBudgetUsd ?? opts?.budgetUsd ?? DEPLOY_DEFAULT_KEY_BUDGET_USD,
            initialBudgetVnd: opts?.initialBudgetVnd ?? opts?.budgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
            label: opts?.label || ''
        });
    },

    async remove(env, id, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const target = String(id || '').trim();
        if (!target) throw new HttpError(400, 'Thiếu ID API key.');
        const entries = await readEntries(env, { provider: prov, fresh: true });
        const removed = [];
        const next = [];
        for (const entry of entries) {
            if (entry.id === target || keyHashFromFingerprint(entry.fingerprint) === target) {
                removed.push(entry);
            } else {
                next.push(entry);
            }
        }
        if (!removed.length) throw new HttpError(404, 'Không tìm thấy API key.');
        await writeEntries(env, next, prov);
        for (const entry of removed) plaintextById.delete(entry.id);
        return next.map(e => publicView(e, prov));
    },

    async removeAll(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const entries = await readEntries(env, { provider: prov, fresh: true });
        await writeEntries(env, [], prov);
        for (const entry of entries) plaintextById.delete(entry.id);
        return { removedCount: entries.length, keys: [], provider: prov };
    },

    async setStatus(env, id, status, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const entries = [...await readEntries(env, { provider: prov, fresh: true })];
        const entry = entries.find(item => item.id === id);
        if (!entry) throw new HttpError(404, 'Không tìm thấy API key.');
        entry.status = status === 'disabled' ? 'disabled' : 'active';
        await writeEntries(env, entries, prov);
        return publicView(entry, prov);
    },

    /** Cập nhật metadata cho key (trạng thái, ngân sách $ Deploy, nhãn ghi chú). */
    async updateMeta(env, id, patch = {}, provider = 'deploy') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const entries = [...await readEntries(env, { provider: prov, fresh: true })];
        const entry = entries.find(item => item.id === id);
        if (!entry) throw new HttpError(404, 'Không tìm thấy API key.');
        if (patch.status !== undefined) {
            entry.status = patch.status === 'disabled' ? 'disabled' : 'active';
        }
        if (isDollarQuotaProvider(prov)) {
            if (patch.initialBudgetUsd !== undefined || patch.budgetUsd !== undefined) {
                const rawBudget = patch.initialBudgetUsd ?? patch.budgetUsd;
                const parsed = Number(rawBudget);
                if (!Number.isFinite(parsed) || parsed < 0.00001 || parsed > 100_000) {
                    throw new HttpError(400, `Ngân sách key ${PROVIDER_LABELS[prov] || prov} phải từ $0.00001 đến $100,000.`);
                }
                entry.initialBudgetUsd = normalizeDeployBudgetUsd(parsed);
            }
        }
        if (isVndQuotaProvider(prov)) {
            if (patch.initialBudgetVnd !== undefined || patch.budgetVnd !== undefined) {
                const rawBudget = patch.initialBudgetVnd ?? patch.budgetVnd;
                const parsed = Number(rawBudget);
                if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100_000_000) {
                    throw new HttpError(400, 'Ngân sách key Beeknoee phải từ 1₫ đến 100,000,000₫.');
                }
                entry.initialBudgetVnd = normalizeBeeknoeeBudgetVnd(parsed);
            }
        }
        if (patch.label !== undefined) {
            entry.label = String(patch.label || '').trim().slice(0, 80);
        }
        await writeEntries(env, entries, prov);
        return publicView(entry, prov);
    },

    /** Tìm key theo keyHash (tìm theo provider chỉ định hoặc tìm cả 6 kho). */
    async findByKeyHash(env, keyHash, provider = null) {
        if (provider) {
            const prov = normalizeProvider(provider);
            return (await readEntries(env, { provider: prov, fresh: true })).map(e => publicView(e, prov)).find(entry => entry.keyHash === keyHash) || null;
        }
        for (const prov of ALL_PROVIDERS) {
            const found = (await readEntries(env, { provider: prov, fresh: true })).map(e => publicView(e, prov)).find(entry => entry.keyHash === keyHash);
            if (found) return found;
        }
        return null;
    },

    /** Lấy plaintext của 1 key theo ID để kiểm tra hoạt động hoặc superadmin reveal. */
    async getPlaintext(env, id, provider = null) {
        await ensureMigrated(env);
        const providersToSearch = provider ? [normalizeProvider(provider)] : ALL_PROVIDERS;
        for (const prov of providersToSearch) {
            const entries = await readEntries(env, { provider: prov, fresh: true });
            const entry = entries.find(item => item.id === id);
            if (!entry) continue;
            if (!plaintextById.has(entry.id)) {
                try {
                    plaintextById.set(entry.id, await decryptSecret(env, entry.envelope));
                } catch (error) {
                    throw new HttpError(500, `Không thể giải mã API key: ${error?.message || error}`);
                }
            }
            return {
                ...publicView(entry, prov),
                key: plaintextById.get(entry.id)
            };
        }
        throw new HttpError(404, 'Không tìm thấy API key.');
    },

    /** Lấy toàn bộ key kèm plaintext để kiểm tra hoạt động hàng loạt (chỉ dùng nội bộ admin). */
    async getAllWithPlaintext(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const result = [];
        for (const entry of await readEntries(env, { provider: prov, fresh: true })) {
            if (!plaintextById.has(entry.id)) {
                try {
                    plaintextById.set(entry.id, await decryptSecret(env, entry.envelope));
                } catch (error) {
                    console.error(`Không giải mã được envelope key (${prov})`, entry.id, error?.message || error);
                    continue;
                }
            }
            result.push({
                ...publicView(entry, prov),
                key: plaintextById.get(entry.id)
            });
        }
        return result;
    },

    /** Rà soát toàn bộ key trong KV, lọc bỏ bản trùng lặp (theo fingerprint và key gốc sau giải mã). */
    async deduplicate(env, provider = 'gemini') {
        const prov = normalizeProvider(provider);
        if (prov === 'gemini') await ensureMigrated(env);
        const current = await readEntries(env, { provider: prov, fresh: true });
        const result = await deduplicateKeyEntries(current, async (entry) => {
            if (!plaintextById.has(entry.id)) {
                plaintextById.set(entry.id, await decryptSecret(env, entry.envelope));
            }
            const plain = String(plaintextById.get(entry.id) || '').trim();
            return plain ? await fingerprintOf(plain) : entry.fingerprint;
        });
        if (result.removedCount > 0) {
            await writeEntries(env, result.entries, prov);
            for (const removedId of result.removedIds) plaintextById.delete(removedId);
        }
        return {
            provider: prov,
            totalBefore: result.totalBefore,
            totalAfter: result.totalAfter,
            removedCount: result.removedCount,
            duplicateKeyHashes: result.duplicateKeyHashes,
            keys: result.entries.map(e => publicView(e, prov))
        };
    }
};
