// Unit tests cho nền tảng AI miễn phí Deploy Models (portal.deploy.com — $1/key)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    DEPLOY_DEFAULT_KEY_BUDGET_USD,
    DEPLOY_MODELS,
    INTELLAVUS_DEFAULT_KEY_BUDGET_USD,
    INTELLAVUS_MODELS,
    INTELLAVUS_MODEL_IDS,
    computeDeployCostUsd,
    computeIntellavusCostUsd,
    getModelProvider,
    getSupportedThinkingLevels,
    isDeployModel,
    isIntellavusModel,
    isSafeModelName,
    resolveDeployReasoningEffort,
    resolveIntellavusThinkingParams,
    resolveThinkingLevel
} from '../src/lib/models.js';
import { keyStore, normalizeKey } from '../src/key-store.js';
import { MetricsCoordinator } from '../src/metrics-coordinator.js';
import {
    buildDeployBody,
    buildGeminiBody,
    buildIntellavusBody,
    classifyDeployError,
    extractOpenAiUsageMetadata,
    handleAiLabRun,
    runAi
} from '../src/ai-gateway.js';
import { computeModelCreditCost } from '../src/lib/quota-service.js';

function createKvEnv() {
    const store = new Map([['secrets:gemini-keys:migrated:v2', '2026-01-01T00:00:00.000Z']]);
    return {
        store,
        KEY_ENCRYPTION_SECRET: '0123456789abcdef0123456789abcdef',
        EXTENSION_KV: {
            async get(k, type) {
                const val = store.get(k) ?? null;
                return type === 'json' && typeof val === 'string' ? JSON.parse(val) : val;
            },
            async put(k, v) { store.set(k, v); },
            async delete(k) { store.delete(k); }
        }
    };
}

function createMemoryDoState() {
    const map = new Map();
    return {
        map,
        blockConcurrencyWhile: async fn => fn(),
        storage: {
            async get(k) { return map.get(k); },
            async put(k, v) { map.set(k, structuredClone(v)); },
            async delete(keys) {
                for (const k of [].concat(keys)) map.delete(k);
            },
            async list({ prefix = '', reverse = false, limit = 1000 } = {}) {
                let entries = [...map.entries()].filter(([k]) => k.startsWith(prefix));
                entries.sort((a, b) => reverse ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
                return new Map(entries.slice(0, limit));
            }
        }
    };
}

async function rpc(coord, payload) {
    const res = await coord.fetch(new Request('https://metrics/rpc', {
        method: 'POST',
        body: JSON.stringify(payload)
    }));
    assert.equal(res.status, 200);
    return res.json();
}

test('Deploy Models: nhận diện model, giá chuẩn theo ảnh & ánh xạ reasoning_effort', () => {
    assert.equal(DEPLOY_DEFAULT_KEY_BUDGET_USD, 1.0);
    assert.equal(isSafeModelName('deepseek-ai/deepseek-v4.1-flash-1017'), true);
    assert.equal(isSafeModelName('zai-org/glm-5.3-flash'), true);
    assert.equal(isSafeModelName('bad//model'), false);
    assert.equal(isSafeModelName('../escape'), false);

    assert.equal(getModelProvider('deepseek-ai/deepseek-v4.1-flash-1017'), 'deploy');
    assert.equal(getModelProvider('zai-org/glm-5.3-flash'), 'deploy');
    assert.equal(getModelProvider('gemini-3.5-flash-lite'), 'gemini');
    assert.equal(isDeployModel('zai-org/glm-5.3-flash'), true);
    assert.equal(isDeployModel('gemini-3.6-flash'), false);

    // Giá chính xác theo ảnh portal.deploy.com
    assert.deepEqual(DEPLOY_MODELS['deepseek-ai/deepseek-v4.1-flash-1017'].pricing, {
        inputPer1M: 0.10,
        outputPer1M: 0.35,
        cachePer1M: 0.003
    });
    assert.deepEqual(DEPLOY_MODELS['zai-org/glm-5.3-flash'].pricing, {
        inputPer1M: 0.05,
        outputPer1M: 0.17,
        cachePer1M: 0.01
    });

    // Thinking levels & reasoning_effort
    assert.deepEqual(getSupportedThinkingLevels('deepseek-ai/deepseek-v4.1-flash-1017'), ['minimal', 'low', 'high', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('zai-org/glm-5.3-flash'), ['low', 'high', 'xhigh']);
    assert.equal(resolveThinkingLevel('minimal', 'zai-org/glm-5.3-flash'), 'low');
    assert.equal(resolveDeployReasoningEffort('minimal', 'deepseek-ai/deepseek-v4.1-flash-1017'), 'none');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'deepseek-ai/deepseek-v4.1-flash-1017'), 'max');
    assert.equal(resolveDeployReasoningEffort('high', 'zai-org/glm-5.3-flash'), 'high');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'zai-org/glm-5.3-flash'), 'max');

    // Credits mặc định cho Deploy models
    assert.equal(computeModelCreditCost({ model: 'deepseek-ai/deepseek-v4.1-flash-1017', thinkingLevel: 'high' }).baseCost, 15);
    assert.equal(computeModelCreditCost({ model: 'zai-org/glm-5.3-flash', thinkingLevel: 'low' }).baseCost, 5);
});

test('computeDeployCostUsd tính chính xác tiền Input / Output / Cache (không tính đúp cache)', () => {
    // DeepSeek-V4.1-Flash-1017: 1M total input (gồm 400k cache + 600k uncached) + 1M output
    // = 0.6 * 0.10 + 0.4 * 0.003 + 1.0 * 0.35 = 0.06 + 0.0012 + 0.35 = $0.4112
    const dsCost = computeDeployCostUsd('deepseek-ai/deepseek-v4.1-flash-1017', {
        inputTokens: 1_000_000,
        cachedTokens: 400_000,
        outputTokens: 1_000_000
    });
    assert.equal(dsCost, 0.4112);

    // Z.AI GLM-5.3-Flash: 2,000 input (gồm 1,000 cache + 1,000 uncached) + 1,000 output
    // = 0.001 * 0.05 + 0.001 * 0.01 + 0.001 * 0.17 = 0.00005 + 0.00001 + 0.00017 = $0.00023
    const glmCost = computeDeployCostUsd('zai-org/glm-5.3-flash', {
        inputTokens: 2_000,
        cachedTokens: 1_000,
        outputTokens: 1_000
    });
    assert.equal(glmCost, 0.00023);

    // Độ chính xác ngầm 14 chữ số thập phân: 1 cached token DeepSeek ($0.003/1M = $0.000000003) không bị làm tròn về 0
    const tinyCacheCost = computeDeployCostUsd('deepseek-ai/deepseek-v4.1-flash-1017', {
        inputTokens: 1,
        cachedTokens: 1,
        outputTokens: 0
    });
    assert.equal(tinyCacheCost, 0.000000003);
});

test('keyStore tách riêng kho Deploy (secrets:deploy-keys:v1), cộng dồn $1/key và chống trùng', async () => {
    const env = createKvEnv();
    assert.equal(normalizeKey('dep_live_abc1234567890', 'deploy'), 'dep_live_abc1234567890');
    assert.throws(() => normalizeKey('short', 'deploy'), /không hợp lệ/);
    assert.throws(() => normalizeKey('bad key with space', 'deploy'), /không hợp lệ/);

    const g1 = await keyStore.add(env, 'AIzaSyGeminiKeyIsolationTest_123456', { provider: 'gemini' });
    const d1 = await keyStore.add(env, 'dep_live_first_deploy_key_0001', { provider: 'deploy', label: 'Acc 1' });
    const d2 = await keyStore.add(env, 'dep_live_second_deploy_key_002', { provider: 'deploy', label: 'Acc 2' });

    assert.equal(d1.provider, 'deploy');
    assert.equal(d1.initialBudgetUsd, 1.0);
    assert.equal(d2.initialBudgetUsd, 1.0);

    // Chống trùng 409
    await assert.rejects(
        () => keyStore.add(env, 'dep_live_first_deploy_key_0001', { provider: 'deploy' }),
        err => err.status === 409
    );

    const deployList = await keyStore.list(env, 'deploy');
    const geminiList = await keyStore.list(env, 'gemini');
    assert.equal(deployList.length, 2);
    assert.equal(geminiList.length, 1);
    assert.equal(deployList.reduce((s, k) => s + k.initialBudgetUsd, 0), 2.0);

    // Cập nhật hạn mức số lẻ chính xác tới 14 chữ số thập phân (vd $0.99996 không bị làm tròn thành $1.00)
    const precise = await keyStore.updateMeta(env, d1.id, { initialBudgetUsd: 0.99996, label: 'Acc 1 Precise' }, 'deploy');
    assert.equal(precise.initialBudgetUsd, 0.99996);
    const precise14 = await keyStore.updateMeta(env, d1.id, { initialBudgetUsd: 0.99996123456789 }, 'deploy');
    assert.equal(precise14.initialBudgetUsd, 0.99996123456789);

    // Cập nhật hạn mức $5 cho key 1
    const updated = await keyStore.updateMeta(env, d1.id, { initialBudgetUsd: 5.0, label: 'Acc 1 Pro' }, 'deploy');
    assert.equal(updated.initialBudgetUsd, 5.0);
    assert.equal(updated.label, 'Acc 1 Pro');
    assert.equal(await keyStore.findProviderById(env, d1.id), 'deploy');
    assert.equal(await keyStore.findProviderById(env, g1.id), 'gemini');

    // Xóa tất cả Deploy không ảnh hưởng Gemini
    await keyStore.removeAll(env, 'deploy');
    assert.equal((await keyStore.list(env, 'deploy')).length, 0);
    assert.equal((await keyStore.list(env, 'gemini')).length, 1);
});

test('MetricsCoordinator: sổ cái tiền ($) Deploy tích lũy xuyên ngày, tự khóa khi hết $1 & không bị reset Gemini xóa', async () => {
    const coord = new MetricsCoordinator(createMemoryDoState());
    const keys = [
        { keyHash: 'depkey111111', initialBudgetUsd: 1.0 },
        { keyHash: 'depkey222222', initialBudgetUsd: 1.0 }
    ];

    // 1. Reserve chọn key 1 và trừ $0.99996 → key 1 tự đánh dấu exhausted!
    const r1 = await rpc(coord, { action: 'reserve', keys, model: 'zai-org/glm-5.3-flash', rpm: 60, provider: 'deploy' });
    assert.equal(r1.ok, true);
    assert.equal(r1.keyHash, 'depkey111111');

    await rpc(coord, {
        action: 'settle',
        keyHash: 'depkey111111',
        model: 'zai-org/glm-5.3-flash',
        profile: 'freeStandard',
        outcome: 'success',
        provider: 'deploy',
        costUsd: 0.99996,
        budgetUsd: 1.0,
        usage: { inputTokens: 10000, cachedTokens: 2000, outputTokens: 5000 }
    });

    // 2. Reserve tiếp theo phải bỏ qua key 1 (đã hết tiền) và chọn key 2!
    const r2 = await rpc(coord, { action: 'reserve', keys, model: 'deepseek-ai/deepseek-v4.1-flash-1017', rpm: 60, provider: 'deploy' });
    assert.equal(r2.ok, true);
    assert.equal(r2.keyHash, 'depkey222222');

    // 3. Key 2 gặp lỗi 405 out-of-balance → đánh dấu exhausted ($1.00)
    await rpc(coord, {
        action: 'settle',
        keyHash: 'depkey222222',
        model: 'deepseek-ai/deepseek-v4.1-flash-1017',
        profile: 'freeStandard',
        outcome: 'out-of-balance',
        provider: 'deploy',
        budgetUsd: 1.0
    });

    // 4. Cả 2 key đều hết tiền → reserve trả reason = 'balance'
    const r3 = await rpc(coord, { action: 'reserve', keys, model: 'zai-org/glm-5.3-flash', rpm: 60, provider: 'deploy' });
    assert.equal(r3.ok, false);
    assert.equal(r3.reason, 'balance');

    // 5. Reset Gemini KHÔNG được xóa sổ cái tiền Deploy!
    await rpc(coord, { action: 'reset', resetAll: true, provider: 'gemini' });
    const snap = await rpc(coord, { action: 'snapshot' });
    assert.equal(snap.deployLedger.depkey111111.exhausted, true);
    assert.equal(snap.deployLedger.depkey111111.spentUsd, 0.99996);
    assert.equal(snap.deployLedger.depkey222222.exhausted, true);
    assert.equal(snap.deployLedger.depkey222222.spentUsd, 1.0);

    // 6. Reset số dư key 2 về $0 → mở khóa và cho reserve lại ngay!
    await rpc(coord, { action: 'adjustDeployKeyLedger', keyHash: 'depkey222222', resetSpent: true, clearExhausted: true, budgetUsd: 1.0 });
    const r4 = await rpc(coord, { action: 'reserve', keys, model: 'zai-org/glm-5.3-flash', rpm: 60, provider: 'deploy' });
    assert.equal(r4.ok, true);
    assert.equal(r4.keyHash, 'depkey222222');
});

test('buildDeployBody, extractOpenAiUsageMetadata và classifyDeployError hoạt động chuẩn xác', () => {
    const body = buildDeployBody({
        model: 'deepseek-ai/deepseek-v4.1-flash-1017',
        systemInstruction: 'Bạn là trợ lý Toán',
        userPrompt: 'Giải phương trình x^2 = 4',
        images: [{ mimeType: 'image/png', data: 'a'.repeat(40) }],
        thinkingLevel: 'xhigh',
        stream: true,
        responseFormatJson: true
    });
    assert.equal(body.model, 'deepseek-ai/deepseek-v4.1-flash-1017');
    assert.equal(body.reasoning_effort, 'max');
    assert.equal(body.stream, true);
    assert.deepEqual(body.stream_options, { include_usage: true });
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.equal(body.messages[0].role, 'system');
    assert.equal(Array.isArray(body.messages[1].content), true);
    assert.equal(body.messages[1].content[1].type, 'image_url');

    const usage = extractOpenAiUsageMetadata({
        prompt_tokens: 1500,
        prompt_tokens_details: { cached_tokens: 500 },
        completion_tokens: 800,
        completion_tokens_details: { reasoning_tokens: 300 },
        total_tokens: 2300
    });
    assert.deepEqual(usage, {
        inputTokens: 1500,
        uncachedInputTokens: 1000,
        cachedTokens: 500,
        outputTokens: 800,
        candidatesTokens: 500,
        thoughtsTokens: 300,
        totalTokens: 2300,
        hasTokenUsage: true
    });

    assert.equal(classifyDeployError({ status: 405, message: 'Organization is currently paused' }), 'out-of-balance');
    assert.equal(classifyDeployError({ status: 402, message: 'Insufficient balance' }), 'out-of-balance');
    assert.equal(classifyDeployError({ status: 429, message: 'Too Many Requests' }), 'rpm');
    assert.equal(classifyDeployError({ status: 401, message: 'Invalid or expired token' }), 'invalid-key');
});

test('runAi xoay key Deploy khi key 1 gặp 405 hết tiền và tính đúng costUsd khi key 2 thành công', async () => {
    const coord = new MetricsCoordinator(createMemoryDoState());
    const env = {
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (urlOrReq, init) => coord.fetch(urlOrReq instanceof Request ? urlOrReq : new Request(urlOrReq, init))
            })
        }
    };
    const deployKeys = [
        { id: 'd1', provider: 'deploy', keyHash: 'deploykey001', key: 'dep_secret_key_0001', initialBudgetUsd: 1.0 },
        { id: 'd2', provider: 'deploy', keyHash: 'deploykey002', key: 'dep_secret_key_0002', initialBudgetUsd: 1.0 }
    ];

    const origFetch = globalThis.fetch;
    let callCount = 0;
    globalThis.fetch = async (url, init) => {
        callCount += 1;
        const auth = init?.headers?.Authorization || '';
        if (auth.includes('dep_secret_key_0001')) {
            return new Response(JSON.stringify({ detail: 'Organization is currently paused' }), {
                status: 405,
                headers: { 'Content-Type': 'application/json' }
            });
        }
        return new Response(JSON.stringify({
            choices: [{
                message: {
                    content: 'x = 2 hoặc x = -2',
                    reasoning_content: 'Lấy căn hai vế của x^2 = 4'
                },
                finish_reason: 'stop'
            }],
            usage: {
                prompt_tokens: 2000,
                prompt_tokens_details: { cached_tokens: 1000 },
                completion_tokens: 1000,
                completion_tokens_details: { reasoning_tokens: 200 },
                total_tokens: 3000
            }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    try {
        const res = await runAi(env, {
            models: [{ model: 'zai-org/glm-5.3-flash', thinkingLevel: 'high' }],
            keys: [],
            deployKeys,
            limitsTable: { 'zai-org/glm-5.3-flash': { rpm: 60, rpd: 100000, type: 'deploy', provider: 'deploy' } },
            profile: 'freeStandard',
            systemInstruction: 'Giải toán ngắn gọn',
            userPrompt: 'Giải x^2 = 4',
            images: [],
            stream: false,
            privileged: true
        });

        assert.equal(res.success, true);
        assert.equal(res.provider, 'deploy');
        assert.equal(res.keyHash, 'deploykey002');
        assert.equal(res.answer, 'x = 2 hoặc x = -2');
        assert.equal(res.thoughts, 'Lấy căn hai vế của x^2 = 4');
        assert.equal(res.costUsd, 0.00023);
        assert.equal(callCount, 2);

        // Key 1 đã bị đánh dấu hết tiền; Key 2 đã bị trừ đúng $0.00023
        const snap = await rpc(coord, { action: 'snapshot' });
        assert.equal(snap.deployLedger.deploykey001.exhausted, true);
        assert.equal(snap.deployLedger.deploykey001.spentUsd, 1.0);
        assert.equal(snap.deployLedger.deploykey002.exhausted, false);
        assert.equal(snap.deployLedger.deploykey002.spentUsd, 0.00023);
        assert.equal(snap.deployLedger.deploykey002.requests, 1);
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('runAi Deploy SSE stream đọc reasoning_content + content + usage và hỗ trợ failover chéo sang Gemini', async () => {
    const coord = new MetricsCoordinator(createMemoryDoState());
    const env = {
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (urlOrReq, init) => coord.fetch(urlOrReq instanceof Request ? urlOrReq : new Request(urlOrReq, init))
            })
        }
    };

    const ssePayload = [
        'data: {"choices":[{"delta":{"reasoning_content":"Bước 1: 2 + 2 = 4"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Kết quả là "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"4."},"finish_reason":"stop"}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":1000,"prompt_tokens_details":{"cached_tokens":500},"completion_tokens":1000,"total_tokens":2000}}\n\n',
        'data: [DONE]\n\n'
    ].join('');

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        if (String(url).includes('deploy.com')) {
            return new Response(new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(ssePayload));
                    controller.close();
                }
            }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Fallback Gemini OK' }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    try {
        const chunks = [];
        const res = await runAi(env, {
            models: [{ model: 'deepseek-ai/deepseek-v4.1-flash-1017', thinkingLevel: 'high' }],
            keys: [],
            deployKeys: [{ id: 'd1', provider: 'deploy', keyHash: 'depstream001', key: 'dep_stream_key_1234', initialBudgetUsd: 1.0 }],
            limitsTable: { 'deepseek-ai/deepseek-v4.1-flash-1017': { rpm: 60, rpd: 100000, type: 'deploy', provider: 'deploy' } },
            profile: 'freeStandard',
            systemInstruction: '',
            userPrompt: '2 + 2 = ?',
            images: [],
            stream: true,
            onChunk: async c => chunks.push(c),
            privileged: true
        });
        assert.equal(res.success, true);
        assert.equal(res.answer, 'Kết quả là 4.');
        assert.equal(res.thoughts, 'Bước 1: 2 + 2 = 4');
        // 500 uncached * $0.10/1M + 500 cached * $0.003/1M + 1000 out * $0.35/1M
        // = 0.00005 + 0.0000015 + 0.00035 = 0.0004015
        assert.equal(res.costUsd, 0.0004015);
        assert.ok(chunks.some(c => c.type === 'thought'));
        assert.ok(chunks.some(c => c.type === 'chunk'));

        // Cross-provider failover: model chính Deploy nhưng 0 Deploy keys → tự chuyển sang Gemini fallback!
        const cross = await runAi(env, {
            models: [
                { model: 'zai-org/glm-5.3-flash', thinkingLevel: 'low' },
                { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' }
            ],
            keys: [{ id: 'g1', provider: 'gemini', keyHash: 'gemfallback1', key: 'AIzaSyFallbackGeminiKey_1234567' }],
            deployKeys: [],
            limitsTable: {
                'zai-org/glm-5.3-flash': { rpm: 60, rpd: 100000, type: 'deploy', provider: 'deploy' },
                'gemini-3.5-flash-lite': { rpm: 15, rpd: 500, type: 'flash-lite' }
            },
            profile: 'freeStandard',
            systemInstruction: '',
            userPrompt: 'Test cross-provider',
            images: [],
            stream: false,
            privileged: true
        });
        assert.equal(cross.success, true);
        assert.equal(cross.model, 'gemini-3.5-flash-lite');
        assert.equal(cross.provider, 'gemini');
        assert.equal(cross.usedFallback, true);
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('Labs AI (handleAiLabRun): hỗ trợ model mới, includeThoughts, JSON Mode, hyperparameters, Deploy & Gemini', async () => {
    const gemBody = buildGeminiBody({
        model: 'gemini-4-pro-exp',
        systemInstruction: 'Chỉ trả JSON',
        userPrompt: '1+1=?',
        thinkingLevel: 'high',
        temperature: 0.25,
        topP: 0.85,
        maxOutputTokens: 2048,
        responseFormatJson: true,
        includeThoughts: true
    });
    assert.equal(gemBody.generationConfig.temperature, 0.25);
    assert.equal(gemBody.generationConfig.topP, 0.85);
    assert.equal(gemBody.generationConfig.maxOutputTokens, 2048);
    assert.equal(gemBody.generationConfig.responseMimeType, 'application/json');
    assert.equal(gemBody.generationConfig.thinkingConfig.includeThoughts, true);

    // Đảm bảo stream inline <think>...</think> cắt ranh giới chunk vẫn phát live thought & chunk riêng biệt
    const inlineSse = [
        'data: {"choices":[{"delta":{"content":"<thi"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"nk>Suy luận 1"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" + 1</th"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"ink>Đáp án là 2"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":20,"total_tokens":30}}\n\n',
        'data: [DONE]\n\n'
    ].join('');
    const coordStream = new MetricsCoordinator(createMemoryDoState());
    const envStream = {
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (urlOrReq, init) => coordStream.fetch(urlOrReq instanceof Request ? urlOrReq : new Request(urlOrReq, init))
            })
        }
    };
    const origFetchInline = globalThis.fetch;
    globalThis.fetch = async () => new Response(new ReadableStream({
        start(c) {
            c.enqueue(new TextEncoder().encode(inlineSse));
            c.close();
        }
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    try {
        const events = [];
        const streamRes = await runAi(envStream, {
            models: [{ model: 'zai-org/glm-5.3-flash', thinkingLevel: 'high' }],
            keys: [],
            deployKeys: [{ id: 'di', provider: 'deploy', keyHash: 'depinline001', key: 'dep_inline_key_0001', initialBudgetUsd: 1.0 }],
            limitsTable: { 'zai-org/glm-5.3-flash': { rpm: 60, rpd: 100000, type: 'deploy', provider: 'deploy' } },
            profile: 'aiLab',
            systemInstruction: '',
            userPrompt: '1+1?',
            images: [],
            stream: true,
            onChunk: async ev => events.push(ev),
            privileged: true
        });
        assert.equal(streamRes.success, true);
        assert.equal(streamRes.thoughts, 'Suy luận 1 + 1');
        assert.equal(streamRes.answer, 'Đáp án là 2');
        assert.equal(events.filter(e => e.type === 'thought').map(e => e.text).join(''), 'Suy luận 1 + 1');
        assert.equal(events.filter(e => e.type === 'chunk').map(e => e.text).join(''), 'Đáp án là 2');
    } finally {
        globalThis.fetch = origFetchInline;
    }

    const kvEnv = createKvEnv();
    const coord = new MetricsCoordinator(createMemoryDoState());
    const env = {
        ...kvEnv,
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (urlOrReq, init) => coord.fetch(urlOrReq instanceof Request ? urlOrReq : new Request(urlOrReq, init))
            })
        }
    };
    await keyStore.add(env, 'dep_live_labs_secret_key_00001', { provider: 'deploy', initialBudgetUsd: 0.99996 });

    const origFetch = globalThis.fetch;
    let capturedBody = null;
    globalThis.fetch = async (url, init) => {
        capturedBody = JSON.parse(init.body);
        return new Response(JSON.stringify({
            choices: [{
                message: {
                    content: '{"answer":4}',
                    reasoning_content: '2 + 2 = 4'
                },
                finish_reason: 'stop'
            }],
            usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    try {
        const req = new Request('https://worker.test/api/v2/admin/ai/labs/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'deepseek-ai/deepseek-v4.1-flash-1017',
                thinkingLevel: 'xhigh',
                temperature: 0.3,
                topP: 0.9,
                maxOutputTokens: 1024,
                responseFormatJson: true,
                systemInstruction: 'Trả JSON',
                userPrompt: '2+2=?',
                stream: false,
                logToHistory: true
            })
        });
        const adminUser = { identity: { uid: 'admin_1', email: 'admin@test.com' }, roles: { isSuperAdmin: true, isAdmin: true, isUncapped: true } };
        const res = await handleAiLabRun(req, env, null, adminUser);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.success, true);
        assert.equal(data.provider, 'deploy');
        assert.equal(data.answer, '{"answer":4}');
        assert.equal(data.thoughts, '2 + 2 = 4');
        assert.equal(capturedBody.temperature, 0.3);
        assert.equal(capturedBody.top_p, 0.9);
        assert.equal(capturedBody.max_tokens, 1024);
        assert.deepEqual(capturedBody.response_format, { type: 'json_object' });
        assert.equal(capturedBody.reasoning_effort, 'max');

        // Xác nhận log Mục 5 mang task = 'aiLab'
        const calls = await rpc(coord, { action: 'getCalls', limit: 10 });
        assert.equal(calls.calls[0].task, 'aiLab');
        assert.equal(calls.calls[0].provider, 'deploy');
    } finally {
        globalThis.fetch = origFetch;
    }
});

// ============================================================================
// INTELLAVUS (intellavus.com — $1/key, đúng 10 mô hình Chat trong Key1)
// ============================================================================

test('Intellavus: đúng 10 mô hình Chat theo ảnh 3, giá chính xác, vision & DashScope thinking params', () => {
    assert.equal(INTELLAVUS_DEFAULT_KEY_BUDGET_USD, 1.0);
    assert.equal(INTELLAVUS_MODEL_IDS.length, 10);

    const expectedPrices = {
        'qwen3.5-flash': { in: 0.03, out: 0.32, vision: true },
        'qwen3.8-flash': { in: 0.15, out: 0.51, vision: true },
        'qwen3-coder-flash': { in: 0.25, out: 0.98, vision: false },
        'qwen3.7-plus': { in: 0.32, out: 1.29, vision: true },
        'deepseek-v4.1-flash': { in: 0.38, out: 1.51, vision: true },
        'kimi-k2.7-code': { in: 0.97, out: 4.02, vision: true },
        'deepseek-v4-pro-0813': { in: 1.32, out: 3.96, vision: false },
        'glm-5.3': { in: 1.41, out: 4.93, vision: false },
        'qwen3.8-max': { in: 2.01, out: 6.03, vision: true },
        'kimi-k3': { in: 3.59, out: 17.94, vision: true }
    };

    for (const [mId, exp] of Object.entries(expectedPrices)) {
        assert.equal(isIntellavusModel(mId), true, `${mId} phải là model Intellavus`);
        assert.equal(getModelProvider(mId), 'intellavus', `getModelProvider(${mId})`);
        assert.equal(INTELLAVUS_MODELS[mId].pricing.inputPer1M, exp.in, `${mId} input price`);
        assert.equal(INTELLAVUS_MODELS[mId].pricing.outputPer1M, exp.out, `${mId} output price`);
        assert.equal(INTELLAVUS_MODELS[mId].multimodal, exp.vision, `${mId} multimodal/vision flag`);
        assert.ok(computeModelCreditCost({ model: mId, thinkingLevel: 'low' }).baseCost > 0);
    }

    // Không thêm video/image models (Wan / HappyHorse / Qwen Image)
    assert.equal(isIntellavusModel('wan3.0-video-prime'), false);
    assert.equal(isIntellavusModel('qwen-image-3.0'), false);

    // DashScope per-model thinking params (khớp chính xác từng họ model)
    // 1. Qwen 3.5 Flash: hybrid + thinking_budget
    assert.deepEqual(resolveIntellavusThinkingParams('minimal', 'qwen3.5-flash'), { enable_thinking: false });
    assert.deepEqual(resolveIntellavusThinkingParams('low', 'qwen3.5-flash'), { enable_thinking: true, thinking_budget: 2048 });
    assert.deepEqual(resolveIntellavusThinkingParams('medium', 'qwen3.5-flash'), { enable_thinking: true, thinking_budget: 8192 });
    assert.deepEqual(resolveIntellavusThinkingParams('high', 'qwen3.5-flash'), { enable_thinking: true, thinking_budget: 16384 });
    assert.deepEqual(resolveIntellavusThinkingParams('xhigh', 'qwen3.5-flash'), { enable_thinking: true, thinking_budget: 32768 });

    // 2. Qwen 3.8 Flash & Max: hybrid + reasoning_effort (low | medium | xhigh; KHÔNG gửi kèm thinking_budget)
    assert.deepEqual(getSupportedThinkingLevels('qwen3.8-flash'), ['minimal', 'low', 'medium', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('qwen3.8-max'), ['minimal', 'low', 'medium', 'xhigh']);
    assert.equal(resolveThinkingLevel('high', 'qwen3.8-flash'), 'xhigh');
    assert.deepEqual(resolveIntellavusThinkingParams('minimal', 'qwen3.8-max'), { enable_thinking: false });
    assert.deepEqual(resolveIntellavusThinkingParams('medium', 'qwen3.8-max'), { enable_thinking: true, reasoning_effort: 'medium' });
    assert.deepEqual(resolveIntellavusThinkingParams('xhigh', 'qwen3.8-flash'), { enable_thinking: true, reasoning_effort: 'xhigh' });

    // 3. Qwen 3.7 Plus: hybrid + reasoning_effort (low | medium | high | xhigh)
    assert.deepEqual(resolveIntellavusThinkingParams('high', 'qwen3.7-plus'), { enable_thinking: true, reasoning_effort: 'high' });

    // 4. Qwen 3 Coder Flash: non-thinking only -> {}
    assert.deepEqual(getSupportedThinkingLevels('qwen3-coder-flash'), ['minimal']);
    assert.deepEqual(resolveIntellavusThinkingParams('minimal', 'qwen3-coder-flash'), {});
    assert.deepEqual(resolveIntellavusThinkingParams('high', 'qwen3-coder-flash'), {});

    // 5. DeepSeek V4.1 Flash & V4 Pro: hybrid + reasoning_effort (low | high | max)
    assert.deepEqual(getSupportedThinkingLevels('deepseek-v4.1-flash'), ['minimal', 'low', 'high', 'xhigh']);
    assert.deepEqual(resolveIntellavusThinkingParams('minimal', 'deepseek-v4.1-flash'), { enable_thinking: false });
    assert.deepEqual(resolveIntellavusThinkingParams('xhigh', 'deepseek-v4-pro-0813'), { enable_thinking: true, reasoning_effort: 'max' });

    // 6. GLM 5.3: thinking-only (KHÔNG được gửi enable_thinking: false) + reasoning_effort (low | high | max)
    assert.deepEqual(getSupportedThinkingLevels('glm-5.3'), ['low', 'high', 'xhigh']);
    assert.equal(resolveThinkingLevel('minimal', 'glm-5.3'), 'low');
    assert.deepEqual(resolveIntellavusThinkingParams('minimal', 'glm-5.3'), { enable_thinking: true, reasoning_effort: 'low' });
    assert.deepEqual(resolveIntellavusThinkingParams('xhigh', 'glm-5.3'), { enable_thinking: true, reasoning_effort: 'max' });

    // 7. Kimi K2.7 Code: thinking-only cố định -> {}
    assert.deepEqual(getSupportedThinkingLevels('kimi-k2.7-code'), ['high']);
    assert.deepEqual(resolveIntellavusThinkingParams('high', 'kimi-k2.7-code'), {});

    // 8. Kimi K3: always-on thinking + reasoning_effort (low | high | max), không thinking_budget
    assert.deepEqual(getSupportedThinkingLevels('kimi-k3'), ['low', 'high', 'xhigh']);
    assert.deepEqual(resolveIntellavusThinkingParams('low', 'kimi-k3'), { reasoning_effort: 'low' });
    assert.deepEqual(resolveIntellavusThinkingParams('xhigh', 'kimi-k3'), { reasoning_effort: 'max' });

    // 14-decimal cost calculation: qwen3.5-flash ($0.03 In / $0.32 Out per 1M)
    // 1,000 in + 1,000 out = 0.00003 + 0.00032 = $0.00035
    const q35Cost = computeIntellavusCostUsd('qwen3.5-flash', { inputTokens: 1_000, outputTokens: 1_000 });
    assert.equal(q35Cost, 0.00035);

    // Tiny single token test: 1 input token qwen3.5-flash = $0.00000003
    const tinyCost = computeIntellavusCostUsd('qwen3.5-flash', { inputTokens: 1, outputTokens: 0 });
    assert.equal(tinyCost, 0.00000003);

    // Body builder: model text-only (glm-5.3) bỏ ảnh khỏi payload, model vision (qwen3.5-flash) giữ ảnh
    const bodyVision = buildIntellavusBody({
        model: 'qwen3.5-flash',
        systemInstruction: 'Bạn là gia sư',
        userPrompt: 'Giải bài này',
        images: [{ mimeType: 'image/png', data: 'a'.repeat(40) }],
        thinkingLevel: 'high',
        stream: true
    });
    assert.equal(bodyVision.enable_thinking, true);
    assert.equal(bodyVision.thinking_budget, 16384);
    assert.equal(Array.isArray(bodyVision.messages[1].content), true);
    assert.equal(bodyVision.messages[1].content[1].type, 'image_url');

    const bodyTextOnly = buildIntellavusBody({
        model: 'glm-5.3',
        userPrompt: 'Giải phương trình',
        images: [{ mimeType: 'image/png', data: 'a'.repeat(40) }],
        thinkingLevel: 'low',
        stream: false
    });
    assert.equal(typeof bodyTextOnly.messages[0].content, 'string');
});

test('keyStore + MetricsCoordinator: kho Intellavus (secrets:intellavus-keys:v1) & sổ cái intellavusLedger tách biệt hoàn toàn', async () => {
    const env = createKvEnv();
    const d1 = await keyStore.add(env, 'dep_live_isolated_key_0001', { provider: 'deploy' });
    const i1 = await keyStore.add(env, 'aak_live_intellavus_key_0001', { provider: 'intellavus', label: 'Key1' });
    const i2 = await keyStore.add(env, 'aak_live_intellavus_key_0002', { provider: 'intellavus', initialBudgetUsd: 0.99996 });

    assert.equal(i1.provider, 'intellavus');
    assert.equal(i1.initialBudgetUsd, 1.0);
    assert.equal(i2.initialBudgetUsd, 0.99996);
    assert.equal(await keyStore.findProviderById(env, i1.id), 'intellavus');
    assert.equal(await keyStore.findProviderById(env, d1.id), 'deploy');

    // Chống trùng 409 trong kho Intellavus
    await assert.rejects(
        () => keyStore.add(env, 'aak_live_intellavus_key_0001', { provider: 'intellavus' }),
        err => err.status === 409
    );

    const coord = new MetricsCoordinator(createMemoryDoState());
    const intKeys = [
        { keyHash: i1.keyHash, initialBudgetUsd: 1.0 },
        { keyHash: i2.keyHash, initialBudgetUsd: 0.99996 }
    ];

    const r1 = await rpc(coord, { action: 'reserve', keys: intKeys, model: 'qwen3.5-flash', rpm: 300, provider: 'intellavus' });
    assert.equal(r1.ok, true);
    assert.equal(r1.keyHash, i1.keyHash);

    await rpc(coord, {
        action: 'settle',
        keyHash: i1.keyHash,
        model: 'qwen3.5-flash',
        profile: 'freeStandard',
        outcome: 'success',
        provider: 'intellavus',
        costUsd: 0.99999,
        budgetUsd: 1.0,
        usage: { inputTokens: 1000, outputTokens: 2000 }
    });

    // Key 1 đã hết tiền → reserve chọn key 2
    const r2 = await rpc(coord, { action: 'reserve', keys: intKeys, model: 'kimi-k3', rpm: 300, provider: 'intellavus' });
    assert.equal(r2.ok, true);
    assert.equal(r2.keyHash, i2.keyHash);

    // Reset Deploy & Gemini KHÔNG ảnh hưởng intellavusLedger!
    await rpc(coord, { action: 'reset', resetAll: true, provider: 'gemini' });
    await rpc(coord, { action: 'reset', resetAll: true, provider: 'deploy', resetSpent: true });
    const snap = await rpc(coord, { action: 'snapshot' });
    assert.equal(snap.intellavusLedger[i1.keyHash].exhausted, true);
    assert.equal(snap.intellavusLedger[i1.keyHash].spentUsd, 0.99999);

    // Reset số dư key 1 Intellavus → mở khóa lại ngay
    await rpc(coord, { action: 'adjustDeployKeyLedger', provider: 'intellavus', keyHash: i1.keyHash, resetSpent: true, clearExhausted: true, budgetUsd: 1.0 });
    const snapAfter = await rpc(coord, { action: 'snapshot' });
    assert.equal(snapAfter.intellavusLedger[i1.keyHash].exhausted, false);
    assert.equal(snapAfter.intellavusLedger[i1.keyHash].spentUsd, 0);
});

test('runAi Intellavus xoay key khi lỗi 402/余额不足, tính costUsd chuẩn & hoạt động qua Labs AI', async () => {
    const kvEnv = createKvEnv();
    const coord = new MetricsCoordinator(createMemoryDoState());
    const env = {
        ...kvEnv,
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (urlOrReq, init) => coord.fetch(urlOrReq instanceof Request ? urlOrReq : new Request(urlOrReq, init))
            })
        }
    };

    const k1 = await keyStore.add(env, 'aak_live_empty_balance_key_01', { provider: 'intellavus', initialBudgetUsd: 1.0 });
    const k2 = await keyStore.add(env, 'aak_live_active_good_key_0002', { provider: 'intellavus', initialBudgetUsd: 1.0 });

    const origFetch = globalThis.fetch;
    let calledUrl = '';
    globalThis.fetch = async (url, init) => {
        calledUrl = String(url);
        const auth = init?.headers?.Authorization || '';
        if (auth.includes('aak_live_empty_balance_key_01')) {
            return new Response(JSON.stringify({ error: { message: '账户余额不足', code: 'insufficient_balance' } }), {
                status: 402,
                headers: { 'Content-Type': 'application/json' }
            });
        }
        return new Response(JSON.stringify({
            choices: [{
                message: {
                    content: 'x = 5',
                    reasoning_content: 'Chuyển vế 2x = 10 => x = 5'
                },
                finish_reason: 'stop'
            }],
            usage: { prompt_tokens: 1000, completion_tokens: 1000, total_tokens: 2000 }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    try {
        const req = new Request('https://worker.test/api/v2/admin/ai/labs/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'qwen3.5-flash',
                thinkingLevel: 'high',
                userPrompt: 'Giải 2x = 10',
                stream: false,
                logToHistory: true
            })
        });
        const adminUser = { identity: { uid: 'admin_1', email: 'admin@test.com' }, roles: { isSuperAdmin: true, isAdmin: true, isUncapped: true } };
        const res = await handleAiLabRun(req, env, null, adminUser);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.success, true);
        assert.equal(data.provider, 'intellavus');
        assert.equal(data.keyHash, k2.keyHash);
        assert.equal(data.answer, 'x = 5');
        assert.equal(data.thoughts, 'Chuyển vế 2x = 10 => x = 5');
        assert.equal(data.costUsd, 0.00035);
        assert.equal(calledUrl, 'https://intellavus.com/api/v1/gateway/chat/completions');

        const snap = await rpc(coord, { action: 'snapshot' });
        assert.equal(snap.intellavusLedger[k1.keyHash].exhausted, true);
        assert.equal(snap.intellavusLedger[k2.keyHash].spentUsd, 0.00035);
        assert.equal(snap.intellavus.spentUsd, 0.00035);
    } finally {
        globalThis.fetch = origFetch;
    }
});
