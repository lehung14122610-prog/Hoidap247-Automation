import { adminV2, escapeHtml, isPanelContributor } from './bridge.mjs';

export const BUILTIN_GEMINI_MODELS = [
    {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash-Lite',
        shortOptionText: 'gemini-3.1-flash-lite (15 RPM • 500 RPD)',
        vision: true,
        rpm: 15,
        rpd: 500,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash-Lite',
        shortOptionText: 'gemini-3.5-flash-lite (15 RPM • 500 RPD)',
        vision: true,
        rpm: 15,
        rpd: 500,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    {
        id: 'gemini-3.6-flash',
        label: 'Gemini 3.6 Flash',
        shortOptionText: 'gemini-3.6-flash (5 RPM • 20 RPD)',
        vision: true,
        rpm: 5,
        rpd: 20,
        thinkingLevels: ['minimal', 'low', 'medium', 'high']
    },
    {
        id: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash',
        shortOptionText: 'gemini-3.8-flash (Pro-Grade • 5 RPM • 20 RPD)',
        vision: true,
        rpm: 5,
        rpd: 20,
        thinkingLevels: ['low', 'medium', 'high']
    },
    {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        shortOptionText: 'gemini-4-hydrogen (Next-Gen • 5 RPM • 20 RPD)',
        vision: true,
        rpm: 5,
        rpd: 20,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ)',
            medium: 'Medium (Cân bằng)',
            high: 'High (Mặc định)',
            xhigh: 'XHigh (Tối đa)'
        }
    },
    {
        id: 'gemini-helium',
        label: 'Gemini Helium',
        shortOptionText: 'gemini-helium (Next-Gen • 5 RPM • 20 RPD)',
        vision: true,
        rpm: 5,
        rpd: 20,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Gần như tắt • Nhanh nhất)',
            low: 'Low (Nhẹ)',
            medium: 'Medium (Cân bằng)',
            high: 'High (Mặc định)',
            xhigh: 'XHigh (Tối đa)'
        }
    }
];

export const BUILTIN_GROQ_MODELS = [
    {
        id: 'qwen/qwen3.8-27b',
        label: 'Qwen 3.8 27B',
        shortOptionText: 'Qwen 3.8 27B (Free • 30 RPM • Groq Cloud)',
        free: true,
        vision: true,
        rpm: 30,
        rpd: 1000,
        thinkingLevels: ['minimal', 'low', 'medium', 'high'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Cân bằng • effort: medium)',
            high: 'High (Tối đa / native xhigh • high)'
        },
        defaultCredits: { high: 12, medium: 8, low: 5, minimal: 4 }
    }
];

export const BUILTIN_OPENROUTER_MODELS = [
    {
        id: 'z-ai/glm-5.3:free',
        label: 'GLM 5.3',
        shortOptionText: 'GLM 5.3 (Free • Text • OpenRouter Free)',
        free: true,
        vision: false,
        rpm: 20,
        rpd: 50,
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 18, high: 14, low: 6 }
    },
    {
        id: 'nvidia/nemotron-3.5-super-vl:free',
        label: 'Nvidia Nemotron 3.5 Super VL',
        shortOptionText: 'Nvidia Nemotron 3.5 Super VL (Free • Vision • OpenRouter Free)',
        free: true,
        vision: true,
        rpm: 20,
        rpd: 50,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Cân bằng • effort: medium)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 18, high: 14, medium: 10, low: 6, minimal: 5 }
    }
];

export const BUILTIN_IFM_MODELS = [
    {
        id: 'IFM/K2-Horizon-375B-A23B',
        label: 'K2 Horizon',
        shortOptionText: 'K2 Horizon (Free • Text-only • 30M TPD/key • IFM)',
        free: true,
        vision: false,
        rpm: 60,
        rpd: 10000,
        tpd: 30_000_000,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Cân bằng • effort: medium)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 20, high: 16, medium: 12, low: 8 }
    }
];

export const BUILTIN_BEEKNOEE_MODELS = [
    {
        id: 'bee-tok/deepseek-v4.1-flash-1214',
        label: 'DeepSeek V4.1 Flash 1214',
        shortOptionText: 'DeepSeek V4.1 Flash 1214 (Free 0₫ • Vision • 30 RPM • Beeknoee)',
        free: true,
        pricingVnd: { inputPer1M: 0, outputPer1M: 0, cachePer1M: 165 },
        vision: true,
        rpm: 30,
        rpd: 250,
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: max)'
        },
        defaultCredits: { xhigh: 14, high: 10, low: 5, minimal: 4 }
    },
    {
        id: 'bee-tok/claude-haiku-5-5',
        label: 'Claude Haiku 5.5',
        shortOptionText: 'Claude Haiku 5.5 (825₫/4.125₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • Adaptive)',
            medium: 'Medium (Mặc định • Adaptive)',
            high: 'High (Chuyên sâu • Adaptive)',
            xhigh: 'XHigh (Tối đa • Adaptive)'
        },
        defaultCredits: { xhigh: 16, high: 12, medium: 9, low: 6 }
    },
    {
        id: 'bee-tok/claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
        shortOptionText: 'Claude Sonnet 5.5 (16.500₫/82.500₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 16500, outputPer1M: 82500, cachePer1M: 16500 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • Adaptive)',
            medium: 'Medium (Mặc định • Adaptive)',
            high: 'High (Chuyên sâu • Adaptive)',
            xhigh: 'XHigh (Tối đa • Adaptive)'
        },
        defaultCredits: { xhigh: 38, high: 30, medium: 22, low: 16 }
    },
    {
        id: 'bee-tok/claude-opus-5-5',
        label: 'Claude Opus 5.5',
        shortOptionText: 'Claude Opus 5.5 (38.500₫/192.500₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 38500, outputPer1M: 192500, cachePer1M: 38500 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • Adaptive)',
            medium: 'Medium (Mặc định • Adaptive)',
            high: 'High (Chuyên sâu • Adaptive)',
            xhigh: 'XHigh (Tối đa • Adaptive)'
        },
        defaultCredits: { xhigh: 60, high: 48, medium: 36, low: 28 }
    },
    {
        id: 'bee/gpt-6-luna',
        label: 'GPT-6 Luna',
        shortOptionText: 'GPT-6 Luna (825₫/4.125₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Mặc định • effort: medium)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 16, high: 12, medium: 9, low: 6, minimal: 5 }
    },
    {
        id: 'openai/gpt-6.1-terra',
        label: 'GPT-6.1 Terra',
        shortOptionText: 'GPT-6.1 Terra (20.625₫/103.125₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 20625, outputPer1M: 103125, cachePer1M: 20625 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Mặc định • effort: medium)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 42, high: 34, medium: 24, low: 18, minimal: 14 }
    },
    {
        id: 'cx/gpt-6.2-sol',
        label: 'GPT-6.2 Sol',
        shortOptionText: 'GPT-6.2 Sol (44.688₫/223.438₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 44688, outputPer1M: 223438, cachePer1M: 44688 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • effort: low)',
            medium: 'Medium (Mặc định • effort: medium)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: xhigh)'
        },
        defaultCredits: { xhigh: 65, high: 52, medium: 40, low: 30 }
    },
    {
        id: 'bee-tok/gemini-4-neon',
        label: 'Gemini 4 Neon',
        shortOptionText: 'Gemini 4 Neon (33.000₫/165.000₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 33000, outputPer1M: 165000, cachePer1M: 33000 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ)',
            medium: 'Medium (Cân bằng)',
            high: 'High (Mặc định)',
            xhigh: 'XHigh (Tối đa)'
        },
        defaultCredits: { xhigh: 48, high: 38, medium: 28, low: 20 }
    },
    {
        id: 'bee-tok/gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        shortOptionText: 'Gemini 4 Carbon (44.000₫/220.000₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 44000, outputPer1M: 220000, cachePer1M: 44000 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ)',
            medium: 'Medium (Mặc định)',
            high: 'High (Chuyên sâu)'
        },
        defaultCredits: { high: 46, medium: 34, low: 26 }
    },
    {
        id: 'google/gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        shortOptionText: 'Gemini 4 Hydrogen (30.938₫/154.688₫ • Vision • Beeknoee)',
        pricingVnd: { inputPer1M: 30938, outputPer1M: 154688, cachePer1M: 30938 },
        vision: true,
        rpm: 30,
        thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ)',
            medium: 'Medium (Cân bằng)',
            high: 'High (Mặc định)',
            xhigh: 'XHigh (Tối đa)'
        },
        defaultCredits: { xhigh: 45, high: 35, medium: 25, low: 18 }
    }
];

export const BUILTIN_DEPLOY_MODELS = [
    {
        id: 'deepseek-ai/deepseek-v4.1-flash-1017',
        label: 'DeepSeek-V4.1-Flash-1017',
        shortOptionText: 'DeepSeek-V4.1-Flash-1017 ($0.10/$0.35 • Deploy Free)',
        pricing: { inputPer1M: 0.10, outputPer1M: 0.35, cachePer1M: 0.003 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: max)'
        }
    },
    {
        id: 'zai-org/glm-5.3-flash',
        label: 'Z.AI GLM-5.3-Flash',
        shortOptionText: 'Z.AI GLM-5.3-Flash ($0.05/$0.17 • Deploy Free)',
        pricing: { inputPer1M: 0.05, outputPer1M: 0.17, cachePer1M: 0.01 },
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: max)'
        }
    }
];

export const BUILTIN_INTELLAVUS_MODELS = [
    {
        id: 'qwen3.5-flash',
        label: 'Qwen 3.5 Flash',
        shortOptionText: 'Qwen 3.5 Flash ($0.03/$0.32 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.03, outputPer1M: 0.32, cachePer1M: 0.03 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (Budget 2K tokens)',
            medium: 'Medium (Budget 8K tokens)',
            high: 'High (Budget 16K tokens)',
            xhigh: 'XHigh (Budget 32K tokens)'
        },
        defaultCredits: { xhigh: 10, high: 8, medium: 6, low: 4, minimal: 3 }
    },
    {
        id: 'qwen3.8-flash',
        label: 'Qwen 3.8 Flash',
        shortOptionText: 'Qwen 3.8 Flash ($0.15/$0.51 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.15, outputPer1M: 0.51, cachePer1M: 0.15 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            xhigh: 'XHigh (effort: xhigh — Mặc định)'
        },
        defaultCredits: { xhigh: 16, medium: 10, low: 6, minimal: 5 }
    },
    {
        id: 'qwen3-coder-flash',
        label: 'Qwen 3 Coder Flash',
        shortOptionText: 'Qwen 3 Coder Flash ($0.25/$0.98 • Text • Intellavus Free)',
        pricing: { inputPer1M: 0.25, outputPer1M: 0.98, cachePer1M: 0.25 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['minimal'],
        thinkingOptionLabels: {
            minimal: 'Tắt (Model không hỗ trợ suy luận)'
        },
        defaultCredits: { minimal: 6 }
    },
    {
        id: 'qwen3.7-plus',
        label: 'Qwen 3.7 Plus',
        shortOptionText: 'Qwen 3.7 Plus ($0.32/$1.29 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.32, outputPer1M: 1.29, cachePer1M: 0.32 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: xhigh)'
        },
        defaultCredits: { xhigh: 25, high: 18, medium: 14, low: 10, minimal: 8 }
    },
    {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash',
        shortOptionText: 'DeepSeek V4.1 Flash ($0.38/$1.51 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.38, outputPer1M: 1.51, cachePer1M: 0.38 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            high: 'High (effort: high — Mặc định)',
            xhigh: 'XHigh (effort: max)'
        },
        defaultCredits: { xhigh: 25, high: 18, low: 10, minimal: 8 }
    },
    {
        id: 'kimi-k2.7-code',
        label: 'Kimi K2.7 Code',
        shortOptionText: 'Kimi K2.7 Code ($0.97/$4.02 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.97, outputPer1M: 4.02, cachePer1M: 0.97 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['high'],
        thinkingOptionLabels: {
            high: 'Luôn bật suy luận (Cố định • Thinking-only)'
        },
        defaultCredits: { high: 28 }
    },
    {
        id: 'deepseek-v4-pro-0813',
        label: 'DeepSeek V4 Pro',
        shortOptionText: 'DeepSeek V4 Pro ($1.32/$3.96 • Text • Intellavus Free)',
        pricing: { inputPer1M: 1.32, outputPer1M: 3.96, cachePer1M: 1.32 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            high: 'High (effort: high — Mặc định)',
            xhigh: 'XHigh (effort: max)'
        },
        defaultCredits: { xhigh: 42, high: 32, low: 20, minimal: 16 }
    },
    {
        id: 'glm-5.3',
        label: 'GLM 5.3',
        shortOptionText: 'GLM 5.3 ($1.41/$4.93 • Text • Intellavus Free)',
        pricing: { inputPer1M: 1.41, outputPer1M: 4.93, cachePer1M: 1.41 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (effort: low)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: max — Mặc định)'
        },
        defaultCredits: { xhigh: 45, high: 35, low: 22 }
    },
    {
        id: 'qwen3.8-max',
        label: 'Qwen 3.8 Max',
        shortOptionText: 'Qwen 3.8 Max ($2.01/$6.03 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 2.01, outputPer1M: 6.03, cachePer1M: 2.01 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            xhigh: 'XHigh (effort: xhigh — Mặc định)'
        },
        defaultCredits: { xhigh: 55, medium: 32, low: 25, minimal: 20 }
    },
    {
        id: 'kimi-k3',
        label: 'Kimi K3',
        shortOptionText: 'Kimi K3 ($3.59/$17.94 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 3.59, outputPer1M: 17.94, cachePer1M: 3.59 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (effort: low)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: max — Mặc định)'
        },
        defaultCredits: { xhigh: 80, high: 65, low: 45 }
    }
];

let customGeminiModels = [];

export function getCustomModelsState() {
    return customGeminiModels;
}

export function setCustomModelsState(models) {
    customGeminiModels = Array.isArray(models) ? models : [];
    populateCustomGeminiDropdowns();
    renderCustomGeminiChips();
    renderCustomModelCreditsCards();
}

export function normalizeCustomModel(m) {
    if (!m) return null;
    const DEPRECATED_MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash'];
    let id = '';
    let rpm = 5;
    let rpd = 20;
    let thinkingLevels = ['minimal', 'low', 'medium', 'high'];
    if (typeof m === 'string') {
        id = m.trim().toLowerCase();
    } else if (typeof m === 'object' && m.id) {
        id = String(m.id).trim().toLowerCase();
        rpm = parseInt(m.rpm) || 5;
        rpd = parseInt(m.rpd) || 20;
        if (Array.isArray(m.thinkingLevels)) {
            thinkingLevels = m.thinkingLevels.filter(l => ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(l));
        }
    }
    if (!id || DEPRECATED_MODELS.includes(id)) return null;
    return {
        id,
        rpm,
        rpd,
        thinkingLevels: thinkingLevels.length ? thinkingLevels : ['minimal', 'low', 'medium', 'high']
    };
}

export function getAllBuiltinModelGroups() {
    return [
        { provider: 'gemini', label: '🔑 Google AI Studio (Gemini)', models: BUILTIN_GEMINI_MODELS },
        { provider: 'groq', label: '⚡ Groq Cloud (Free Tier)', models: BUILTIN_GROQ_MODELS },
        { provider: 'openrouter', label: '🌀 OpenRouter Free ($0)', models: BUILTIN_OPENROUTER_MODELS },
        { provider: 'beeknoee', label: '🐝 Beeknoee (2.000₫/key — beeknoee.com)', models: BUILTIN_BEEKNOEE_MODELS },
        { provider: 'ifm', label: '🛰️ IFM (Text-only • 30M TPD/key)', models: BUILTIN_IFM_MODELS },
        { provider: 'deploy', label: '🚀 Deploy Models (Free $1/key — portal.deploy.com)', models: BUILTIN_DEPLOY_MODELS },
        { provider: 'intellavus', label: '🌌 Intellavus (Free $1/key — intellavus.com)', models: BUILTIN_INTELLAVUS_MODELS }
    ];
}

export function getModelProviderAndSpec(modelId) {
    const id = String(modelId || '').trim().toLowerCase();
    const sources = [
        ['gemini', BUILTIN_GEMINI_MODELS],
        ['groq', BUILTIN_GROQ_MODELS],
        ['openrouter', BUILTIN_OPENROUTER_MODELS],
        ['beeknoee', BUILTIN_BEEKNOEE_MODELS],
        ['ifm', BUILTIN_IFM_MODELS],
        ['deploy', BUILTIN_DEPLOY_MODELS],
        ['intellavus', BUILTIN_INTELLAVUS_MODELS]
    ];
    for (const [provider, list] of sources) {
        const hit = list.find(m => String(m.id || '').toLowerCase() === id);
        if (hit) return { provider, spec: hit };
    }
    const customHit = (customGeminiModels || []).map(normalizeCustomModel).find(m => m && m.id === id);
    if (customHit) return { provider: 'gemini', spec: customHit };
    return { provider: 'gemini', spec: BUILTIN_GEMINI_MODELS[1] };
}

function upsertOptgroupModels(sel, provider, groupLabel, models) {
    let grp = sel.querySelector(`optgroup[data-provider="${provider}"]`);
    if (!grp) {
        grp = document.createElement('optgroup');
        grp.setAttribute('data-provider', provider);
        grp.label = groupLabel;
        sel.appendChild(grp);
    } else {
        grp.label = groupLabel;
    }
    models.forEach(m => {
        const looseOpt = Array.from(sel.children).find(el => el.tagName === 'OPTION' && el.value === m.id);
        if (looseOpt) looseOpt.remove();
        let opt = grp.querySelector(`option[value="${CSS.escape(m.id)}"]`);
        if (!opt) {
            opt = document.createElement('option');
            opt.value = m.id;
            grp.appendChild(opt);
        }
        opt.textContent = m.shortOptionText || m.label || m.id;
    });
}

export function populateModelSelectElement(sel, { rebuildGemini = false } = {}) {
    if (!sel) return;
    const DEPRECATED_MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash'];
    const prevVal = sel.value;
    sel.querySelectorAll('option[value="gemini-3.5-flash"], option[value="gemini-3.7-flash"]').forEach(o => o.remove());

    if (rebuildGemini) {
        upsertOptgroupModels(sel, 'gemini', '🔑 Google AI Studio (Gemini)', BUILTIN_GEMINI_MODELS);
    }
    upsertOptgroupModels(sel, 'groq', '⚡ Groq Cloud (Free Tier)', BUILTIN_GROQ_MODELS);
    upsertOptgroupModels(sel, 'openrouter', '🌀 OpenRouter Free ($0)', BUILTIN_OPENROUTER_MODELS);
    upsertOptgroupModels(sel, 'beeknoee', '🐝 Beeknoee (2.000₫/key — beeknoee.com)', BUILTIN_BEEKNOEE_MODELS);
    upsertOptgroupModels(sel, 'ifm', '🛰️ IFM (Text-only • 30M TPD/key)', BUILTIN_IFM_MODELS);
    upsertOptgroupModels(sel, 'deploy', '🚀 Deploy Models (Free $1/key — portal.deploy.com)', BUILTIN_DEPLOY_MODELS);
    upsertOptgroupModels(sel, 'intellavus', '🌌 Intellavus (Free $1/key — intellavus.com)', BUILTIN_INTELLAVUS_MODELS);

    customGeminiModels.forEach(rawM => {
        const m = normalizeCustomModel(rawM);
        if (!m || !m.id || DEPRECATED_MODELS.includes(m.id)) return;
        let opt = sel.querySelector(`option[value="${CSS.escape(m.id)}"]`);
        if (!opt) {
            opt = document.createElement('option');
            opt.value = m.id;
            sel.appendChild(opt);
        }
        opt.textContent = `${m.id} (${m.rpm} RPM • ${m.rpd} RPD/key - AI Studio)`;
    });

    if (prevVal && sel.querySelector(`option[value="${CSS.escape(prevVal)}"]`)) {
        sel.value = prevVal;
    }
}

export function populateCustomGeminiDropdowns() {
    const dropdownIds = [
        'modelFreeStandard', 'modelFreeStandardFallback',
        'modelFreeAdvanced', 'modelFreeAdvancedFallback',
        'modelProStandard', 'modelProStandardFallback',
        'modelProAdvanced', 'modelProAdvancedFallback',
        'modelProReasoning', 'modelProReasoningFallback',
        'modelAttendance', 'modelAttendanceFallback',
        'modelFallback', 'modelFallbackSecondary',
        'geoModelFree', 'geoFallbackFree',
        'geoModelPro', 'geoFallbackPro',
        'geoModelReasoning', 'geoFallbackReasoning',
        'geoModelAdmin', 'geoFallbackAdmin',
        'geoSandboxModelOverride',
        'aiLabModelA', 'aiLabModelB',
        'termsAiModelSelect'
    ];
    dropdownIds.forEach(id => {
        populateModelSelectElement(document.getElementById(id));
    });
    document.querySelectorAll('select.tier-pool-model-select').forEach(sel => {
        populateModelSelectElement(sel, { rebuildGemini: true });
    });
}

export function renderCustomGeminiChips() {
    const container = document.getElementById('customGeminiChips');
    if (!container) return;
    if (!customGeminiModels || customGeminiModels.length === 0) {
        container.innerHTML = '<span style="font-size:11px; color:var(--text-muted); font-style:italic;">Chưa có model tùy chỉnh nào. Nhập tên model, RPM và RPD chính thức từ Google AI Studio vào ô trên để thêm!</span>';
        return;
    }
    container.innerHTML = customGeminiModels.map(rawM => {
        const m = normalizeCustomModel(rawM);
        if (!m || !m.id) return '';
        const levelsStr = (m.thinkingLevels || []).join(', ');
        return `
        <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(99,102,241,0.15); border:1px solid rgba(99,102,241,0.4); padding:5px 12px; border-radius:6px; font-size:11px; font-family:'JetBrains Mono',monospace; color:#818cf8;">
            <span>✨ <b>${escapeHtml(m.id)}</b> <span style="color:#a78bfa; font-weight:600; font-size:10px;">(${m.rpm} RPM • ${m.rpd} RPD • [${escapeHtml(levelsStr)}])</span></span>
            <span onclick="AdminAI.removeCustomGeminiModel('${escapeHtml(m.id)}')" style="cursor:pointer; color:#f87171; font-weight:700; margin-left:4px; padding:0 2px;" title="Xóa model này">✕</span>
        </div>
        `;
    }).join('');
}

export function renderCustomModelCreditsCards() {
    const container = document.getElementById('customModelCreditsContainer');
    if (!container) return;
    if (!customGeminiModels || customGeminiModels.length === 0) {
        container.innerHTML = '';
        return;
    }

    const savedCredits = window._currentAdminConfig?.planQuotas?.modelCredits || {};

    container.innerHTML = customGeminiModels.map(rawM => {
        const m = normalizeCustomModel(rawM);
        if (!m || !m.id) return '';
        const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const levels = m.thinkingLevels && m.thinkingLevels.length ? m.thinkingLevels : ['minimal', 'low', 'medium', 'high'];
        const saved = savedCredits[m.id] || {};

        const levelInputs = levels.map(lvl => {
            const defaultVal = lvl === 'high' ? 25 : (lvl === 'medium' ? 15 : (lvl === 'low' ? 10 : 8));
            const curVal = (saved[lvl] !== undefined && !isNaN(saved[lvl])) ? saved[lvl] : defaultVal;
            const lvlName = lvl.charAt(0).toUpperCase() + lvl.slice(1);
            return `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 11px; color: #cbd5e1;">${lvlName} Thinking:</span>
                    <div style="display: flex; align-items: center; gap: 4px;">
                        <input type="number" id="modelCredit_${cId}_${lvl}" min="1" max="500" value="${curVal}" oninput="AdminAI.updateUsagePreview()" style="width: 65px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-primary); color: #c084fc; font-family: 'JetBrains Mono', monospace; font-size: 12px; font-weight: 700; text-align: center;">
                        <span style="font-size: 10px; color: var(--text-muted);">cr</span>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div style="background: rgba(15,23,42,0.6); border: 1px solid rgba(192,132,252,0.35); border-radius: 10px; padding: 12px;">
                <div style="font-size: 12px; font-weight: 800; color: #c084fc; margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px;" title="${escapeHtml(m.id)}">🔮 ${escapeHtml(m.id)}</span>
                    <span style="font-size: 9.5px; padding: 2px 6px; border-radius: 4px; background: rgba(192,132,252,0.15); color: #c084fc;">Custom Studio</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    ${levelInputs}
                </div>
            </div>
        `;
    }).join('');
}

function renderProviderCreditsGrid(containerId, models, { idPrefix, icon, titleColor, borderColor, badgeBg, badgeColor, badgeTextFn }) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const savedCredits = window._currentAdminConfig?.planQuotas?.modelCredits || {};
    const lvlLabels = {
        xhigh: 'XHigh (Max)',
        high: 'High',
        medium: 'Medium',
        low: 'Low',
        minimal: 'Minimal (Off)'
    };

    container.innerHTML = models.map(m => {
        const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const saved = savedCredits[m.id] || {};
        const levels = [...(m.thinkingLevels || ['minimal', 'low', 'high'])].reverse();
        const levelInputs = levels.map(lvl => {
            const defVal = m.defaultCredits?.[lvl] ?? 10;
            const curVal = (saved[lvl] !== undefined && !isNaN(saved[lvl])) ? saved[lvl] : defVal;
            return `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 11px; color: #cbd5e1;">${lvlLabels[lvl] || lvl}:</span>
                    <div style="display: flex; align-items: center; gap: 4px;">
                        <input type="number" id="modelCredit_${idPrefix}_${cId}_${lvl}" min="1" max="500" value="${curVal}" oninput="AdminAI.updateUsagePreview()" style="width: 65px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-primary); color: ${titleColor}; font-family: 'JetBrains Mono', monospace; font-size: 12px; font-weight: 700; text-align: center;">
                        <span style="font-size: 10px; color: var(--text-muted);">cr</span>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div style="background: rgba(15,23,42,0.6); border: 1px solid ${borderColor}; border-radius: 10px; padding: 12px;">
                <div style="font-size: 12px; font-weight: 800; color: ${titleColor}; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(m.id)}">${icon} ${escapeHtml(m.label)}</span>
                    <span style="font-size: 9px; padding: 2px 5px; border-radius: 4px; background: ${badgeBg}; color: ${badgeColor}; flex-shrink:0;">${escapeHtml(badgeTextFn(m))}</span>
                </div>
                <div style="font-size: 9.5px; font-family: 'JetBrains Mono', monospace; color: var(--text-muted); margin-bottom: 8px;">${escapeHtml(m.id)} • ${m.vision ? '👁️ Vision' : '📝 Text'}</div>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    ${levelInputs}
                </div>
            </div>
        `;
    }).join('');
}

export function renderExtraProviderCreditsCards() {
    renderProviderCreditsGrid('groqModelCreditsContainer', BUILTIN_GROQ_MODELS, {
        idPrefix: 'groq',
        icon: '⚡',
        titleColor: '#fb923c',
        borderColor: 'rgba(249,115,22,0.38)',
        badgeBg: 'rgba(249,115,22,0.16)',
        badgeColor: '#fdba74',
        badgeTextFn: () => 'Free Tier'
    });
    renderProviderCreditsGrid('openrouterModelCreditsContainer', BUILTIN_OPENROUTER_MODELS, {
        idPrefix: 'or',
        icon: '🌀',
        titleColor: '#38bdf8',
        borderColor: 'rgba(56,189,248,0.38)',
        badgeBg: 'rgba(56,189,248,0.16)',
        badgeColor: '#bae6fd',
        badgeTextFn: () => 'Free ($0)'
    });
    renderProviderCreditsGrid('beeknoeeModelCreditsContainer', BUILTIN_BEEKNOEE_MODELS, {
        idPrefix: 'bee',
        icon: '🐝',
        titleColor: '#fbbf24',
        borderColor: 'rgba(245,158,11,0.38)',
        badgeBg: 'rgba(245,158,11,0.16)',
        badgeColor: '#fde68a',
        badgeTextFn: m => {
            if (m.free) return 'Miễn phí 0₫';
            const i = m.pricingVnd?.inputPer1M || 0;
            const o = m.pricingVnd?.outputPer1M || 0;
            return `${i.toLocaleString('vi-VN')}₫/${o.toLocaleString('vi-VN')}₫`;
        }
    });
    renderProviderCreditsGrid('ifmModelCreditsContainer', BUILTIN_IFM_MODELS, {
        idPrefix: 'ifm',
        icon: '🛰️',
        titleColor: '#34d399',
        borderColor: 'rgba(16,185,129,0.38)',
        badgeBg: 'rgba(16,185,129,0.16)',
        badgeColor: '#a7f3d0',
        badgeTextFn: () => 'Text-only • 30M TPD/key'
    });
}

export function renderIntellavusModelCreditsCards() {
    renderProviderCreditsGrid('intellavusModelCreditsContainer', BUILTIN_INTELLAVUS_MODELS, {
        idPrefix: 'int',
        icon: '🌌',
        titleColor: '#c084fc',
        borderColor: 'rgba(168,85,247,0.35)',
        badgeBg: 'rgba(168,85,247,0.16)',
        badgeColor: '#d8b4fe',
        badgeTextFn: m => `$${m.pricing.inputPer1M}/$${m.pricing.outputPer1M}`
    });
    renderExtraProviderCreditsCards();
}

export async function addCustomGeminiModel() {
    const input = document.getElementById('newGeminiModelInput');
    const rpmInput = document.getElementById('newGeminiModelRpm');
    const rpdInput = document.getElementById('newGeminiModelRpd');

    const raw = (input?.value || '').trim().toLowerCase();
    const rpm = parseInt(rpmInput?.value) || 5;
    const rpd = parseInt(rpdInput?.value) || 20;

    if (!raw) {
        alert('Vui lòng nhập tên model (ví dụ: gemini-3.6-flash, gemma-4)!');
        return;
    }
    if (raw === 'gemini-3.5-flash' || raw === 'gemini-3.7-flash') {
        alert('Mô hình Gemini 3.5 Flash và Gemini 3.7 Flash đã bị ngừng hỗ trợ và loại bỏ khỏi hệ thống!');
        return;
    }

    const existing = customGeminiModels.find(m => {
        const norm = normalizeCustomModel(m);
        return norm && norm.id === raw;
    });

    if (existing) {
        alert(`Mô hình "${raw}" đã có trong danh sách!`);
        return;
    }

    const thinkingLevels = [];
        ['minimal', 'low', 'medium', 'high', 'xhigh'].forEach(lvl => {
            if (document.getElementById(`customModelThinking_${lvl}`)?.checked) {
                thinkingLevels.push(lvl);
            }
        });

        const newModelObj = { id: raw, rpm, rpd, thinkingLevels: thinkingLevels.length ? thinkingLevels : ['minimal', 'low', 'medium', 'high'] };
        customGeminiModels.push(newModelObj);
        populateCustomGeminiDropdowns();
        renderCustomGeminiChips();
        renderCustomModelCreditsCards();
        if (input) input.value = '';

        if (isPanelContributor()) {
            const reason = window.prompt(`Gửi yêu cầu thêm model "${raw}" (${rpm} RPM • ${rpd} RPD) cho Admin duyệt:\nGhi chú (không bắt buộc):`, '') ?? null;
            if (reason === null) return;
            try {
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'config.update',
                        sourceLabel: `Thêm model AI tùy chỉnh: ${raw}`,
                        note: reason.trim(),
                        payload: {
                            customGeminiModels,
                            sourceLabel: `Thêm model AI tùy chỉnh: ${raw}`,
                            note: reason.trim()
                        }
                    })
                });
                if (input) input.value = '';
                alert('✅ Đã gửi yêu cầu thêm model cho Admin duyệt.');
                window.loadApprovalRequests?.();
            } catch (e) {
                alert('❌ Lỗi: ' + e.message);
            }
            return;
        }

        try {
            await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ customGeminiModels }) });
            const status = document.getElementById('aiModelConfigStatus');
            if (status) {
                status.textContent = `✅ Đã thêm model "${raw}" (${rpm} RPM • ${rpd} RPD) thành công! Bây giờ bạn có thể chọn nó ở các danh sách bên dưới.`;
                status.style.color = 'var(--neon-green)';
                setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
            }
        } catch (e) {
            console.error('addCustomGeminiModel error:', e);
            alert('Lỗi lưu model: ' + e.message);
        }
    }

export async function removeCustomGeminiModel(modelName) {
        if (!confirm(`Xóa mô hình "${modelName}" khỏi danh sách model tùy chỉnh?`)) return;
        const nextModels = customGeminiModels.filter(rawM => {
            const m = normalizeCustomModel(rawM);
            return m && m.id !== modelName;
        });

        if (isPanelContributor()) {
            const reason = window.prompt(`Gửi yêu cầu xóa model "${modelName}" cho Admin duyệt:\nGhi chú (không bắt buộc):`, '') ?? null;
            if (reason === null) return;
            try {
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'config.update',
                        sourceLabel: `Xóa model AI tùy chỉnh: ${modelName}`,
                        note: reason.trim(),
                        payload: {
                            customGeminiModels: nextModels,
                            sourceLabel: `Xóa model AI tùy chỉnh: ${modelName}`,
                            note: reason.trim()
                        }
                    })
                });
                alert('✅ Đã gửi yêu cầu xóa model cho Admin duyệt.');
                window.loadApprovalRequests?.();
            } catch (e) {
                alert('❌ Lỗi: ' + e.message);
            }
            return;
        }

        customGeminiModels = nextModels;
        populateCustomGeminiDropdowns();
        renderCustomGeminiChips();
        renderCustomModelCreditsCards();
        try {
            await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ customGeminiModels }) });
        } catch (e) {
            console.error('removeCustomGeminiModel error:', e);
        }
    }

