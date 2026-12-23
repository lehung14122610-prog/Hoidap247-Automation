/**
 * Cấu hình hệ thống (Firestore config/main).
 *
 * Một nguồn duy nhất: document `config/main`, được cache theo 2 tầng:
 *   1. bộ nhớ isolate (10s) — để nhiều request liên tiếp không chạm KV;
 *   2. KV `cfg:snapshot:v2` (60s) — chia sẻ giữa các isolate, giảm đọc Firestore.
 * PATCH config xoá cả hai tầng (các isolate khác thấy giá trị mới sau ≤10s).
 */
import { firestore } from './db.js';
import { firestoreDocumentToObject, toFirestoreFields } from './firestore-codec.js';
import { FREE_DAILY_LIMIT, PRO_REASONING_DAILY_LIMIT } from './constants.js';
import { HttpError } from './http.js';
import { buildModelLimits, listStaffSelectableModels } from './models.js';
import { projectGeometryConfigForClient, resolveGeometryDrawConfig } from './geometry-draw-service.js';
import { normalizeAutoRouterConfig, projectAutoRouterForClient } from './decision-router.js';

const SNAPSHOT_KEY = 'cfg:snapshot:v2';
const LOCAL_TTL_MS = 10_000;
const KV_TTL_SECONDS = 60;

let local = { at: 0, config: null };

/** Trường Admin được phép ghi qua PATCH /admin/config và change-request config.update. */
export const CONFIG_ALLOWED = [
    'backendUrl', 'aiModelConfig', 'customGeminiModels', 'planQuotas',
    'referralEnabled', 'terms', 'termsVersion', 'termsConfig', 'maintenance', 'featureFlags',
    'featuresLock', 'systemBroadcast', 'broadcastNotification', 'geometryDrawConfig', 'autoRouterConfig',
    'promptWithImage', 'promptNoImage', 'promptInformaticsWithImage',
    'promptInformaticsNoImage', 'promptAttendance', 'promptRewriteTerms', 'prompts', 'subjectPrompts',
    'updateNotification', 'uselessTextPatterns', 'gradeSubjectMap'
];

// Trường tuyệt đối không gửi cho client thường: tên model thật, prompt hệ thống, gateway, bí mật.
const SERVER_ONLY_FIELDS = ['aiModelConfig', 'customGeminiModels', 'staffModels', 'aiGatewayUrl', 'apiKeys', 'serverApiKey', 'internalNotes',
    'geometryDrawConfig', 'autoRouterConfig', 'prompts', 'subjectPrompts', 'promptWithImage', 'promptNoImage', 'promptInformaticsWithImage', 'promptInformaticsNoImage', 'promptAttendance', 'promptRewriteTerms'];
const NEVER_EXPOSE_FIELDS = ['apiKeys', 'serverApiKey', 'internalNotes'];

export async function getConfig(env) {
    const now = Date.now();
    if (local.config && now - local.at < LOCAL_TTL_MS) return local.config;
    try {
        let config = env.EXTENSION_KV ? await env.EXTENSION_KV.get(SNAPSHOT_KEY, 'json').catch(() => null) : null;
        if (!config) {
            config = firestoreDocumentToObject(await firestore.tryGet(env, 'config/main')) || {};
            if (env.EXTENSION_KV) await env.EXTENSION_KV.put(SNAPSHOT_KEY, JSON.stringify(config), { expirationTtl: KV_TTL_SECONDS }).catch(() => {});
        }
        local = { at: now, config };
        return config;
    } catch (error) {
        if (local.config) {
            console.warn('[Config] Firestore lỗi, dùng bản cache cũ:', error?.message || error);
            local.at = now;
            return local.config;
        }
        throw error;
    }
}

export async function invalidateConfig(env) {
    local = { at: 0, config: null };
    await env.EXTENSION_KV?.delete(SNAPSHOT_KEY).catch(() => {});
}

/** Config dành cho Admin/CTV (không bao giờ có khoá bí mật). */
export function projectForStaff(config) {
    const copy = { ...config };
    for (const field of NEVER_EXPOSE_FIELDS) delete copy[field];
    copy.geometryDrawConfig = resolveGeometryDrawConfig(config);
    copy.betaGeometryDraw = projectGeometryConfigForClient(config);
    copy.autoRouterConfig = normalizeAutoRouterConfig(config?.autoRouterConfig);
    copy.betaAutoRouter = projectAutoRouterForClient(config);
    copy.staffModels = listStaffSelectableModels(config?.customGeminiModels);
    return copy;
}

/** Config dành cho mọi client khác: không có model thật / prompt / gateway. */
export function projectForClient(config) {
    const copy = { ...config };
    for (const field of SERVER_ONLY_FIELDS) delete copy[field];
    copy.betaGeometryDraw = projectGeometryConfigForClient(config);
    copy.betaAutoRouter = projectAutoRouterForClient(config);
    return copy;
}

export function getAutoRouterConfig(config) {
    return normalizeAutoRouterConfig(config?.autoRouterConfig);
}

export function getPlanQuotas(config) {
    const raw = config?.planQuotas && typeof config.planQuotas === 'object' ? config.planQuotas : {};
    const freeDailyLimit = Number(raw.freeDailyLimit ?? FREE_DAILY_LIMIT) || FREE_DAILY_LIMIT;
    const proDailyLimit = Number(raw.proDailyLimit ?? 0) || 0;
    const usageCostStandard = Math.max(1, Number(raw.creditCostStandard ?? raw.usageCostStandard ?? 10) || 10);
    const usageCostAdvanced = Math.max(1, Number(raw.creditCostAdvanced ?? raw.usageCostAdvanced ?? 15) || 15);
    const usageCostReasoning = Math.max(1, Number(raw.creditCostReasoning ?? raw.usageCostReasoning ?? 25) || 25);
    const creditCostGeometry = Math.max(0, Number(raw.creditCostGeometry ?? 10) || 10);
    const geometryUsageMultiplier = Math.max(1, Number(raw.geometryUsageMultiplier ?? 2) || 2);
    const creditCostVoteTim = Math.max(0, Number(raw.creditCostVoteTim ?? raw.creditCostVote ?? 1) || 0);
    const creditCostVote = Math.max(0, Number(raw.creditCostVote ?? creditCostVoteTim) || 0);
    const creditCostThank = Math.max(0, Number(raw.creditCostThank ?? creditCostVoteTim) || 0);
    const freeDailyUsage = Number(raw.freeDailyCredits ?? raw.freeDailyUsage ?? (freeDailyLimit * usageCostStandard)) || (freeDailyLimit * usageCostStandard);
    const proDailyUsage = Number(raw.proDailyCredits ?? raw.proDailyUsage ?? (proDailyLimit > 0 ? proDailyLimit * usageCostStandard : 0)) || 0;

    return {
        freeDailyLimit,
        freeDailyUsage,
        freeDailyCredits: freeDailyUsage,
        freeAdvancedLimit: Number(raw.freeAdvancedLimit ?? 0) || 0,
        freeReasoningLimit: Number(raw.freeReasoningLimit ?? 0) || 0,
        freeMaxLoops: Number(raw.freeMaxLoops ?? 10) || 10,
        proDailyLimit,
        proDailyUsage,
        proDailyCredits: proDailyUsage,
        proAdvancedLimit: Number(raw.proAdvancedLimit ?? 0) || 0,
        proReasoningLimit: Number(raw.proReasoningLimit ?? PRO_REASONING_DAILY_LIMIT) || 0,
        proMaxLoops: Number(raw.proMaxLoops ?? 100) || 100,
        usageCostStandard,
        usageCostAdvanced,
        usageCostReasoning,
        creditCostStandard: usageCostStandard,
        creditCostAdvanced: usageCostAdvanced,
        creditCostReasoning: usageCostReasoning,
        creditCostGeometry,
        geometryUsageMultiplier,
        creditCostVoteTim,
        creditCostVote,
        creditCostThank,
        ...raw
    };
}

export function getAiGatewayUrl(env, config) {
    const fromConfig = typeof config?.aiGatewayUrl === 'string' ? config.aiGatewayUrl.trim() : '';
    return fromConfig.length > 10 ? fromConfig : (env.AI_GATEWAY_URL || '');
}

export function getModelLimits(config) {
    return buildModelLimits(config?.customGeminiModels);
}

/** Ghi các trường cấu hình hợp lệ. Trả về danh sách trường đã ghi. Ném 400 nếu không có trường hợp lệ. */
export async function updateConfig(env, body, actorUid) {
    const update = Object.fromEntries(CONFIG_ALLOWED.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
    if (!Object.keys(update).length) throw new HttpError(400, 'Không có trường cấu hình hợp lệ.');

    // Giữ map `prompts` lồng nhau đồng bộ với các trường promptXxx để admin UI cũ vẫn đọc được.
    const promptFieldMap = {
        promptWithImage: 'withImage', promptNoImage: 'noImage',
        promptInformaticsWithImage: 'informaticsWithImage', promptInformaticsNoImage: 'informaticsNoImage',
        promptAttendance: 'attendance', promptRewriteTerms: 'rewriteTerms'
    };
    if (Object.keys(promptFieldMap).some(field => update[field] !== undefined)) {
        const current = await getConfig(env).catch(() => ({}));
        const nested = { ...(current.prompts && typeof current.prompts === 'object' ? current.prompts : {}), ...(typeof body.prompts === 'object' && body.prompts ? body.prompts : {}) };
        for (const [field, key] of Object.entries(promptFieldMap)) {
            if (update[field] !== undefined) nested[key] = update[field];
        }
        update.prompts = nested;
    }

    await firestore.patch(env, 'config/main', toFirestoreFields({ ...update, updatedAt: new Date(), updatedBy: actorUid }));
    await invalidateConfig(env);
    return Object.keys(update);
}
