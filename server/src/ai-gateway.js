/**
 * AI gateway — cổng duy nhất tới Google Gemini.
 *
 *  - Một hàm callGemini (JSON + SSE) thay cho 2 bản trùng lặp.
 *  - Tối đa 3 lần gọi upstream cho mỗi yêu cầu (Rules.md): MỌI request HTTP tới Google/gateway đều tính vào
 *    ngân sách, kể cả thử endpoint dự phòng, retry 503 và retry bỏ thinkingConfig.
 *  - Chọn key + đếm RPM/RPD NGUYÊN TỬ trong Durable Object (reserve/settle), không còn bộ đếm theo isolate.
 *  - Zero-Trust: client không chọn model, không biết tên model; chỉ Admin/CTV thấy chi tiết lỗi.
 */
import { keyStore } from './key-store.js';
import { callCoordinator } from './metrics-coordinator.js';
import { getAutoRouterConfig, getConfig, getAiGatewayUrl, getModelLimits, getPlanQuotas } from './lib/config-service.js';
import { buildAllowedCandidates, isAutoRouterPermittedForUser, routeWithDecisionModel } from './lib/decision-router.js';
import { buildUsageBarSummary, computeModelCreditCost, computeQuestionUsageCost, enforceQuota, getUsage, getSharedUsage, incrementUsage, isEffectivePro } from './lib/quota-service.js';
import {
    ALL_PROVIDERS,
    BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
    IFM_DEFAULT_TPD,
    PROVIDER_LABELS,
    buildFailoverChain,
    computeDeployCostUsd,
    computeProviderCostUsd,
    computeProviderCostVnd,
    getAnyModelSpec,
    getIntellavusModelSpec,
    getModelDisplayMeta,
    getModelProvider,
    isBeeknoeeFreeModel,
    isDollarQuotaProvider,
    isOpenAiCompatibleProvider,
    isVndQuotaProvider,
    limitsFor,
    resolveDeployReasoningEffort,
    resolveIntellavusThinkingParams,
    resolveModelFromConfig,
    resolveThinkingLevel,
    ADVANCED_PROFILES,
    REASONING_PROFILES,
    isSafeModelName
} from './lib/models.js';
import { buildSolvePrompts, extractAndStripGeometryTrigger, formatAnswer, resolvePrompts } from './lib/prompts.js';
import {
    COMPACT_SGK_PROMPT,
    MASTER_ZERO_INTERPOLATION_PROMPT,
    buildCleanPayloadForModel,
    compileVietnameseGeometryLocally,
    normalizeGeometryRawFields,
    projectGeometryConfigForClient,
    recoverJsonBlueprintFromText,
    resolveGeometryDrawConfig,
    resolveGeometryModelChain,
    sanitizeAndHealBlueprint
} from './lib/geometry-draw-service.js';
import { sealPayload } from './lib/crypto-service.js';
import { sha256Hex } from './lib/firestore-codec.js';
import { HttpError, getCorsHeaders, jsonResponse, readJson, safeText } from './lib/http.js';
import { ALLOWED_GRADES, ALLOWED_PROFILES, MAX_CUSTOM_PROMPT_LENGTH, MAX_IMAGES, MAX_IMAGE_DATA_LENGTH, MAX_QUESTION_LENGTH } from './lib/constants.js';

export const MAX_UPSTREAM_CALLS = 3; // Trần dành riêng cho Điểm danh (attendance)
export const MAX_KEYS_PER_MODEL = 5; // Đổi tối đa 5 key khác nhau trước khi chuyển fallback model
export const MAX_NON_ATTENDANCE_CALLS = 15; // Trần an toàn (tối đa 5 key x 3 model) cho mọi lệnh gọi ngoài Điểm danh
const GENERIC_ERROR = 'Không thể kết nối AI. Vui lòng thử lại sau.';
const BLOCKING_FINISH_REASONS = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT'];
const SAFETY_SETTINGS = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT']
    .map(name => ({ category: `HARM_CATEGORY_${name}`, threshold: 'BLOCK_NONE' }));

// ---------------------------------------------------------------------------
// Gọi Gemini
// ---------------------------------------------------------------------------

/** Chuẩn hoá URL AI Gateway của Cloudflare → `.../google-ai-studio`; URL khác giữ nguyên (bỏ `/` cuối). */
export function formatAiGatewayUrl(rawUrl) {
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (url.length <= 10) return '';
    const cf = url.match(/gateway\.ai\.cloudflare\.com\/v1\/([^/]+)\/([^/]+)/i);
    if (cf) return `https://gateway.ai.cloudflare.com/v1/${cf[1]}/${cf[2]}/google-ai-studio`;
    return url.replace(/\/+$/, '');
}

/** Dựng body request Gemini (thuần hàm → test được). */
export function buildGeminiBody({ systemInstruction, userPrompt, images = [], thinkingLevel = 'low', model = null, customGeminiModels = [], temperature, topP, maxOutputTokens, responseFormatJson = false, includeThoughts = false }) {
    const parts = [{ text: userPrompt }];
    for (const img of images) {
        if (img && typeof img.data === 'string' && img.data.length > 20) {
            parts.push({ inlineData: { mimeType: img.mimeType?.startsWith('image/') ? img.mimeType : 'image/jpeg', data: img.data } });
        }
    }
    const body = { contents: [{ role: 'user', parts }], safetySettings: SAFETY_SETTINGS };
    if (typeof systemInstruction === 'string' && systemInstruction.trim()) {
        body.systemInstruction = { parts: [{ text: systemInstruction.trim() }] };
    }
    const level = resolveThinkingLevel(thinkingLevel, model, customGeminiModels);
    const thinkingConfig = { thinkingLevel: level, ...(includeThoughts ? { includeThoughts: true } : {}) };
    const generationConfig = { thinkingConfig, maxOutputTokens: 65536 };
    if (temperature !== undefined && temperature !== null && Number.isFinite(Number(temperature))) {
        const t = Number(temperature);
        if (t >= 0 && t <= 2) generationConfig.temperature = t;
    }
    if (topP !== undefined && topP !== null && Number.isFinite(Number(topP))) {
        const p = Number(topP);
        if (p >= 0.05 && p <= 1) generationConfig.topP = p;
    }
    if (maxOutputTokens !== undefined && maxOutputTokens !== null && Number.isFinite(Number(maxOutputTokens))) {
        const m = Math.round(Number(maxOutputTokens));
        if (m >= 256 && m <= 65536) generationConfig.maxOutputTokens = m;
    }
    if (responseFormatJson) {
        generationConfig.responseMimeType = 'application/json';
    }
    body.generationConfig = generationConfig;
    return body;
}

function stripThoughts(text) {
    return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();
}

function upstreamError(message, status, endpoint, details) {
    const error = new Error(message);
    if (status) error.status = status;
    if (endpoint) error.endpoint = endpoint;
    if (details) error.errorDetails = details;
    return error;
}

/** 429 do hết hạn mức NGÀY hay chỉ vượt hạn mức PHÚT? */
export function classifyRateLimit(error) {
    const text = `${error?.message || ''} ${JSON.stringify(error?.errorDetails || {})}`;
    return /PerDay|per day|daily/i.test(text) ? 'rpd' : 'rpm';
}

/** Trích xuất số token thực tế từ trường usageMetadata do Gemini API trả về (không tự ước lượng). */
export function extractUsageMetadata(meta) {
    if (!meta || typeof meta !== 'object') return null;
    const inputTokens = Math.max(0, parseInt(meta.promptTokenCount, 10) || 0);
    const candidatesTokens = Math.max(0, parseInt(meta.candidatesTokenCount, 10) || 0);
    const thoughtsTokens = Math.max(0, parseInt(meta.thoughtsTokenCount, 10) || 0);
    const rawTotal = Math.max(0, parseInt(meta.totalTokenCount, 10) || 0);
    let outputTokens = candidatesTokens + thoughtsTokens;
    if (outputTokens === 0 && rawTotal > inputTokens) {
        outputTokens = rawTotal - inputTokens;
    }
    const totalTokens = rawTotal || (inputTokens + outputTokens);
    if (inputTokens === 0 && outputTokens === 0 && totalTokens === 0) return null;
    return {
        inputTokens,
        outputTokens,
        candidatesTokens,
        thoughtsTokens,
        totalTokens,
        hasTokenUsage: true
    };
}

/**
 * Gọi Gemini một lần cho (model,key). `budget` là bộ đếm dùng chung của cả yêu cầu: mỗi HTTP call tốn 1.
 * stream=false → trả { answer, thoughts, usage }; stream=true → gọi onChunk({type:'thought'|'chunk'}) rồi trả { answer, thoughts, usage }.
 */
export async function callGemini({ model, key, systemInstruction, userPrompt, images, thinkingLevel, thinkingBudget, customGeminiModels = [], temperature, topP, maxOutputTokens, responseFormatJson = false, includeThoughts = false, gatewayUrl, stream = false, onChunk = null, budget, customBody = null, timeoutMs = 0, signal = null, hasFallback = false, allowKeyRotation = false }) {
    if (!isSafeModelName(model)) throw upstreamError('Tên model không hợp lệ.', 400);
    const body = customBody ? structuredClone(customBody) : buildGeminiBody({ systemInstruction, userPrompt, images, thinkingLevel, thinkingBudget, model, customGeminiModels, temperature, topP, maxOutputTokens, responseFormatJson, includeThoughts });
    if (customBody && !body.safetySettings) body.safetySettings = SAFETY_SETTINGS;
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const path = `/v1beta/models/${model}:${action}`;
    const gateway = formatAiGatewayUrl(gatewayUrl);
    const endpoints = [...(gateway ? [gateway] : []), 'https://generativelanguage.googleapis.com'];
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': key };

    let lastError = null;
    const spend = () => {
        if (budget.used >= budget.max) {
            if (lastError) {
                throw Object.assign(lastError, { budgetExhausted: true });
            }
            throw Object.assign(new Error('Đã dùng hết số lần gọi AI cho phép.'), { budgetExhausted: true });
        }
        budget.used += 1;
    };
    const effectiveTimeout = timeoutMs > 0 ? timeoutMs : 200_000;
    const sendWithSignal = async (base, payload, controller, deadlineState) => {
        spend();
        let onParentAbort = null;
        if (signal) {
            if (signal.aborted) {
                throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            }
            onParentAbort = () => controller.abort(new Error('Yêu cầu bị hủy bởi client'));
            signal.addEventListener('abort', onParentAbort, { once: true });
        }
        try {
            return await fetch(`${base}${path}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal: controller.signal
            });
        } catch (err) {
            if (signal?.aborted) throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            if (deadlineState.timedOut) {
                throw Object.assign(new Error(`Upstream Gemini timeout (${effectiveTimeout}ms)`), { isTimeout: true, status: 504 });
            }
            throw err;
        } finally {
            if (signal && onParentAbort) signal.removeEventListener('abort', onParentAbort);
        }
    };

    for (const base of endpoints) {
        const endpoint = `${base}${path.split('?')[0]}`;
        const controller = new AbortController();
        const deadlineState = { timedOut: false };
        const tId = setTimeout(() => {
            deadlineState.timedOut = true;
            controller.abort(new Error(`Upstream Gemini timeout (${effectiveTimeout}ms)`));
        }, effectiveTimeout);
        try {
            // Chừa tối thiểu 1 slot cho model fallback ở chế độ điểm danh nếu đã tốn >= 2 lượt cho cùng 1 model lỗi
            if (lastError && hasFallback && !allowKeyRotation && budget.used >= budget.max - 1) {
                throw lastError;
            }
            let res = await sendWithSignal(base, body, controller, deadlineState);

            // 400 do thinkingConfig, responseMimeType hoặc responseSchema: chỉ hạ cấp 1 lần nếu thông báo lỗi thực sự liên quan cấu hình thinking/schema.
            if (res.status === 400 && (body.generationConfig?.thinkingConfig || body.generationConfig?.responseSchema || body.generationConfig?.responseMimeType)) {
                const errPreview = await res.clone().json().catch(() => null);
                const msg = errPreview?.error?.message || `Gemini API error ${res.status}`;
                lastError = upstreamError(msg, res.status, endpoint, errPreview?.error);
                const isConfigSchemaErr = !/api[ _-]?key|location|permission|billing|quota|limit/i.test(msg)
                    && /\b(thinking|thinkingConfig|thinkingLevel|thinkingBudget|includeThoughts|include_thoughts|responseSchema|response_schema|responseMimeType|json mode|generationConfig|Unknown name|INVALID_ARGUMENT|budget mismatch)\b/i.test(msg);
                if (isConfigSchemaErr && budget.used < budget.max && !(hasFallback && !allowKeyRotation && budget.used >= budget.max - 1)) {
                    if (/includeThoughts|include_thoughts/i.test(msg) && body.generationConfig?.thinkingConfig?.includeThoughts) {
                        delete body.generationConfig.thinkingConfig.includeThoughts;
                    } else {
                        delete body.generationConfig.thinkingConfig;
                    }
                    if (/responseMimeType|json mode/i.test(msg)) {
                        delete body.generationConfig.responseMimeType;
                    }
                    if (customBody && model.toLowerCase().includes('gemma')) {
                        delete body.generationConfig.responseSchema;
                        delete body.generationConfig.responseMimeType;
                    }
                    res = await sendWithSignal(base, body, controller, deadlineState);
                }
            }
            // Lỗi tạm thời của upstream: chỉ retry tại chỗ trên cùng key khi KHÔNG có model dự phòng và KHÔNG xoay key.
            if ([502, 503, 504].includes(res.status)) {
                const errPreview = await res.clone().json().catch(() => null);
                lastError = upstreamError(errPreview?.error?.message || `Gemini API error ${res.status}`, res.status, endpoint, errPreview?.error);
                if (!hasFallback && !allowKeyRotation && !deadlineState.timedOut && budget.used < budget.max) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                    res = await sendWithSignal(base, body, controller, deadlineState);
                }
            }

            if (!res.ok) {
                const errJson = await res.json().catch(() => null);
                lastError = upstreamError(errJson?.error?.message || `Gemini API error ${res.status}`, res.status, endpoint, errJson?.error);
                // 400/401/403/404/429 hoặc lỗi JSON thật từ Google khi đang xoay key: thoát khỏi key này để đổi ngay key tiếp theo (trừ khi Gateway lỗi proxy thuần).
                if ([400, 401, 403, 404, 429].includes(res.status) || (allowKeyRotation && (errJson?.error || res.status === 500 || res.status === 503))) {
                    throw lastError;
                }
                continue;
            }
            return stream ? await readStream(res, onChunk) : await readJsonResponse(res);
        } catch (error) {
            if (signal?.aborted) throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            if (deadlineState.timedOut || error.isTimeout) {
                throw Object.assign(upstreamError(`Upstream Gemini timeout (${effectiveTimeout}ms)`, 504, endpoint), { isTimeout: true });
            }
            if (error.aborted || error.budgetExhausted || error.status || error.blocked) throw error;
            lastError = upstreamError(error.message || 'Lỗi mạng khi gọi AI.', 0, endpoint);
        } finally {
            clearTimeout(tId);
        }
    }
    throw lastError || upstreamError('Không thể kết nối AI qua bất kỳ endpoint nào.', 502);
}

async function readJsonResponse(res) {
    const data = await res.json().catch(() => null);
    const candidate = data?.candidates?.[0];
    if (candidate?.finishReason && BLOCKING_FINISH_REASONS.includes(candidate.finishReason)) {
        throw Object.assign(new Error(`Câu hỏi bị Gemini kiểm duyệt (Lý do: ${candidate.finishReason}).`), { blocked: true });
    }
    if (!candidate?.content?.parts) throw upstreamError('Không nhận được phản hồi từ Gemini', 502);
    let answer = '';
    let thoughts = '';
    for (const part of candidate.content.parts) {
        if (part.thought && part.text) thoughts += `${part.text}\n`;
        else if (part.text && !part.thought) answer += `${part.text}\n`;
    }
    if (!answer.trim()) for (const part of candidate.content.parts) if (part.text) answer += `${part.text}\n`;
    const usage = extractUsageMetadata(data?.usageMetadata);
    return { answer: stripThoughts(answer), thoughts: thoughts.trim(), usage };
}

async function readStream(res, onChunk) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let answer = '';
    let thoughts = '';
    let usage = null;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data: ')) continue;
            const json = trimmed.slice(6).trim();
            if (json === '[DONE]') continue;
            let data;
            try { data = JSON.parse(json); } catch { continue; }
            if (data?.usageMetadata) {
                const parsedUsage = extractUsageMetadata(data.usageMetadata);
                if (parsedUsage) usage = parsedUsage;
            }
            const candidate = data?.candidates?.[0];
            if (candidate?.finishReason && BLOCKING_FINISH_REASONS.includes(candidate.finishReason)) {
                throw Object.assign(new Error(`Câu hỏi bị Gemini kiểm duyệt (Lý do: ${candidate.finishReason}).`), { blocked: true });
            }
            for (const part of candidate?.content?.parts || []) {
                if (part.thought) { thoughts += part.text || ''; if (onChunk) await onChunk({ type: 'thought', text: part.text || '' }); }
                else if (part.text) { answer += part.text; if (onChunk) await onChunk({ type: 'chunk', text: part.text }); }
            }
        }
    }
    const raw = (answer || thoughts).trim();
    if (!raw) throw upstreamError('Không nhận được nội dung từ Gemini Stream', 502);
    return { answer: stripThoughts(raw), thoughts: thoughts.trim(), usage };
}

// ---------------------------------------------------------------------------
// Gọi Deploy Models (portal.deploy.com — OpenAI-compatible Chat Completions)
// ---------------------------------------------------------------------------

export const DEPLOY_API_ENDPOINTS = [
    'https://api.deploy.com/api/v1/chat/completions',
    'https://api-cdn.deploy.com/api/v1/chat/completions'
];

export const INTELLAVUS_API_ENDPOINTS = [
    'https://intellavus.com/api/v1/gateway/chat/completions'
];

export const GROQ_API_ENDPOINTS = [
    'https://api.groq.com/openai/v1/chat/completions'
];

export const OPENROUTER_API_ENDPOINTS = [
    'https://openrouter.ai/api/v1/chat/completions'
];

export const BEEKNOEE_API_ENDPOINTS = [
    'https://platform.beeknoee.com/v1/chat/completions',
    'https://platform.beeknoee.com/api/v1/chat/completions'
];

export const IFM_API_ENDPOINTS = [
    'https://api.ifm.ai/v1/chat/completions'
];

const OPENAI_PROVIDER_CONFIG = {
    deploy: {
        label: 'Deploy',
        endpoints: DEPLOY_API_ENDPOINTS,
        extraHeaders: {}
    },
    intellavus: {
        label: 'Intellavus',
        endpoints: INTELLAVUS_API_ENDPOINTS,
        extraHeaders: {}
    },
    groq: {
        label: 'Groq Cloud',
        endpoints: GROQ_API_ENDPOINTS,
        extraHeaders: {}
    },
    openrouter: {
        label: 'OpenRouter',
        endpoints: OPENROUTER_API_ENDPOINTS,
        extraHeaders: {
            'HTTP-Referer': 'https://hoidap247automation.netlify.app',
            'X-Title': 'Hoidap247 Automation'
        }
    },
    beeknoee: {
        label: 'Beeknoee',
        endpoints: BEEKNOEE_API_ENDPOINTS,
        extraHeaders: {}
    },
    ifm: {
        label: 'IFM',
        endpoints: IFM_API_ENDPOINTS,
        extraHeaders: {}
    }
};

/** Dựng body request chuẩn OpenAI Chat Completions cho Deploy / Groq / OpenRouter / Beeknoee (thuần hàm → test được). */
export function buildDeployBody({
    model,
    systemInstruction = '',
    userPrompt = '',
    images = [],
    thinkingLevel = 'low',
    temperature,
    topP,
    maxOutputTokens,
    stream = false,
    responseFormatJson = false
}) {
    const messages = [];
    if (typeof systemInstruction === 'string' && systemInstruction.trim()) {
        messages.push({ role: 'system', content: systemInstruction.trim() });
    }
    const spec = getAnyModelSpec(model);
    const supportsVision = spec ? spec.multimodal !== false : true;
    const validImages = supportsVision && Array.isArray(images)
        ? images.filter(img => img && typeof img.data === 'string' && img.data.length > 20)
        : [];
    if (validImages.length > 0) {
        const contentParts = [{ type: 'text', text: String(userPrompt || '') }];
        for (const img of validImages) {
            const mime = img.mimeType?.startsWith('image/') ? img.mimeType : 'image/jpeg';
            contentParts.push({
                type: 'image_url',
                image_url: { url: `data:${mime};base64,${img.data}` }
            });
        }
        messages.push({ role: 'user', content: contentParts });
    } else {
        messages.push({ role: 'user', content: String(userPrompt || '') });
    }

    const body = {
        model: spec?.apiModel || model,
        messages,
        reasoning_effort: resolveDeployReasoningEffort(thinkingLevel, model),
        max_tokens: 16384
    };
    if (temperature !== undefined && temperature !== null && Number.isFinite(Number(temperature))) {
        const t = Number(temperature);
        if (t >= 0 && t <= 2) body.temperature = t;
    }
    if (topP !== undefined && topP !== null && Number.isFinite(Number(topP))) {
        const p = Number(topP);
        if (p >= 0.05 && p <= 1) body.top_p = p;
    }
    if (maxOutputTokens !== undefined && maxOutputTokens !== null && Number.isFinite(Number(maxOutputTokens))) {
        const m = Math.round(Number(maxOutputTokens));
        if (m >= 256 && m <= 65536) body.max_tokens = m;
    }
    if (responseFormatJson) {
        body.response_format = { type: 'json_object' };
    }
    if (stream) {
        body.stream = true;
        body.stream_options = { include_usage: true };
    }
    return body;
}

/** Dựng body request chuẩn OpenAI Chat Completions cho Intellavus (DashScope — intellavus.com). */
export function buildIntellavusBody({
    model,
    systemInstruction = '',
    userPrompt = '',
    images = [],
    thinkingLevel = 'low',
    temperature,
    topP,
    maxOutputTokens,
    stream = false,
    responseFormatJson = false
}) {
    const messages = [];
    if (typeof systemInstruction === 'string' && systemInstruction.trim()) {
        messages.push({ role: 'system', content: systemInstruction.trim() });
    }
    const spec = getIntellavusModelSpec(model);
    const supportsVision = spec ? spec.multimodal !== false : true;
    const validImages = supportsVision && Array.isArray(images)
        ? images.filter(img => img && typeof img.data === 'string' && img.data.length > 20)
        : [];
    if (validImages.length > 0) {
        const contentParts = [{ type: 'text', text: String(userPrompt || '') }];
        for (const img of validImages) {
            const mime = img.mimeType?.startsWith('image/') ? img.mimeType : 'image/jpeg';
            contentParts.push({
                type: 'image_url',
                image_url: { url: `data:${mime};base64,${img.data}` }
            });
        }
        messages.push({ role: 'user', content: contentParts });
    } else {
        messages.push({ role: 'user', content: String(userPrompt || '') });
    }

    const thinkingParams = resolveIntellavusThinkingParams(thinkingLevel, model);
    const body = {
        model: spec?.apiModel || model,
        messages,
        ...thinkingParams,
        max_tokens: 16384
    };
    if (temperature !== undefined && temperature !== null && Number.isFinite(Number(temperature))) {
        const t = Number(temperature);
        if (t >= 0 && t <= 2) body.temperature = t;
    }
    if (topP !== undefined && topP !== null && Number.isFinite(Number(topP))) {
        const p = Number(topP);
        if (p >= 0.05 && p <= 1) body.top_p = p;
    }
    if (maxOutputTokens !== undefined && maxOutputTokens !== null && Number.isFinite(Number(maxOutputTokens))) {
        const m = Math.round(Number(maxOutputTokens));
        if (m >= 256 && m <= 65536) body.max_tokens = m;
    }
    if (responseFormatJson) {
        body.response_format = { type: 'json_object' };
    }
    if (stream) {
        body.stream = true;
        body.stream_options = { include_usage: true };
    }
    return body;
}

/** Trích xuất số token thực tế từ trường usage (OpenAI-compatible) của Deploy Models. */
export function extractOpenAiUsageMetadata(usage) {
    if (!usage || typeof usage !== 'object') return null;
    const inputTokens = Math.max(0, parseInt(usage.prompt_tokens, 10) || 0);
    const rawCached = Math.max(0, parseInt(
        usage.prompt_tokens_details?.cached_tokens
        ?? usage.prompt_cache_hit_tokens
        ?? usage.cached_tokens,
        10
    ) || 0);
    const cachedTokens = Math.min(inputTokens, rawCached);
    const uncachedInputTokens = Math.max(0, inputTokens - cachedTokens);
    const outputTokens = Math.max(0, parseInt(usage.completion_tokens, 10) || 0);
    const thoughtsTokens = Math.max(0, parseInt(
        usage.completion_tokens_details?.reasoning_tokens
        ?? usage.reasoning_tokens,
        10
    ) || 0);
    const candidatesTokens = Math.max(0, outputTokens - thoughtsTokens);
    const rawTotal = Math.max(0, parseInt(usage.total_tokens, 10) || 0);
    const totalTokens = rawTotal || (inputTokens + outputTokens);
    if (inputTokens === 0 && outputTokens === 0 && totalTokens === 0) return null;
    return {
        inputTokens,
        uncachedInputTokens,
        cachedTokens,
        outputTokens,
        candidatesTokens,
        thoughtsTokens,
        totalTokens,
        hasTokenUsage: true
    };
}

/** Phân loại lỗi upstream cho các nhà cung cấp OpenAI-compatible (402/405 hết tiền, 429 RPD/RPM, 401/403 key lỗi). */
export function classifyDeployError(error) {
    const status = Number(error?.status || 0);
    const msg = `${error?.message || ''} ${JSON.stringify(error?.errorDetails || {})}`;
    if (status === 402 || status === 405 || /paused|out of (balance|credit)|insufficient.*(balance|credit|fund|quota)|payment required|billing|arrearage|hết tiền|hết số dư|không đủ số dư|余额不足|欠费/i.test(msg)) {
        return 'out-of-balance';
    }
    if (status === 429) {
        if (/per_day|per day|daily|free-models-per-day|requests per day|tokens per day|\brpd\b|\btpd\b/i.test(msg)) {
            return 'rpd';
        }
        return 'rpm';
    }
    if (status === 401 || status === 403 || /invalid or expired token|unauthorized|invalid_api_key|invalid api key|authentication_error|未登录|登录已过期/i.test(msg)) {
        return 'invalid-key';
    }
    return 'failure';
}
export const classifyIntellavusError = classifyDeployError;

function splitInlineThinkTags(rawText = '') {
    let extractedThoughts = '';
    const cleaned = String(rawText || '')
        .replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
            if (inner && inner.trim()) extractedThoughts += `${inner.trim()}\n`;
            return '';
        })
        .replace(/<thought>([\s\S]*?)<\/thought>/gi, (_, inner) => {
            if (inner && inner.trim()) extractedThoughts += `${inner.trim()}\n`;
            return '';
        })
        .trim();
    return { answer: cleaned, inlineThoughts: extractedThoughts.trim() };
}

async function readDeployJsonResponse(res) {
    const data = await res.json().catch(() => null);
    const choice = data?.choices?.[0];
    if (choice?.finish_reason === 'content_filter') {
        throw Object.assign(new Error('Câu hỏi bị bộ lọc nội dung Deploy từ chối.'), { blocked: true });
    }
    const msg = choice?.message;
    if (!msg) throw upstreamError('Không nhận được phản hồi từ Deploy Models', 502);
    const rawContent = typeof msg.content === 'string'
        ? msg.content
        : (Array.isArray(msg.content) ? msg.content.map(p => p?.text || '').join('') : '');
    const apiThoughts = String(msg.reasoning_content || msg.reasoning || '').trim();
    const { answer, inlineThoughts } = splitInlineThinkTags(rawContent);
    const thoughts = [apiThoughts, inlineThoughts].filter(Boolean).join('\n').trim();
    const finalAnswer = answer || stripThoughts(rawContent) || thoughts;
    if (!finalAnswer) throw upstreamError('Không nhận được nội dung từ Deploy Models', 502);
    const usage = extractOpenAiUsageMetadata(data?.usage);
    return { answer: finalAnswer, thoughts, usage };
}

async function readDeployStream(res, onChunk) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let answer = '';
    let thoughts = '';
    let usage = null;
    // Bộ tách stream realtime cho các model nhúng <think>...</think> hoặc <thought>...</thought> vào delta.content
    let inInlineThink = false;
    let tagCarry = '';
    const OPEN_RE = /<(?:think|thought)>/i;
    const CLOSE_RE = /<\/(?:think|thought)>/i;

    const emitContentWithThinkSplit = async (piece, flushAll = false) => {
        let text = tagCarry + piece;
        tagCarry = '';
        while (text.length > 0) {
            if (!inInlineThink) {
                const m = text.match(OPEN_RE);
                if (m) {
                    const before = text.slice(0, m.index);
                    if (before) {
                        answer += before;
                        if (onChunk) await onChunk({ type: 'chunk', text: before });
                    }
                    inInlineThink = true;
                    text = text.slice(m.index + m[0].length);
                    continue;
                }
                if (!flushAll) {
                    const lastLt = text.lastIndexOf('<');
                    if (lastLt >= 0 && text.length - lastLt < 10) {
                        const safe = text.slice(0, lastLt);
                        tagCarry = text.slice(lastLt);
                        if (safe) {
                            answer += safe;
                            if (onChunk) await onChunk({ type: 'chunk', text: safe });
                        }
                        break;
                    }
                }
                answer += text;
                if (onChunk) await onChunk({ type: 'chunk', text });
                break;
            } else {
                const m = text.match(CLOSE_RE);
                if (m) {
                    const inside = text.slice(0, m.index);
                    if (inside) {
                        thoughts += inside;
                        if (onChunk) await onChunk({ type: 'thought', text: inside });
                    }
                    inInlineThink = false;
                    text = text.slice(m.index + m[0].length);
                    continue;
                }
                if (!flushAll) {
                    const lastLt = text.lastIndexOf('<');
                    if (lastLt >= 0 && text.length - lastLt < 11) {
                        const safe = text.slice(0, lastLt);
                        tagCarry = text.slice(lastLt);
                        if (safe) {
                            thoughts += safe;
                            if (onChunk) await onChunk({ type: 'thought', text: safe });
                        }
                        break;
                    }
                }
                thoughts += text;
                if (onChunk) await onChunk({ type: 'thought', text });
                break;
            }
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const json = trimmed.slice(5).trim();
            if (!json || json === '[DONE]') continue;
            let data;
            try { data = JSON.parse(json); } catch { continue; }
            if (data?.usage) {
                const parsedUsage = extractOpenAiUsageMetadata(data.usage);
                if (parsedUsage) usage = parsedUsage;
            }
            const choice = data?.choices?.[0];
            if (choice?.finish_reason === 'content_filter') {
                throw Object.assign(new Error('Câu hỏi bị bộ lọc nội dung Deploy từ chối.'), { blocked: true });
            }
            const delta = choice?.delta;
            if (!delta) continue;
            const reasoningChunk = delta.reasoning_content || delta.reasoning || '';
            if (reasoningChunk) {
                thoughts += reasoningChunk;
                if (onChunk) await onChunk({ type: 'thought', text: reasoningChunk });
            }
            if (typeof delta.content === 'string' && delta.content) {
                await emitContentWithThinkSplit(delta.content, false);
            }
        }
    }
    if (tagCarry) await emitContentWithThinkSplit('', true);
    const { answer: cleanedAnswer, inlineThoughts } = splitInlineThinkTags(answer);
    const allThoughts = [thoughts.trim(), inlineThoughts].filter(Boolean).join('\n').trim();
    const finalAnswer = (cleanedAnswer || allThoughts).trim();
    if (!finalAnswer) throw upstreamError('Không nhận được nội dung từ Deploy Models Stream', 502);
    return { answer: finalAnswer, thoughts: allThoughts, usage };
}

/** Gọi OpenAI-compatible endpoint (dùng chung cho Deploy Models, Intellavus, Groq Cloud, OpenRouter & Beeknoee). */
export async function callDeploy({
    model,
    key,
    systemInstruction,
    userPrompt,
    images,
    thinkingLevel,
    temperature,
    topP,
    maxOutputTokens,
    stream = false,
    onChunk = null,
    budget,
    responseFormatJson = false,
    timeoutMs = 0,
    signal = null,
    hasFallback = false,
    allowKeyRotation = false,
    provider = 'deploy'
}) {
    if (!isSafeModelName(model)) throw upstreamError('Tên model không hợp lệ.', 400);
    const isIntellavus = provider === 'intellavus';
    const provCfg = OPENAI_PROVIDER_CONFIG[provider] || OPENAI_PROVIDER_CONFIG.deploy;
    const providerLabel = provCfg.label;
    const endpoints = provCfg.endpoints;
    const body = isIntellavus
        ? buildIntellavusBody({
            model, systemInstruction, userPrompt, images, thinkingLevel,
            temperature, topP, maxOutputTokens, stream, responseFormatJson
        })
        : buildDeployBody({
            model, systemInstruction, userPrompt, images, thinkingLevel,
            temperature, topP, maxOutputTokens, stream, responseFormatJson
        });
    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
        ...(provCfg.extraHeaders || {}),
        ...(stream ? { 'Accept': 'text/event-stream' } : { 'Accept': 'application/json' })
    };

    let lastError = null;
    const spend = () => {
        if (budget.used >= budget.max) {
            if (lastError) throw Object.assign(lastError, { budgetExhausted: true });
            throw Object.assign(new Error('Đã dùng hết số lần gọi AI cho phép.'), { budgetExhausted: true });
        }
        budget.used += 1;
    };
    const effectiveTimeout = timeoutMs > 0 ? timeoutMs : 200_000;
    const sendWithSignal = async (endpoint, payload, controller, deadlineState) => {
        spend();
        let onParentAbort = null;
        if (signal) {
            if (signal.aborted) throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            onParentAbort = () => controller.abort(new Error('Yêu cầu bị hủy bởi client'));
            signal.addEventListener('abort', onParentAbort, { once: true });
        }
        try {
            return await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal: controller.signal
            });
        } catch (err) {
            if (signal?.aborted) throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            if (deadlineState.timedOut) {
                throw Object.assign(new Error(`Upstream ${providerLabel} timeout (${effectiveTimeout}ms)`), { isTimeout: true, status: 504 });
            }
            throw err;
        } finally {
            if (signal && onParentAbort) signal.removeEventListener('abort', onParentAbort);
        }
    };

    for (const endpoint of endpoints) {
        const controller = new AbortController();
        const deadlineState = { timedOut: false };
        const tId = setTimeout(() => {
            deadlineState.timedOut = true;
            controller.abort(new Error(`Upstream ${providerLabel} timeout (${effectiveTimeout}ms)`));
        }, effectiveTimeout);
        try {
            if (lastError && hasFallback && !allowKeyRotation && budget.used >= budget.max - 1) {
                throw lastError;
            }
            let effectiveStream = Boolean(stream);
            let res = await sendWithSignal(endpoint, body, controller, deadlineState);

            // 400 do DashScope yêu cầu stream khi enable_thinking=true hoặc do tham số mở rộng: tự thích ứng 1 lần.
            if (res.status === 400 && (body.reasoning_effort !== undefined || body.enable_thinking !== undefined || body.thinking_budget !== undefined || body.stream_options || body.response_format)) {
                const errPreview = await res.clone().json().catch(() => null);
                const msg = errPreview?.error?.message || errPreview?.message || `${providerLabel} API error ${res.status}`;
                lastError = upstreamError(msg, res.status, endpoint, errPreview?.error || errPreview);
                const needsStreamForThinking = !effectiveStream && /only support stream|non-streaming|stream.*enable_thinking|enable_thinking.*stream/i.test(msg);
                const isParamErr = needsStreamForThinking || /\b(reasoning_effort|enable_thinking|thinking_budget|thinking|stream_options|response_format|max_tokens|unknown|extra_forbidden|unrecognized|not support|does not support|invalid|unsupported)\b/i.test(msg);
                if (isParamErr && budget.used < budget.max && !(hasFallback && !allowKeyRotation && budget.used >= budget.max - 1)) {
                    if (needsStreamForThinking) {
                        effectiveStream = true;
                        body.stream = true;
                        body.stream_options = { include_usage: true };
                    } else {
                        if (/reasoning_effort/i.test(msg)) delete body.reasoning_effort;
                        if (/enable_thinking|thinking_budget|thinking/i.test(msg)) {
                            delete body.enable_thinking;
                            delete body.thinking_budget;
                        }
                        if (/stream_options/i.test(msg)) delete body.stream_options;
                        if (/response_format/i.test(msg)) delete body.response_format;
                        if (/max_tokens/i.test(msg)) body.max_tokens = 8192;
                    }
                    res = await sendWithSignal(endpoint, body, controller, deadlineState);
                }
            }

            if ([502, 503, 504].includes(res.status)) {
                const errPreview = await res.clone().json().catch(() => null);
                lastError = upstreamError(errPreview?.error?.message || errPreview?.message || `${providerLabel} API error ${res.status}`, res.status, endpoint, errPreview?.error || errPreview);
                if (!hasFallback && !allowKeyRotation && !deadlineState.timedOut && budget.used < budget.max) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                    res = await sendWithSignal(endpoint, body, controller, deadlineState);
                }
            }

            if (!res.ok) {
                const errJson = await res.json().catch(() => null);
                const rawErrMsg = errJson?.error?.message || errJson?.detail || errJson?.message || `${providerLabel} API error ${res.status}`;
                lastError = upstreamError(rawErrMsg, res.status, endpoint, errJson?.error || errJson);
                if ([400, 401, 402, 403, 404, 405, 429].includes(res.status) || (allowKeyRotation && (errJson?.error || res.status === 500 || res.status === 503))) {
                    throw lastError;
                }
                continue;
            }
            const isEventStream = (res.headers.get('content-type') || '').includes('text/event-stream');
            const parsed = (effectiveStream || isEventStream)
                ? await readDeployStream(res, stream ? onChunk : null)
                : await readDeployJsonResponse(res);
            if (!parsed.usage) {
                const estIn = Math.max(1, Math.ceil((String(systemInstruction || '').length + String(userPrompt || '').length) / 4));
                const estOut = Math.max(1, Math.ceil((String(parsed.answer || '').length + String(parsed.thoughts || '').length) / 4));
                parsed.usage = {
                    inputTokens: estIn,
                    uncachedInputTokens: estIn,
                    cachedTokens: 0,
                    outputTokens: estOut,
                    candidatesTokens: estOut,
                    thoughtsTokens: 0,
                    totalTokens: estIn + estOut,
                    hasTokenUsage: true,
                    estimated: true
                };
            }
            return parsed;
        } catch (error) {
            if (signal?.aborted) throw Object.assign(new Error('Yêu cầu bị hủy bởi client'), { aborted: true });
            if (deadlineState.timedOut || error.isTimeout) {
                throw Object.assign(upstreamError(`Upstream ${providerLabel} timeout (${effectiveTimeout}ms)`, 504, endpoint), { isTimeout: true });
            }
            if (error.aborted || error.budgetExhausted || error.status || error.blocked) throw error;
            lastError = upstreamError(error.message || `Lỗi mạng khi gọi ${providerLabel} AI.`, 0, endpoint);
        } finally {
            clearTimeout(tId);
        }
    }
    throw lastError || upstreamError(`Không thể kết nối ${providerLabel} qua bất kỳ endpoint nào.`, 502);
}

export function callIntellavus(opts) {
    return callDeploy({ ...opts, provider: 'intellavus' });
}

// ---------------------------------------------------------------------------
// Điều phối: chọn model → đặt chỗ key → gọi → chốt
// ---------------------------------------------------------------------------

/**
 * Chạy yêu cầu AI tuần tự từng mô hình — hỗ trợ liền mạch cả Google AI Studio (Gemini) lẫn Deploy Models ($1/key).
 * - Hỗ trợ reasoning tối đa 200s trên mọi model (trừ khi truyền timeoutMs riêng).
 * - Lỗi HTTP/quota/hết tiền: xoay tối đa 5 API key khác nhau trên cùng model (trừ Điểm danh tối đa 3 lượt) rồi mới fallback theo cấu hình.
 * - Nếu model quá thời gian (timeout > 200s): ngắt sạch, không lặp qua 5 key, chuyển thẳng sang model cứu hộ nhanh.
 */
export async function runAi(env, { models, keys = [], deployKeys = [], intellavusKeys = [], groqKeys = [], openrouterKeys = [], beeknoeeKeys = [], ifmKeys = [], limitsTable, profile, systemInstruction, userPrompt, images, gatewayUrl, stream = false, onChunk = null, privileged = false, buildBody = null, responseFormatJson = false, includeThoughts = false, timeoutMs = 0, isAttendance = false, customGeminiModels = [], temperature, topP, maxOutputTokens }) {
    const attendanceMode = Boolean(isAttendance || profile === 'attendance' || profile === 'dailyQuiz');
    const pools = {
        gemini: [],
        deploy: [],
        intellavus: [],
        groq: [],
        openrouter: [],
        beeknoee: [],
        ifm: []
    };
    const pushKeyToPool = (pool, entry, providerName) => {
        if (!entry?.keyHash) return;
        if (!pool.some(x => x.keyHash === entry.keyHash)) {
            pool.push({ ...entry, provider: providerName });
        }
    };
    for (const k of (Array.isArray(keys) ? keys : [])) {
        if (!k?.keyHash) continue;
        const prov = ALL_PROVIDERS.includes(k.provider) ? k.provider : 'gemini';
        pushKeyToPool(pools[prov], k, prov);
    }
    for (const k of (Array.isArray(deployKeys) ? deployKeys : [])) pushKeyToPool(pools.deploy, k, 'deploy');
    for (const k of (Array.isArray(intellavusKeys) ? intellavusKeys : [])) pushKeyToPool(pools.intellavus, k, 'intellavus');
    for (const k of (Array.isArray(groqKeys) ? groqKeys : [])) pushKeyToPool(pools.groq, k, 'groq');
    for (const k of (Array.isArray(openrouterKeys) ? openrouterKeys : [])) pushKeyToPool(pools.openrouter, k, 'openrouter');
    for (const k of (Array.isArray(beeknoeeKeys) ? beeknoeeKeys : [])) pushKeyToPool(pools.beeknoee, k, 'beeknoee');
    for (const k of (Array.isArray(ifmKeys) ? ifmKeys : [])) pushKeyToPool(pools.ifm, k, 'ifm');

    const maxBudget = attendanceMode
        ? MAX_UPSTREAM_CALLS
        : Math.max(MAX_UPSTREAM_CALLS, Math.min(MAX_NON_ATTENDANCE_CALLS, Math.max(1, models.length) * MAX_KEYS_PER_MODEL + 2));
    const budget = { used: 0, max: maxBudget };
    let last = null;
    const TIMEOUT_RESCUE_MODEL = pools.gemini.length > 0
        ? { model: 'gemini-3.5-flash-lite', thinkingLevel: 'high', provider: 'gemini' }
        : (pools.groq.length > 0
            ? { model: 'qwen/qwen3.8-27b', thinkingLevel: 'low', provider: 'groq' }
            : (pools.deploy.length > 0
                ? { model: 'zai-org/glm-5.3-flash', thinkingLevel: 'low', provider: 'deploy' }
                : (pools.beeknoee.length > 0
                    ? { model: 'bee-tok/deepseek-v4.1-flash-1214', thinkingLevel: 'low', provider: 'beeknoee' }
                    : (pools.intellavus.length > 0
                        ? { model: 'qwen3.5-flash', thinkingLevel: 'low', provider: 'intellavus' }
                        : { model: 'nvidia/nemotron-3.5-super-vl:free', thinkingLevel: 'low', provider: 'openrouter' }))));
    const effectiveTimeoutMs = timeoutMs > 0 ? timeoutMs : 200_000;
    const failoverHistory = [];

    async function executeModelAttempt(modelEntry, attemptIndex, hasMoreModels, attemptTimeoutMs) {
        if (!modelEntry?.model) return null;
        const { model, thinkingLevel, provider: forcedProvider } = modelEntry;
        const provider = ALL_PROVIDERS.includes(forcedProvider)
            ? forcedProvider
            : getModelProvider(model, customGeminiModels);
        const providerKeys = pools[provider] || pools.gemini;
        const providerLabel = PROVIDER_LABELS[provider] || provider;
        if (!providerKeys.length) {
            const noKeyErr = `Chưa cấu hình ${providerLabel} API Key nào cho model ${model}.`;
            last = { error: noKeyErr, status: 503 };
            failoverHistory.push({ model, provider, status: 503, error: noKeyErr });
            return { ok: false, provider, error: noKeyErr, status: 503 };
        }

        const keyByHash = new Map(providerKeys.map(k => [k.keyHash, k]));
        const maxKeysPerModel = attendanceMode ? MAX_UPSTREAM_CALLS : Math.min(MAX_KEYS_PER_MODEL, Math.max(1, providerKeys.length));
        const limits = limitsFor(model, limitsTable);
        const exclude = [];
        const attemptLimit = attendanceMode
            ? ((attemptIndex === 0 && hasMoreModels && budget.max >= 2) ? (budget.max - 1) : budget.max)
            : budget.max;
        let keysTried = 0;
        const allowZeroBalance = provider === 'beeknoee' ? isBeeknoeeFreeModel(model) : false;
        while ((attendanceMode || keysTried < maxKeysPerModel) && budget.used < attemptLimit) {
            if (!attendanceMode && keysTried > 0 && onChunk) {
                await onChunk({
                    type: 'failover',
                    message: privileged ? `Key #${keysTried} lỗi, đang đổi key khác (${model})...` : 'Đang thử kết nối dự phòng...'
                });
            }
            const reservation = await callCoordinator(env, 'reserve', {
                keys: providerKeys,
                model,
                rpm: limits.rpm,
                rpd: limits.rpd,
                tpd: limits.tpd || 0,
                exclude,
                provider,
                allowZeroBalance
            });
            if (!reservation.ok) {
                const reasonText = reservation.reason === 'balance'
                    ? (isVndQuotaProvider(provider) ? 'hết số dư (0₫)' : 'hết số dư ($0.00)')
                    : (reservation.reason === 'tpd'
                        ? 'TPD (hết 30M token/ngày)'
                        : (reservation.reason === 'invalid-key'
                            ? 'bị khóa tạm do lỗi xác thực/401/403 trước đó (bấm Reset Cooldown để mở khóa)'
                            : (reservation.reason === 'rpd' ? 'RPD (hết hạn mức ngày)' : (reservation.reason === 'rpm' ? 'RPM (quá tải phút)' : 'hoặc đang khoá'))));
                const waitNote = reservation.retryAfterSec ? ` — thử lại sau ${reservation.retryAfterSec}s` : '';
                const resErr = `Tất cả key ${providerLabel} đều đang giới hạn ${reasonText}${waitNote} cho model ${model}.`;
                const resStatus = reservation.reason === 'balance' ? 402 : 429;
                last = { error: resErr, status: resStatus };
                failoverHistory.push({ model, provider, status: resStatus, error: resErr });
                return { ok: false, provider, error: resErr, status: resStatus };
            }
            const { keyHash } = reservation;
            const keyEntry = keyByHash.get(keyHash);
            if (budget.used >= attemptLimit) {
                await callCoordinator(env, 'settle', {
                    keyHash, model, profile, outcome: 'failure', provider,
                    ...(isDollarQuotaProvider(provider) ? { budgetUsd: keyEntry?.initialBudgetUsd } : {}),
                    ...(isVndQuotaProvider(provider) ? { budgetVnd: keyEntry?.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND } : {})
                }).catch(() => { });
                return { ok: false, provider, error: last?.error || 'Không đủ ngân sách gọi mô hình.', status: last?.status, endpoint: last?.endpoint };
            }
            keysTried += 1;
            try {
                let result;
                if (isOpenAiCompatibleProvider(provider)) {
                    result = await callDeploy({
                        model, key: keyEntry.key, systemInstruction, userPrompt, images, thinkingLevel,
                        temperature, topP, maxOutputTokens,
                        stream, onChunk, budget, responseFormatJson,
                        timeoutMs: attemptTimeoutMs,
                        hasFallback: hasMoreModels,
                        allowKeyRotation: !attendanceMode,
                        provider
                    });
                } else {
                    const customBody = typeof buildBody === 'function' ? buildBody({ model, thinkingLevel }) : null;
                    result = await callGemini({
                        model, key: keyEntry.key, systemInstruction, userPrompt, images, thinkingLevel,
                        customGeminiModels, temperature, topP, maxOutputTokens, responseFormatJson, includeThoughts,
                        gatewayUrl, stream, onChunk, budget, customBody,
                        timeoutMs: attemptTimeoutMs,
                        hasFallback: hasMoreModels,
                        allowKeyRotation: !attendanceMode
                    });
                }
                const costUsd = isDollarQuotaProvider(provider) ? computeProviderCostUsd(provider, model, result.usage) : 0;
                const costVnd = isVndQuotaProvider(provider) ? computeProviderCostVnd(provider, model, result.usage) : 0;
                return {
                    ok: true,
                    result,
                    model,
                    thinkingLevel,
                    keyHash,
                    provider,
                    costUsd,
                    costVnd,
                    budgetUsd: keyEntry?.initialBudgetUsd,
                    budgetVnd: keyEntry?.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND
                };
            } catch (error) {
                const preservePriorError = Boolean(error.budgetExhausted && last?.error);
                if (!preservePriorError) {
                    last = { error: error.message, status: error.status, endpoint: error.endpoint };
                    failoverHistory.push({ model, provider, status: error.status || 0, error: String(error.message || '').slice(0, 200) });
                }
                console.warn(`[AI:${provider}] model=${model} key=${keyHash} status=${error.status || 'n/a'} keys=${keysTried}/${maxKeysPerModel} calls=${budget.used}/${budget.max}: ${error.message}`);
                let outcome = 'failure';
                if (isOpenAiCompatibleProvider(provider)) {
                    outcome = classifyDeployError(error);
                } else {
                    if (error.status === 429) outcome = classifyRateLimit(error);
                    else if (error.status === 401 || error.status === 403 || /API key not valid|API_KEY_INVALID/i.test(error.message || '')) outcome = 'invalid-key';
                }
                await callCoordinator(env, 'settle', {
                    keyHash, model, profile, outcome, rpd: limits.rpd, provider,
                    ...(isDollarQuotaProvider(provider) ? { budgetUsd: keyEntry?.initialBudgetUsd } : {}),
                    ...(isVndQuotaProvider(provider) ? { budgetVnd: keyEntry?.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND } : {})
                }).catch(() => { });
                if (error.blocked) return { ok: false, provider, ...last, blocked: true, fatal: true };
                if (error.budgetExhausted) return { ok: false, provider, ...last, fatal: budget.used >= budget.max };
                // Quá thời gian suy luận: thoát ngay khỏi model này, không xoay tiếp 5 key × 200s
                if (error.isTimeout) return { ok: false, provider, ...last, isTimeout: true };
                // Ở chế độ điểm danh: thoát nhanh để tiết kiệm trong trần 3 lượt.
                // Ở chế độ thường: PHẢI xoay hết tối đa 5 key khác nhau trước khi chuyển sang model dự phòng.
                if (attendanceMode && (error.status === 400 || error.status === 404 || (error.status === 503 && hasMoreModels))) break;
                exclude.push(keyHash);
            }
        }
        return { ok: false, provider, error: last?.error || 'Không có key khả dụng.', status: last?.status, endpoint: last?.endpoint };
    }

    const queue = Array.isArray(models) ? [...models] : [];
    const triedModels = new Set();
    const failedStages = [];
    let rescueTriggered = false;

    for (let index = 0; index < queue.length && budget.used < budget.max; index++) {
        const current = queue[index];
        const currentProvider = ALL_PROVIDERS.includes(current?.provider) ? current.provider : getModelProvider(current?.model, customGeminiModels);
        const dedupSig = `${currentProvider}:${String(current?.model || '').toLowerCase()}`;
        if (!current?.model || triedModels.has(dedupSig)) continue;
        triedModels.add(dedupSig);

        if (index > 0 && onChunk) {
            const msg = (rescueTriggered && current.model === TIMEOUT_RESCUE_MODEL.model)
                ? (privileged
                    ? `Mô hình trước phản hồi quá lâu (${Math.round(effectiveTimeoutMs / 1000)}s), đang chuyển sang ${current.model} (${current.thinkingLevel})...`
                    : 'Hệ thống đang chuyển sang mô hình phản hồi nhanh...')
                : (privileged
                    ? `Đang chuyển sang mô hình dự phòng: ${current.model}...`
                    : 'Đang chuyển sang mô hình dự phòng...');
            await onChunk({ type: 'failover', message: msg });
        }

        const hasMoreModels = index < queue.length - 1;
        const attemptTimeoutMs = (rescueTriggered && current.model === TIMEOUT_RESCUE_MODEL.model)
            ? Math.min(effectiveTimeoutMs, 60_000)
            : effectiveTimeoutMs;
        const stageStartMs = Date.now();
        const attempt = await executeModelAttempt(current, index, hasMoreModels, attemptTimeoutMs);
        const stageElapsedMs = Math.max(0, Date.now() - stageStartMs);
        if (attempt?.ok) {
            await callCoordinator(env, 'settle', {
                keyHash: attempt.keyHash,
                model: attempt.model,
                profile,
                outcome: 'success',
                provider: attempt.provider,
                costUsd: attempt.costUsd || 0,
                costVnd: attempt.costVnd || 0,
                usage: attempt.result.usage || null,
                ...(isDollarQuotaProvider(attempt.provider) ? { budgetUsd: attempt.budgetUsd } : {}),
                ...(isVndQuotaProvider(attempt.provider) ? { budgetVnd: attempt.budgetVnd } : {})
            });
            return {
                success: true,
                answer: attempt.result.answer,
                thoughts: attempt.result.thoughts || '',
                usage: attempt.result.usage || null,
                provider: attempt.provider,
                costUsd: attempt.costUsd || 0,
                costVnd: attempt.costVnd || 0,
                model: attempt.model,
                thinkingLevel: attempt.thinkingLevel,
                keyHash: attempt.keyHash,
                usedFallback: index > 0,
                timeoutFallbackUsed: Boolean(rescueTriggered),
                elapsedMs: stageElapsedMs,
                calls: budget.used,
                ...(failedStages.length ? { failedStages } : {}),
                ...(failoverHistory.length ? { failoverHistory } : {})
            };
        }
        failedStages.push({
            model: current.model,
            provider: currentProvider,
            thinkingLevel: current.thinkingLevel,
            elapsedMs: stageElapsedMs,
            endedAt: Date.now(),
            status: attempt?.status || last?.status || (attempt?.isTimeout ? 504 : 502),
            isTimeout: Boolean(attempt?.isTimeout),
            isFallbackStage: index > 0,
            error: attempt?.error || last?.error || 'Lỗi không xác định'
        });
        if (attempt?.blocked || attempt?.fatal) {
            return {
                success: false,
                error: attempt.error || last?.error,
                status: attempt.status || last?.status,
                endpoint: attempt.endpoint || last?.endpoint,
                calls: budget.used,
                failedStages,
                failoverHistory
            };
        }
        const rescueSig = `${TIMEOUT_RESCUE_MODEL.provider}:${TIMEOUT_RESCUE_MODEL.model}`;
        if (attempt?.isTimeout && !attendanceMode && dedupSig !== rescueSig && !triedModels.has(rescueSig)) {
            rescueTriggered = true;
            for (let j = queue.length - 1; j > index; j--) {
                if (queue[j]?.model === TIMEOUT_RESCUE_MODEL.model) queue.splice(j, 1);
            }
            queue.splice(index + 1, 0, { ...TIMEOUT_RESCUE_MODEL });
        }
    }
    return {
        success: false,
        error: last?.error || failedStages[failedStages.length - 1]?.error || 'Không có key khả dụng.',
        status: last?.status,
        endpoint: last?.endpoint,
        calls: budget.used,
        ...(failedStages.length ? { failedStages } : {}),
        failoverHistory
    };
}

// ---------------------------------------------------------------------------
// Validate + route handler /api/v2/ai/solve
// ---------------------------------------------------------------------------

export function validateSolveBody(body, uid) {
    const { question = '', images = [], subject = 'Môn khác', grade = 'Chung', profile = 'freeStandard', isQuiz = false, customPrompt = '' } = body || {};
    if (profile && !ALLOWED_PROFILES.has(profile)) throw new HttpError(400, 'Chế độ AI không hợp lệ.');
    if (typeof question !== 'string' || question.length > MAX_QUESTION_LENGTH) throw new HttpError(400, `Câu hỏi quá dài (tối đa ${MAX_QUESTION_LENGTH} ký tự).`);
    if (customPrompt && (typeof customPrompt !== 'string' || customPrompt.length > MAX_CUSTOM_PROMPT_LENGTH)) throw new HttpError(400, `Prompt tùy chỉnh quá dài (tối đa ${MAX_CUSTOM_PROMPT_LENGTH} ký tự).`);
    if (grade && typeof grade === 'string' && grade.trim() && !ALLOWED_GRADES.has(grade.trim())) console.warn(`[Security] Unknown grade "${grade}" from uid ${uid}`);
    if (subject && (typeof subject !== 'string' || subject.length > 100)) throw new HttpError(400, 'Tên môn học không hợp lệ.');
    const validImages = [];
    if (Array.isArray(images)) {
        if (images.length > MAX_IMAGES) throw new HttpError(400, `Tối đa ${MAX_IMAGES} ảnh mỗi lần gửi.`);
        for (const img of images) {
            if (img && typeof img.data === 'string') {
                if (img.data.length > MAX_IMAGE_DATA_LENGTH) throw new HttpError(400, 'Ảnh quá lớn (tối đa ~2MB mỗi ảnh).');
                validImages.push(img);
            }
        }
    }
    return {
        question, subject, grade, profile, customPrompt, images: validImages,
        isAttendance: profile === 'attendance' || profile === 'dailyQuiz' || isQuiz === true
    };
}

function failurePayload(result, privileged, primaryModel) {
    const chain = Array.isArray(result?.failoverHistory) && result.failoverHistory.length
        ? ` | Chuỗi thử: ${result.failoverHistory.map(f => `${f.model} (${f.status || '?'}: ${String(f.error || '').slice(0, 60)})`).join(' → ')}`
        : '';
    return {
        error: privileged ? `[Admin/CTV Chi Tiết] ${result.error}${chain}` : GENERIC_ERROR,
        ...(privileged ? {
            rawError: result.error,
            status: result.status,
            endpoint: result.endpoint,
            model: primaryModel,
            ...(Array.isArray(result?.failoverHistory) && result.failoverHistory.length ? { failoverHistory: result.failoverHistory } : {}),
            isPrivileged: true
        } : {})
    };
}

/** Ghi nhật ký cuộc gọi AI chi tiết vào Durable Object (kèm full Input/Output/Thinking để xem lại trong Mục 5) */
export async function recordAiCallLog(env, {
    task = 'solve',
    user = null,
    result = {},
    elapsedMs = 0,
    timestamp = 0,
    cost = 0,
    question = '',
    systemInstruction = '',
    userPrompt = '',
    imagesCount = 0,
    speculativeRace = false,
    usedFallback = undefined,
    router = null
} = {}) {
    try {
        const identity = user?.identity || {};
        const roles = user?.roles || {};
        const taskLabels = {
            solve: 'Giải bài (Autopilot)',
            attendance: 'Điểm danh Daily',
            geometry: 'Vẽ hình SGK (GeoAI)',
            rewriteTerms: 'Soạn điều khoản AI',
            aiLab: 'Labs AI (Thử nghiệm)'
        };
        const rawErr = result.error;
        const errText = typeof rawErr === 'string'
            ? rawErr
            : (rawErr?.message || (rawErr ? JSON.stringify(rawErr) : null));
        const tokens = (result?.usage && result.usage.hasTokenUsage) ? {
            inputTokens: Number(result.usage.inputTokens) || 0,
            cachedTokens: Number(result.usage.cachedTokens) || 0,
            outputTokens: Number(result.usage.outputTokens) || 0,
            candidatesTokens: Number(result.usage.candidatesTokens) || 0,
            thoughtsTokens: Number(result.usage.thoughtsTokens) || 0,
            totalTokens: Number(result.usage.totalTokens) || 0
        } : null;
        const fullInput = String(userPrompt || question || '').trim();
        const fullOutput = String(result?.answer || '').trim();
        const fullThoughts = String(result?.thoughts || '').trim();
        const fullSys = String(systemInstruction || '').trim();
        const imgCnt = Math.max(0, Number(imagesCount) || 0);
        const hasDetail = Boolean(fullInput || fullOutput || fullThoughts || fullSys || imgCnt > 0);
        const entryTs = Number(timestamp) > 0 ? Number(timestamp) : Date.now();
        const entryProvider = result?.provider || getModelProvider(result?.model);
        const entryCostUsd = Number(result?.costUsd) > 0 ? Number(Number(result.costUsd).toFixed(14)) : 0;
        const entryCostVnd = Number(result?.costVnd) > 0 ? Number(Number(result.costVnd).toFixed(10)) : 0;
        const entry = {
            id: `call_${entryTs}_${Math.random().toString(36).slice(2, 7)}`,
            timestamp: entryTs,
            isoTime: new Date(entryTs).toISOString(),
            task,
            taskLabel: taskLabels[task] || task,
            uid: identity.uid || 'system',
            email: identity.email || 'Ẩn danh',
            userTier: roles.isSuperAdmin ? 'SuperAdmin' : roles.isAdmin ? 'Admin' : (roles.isContributor ? 'CTV' : (roles.isPro ? 'Pro' : 'Free')),
            provider: entryProvider,
            model: result.model || 'unknown',
            thinkingLevel: result.thinkingLevel || 'standard',
            elapsedMs: Math.round(elapsedMs),
            status: result.success ? 'success' : 'error',
            usedFallback: usedFallback !== undefined ? Boolean(usedFallback) : Boolean(result.usedFallback),
            timeoutFallbackUsed: Boolean(result.timeoutFallbackUsed),
            speculativeRaceWon: Boolean(result.speculativeRaceWon || speculativeRace),
            creditsCharged: cost,
            ...(entryCostUsd > 0 ? { costUsd: entryCostUsd } : {}),
            ...(entryCostVnd > 0 ? { costVnd: entryCostVnd } : {}),
            imagesCount: imgCnt,
            hasDetail,
            ...(tokens ? { tokens } : {}),
            ...(router ? { router } : {}),
            ...(Array.isArray(result.failoverHistory) && result.failoverHistory.length ? { failoverHistory: result.failoverHistory.slice(0, 5) } : {}),
            questionSummary: String(question || '').replace(/\s+/g, ' ').trim().slice(0, 140),
            error: errText
        };
        const detail = hasDetail ? {
            systemInstruction: fullSys,
            input: fullInput,
            output: fullOutput,
            thoughts: fullThoughts,
            imagesCount: imgCnt
        } : null;
        await callCoordinator(env, 'logCall', { entry, detail });
    } catch (e) {
        console.warn('[AI Gateway] Bỏ qua lỗi ghi aiCallLog:', e?.message || e);
    }
}

/** Ghi đầy đủ từng chặng model (chặng chính lỗi/timeout + chặng dự phòng/thành công) vào Mục 5. */
export async function recordAiRunLogs(env, {
    task = 'solve',
    user = null,
    result = {},
    totalElapsedMs = 0,
    cost = 0,
    question = '',
    systemInstruction = '',
    userPrompt = '',
    imagesCount = 0,
    router = null,
    fallbackModel = 'unknown',
    fallbackThinking = 'standard'
} = {}) {
    const stages = Array.isArray(result?.failedStages) ? result.failedStages : [];
    if (result?.success) {
        let failedDurationSum = 0;
        for (const st of stages) {
            failedDurationSum += Math.max(0, Number(st.elapsedMs) || 0);
            await recordAiCallLog(env, {
                task,
                user,
                result: {
                    success: false,
                    model: st.model,
                    provider: st.provider,
                    thinkingLevel: st.thinkingLevel || fallbackThinking,
                    error: st.error
                },
                timestamp: st.endedAt || Date.now(),
                elapsedMs: st.elapsedMs || 0,
                cost: 0,
                question,
                systemInstruction,
                userPrompt,
                imagesCount,
                usedFallback: Boolean(st.isFallbackStage),
                router: !st.isFallbackStage ? router : null
            });
        }
        const winnerElapsed = Number(result.elapsedMs) > 0
            ? result.elapsedMs
            : Math.max(0, totalElapsedMs - failedDurationSum);
        await recordAiCallLog(env, {
            task,
            user,
            result,
            elapsedMs: winnerElapsed,
            cost,
            question,
            systemInstruction,
            userPrompt,
            imagesCount,
            speculativeRace: Boolean(result.speculativeRaceWon),
            router: stages.length === 0 ? router : null
        });
        return;
    }

    if (stages.length > 0) {
        for (let i = 0; i < stages.length; i++) {
            const st = stages[i];
            await recordAiCallLog(env, {
                task,
                user,
                result: {
                    success: false,
                    model: st.model,
                    provider: st.provider,
                    thinkingLevel: st.thinkingLevel || fallbackThinking,
                    error: st.error,
                    ...(i === stages.length - 1 && Array.isArray(result.failoverHistory) && result.failoverHistory.length
                        ? { failoverHistory: result.failoverHistory }
                        : {})
                },
                timestamp: st.endedAt || Date.now(),
                elapsedMs: st.elapsedMs || 0,
                cost: 0,
                question,
                systemInstruction,
                userPrompt,
                imagesCount,
                usedFallback: Boolean(st.isFallbackStage),
                router: i === 0 ? router : null
            });
        }
        return;
    }

    await recordAiCallLog(env, {
        task,
        user,
        result: {
            success: false,
            model: result?.model || fallbackModel,
            thinkingLevel: result?.thinkingLevel || fallbackThinking,
            error: result?.error,
            failoverHistory: result?.failoverHistory
        },
        elapsedMs: totalElapsedMs,
        cost: 0,
        question,
        systemInstruction,
        userPrompt,
        imagesCount,
        router
    });
}

async function loadActiveKeyPools(env) {
    const [geminiKeys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys] = await Promise.all([
        keyStore.getActive(env, 'gemini'),
        keyStore.getActive(env, 'deploy'),
        keyStore.getActive(env, 'intellavus'),
        keyStore.getActive(env, 'groq'),
        keyStore.getActive(env, 'openrouter'),
        keyStore.getActive(env, 'beeknoee'),
        keyStore.getActive(env, 'ifm')
    ]);
    const hasAnyKeys = Boolean(
        geminiKeys.length || deployKeys.length || intellavusKeys.length ||
        groqKeys.length || openrouterKeys.length || beeknoeeKeys.length || ifmKeys.length
    );
    return { geminiKeys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys, hasAnyKeys };
}

function parseStaffDirectModel(body, config, isStaff) {
    const raw = body?.directModel;
    if (raw === undefined || raw === null || raw === '') return null;
    if (!isStaff) {
        throw new HttpError(403, 'Chỉ Admin và CTV mới được chọn trực tiếp mô hình.');
    }
    const obj = (raw && typeof raw === 'object') ? raw : { id: String(raw) };
    const modelId = String(obj.id || obj.model || '').trim();
    if (!isSafeModelName(modelId)) {
        throw new HttpError(400, 'Tên mô hình chọn trực tiếp không hợp lệ.');
    }
    const rawProv = String(obj.provider || body?.directModelProvider || '').toLowerCase().trim();
    const provider = ALL_PROVIDERS.includes(rawProv)
        ? rawProv
        : getModelProvider(modelId, config?.customGeminiModels);
    const thinkingLevel = resolveThinkingLevel(
        body?.thinkingLevel ?? body?.thinkingBudget ?? obj.thinkingLevel ?? 'high',
        modelId,
        config?.customGeminiModels
    );
    return { model: modelId, provider, thinkingLevel };
}

export async function handleSolve(request, env, ctx, user) {
    const solveStartMs = Date.now();
    const { roles, identity } = user;
    const isStaff = Boolean(roles.isAdmin || roles.isSuperAdmin || roles.isContributor);
    const privileged = Boolean(roles.isUncapped || isStaff);
    const body = await readJson(request);
    let input;
    let currentTask = (body?.profile === 'attendance' || body?.profile === 'dailyQuiz' || body?.isQuiz === true) ? 'attendance' : 'solve';
    let resolved = null;
    let routedThinkingDefault = 'low';
    let systemInstruction = '';
    let userPrompt = typeof body?.question === 'string' ? body.question : '';
    let keys = [];

    try {
        input = validateSolveBody(body, identity.uid);
        currentTask = input.isAttendance ? 'attendance' : 'solve';
        const hasImages = input.images.length > 0;

        // Chống gửi trùng (5s) — trạng thái nằm trong DO nên đúng với mọi isolate.
        const fingerprint = (await sha256Hex(input.question.slice(0, 200))).slice(0, 16);
        const dup = await callCoordinator(env, 'dedupe', { key: `${identity.uid}:${fingerprint}`, ttlMs: 5000 }).catch(() => ({ duplicate: false }));
        if (dup.duplicate) throw new HttpError(429, 'Yêu cầu trùng lặp. Vui lòng đợi vài giây.');

        const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('x-real-ip') || '';
        const hdUser = safeText(body.hoidap247User || body.hd247User || '', 100);

        const config = await getConfig(env).catch(() => ({}));
        const quotas = getPlanQuotas(config);
        const isProPreCheck = isEffectivePro(user.profile, user.roles);
        const directSelection = parseStaffDirectModel(body, config, isStaff);

        resolved = resolveModelFromConfig(input.profile, isProPreCheck, config.aiModelConfig, config.customGeminiModels);
        let primaryThinking = directSelection ? directSelection.thinkingLevel : resolved.primaryThinking;
        if (!directSelection && (isProPreCheck || privileged) && (body.thinkingLevel !== undefined || body.thinkingBudget !== undefined)) {
            primaryThinking = resolveThinkingLevel(body.thinkingLevel ?? body.thinkingBudget, resolved.primaryModel, config.customGeminiModels);
        }
        routedThinkingDefault = primaryThinking;

        const { isPro, usage: userUsage, usageBar: preUsageBar } = await enforceQuota(env, user, {
            profile: input.profile,
            model: directSelection ? directSelection.model : resolved.primaryModel,
            thinkingLevel: primaryThinking,
            isAttendance: input.isAttendance,
            quotas,
            hdUser,
            ip: clientIp
        });

        const builtPrompts = buildSolvePrompts({
            question: input.question, subject: input.subject, grade: input.grade, customPrompt: input.customPrompt,
            hasImages, isAttendance: input.isAttendance, prompts: resolvePrompts(config)
        });
        systemInstruction = builtPrompts.systemInstruction;
        userPrompt = builtPrompts.userPrompt;

        const keyPools = await loadActiveKeyPools(env);
        keys = keyPools.geminiKeys;
        const { deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys } = keyPools;
        if (!keyPools.hasAnyKeys) {
            throw new HttpError(503, privileged
                ? '[Admin/CTV Chi Tiết] Chưa cấu hình API Key nào! Thêm API Key trong Dashboard Admin → Cấu hình API Keys.'
                : GENERIC_ERROR);
        }

        const limitsTable = getModelLimits(config);
        const gatewayUrl = getAiGatewayUrl(env, config);
        const baselineProfile = input.profile === 'auto' ? (isPro ? 'proStandard' : 'freeStandard') : input.profile;

        let activeModels;
        if (directSelection) {
            const directFailovers = buildFailoverChain(
                directSelection.model,
                resolved.primaryModel,
                config.aiModelConfig,
                directSelection.thinkingLevel,
                resolved.primaryThinking,
                config.customGeminiModels
            );
            activeModels = [
                { model: directSelection.model, provider: directSelection.provider, thinkingLevel: directSelection.thinkingLevel },
                ...directFailovers.map(c => ({ model: c.model, provider: c.provider, thinkingLevel: c.thinkingLevel }))
            ];
        } else {
            const poolEntries = Array.isArray(resolved.poolOrder) && resolved.poolOrder.length
                ? resolved.poolOrder.map((entry, idx) => ({
                    model: entry.model,
                    provider: entry.provider,
                    thinkingLevel: idx === 0 ? primaryThinking : entry.thinkingLevel
                }))
                : [{ model: resolved.primaryModel, provider: resolved.primaryProvider, thinkingLevel: primaryThinking }];
            const primaryEntry = poolEntries[0];
            const baseFailovers = buildFailoverChain(
                primaryEntry.model,
                resolved.secondaryModel,
                config.aiModelConfig,
                primaryEntry.thinkingLevel,
                resolved.secondaryThinking,
                config.customGeminiModels,
                poolEntries.slice(1)
            );
            activeModels = [
                primaryEntry,
                ...baseFailovers.map(c => ({ model: c.model, provider: c.provider, thinkingLevel: c.thinkingLevel }))
            ];
        }

        let routedProfile = baselineProfile;
        let allowedCandidates = [];
        let routerLogMeta = null;

        const prepareExecutionOptions = async (emitEvent = null) => {
            if (directSelection) {
                if (emitEvent) {
                    const directMeta = getModelDisplayMeta(directSelection.model, directSelection.provider, config.customGeminiModels);
                    await emitEvent({
                        type: 'router',
                        tier: 'direct',
                        model: directSelection.model,
                        modelName: directMeta.name,
                        modelProvider: directMeta.provider,
                        modelProviderLabel: directMeta.providerLabel,
                        modelBrand: directMeta.brand,
                        message: `🎯 Model chỉ định: ${directMeta.name} (${directMeta.providerLabel})`
                    });
                }
                return {
                    models: activeModels,
                    keys,
                    deployKeys,
                    intellavusKeys,
                    groqKeys,
                    openrouterKeys,
                    beeknoeeKeys,
                    ifmKeys,
                    limitsTable,
                    profile: routedProfile,
                    systemInstruction,
                    userPrompt,
                    images: input.images,
                    gatewayUrl,
                    privileged,
                    isAttendance: input.isAttendance
                };
            }

            const autoRouterCfg = getAutoRouterConfig(config);
            const gate = isAutoRouterPermittedForUser({
                config: autoRouterCfg,
                isPro,
                privileged,
                profile: input.profile,
                isAttendance: input.isAttendance
            });

            if (gate.eligible && keys.length > 0) {
                allowedCandidates = buildAllowedCandidates({
                    isPro,
                    isUncapped: privileged,
                    aiModelConfig: config.aiModelConfig,
                    customGeminiModels: config.customGeminiModels,
                    quotas,
                    usage: userUsage,
                    usageBar: preUsageBar,
                    hasGeometry: false
                });

                if (allowedCandidates.length >= 2) {
                    const defaultCandidate = allowedCandidates.find(c => c.tierKey === baselineProfile)
                        || allowedCandidates.find(c => c.model === resolved.primaryModel)
                        || allowedCandidates[0];

                    if (emitEvent) {
                        await emitEvent({ type: 'router_start', message: '🧠 Auto AI đang đánh giá độ khó câu hỏi...' });
                    }

                    const decision = await routeWithDecisionModel(env, {
                        question: input.question,
                        subject: input.subject,
                        grade: input.grade,
                        images: input.images,
                        candidates: allowedCandidates,
                        defaultCandidate,
                        autoRouterCfg: gate.config,
                        keys,
                        modelLimits: limitsTable,
                        gatewayUrl
                    });

                    if (decision?.usage?.hasTokenUsage) {
                        callCoordinator(env, 'recordTokens', {
                            model: decision.decisionModel || 'gemini-decision-2',
                            task: 'autoRouter',
                            tokens: decision.usage
                        }).catch(() => { });
                    }

                    if (decision.routed && decision.selectedCandidate) {
                        const chosen = decision.selectedCandidate;
                        routedProfile = chosen.tierKey;

                        // Bốc ngẫu nhiên theo trọng số từ dàn pool của bậc đã chọn
                        const tierResolved = resolveModelFromConfig(chosen.tierKey, isPro, config.aiModelConfig, config.customGeminiModels);
                        let tierOrder = Array.isArray(tierResolved.poolOrder) && tierResolved.poolOrder.length
                            ? tierResolved.poolOrder
                            : [{ model: chosen.model, provider: chosen.provider, thinkingLevel: chosen.thinkingLevel }];

                        if (!privileged && preUsageBar && !preUsageBar.isUnlimited && Number(preUsageBar.remainingPoints) >= 0) {
                            const affordable = tierOrder.filter(slot => {
                                const c = computeModelCreditCost({
                                    model: slot.model,
                                    thinkingLevel: slot.thinkingLevel,
                                    profile: chosen.tierKey,
                                    quotas,
                                    hasGeometry: false
                                });
                                return c.totalCost <= preUsageBar.remainingPoints;
                            });
                            if (affordable.length > 0) tierOrder = affordable;
                        }

                        const chosenPrimary = tierOrder[0] || {
                            model: chosen.model,
                            provider: chosen.provider,
                            thinkingLevel: chosen.thinkingLevel
                        };
                        routedThinkingDefault = chosenPrimary.thinkingLevel;

                        const chosenFailovers = buildFailoverChain(
                            chosenPrimary.model,
                            tierResolved.secondaryModel || chosen.secondaryModel,
                            config.aiModelConfig,
                            chosenPrimary.thinkingLevel,
                            tierResolved.secondaryThinking || chosen.secondaryThinking,
                            config.customGeminiModels,
                            tierOrder.slice(1)
                        );
                        const seen = new Set([chosenPrimary.model.toLowerCase()]);
                        activeModels = [{
                            model: chosenPrimary.model,
                            provider: chosenPrimary.provider,
                            thinkingLevel: chosenPrimary.thinkingLevel
                        }];
                        for (const f of chosenFailovers) {
                            const fKey = f.model.toLowerCase();
                            if (!seen.has(fKey)) {
                                seen.add(fKey);
                                activeModels.push({ model: f.model, provider: f.provider, thinkingLevel: f.thinkingLevel });
                            }
                        }
                        for (const cand of allowedCandidates) {
                            const cKey = cand.model.toLowerCase();
                            if (!seen.has(cKey)) {
                                seen.add(cKey);
                                activeModels.push({ model: cand.model, provider: cand.provider, thinkingLevel: cand.thinkingLevel });
                            }
                        }

                        routerLogMeta = {
                            used: true,
                            decisionModel: decision.decisionModel,
                            selectedTier: chosen.tierKey,
                            selectedModel: chosenPrimary.model,
                            selectedProvider: chosenPrimary.provider,
                            confidence: decision.confidence,
                            deepScore: decision.deepScore,
                            visualScore: decision.visualScore,
                            rubricScore: decision.rubricScore,
                            rubricConfidence: decision.rubricConfidence,
                            codeScore: decision.codeScore,
                            precisionScore: decision.precisionScore,
                            decisionEntropy: decision.decisionEntropy,
                            calibrationMode: decision.calibrationMode,
                            calibrationApplied: Boolean(decision.calibrationApplied),
                            fusedDifficulty: decision.fusedDifficulty,
                            reason: decision.reason,
                            latencyMs: decision.latencyMs,
                            fallbackReason: null
                        };

                        if (emitEvent) {
                            const tierLabels = {
                                freeStandard: 'AI Standard',
                                freeAdvanced: 'AI Pro',
                                proStandard: 'AI Reasoning Standard',
                                proAdvanced: 'AI Reasoning Pro',
                                proReasoning: 'AI Reasoning Ultra'
                            };
                            const routedMeta = isStaff
                                ? getModelDisplayMeta(chosenPrimary.model, chosenPrimary.provider, config.customGeminiModels)
                                : null;
                            await emitEvent({
                                type: 'router',
                                tier: chosen.tierKey,
                                confidence: decision.confidence,
                                latencyMs: decision.latencyMs,
                                ...(isStaff ? {
                                    model: chosenPrimary.model,
                                    modelName: routedMeta.name,
                                    modelProvider: routedMeta.provider,
                                    modelProviderLabel: routedMeta.providerLabel,
                                    modelBrand: routedMeta.brand
                                } : {}),
                                message: `🧠 Auto chọn mức: ${tierLabels[chosen.tierKey] || 'Tối ưu'}`
                            });
                        }
                    } else {
                        routerLogMeta = {
                            used: false,
                            decisionModel: 'gemini-decision-2',
                            selectedTier: baselineProfile,
                            selectedModel: resolved.primaryModel,
                            confidence: null,
                            latencyMs: decision.latencyMs || 0,
                            fallbackReason: decision.fallbackReason || 'fail_open'
                        };
                    }
                } else {
                    routerLogMeta = {
                        used: false,
                        decisionModel: 'gemini-decision-2',
                        selectedTier: allowedCandidates[0]?.tierKey || baselineProfile,
                        selectedModel: allowedCandidates[0]?.model || resolved.primaryModel,
                        confidence: null,
                        latencyMs: 0,
                        fallbackReason: 'insufficient_candidates'
                    };
                }
            }

            if (hasImages && Array.isArray(activeModels) && activeModels.length > 1) {
                const visionModels = [];
                const textOnlyModels = [];
                for (const m of activeModels) {
                    const spec = getAnyModelSpec(m?.model);
                    if (spec?.multimodal === false) textOnlyModels.push(m);
                    else visionModels.push(m);
                }
                if (visionModels.length && textOnlyModels.length) {
                    activeModels = [...visionModels, ...textOnlyModels];
                }
            }

            return {
                models: activeModels,
                keys,
                deployKeys,
                intellavusKeys,
                groqKeys,
                openrouterKeys,
                beeknoeeKeys,
                ifmKeys,
                limitsTable,
                profile: routedProfile,
                systemInstruction,
                userPrompt,
                images: input.images,
                gatewayUrl,
                privileged,
                isAttendance: input.isAttendance
            };
        };

        const resolveWinningProfile = result => {
            const actualModel = result?.model || activeModels[0]?.model || resolved.primaryModel;
            const actualThinking = result?.thinkingLevel || routedThinkingDefault;
            if (!routerLogMeta?.used && input.profile !== 'auto') {
                return input.profile;
            }
            if (actualModel === (activeModels[0]?.model || resolved.primaryModel)) {
                return routedProfile;
            }
            const matched = allowedCandidates.find(c => c.model === actualModel && c.thinkingLevel === actualThinking)
                || allowedCandidates.find(c => c.model === actualModel);
            if (matched) return matched.tierKey;
            return isPro ? 'proStandard' : 'freeStandard';
        };

        const finalize = async result => {
            const triggerInfo = extractAndStripGeometryTrigger(result.answer);
            const answer = formatAnswer(triggerInfo.text, input.isAttendance);
            const hasGeometryTrigger = !input.isAttendance && triggerInfo.hasGeometryTrigger;
            const winningProfile = resolveWinningProfile(result);
            const isReasoning = REASONING_PROFILES.includes(winningProfile);
            const isAdvanced = ADVANCED_PROFILES.includes(winningProfile);
            const effectiveThinking = result.thinkingLevel || routedThinkingDefault;

            await incrementUsage(env, identity.uid, {
                attendance: input.isAttendance,
                reasoning: isReasoning,
                advanced: isAdvanced,
                profile: winningProfile,
                model: result.model,
                thinkingLevel: effectiveThinking,
                quotas,
                hdUser,
                ip: clientIp,
                isPro
            }).catch(error => console.error('[Usage] Không ghi được usage:', error?.message || error));
            const updatedUsage = (isPro || roles.isUncapped)
                ? await getUsage(env, identity.uid).catch(() => null)
                : await getSharedUsage(env, { uid: identity.uid, hdUser, ip: clientIp }).catch(() => null);
            const usageBar = updatedUsage ? buildUsageBarSummary(updatedUsage, quotas, isPro, roles.isUncapped, user.profile) : undefined;
            const solveToken = await sealPayload(env, { uid: identity.uid, qid: String(body.questionId || '').slice(0, 200), model: result.model, profile: winningProfile, ts: Date.now() }).catch(() => undefined);
            const costInfo = input.isAttendance
                ? { totalCost: 0 }
                : computeModelCreditCost({
                    model: result.model,
                    thinkingLevel: effectiveThinking,
                    profile: winningProfile,
                    quotas,
                    hasGeometry: hasGeometryTrigger
                });
            await recordAiRunLogs(env, {
                task: currentTask,
                user,
                result,
                totalElapsedMs: Date.now() - solveStartMs,
                cost: costInfo.totalCost,
                question: input.question,
                systemInstruction,
                userPrompt,
                imagesCount: input.images.length,
                router: routerLogMeta
            });
            const isSwitchedFlag = !input.isAttendance && Boolean(userUsage?.switchedAccount || updatedUsage?.switchedAccount);
            const solvedMeta = isStaff
                ? getModelDisplayMeta(result.model, result.provider, config.customGeminiModels)
                : null;
            return {
                success: true, answer, solveToken,
                hasGeometryTrigger,
                usageBar,
                switchedAccount: isSwitchedFlag,
                sharedQuotaNotice: isSwitchedFlag ? {
                    switchedAccount: true,
                    message: 'Hệ thống phát hiện hành vi bất thường liên quan đến hạn mức sử dụng miễn phí. Hạn mức hôm nay của bạn đang được áp dụng giới hạn an toàn.'
                } : null,
                ...(isStaff ? {
                    model: result.model,
                    modelName: solvedMeta.name,
                    modelProvider: solvedMeta.provider,
                    modelProviderLabel: solvedMeta.providerLabel,
                    modelBrand: solvedMeta.brand,
                    usedFallback: result.usedFallback
                } : {}),
                isPro, isAttendance: input.isAttendance
            };
        };

            const wantsStream = body.stream === true || (request.headers.get('Accept') || '').includes('text/event-stream');
            if (!wantsStream) {
                const options = await prepareExecutionOptions(null);
                const primaryForError = activeModels[0]?.model || resolved.primaryModel;
                const result = await runAi(env, { ...options, stream: false });
                if (!result.success) {
                    await recordAiRunLogs(env, {
                        task: currentTask,
                        user,
                        result,
                        totalElapsedMs: Date.now() - solveStartMs,
                        cost: 0,
                        question: input.question,
                        systemInstruction,
                        userPrompt,
                        imagesCount: input.images.length,
                        router: routerLogMeta,
                        fallbackModel: primaryForError,
                        fallbackThinking: routedThinkingDefault
                    });
                    return jsonResponse(request, failurePayload(result, privileged, primaryForError), 502);
                }
                return jsonResponse(request, await finalize(result));
            }

            // SSE: giữ kết nối bằng keep-alive để tránh timeout 524 khi mô hình suy nghĩ lâu.
            const { readable, writable } = new TransformStream();
            const writer = writable.getWriter();
            const encoder = new TextEncoder();
            const emit = payload => writer.write(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)).catch(() => { });
            const run = async () => {
                const keepAlive = setInterval(() => writer.write(encoder.encode(': keep-alive\n\n')).catch(() => { }), 2500);
                try {
                    await emit({ type: 'connected', message: 'Đã kết nối AI Gateway Streaming' });
                    const options = await prepareExecutionOptions(emit);
                    const primaryForError = activeModels[0]?.model || resolved.primaryModel;
                    const result = await runAi(env, { ...options, stream: true, onChunk: emit });
                    if (!result.success) {
                        await recordAiRunLogs(env, {
                            task: currentTask,
                            user,
                            result,
                            totalElapsedMs: Date.now() - solveStartMs,
                            cost: 0,
                            question: input.question,
                            systemInstruction,
                            userPrompt,
                            imagesCount: input.images.length,
                            router: routerLogMeta,
                            fallbackModel: primaryForError,
                            fallbackThinking: routedThinkingDefault
                        });
                        await emit({ type: 'error', success: false, status: result.status || 502, ...failurePayload(result, privileged, primaryForError) });
                    } else {
                        await emit({ type: 'done', ...(await finalize(result)) });
                    }
                } catch (error) {
                    console.error('[Stream Handler Error]', error);
                    await recordAiCallLog(env, {
                        task: currentTask,
                        user,
                        result: { success: false, model: activeModels[0]?.model || resolved.primaryModel, thinkingLevel: routedThinkingDefault, error: error.message },
                        elapsedMs: Date.now() - solveStartMs,
                        cost: 0,
                        question: input.question,
                        systemInstruction,
                        userPrompt,
                        imagesCount: input.images.length,
                        router: routerLogMeta
                    });
                    await emit({ type: 'error', success: false, error: privileged ? error.message : GENERIC_ERROR });
                } finally {
                    clearInterval(keepAlive);
                    await writer.close().catch(() => { });
                }
            };
            ctx.waitUntil(run());
            return new Response(readable, {
                status: 200,
                headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', ...getCorsHeaders(request) }
            });
        } catch (preErr) {
            const logPromise = recordAiCallLog(env, {
                task: currentTask,
                user,
                result: {
                    success: false,
                    model: resolved?.primaryModel || String(body?.profile || 'unknown'),
                    thinkingLevel: routedThinkingDefault,
                    error: preErr?.message || String(preErr)
                },
                elapsedMs: Date.now() - solveStartMs,
                cost: 0,
                question: typeof body?.question === 'string' ? body.question : '',
                systemInstruction,
                userPrompt,
                imagesCount: Array.isArray(body?.images) ? body.images.length : 0
            }).catch(() => { });
            if (ctx?.waitUntil) ctx.waitUntil(logPromise);
            throw preErr;
        }
    }

/**
 * Phòng thử nghiệm Labs AI (Mục 6 trong Admin Panel):
 * Cho phép Admin / CTV chạy thử bất kỳ mô hình (Google AI Studio, Deploy Models, Custom Studio hoặc model thử nghiệm mới),
 * tùy chỉnh sâu System Prompt, Thinking Level, Temperature, Top-P, Max Tokens, JSON Mode, Multimodal Ảnh & SSE Streaming.
 */
export async function handleAiLabRun(request, env, ctx, user) {
    const startMs = Date.now();
    const body = await readJson(request);

    const rawModel = typeof body?.model === 'string' ? body.model.trim() : '';
    if (!rawModel || !isSafeModelName(rawModel)) {
        throw new HttpError(400, 'Tên mô hình thử nghiệm không hợp lệ (chỉ dùng chữ cái, số, dấu gạch ngang, chấm, gạch dưới hoặc org/model).');
    }

    const userPrompt = typeof body?.userPrompt === 'string'
        ? body.userPrompt
        : (typeof body?.question === 'string' ? body.question : '');
    const systemInstruction = typeof body?.systemInstruction === 'string' ? body.systemInstruction : '';
    if (userPrompt.length > 60_000) throw new HttpError(400, 'User Prompt vượt quá giới hạn 60,000 ký tự.');
    if (systemInstruction.length > 40_000) throw new HttpError(400, 'System Prompt vượt quá giới hạn 40,000 ký tự.');

    const rawImages = Array.isArray(body?.images) ? body.images : [];
    if (rawImages.length > 4) throw new HttpError(400, 'Labs AI hỗ trợ tối đa 4 ảnh mỗi lượt thử.');
    const images = [];
    for (const img of rawImages) {
        if (!img || typeof img.data !== 'string' || img.data.length < 20) continue;
        if (img.data.length > MAX_IMAGE_DATA_LENGTH) {
            throw new HttpError(400, 'Ảnh đính kèm vượt quá kích thước cho phép.');
        }
        images.push({
            mimeType: typeof img.mimeType === 'string' && img.mimeType.startsWith('image/') ? img.mimeType : 'image/jpeg',
            data: img.data
        });
    }

    if (!userPrompt.trim() && !images.length) {
        throw new HttpError(400, 'Vui lòng nhập nội dung câu hỏi/prompt hoặc đính kèm ít nhất 1 hình ảnh.');
    }

    const config = await getConfig(env).catch(() => ({}));
    const customGeminiModels = Array.isArray(config.customGeminiModels) ? config.customGeminiModels : [];
    const limitsTable = getModelLimits(config);

    const providerOverrideRaw = String(body?.providerOverride || body?.provider || 'auto').trim().toLowerCase();
    const isCustomListed = customGeminiModels.some(m => (typeof m === 'string' ? m : m?.id)?.toLowerCase() === rawModel.toLowerCase());
    const detectedProv = getModelProvider(rawModel, customGeminiModels);
    const effectiveProvider = ALL_PROVIDERS.includes(providerOverrideRaw)
        ? providerOverrideRaw
        : (detectedProv !== 'gemini'
            ? detectedProv
            : ((rawModel.includes('/') && !isCustomListed) ? 'deploy' : 'gemini'));

    const rawThinking = String(body?.thinkingLevel || 'low').trim().toLowerCase();
    const validLevels = ['minimal', 'low', 'medium', 'high', 'xhigh'];
    const isKnownModel = Boolean(limitsTable[rawModel]);
    const resolvedThinking = isKnownModel
        ? resolveThinkingLevel(rawThinking, rawModel, customGeminiModels)
        : (validLevels.includes(rawThinking) ? rawThinking : 'low');

    const parseOptNum = (val, min, max, integer = false) => {
        if (val === undefined || val === null || val === '') return undefined;
        const n = Number(val);
        if (!Number.isFinite(n)) return undefined;
        const clamped = Math.min(max, Math.max(min, n));
        return integer ? Math.round(clamped) : clamped;
    };

    const temperature = parseOptNum(body?.temperature, 0, 2, false);
    const topP = parseOptNum(body?.topP, 0.05, 1, false);
    const maxOutputTokens = parseOptNum(body?.maxOutputTokens, 256, 65536, true);
    const responseFormatJson = body?.responseFormatJson === true;
    const allowFallback = body?.allowFallback === true;
    const stream = body?.stream !== false;
    const logToHistory = body?.logToHistory !== false;
    const timeoutMs = parseOptNum(body?.timeoutMs, 10_000, 200_000, true) || 150_000;

    const { geminiKeys: keys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys } = await loadActiveKeyPools(env);
    const poolCountMap = {
        gemini: keys.length,
        deploy: deployKeys.length,
        intellavus: intellavusKeys.length,
        groq: groqKeys.length,
        openrouter: openrouterKeys.length,
        beeknoee: beeknoeeKeys.length,
        ifm: ifmKeys.length
    };
    if (!poolCountMap[effectiveProvider] && !allowFallback) {
        throw new HttpError(503, `Chưa có ${PROVIDER_LABELS[effectiveProvider] || effectiveProvider} API Key nào hoạt động để thử nghiệm model ${rawModel}. Hãy thêm key ở Mục 1.`);
    }

    const models = [{ model: rawModel, thinkingLevel: resolvedThinking, provider: effectiveProvider }];
    if (allowFallback) {
        const fbModel = config.aiModelConfig?.fallback;
        const fbThinking = resolveThinkingLevel(
            config.aiModelConfig?.fallbackExtend ?? config.aiModelConfig?.fallbackThinking ?? 'low',
            fbModel,
            customGeminiModels
        );
        const chain = buildFailoverChain(rawModel, fbModel, config.aiModelConfig, resolvedThinking, fbThinking, customGeminiModels);
        for (const item of chain) {
            if (!models.some(m => m.model === item.model)) {
                models.push({ model: item.model, provider: item.provider, thinkingLevel: item.thinkingLevel });
            }
        }
    }

    const customLabDefaults = {
        deploy: { rpm: 60, rpd: 100000, type: 'deploy', provider: 'deploy' },
        intellavus: { rpm: 300, rpd: 100000, type: 'intellavus', provider: 'intellavus' },
        groq: { rpm: 30, rpd: 1000, type: 'groq', provider: 'groq' },
        openrouter: { rpm: 20, rpd: 50, type: 'openrouter', provider: 'openrouter' },
        beeknoee: { rpm: 30, rpd: 250, type: 'beeknoee', provider: 'beeknoee' },
        ifm: { rpm: 60, rpd: 10000, tpd: IFM_DEFAULT_TPD, type: 'ifm', provider: 'ifm' },
        gemini: { rpm: 15, rpd: 500, type: 'custom', provider: 'gemini' }
    };
    const effectiveLimits = {
        ...limitsTable,
        ...(limitsTable[rawModel] ? {} : {
            [rawModel]: customLabDefaults[effectiveProvider] || customLabDefaults.gemini
        })
    };

    const buildDonePayload = (result, ttftMs = null, thinkingMs = null) => {
        const totalElapsedMs = Math.max(1, Date.now() - startMs);
        const outTok = Number(result?.usage?.outputTokens || 0);
        const tokensPerSec = outTok > 0 ? Number((outTok / (totalElapsedMs / 1000)).toFixed(1)) : null;
        return {
            success: true,
            answer: result.answer || '',
            thoughts: result.thoughts || '',
            model: result.model || rawModel,
            requestedModel: rawModel,
            provider: result.provider || effectiveProvider,
            thinkingLevel: result.thinkingLevel || resolvedThinking,
            keyHash: result.keyHash || '',
            usage: result.usage || null,
            costUsd: Number(result.costUsd || 0),
            costVnd: Number(result.costVnd || 0),
            elapsedMs: totalElapsedMs,
            ttftMs,
            thinkingMs,
            tokensPerSec,
            usedFallback: Boolean(result.usedFallback),
            failoverHistory: result.failoverHistory || [],
            paramsUsed: {
                provider: effectiveProvider,
                thinkingLevel: resolvedThinking,
                temperature: temperature ?? null,
                topP: topP ?? null,
                maxOutputTokens: maxOutputTokens ?? null,
                responseFormatJson,
                allowFallback
            }
        };
    };

    const runOptions = {
        models,
        keys,
        deployKeys,
        intellavusKeys,
        groqKeys,
        openrouterKeys,
        beeknoeeKeys,
        ifmKeys,
        limitsTable: effectiveLimits,
        profile: 'aiLab',
        systemInstruction,
        userPrompt,
        images,
        customGeminiModels,
        temperature,
        topP,
        maxOutputTokens,
        responseFormatJson,
        includeThoughts: true,
        timeoutMs,
        gatewayUrl: getAiGatewayUrl(env, config),
        privileged: true
    };

    if (!stream) {
        const result = await runAi(env, { ...runOptions, stream: false });
        if (logToHistory) {
            await recordAiRunLogs(env, {
                task: 'aiLab',
                user,
                result,
                totalElapsedMs: Date.now() - startMs,
                cost: 0,
                question: userPrompt.slice(0, 300),
                systemInstruction,
                userPrompt,
                imagesCount: images.length,
                fallbackModel: rawModel,
                fallbackThinking: resolvedThinking
            });
        }
        if (!result.success) {
            return jsonResponse(request, {
                success: false,
                error: result.error || 'Lỗi chạy thử nghiệm Labs AI.',
                status: result.status || 502,
                model: rawModel,
                provider: effectiveProvider,
                elapsedMs: Date.now() - startMs,
                failoverHistory: result.failoverHistory || []
            }, result.status >= 400 && result.status < 600 ? result.status : 502);
        }
        return jsonResponse(request, buildDonePayload(result, null));
    }

    // SSE Realtime Streaming cho Labs AI (kèm TTFT & keep-alive)
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const emit = payload => writer.write(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)).catch(() => {});

    const run = async () => {
        const keepAlive = setInterval(() => writer.write(encoder.encode(': keep-alive\n\n')).catch(() => {}), 2500);
        let ttftMs = null;
        let firstThoughtAt = null;
        let lastThoughtAt = null;
        let firstChunkAt = null;
        try {
            await emit({
                type: 'connected',
                model: rawModel,
                provider: effectiveProvider,
                thinkingLevel: resolvedThinking
            });
            const result = await runAi(env, {
                ...runOptions,
                stream: true,
                onChunk: async chunk => {
                    const now = Date.now();
                    if (ttftMs === null && (chunk?.type === 'thought' || chunk?.type === 'chunk')) {
                        ttftMs = Math.max(1, now - startMs);
                        await emit({ type: 'ttft', ttftMs });
                    }
                    if (chunk?.type === 'thought') {
                        if (firstThoughtAt === null) firstThoughtAt = now;
                        lastThoughtAt = now;
                    } else if (chunk?.type === 'chunk') {
                        if (firstChunkAt === null) firstChunkAt = now;
                    }
                    await emit(chunk);
                }
            });
            if (logToHistory) {
                await recordAiRunLogs(env, {
                    task: 'aiLab',
                    user,
                    result,
                    totalElapsedMs: Date.now() - startMs,
                    cost: 0,
                    question: userPrompt.slice(0, 300),
                    systemInstruction,
                    userPrompt,
                    imagesCount: images.length,
                    fallbackModel: rawModel,
                    fallbackThinking: resolvedThinking
                });
            }
            if (!result.success) {
                await emit({
                    type: 'error',
                    success: false,
                    error: result.error || 'Lỗi chạy thử nghiệm Labs AI.',
                    status: result.status || 502,
                    model: rawModel,
                    provider: effectiveProvider,
                    elapsedMs: Date.now() - startMs,
                    failoverHistory: result.failoverHistory || []
                });
            } else {
                const thinkingEndAt = firstChunkAt || lastThoughtAt;
                const thinkingMs = (firstThoughtAt && thinkingEndAt) ? Math.max(1, thinkingEndAt - firstThoughtAt) : null;
                await emit({ type: 'done', ...buildDonePayload(result, ttftMs, thinkingMs) });
            }
        } catch (error) {
            if (logToHistory) {
                await recordAiCallLog(env, {
                    task: 'aiLab',
                    user,
                    result: { success: false, model: rawModel, provider: effectiveProvider, thinkingLevel: resolvedThinking, error: error?.message || String(error) },
                    elapsedMs: Date.now() - startMs,
                    cost: 0,
                    question: userPrompt.slice(0, 300),
                    systemInstruction,
                    userPrompt,
                    imagesCount: images.length
                });
            }
            await emit({
                type: 'error',
                success: false,
                error: error?.message || 'Lỗi không xác định trong Labs AI.',
                model: rawModel,
                provider: effectiveProvider,
                elapsedMs: Date.now() - startMs
            });
        } finally {
            clearInterval(keepAlive);
            await writer.close().catch(() => {});
        }
    };

    if (ctx?.waitUntil) ctx.waitUntil(run());
    else run();

    return new Response(readable, {
        status: 200,
        headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'X-Accel-Buffering': 'no',
            ...getCorsHeaders(request)
        }
    });
}

/**
 * Sinh văn bản một lần (dùng cho soạn thảo điều khoản). Tính RPM/RPD như mọi lời gọi khác.
 */
export async function generateText(env, { model, systemInstruction, userPrompt, profile = 'rewriteTerms', task = 'rewriteTerms', thinkingLevel = 'low', temperature, topP, maxOutputTokens, user = null }) {
        const rewriteStartMs = Date.now();
        const config = await getConfig(env).catch(() => ({}));
        const { geminiKeys: keys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys, hasAnyKeys } = await loadActiveKeyPools(env);
        if (!hasAnyKeys) throw new HttpError(503, 'Chưa cấu hình API Key nào trong hệ thống.');
        const resolvedThinking = resolveThinkingLevel(thinkingLevel, model, config.customGeminiModels);
        const fallbackModelId = config.aiModelConfig?.fallback;
        const fallbackThinking = resolveThinkingLevel(
            config.aiModelConfig?.fallbackExtend ?? config.aiModelConfig?.fallbackThinking ?? 'low',
            fallbackModelId,
            config.customGeminiModels
        );
        const failovers = buildFailoverChain(model, fallbackModelId, config.aiModelConfig, resolvedThinking, fallbackThinking, config.customGeminiModels);
        const models = [
            { model, provider: getModelProvider(model, config.customGeminiModels), thinkingLevel: resolvedThinking },
            ...failovers.map(c => ({ model: c.model, provider: c.provider, thinkingLevel: c.thinkingLevel }))
        ];

        try {
            const result = await runAi(env, {
                models, keys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys, limitsTable: getModelLimits(config), profile, systemInstruction, userPrompt, images: [],
                customGeminiModels: config.customGeminiModels, temperature, topP, maxOutputTokens,
                gatewayUrl: getAiGatewayUrl(env, config), privileged: true
            });
            await recordAiRunLogs(env, {
                task,
                user,
                result,
                totalElapsedMs: Date.now() - rewriteStartMs,
                cost: 0,
                question: userPrompt,
                systemInstruction,
                userPrompt,
                fallbackModel: model,
                fallbackThinking: resolvedThinking
            });
            if (!result.success) throw new HttpError(502, result.error || 'Lỗi gọi AI');
            return {
                content: result.answer.trim(),
                thoughts: result.thoughts || '',
                model: result.model,
                thinkingLevel: result.thinkingLevel || resolvedThinking,
                usage: result.usage || null
            };
        } catch (err) {
            await recordAiCallLog(env, {
                task,
                user,
                result: { success: false, model, thinkingLevel: resolvedThinking, error: err?.message || String(err) },
                elapsedMs: Date.now() - rewriteStartMs,
                cost: 0,
                question: userPrompt,
                systemInstruction,
                userPrompt
            });
            throw err;
        }
    }

    /**
     * Handler: POST /api/v2/ai/draw-geometry (và alias POST /api/draw-geometry)
     * Thực thi kiến trúc 7 tầng GeoAI Universal Geometry Engine v25.5.
     */
    export async function handleDrawGeometry(request, env, ctx, user) {
        const startMs = Date.now();
        const { roles, identity, profile: userDoc } = user;
        const privileged = Boolean(roles.isUncapped || roles.isAdmin || roles.isContributor);
        const body = await readJson(request);
        const question = typeof body?.question === 'string' ? body.question.trim() : '';
        const isSandboxTest = Boolean(body?.isSandboxTest && privileged);
        const isManualDraw = Boolean(body?.isManualDraw);
        const reqProfile = typeof body?.profile === 'string' && ALLOWED_PROFILES.has(body.profile) ? body.profile : 'freeStandard';

        if (!question || question.length < 5) {
            throw new HttpError(400, 'Đề bài hình học không hợp lệ hoặc quá ngắn.');
        }
        if (question.length > MAX_QUESTION_LENGTH) {
            throw new HttpError(400, `Đề bài quá dài (tối đa ${MAX_QUESTION_LENGTH} ký tự).`);
        }

        const config = await getConfig(env).catch(() => ({}));
        const quotas = getPlanQuotas(config);
        const geoCfg = resolveGeometryDrawConfig(config);
        const locks = config.featuresLock && typeof config.featuresLock === 'object' ? config.featuresLock : {};

        if (!isSandboxTest) {
            if (!geoCfg.enabled || locks.lockGeometryDraw) {
                throw new HttpError(403, 'Tính năng AI Vẽ Hình Tự Động (Beta) hiện đang tạm khóa.');
            }
        }

        const proActive = privileged || Boolean(
            userDoc?.isPro && (!userDoc?.proExpiresAt || new Date(userDoc.proExpiresAt).getTime() > Date.now())
        );

        let userTier = 'free';
        if (privileged) userTier = 'admin';
        else if (proActive && reqProfile === 'proReasoning') userTier = 'reasoning';
        else if (proActive) userTier = 'pro';
        if (isSandboxTest && typeof body?.testTier === 'string' && ['free', 'pro', 'reasoning', 'admin'].includes(body.testTier)) {
            userTier = body.testTier;
        }

        // Sandbox test trên Admin Panel có thể truyền override config tạm thời để test nhanh trước khi lưu
        const effectiveGeoCfg = (isSandboxTest && body?.overrideConfig && typeof body.overrideConfig === 'object')
            ? resolveGeometryDrawConfig({ geometryDrawConfig: { ...geoCfg, ...normalizeGeometryRawFields(body.overrideConfig) } })
            : geoCfg;

        let models = resolveGeometryModelChain(effectiveGeoCfg, userTier, config.customGeminiModels);
        if (isSandboxTest && typeof body?.testModel === 'string' && isSafeModelName(body.testModel.trim())) {
            const testModelId = body.testModel.trim();
            const testThink = resolveThinkingLevel(body?.testThinkingLevel || 'high', testModelId, config.customGeminiModels);
            models = [{ model: testModelId, thinkingLevel: testThink }, ...models.filter(m => m.model !== testModelId)];
        }

        const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('x-real-ip') || '';
        const hdUser = safeText(body.hoidap247User || body.hd247User || '', 100);

        try {
            if (!isSandboxTest) {
                if (geoCfg.allowedGroup === 'staff_only' && !privileged) {
                    throw new HttpError(403, 'Tính năng AI Vẽ Hình (Beta) hiện chỉ mở cho Admin & Cộng tác viên.');
                }
                if (geoCfg.allowedGroup === 'pro_only' && !proActive) {
                    throw new HttpError(403, 'Tính năng AI Vẽ Hình (Beta) hiện chỉ dành cho tài khoản PRO.');
                }
                // Kiểm tra hạn mức Usage Bar trước khi vẽ hình
                const primaryTestModel = models[0]?.model || '';
                const primaryTestThink = models[0]?.thinkingLevel || 'medium';
                await enforceQuota(env, user, {
                    profile: reqProfile,
                    model: primaryTestModel,
                    thinkingLevel: primaryTestThink,
                    isAttendance: false,
                    quotas,
                    hasGeometry: true,
                    hdUser,
                    ip: clientIp
                });
            }

            const useCompactPrompt = body?.promptVariant === 'compact' || effectiveGeoCfg.promptDensity === 'compact';
            const systemPrompt = useCompactPrompt
                ? COMPACT_SGK_PROMPT
                : (effectiveGeoCfg.customSystemPrompt || MASTER_ZERO_INTERPOLATION_PROMPT);

            const isReasoning = REASONING_PROFILES.includes(reqProfile);
            const isAdvanced = ADVANCED_PROFILES.includes(reqProfile);

            const recordGeometryUsage = async (chosenModel = models[0]?.model, chosenThinking = models[0]?.thinkingLevel || 'medium') => {
                if (isSandboxTest) return undefined;
                // Nếu vẽ hình thủ công (isManualDraw = true) thì tính đủ 2x Usage của câu hỏi đó.
                // Nếu vẽ hình tự động ngay sau bước giải câu hỏi (handleSolve đã cộng 1x Usage), cộng thêm phần chênh lệch (1x Usage nữa) để tổng câu hỏi đó tốn gấp đôi Usage (2x)!
                await incrementUsage(env, identity.uid, {
                    reasoning: isReasoning,
                    advanced: isAdvanced,
                    geometry: true,
                    geometryAddonOnly: !isManualDraw,
                    profile: reqProfile,
                    model: chosenModel,
                    thinkingLevel: chosenThinking,
                    quotas,
                    hdUser,
                    ip: clientIp,
                    isPro: proActive
                }).catch(err => console.error('[GeometryUsage] Không ghi được usage vẽ hình:', err?.message || err));
                const updatedUsage = (proActive || roles.isUncapped)
                    ? await getUsage(env, identity.uid).catch(() => null)
                    : await getSharedUsage(env, { uid: identity.uid, hdUser, ip: clientIp }).catch(() => null);
                return updatedUsage ? buildUsageBarSummary(updatedUsage, quotas, proActive, roles.isUncapped, user.profile) : undefined;
            };

            const { geminiKeys: keys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys, hasAnyKeys } = await loadActiveKeyPools(env);
            if (!hasAnyKeys) {
                if (effectiveGeoCfg.fallbackStrategy === 'full_heal') {
                    const localBp = compileVietnameseGeometryLocally(question, effectiveGeoCfg.decorationMode);
                    const clientCfg = projectGeometryConfigForClient({ geometryDrawConfig: effectiveGeoCfg });
                    const usageBar = await recordGeometryUsage();
                    const costInfo = computeModelCreditCost({ model: models[0]?.model, thinkingLevel: models[0]?.thinkingLevel, profile: reqProfile, quotas, hasGeometry: true });
                    await recordAiCallLog(env, {
                        task: 'geometry',
                        user,
                        result: { success: true, model: 'local-deterministic-v25.5', thinkingLevel: 'none', usedFallback: true },
                        elapsedMs: Date.now() - startMs,
                        cost: isSandboxTest ? 0 : (isManualDraw ? costInfo.totalCost : costInfo.extraGeometryCost),
                        question
                    });
                    return jsonResponse(request, {
                        success: true,
                        blueprint: localBp,
                        renderConfig: clientCfg.renderConfig,
                        insertPosition: clientCfg.insertPosition,
                        healNotes: localBp?.healNotes || [],
                        usedFallback: true,
                        usedLocalHealer: true,
                        usageBar,
                        usageCharged: isSandboxTest ? 0 : (isManualDraw ? costInfo.totalCost : costInfo.extraGeometryCost),
                        modelLabel: 'AI Vẽ Hình (Beta)',
                        ...(privileged ? {
                            model: 'local-deterministic-v25.5',
                            thoughts: localBp?.reasoning || '',
                            diagnostics: {
                                elapsedMs: Date.now() - startMs,
                                userTier,
                                promptDensity: effectiveGeoCfg.promptDensity,
                                decorationMode: effectiveGeoCfg.decorationMode,
                                modelChain: models.map(m => `${m.model}(${m.thinkingLevel})`),
                                fallbackReason: 'no_active_api_keys'
                            }
                        } : {})
                    });
                }
                throw new HttpError(503, privileged ? '[Admin/CTV Chi Tiết] Chưa cấu hình API Key nào!' : GENERIC_ERROR);
            }

            // Cho phép reasoning tối đa 200s trên mọi model (thay vì 24s trước đây)
            const perAttemptTimeoutMs = 200_000;
            const result = await runAi(env, {
                models,
                keys,
                deployKeys,
                intellavusKeys,
                groqKeys,
                openrouterKeys,
                beeknoeeKeys,
                ifmKeys,
                limitsTable: getModelLimits(config),
                customGeminiModels: config.customGeminiModels,
                profile: `geometryDraw_${userTier}`,
                systemInstruction: systemPrompt,
                userPrompt: question,
                images: [],
                gatewayUrl: getAiGatewayUrl(env, config),
                stream: false,
                privileged,
                responseFormatJson: true,
                temperature: effectiveGeoCfg.temperature,
                topP: effectiveGeoCfg.topP,
                maxOutputTokens: effectiveGeoCfg.maxOutputTokens,
                timeoutMs: perAttemptTimeoutMs,
                buildBody: ({ model, thinkingLevel }) => buildCleanPayloadForModel({
                    modelId: model,
                    systemPrompt,
                    problemText: question,
                    thinkingLevel,
                    temperature: effectiveGeoCfg.temperature,
                    topP: effectiveGeoCfg.topP,
                    maxOutputTokens: effectiveGeoCfg.maxOutputTokens
                })
            });

            let blueprint = null;
            let usedLocalHealer = false;
            let rawJsonRecovered = null;

            if (result.success && result.answer) {
                const rawJson = recoverJsonBlueprintFromText(result.answer);
                if (rawJson) {
                    rawJsonRecovered = {
                        r: rawJson.r || '',
                        l: Array.isArray(rawJson.l) ? rawJson.l : [],
                        c: Array.isArray(rawJson.c) ? rawJson.c : [],
                        s: Array.isArray(rawJson.s) ? rawJson.s : [],
                        h: Array.isArray(rawJson.h) ? rawJson.h : []
                    };
                    rawJson.rawThought = result.thoughts || '';
                    rawJson.sourceLabel = 'GeoAI Compiler v25.5';
                    blueprint = sanitizeAndHealBlueprint(rawJson, question, effectiveGeoCfg.decorationMode);
                }
            }

            if ((!blueprint || !Array.isArray(blueprint.commands) || blueprint.commands.length === 0) && effectiveGeoCfg.fallbackStrategy === 'full_heal') {
                blueprint = compileVietnameseGeometryLocally(question, effectiveGeoCfg.decorationMode);
                usedLocalHealer = true;
            }

            if (!blueprint || !Array.isArray(blueprint.commands) || blueprint.commands.length === 0) {
                const badGeoResult = result.success
                    ? {
                        success: false,
                        model: result.model || models[0]?.model,
                        thinkingLevel: result.thinkingLevel || models[0]?.thinkingLevel,
                        answer: result.answer || '',
                        thoughts: result.thoughts || '',
                        error: 'AI không sinh được cấu trúc hình học hợp lệ',
                        failedStages: [
                            ...(Array.isArray(result.failedStages) ? result.failedStages : []),
                            {
                                model: result.model || models[0]?.model,
                                thinkingLevel: result.thinkingLevel || models[0]?.thinkingLevel,
                                elapsedMs: result.elapsedMs || Math.max(0, Date.now() - startMs),
                                endedAt: Date.now(),
                                isFallbackStage: Boolean(result.usedFallback),
                                error: 'AI không sinh được cấu trúc hình học hợp lệ'
                            }
                        ]
                    }
                    : result;
                await recordAiRunLogs(env, {
                    task: 'geometry',
                    user,
                    result: badGeoResult,
                    totalElapsedMs: Date.now() - startMs,
                    cost: 0,
                    question,
                    systemInstruction: systemPrompt,
                    userPrompt: question,
                    fallbackModel: models[0]?.model,
                    fallbackThinking: models[0]?.thinkingLevel
                });
                const errPayload = failurePayload(result.success ? { error: 'AI không sinh được cấu trúc hình học hợp lệ.' } : result, privileged, models[0]?.model);
                return jsonResponse(request, errPayload, 502);
            }

            const finalModelUsed = usedLocalHealer ? 'local-healer-v25.5' : (result.model || models[0]?.model);
            const finalThinkingUsed = result.thinkingLevel || models[0]?.thinkingLevel || 'medium';
            const usageBar = await recordGeometryUsage(finalModelUsed, finalThinkingUsed);
            const costInfo = computeModelCreditCost({
                model: finalModelUsed,
                thinkingLevel: finalThinkingUsed,
                profile: reqProfile,
                quotas,
                hasGeometry: true
            });
            await recordAiRunLogs(env, {
                task: 'geometry',
                user,
                result: {
                    ...result,
                    success: true,
                    model: finalModelUsed,
                    thinkingLevel: finalThinkingUsed,
                    usage: usedLocalHealer ? null : (result.usage || null),
                    answer: result.answer || JSON.stringify(blueprint),
                    thoughts: blueprint.rawThought || result.thoughts || blueprint.reasoning || '',
                    usedFallback: Boolean(result.usedFallback || usedLocalHealer),
                    speculativeRaceWon: Boolean(result.speculativeRaceWon)
                },
                totalElapsedMs: Date.now() - startMs,
                cost: isSandboxTest ? 0 : (isManualDraw ? costInfo.totalCost : costInfo.extraGeometryCost),
                question,
                systemInstruction: systemPrompt,
                userPrompt: question,
                fallbackModel: models[0]?.model,
                fallbackThinking: models[0]?.thinkingLevel
            });
            const clientCfg = projectGeometryConfigForClient({ geometryDrawConfig: effectiveGeoCfg });
            const safeBlueprint = { ...blueprint };
            if (!privileged) {
                delete safeBlueprint.rawThought;
            }

            return jsonResponse(request, {
                success: true,
                blueprint: safeBlueprint,
                renderConfig: clientCfg.renderConfig,
                insertPosition: clientCfg.insertPosition,
                healNotes: safeBlueprint.healNotes || [],
                usedFallback: Boolean(result.usedFallback || usedLocalHealer),
                usedLocalHealer,
                usageBar,
                usageCharged: isSandboxTest ? 0 : (isManualDraw ? costInfo.totalCost : costInfo.extraGeometryCost),
                modelLabel: 'AI Vẽ Hình (Beta)',
                ...(privileged ? {
                    model: usedLocalHealer ? `${result.model || models[0]?.model} -> local-healer-v25.5` : result.model,
                    thoughts: blueprint.rawThought || result.thoughts || blueprint.reasoning || '',
                    diagnostics: {
                        elapsedMs: Date.now() - startMs,
                        userTier,
                        modelUsed: usedLocalHealer ? 'local-healer-v25.5' : (result.model || models[0]?.model),
                        promptDensity: effectiveGeoCfg.promptDensity,
                        decorationMode: effectiveGeoCfg.decorationMode,
                        modelChain: models.map(m => `${m.model}(${m.thinkingLevel})`),
                        rawBlueprint: rawJsonRecovered,
                        rawAnswerPreview: typeof result.answer === 'string' ? result.answer.slice(0, 1200) : '',
                        upstreamError: result.success ? null : (result.error || null)
                    }
                } : {})
            });
        } catch (error) {
            await recordAiCallLog(env, {
                task: 'geometry',
                user,
                result: {
                    success: false,
                    model: (Array.isArray(models) && models[0]?.model) || 'unknown',
                    thinkingLevel: (Array.isArray(models) && models[0]?.thinkingLevel) || 'standard',
                    error: error?.message || String(error)
                },
                elapsedMs: Date.now() - startMs,
                cost: 0,
                question
            });
            if (error instanceof HttpError) throw error;
            console.error('[AI Gateway DrawGeometry Error]', error);
            return jsonResponse(request, {
                error: privileged ? `[Admin/CTV Chi Tiết] ${error?.message || error}` : GENERIC_ERROR,
                ...(privileged ? { rawError: error?.message || String(error), stack: error?.stack, isPrivileged: true } : {})
            }, 500);
        }
    }
