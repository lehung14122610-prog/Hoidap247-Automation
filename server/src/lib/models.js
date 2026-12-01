/**
 * Danh mục model, hạn mức RPM/RPD, định giá Deploy Models ($) và quy tắc chọn model / thinking level.
 * Thuần hàm: không giữ trạng thái toàn cục.
 */

export const DEPLOY_DEFAULT_KEY_BUDGET_USD = 1.0;
export const DEPLOY_DEFAULT_RPM = 60;
export const INTELLAVUS_DEFAULT_KEY_BUDGET_USD = 1.0;
export const INTELLAVUS_DEFAULT_RPM = 300;

/** Danh mục mô hình miễn phí ($1/key) trên nền tảng Deploy Models (portal.deploy.com) */
export const DEPLOY_MODELS = {
    'deepseek-ai/deepseek-v4.1-flash-1017': {
        id: 'deepseek-ai/deepseek-v4.1-flash-1017',
        label: 'DeepSeek-V4.1-Flash-1017',
        provider: 'deploy',
        rpm: DEPLOY_DEFAULT_RPM,
        rpd: 100000,
        type: 'deploy',
        multimodal: true,
        pricing: {
            inputPer1M: 0.10,
            outputPer1M: 0.35,
            cachePer1M: 0.003
        },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'zai-org/glm-5.3-flash': {
        id: 'zai-org/glm-5.3-flash',
        label: 'Z.AI GLM-5.3-Flash',
        provider: 'deploy',
        rpm: DEPLOY_DEFAULT_RPM,
        rpd: 100000,
        type: 'deploy',
        multimodal: true,
        pricing: {
            inputPer1M: 0.05,
            outputPer1M: 0.17,
            cachePer1M: 0.01
        },
        thinkingLevels: ['low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    }
};

export const DEPLOY_MODEL_IDS = Object.keys(DEPLOY_MODELS);

/** Danh mục 10 mô hình chat miễn phí ($1/key — RPM 300) trên nền tảng Intellavus (intellavus.com — DashScope) */
export const INTELLAVUS_MODELS = {
    'qwen3.5-flash': {
        id: 'qwen3.5-flash',
        label: 'Qwen 3.5 Flash',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'budget', // Hybrid thinking: enable_thinking + thinking_budget
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.03, outputPer1M: 0.32, cachePer1M: 0.03 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingBudgetMap: { low: 2048, medium: 8192, high: 16384, xhigh: 32768 }
    },
    'qwen3.8-flash': {
        id: 'qwen3.8-flash',
        label: 'Qwen 3.8 Flash',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid', // DashScope Qwen 3.8: enable_thinking + reasoning_effort (low | medium | xhigh)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.15, outputPer1M: 0.51, cachePer1M: 0.15 },
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'xhigh', xhigh: 'xhigh' }
    },
    'qwen3-coder-flash': {
        id: 'qwen3-coder-flash',
        label: 'Qwen 3 Coder Flash',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: false,
        thinkingControl: 'none', // Non-thinking instruct model
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.25, outputPer1M: 0.98, cachePer1M: 0.25 },
        thinkingLevels: ['minimal']
    },
    'qwen3.7-plus': {
        id: 'qwen3.7-plus',
        label: 'Qwen 3.7 Plus',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid', // Hybrid thinking: enable_thinking + reasoning_effort (low | medium | high | xhigh)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.32, outputPer1M: 1.29, cachePer1M: 0.32 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'deepseek-v4.1-flash': {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid', // Hybrid thinking: enable_thinking + reasoning_effort (low | high | max)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.38, outputPer1M: 1.51, cachePer1M: 0.38 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'kimi-k2.7-code': {
        id: 'kimi-k2.7-code',
        label: 'Kimi K2.7 Code',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'fixed_on', // Thinking-only cố định (không tắt, không nhận reasoning_effort/thinking_budget)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.97, outputPer1M: 4.02, cachePer1M: 0.97 },
        thinkingLevels: ['high']
    },
    'deepseek-v4-pro-0813': {
        id: 'deepseek-v4-pro-0813',
        label: 'DeepSeek V4 Pro',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid', // Hybrid thinking: enable_thinking + reasoning_effort (low | high | max)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 1.32, outputPer1M: 3.96, cachePer1M: 1.32 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'glm-5.3': {
        id: 'glm-5.3',
        label: 'GLM 5.3',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: true,
        thinkingControl: 'effort_always_on', // Thinking-only (không được truyền enable_thinking: false!) + reasoning_effort (low | high | max)
        sendEnableThinkingTrue: true,
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 1.41, outputPer1M: 4.93, cachePer1M: 1.41 },
        thinkingLevels: ['low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'qwen3.8-max': {
        id: 'qwen3.8-max',
        label: 'Qwen 3.8 Max',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid', // DashScope Qwen 3.8: enable_thinking + reasoning_effort (low | medium | xhigh)
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 2.01, outputPer1M: 6.03, cachePer1M: 2.01 },
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'xhigh', xhigh: 'xhigh' }
    },
    'kimi-k3': {
        id: 'kimi-k3',
        label: 'Kimi K3',
        provider: 'intellavus',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_always_on', // Always-on thinking + reasoning_effort (low | high | max), không dùng thinking_budget
        sendEnableThinkingTrue: false,
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 3.59, outputPer1M: 17.94, cachePer1M: 3.59 },
        thinkingLevels: ['low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    }
};

export const INTELLAVUS_MODEL_IDS = Object.keys(INTELLAVUS_MODELS);

export function isDollarQuotaProvider(provider) {
    const p = String(provider || '').toLowerCase().trim();
    return p === 'deploy' || p === 'intellavus';
}

export const DEFAULT_MODEL_LIMITS = {
    'gemini-4-hydrogen': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.6-flash': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.8-flash': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.1-flash-lite': { rpm: 15, rpd: 500, type: 'flash-lite' },
    'gemini-3.5-flash-lite': { rpm: 15, rpd: 500, type: 'flash-lite' },
    'gemini-decision-1': { rpm: 200, rpd: 10000, type: 'decision' },
    'deepseek-ai/deepseek-v4.1-flash-1017': { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy', provider: 'deploy' },
    'zai-org/glm-5.3-flash': { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy', provider: 'deploy' },
    ...Object.fromEntries(INTELLAVUS_MODEL_IDS.map(id => [id, { rpm: INTELLAVUS_DEFAULT_RPM, rpd: 100000, type: 'intellavus', provider: 'intellavus' }]))
};

const CUSTOM_DEFAULT = { rpm: 5, rpd: 20, type: 'custom' };

/** Xác định provider của model ('deploy', 'intellavus' hoặc 'gemini'). */
export function getModelProvider(modelId, customGeminiModels = []) {
    const id = String(modelId || '').toLowerCase().trim();
    if (!id) return 'gemini';
    if (DEPLOY_MODELS[id]) return 'deploy';
    if (INTELLAVUS_MODELS[id]) return 'intellavus';
    if (id.startsWith('deepseek-ai/') || id.startsWith('zai-org/')) return 'deploy';
    if (Array.isArray(customGeminiModels)) {
        const custom = customGeminiModels.find(m => String(typeof m === 'string' ? m : m?.id || '').toLowerCase().trim() === id);
        const p = custom && typeof custom === 'object' ? String(custom.provider || '').toLowerCase() : '';
        if (p === 'deploy' || p === 'intellavus') return p;
    }
    return 'gemini';
}

export function isDeployModel(modelId, customGeminiModels = []) {
    return getModelProvider(modelId, customGeminiModels) === 'deploy';
}

export function isIntellavusModel(modelId, customGeminiModels = []) {
    return getModelProvider(modelId, customGeminiModels) === 'intellavus';
}

export function getDeployModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return DEPLOY_MODELS[id] || null;
}

export function getIntellavusModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return INTELLAVUS_MODELS[id] || null;
}

export function getDeployModelPricing(modelId) {
    const spec = getDeployModelSpec(modelId);
    if (spec?.pricing) return spec.pricing;
    return { inputPer1M: 0.10, outputPer1M: 0.35, cachePer1M: 0.01 };
}

export function getIntellavusModelPricing(modelId) {
    const spec = getIntellavusModelSpec(modelId);
    if (spec?.pricing) return spec.pricing;
    return { inputPer1M: 0.15, outputPer1M: 0.51, cachePer1M: 0.15 };
}

/** Ánh xạ thinkingLevel nội bộ sang reasoning_effort chuẩn Deploy Models API. */
export function resolveDeployReasoningEffort(thinkingLevel, modelId) {
    const spec = getDeployModelSpec(modelId);
    const lvl = String(thinkingLevel || 'low').toLowerCase().trim();
    if (spec?.reasoningEffortMap && spec.reasoningEffortMap[lvl]) {
        return spec.reasoningEffortMap[lvl];
    }
    if (lvl === 'minimal') return 'none';
    if (lvl === 'xhigh') return 'max';
    if (lvl === 'high' || lvl === 'medium') return 'high';
    return 'low';
}

/**
 * Ánh xạ thinkingLevel nội bộ sang tham số suy luận chuẩn xác cho TỪNG model Intellavus (Alibaba Cloud DashScope):
 * - KHÔNG bao giờ gửi đồng thời reasoning_effort và thinking_budget (DashScope từ chối 400).
 * - KHÔNG gửi enable_thinking: false cho model thinking-only (glm-5.3, kimi-k2.7-code, kimi-k3).
 * - Không gửi tham số suy luận cho model non-thinking (qwen3-coder-flash) hoặc fixed-thinking (kimi-k2.7-code).
 */
export function resolveIntellavusThinkingParams(thinkingLevel, modelId) {
    const spec = getIntellavusModelSpec(modelId);
    const lvl = String(thinkingLevel || 'low').toLowerCase().trim();

    if (spec) {
        const mode = spec.thinkingControl || (spec.supportsThinking === false ? 'none' : 'budget');
        if (mode === 'none' || mode === 'fixed_on') {
            return {};
        }
        if (mode === 'budget') {
            if (lvl === 'minimal') return { enable_thinking: false };
            const budgetMap = spec.thinkingBudgetMap || { low: 2048, medium: 8192, high: 16384, xhigh: 32768 };
            return { enable_thinking: true, thinking_budget: budgetMap[lvl] || 2048 };
        }
        if (mode === 'effort_hybrid') {
            if (lvl === 'minimal') return { enable_thinking: false };
            const effort = spec.reasoningEffortMap?.[lvl] || 'low';
            return { enable_thinking: true, reasoning_effort: effort };
        }
        if (mode === 'effort_always_on') {
            const effort = spec.reasoningEffortMap?.[lvl] || 'high';
            return spec.sendEnableThinkingTrue
                ? { enable_thinking: true, reasoning_effort: effort }
                : { reasoning_effort: effort };
        }
    }

    // Fallback cho model ID thử nghiệm mới nhập tay trong Labs AI (provider=intellavus)
    if (lvl === 'minimal') return { enable_thinking: false };
    const fallbackEffort = lvl === 'xhigh' ? 'xhigh' : (lvl === 'high' ? 'high' : (lvl === 'medium' ? 'medium' : 'low'));
    return { enable_thinking: true, reasoning_effort: fallbackEffort };
}

function computeUsdByPricing(pricing, usage) {
    if (!usage || typeof usage !== 'object' || !pricing) return 0;
    const rawIn = Math.max(0, Number(usage.inputTokens ?? usage.prompt_tokens ?? 0) || 0);
    const rawCached = Math.max(0, Number(usage.cachedTokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0) || 0);
    const cachedTokens = Math.min(rawIn, rawCached);
    const uncachedInputTokens = Math.max(0, rawIn - cachedTokens);
    const outputTokens = Math.max(0, Number(usage.outputTokens ?? usage.completion_tokens ?? 0) || 0);

    const cacheRate = pricing.cachePer1M ?? pricing.inputPer1M;
    const cost = (uncachedInputTokens / 1_000_000) * pricing.inputPer1M
        + (cachedTokens / 1_000_000) * cacheRate
        + (outputTokens / 1_000_000) * pricing.outputPer1M;
    return Number.isFinite(cost) && cost > 0 ? Number(cost.toFixed(14)) : 0;
}

/** Tính chi phí USD chính xác (14 chữ số thập phân ngầm) theo bảng giá Deploy Models. */
export function computeDeployCostUsd(modelId, usage) {
    return computeUsdByPricing(getDeployModelPricing(modelId), usage);
}

/** Tính chi phí USD chính xác (14 chữ số thập phân ngầm) theo bảng giá Intellavus. */
export function computeIntellavusCostUsd(modelId, usage) {
    return computeUsdByPricing(getIntellavusModelPricing(modelId), usage);
}

/** Tính chi phí USD theo nhà cung cấp ('deploy' | 'intellavus'). */
export function computeProviderCostUsd(provider, modelId, usage) {
    if (provider === 'intellavus') return computeIntellavusCostUsd(modelId, usage);
    if (provider === 'deploy') return computeDeployCostUsd(modelId, usage);
    return 0;
}

/** Bảng hạn mức = mặc định + model tuỳ chỉnh do Admin khai báo (customGeminiModels). */
export function buildModelLimits(customGeminiModels) {
    const table = { ...DEFAULT_MODEL_LIMITS };
    if (Array.isArray(customGeminiModels)) {
        for (const entry of customGeminiModels) {
            const id = (typeof entry === 'string' ? entry : entry?.id || '').trim().toLowerCase();
            if (!id) continue;
            const rawProv = typeof entry === 'object' ? String(entry?.provider || '').toLowerCase() : '';
            const provider = rawProv === 'deploy' || Boolean(DEPLOY_MODELS[id])
                ? 'deploy'
                : (rawProv === 'intellavus' || Boolean(INTELLAVUS_MODELS[id]) ? 'intellavus' : 'gemini');
            table[id] = {
                rpm: parseInt(entry?.rpm, 10) || (provider === 'intellavus' ? INTELLAVUS_DEFAULT_RPM : (provider === 'deploy' ? DEPLOY_DEFAULT_RPM : 5)),
                rpd: parseInt(entry?.rpd, 10) || (isDollarQuotaProvider(provider) ? 100000 : 20),
                type: isDollarQuotaProvider(provider) ? provider : 'custom',
                ...(isDollarQuotaProvider(provider) ? { provider } : {})
            };
        }
    }
    return table;
}

/** Hạn mức của một model; model lạ do Admin cấu hình vẫn được chạy với mặc định thận trọng. */
export function limitsFor(model, table = DEFAULT_MODEL_LIMITS) {
    if (table[model]) return table[model];
    const id = String(model || '').toLowerCase().trim();
    if (DEPLOY_MODELS[id]) return { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy', provider: 'deploy' };
    if (INTELLAVUS_MODELS[id]) return { rpm: INTELLAVUS_DEFAULT_RPM, rpd: 100000, type: 'intellavus', provider: 'intellavus' };
    return CUSTOM_DEFAULT;
}

/** Chỉ cho phép tên model hợp lệ (hỗ trợ cả model Gemini và model Deploy dạng org/model). */
export function isSafeModelName(model) {
    if (typeof model !== 'string' || model.length < 3 || model.length > 100 || model.includes('..')) return false;
    return /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?$/i.test(model);
}

/** Bảng thinking levels được hỗ trợ cho từng model tích hợp sẵn */
export const MODEL_THINKING_LEVELS = {
    'gemini-3.1-flash-lite': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.5-flash-lite': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.6-flash': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.8-flash': ['low', 'medium', 'high'],
    'gemini-4-hydrogen': ['low', 'medium', 'high', 'xhigh'],
    'gemma-4': ['minimal', 'high'],
    'deepseek-ai/deepseek-v4.1-flash-1017': ['minimal', 'low', 'high', 'xhigh'],
    'zai-org/glm-5.3-flash': ['low', 'high', 'xhigh'],
    ...Object.fromEntries(INTELLAVUS_MODEL_IDS.map(id => [id, INTELLAVUS_MODELS[id].thinkingLevels]))
};

/** Lấy danh sách thinking levels hỗ trợ cho model */
export function getSupportedThinkingLevels(modelId, customGeminiModels = []) {
    if (!modelId) return ['off'];
    const id = modelId.toLowerCase().trim();
    if (MODEL_THINKING_LEVELS[id]) {
        return MODEL_THINKING_LEVELS[id];
    }
    if (id.includes('gemma')) {
        return ['minimal', 'high'];
    }
    if (Array.isArray(customGeminiModels)) {
        const custom = customGeminiModels.find(m => String(typeof m === 'string' ? m : m?.id || '').toLowerCase().trim() === id);
        if (custom && Array.isArray(custom.thinkingLevels) && custom.thinkingLevels.length > 0) {
            return custom.thinkingLevels;
        }
    }
    if (id.includes('hydrogen')) return ['low', 'medium', 'high', 'xhigh'];
    if (id.startsWith('gemini-3.8')) return ['low', 'medium', 'high'];
    return ['minimal', 'low', 'medium', 'high'];
}

/** Chuẩn hoá thinking level (minimal, low, medium, high, xhigh), có kiểm tra model hỗ trợ */
export function resolveThinkingLevel(val, modelId = null, customGeminiModels = []) {
    let level = 'low';
    if (typeof val === 'string') {
        const v = val.toLowerCase().trim();
        if (['minimal', 'low', 'medium', 'high', 'xhigh'].includes(v)) {
            level = v;
        }
    }

    if (modelId) {
        const supported = getSupportedThinkingLevels(modelId, customGeminiModels);
        if (Array.isArray(supported) && supported.length > 0 && !supported.includes(level)) {
            if (level === 'xhigh' && supported.includes('high')) {
                level = 'high';
            } else if (level === 'high' && supported.includes('xhigh')) {
                level = 'xhigh';
            } else if (level === 'medium' && supported.includes('low') && supported.includes('high')) {
                level = 'high';
            } else if (level === 'minimal' && supported.includes('low')) {
                level = 'low';
            } else {
                level = supported.includes('low') ? 'low' : supported[0];
            }
        }
    }
    return level;
}

    const PROFILE_MAP = {
        freeStandard: { primary: 'freeStandard', fallback: 'freeStandardFallback', defPrimary: 'gemini-3.5-flash-lite', defFallback: 'gemini-3.1-flash-lite' },
        freeAdvanced1: { primary: 'freeAdvanced', fallback: 'freeAdvancedFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.5-flash-lite' },
        freeAdvanced: { primary: 'freeAdvanced', fallback: 'freeAdvancedFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.5-flash-lite' },
        proStandard: { primary: 'proStandard', fallback: 'proStandardFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
        proAdvanced2: { primary: 'proAdvanced', fallback: 'proAdvancedFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
        proAdvanced: { primary: 'proAdvanced', fallback: 'proAdvancedFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
        reasoningAdvance: { primary: 'proReasoning', fallback: 'proReasoningFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.6-flash' },
        proReasoning: { primary: 'proReasoning', fallback: 'proReasoningFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.6-flash' },
        attendance: { primary: 'attendance', fallback: 'attendanceFallback', defPrimary: 'gemini-3.1-flash-lite', defFallback: 'gemini-3.5-flash-lite' },
        dailyQuiz: { primary: 'attendance', fallback: 'attendanceFallback', defPrimary: 'gemini-3.1-flash-lite', defFallback: 'gemini-3.5-flash-lite' }
    };

    export function resolveModelFromConfig(profile, isPro, aiModelConfig, customGeminiModels = []) {
        const config = aiModelConfig || {};
        const mapping = PROFILE_MAP[profile] || (isPro ? PROFILE_MAP.proStandard : PROFILE_MAP.freeStandard);
        const pick = (value, fallback) => (isSafeModelName(value) ? value : fallback);
        const primaryModel = pick(config[mapping.primary], mapping.defPrimary);
        const secondaryModel = pick(config[mapping.fallback], mapping.defFallback);

        // Thinking level cho Model chính
        const rawPrimaryThinking = config[`${mapping.primary}Extend`] ?? config[`${mapping.primary}Thinking`];
        const defaultPrimary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'high' : 'low';
        const primaryThinking = resolveThinkingLevel(rawPrimaryThinking ?? defaultPrimary, primaryModel, customGeminiModels);

        // Thinking level cho Model dự phòng
        const rawSecondaryThinking = config[`${mapping.fallback}Extend`] ?? config[`${mapping.fallback}Thinking`];
        const defaultSecondary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'medium' : 'low';
        const secondaryThinking = resolveThinkingLevel(rawSecondaryThinking ?? defaultSecondary, secondaryModel, customGeminiModels);

        return {
            model: primaryModel,
            primaryModel,
            secondaryModel,
            thinkingLevel: primaryThinking,
            primaryThinking,
            secondaryThinking,
            // Tương thích ngược:
        thinkingBudget: primaryThinking === 'xhigh' ? 24576 : (primaryThinking === 'high' ? 15096 : (primaryThinking === 'medium' ? 4096 : (primaryThinking === 'off' ? 0 : 2048)))
        };
    }

    /** Danh sách model failover kèm thinking level riêng cho từng model */
    export function buildFailoverChain(primaryModel, secondaryModel, aiModelConfig, primaryThinking = 'low', secondaryThinking = 'low', customGeminiModels = []) {
        const config = aiModelConfig || {};
        const fallbackSysPrimary = config.fallback || 'gemini-3.6-flash';
        const fallbackSysSecondary = config.fallbackSecondary || 'gemini-3.5-flash-lite';

        const candidates = [
            {
                model: secondaryModel,
                thinkingLevel: resolveThinkingLevel(secondaryThinking, secondaryModel, customGeminiModels),
                desc: 'Mô hình dự phòng Profile'
            },
            {
                model: fallbackSysPrimary,
                thinkingLevel: resolveThinkingLevel(config.fallbackExtend ?? config.fallbackThinking ?? 'low', fallbackSysPrimary, customGeminiModels),
                desc: 'Mô hình Fallback toàn hệ thống (Chính)'
            },
            {
                model: fallbackSysSecondary,
                thinkingLevel: resolveThinkingLevel(config.fallbackSecondaryExtend ?? config.fallbackSecondaryThinking ?? 'low', fallbackSysSecondary, customGeminiModels),
                desc: 'Mô hình Fallback toàn hệ thống (Phụ)'
            }
        ];

        const seen = new Set([primaryModel]);
        const chain = [];
        for (const candidate of candidates) {
            if (!isSafeModelName(candidate.model) || seen.has(candidate.model)) continue;
            seen.add(candidate.model);
            chain.push(candidate);
        }
        return chain;
    }

    /** Bảng quyền Pro theo profile: user thường không được dùng các profile này. */
    export const PRO_ONLY_PROFILES = ['proAdvanced2', 'proAdvanced', 'reasoningAdvance', 'proReasoning', 'proStandard'];
    export const REASONING_PROFILES = ['reasoningAdvance', 'proReasoning'];
    export const ADVANCED_PROFILES = ['freeAdvanced1', 'freeAdvanced', 'proAdvanced2', 'proAdvanced'];
