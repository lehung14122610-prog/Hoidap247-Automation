/**
 * Hạn mức sử dụng theo ngày. Mọi lần tăng đều nguyên tử (Firestore commit + increment transform),
 * client KHÔNG thể tự ghi usage.
 */
import { firestore } from './db.js';
import { firestoreDocumentToObject } from './firestore-codec.js';
import { toFirestoreFields } from './firestore-codec.js';
import { HttpError } from './http.js';
import { MAX_ATTENDANCE_DAILY } from './constants.js';
import { ADVANCED_PROFILES, PRO_ONLY_PROFILES, REASONING_PROFILES } from './models.js';

export function todayKey(now = new Date()) { return now.toISOString().split('T')[0]; }

const usagePath = (uid, date) => `usage/${encodeURIComponent(uid)}/daily/${date}`;

export function normalizeHdUser(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let cleaned = raw.trim();
    if (cleaned.includes('/')) {
        const segments = cleaned.split('/').filter(Boolean);
        cleaned = segments[segments.length - 1] || '';
    }
    return cleaned.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase().slice(0, 100);
}

export function normalizeIp(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.split(',')[0].trim();
    return trimmed.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 100);
}

export function parseUsageRecord(data = {}) {
    const count = Number(data.count || 0);
    const advancedCount = Number(data.advancedCount || 0);
    const reasoningCount = Number(data.reasoningCount || 0);
    const attendanceCount = Number(data.attendanceCount || 0);
    const geometryCount = Number(data.geometryCount || 0);
    const fallbackPoints = count * 10 + geometryCount * 10;
    const usagePoints = data.usagePoints !== undefined ? Number(data.usagePoints || 0) : fallbackPoints;
    return {
        count,
        advancedCount,
        reasoningCount,
        attendanceCount,
        geometryCount,
        usagePoints,
        lastUid: data.lastUid || '',
        hdUser: data.hdUser || '',
        ip: data.ip || ''
    };
}

export async function getUsage(env, uid, date = todayKey()) {
    const data = firestoreDocumentToObject(await firestore.tryGet(env, usagePath(uid, date))) || {};
    return parseUsageRecord(data);
}

/**
 * Đọc bể Usage dùng chung 3 chiều (Google UID, Tài khoản Hoidap247, Địa chỉ IP).
 * Trả về Usage thực tế (lấy max giữa các chiều) và gắn cờ phát hiện đổi tài khoản Google.
 */
export async function getSharedUsage(env, { uid, hdUser, ip } = {}, date = todayKey()) {
    const canonicalHd = normalizeHdUser(hdUser);
    const canonicalIp = normalizeIp(ip);

    const [userDoc, hdDoc, ipDoc] = await Promise.all([
        uid ? firestore.tryGet(env, usagePath(uid, date)).catch(() => null) : null,
        canonicalHd ? firestore.tryGet(env, usagePath(`hd_${canonicalHd}`, date)).catch(() => null) : null,
        canonicalIp ? firestore.tryGet(env, usagePath(`ip_${canonicalIp}`, date)).catch(() => null) : null
    ]);

    const uUsage = parseUsageRecord(firestoreDocumentToObject(userDoc) || {});
    const hUsage = canonicalHd ? parseUsageRecord(firestoreDocumentToObject(hdDoc) || {}) : null;
    const iUsage = canonicalIp ? parseUsageRecord(firestoreDocumentToObject(ipDoc) || {}) : null;

    // Phát hiện đổi tài khoản Google khi cùng nick Hoidap247 hoặc cùng IP đã từng dùng bởi UID khác hôm nay
    const switchedFromHd = Boolean(canonicalHd && hUsage && hUsage.lastUid && uid && hUsage.lastUid !== uid && (hUsage.count > 0 || hUsage.usagePoints > 0));
    const switchedFromIp = Boolean(canonicalIp && iUsage && iUsage.lastUid && uid && iUsage.lastUid !== uid && (iUsage.count > 0 || iUsage.usagePoints > 0));
    const switchedAccount = switchedFromHd || switchedFromIp;

    const effectiveCount = Math.max(uUsage.count, hUsage?.count || 0, iUsage?.count || 0);
    const effectiveAdvanced = Math.max(uUsage.advancedCount, hUsage?.advancedCount || 0, iUsage?.advancedCount || 0);
    const effectiveReasoning = Math.max(uUsage.reasoningCount, hUsage?.reasoningCount || 0, iUsage?.reasoningCount || 0);
    const effectiveAttendance = Math.max(uUsage.attendanceCount, hUsage?.attendanceCount || 0, iUsage?.attendanceCount || 0);
    const effectiveGeometry = Math.max(uUsage.geometryCount, hUsage?.geometryCount || 0, iUsage?.geometryCount || 0);
    const effectivePoints = Math.max(uUsage.usagePoints, hUsage?.usagePoints || 0, iUsage?.usagePoints || 0);

    return {
        count: effectiveCount,
        advancedCount: effectiveAdvanced,
        reasoningCount: effectiveReasoning,
        attendanceCount: effectiveAttendance,
        geometryCount: effectiveGeometry,
        usagePoints: effectivePoints,
        switchedAccount,
        switchedFromHd,
        switchedFromIp,
        isSharedPool: Boolean(canonicalHd || canonicalIp),
        canonicalHd,
        canonicalIp,
        userUsage: uUsage,
        hdUsage: hUsage,
        ipUsage: iUsage
    };
}

export const DEFAULT_MODEL_CREDITS = {
    'gemini-helium': { xhigh: 40, high: 30, medium: 20, low: 15, minimal: 10 },
    'gemini-4-hydrogen': { xhigh: 40, high: 30, medium: 20, low: 15 },
    'gemini-3.8-flash': { high: 30, medium: 20, low: 15 },
    'gemini-3.6-flash': { high: 25, medium: 15, low: 10, minimal: 8 },
    'gemini-3.5-flash-lite': { high: 15, medium: 10, low: 6, minimal: 5 },
    'gemini-3.1-flash-lite': { high: 12, medium: 8, low: 5, minimal: 3 },
    'deepseek-ai/deepseek-v4.1-flash-1017': { xhigh: 20, high: 15, low: 8, minimal: 5 },
    'zai-org/glm-5.3-flash': { xhigh: 15, high: 10, low: 5 },
    'qwen3.5-flash': { xhigh: 10, high: 8, medium: 6, low: 4, minimal: 3 },
    'qwen3.8-flash': { xhigh: 16, high: 16, medium: 10, low: 6, minimal: 5 },
    'qwen3-coder-flash': { low: 6, minimal: 6 },
    'qwen3.7-plus': { xhigh: 25, high: 18, medium: 14, low: 10, minimal: 8 },
    'deepseek-v4.1-flash': { xhigh: 25, high: 18, low: 10, minimal: 8 },
    'kimi-k2.7-code': { xhigh: 28, high: 28, low: 28, minimal: 28 },
    'deepseek-v4-pro-0813': { xhigh: 42, high: 32, low: 20, minimal: 16 },
    'glm-5.3': { xhigh: 45, high: 35, low: 22 },
    'qwen3.8-max': { xhigh: 55, high: 55, medium: 32, low: 25, minimal: 20 },
    'kimi-k3': { xhigh: 80, high: 65, low: 45 },
    // Groq Cloud (Free tier)
    'qwen/qwen3.8-27b': { xhigh: 15, high: 12, medium: 8, low: 5, minimal: 4 },
    // OpenRouter (Free tier)
    'z-ai/glm-5.3:free': { xhigh: 18, high: 14, medium: 10, low: 6, minimal: 5 },
    'nvidia/nemotron-3.5-super-vl:free': { xhigh: 18, high: 14, medium: 10, low: 6, minimal: 5 },
    // Beeknoee (2.000₫ free/key)
    'bee-tok/deepseek-v4.1-flash-1214': { xhigh: 14, high: 10, medium: 8, low: 5, minimal: 4 },
    'bee-tok/claude-haiku-5-5': { xhigh: 16, high: 12, medium: 9, low: 6, minimal: 5 },
    'bee-tok/claude-sonnet-5-5': { xhigh: 38, high: 30, medium: 22, low: 16, minimal: 12 },
    'bee-tok/claude-opus-5-5': { xhigh: 60, high: 48, medium: 36, low: 28, minimal: 22 },
    'bee/gpt-6-luna': { xhigh: 16, high: 12, medium: 9, low: 6, minimal: 5 },
    'openai/gpt-6.1-terra': { xhigh: 42, high: 34, medium: 24, low: 18, minimal: 14 },
    'cx/gpt-6.2-sol': { xhigh: 65, high: 52, medium: 40, low: 30, minimal: 24 },
    'bee-tok/gemini-4-neon': { xhigh: 48, high: 38, medium: 28, low: 20, minimal: 15 },
    'bee-tok/gemini-4-carbon': { xhigh: 58, high: 46, medium: 34, low: 26, minimal: 20 },
    'google/gemini-4-hydrogen': { xhigh: 45, high: 35, medium: 25, low: 18, minimal: 14 },
    // IFM (K2 Horizon — Text-only, 30M TPD/key)
    'ifm/k2-horizon-375b-a23b': { xhigh: 20, high: 16, medium: 12, low: 8, minimal: 5 }
};

export function computeModelCreditCost({ model = '', thinkingLevel = 'medium', profile = 'freeStandard', quotas = {}, hasGeometry = false } = {}) {
    const mKey = String(model || '').toLowerCase().trim();
    const tKey = String(thinkingLevel || 'medium').toLowerCase().trim();
    const modelCredits = quotas?.modelCredits || {};

    let baseCost = null;
    if (mKey && modelCredits[mKey] && modelCredits[mKey][tKey] !== undefined) {
        baseCost = Number(modelCredits[mKey][tKey]);
    } else if (mKey && DEFAULT_MODEL_CREDITS[mKey] && DEFAULT_MODEL_CREDITS[mKey][tKey] !== undefined) {
        baseCost = Number(DEFAULT_MODEL_CREDITS[mKey][tKey]);
    } else if (mKey && DEFAULT_MODEL_CREDITS[mKey]) {
        const levels = DEFAULT_MODEL_CREDITS[mKey];
        baseCost = Number(levels.medium ?? levels.low ?? levels.high ?? 15);
    }

    if (baseCost === null || !Number.isFinite(baseCost) || baseCost <= 0) {
        const isReasoning = REASONING_PROFILES.includes(profile) || String(profile || '').toLowerCase().includes('reasoning');
        const isAdvanced = ADVANCED_PROFILES.includes(profile) || String(profile || '').toLowerCase().includes('advanced');
        const costStd = Math.max(1, Number(quotas?.creditCostStandard ?? quotas?.usageCostStandard ?? 10) || 10);
        const costAdv = Math.max(1, Number(quotas?.creditCostAdvanced ?? quotas?.usageCostAdvanced ?? 15) || 15);
        const costRea = Math.max(1, Number(quotas?.creditCostReasoning ?? quotas?.usageCostReasoning ?? 25) || 25);
        baseCost = isReasoning ? costRea : (isAdvanced ? costAdv : costStd);
    }

    const multiplier = hasGeometry ? Math.max(1, Number(quotas?.geometryUsageMultiplier ?? 2) || 2) : 1;
    return {
        baseCost,
        multiplier,
        totalCost: Math.round(baseCost * multiplier),
        extraGeometryCost: Math.max(0, Math.round(baseCost * (multiplier - 1)))
    };
}

export function computeQuestionUsageCost(profileOrOptions = 'freeStandard', quotas = {}, hasGeometry = false) {
    if (profileOrOptions && typeof profileOrOptions === 'object') {
        return computeModelCreditCost({
            model: profileOrOptions.model,
            thinkingLevel: profileOrOptions.thinkingLevel,
            profile: profileOrOptions.profile || 'freeStandard',
            quotas: quotas || profileOrOptions.quotas,
            hasGeometry: profileOrOptions.hasGeometry ?? hasGeometry
        });
    }
    return computeModelCreditCost({
        profile: profileOrOptions,
        quotas,
        hasGeometry
    });
}

export function buildUsageBarSummary(usage = {}, quotas = {}, isPro = false, isUncapped = false, profile = {}) {
    const costStandard = Math.max(1, Number(quotas?.creditCostStandard ?? quotas?.usageCostStandard ?? 10) || 10);
    const costAdvanced = Math.max(1, Number(quotas?.creditCostAdvanced ?? quotas?.usageCostAdvanced ?? 15) || 15);
    const costReasoning = Math.max(1, Number(quotas?.creditCostReasoning ?? quotas?.usageCostReasoning ?? 25) || 25);
    const geometryMultiplier = Math.max(1, Number(quotas?.geometryUsageMultiplier ?? 2) || 2);

    const freeDailyLimit = Number(quotas?.freeDailyLimit ?? 10);
    const proDailyLimit = Number(quotas?.proDailyLimit ?? 0);

    const freeMaxCredits = quotas?.freeDailyCredits !== undefined
        ? Number(quotas.freeDailyCredits)
        : (quotas?.freeDailyUsage !== undefined
            ? Number(quotas.freeDailyUsage)
            : (freeDailyLimit > 0 ? freeDailyLimit * costStandard : 100));

    const proMaxCredits = quotas?.proDailyCredits !== undefined
        ? Number(quotas.proDailyCredits)
        : (quotas?.proDailyUsage !== undefined
            ? Number(quotas.proDailyUsage)
            : (proDailyLimit > 0 ? proDailyLimit * costStandard : 0));

    // Admin có thể cấp Credits riêng cho từng User cụ thể qua customDailyCredits
    const userCustomCredits = Number(profile?.customDailyCredits || profile?.customCreditsDaily || 0);

    let maxPoints;
    if (isUncapped) {
        maxPoints = 0;
    } else if (userCustomCredits > 0) {
        maxPoints = userCustomCredits;
    } else if (isPro) {
        maxPoints = proMaxCredits;
    } else {
        maxPoints = freeMaxCredits;
    }

    const isUnlimited = Boolean(isUncapped || maxPoints <= 0);
    const count = Number(usage?.count || 0);
    const geometryCount = Number(usage?.geometryCount || 0);
    const usedPoints = usage?.usagePoints !== undefined
        ? Math.max(0, Number(usage.usagePoints))
        : (count * costStandard + geometryCount * costStandard * Math.max(0, geometryMultiplier - 1));
    const remainingPoints = isUnlimited ? 999999 : Math.max(0, maxPoints - usedPoints);
    const remainingPercent = isUnlimited
        ? 100
        : Math.max(0, Math.min(100, Math.round((remainingPoints / Math.max(1, maxPoints)) * 100)));
    const usedPercent = isUnlimited
        ? 0
        : Math.min(100, Math.round((usedPoints / Math.max(1, maxPoints)) * 100));
    // Thanh % thể hiện % hạn mức còn lại sau khi trừ credits theo yêu cầu
    const percent = remainingPercent;

    return {
        usedPoints,
        maxPoints,
        remainingPoints,
        percent,
        remainingPercent,
        usedPercent,
        isUnlimited,
        costStandard,
        costAdvanced,
        costReasoning,
        geometryMultiplier,
        count,
        advancedCount: Number(usage?.advancedCount || 0),
        reasoningCount: Number(usage?.reasoningCount || 0),
        geometryCount
    };
}

/** Tăng nguyên tử các bộ đếm và điểm Usage; tự tạo document nếu chưa có. Hỗ trợ ghi dồn bể dùng chung HD247 & IP cho Free users. */
export async function incrementUsage(env, uid, {
    reasoning = false,
    advanced = false,
    attendance = false,
    geometry = false,
    geometryAddonOnly = false,
    profile = 'freeStandard',
    model = '',
    thinkingLevel = 'medium',
    quotas = {},
    customUsageDelta = null,
    hdUser = '',
    ip = '',
    isPro = false
} = {}, date = todayKey()) {
    const one = { integerValue: '1' };
    const resolvedProfile = reasoning ? 'proReasoning' : (advanced ? 'proAdvanced2' : profile);
    const costInfo = computeModelCreditCost({
        model,
        thinkingLevel,
        profile: resolvedProfile,
        quotas,
        hasGeometry: geometry
    });
    const pointsDelta = attendance
        ? 0
        : (customUsageDelta !== null && Number.isFinite(Number(customUsageDelta))
            ? Math.max(0, Math.round(Number(customUsageDelta)))
            : (geometryAddonOnly ? costInfo.extraGeometryCost : costInfo.totalCost));

    let transforms;
    if (attendance) {
        // Điểm danh nhận quà: Free All — chỉ ghi nhận lượt điểm danh, không tính bất kỳ Usage/Credits nào
        transforms = [
            { fieldPath: 'attendanceCount', increment: one }
        ];
    } else if (geometryAddonOnly) {
        transforms = [
            { fieldPath: 'geometryCount', increment: one },
            ...(pointsDelta > 0 ? [{ fieldPath: 'usagePoints', increment: { integerValue: String(pointsDelta) } }] : [])
        ];
    } else if (customUsageDelta !== null) {
        transforms = [
            ...(pointsDelta > 0 ? [{ fieldPath: 'usagePoints', increment: { integerValue: String(pointsDelta) } }] : [])
        ];
    } else {
        transforms = [
            { fieldPath: 'count', increment: one },
            ...(reasoning ? [{ fieldPath: 'reasoningCount', increment: one }] : []),
            ...(advanced ? [{ fieldPath: 'advancedCount', increment: one }] : []),
            ...(geometry ? [{ fieldPath: 'geometryCount', increment: one }] : []),
            ...(pointsDelta > 0 ? [{ fieldPath: 'usagePoints', increment: { integerValue: String(pointsDelta) } }] : [])
        ];
    }

    const canonicalHd = normalizeHdUser(hdUser);
    const canonicalIp = normalizeIp(ip);
    const writes = [];

    // 1. Luôn ghi nhận trực tiếp cho Google UID chính chủ
    writes.push(firestore.buildWrite(usagePath(uid, date), {
        fields: toFirestoreFields({
            updatedAt: new Date(),
            ...(canonicalHd ? { hdUser: canonicalHd } : {}),
            ...(canonicalIp ? { ip: canonicalIp } : {})
        }),
        mask: ['updatedAt', ...(canonicalHd ? ['hdUser'] : []), ...(canonicalIp ? ['ip'] : [])],
        transforms
    }));

        // 2. Nếu là tài khoản Free / thường (không phải Pro) và không phải Điểm danh (Free All):
        // Ghi dồn nguyên tử vào bể chung để chống lạm dụng hạn mức
        if (!isPro && !attendance) {
            if (canonicalHd) {
                writes.push(firestore.buildWrite(usagePath(`hd_${canonicalHd}`, date), {
                    fields: toFirestoreFields({
                        updatedAt: new Date(),
                        lastUid: uid,
                        hdUser: canonicalHd
                    }),
                    mask: ['updatedAt', 'lastUid', 'hdUser'],
                    transforms
                }));
            }
            if (canonicalIp) {
                writes.push(firestore.buildWrite(usagePath(`ip_${canonicalIp}`, date), {
                    fields: toFirestoreFields({
                        updatedAt: new Date(),
                        lastUid: uid,
                        ip: canonicalIp,
                        ...(canonicalHd ? { lastHdUser: canonicalHd } : {})
                    }),
                    mask: ['updatedAt', 'lastUid', 'ip', ...(canonicalHd ? ['lastHdUser'] : [])],
                    transforms
                }));
            }
        }

        await firestore.commit(env, writes);
    }

    export function isEffectivePro(profile, roles, now = new Date()) {
        if (roles?.isUncapped) return true;
        return profile?.isPro === true && (!profile.proExpiresAt || new Date(profile.proExpiresAt) > now);
    }

    /**
     * Thuần hàm: trả về null nếu được phép, hoặc { status, error, extra } nếu bị chặn.
     * Hỗ trợ nhận diện hạn mức dùng chung (sharedQuota) và phát hiện đổi tài khoản Google (switchedAccount).
     */
    export function evaluateQuota({ usage = {}, isPro, isUncapped, isAttendance, profile, model = '', thinkingLevel = 'medium', quotas = {}, hasGeometry = false, userProfile = {} }) {
        if (isUncapped) return null;

        if (isAttendance) {
            // Hệ thống điểm danh nhận quà: Free All — không kiểm tra hay trừ bất kỳ Usage/Credits nào
            if (Number(usage.attendanceCount || 0) >= MAX_ATTENDANCE_DAILY) {
                return { status: 429, error: `Đã đạt giới hạn ${MAX_ATTENDANCE_DAILY} lượt điểm danh hôm nay.` };
            }
            return null;
        }

        const isReasoning = REASONING_PROFILES.includes(profile);
        const isAdvanced = ADVANCED_PROFILES.includes(profile);
        const freeLimit = quotas.freeDailyLimit ?? 10;
        const bar = buildUsageBarSummary(usage, quotas, isPro, isUncapped, userProfile);
        const costInfo = computeModelCreditCost({ model, thinkingLevel, profile, quotas, hasGeometry });

        if (!isPro) {
            if (PRO_ONLY_PROFILES.includes(profile)) return { status: 403, error: 'Chế độ nâng cao này chỉ dành cho tài khoản PRO.' };

            const isPointsExceeded = !bar.isUnlimited && (bar.usedPoints >= bar.maxPoints || (usage.usagePoints !== undefined && bar.usedPoints + costInfo.totalCost > bar.maxPoints && bar.usedPoints > 0));
            const isCountExceeded = freeLimit > 0 && usage.count >= freeLimit && quotas.freeDailyUsage === undefined && quotas.freeDailyCredits === undefined;

            if (isPointsExceeded || isCountExceeded) {
                const isShared = Boolean(usage.switchedAccount || usage.isSharedPool);
                const errMessage = usage.switchedAccount
                        ? `Hệ thống phát hiện hành vi gian lận hạn mức sử dụng. Hạn mức miễn phí hôm nay đã hết, vui lòng nâng cấp gói PRO để tiếp tục!`
                        : (isCountExceeded && quotas.freeDailyUsage === undefined && quotas.freeDailyCredits === undefined
                            ? `Bạn đã sử dụng hết ${freeLimit} câu miễn phí hôm nay. Vui lòng nâng cấp PRO!`
                            : `Bạn đã sử dụng hết 100% thanh Usage hôm nay. Vui lòng nâng cấp PRO để tiếp tục!`);

                return {
                    status: 429,
                    error: errMessage,
                    extra: {
                        quotaExceeded: true,
                        sharedQuota: isShared,
                        switchedAccount: Boolean(usage.switchedAccount),
                        usage: { count: usage.count, limit: freeLimit, isPro: false },
                        usageBar: bar
                    }
                };
            }
            const freeAdvancedLimit = quotas.freeAdvancedLimit ?? 0;
            if (isAdvanced && freeAdvancedLimit > 0 && usage.advancedCount >= freeAdvancedLimit) {
                return {
                    status: 429,
                    error: `Bạn đã sử dụng hết ${freeAdvancedLimit} lượt Suy luận nâng cao hôm nay. Vui lòng chuyển sang AI Tiêu chuẩn hoặc nâng cấp PRO!`,
                    extra: { advancedLimitExceeded: true, sharedQuota: Boolean(usage.isSharedPool), switchedAccount: Boolean(usage.switchedAccount), usageBar: bar }
                };
            }
            return null;
        }

        if (!bar.isUnlimited && (bar.usedPoints >= bar.maxPoints || (usage.usagePoints !== undefined && bar.usedPoints + costInfo.totalCost > bar.maxPoints && bar.usedPoints > 0))) {
            return {
                status: 429,
                error: `Bạn đã đạt giới hạn 100% thanh Usage gói PRO hôm nay.`,
                extra: { quotaExceeded: true, usage: { count: usage.count, limit: quotas.proDailyLimit || 0, isPro: true }, usageBar: bar }
            };
        }

        const proDailyLimit = quotas.proDailyLimit ?? 0;
        if (proDailyLimit > 0 && usage.count >= proDailyLimit && quotas.proDailyUsage === undefined && quotas.proDailyCredits === undefined) {
            return {
                status: 429,
                error: `Bạn đã sử dụng hết ${proDailyLimit} câu Pro hôm nay.`,
                extra: { quotaExceeded: true, usage: { count: usage.count, limit: proDailyLimit, isPro: true }, usageBar: bar }
            };
        }
        const proAdvancedLimit = quotas.proAdvancedLimit ?? 0;
        if (isAdvanced && proAdvancedLimit > 0 && usage.advancedCount >= proAdvancedLimit) {
            return {
                status: 429,
                error: `Bạn đã sử dụng hết ${proAdvancedLimit} lượt Suy luận nâng cao (Mức 2) hôm nay. Vui lòng chuyển sang AI Tiêu chuẩn!`,
                extra: { advancedLimitExceeded: true, usageBar: bar }
            };
        }
        const proReasoningLimit = quotas.proReasoningLimit ?? 5;
        if (isReasoning && proReasoningLimit > 0 && usage.reasoningCount >= proReasoningLimit) {
            return {
                status: 429,
                error: `Bạn đã sử dụng hết ${proReasoningLimit} lượt AI Reasoning Advance hôm nay. Vui lòng chuyển sang mức khác!`,
                extra: { reasoningLimitExceeded: true, usageBar: bar }
            };
        }
        return null;
    }

    /** Đọc usage rồi đánh giá; ném HttpError nếu bị chặn. Trả về usage & usageBar để tái sử dụng. */
    export async function enforceQuota(env, user, { profile, model = '', thinkingLevel = 'medium', isAttendance, quotas, hasGeometry = false, hdUser = '', ip = '' }) {
        const isPro = isEffectivePro(user.profile, user.roles);
        const isUncapped = Boolean(user.roles?.isUncapped);

        // Người dùng PRO / Uncapped kiểm tra theo UID chính chủ; Người dùng Free kiểm tra theo Bể chung (Google + HD247 + IP)
        const usage = (isPro || isUncapped)
            ? await getUsage(env, user.identity.uid)
            : await getSharedUsage(env, { uid: user.identity.uid, hdUser, ip });

        const verdict = evaluateQuota({ usage, isPro, isUncapped, isAttendance, profile, model, thinkingLevel, quotas, hasGeometry, userProfile: user.profile });
        if (verdict) throw new HttpError(verdict.status, verdict.error, verdict.extra);
        return { usage, isPro, usageBar: buildUsageBarSummary(usage, quotas, isPro, isUncapped, user.profile) };
    }
