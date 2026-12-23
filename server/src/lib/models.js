/**
 * Danh mục model, hạn mức RPM/RPD, định giá Deploy/Intellavus ($ USD) & Beeknoee (₫ VND),
 * metadata hiển thị (logo brand, tên model, nhà cung cấp) và Weighted Random Tier Pools.
 * Thuần hàm: không giữ trạng thái toàn cục.
 */

export const DEPLOY_DEFAULT_KEY_BUDGET_USD = 1.0;
export const DEPLOY_DEFAULT_RPM = 60;
export const INTELLAVUS_DEFAULT_KEY_BUDGET_USD = 1.0;
export const INTELLAVUS_DEFAULT_RPM = 300;
export const GROQ_DEFAULT_RPM = 30;
export const GROQ_DEFAULT_RPD = 1000;
export const OPENROUTER_DEFAULT_RPM = 20;
export const OPENROUTER_DEFAULT_RPD = 50;
export const BEEKNOEE_DEFAULT_KEY_BUDGET_VND = 2000;
export const BEEKNOEE_DEFAULT_RPM = 30;
export const BEEKNOEE_DEFAULT_RPD = 250;
export const IFM_DEFAULT_RPM = 60;
export const IFM_DEFAULT_RPD = 10000;
export const IFM_DEFAULT_TPD = 30_000_000;

export const PROVIDER_LABELS = Object.freeze({
    gemini: 'Google AI Studio',
    deploy: 'Deploy Models',
    intellavus: 'Intellavus',
    groq: 'Groq Cloud',
    openrouter: 'OpenRouter',
    beeknoee: 'Beeknoee',
    ifm: 'IFM'
});

export const ALL_PROVIDERS = Object.freeze(['gemini', 'deploy', 'intellavus', 'groq', 'openrouter', 'beeknoee', 'ifm']);

/** Danh mục mô hình Google AI Studio tích hợp sẵn */
export const GEMINI_MODELS = {
    'gemini-helium': {
        id: 'gemini-helium',
        label: 'Gemini Helium',
        provider: 'gemini',
        brand: 'google',
        rpm: 5,
        rpd: 20,
        type: 'flash',
        multimodal: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh']
    },
    'gemini-4-hydrogen': {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        provider: 'gemini',
        brand: 'google',
        rpm: 5,
        rpd: 20,
        type: 'flash',
        multimodal: true,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh']
    },
    'gemini-3.8-flash': {
        id: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash',
        provider: 'gemini',
        brand: 'google',
        rpm: 5,
        rpd: 20,
        type: 'flash',
        multimodal: true,
        thinkingLevels: ['low', 'medium', 'high']
    },
    'gemini-3.6-flash': {
        id: 'gemini-3.6-flash',
        label: 'Gemini 3.6 Flash',
        provider: 'gemini',
        brand: 'google',
        rpm: 5,
        rpd: 20,
        type: 'flash',
        multimodal: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    'gemini-3.5-flash-lite': {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash Lite',
        provider: 'gemini',
        brand: 'google',
        rpm: 15,
        rpd: 500,
        type: 'flash-lite',
        multimodal: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    'gemini-3.1-flash-lite': {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash Lite',
        provider: 'gemini',
        brand: 'google',
        rpm: 15,
        rpd: 500,
        type: 'flash-lite',
        multimodal: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    'gemma-4': {
        id: 'gemma-4',
        label: 'Gemma 4',
        provider: 'gemini',
        brand: 'google',
        rpm: 15,
        rpd: 500,
        type: 'custom',
        multimodal: true,
        thinkingLevels: ['minimal', 'high']
    },
    'gemini-decision-2': {
        id: 'gemini-decision-2',
        label: 'Gemini Decision 2',
        provider: 'gemini',
        brand: 'google',
        rpm: 200,
        rpd: 10000,
        type: 'decision',
        multimodal: true,
        thinkingLevels: []
    }
};

/** Danh mục mô hình miễn phí ($1/key) trên nền tảng Deploy Models (portal.deploy.com) */
export const DEPLOY_MODELS = {
    'deepseek-ai/deepseek-v4.1-flash-1017': {
        id: 'deepseek-ai/deepseek-v4.1-flash-1017',
        label: 'DeepSeek V4.1 Flash 1017',
        provider: 'deploy',
        brand: 'deepseek',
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
        label: 'GLM 5.3 Flash',
        provider: 'deploy',
        brand: 'zai',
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
        brand: 'qwen',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'budget',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.03, outputPer1M: 0.32, cachePer1M: 0.03 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingBudgetMap: { low: 2048, medium: 8192, high: 16384, xhigh: 32768 }
    },
    'qwen3.8-flash': {
        id: 'qwen3.8-flash',
        label: 'Qwen 3.8 Flash',
        provider: 'intellavus',
        brand: 'qwen',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.15, outputPer1M: 0.51, cachePer1M: 0.15 },
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'xhigh', xhigh: 'xhigh' }
    },
    'qwen3-coder-flash': {
        id: 'qwen3-coder-flash',
        label: 'Qwen 3 Coder Flash',
        provider: 'intellavus',
        brand: 'qwen',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: false,
        thinkingControl: 'none',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.25, outputPer1M: 0.98, cachePer1M: 0.25 },
        thinkingLevels: ['minimal']
    },
    'qwen3.7-plus': {
        id: 'qwen3.7-plus',
        label: 'Qwen 3.7 Plus',
        provider: 'intellavus',
        brand: 'qwen',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.32, outputPer1M: 1.29, cachePer1M: 0.32 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'deepseek-v4.1-flash': {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash',
        provider: 'intellavus',
        brand: 'deepseek',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.38, outputPer1M: 1.51, cachePer1M: 0.38 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'kimi-k2.7-code': {
        id: 'kimi-k2.7-code',
        label: 'Kimi K2.7 Code',
        provider: 'intellavus',
        brand: 'kimi',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'fixed_on',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 0.97, outputPer1M: 4.02, cachePer1M: 0.97 },
        thinkingLevels: ['high']
    },
    'deepseek-v4-pro-0813': {
        id: 'deepseek-v4-pro-0813',
        label: 'DeepSeek V4 Pro',
        provider: 'intellavus',
        brand: 'deepseek',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 1.32, outputPer1M: 3.96, cachePer1M: 1.32 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'glm-5.3': {
        id: 'glm-5.3',
        label: 'GLM 5.3',
        provider: 'intellavus',
        brand: 'zai',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: false,
        supportsThinking: true,
        thinkingControl: 'effort_always_on',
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
        brand: 'qwen',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_hybrid',
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 2.01, outputPer1M: 6.03, cachePer1M: 2.01 },
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        reasoningEffortMap: { low: 'low', medium: 'medium', high: 'xhigh', xhigh: 'xhigh' }
    },
    'kimi-k3': {
        id: 'kimi-k3',
        label: 'Kimi K3',
        provider: 'intellavus',
        brand: 'kimi',
        rpm: INTELLAVUS_DEFAULT_RPM,
        rpd: 100000,
        type: 'intellavus',
        multimodal: true,
        supportsThinking: true,
        thinkingControl: 'effort_always_on',
        sendEnableThinkingTrue: false,
        contextWindow: 1_000_000,
        pricing: { inputPer1M: 3.59, outputPer1M: 17.94, cachePer1M: 3.59 },
        thinkingLevels: ['low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    }
};

export const INTELLAVUS_MODEL_IDS = Object.keys(INTELLAVUS_MODELS);

/** Danh mục mô hình miễn phí trên Groq Cloud (api.groq.com/openai/v1) */
export const GROQ_MODELS = {
    'qwen/qwen3.8-27b': {
        id: 'qwen/qwen3.8-27b',
        label: 'Qwen 3.8 27B',
        provider: 'groq',
        brand: 'qwen',
        rpm: GROQ_DEFAULT_RPM,
        rpd: GROQ_DEFAULT_RPD,
        tpm: 8000,
        tpd: 200000,
        contextWindow: 131_072,
        maxOutputTokens: 16_384,
        type: 'groq',
        multimodal: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'high' }
    }
};

export const GROQ_MODEL_IDS = Object.keys(GROQ_MODELS);

/** Danh mục mô hình miễn phí trên OpenRouter (openrouter.ai/api/v1) */
export const OPENROUTER_MODELS = {
    'z-ai/glm-5.3:free': {
        id: 'z-ai/glm-5.3:free',
        label: 'GLM 5.3',
        provider: 'openrouter',
        brand: 'zai',
        rpm: OPENROUTER_DEFAULT_RPM,
        rpd: OPENROUTER_DEFAULT_RPD,
        type: 'openrouter',
        multimodal: false,
        free: true,
        thinkingLevels: ['low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'high', high: 'high', xhigh: 'xhigh' }
    },
    'nvidia/nemotron-3.5-super-vl:free': {
        id: 'nvidia/nemotron-3.5-super-vl:free',
        label: 'Nvidia Nemotron 3.5 Super VL',
        provider: 'openrouter',
        brand: 'nvidia',
        rpm: OPENROUTER_DEFAULT_RPM,
        rpd: OPENROUTER_DEFAULT_RPD,
        type: 'openrouter',
        multimodal: true,
        free: true,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    }
};

export const OPENROUTER_MODEL_IDS = Object.keys(OPENROUTER_MODELS);

/** Danh mục 10 mô hình Beeknoee (platform.beeknoee.com — 2.000₫ free / key) theo ảnh người dùng cung cấp */
export const BEEKNOEE_MODELS = {
    'bee-tok/deepseek-v4.1-flash-1214': {
        id: 'bee-tok/deepseek-v4.1-flash-1214',
        label: 'DeepSeek V4.1 Flash 1214',
        provider: 'beeknoee',
        brand: 'deepseek',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 393_216,
        pricingVnd: { inputPer1M: 0, outputPer1M: 0, cachePer1M: 165 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'high', high: 'high', xhigh: 'max' }
    },
    'bee-tok/claude-haiku-5-5': {
        id: 'bee-tok/claude-haiku-5-5',
        label: 'Claude Haiku 5.5',
        provider: 'beeknoee',
        brand: 'anthropic',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        pricingVnd: { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'bee-tok/claude-sonnet-5-5': {
        id: 'bee-tok/claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
        provider: 'beeknoee',
        brand: 'anthropic',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        pricingVnd: { inputPer1M: 16500, outputPer1M: 82500, cachePer1M: 16500 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'bee-tok/claude-opus-5-5': {
        id: 'bee-tok/claude-opus-5-5',
        label: 'Claude Opus 5.5',
        provider: 'beeknoee',
        brand: 'anthropic',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        pricingVnd: { inputPer1M: 38500, outputPer1M: 192500, cachePer1M: 38500 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'bee/gpt-6-luna': {
        id: 'bee/gpt-6-luna',
        label: 'GPT-6 Luna',
        provider: 'beeknoee',
        brand: 'openai',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        pricingVnd: { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'openai/gpt-6.1-terra': {
        id: 'openai/gpt-6.1-terra',
        label: 'GPT-6.1 Terra',
        provider: 'beeknoee',
        brand: 'openai',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        contextWindow: 1_000_000,
        pricingVnd: { inputPer1M: 20625, outputPer1M: 103125, cachePer1M: 20625 },
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'none', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'cx/gpt-6.2-sol': {
        id: 'cx/gpt-6.2-sol',
        label: 'GPT-6.2 Sol',
        provider: 'beeknoee',
        brand: 'openai',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        contextWindow: 1_000_000,
        pricingVnd: { inputPer1M: 44688, outputPer1M: 223438, cachePer1M: 44688 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'bee-tok/gemini-4-neon': {
        id: 'bee-tok/gemini-4-neon',
        label: 'Gemini 4 Neon',
        provider: 'beeknoee',
        brand: 'google',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        contextWindow: 1_000_000,
        pricingVnd: { inputPer1M: 33000, outputPer1M: 165000, cachePer1M: 33000 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    },
    'bee-tok/gemini-4-carbon': {
        id: 'bee-tok/gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        provider: 'beeknoee',
        brand: 'google',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        contextWindow: 1_000_000,
        pricingVnd: { inputPer1M: 44000, outputPer1M: 220000, cachePer1M: 44000 },
        thinkingLevels: ['low', 'medium', 'high'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'high' }
    },
    'google/gemini-4-hydrogen': {
        id: 'google/gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        provider: 'beeknoee',
        brand: 'google',
        rpm: BEEKNOEE_DEFAULT_RPM,
        rpd: BEEKNOEE_DEFAULT_RPD,
        type: 'beeknoee',
        multimodal: true,
        free: false,
        contextWindow: 1_000_000,
        pricingVnd: { inputPer1M: 30938, outputPer1M: 154688, cachePer1M: 30938 },
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    }
};

export const BEEKNOEE_MODEL_IDS = Object.keys(BEEKNOEE_MODELS);

/** IFM Cloud API — chỉ xử lý văn bản (text-only), giới hạn 30M tokens/ngày/key. */
export const IFM_MODELS = {
    'ifm/k2-horizon-375b-a23b': {
        id: 'IFM/K2-Horizon-375B-A23B',
        apiModel: 'IFM/K2-Horizon-375B-A23B',
        label: 'K2 Horizon',
        provider: 'ifm',
        brand: 'ifm',
        rpm: IFM_DEFAULT_RPM,
        rpd: IFM_DEFAULT_RPD,
        tpd: IFM_DEFAULT_TPD,
        type: 'ifm',
        multimodal: false,
        free: true,
        contextWindow: 524_288,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        reasoningEffortMap: { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' }
    }
};

export const IFM_MODEL_IDS = Object.keys(IFM_MODELS);

export function isDollarQuotaProvider(provider) {
    const p = String(provider || '').toLowerCase().trim();
    return p === 'deploy' || p === 'intellavus';
}

export function isVndQuotaProvider(provider) {
    return String(provider || '').toLowerCase().trim() === 'beeknoee';
}

export function isOpenAiCompatibleProvider(provider) {
    const p = String(provider || '').toLowerCase().trim();
    return p === 'deploy' || p === 'intellavus' || p === 'groq' || p === 'openrouter' || p === 'beeknoee' || p === 'ifm';
}

export function isBeeknoeeFreeModel(modelId) {
    const spec = getBeeknoeeModelSpec(modelId);
    if (!spec?.pricingVnd) return false;
    return Number(spec.pricingVnd.inputPer1M || 0) === 0 && Number(spec.pricingVnd.outputPer1M || 0) === 0;
}

export const DEFAULT_MODEL_LIMITS = {
    'gemini-helium': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-4-hydrogen': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.6-flash': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.8-flash': { rpm: 5, rpd: 20, type: 'flash' },
    'gemini-3.1-flash-lite': { rpm: 15, rpd: 500, type: 'flash-lite' },
    'gemini-3.5-flash-lite': { rpm: 15, rpd: 500, type: 'flash-lite' },
    'gemini-decision-2': { rpm: 200, rpd: 10000, type: 'decision' },
    'deepseek-ai/deepseek-v4.1-flash-1017': { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy', provider: 'deploy' },
    'zai-org/glm-5.3-flash': { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy', provider: 'deploy' },
    ...Object.fromEntries(INTELLAVUS_MODEL_IDS.map(id => [id, { rpm: INTELLAVUS_DEFAULT_RPM, rpd: 100000, type: 'intellavus', provider: 'intellavus' }])),
    ...Object.fromEntries(GROQ_MODEL_IDS.map(id => [id, { rpm: GROQ_DEFAULT_RPM, rpd: GROQ_DEFAULT_RPD, type: 'groq', provider: 'groq' }])),
    ...Object.fromEntries(OPENROUTER_MODEL_IDS.map(id => [id, { rpm: OPENROUTER_DEFAULT_RPM, rpd: OPENROUTER_DEFAULT_RPD, type: 'openrouter', provider: 'openrouter' }])),
    ...Object.fromEntries(BEEKNOEE_MODEL_IDS.map(id => [id, { rpm: BEEKNOEE_DEFAULT_RPM, rpd: BEEKNOEE_DEFAULT_RPD, type: 'beeknoee', provider: 'beeknoee' }])),
    ...Object.fromEntries(IFM_MODEL_IDS.map(id => [id, { rpm: IFM_DEFAULT_RPM, rpd: IFM_DEFAULT_RPD, tpd: IFM_DEFAULT_TPD, type: 'ifm', provider: 'ifm' }]))
};

const CUSTOM_DEFAULT = { rpm: 5, rpd: 20, type: 'custom' };

/** Xác định provider của model ('gemini' | 'deploy' | 'intellavus' | 'groq' | 'openrouter' | 'beeknoee' | 'ifm'). */
export function getModelProvider(modelId, customGeminiModels = []) {
    const id = String(modelId || '').toLowerCase().trim();
    if (!id) return 'gemini';
    if (DEPLOY_MODELS[id]) return 'deploy';
    if (INTELLAVUS_MODELS[id]) return 'intellavus';
    if (GROQ_MODELS[id]) return 'groq';
    if (OPENROUTER_MODELS[id]) return 'openrouter';
    if (BEEKNOEE_MODELS[id]) return 'beeknoee';
    if (IFM_MODELS[id]) return 'ifm';
    if (id.startsWith('deepseek-ai/') || id.startsWith('zai-org/')) return 'deploy';
    if (id.startsWith('bee-tok/') || id.startsWith('bee/') || id.startsWith('openai/') || id.startsWith('cx/') || id.startsWith('google/')) return 'beeknoee';
    if (id.endsWith(':free') || id.startsWith('z-ai/') || id.startsWith('nvidia/')) return 'openrouter';
    if (id.startsWith('qwen/')) return 'groq';
    if (id.startsWith('ifm/') || id === 'k2-horizon' || id.includes('k2-horizon')) return 'ifm';
    if (Array.isArray(customGeminiModels)) {
        const custom = customGeminiModels.find(m => String(typeof m === 'string' ? m : m?.id || '').toLowerCase().trim() === id);
        const p = custom && typeof custom === 'object' ? String(custom.provider || '').toLowerCase() : '';
        if (ALL_PROVIDERS.includes(p)) return p;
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

export function getGroqModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return GROQ_MODELS[id] || null;
}

export function getOpenRouterModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return OPENROUTER_MODELS[id] || null;
}

export function getBeeknoeeModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return BEEKNOEE_MODELS[id] || null;
}

export function getIfmModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return IFM_MODELS[id] || null;
}

export function getAnyModelSpec(modelId) {
    const id = String(modelId || '').toLowerCase().trim();
    return GEMINI_MODELS[id]
        || DEPLOY_MODELS[id]
        || INTELLAVUS_MODELS[id]
        || GROQ_MODELS[id]
        || OPENROUTER_MODELS[id]
        || BEEKNOEE_MODELS[id]
        || IFM_MODELS[id]
        || null;
}

export function inferBrandFromModelId(modelId = '', provider = 'gemini') {
    const id = String(modelId || '').toLowerCase();
    if (id.includes('deepseek')) return 'deepseek';
    if (id.includes('claude')) return 'anthropic';
    if (id.includes('gpt-')) return 'openai';
    if (id.includes('qwen')) return 'qwen';
    if (id.includes('kimi')) return 'kimi';
    if (id.includes('glm') || id.includes('z-ai') || id.includes('zai-org')) return 'zai';
    if (id.includes('nemotron') || id.includes('nvidia')) return 'nvidia';
    if (id.includes('gemini') || id.includes('gemma')) return 'google';
    if (id.includes('k2-horizon') || provider === 'ifm') return 'ifm';
    if (provider === 'groq') return 'groq';
    if (provider === 'openrouter') return 'openrouter';
    if (provider === 'beeknoee') return 'beeknoee';
    return 'google';
}

/** Lấy metadata hiển thị chuẩn (logo brand, tên model sạch KHÔNG phải ID, tên nhà cung cấp) cho Admin/CTV. */
export function getModelDisplayMeta(modelId, providerOverride = null, customGeminiModels = []) {
    const rawId = String(modelId || '').trim();
    const id = rawId.toLowerCase();
    const spec = getAnyModelSpec(id);
    const provider = (providerOverride && ALL_PROVIDERS.includes(String(providerOverride).toLowerCase()))
        ? String(providerOverride).toLowerCase()
        : (spec?.provider || getModelProvider(id, customGeminiModels));
    const providerLabel = PROVIDER_LABELS[provider] || provider;
    const brand = spec?.brand || inferBrandFromModelId(id, provider);

    let name = spec?.label || '';
    if (!name && Array.isArray(customGeminiModels)) {
        const custom = customGeminiModels.find(m => String(typeof m === 'string' ? m : m?.id || '').toLowerCase().trim() === id);
        if (custom && typeof custom === 'object' && custom.label) name = String(custom.label).trim();
    }
    if (!name) {
        // Fallback làm đẹp tên từ id nếu là model custom chưa có nhãn
        const tail = rawId.includes('/') ? rawId.split('/').pop() : rawId;
        name = tail
            .replace(/:free$/i, '')
            .replace(/[-_]+/g, ' ')
            .replace(/\b\w/g, ch => ch.toUpperCase());
    }

    return {
        id: rawId,
        name,
        provider,
        providerLabel,
        brand,
        multimodal: spec ? spec.multimodal !== false : true,
        thinkingLevels: spec?.thinkingLevels || getSupportedThinkingLevels(id, customGeminiModels)
    };
}

/** Danh sách toàn bộ models cho phép Admin/CTV chọn trực tiếp trên Extension (không bao giờ gửi cho user thường). */
export function listStaffSelectableModels(customGeminiModels = []) {
    const out = [];
    const seen = new Set();
    const push = (spec) => {
        if (!spec || spec.type === 'decision' || spec.id === 'gemini-decision-2') return;
        const key = `${spec.provider}:${spec.id}`;
        if (seen.has(key)) return;
        seen.add(key);
        const meta = getModelDisplayMeta(spec.id, spec.provider, customGeminiModels);
        out.push({
            id: spec.id,
            name: meta.name,
            provider: meta.provider,
            providerLabel: meta.providerLabel,
            brand: meta.brand,
            multimodal: meta.multimodal,
            free: Boolean(spec.free),
            thinkingLevels: spec.thinkingLevels || ['low', 'medium', 'high']
        });
    };

    Object.values(GEMINI_MODELS).forEach(push);
    Object.values(GROQ_MODELS).forEach(push);
    Object.values(OPENROUTER_MODELS).forEach(push);
    Object.values(BEEKNOEE_MODELS).forEach(push);
    Object.values(IFM_MODELS).forEach(push);
    Object.values(DEPLOY_MODELS).forEach(push);
    Object.values(INTELLAVUS_MODELS).forEach(push);

    if (Array.isArray(customGeminiModels)) {
        for (const entry of customGeminiModels) {
            const id = String(typeof entry === 'string' ? entry : entry?.id || '').trim().toLowerCase();
            if (!id || !isSafeModelName(id) || id === 'gemini-decision-2') continue;
            const prov = (typeof entry === 'object' && ALL_PROVIDERS.includes(String(entry?.provider || '').toLowerCase()))
                ? String(entry.provider).toLowerCase()
                : getModelProvider(id, customGeminiModels);
            push({
                id,
                provider: prov,
                label: typeof entry === 'object' ? entry.label : undefined,
                multimodal: typeof entry === 'object' ? entry.multimodal !== false : true,
                thinkingLevels: typeof entry === 'object' && Array.isArray(entry.thinkingLevels) && entry.thinkingLevels.length
                    ? entry.thinkingLevels
                    : ['minimal', 'low', 'medium', 'high']
            });
        }
    }

    return out;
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

export function getBeeknoeeModelPricingVnd(modelId) {
    const spec = getBeeknoeeModelSpec(modelId);
    if (spec?.pricingVnd) return spec.pricingVnd;
    return { inputPer1M: 0, outputPer1M: 0, cachePer1M: 0 };
}

/** Ánh xạ thinkingLevel nội bộ sang reasoning_effort chuẩn Deploy Models / Groq / OpenRouter / Beeknoee / IFM API. */
export function resolveDeployReasoningEffort(thinkingLevel, modelId) {
    const spec = getDeployModelSpec(modelId) || getGroqModelSpec(modelId) || getOpenRouterModelSpec(modelId) || getBeeknoeeModelSpec(modelId) || getIfmModelSpec(modelId);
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

    if (lvl === 'minimal') return { enable_thinking: false };
    const fallbackEffort = lvl === 'xhigh' ? 'xhigh' : (lvl === 'high' ? 'high' : (lvl === 'medium' ? 'medium' : 'low'));
    return { enable_thinking: true, reasoning_effort: fallbackEffort };
}

function computeCostByPricing(pricing, usage, decimals = 14) {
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
    return Number.isFinite(cost) && cost > 0 ? Number(cost.toFixed(decimals)) : 0;
}

/** Tính chi phí USD chính xác (14 chữ số thập phân ngầm) theo bảng giá Deploy Models. */
export function computeDeployCostUsd(modelId, usage) {
    return computeCostByPricing(getDeployModelPricing(modelId), usage, 14);
}

/** Tính chi phí USD chính xác (14 chữ số thập phân ngầm) theo bảng giá Intellavus. */
export function computeIntellavusCostUsd(modelId, usage) {
    return computeCostByPricing(getIntellavusModelPricing(modelId), usage, 14);
}

/** Tính chi phí VND chính xác (10 chữ số thập phân ngầm) theo bảng giá Beeknoee. */
export function computeBeeknoeeCostVnd(modelId, usage) {
    return computeCostByPricing(getBeeknoeeModelPricingVnd(modelId), usage, 10);
}

/** Tính chi phí USD theo nhà cung cấp ('deploy' | 'intellavus'). */
export function computeProviderCostUsd(provider, modelId, usage) {
    if (provider === 'intellavus') return computeIntellavusCostUsd(modelId, usage);
    if (provider === 'deploy') return computeDeployCostUsd(modelId, usage);
    return 0;
}

/** Tính chi phí VND theo nhà cung cấp ('beeknoee'). */
export function computeProviderCostVnd(provider, modelId, usage) {
    if (provider === 'beeknoee') return computeBeeknoeeCostVnd(modelId, usage);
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
            const provider = ALL_PROVIDERS.includes(rawProv) ? rawProv : getModelProvider(id);
            const defaultsByProv = {
                gemini: { rpm: 5, rpd: 20, type: 'custom' },
                deploy: { rpm: DEPLOY_DEFAULT_RPM, rpd: 100000, type: 'deploy' },
                intellavus: { rpm: INTELLAVUS_DEFAULT_RPM, rpd: 100000, type: 'intellavus' },
                groq: { rpm: GROQ_DEFAULT_RPM, rpd: GROQ_DEFAULT_RPD, type: 'groq' },
                openrouter: { rpm: OPENROUTER_DEFAULT_RPM, rpd: OPENROUTER_DEFAULT_RPD, type: 'openrouter' },
                beeknoee: { rpm: BEEKNOEE_DEFAULT_RPM, rpd: BEEKNOEE_DEFAULT_RPD, type: 'beeknoee' },
                ifm: { rpm: IFM_DEFAULT_RPM, rpd: IFM_DEFAULT_RPD, tpd: IFM_DEFAULT_TPD, type: 'ifm' }
            };
            const d = defaultsByProv[provider] || defaultsByProv.gemini;
            table[id] = {
                rpm: parseInt(entry?.rpm, 10) || d.rpm,
                rpd: parseInt(entry?.rpd, 10) || d.rpd,
                ...(d.tpd || parseInt(entry?.tpd, 10) ? { tpd: parseInt(entry?.tpd, 10) || d.tpd } : {}),
                type: d.type,
                ...(provider !== 'gemini' ? { provider } : {})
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
    if (GROQ_MODELS[id]) return { rpm: GROQ_DEFAULT_RPM, rpd: GROQ_DEFAULT_RPD, type: 'groq', provider: 'groq' };
    if (OPENROUTER_MODELS[id]) return { rpm: OPENROUTER_DEFAULT_RPM, rpd: OPENROUTER_DEFAULT_RPD, type: 'openrouter', provider: 'openrouter' };
    if (BEEKNOEE_MODELS[id]) return { rpm: BEEKNOEE_DEFAULT_RPM, rpd: BEEKNOEE_DEFAULT_RPD, type: 'beeknoee', provider: 'beeknoee' };
    if (IFM_MODELS[id]) return { rpm: IFM_DEFAULT_RPM, rpd: IFM_DEFAULT_RPD, tpd: IFM_DEFAULT_TPD, type: 'ifm', provider: 'ifm' };
    return CUSTOM_DEFAULT;
}

/** Chỉ cho phép tên model hợp lệ (hỗ trợ Gemini, org/model và tag :free của OpenRouter). */
export function isSafeModelName(model) {
    if (typeof model !== 'string' || model.length < 3 || model.length > 120 || model.includes('..')) return false;
    return /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?(?::[a-z0-9._-]+)?$/i.test(model);
}

/** Bảng thinking levels được hỗ trợ cho từng model tích hợp sẵn */
export const MODEL_THINKING_LEVELS = {
    'gemini-3.1-flash-lite': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.5-flash-lite': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.6-flash': ['minimal', 'low', 'medium', 'high'],
    'gemini-3.8-flash': ['low', 'medium', 'high'],
    'gemini-4-hydrogen': ['low', 'medium', 'high', 'xhigh'],
    'gemini-helium': ['minimal', 'low', 'medium', 'high', 'xhigh'],
    'gemma-4': ['minimal', 'high'],
    'deepseek-ai/deepseek-v4.1-flash-1017': ['minimal', 'low', 'high', 'xhigh'],
    'zai-org/glm-5.3-flash': ['low', 'high', 'xhigh'],
    ...Object.fromEntries(INTELLAVUS_MODEL_IDS.map(id => [id, INTELLAVUS_MODELS[id].thinkingLevels])),
    ...Object.fromEntries(GROQ_MODEL_IDS.map(id => [id, GROQ_MODELS[id].thinkingLevels])),
    ...Object.fromEntries(OPENROUTER_MODEL_IDS.map(id => [id, OPENROUTER_MODELS[id].thinkingLevels])),
    ...Object.fromEntries(BEEKNOEE_MODEL_IDS.map(id => [id, BEEKNOEE_MODELS[id].thinkingLevels])),
    ...Object.fromEntries(IFM_MODEL_IDS.map(id => [id, IFM_MODELS[id].thinkingLevels]))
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
    if (id.includes('helium')) return ['minimal', 'low', 'medium', 'high', 'xhigh'];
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

export const TIER_POOL_KEYS = Object.freeze([
    'freeStandard',
    'freeAdvanced',
    'proStandard',
    'proAdvanced',
    'proReasoning',
    'attendance',
    'fallback'
]);

const PROFILE_MAP = {
    freeStandard: { poolKey: 'freeStandard', primary: 'freeStandard', fallback: 'freeStandardFallback', defPrimary: 'gemini-3.5-flash-lite', defFallback: 'gemini-3.1-flash-lite' },
    freeAdvanced1: { poolKey: 'freeAdvanced', primary: 'freeAdvanced', fallback: 'freeAdvancedFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.5-flash-lite' },
    freeAdvanced: { poolKey: 'freeAdvanced', primary: 'freeAdvanced', fallback: 'freeAdvancedFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.5-flash-lite' },
    proStandard: { poolKey: 'proStandard', primary: 'proStandard', fallback: 'proStandardFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
    proAdvanced2: { poolKey: 'proAdvanced', primary: 'proAdvanced', fallback: 'proAdvancedFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
    proAdvanced: { poolKey: 'proAdvanced', primary: 'proAdvanced', fallback: 'proAdvancedFallback', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' },
    reasoningAdvance: { poolKey: 'proReasoning', primary: 'proReasoning', fallback: 'proReasoningFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.6-flash' },
    proReasoning: { poolKey: 'proReasoning', primary: 'proReasoning', fallback: 'proReasoningFallback', defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.6-flash' },
    attendance: { poolKey: 'attendance', primary: 'attendance', fallback: 'attendanceFallback', defPrimary: 'gemini-3.1-flash-lite', defFallback: 'gemini-3.5-flash-lite' },
    dailyQuiz: { poolKey: 'attendance', primary: 'attendance', fallback: 'attendanceFallback', defPrimary: 'gemini-3.1-flash-lite', defFallback: 'gemini-3.5-flash-lite' },
    fallback: { poolKey: 'fallback', primary: 'fallback', fallback: 'fallbackSecondary', defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite' }
};

/** Chuẩn hóa danh sách dàn model (weighted pool) của 1 tier — không giới hạn số lượng. */
export function normalizeTierPool(rawPool, customGeminiModels = []) {
    if (!Array.isArray(rawPool)) return [];
    const out = [];
    for (let i = 0; i < rawPool.length; i += 1) {
        const item = rawPool[i];
        if (!item || typeof item !== 'object') continue;
        const model = String(item.model || item.id || '').trim();
        if (!isSafeModelName(model)) continue;
        const rawProv = String(item.provider || '').toLowerCase().trim();
        const provider = ALL_PROVIDERS.includes(rawProv) ? rawProv : getModelProvider(model, customGeminiModels);
        const thinkingLevel = resolveThinkingLevel(item.thinkingLevel ?? item.thinking ?? 'low', model, customGeminiModels);
        const rawWeight = Number(item.weight ?? item.percent ?? item.pct);
        const weight = Number.isFinite(rawWeight) ? Math.max(0, Math.min(10000, Math.round(rawWeight * 100) / 100)) : 0;
        const enabled = item.enabled !== false;
        out.push({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `slot_${i}_${Math.random().toString(36).slice(2, 7)}`,
            model,
            provider,
            thinkingLevel,
            weight,
            enabled
        });
    }
    return out;
}

/** Tính % trúng thực tế (chuẩn hóa về tổng 100%) cho các mục đang bật có weight > 0. */
export function computePoolPercentages(pool = []) {
    const active = pool.filter(item => item && item.enabled !== false && Number(item.weight) > 0);
    const totalWeight = active.reduce((sum, item) => sum + Number(item.weight || 0), 0);
    return pool.map(item => {
        const w = (item && item.enabled !== false) ? Math.max(0, Number(item.weight) || 0) : 0;
        const pct = totalWeight > 0 && w > 0 ? Math.round((w / totalWeight) * 1000) / 10 : 0;
        return { ...item, normalizedPct: pct };
    });
}

/** Chọn ngẫu nhiên có trọng số (không lặp lại) thứ tự chạy các model trong dàn bằng thuật toán roulette-wheel. */
export function pickWeightedPoolOrder(pool = [], rng = Math.random) {
    const safePool = Array.isArray(pool) ? pool : [];
    const active = safePool.filter(item => item && item.enabled !== false && isSafeModelName(item.model) && Number(item.weight) > 0);
    const reserve = safePool.filter(item => item && item.enabled !== false && isSafeModelName(item.model) && Number(item.weight) <= 0);
    const remaining = active.map(item => ({ ...item, _w: Math.max(0.0001, Number(item.weight) || 0) }));
    const ordered = [];
    const seen = new Set();

    while (remaining.length > 0) {
        const total = remaining.reduce((s, x) => s + x._w, 0);
        const rVal = Math.min(0.999999999, Math.max(0, Number(rng?.()) || 0)) * total;
        let acc = 0;
        let pickIdx = remaining.length - 1;
        for (let i = 0; i < remaining.length; i += 1) {
            acc += remaining[i]._w;
            if (rVal < acc) {
                pickIdx = i;
                break;
            }
        }
        const [picked] = remaining.splice(pickIdx, 1);
        const dedupKey = `${picked.provider || ''}:${picked.model.toLowerCase()}`;
        if (!seen.has(dedupKey)) {
            seen.add(dedupKey);
            const { _w, ...clean } = picked;
            ordered.push(clean);
        }
    }

    for (const item of reserve) {
        const dedupKey = `${item.provider || ''}:${item.model.toLowerCase()}`;
        if (!seen.has(dedupKey)) {
            seen.add(dedupKey);
            ordered.push({ ...item });
        }
    }

    return ordered;
}

/** Lấy dàn model (tierPool) đã chuẩn hóa cho 1 tier — tự fallback về cấu hình legacy primary/fallback nếu chưa khai báo pool. */
export function getTierPoolFromConfig(profile, isPro, aiModelConfig, customGeminiModels = []) {
    const config = aiModelConfig || {};
    const mapping = PROFILE_MAP[profile] || (isPro ? PROFILE_MAP.proStandard : PROFILE_MAP.freeStandard);
    const rawPool = config?.tierPools?.[mapping.poolKey];
    const normalized = normalizeTierPool(rawPool, customGeminiModels);
    const hasUsable = normalized.some(e => e.enabled && e.weight > 0);
    if (hasUsable) return normalized;

    // Fallback 100% tương thích ngược với cấu hình primary/fallback cũ
    const pick = (value, fallback) => (isSafeModelName(value) ? value : fallback);
    const primaryModel = pick(config[mapping.primary], mapping.defPrimary);
    const secondaryModel = pick(config[mapping.fallback], mapping.defFallback);
    const defaultPrimary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'high' : 'low';
    const defaultSecondary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'medium' : 'low';
    const primaryThinking = resolveThinkingLevel(config[`${mapping.primary}Extend`] ?? config[`${mapping.primary}Thinking`] ?? defaultPrimary, primaryModel, customGeminiModels);
    const secondaryThinking = resolveThinkingLevel(config[`${mapping.fallback}Extend`] ?? config[`${mapping.fallback}Thinking`] ?? defaultSecondary, secondaryModel, customGeminiModels);

    const legacy = [
        {
            id: `legacy_${mapping.poolKey}_0`,
            model: primaryModel,
            provider: getModelProvider(primaryModel, customGeminiModels),
            thinkingLevel: primaryThinking,
            weight: 100,
            enabled: true
        }
    ];
    if (secondaryModel && secondaryModel !== primaryModel) {
        legacy.push({
            id: `legacy_${mapping.poolKey}_1`,
            model: secondaryModel,
            provider: getModelProvider(secondaryModel, customGeminiModels),
            thinkingLevel: secondaryThinking,
            weight: 0,
            enabled: true
        });
    }
    return legacy;
}

/** Chọn thứ tự model thực thi cho 1 tier bằng Weighted Random Pool + giữ tương thích ngược với resolveModelFromConfig. */
export function resolveModelFromConfig(profile, isPro, aiModelConfig, customGeminiModels = [], { rng = null } = {}) {
    const config = aiModelConfig || {};
    const mapping = PROFILE_MAP[profile] || (isPro ? PROFILE_MAP.proStandard : PROFILE_MAP.freeStandard);
    const rawPool = config?.tierPools?.[mapping.poolKey];
    const normalizedPool = normalizeTierPool(rawPool, customGeminiModels);
    const hasPool = normalizedPool.some(e => e.enabled && e.weight > 0);

    if (hasPool) {
        const ordered = rng ? pickWeightedPoolOrder(normalizedPool, rng) : pickWeightedPoolOrder(normalizedPool, Math.random);
        if (ordered.length > 0) {
            const first = ordered[0];
            const second = ordered[1] || first;
            return {
                model: first.model,
                primaryModel: first.model,
                primaryProvider: first.provider,
                secondaryModel: second.model,
                secondaryProvider: second.provider,
                thinkingLevel: first.thinkingLevel,
                primaryThinking: first.thinkingLevel,
                secondaryThinking: second.thinkingLevel,
                pool: computePoolPercentages(normalizedPool),
                poolOrder: ordered,
                fromWeightedPool: true,
                thinkingBudget: first.thinkingLevel === 'xhigh' ? 24576 : (first.thinkingLevel === 'high' ? 15096 : (first.thinkingLevel === 'medium' ? 4096 : (first.thinkingLevel === 'off' ? 0 : 2048)))
            };
        }
    }

    const pick = (value, fallback) => (isSafeModelName(value) ? value : fallback);
    const primaryModel = pick(config[mapping.primary], mapping.defPrimary);
    const secondaryModel = pick(config[mapping.fallback], mapping.defFallback);

    const rawPrimaryThinking = config[`${mapping.primary}Extend`] ?? config[`${mapping.primary}Thinking`];
    const defaultPrimary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'high' : 'low';
    const primaryThinking = resolveThinkingLevel(rawPrimaryThinking ?? defaultPrimary, primaryModel, customGeminiModels);

    const rawSecondaryThinking = config[`${mapping.fallback}Extend`] ?? config[`${mapping.fallback}Thinking`];
    const defaultSecondary = (profile === 'reasoningAdvance' || profile === 'proReasoning') ? 'medium' : 'low';
    const secondaryThinking = resolveThinkingLevel(rawSecondaryThinking ?? defaultSecondary, secondaryModel, customGeminiModels);

    const legacyPool = getTierPoolFromConfig(profile, isPro, config, customGeminiModels);
    return {
        model: primaryModel,
        primaryModel,
        primaryProvider: getModelProvider(primaryModel, customGeminiModels),
        secondaryModel,
        secondaryProvider: getModelProvider(secondaryModel, customGeminiModels),
        thinkingLevel: primaryThinking,
        primaryThinking,
        secondaryThinking,
        pool: computePoolPercentages(legacyPool),
        poolOrder: legacyPool.map(({ model, provider, thinkingLevel }) => ({ model, provider, thinkingLevel })),
        fromWeightedPool: false,
        thinkingBudget: primaryThinking === 'xhigh' ? 24576 : (primaryThinking === 'high' ? 15096 : (primaryThinking === 'medium' ? 4096 : (primaryThinking === 'off' ? 0 : 2048)))
    };
}

/** Danh sách model failover kèm thinking level & provider riêng cho từng model (hỗ trợ cả tierPools.fallback). */
export function buildFailoverChain(primaryModel, secondaryModel, aiModelConfig, primaryThinking = 'low', secondaryThinking = 'low', customGeminiModels = [], extraCandidates = []) {
    const config = aiModelConfig || {};
    const fallbackSysPrimary = config.fallback || 'gemini-3.6-flash';
    const fallbackSysSecondary = config.fallbackSecondary || 'gemini-3.5-flash-lite';

    const rawSystemPool = normalizeTierPool(config?.tierPools?.fallback, customGeminiModels);
    const systemPoolOrdered = rawSystemPool.some(e => e.enabled && e.weight > 0)
        ? pickWeightedPoolOrder(rawSystemPool)
        : [];

    const candidates = [
        ...(Array.isArray(extraCandidates) ? extraCandidates : []),
        {
            model: secondaryModel,
            provider: getModelProvider(secondaryModel, customGeminiModels),
            thinkingLevel: resolveThinkingLevel(secondaryThinking, secondaryModel, customGeminiModels),
            desc: 'Mô hình dự phòng Profile'
        },
        ...systemPoolOrdered.map(item => ({
            model: item.model,
            provider: item.provider,
            thinkingLevel: item.thinkingLevel,
            desc: 'Mô hình Fallback toàn hệ thống (Pool)'
        })),
        {
            model: fallbackSysPrimary,
            provider: getModelProvider(fallbackSysPrimary, customGeminiModels),
            thinkingLevel: resolveThinkingLevel(config.fallbackExtend ?? config.fallbackThinking ?? 'low', fallbackSysPrimary, customGeminiModels),
            desc: 'Mô hình Fallback toàn hệ thống (Chính)'
        },
        {
            model: fallbackSysSecondary,
            provider: getModelProvider(fallbackSysSecondary, customGeminiModels),
            thinkingLevel: resolveThinkingLevel(config.fallbackSecondaryExtend ?? config.fallbackSecondaryThinking ?? 'low', fallbackSysSecondary, customGeminiModels),
            desc: 'Mô hình Fallback toàn hệ thống (Phụ)'
        }
    ];

    const seen = new Set([String(primaryModel || '').toLowerCase()]);
    const chain = [];
    for (const candidate of candidates) {
        const mKey = String(candidate?.model || '').toLowerCase();
        if (!isSafeModelName(candidate?.model) || seen.has(mKey)) continue;
        seen.add(mKey);
        chain.push({
            ...candidate,
            provider: candidate.provider && ALL_PROVIDERS.includes(candidate.provider)
                ? candidate.provider
                : getModelProvider(candidate.model, customGeminiModels)
        });
    }
    return chain;
}

/** Bảng quyền Pro theo profile: user thường không được dùng các profile này. */
export const PRO_ONLY_PROFILES = ['proAdvanced2', 'proAdvanced', 'reasoningAdvance', 'proReasoning', 'proStandard'];
export const REASONING_PROFILES = ['reasoningAdvance', 'proReasoning'];
export const ADVANCED_PROFILES = ['freeAdvanced1', 'freeAdvanced', 'proAdvanced2', 'proAdvanced'];
