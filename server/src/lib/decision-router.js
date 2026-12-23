/**
 * Gemini Decision 2 Policy-Constrained Auto-Router.
 * Đánh giá nhanh câu hỏi + hình ảnh (1 prefill pass, 0 output tokens) trong tập ứng viên hợp lệ đã lọc
 * theo quyền, Credits và dàn Weighted Model Pools của từng tier.
 * Nâng cấp thuật toán v2:
 *  - Sử dụng `gemini-decision-2` với spread-aware rubric confidence & phân tích entropy/margin.
 *  - Bổ sung tín hiệu miền chuyên sâu (`is_code_or_algorithm`, `requires_strict_math_precision`).
 *  - Tự nâng resolution ảnh lên `medium` khi <= 2 ảnh để đọc chữ viết tay/hình học chính xác hơn.
 *  - Hỗ trợ `calibrationMode`: `'balanced'` (bảo vệ câu nhẹ/khó đồng thuận), `'strict_choice'` (giữ #1),
 *    `'accuracy_first'`, `'cost_saver'`.
 *  - Luôn Fail-Open về baseline nếu gặp sự cố.
 */

import { callCoordinator } from '../metrics-coordinator.js';
import { getTierPoolFromConfig, limitsFor, resolveModelFromConfig, computePoolPercentages } from './models.js';
import { computeModelCreditCost } from './quota-service.js';

export const DECISION_MODEL_ID = 'gemini-decision-2';
export const DECISION_PROFILE_KEY = 'autoRouter';
export const DIRECT_DECISIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions';

const VALID_SCOPES = new Set(['staff_only', 'pro_only', 'all']);
const VALID_MODES = new Set(['opt_in_auto', 'always_optimize']);
const VALID_UNCERTAIN = new Set(['direct_choice', 'keep_profile']);
const VALID_CALIBRATION = new Set(['strict_choice', 'balanced', 'accuracy_first', 'cost_saver']);
const SUPPORTED_IMAGE_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif'
]);

export const DEFAULT_AUTO_ROUTER_CONFIG = Object.freeze({
    enabled: true,
    allowedScope: 'all',
    mode: 'opt_in_auto',
    confidenceThreshold: 0.72,
    timeoutMs: 2000,
    uncertainStrategy: 'direct_choice',
    calibrationMode: 'balanced',
    allowGatewayProxy: true,
    allowMathGeometryHint: true
});

const FREE_TIER_METADATA = {
    freeStandard: {
        semanticKey: 'level_1_basic',
        canonicalLevel: 0.4,
        criteria: 'Mức 1 (Cơ bản/Nhẹ): Trắc nghiệm 1 bước, hỏi đáp khái niệm SGK, nhận biết biện pháp tu từ/ý chính ngắn Văn-Sử-Địa-GDCD, chia động từ/dịch câu ngắn, thay số 1 công thức, code cú pháp đơn giản. KHÔNG chọn nếu bài nhiều ý (a, b, c...) phức tạp hoặc cần suy luận chứng minh sâu.'
    },
    freeAdvanced: {
        semanticKey: 'level_2_advanced',
        canonicalLevel: 1.9,
        criteria: 'Mức 2 (Nâng cao): Bài tập đòi hỏi biến đổi nhiều bước (từ 3 bước trở lên), lập hệ phương trình, đề gồm nhiều ý (a, b, c...), chứng minh hình học, biện luận, viết code thuật toán, hoặc ảnh chụp nhiều chi tiết khó đọc. KHÔNG chọn cho câu nhận biết/trắc nghiệm ngắn đơn giản.'
    }
};

const PRO_SLOT_SPECS = [
    {
        semanticKey: 'level_1_basic',
        canonicalLevel: 0.0,
        criteria: 'Mức 1 (Nhẹ & Cơ bản): Câu hỏi đơn giản 1 yêu cầu chính — trắc nghiệm nhận biết/tính 1 bước, hỏi khái niệm SGK, nhận biết biện pháp tu từ và nêu tác dụng ngắn gọn (Văn), câu hỏi lý thuyết/khái niệm ngắn (Sử/Địa/GDCD/Sinh/Tin), dịch câu/ngữ pháp cơ bản (Anh), hoặc thay số trực tiếp 1 công thức (Toán/Lý/Hóa). KHÔNG chọn nếu bài có 3 ý nhỏ trở lên hoặc cần suy luận nhiều bước phức tạp.'
    },
    {
        semanticKey: 'level_2_standard',
        canonicalLevel: 1.0,
        criteria: 'Mức 2 (Trung bình chuẩn): Bài tập phổ thông chuẩn cần biến đổi 2-4 bước (giải phương trình/hệ, định luật Lý/Hóa cơ bản), bài viết đoạn văn/nghị luận xã hội hoặc phân tích văn học có chiều sâu, câu giải thích cơ chế Sinh/Địa/Sử dài 2-3 luận điểm. KHÔNG chọn cho câu nhận biết/tác dụng 1 ý đơn giản (Mức 1) hoặc câu vận dụng cao/chứng minh khó (Mức 3-4).'
    },
    {
        semanticKey: 'level_3_advanced',
        canonicalLevel: 2.0,
        criteria: 'Mức 3 (Khá - Giỏi): Đề bài dài từ 3 ý nhỏ (a, b, c...) trở lên, Toán tham số m hoặc hàm số/hình giải tích vừa-khá, Hóa học quy đổi/bảo toàn nhiều chất, viết code thuật toán Tin học có nhiều ràng buộc/tối ưu nhẹ, hoặc ảnh chụp đồ thị/hình vẽ/bảng số liệu nhiều chi tiết.'
    },
    {
        semanticKey: 'level_4_expert',
        canonicalLevel: 3.0,
        criteria: 'Mức 4 (Vận dụng cao / Rất khó): Câu phân loại 9-10 điểm thi HSG/THPTQG, chứng minh hình học phẳng hoặc không gian phức tạp, bất đẳng thức/cực trị, biện luận nhiều trường hợp phức tạp, thuật toán DP/đồ thị khó, bẫy tư duy tinh vi hoặc ảnh chữ viết tay mờ/rối khó đọc.'
    }
];

const DEFAULT_TIER_CAPABILITY = {
    freeStandard: 0.4,
    freeAdvanced: 0.0,
    proStandard: 1.0,
    proAdvanced: 2.0,
    proReasoning: 3.0
};

const TIER_CRITERIA_HINTS = {
    freeStandard: FREE_TIER_METADATA.freeStandard.criteria,
    freeAdvanced: PRO_SLOT_SPECS[0].criteria,
    proStandard: PRO_SLOT_SPECS[1].criteria,
    proAdvanced: PRO_SLOT_SPECS[2].criteria,
    proReasoning: PRO_SLOT_SPECS[3].criteria
};

const TIER_SORT_WEIGHT = {
    freeStandard: 0,
    freeAdvanced: 1,
    proStandard: 2,
    proAdvanced: 3,
    proReasoning: 4
};

/** Chuẩn hóa cấu hình Auto-Router từ Firestore/Admin request. */
export function normalizeAutoRouterConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const thresholdRaw = Number(src.confidenceThreshold);
    const timeoutRaw = Number(src.timeoutMs);

    return {
        enabled: src.enabled === undefined ? DEFAULT_AUTO_ROUTER_CONFIG.enabled : Boolean(src.enabled),
        allowedScope: VALID_SCOPES.has(src.allowedScope) ? src.allowedScope : DEFAULT_AUTO_ROUTER_CONFIG.allowedScope,
        mode: VALID_MODES.has(src.mode) ? src.mode : DEFAULT_AUTO_ROUTER_CONFIG.mode,
        confidenceThreshold: Number.isFinite(thresholdRaw)
            ? Math.round(Math.min(0.98, Math.max(0.3, thresholdRaw)) * 100) / 100
            : DEFAULT_AUTO_ROUTER_CONFIG.confidenceThreshold,
        timeoutMs: Number.isFinite(timeoutRaw)
            ? Math.round(Math.min(5000, Math.max(400, timeoutRaw)))
            : DEFAULT_AUTO_ROUTER_CONFIG.timeoutMs,
        uncertainStrategy: VALID_UNCERTAIN.has(src.uncertainStrategy)
            ? src.uncertainStrategy
            : DEFAULT_AUTO_ROUTER_CONFIG.uncertainStrategy,
        calibrationMode: VALID_CALIBRATION.has(src.calibrationMode)
            ? src.calibrationMode
            : DEFAULT_AUTO_ROUTER_CONFIG.calibrationMode,
        allowGatewayProxy: src.allowGatewayProxy === undefined
            ? DEFAULT_AUTO_ROUTER_CONFIG.allowGatewayProxy
            : Boolean(src.allowGatewayProxy),
        allowMathGeometryHint: src.allowMathGeometryHint === undefined ? true : Boolean(src.allowMathGeometryHint)
    };
}

/** Phép chiếu Zero-Trust cho Extension client: tuyệt đối không lộ tên model hay ngưỡng nội bộ. */
export function projectAutoRouterForClient(configOrAutoCfg) {
    const raw = (configOrAutoCfg && typeof configOrAutoCfg === 'object' && 'autoRouterConfig' in configOrAutoCfg)
        ? configOrAutoCfg.autoRouterConfig
        : configOrAutoCfg;
    const cfg = normalizeAutoRouterConfig(raw);
    return {
        enabled: cfg.enabled,
        allowedScope: cfg.allowedScope,
        mode: cfg.mode
    };
}

/** Kiểm tra request hiện tại có đủ điều kiện kích hoạt Auto-Router hay không. */
export function isAutoRouterPermittedForUser({ config, isPro = false, privileged = false, profile = 'freeStandard', isAttendance = false } = {}) {
    const cfg = normalizeAutoRouterConfig(config?.autoRouterConfig || config);
    if (isAttendance || profile === 'attendance' || profile === 'dailyQuiz') {
        return { eligible: false, reason: 'attendance_excluded', config: cfg };
    }
    if (!cfg.enabled) {
        return { eligible: false, reason: 'disabled', config: cfg };
    }
    if (cfg.allowedScope === 'staff_only' && !privileged) {
        return { eligible: false, reason: 'scope_staff_only', config: cfg };
    }
    if (cfg.allowedScope === 'pro_only' && !isPro && !privileged) {
        return { eligible: false, reason: 'scope_pro_only', config: cfg };
    }
    if (cfg.mode === 'opt_in_auto' && profile !== 'auto') {
        return { eligible: false, reason: 'opt_in_required', config: cfg };
    }
    return { eligible: true, reason: 'eligible', config: cfg };
}

/**
 * Xây dựng danh sách ứng viên `(model, thinkingLevel)` hợp lệ cho user hiện tại.
 * - Tuân thủ ranh giới Free vs Pro/Staff.
 * - Tôn trọng giới hạn lượt Nâng cao / Reasoning ngày (`freeAdvancedLimit`, `proAdvancedLimit`, `proReasoningLimit`).
 * - Lọc theo `remainingPoints` để không bao giờ chọn model vượt quá Credits còn lại.
 * - Loại trùng lặp nếu Admin cấu hình 2 bậc dùng chung (model + thinkingLevel).
 */
export function buildAllowedCandidates({
    isPro = false,
    isUncapped = false,
    aiModelConfig = {},
    customGeminiModels = [],
    quotas = {},
    usage = {},
    usageBar = null,
    hasGeometry = false
} = {}) {
    // Gói Pro bỏ freeStandard, thay bằng freeAdvanced làm bậc khởi điểm cùng proStandard/proAdvanced/proReasoning.
    // Thứ tự ưu tiên khi khử trùng lặp (model + thinkingLevel): ưu tiên proStandard trước freeAdvanced để tránh trừ oan lượt advancedCount.
    const isProTier = isPro || isUncapped;
    const tierOrder = isProTier
        ? ['proStandard', 'freeAdvanced', 'proAdvanced', 'proReasoning']
        : ['freeStandard', 'freeAdvanced'];

    const advUsed = Number(usage?.advancedCount || 0);
    const reaUsed = Number(usage?.reasoningCount || 0);
    const freeAdvLimit = Number(quotas?.freeAdvancedLimit ?? 0);
    const proAdvLimit = Number(quotas?.proAdvancedLimit ?? 0);
    const proReaLimit = Number(quotas?.proReasoningLimit ?? 5);

    const enforcePoints = !isUncapped && usageBar && !usageBar.isUnlimited;
    const remainingPoints = enforcePoints
        ? Math.max(0, Number(usageBar.remainingPoints ?? ((usageBar.maxPoints || 0) - (usageBar.usedPoints || 0))))
        : Infinity;

    const rawCandidates = [];
    for (let i = 0; i < tierOrder.length; i += 1) {
        const tierKey = tierOrder[i];
        if (!isUncapped) {
            if (tierKey === 'freeAdvanced' && !isPro && freeAdvLimit > 0 && advUsed >= freeAdvLimit) continue;
            if ((tierKey === 'proAdvanced' || tierKey === 'freeAdvanced') && isPro && proAdvLimit > 0 && advUsed >= proAdvLimit) continue;
            if (tierKey === 'proReasoning' && proReaLimit > 0 && reaUsed >= proReaLimit) continue;
        }

        const pool = computePoolPercentages(getTierPoolFromConfig(tierKey, isProTier, aiModelConfig, customGeminiModels));
        const activePool = pool.filter(e => e.enabled !== false && Number(e.weight) > 0);
        const isWeightedPool = activePool.length > 1;
        const resolved = resolveModelFromConfig(tierKey, isProTier, aiModelConfig, customGeminiModels);
        if (!resolved?.primaryModel) continue;

        let effectiveCost = 0;
        let representativeModel = resolved.primaryModel;
        let representativeThinking = resolved.primaryThinking;
        if (isWeightedPool) {
            let weightedCostSum = 0;
            let totalW = 0;
            for (const slot of activePool) {
                const c = computeModelCreditCost({
                    model: slot.model,
                    thinkingLevel: slot.thinkingLevel,
                    profile: tierKey,
                    quotas,
                    hasGeometry
                });
                const w = Number(slot.weight) || 0;
                weightedCostSum += c.totalCost * w;
                totalW += w;
            }
            effectiveCost = totalW > 0 ? Math.round((weightedCostSum / totalW) * 10) / 10 : 0;
            const topSlot = [...activePool].sort((a, b) => (Number(b.weight) || 0) - (Number(a.weight) || 0))[0];
            if (topSlot) {
                representativeModel = topSlot.model;
                representativeThinking = topSlot.thinkingLevel;
            }
        } else {
            const costInfo = computeModelCreditCost({
                model: resolved.primaryModel,
                thinkingLevel: resolved.primaryThinking,
                profile: tierKey,
                quotas,
                hasGeometry
            });
            effectiveCost = costInfo.totalCost;
        }

        if (enforcePoints && effectiveCost > remainingPoints) {
            continue;
        }

        rawCandidates.push({
            tierKey,
            rank: TIER_SORT_WEIGHT[tierKey] ?? i,
            model: representativeModel,
            provider: resolved.primaryProvider,
            thinkingLevel: representativeThinking,
            secondaryModel: resolved.secondaryModel,
            secondaryThinking: resolved.secondaryThinking,
            pool: pool.filter(e => e.enabled !== false),
            isWeightedPool,
            cost: effectiveCost,
            criteria: TIER_CRITERIA_HINTS[tierKey] || tierKey
        });
    }

    // Nếu mọi tier đều đắt hơn remainingPoints nhưng baseline đã qua enforceQuota (lượt đầu ngày), giữ lại baseline thấp nhất.
    if (!rawCandidates.length) {
        const fallbackTier = isProTier ? 'proStandard' : 'freeStandard';
        const resolved = resolveModelFromConfig(fallbackTier, isProTier, aiModelConfig, customGeminiModels);
        if (resolved?.primaryModel) {
            const costInfo = computeModelCreditCost({
                model: resolved.primaryModel,
                thinkingLevel: resolved.primaryThinking,
                profile: fallbackTier,
                quotas,
                hasGeometry
            });
            rawCandidates.push({
                tierKey: fallbackTier,
                rank: 0,
                model: resolved.primaryModel,
                provider: resolved.primaryProvider,
                thinkingLevel: resolved.primaryThinking,
                secondaryModel: resolved.secondaryModel,
                secondaryThinking: resolved.secondaryThinking,
                pool: (resolved.pool || []).filter(e => e.enabled !== false),
                isWeightedPool: Boolean(resolved.pool && resolved.pool.filter(e => e.enabled !== false && e.weight > 0).length > 1),
                cost: costInfo.totalCost,
                criteria: TIER_CRITERIA_HINTS[fallbackTier] || fallbackTier
            });
        }
    }

    // Loại trùng lặp (model + thinkingLevel) CHỈ khi cả hai tier KHÔNG dùng weighted pool khác nhau
    const seenPairs = new Set();
    const deduped = [];
    for (const c of rawCandidates) {
        const poolSig = c.isWeightedPool
            ? `pool:${c.pool.map(p => `${p.provider || ''}:${p.model}:${p.thinkingLevel}:${p.weight}`).join('|')}`
            : `${c.model.toLowerCase()}::${c.thinkingLevel}`;
        if (seenPairs.has(poolSig)) continue;
        seenPairs.add(poolSig);
        deduped.push(c);
    }

    deduped.sort((a, b) => (a.cost - b.cost) || (a.rank - b.rank));
    return assignCandidateRoutingSpecs(deduped, isProTier);
}

function assignCandidateRoutingSpecs(deduped, isProTier) {
    if (!deduped.length) return deduped;
    if (!isProTier) {
        return deduped.map(c => {
            const spec = FREE_TIER_METADATA[c.tierKey] || FREE_TIER_METADATA.freeStandard;
            return {
                ...c,
                semanticKey: spec.semanticKey,
                canonicalLevel: spec.canonicalLevel,
                criteria: spec.criteria
            };
        });
    }

    const idxFreeAdv = deduped.findIndex(c => c.tierKey === 'freeAdvanced');
    const idxProStd = deduped.findIndex(c => c.tierKey === 'proStandard');
    const swappedOrder = idxFreeAdv >= 0 && idxProStd >= 0 && idxProStd < idxFreeAdv;

    return deduped.map((c, idx) => {
        let specIdx = 1;
        if (c.tierKey === 'freeAdvanced') specIdx = swappedOrder ? 1 : 0;
        else if (c.tierKey === 'proStandard') specIdx = swappedOrder ? 0 : 1;
        else if (c.tierKey === 'proAdvanced') specIdx = 2;
        else if (c.tierKey === 'proReasoning') specIdx = 3;
        else specIdx = Math.min(PRO_SLOT_SPECS.length - 1, idx);

        const spec = PRO_SLOT_SPECS[specIdx];
        const canonicalLevel = (idx === 0 && c.tierKey === 'proStandard' && idxFreeAdv < 0)
            ? 0.8
            : spec.canonicalLevel;

        return {
            ...c,
            semanticKey: spec.semanticKey,
            canonicalLevel,
            criteria: spec.criteria
        };
    });
}

/** Chuẩn hóa block ảnh sang format Decision 2 API (`{ type: 'image', mime_type, data, resolution }`). */
function normalizeDecisionImages(images = []) {
    if (!Array.isArray(images) || !images.length) return [];
    const total = images.length;
    const resolution = total <= 2 ? 'medium' : 'low';
    const out = [];
    for (const img of images) {
        if (out.length >= 3) break;
        let mime = 'image/jpeg';
        let data = '';

        if (typeof img === 'string') {
            const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(img.trim());
            if (m) {
                mime = m[1].toLowerCase();
                data = m[2].trim();
            } else {
                data = img.trim();
            }
        } else if (img && typeof img === 'object') {
            const rawData = String(img.data || img.base64 || '').trim();
            const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rawData);
            if (m) {
                mime = m[1].toLowerCase();
                data = m[2].trim();
            } else {
                mime = String(img.mimeType || img.mime_type || 'image/jpeg').toLowerCase().trim();
                data = rawData;
            }
        }

        if (mime === 'image/jpg') mime = 'image/jpeg';
        if (!data || !SUPPORTED_IMAGE_MIMES.has(mime)) continue;
        if (data.length > 2_800_000) continue;

        out.push({
            type: 'image',
            mime_type: mime,
            data,
            resolution
        });
    }
    return out;
}

/** Trích xuất đặc trưng cấu trúc khách quan từ đề bài để Decision 2 phân loại chính xác đa môn học. */
export function extractStructuralFeatures(question = '', subject = '', totalImageCount = 0) {
    const raw = String(question || '').trim();
    const compact = raw.replace(/\s+/g, ' ').trim();
    const wordCount = compact ? compact.split(' ').length : 0;

    // Phân biệt trắc nghiệm (A. B. C. D. chữ hoa) với bài tự luận nhiều ý nhỏ (a) b) c) chữ thường)
    const isMultipleChoice = /(?:^|\n|\s)A[.)]\s+\S[\s\S]*?(?:\n|\s)B[.)]\s+\S[\s\S]*?(?:\n|\s)C[.)]\s+\S[\s\S]*?(?:\n|\s)D[.)]\s+\S/.test(raw);

    const subPartLetters = new Set();
    const subRegex = /(?:^|[\n;,.:\s])([a-f])(?:\)|\.(?=\s+[^\d\s]))/g;
    let m;
    while ((m = subRegex.exec(raw)) !== null) {
        subPartLetters.add(m[1]);
    }
    const numberedSubRegex = /(?:^|[\n.;:\s])(?:ý|câu|bài)\s*([1-6])\b/gi;
    const numberedParts = new Set();
    while ((m = numberedSubRegex.exec(raw)) !== null) {
        numberedParts.add(m[1]);
    }
    const subPartCount = Math.max(subPartLetters.size, numberedParts.size);

    const tags = [];
    if (isMultipleChoice) tags.push('Trắc nghiệm A/B/C/D');
    if (subPartCount >= 3) tags.push(`Đề nhiều ý (${subPartCount} ý)`);
    else if (subPartCount === 2) tags.push('Có 2 ý nhỏ');
    else if (wordCount > 0 && wordCount <= 45) tags.push(`Ngắn (${wordCount} từ)`);
    else if (wordCount >= 160) tags.push(`Đề dài (${wordCount} từ)`);

    const hasComplexMath = /(chứng minh|cmr\b|bất đẳng thức|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất|cực trị|cauchy|bunyakovsky|hình chóp|lăng trụ|tứ diện|thiết diện|mặt cầu ngoại tiếp|biện luận|tham số m|nghiệm nguyên|chia hết|đồng quy|trực tâm|góc giữa|khoảng cách giữa)/i.test(raw);
    const hasGeoTerms = /(hình chóp|lăng trụ|tứ diện|hình học|chứng minh|tam giác|đường tròn|tính thể tích|góc giữa|khoảng cách)/i.test(raw);
    const hasAdvancedCoding = /(quy hoạch động|dynamic programming|dijkstra|\bbfs\b|\bdfs\b|segment tree|cây khung|quay lui|nhánh cận|độ phức tạp|\bO\([^)]+\)|thuật toán tối ưu)/i.test(raw);

    const subjLower = String(subject || '').toLowerCase();
    if (/tin/.test(subjLower) && hasAdvancedCoding) {
        tags.push('Dấu hiệu: Thuật toán Tin học nâng cao');
    }

    return {
        wordCount,
        subPartCount,
        isMultipleChoice,
        hasComplexMath,
        hasGeoTerms,
        hasAdvancedCoding,
        totalImageCount,
        summaryTags: tags
    };
}

/** Tạo payload chuẩn cho `POST /v1beta/decisions`. */
export function buildDecisionPayload({
    question = '',
    subject = '',
    grade = '',
    images = [],
    candidates = [],
    allowMathGeometryHint = true,
    includeImages = true,
    includeSignals = true
} = {}) {
    const imageParts = includeImages ? normalizeDecisionImages(images) : [];
    const totalImageCount = Array.isArray(images) ? images.length : 0;
    const truncatedQuestion = String(question || '').replace(/\r\n/g, '\n').trim().slice(0, 3800);
    const features = extractStructuralFeatures(truncatedQuestion, subject, totalImageCount);

    const headerParts = [
        `Môn: ${String(subject || 'Chưa rõ').trim() || 'Chưa rõ'}`,
        `Lớp: ${String(grade || 'Chưa rõ').trim() || 'Chưa rõ'}`,
        `Số ảnh: ${totalImageCount}`
    ];
    for (const t of features.summaryTags) {
        if (headerParts.join(' | ').length + t.length < 210) {
            headerParts.push(t);
        }
    }
    if (allowMathGeometryHint && features.hasGeoTerms && !headerParts.some(p => p.includes('chứng minh'))) {
        const hint = features.hasComplexMath
            ? 'Dấu hiệu: Có yếu tố hình học/chứng minh/vận dụng'
            : 'Dấu hiệu: Có yếu tố hình học/chứng minh';
        if (headerParts.join(' | ').length + hint.length < 245) {
            headerParts.push(hint);
        }
    }

    const textPrompt = `${headerParts.join(' | ')}\nĐề bài:\n${truncatedQuestion}`;
    const input = imageParts.length > 0
        ? [{ type: 'text', text: textPrompt }, ...imageParts]
        : textPrompt;

    const criteria = {};
    for (const c of candidates) {
        const choiceKey = c.semanticKey || c.tierKey;
        criteria[choiceKey] = c.criteria || TIER_CRITERIA_HINTS[c.tierKey] || c.tierKey;
    }

    const questions = {
        route_tier: {
            type: 'choice',
            instructions: 'Chọn duy nhất 1 bậc phù hợp nhất trong criteria cho đề bài này dựa trên môn học, lớp, số ý nhỏ, số bước biến đổi và độ khó suy luận thực tế (không đẩy câu đơn giản lên bậc cao, không hạ câu chứng minh/nhiều ý xuống bậc nhẹ).',
            criteria
        },
        deep_reasoning_needed: {
            type: 'noul',
            instructions: 'Đề bài này có đòi hỏi suy luận sâu nhiều bước, chứng minh phức tạp, biện luận nhiều trường hợp hoặc có bẫy tư duy không?',
            criteria: {
                true_description: 'Đề bài đòi hỏi suy luận sâu nhiều bước, chứng minh phức tạp, bài vận dụng cao hoặc có bẫy tư duy.',
                false_description: 'Đề bài hỏi trực tiếp, chỉ cần nhớ kiến thức, công thức cơ bản hoặc giải ngắn gọn 1-2 bước.'
            }
        }
    };

    if (includeSignals) {
        questions.difficulty_rubric = {
            type: 'score',
            instructions: 'Đánh giá độ khó học thuật tổng thể của đề bài trên thang 4 bậc tăng dần từ Bậc 0 (Rất cơ bản/Nhẹ) đến Bậc 3 (Vận dụng cao/Phân loại).',
            criteria: [
                'Bậc 0 (Cơ bản/Nhẹ): Câu hỏi trực tiếp 1 yêu cầu đơn giản — trắc nghiệm nhận biết/tính 1 bước, hỏi khái niệm SGK, nhận biết biện pháp tu từ/tác dụng ngắn (Văn-Sử-Địa-GDCD), dịch câu/ngữ pháp cơ bản, hoặc thay số 1 công thức.',
                'Bậc 1 (Trung bình chuẩn): Bài tập phổ thông chuẩn 2-4 bước biến đổi, lập phương trình/hệ đơn giản, viết đoạn văn/nghị luận hoặc phân tích văn học đầy đủ ý, câu giải thích cơ chế Lý/Hóa/Sinh vừa phải.',
                'Bậc 2 (Khá-Giỏi): Bài dài từ 3 ý nhỏ (a, b, c...) trở lên, Toán tham số vừa phải, Hóa quy đổi/bảo toàn nhiều chất, code thuật toán Tin học có nhiều ràng buộc, hoặc ảnh chụp đồ thị/bảng số liệu phức tạp.',
                'Bậc 3 (Vận dụng cao): Câu phân loại 9-10 điểm thi HSG/THPTQG, chứng minh hình học phẳng hoặc không gian phức tạp, bất đẳng thức/cực trị, biện luận nhiều trường hợp hoặc ảnh viết tay mờ khó đọc.'
            ]
        };

        questions.is_trivial_or_direct = {
            type: 'noul',
            instructions: 'Đề bài này có phải câu hỏi nhẹ/trực tiếp giải nhanh gọn (trắc nghiệm 1 bước, hỏi đáp khái niệm SGK, nhận biết biện pháp tu từ/ý chính ngắn, chia động từ, thay số 1 công thức) không cần suy luận phức tạp không?',
            criteria: {
                true_description: 'Câu hỏi ngắn gọn, hỏi thẳng kiến thức cơ bản hoặc 1-2 bước quen thuộc, không nhiều ý phụ phức tạp.',
                false_description: 'Bài tập cần nhiều bước biến đổi trung gian, phân tích dài, gồm nhiều ý nhỏ hoặc suy luận phức tạp.'
            }
        };

        questions.is_multi_part_or_long = {
            type: 'noul',
            instructions: 'Đề bài có gồm nhiều ý nhỏ độc lập (từ 3 ý a, b, c trở lên) hoặc yêu cầu viết/trình bày phân tích rất dài không?',
            criteria: {
                true_description: 'Đề bài có từ 3 ý nhỏ (a, b, c...) trở lên hoặc bài tập/luận văn dài cần nhiều luận điểm.',
                false_description: 'Đề bài chỉ có 1-2 yêu cầu gọn, trả lời ngắn hoặc trung bình.'
            }
        };

        questions.is_code_or_algorithm = {
            type: 'noul',
            instructions: 'Đề bài có yêu cầu viết mã nguồn thuật toán (C++, Python, Pascal...), tối ưu độ phức tạp thời gian/bộ nhớ (DP, đồ thị, cấu trúc dữ liệu) không?',
            criteria: {
                true_description: 'Yêu cầu lập trình thuật toán có ràng buộc N/Q, tối ưu độ phức tạp, quy hoạch động, đồ thị hoặc xử lý biên phức tạp.',
                false_description: 'Không phải bài lập trình thuật toán phức tạp.'
            }
        };

        questions.requires_strict_math_precision = {
            type: 'noul',
            instructions: 'Đề bài có đòi hỏi độ chính xác tính toán/biến đổi ký hiệu nghiêm ngặt (đại số nhiều bước, hệ phương trình, hóa học bảo toàn, vật lý nhiều công thức) dễ sai số nếu dùng mô hình nhỏ không?',
            criteria: {
                true_description: 'Nhiều bước biến đổi đại số/hình học/lượng giác/tích phân/bảo toàn mol-e hoặc chứng minh dễ nhầm dấu.',
                false_description: 'Lý thuyết thuần túy, nhận biết hoặc thay số 1 bước đơn giản.'
            }
        };
    }

    if (imageParts.length > 0 || totalImageCount > 0) {
        questions.visual_complexity = {
            type: 'noul',
            instructions: 'Ảnh đính kèm có phức tạp về mặt thị giác (chữ viết tay khó đọc, ảnh mờ, nhiều công thức dày đặc, hình vẽ hình học hoặc bảng số liệu) không?',
            criteria: {
                true_description: 'Ảnh chụp chứa nhiều công thức toán/hóa, hình vẽ hình học, bảng biểu phức tạp, ảnh mờ hoặc chữ viết tay khó đọc.',
                false_description: 'Ảnh chụp chữ in rõ nét, ít chi tiết, hoặc thông tin chính đã thể hiện đủ bằng văn bản.'
            }
        };
    }

    return {
        body: {
            model: DECISION_MODEL_ID,
            input,
            questions
        },
        hasImageParts: imageParts.length > 0
    };
}

function clamp01(val) {
    return Math.min(1, Math.max(0, Number(val) || 0));
}

function extractNoulScore(entry) {
    if (typeof entry === 'number' && Number.isFinite(entry)) return clamp01(entry);
    if (!entry || typeof entry !== 'object') return null;
    if (typeof entry.probability === 'number' && Number.isFinite(entry.probability)) return clamp01(entry.probability);
    if (typeof entry.noul === 'number' && Number.isFinite(entry.noul)) return clamp01(entry.noul);
    if (typeof entry.score === 'number' && Number.isFinite(entry.score)) return clamp01(entry.score);
    if (entry.probabilities && typeof entry.probabilities.true === 'number') return clamp01(entry.probabilities.true);
    if (entry.probabilities && typeof entry.probabilities.yes === 'number') return clamp01(entry.probabilities.yes);
    return null;
}

export function extractRubricScore(entry, maxIndex = 3) {
    if (typeof entry === 'number' && Number.isFinite(entry)) {
        return Math.min(maxIndex, Math.max(0, entry));
    }
    if (!entry || typeof entry !== 'object') return null;
    if (typeof entry.score === 'number' && Number.isFinite(entry.score)) {
        return Math.min(maxIndex, Math.max(0, entry.score));
    }
    if (entry.probabilities && typeof entry.probabilities === 'object') {
        let weighted = 0;
        let weightSum = 0;
        for (const [k, prob] of Object.entries(entry.probabilities)) {
            const idxNum = Number(k);
            const p = Number(prob);
            if (Number.isFinite(idxNum) && idxNum >= 0 && idxNum <= maxIndex && Number.isFinite(p) && p > 0) {
                weighted += idxNum * p;
                weightSum += p;
            }
        }
        if (weightSum > 0) {
            return Math.min(maxIndex, Math.max(0, weighted / weightSum));
        }
    }
    return null;
}

/**
 * Bộ chọn mô hình hiệu chỉnh đa tín hiệu (Gemini Decision 2 Calibrated Ensemble):
 * - Ánh xạ song ánh semanticKey <-> tierKey để UI & telemetry giữ nguyên tên tier chuẩn.
 * - Kết hợp phân phối `choice`, thang điểm `score` (kèm spread-aware confidence), Shannon entropy
 *   và các cảm biến `noul` (deep, trivial, multi-part, code/algorithm, strict math precision, visual).
 * - Hỗ trợ 4 chế độ calibrationMode: 'balanced' (mặc định), 'strict_choice', 'accuracy_first', 'cost_saver'.
 */
export function selectRoutedModel({
    decisionResult = {},
    candidates = [],
    autoRouterCfg = DEFAULT_AUTO_ROUTER_CONFIG,
    defaultCandidate = null
} = {}) {
    const emptyDiagnostics = {
        rubricConfidence: null,
        codeScore: null,
        precisionScore: null,
        decisionEntropy: null,
        calibrationMode: normalizeAutoRouterConfig(autoRouterCfg).calibrationMode,
        calibrationApplied: false
    };

    if (!candidates.length) {
        return {
            selectedCandidate: defaultCandidate,
            rawChoice: null,
            confidence: null,
            probabilities: {},
            deepScore: null,
            visualScore: null,
            rubricScore: null,
            trivialScore: null,
            multiScore: null,
            fusedDifficulty: null,
            decisionMargin: null,
            ...emptyDiagnostics,
            reason: 'no_candidates'
        };
    }

    const cfg = normalizeAutoRouterConfig(autoRouterCfg);
    const answers = decisionResult?.answers || decisionResult?.results || {};
    const routeAnswer = answers?.route_tier || {};

    // Xây dựng bảng tra 2 chiều (chấp nhận cả semanticKey 'level_*' và canonical tierKey)
    const keyToIdx = new Map();
    candidates.forEach((c, idx) => {
        if (c.tierKey) keyToIdx.set(c.tierKey, idx);
        if (c.semanticKey) keyToIdx.set(c.semanticKey, idx);
    });

    const rawChoiceToken = typeof routeAnswer.selectedKey === 'string'
        ? routeAnswer.selectedKey.trim()
        : (typeof routeAnswer.selected === 'string'
            ? routeAnswer.selected.trim()
            : (typeof routeAnswer.choice === 'string' ? routeAnswer.choice.trim() : ''));

    const matchedIdx = keyToIdx.has(rawChoiceToken) ? keyToIdx.get(rawChoiceToken) : -1;
    const rawChoice = matchedIdx >= 0 ? candidates[matchedIdx].tierKey : (rawChoiceToken || null);

    // Chuẩn hóa map xác suất về canonical tierKey để UI & log nhất quán
    const rawProbMap = (routeAnswer.probabilities && typeof routeAnswer.probabilities === 'object')
        ? routeAnswer.probabilities
        : {};
    const canonicalProbabilities = {};
    for (const [k, v] of Object.entries(rawProbMap)) {
        const num = Number(v);
        if (!Number.isFinite(num)) continue;
        const targetIdx = keyToIdx.get(k);
        const outKey = targetIdx !== undefined ? candidates[targetIdx].tierKey : k;
        canonicalProbabilities[outKey] = (canonicalProbabilities[outKey] || 0) + num;
    }

    let confidence = null;
    if (typeof routeAnswer.confidence === 'number' && Number.isFinite(routeAnswer.confidence)) {
        confidence = routeAnswer.confidence;
    } else if (rawChoice && typeof canonicalProbabilities[rawChoice] === 'number') {
        confidence = canonicalProbabilities[rawChoice];
    } else {
        const vals = Object.values(canonicalProbabilities).filter(v => typeof v === 'number' && Number.isFinite(v));
        if (vals.length) confidence = Math.max(...vals);
    }

    const rubricScore = extractRubricScore(answers?.difficulty_rubric, 3);
    const rubricConfidence = (typeof answers?.difficulty_rubric?.confidence === 'number' && Number.isFinite(answers.difficulty_rubric.confidence))
        ? clamp01(answers.difficulty_rubric.confidence)
        : null;
    const trivialScore = extractNoulScore(answers?.is_trivial_or_direct);
    const multiScore = extractNoulScore(answers?.is_multi_part_or_long);
    const deepScore = extractNoulScore(answers?.deep_reasoning_needed);
    const codeScore = extractNoulScore(answers?.is_code_or_algorithm);
    const precisionScore = extractNoulScore(answers?.requires_strict_math_precision);
    const visualScore = extractNoulScore(answers?.visual_complexity);

    const defaultIdxFound = defaultCandidate
        ? candidates.findIndex(c => c.tierKey === defaultCandidate.tierKey)
        : 0;
    const safeDefaultIdx = defaultIdxFound >= 0 ? defaultIdxFound : 0;

    if (matchedIdx < 0) {
        return {
            selectedCandidate: candidates[safeDefaultIdx],
            rawChoice,
            confidence,
            probabilities: canonicalProbabilities,
            deepScore,
            visualScore,
            rubricScore,
            trivialScore,
            multiScore,
            fusedDifficulty: null,
            decisionMargin: null,
            rubricConfidence,
            codeScore,
            precisionScore,
            decisionEntropy: null,
            calibrationMode: cfg.calibrationMode,
            calibrationApplied: false,
            reason: 'invalid_choice_fallback'
        };
    }

    // Mảng xác suất chuẩn hóa [p_0, ..., p_{K-1}]
    const probs = candidates.map(c => Math.max(0, Number(canonicalProbabilities[c.tierKey]) || 0));
    const probSum = probs.reduce((acc, x) => acc + x, 0);
    if (probSum > 0) {
        for (let i = 0; i < probs.length; i += 1) probs[i] /= probSum;
    } else {
        probs[matchedIdx] = 1;
    }

    const top1Prob = probs[matchedIdx];
    const otherProbs = probs.filter((_, i) => i !== matchedIdx);
    const top2Prob = otherProbs.length ? Math.max(...otherProbs) : 0;
    const decisionMargin = Math.round((top1Prob - top2Prob) * 1000) / 1000;

    // Shannon entropy chuẩn hóa [0..1]: càng gần 1 mô hình càng phân vân giữa nhiều bậc
    let decisionEntropy = 0;
    if (candidates.length > 1) {
        const rawEntropy = probs.reduce((acc, p) => (p > 1e-9 ? acc - p * Math.log(p) : acc), 0);
        decisionEntropy = Math.round(clamp01(rawEntropy / Math.log(candidates.length)) * 1000) / 1000;
    }

    const levels = candidates.map((c, i) => (
        typeof c.canonicalLevel === 'number' && Number.isFinite(c.canonicalLevel)
            ? c.canonicalLevel
            : (DEFAULT_TIER_CAPABILITY[c.tierKey] ?? i)
    ));
    const choiceExpected = probs.reduce((acc, p, i) => acc + p * levels[i], 0);

    const hasRichSignals = rubricScore !== null || trivialScore !== null || multiScore !== null || codeScore !== null || precisionScore !== null;
    let atomicLevel = null;
    if (hasRichSignals) {
        const tVal = trivialScore !== null ? trivialScore : (deepScore !== null ? Math.max(0.05, 0.85 - deepScore) : 0.5);
        const rVal = deepScore !== null ? deepScore : 0.25;
        const mVal = multiScore !== null ? multiScore : 0.20;
        const pVal = precisionScore !== null ? precisionScore : 0.0;
        const cVal = codeScore !== null ? codeScore : 0.0;
        const vVal = visualScore !== null ? visualScore : 0.0;
        atomicLevel = Math.min(3, Math.max(0, 0.78 * (1 - tVal) + 0.95 * rVal + 0.50 * mVal + 0.45 * vVal + 0.42 * pVal + 0.38 * cVal));
    }

    let fusedDifficulty = null;
    if (rubricScore !== null && atomicLevel !== null) {
        const rubW = rubricConfidence !== null ? (0.28 + 0.14 * rubricConfidence) : 0.37;
        const choiceW = 0.38;
        const atomW = Math.max(0.15, 1 - rubW - choiceW);
        fusedDifficulty = choiceW * choiceExpected + rubW * rubricScore + atomW * atomicLevel;
    } else if (rubricScore !== null) {
        fusedDifficulty = 0.50 * choiceExpected + 0.50 * rubricScore;
    } else if (atomicLevel !== null) {
        fusedDifficulty = 0.55 * choiceExpected + 0.45 * atomicLevel;
    }
    if (fusedDifficulty !== null) {
        fusedDifficulty = Math.round(fusedDifficulty * 1000) / 1000;
    }

    let chosenIdx = matchedIdx;
    let reason = 'choice_accepted';
    let calibrationApplied = false;

    const isLowConf = confidence !== null && confidence < cfg.confidenceThreshold;
    const isAmbiguous = isLowConf || (decisionEntropy >= 0.74 && decisionMargin < 0.22);
    const strongHardSignal = (deepScore !== null && deepScore >= 0.78)
        || (precisionScore !== null && precisionScore >= 0.80)
        || (codeScore !== null && codeScore >= 0.80);
    const strongTrivialSignal = (trivialScore !== null && trivialScore >= 0.72)
        && (deepScore === null || deepScore <= 0.22)
        && (precisionScore === null || precisionScore <= 0.35)
        && (codeScore === null || codeScore <= 0.35);

    if (cfg.calibrationMode === 'cost_saver') {
        const mildTrivial = (trivialScore !== null && trivialScore >= 0.62)
            && (deepScore === null || deepScore <= 0.30)
            && (precisionScore === null || precisionScore <= 0.40)
            && (rubricScore === null || rubricScore <= 0.85);
        if (chosenIdx > 0 && mildTrivial && probs[chosenIdx - 1] >= 0.18) {
            chosenIdx -= 1;
            reason = 'decision2_cost_saver_downgrade';
            calibrationApplied = true;
        }
    } else if (cfg.calibrationMode === 'accuracy_first') {
        const hardNeed = strongHardSignal || (visualScore !== null && visualScore >= 0.80);
        if (chosenIdx < candidates.length - 1 && hardNeed && (fusedDifficulty !== null && fusedDifficulty >= levels[chosenIdx] + 0.65)) {
            chosenIdx += 1;
            reason = 'decision2_accuracy_upgrade';
            calibrationApplied = true;
        } else if (isAmbiguous && chosenIdx < candidates.length - 1 && probs[chosenIdx + 1] >= 0.22 && (deepScore ?? 0) >= 0.55) {
            chosenIdx += 1;
            reason = 'decision2_accuracy_ambiguous_upgrade';
            calibrationApplied = true;
        }
    } else if (cfg.calibrationMode === 'balanced' && isAmbiguous) {
        // Chỉ hiệu chỉnh khi Decision 2 phân vân (confidence thấp hoặc entropy cao + margin hẹp)
        const candidateDiff = fusedDifficulty !== null ? fusedDifficulty - levels[chosenIdx] : 0;
        if (chosenIdx > 0 && strongTrivialSignal && (rubricScore === null || rubricScore <= 0.65) && probs[chosenIdx - 1] >= 0.25) {
            chosenIdx -= 1;
            reason = 'decision2_balanced_downgrade_trivial';
            calibrationApplied = true;
        } else if (chosenIdx < candidates.length - 1 && strongHardSignal && candidateDiff >= 0.75 && (rubricScore === null || rubricScore >= 1.85)) {
            chosenIdx += 1;
            reason = 'decision2_balanced_upgrade_hard';
            calibrationApplied = true;
        }
    }

    if (!calibrationApplied && isLowConf) {
        if (cfg.uncertainStrategy === 'keep_profile') {
            chosenIdx = safeDefaultIdx;
            reason = 'low_confidence_keep_profile';
        } else {
            reason = 'low_confidence_direct_choice';
        }
    }

    return {
        selectedCandidate: candidates[chosenIdx],
        rawChoice,
        confidence,
        probabilities: canonicalProbabilities,
        deepScore,
        visualScore,
        rubricScore,
        trivialScore,
        multiScore,
        fusedDifficulty,
        decisionMargin,
        rubricConfidence,
        codeScore,
        precisionScore,
        decisionEntropy,
        calibrationMode: cfg.calibrationMode,
        calibrationApplied,
        reason
    };
}

function extractDecisionErrorMessage(rawText = '') {
    const raw = String(rawText || '').trim();
    if (!raw) return '';
    try {
        const j = JSON.parse(raw);
        if (Array.isArray(j) && j[0]?.error?.message) return String(j[0].error.message).slice(0, 320);
        return String(j?.error?.message || j?.message || raw).slice(0, 320);
    } catch {
        return raw.slice(0, 320);
    }
}

function classifyDecisionHttpFailure(status, errText = '') {
    const lower = String(errText || '').toLowerCase();
    if (status === 429) {
        return (lower.includes('per_day') || lower.includes('daily') || lower.includes('rpd')) ? 'rpd' : 'rpm';
    }
    if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
        return 'invalid-key';
    }
    return 'failure';
}

function buildGatewayDecisionsEndpoint(rawGatewayUrl) {
    const raw = String(rawGatewayUrl || '').trim();
    if (!raw) return null;
    if (/\/v1beta\/decisions\/?$/i.test(raw)) return raw.replace(/\/+$/, '');
    const m = raw.match(/gateway\.ai\.cloudflare\.com\/v1\/([^/]+)\/([^/]+)/i);
    if (m) {
        return `https://gateway.ai.cloudflare.com/v1/${m[1]}/${m[2]}/google-ai-studio/v1beta/decisions`;
    }
    if (/^https?:\/\//i.test(raw)) {
        return `${raw.replace(/\/+$/, '')}/v1beta/decisions`;
    }
    return null;
}

function isTimeoutErr(err) {
    const msg = String(err?.message || err || '');
    return err?.name === 'TimeoutError' || err?.name === 'AbortError' || /timeout|aborted/i.test(msg);
}

/**
 * Thực hiện gọi `gemini-decision-2` để chọn mô hình tối ưu trong tập `candidates`.
 * Luôn trả về `{ routed: false, ... }` thay vì ném lỗi để luồng giải bài Fail-Open an toàn.
 */
export async function routeWithDecisionModel(env, {
    question = '',
    subject = '',
    grade = '',
    images = [],
    candidates = [],
    defaultCandidate = null,
    autoRouterCfg = DEFAULT_AUTO_ROUTER_CONFIG,
    keys = [],
    modelLimits = {},
    gatewayUrl = '',
    fetchImpl = null,
    coordinatorImpl = null
} = {}) {
    const t0 = Date.now();
    if (!Array.isArray(candidates) || candidates.length < 2) {
        return { routed: false, fallbackReason: 'insufficient_candidates', latencyMs: 0 };
    }
    if (!Array.isArray(keys) || !keys.length) {
        return { routed: false, fallbackReason: 'no_api_keys', latencyMs: 0 };
    }

    const cfg = normalizeAutoRouterConfig(autoRouterCfg);
    const coordinator = coordinatorImpl || ((action, payload) => callCoordinator(env, action, payload));
    const doFetch = fetchImpl || globalThis.fetch;
    const limits = limitsFor(DECISION_MODEL_ID, modelLimits);

    let reserved = null;
    try {
        reserved = await coordinator('reserve', {
            keys,
            model: DECISION_MODEL_ID,
            rpm: limits.rpm,
            rpd: limits.rpd,
            exclude: []
        });
    } catch (e) {
        return { routed: false, fallbackReason: 'reserve_error', error: e?.message || String(e), latencyMs: Date.now() - t0 };
    }

    if (!reserved?.ok || !reserved.keyHash) {
        return {
            routed: false,
            fallbackReason: `reserve_${reserved?.reason || 'unavailable'}`,
            latencyMs: Date.now() - t0
        };
    }

    const keyEntry = keys.find(k => k.keyHash === reserved.keyHash);
    if (!keyEntry?.key) {
        await coordinator('settle', {
            keyHash: reserved.keyHash,
            model: DECISION_MODEL_ID,
            profile: DECISION_PROFILE_KEY,
            outcome: 'failure',
            rpd: limits.rpd
        }).catch(() => {});
        return { routed: false, fallbackReason: 'missing_reserved_key', latencyMs: Date.now() - t0 };
    }

    const settle = outcome => coordinator('settle', {
        keyHash: reserved.keyHash,
        model: DECISION_MODEL_ID,
        profile: DECISION_PROFILE_KEY,
        outcome,
        rpd: limits.rpd
    }).catch(() => {});

    const proxyEndpoint = cfg.allowGatewayProxy ? buildGatewayDecisionsEndpoint(gatewayUrl) : null;
    const primaryEndpoint = proxyEndpoint || DIRECT_DECISIONS_ENDPOINT;
    const deadlineAt = t0 + cfg.timeoutMs;

    const invokeEndpoint = async (endpoint, includeImages, includeSignals = true) => {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs < 150) {
            const timeoutErr = new Error('Decision router budget exceeded');
            timeoutErr.name = 'TimeoutError';
            throw timeoutErr;
        }
        const built = buildDecisionPayload({
            question,
            subject,
            grade,
            images,
            candidates,
            allowMathGeometryHint: cfg.allowMathGeometryHint,
            includeImages,
            includeSignals
        });
        const resp = await doFetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': keyEntry.key
            },
            body: JSON.stringify(built.body),
            signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(remainingMs) : undefined
        });
        const rawText = await resp.text().catch(() => '');
        return { resp, rawText, hasImageParts: built.hasImageParts, includeSignals };
    };

    try {
        let activeEndpoint = primaryEndpoint;
        let includeImgFlag = true;
        let attempt = await invokeEndpoint(activeEndpoint, includeImgFlag, true);
        let firstProxyError = '';

        // Fallback 1: Nếu Cloudflare AI Gateway proxy chưa hỗ trợ path /v1beta/decisions (400/404/405/502) -> gọi thẳng Google.
        if (!attempt.resp.ok && proxyEndpoint && [400, 404, 405, 502, 503].includes(attempt.resp.status)) {
            firstProxyError = extractDecisionErrorMessage(attempt.rawText);
            if (deadlineAt - Date.now() >= 350) {
                activeEndpoint = DIRECT_DECISIONS_ENDPOINT;
                attempt = await invokeEndpoint(activeEndpoint, includeImgFlag, true);
            }
        }

        // Fallback 2: Nếu gửi ảnh gây HTTP 400 (schema/ảnh không tương thích) -> thử lại 1 lần text-only trong thời gian còn lại.
        if (!attempt.resp.ok && attempt.resp.status === 400 && attempt.hasImageParts && (deadlineAt - Date.now() >= 350)) {
            includeImgFlag = false;
            attempt = await invokeEndpoint(proxyEndpoint && attempt.resp.status !== 404 ? activeEndpoint : DIRECT_DECISIONS_ENDPOINT, includeImgFlag, true);
        }

        // Fallback 3: Nếu vẫn HTTP 400 (trường mở rộng không tương thích) -> thử lại với câu hỏi tối giản `includeSignals: false`.
        if (!attempt.resp.ok && attempt.resp.status === 400 && attempt.includeSignals && (deadlineAt - Date.now() >= 350)) {
            attempt = await invokeEndpoint(activeEndpoint, includeImgFlag, false);
        }

        if (!attempt.resp.ok) {
            const outcome = classifyDecisionHttpFailure(attempt.resp.status, attempt.rawText);
            const upstreamMsg = extractDecisionErrorMessage(attempt.rawText);
            const combinedError = firstProxyError && upstreamMsg && firstProxyError !== upstreamMsg
                ? `${upstreamMsg} (Proxy: ${firstProxyError})`
                : (upstreamMsg || firstProxyError || `HTTP ${attempt.resp.status}`);
            await settle(outcome);
            return {
                routed: false,
                fallbackReason: `http_${attempt.resp.status}_${outcome}`,
                error: combinedError,
                latencyMs: Date.now() - t0
            };
        }

        let parsed = null;
        try {
            parsed = attempt.rawText ? JSON.parse(attempt.rawText) : null;
        } catch {
            await settle('failure');
            return { routed: false, fallbackReason: 'invalid_json', latencyMs: Date.now() - t0 };
        }

        await settle('success');
        const selection = selectRoutedModel({
            decisionResult: parsed,
            candidates,
            autoRouterCfg: cfg,
            defaultCandidate: defaultCandidate || candidates[0]
        });

        // Gemini Decision 2 trả `parsed.usage` (`total_input_tokens`, `total_output_tokens`, `total_tokens`),
        // đồng thời vẫn giữ tương thích ngược với `parsed.usageMetadata`.
        const d2Usage = parsed?.usage;
        const um = parsed?.usageMetadata;
        let routerUsage = null;
        if (d2Usage && typeof d2Usage === 'object') {
            const inTok = Math.max(0, parseInt(d2Usage.total_input_tokens ?? d2Usage.prompt_tokens, 10) || 0);
            const outTok = Math.max(0, parseInt(d2Usage.total_output_tokens ?? d2Usage.completion_tokens, 10) || 0);
            const totTok = Math.max(0, parseInt(d2Usage.total_tokens, 10) || 0) || (inTok + outTok);
            if (inTok > 0 || outTok > 0 || totTok > 0) {
                routerUsage = {
                    inputTokens: inTok,
                    outputTokens: outTok,
                    candidatesTokens: outTok,
                    thoughtsTokens: 0,
                    totalTokens: totTok,
                    hasTokenUsage: true
                };
            }
        } else if (um && typeof um === 'object') {
            const inTok = Math.max(0, parseInt(um.promptTokenCount, 10) || 0);
            const candTok = Math.max(0, parseInt(um.candidatesTokenCount, 10) || 0);
            const thTok = Math.max(0, parseInt(um.thoughtsTokenCount, 10) || 0);
            const rawTot = Math.max(0, parseInt(um.totalTokenCount, 10) || 0);
            const outTok = (candTok + thTok) || (rawTot > inTok ? rawTot - inTok : 0);
            const totTok = rawTot || (inTok + outTok);
            if (inTok > 0 || outTok > 0 || totTok > 0) {
                routerUsage = {
                    inputTokens: inTok,
                    outputTokens: outTok,
                    candidatesTokens: candTok,
                    thoughtsTokens: thTok,
                    totalTokens: totTok,
                    hasTokenUsage: true
                };
            }
        }

        return {
            routed: true,
            decisionModel: DECISION_MODEL_ID,
            keyHash: reserved.keyHash,
            latencyMs: Date.now() - t0,
            ...(routerUsage ? { usage: routerUsage } : {}),
            ...selection
        };
    } catch (err) {
        await settle('failure');
        return {
            routed: false,
            fallbackReason: isTimeoutErr(err) ? 'timeout' : 'network_error',
            error: err?.message || String(err),
            latencyMs: Date.now() - t0
        };
    }
}
