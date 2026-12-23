// Unit tests cho Groq Cloud, OpenRouter Free, Beeknoee (2.000₫/key), Weighted Tier Pools, Decision 2 & Staff-only RBAC
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
    ALL_PROVIDERS,
    BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
    BEEKNOEE_MODEL_IDS,
    BEEKNOEE_MODELS,
    GROQ_MODELS,
    IFM_DEFAULT_TPD,
    IFM_MODELS,
    OPENROUTER_MODELS,
    PROVIDER_LABELS,
    buildFailoverChain,
    computeBeeknoeeCostVnd,
    computePoolPercentages,
    computeProviderCostVnd,
    getModelDisplayMeta,
    getModelProvider,
    getSupportedThinkingLevels,
    isBeeknoeeFreeModel,
    isSafeModelName,
    isVndQuotaProvider,
    listStaffSelectableModels,
    normalizeTierPool,
    pickWeightedPoolOrder,
    resolveDeployReasoningEffort,
    resolveModelFromConfig,
    resolveThinkingLevel
} from '../src/lib/models.js';
import { keyStore } from '../src/key-store.js';
import { MetricsCoordinator } from '../src/metrics-coordinator.js';
import { projectForClient, projectForStaff } from '../src/lib/config-service.js';
import { getMe } from '../src/user-service.js';
import { matchRoute } from '../src/router.js';
import { buildDeployBody, handleSolve } from '../src/ai-gateway.js';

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

test('Catalog Groq Cloud, OpenRouter Free & đủ 10 mô hình Beeknoee chuẩn giá ảnh', () => {
    assert.deepEqual(ALL_PROVIDERS, ['gemini', 'deploy', 'intellavus', 'groq', 'openrouter', 'beeknoee', 'ifm']);
    assert.equal(BEEKNOEE_DEFAULT_KEY_BUDGET_VND, 2000);
    assert.equal(PROVIDER_LABELS.groq, 'Groq Cloud');
    assert.equal(PROVIDER_LABELS.openrouter, 'OpenRouter');
    assert.equal(PROVIDER_LABELS.beeknoee, 'Beeknoee');

    // Groq Qwen 3.8 27B
    assert.ok(GROQ_MODELS['qwen/qwen3.8-27b']);
    assert.equal(getModelProvider('qwen/qwen3.8-27b'), 'groq');
    assert.equal(isSafeModelName('qwen/qwen3.8-27b'), true);

    // OpenRouter Free (kể cả hậu tố :free)
    assert.ok(OPENROUTER_MODELS['z-ai/glm-5.3:free']);
    assert.ok(OPENROUTER_MODELS['nvidia/nemotron-3.5-super-vl:free']);
    assert.equal(OPENROUTER_MODELS['nvidia/nemotron-3.5-super-vl:free'].multimodal, true);
    assert.equal(OPENROUTER_MODELS['z-ai/glm-5.3:free'].multimodal, false);
    assert.equal(isSafeModelName('z-ai/glm-5.3:free'), true);
    assert.equal(isSafeModelName('nvidia/nemotron-3.5-super-vl:free'), true);
    assert.equal(getModelProvider('z-ai/glm-5.3:free'), 'openrouter');
    assert.equal(getModelProvider('nvidia/nemotron-3.5-super-vl:free'), 'openrouter');

    // Beeknoee 10 models
    assert.equal(BEEKNOEE_MODEL_IDS.length, 10);
    assert.equal(isVndQuotaProvider('beeknoee'), true);
    assert.equal(isBeeknoeeFreeModel('bee-tok/deepseek-v4.1-flash-1214'), true);
    assert.equal(isBeeknoeeFreeModel('bee-tok/claude-opus-5-5'), false);

    // Xác minh bảng giá VND theo 10 ảnh đính kèm
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/deepseek-v4.1-flash-1214'].pricingVnd, { inputPer1M: 0, outputPer1M: 0, cachePer1M: 165 });
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/claude-haiku-5-5'].pricingVnd, { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 });
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/claude-sonnet-5-5'].pricingVnd, { inputPer1M: 16500, outputPer1M: 82500, cachePer1M: 16500 });
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/claude-opus-5-5'].pricingVnd, { inputPer1M: 38500, outputPer1M: 192500, cachePer1M: 38500 });
    assert.deepEqual(BEEKNOEE_MODELS['bee/gpt-6-luna'].pricingVnd, { inputPer1M: 825, outputPer1M: 4125, cachePer1M: 825 });
    assert.deepEqual(BEEKNOEE_MODELS['openai/gpt-6.1-terra'].pricingVnd, { inputPer1M: 20625, outputPer1M: 103125, cachePer1M: 20625 });
    assert.deepEqual(BEEKNOEE_MODELS['cx/gpt-6.2-sol'].pricingVnd, { inputPer1M: 44688, outputPer1M: 223438, cachePer1M: 44688 });
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/gemini-4-neon'].pricingVnd, { inputPer1M: 33000, outputPer1M: 165000, cachePer1M: 33000 });
    assert.deepEqual(BEEKNOEE_MODELS['bee-tok/gemini-4-carbon'].pricingVnd, { inputPer1M: 44000, outputPer1M: 220000, cachePer1M: 44000 });
    assert.deepEqual(BEEKNOEE_MODELS['google/gemini-4-hydrogen'].pricingVnd, { inputPer1M: 30938, outputPer1M: 154688, cachePer1M: 30938 });

    // Tính tiền VND chính xác: DeepSeek 1M in + 1M out = 0₫, còn có 1M cache read = 165₫
    assert.equal(computeBeeknoeeCostVnd('bee-tok/deepseek-v4.1-flash-1214', { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedTokens: 0 }), 0);
    assert.equal(computeBeeknoeeCostVnd('bee-tok/deepseek-v4.1-flash-1214', { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedTokens: 1_000_000 }), 165);
    assert.equal(computeProviderCostVnd('beeknoee', 'bee-tok/claude-haiku-5-5', { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedTokens: 0 }), 4950);
    // Phân biệt Gemini 4 Hydrogen ở Google AI Studio vs Beeknoee
    assert.equal(getModelProvider('google/gemini-4-hydrogen'), 'beeknoee');
    assert.equal(getModelProvider('gemini-4-hydrogen'), 'gemini');
});

test('keyStore tách biệt 6 nhà cung cấp & Beeknoee mặc định 2.000₫/key', async () => {
    const env = createKvEnv();
    await keyStore.add(env, 'gsk_groq_test_key_123456789', { provider: 'groq-cloud', label: 'Groq Free' });
    await keyStore.add(env, 'sk-or-v1-test_key_123456789', { provider: 'openrouter', label: 'OR Free' });
    const bee = await keyStore.add(env, 'sk-bee-test_key_1234567890', { provider: 'beeknoee', label: 'Acc Bee 1' });

    assert.equal(bee.initialBudgetVnd, 2000);
    assert.equal((await keyStore.list(env, 'groq')).length, 1);
    assert.equal((await keyStore.list(env, 'openrouter')).length, 1);
    assert.equal((await keyStore.list(env, 'beeknoee'))[0].initialBudgetVnd, 2000);
    assert.equal((await keyStore.list(env, 'gemini')).length, 0);
});

test('MetricsCoordinator: Sổ cái Beeknoee VND 2.000₫/key, khóa hết tiền & allowZeroBalance cho model Free', async () => {
    const doState = createMemoryDoState();
    const coord = new MetricsCoordinator(doState);
    await coord.ready;

    // 1. Nạp key Beeknoee với 2.000₫, chạy Claude Sonnet 5.5 tiêu vượt 2.000₫ -> tự khóa exhausted
    const reserve1 = await rpc(coord, {
        action: 'reserve',
        provider: 'beeknoee',
        model: 'bee-tok/claude-sonnet-5-5',
        rpm: 30,
        keys: [{ keyHash: 'bee_h1', initialBudgetVnd: 2000, status: 'active' }]
    });
    assert.equal(reserve1.ok, true);

    await rpc(coord, {
        action: 'settle',
        provider: 'beeknoee',
        model: 'bee-tok/claude-sonnet-5-5',
        keyHash: 'bee_h1',
        outcome: 'success',
        initialBudgetVnd: 2000,
        costVnd: 2500
    });

    const snapAfterExhaust = coord.view();
    assert.equal(snapAfterExhaust.beeknoeeLedger.bee_h1.exhausted, true);
    assert.equal(snapAfterExhaust.beeknoeeLedger.bee_h1.spentVnd, 2500);

    // 2. Paid model bị từ chối khi key hết tiền, nhưng allowZeroBalance (DeepSeek Free) vẫn được phép gọi nếu RPM còn!
    const paidBlocked = await rpc(coord, {
        action: 'reserve',
        provider: 'beeknoee',
        model: 'bee-tok/claude-sonnet-5-5',
        rpm: 30,
        keys: [{ keyHash: 'bee_h1', initialBudgetVnd: 2000, status: 'active' }]
    });
    assert.equal(paidBlocked.ok, false);
    assert.equal(paidBlocked.reason, 'balance');

    const freeAllowed = await rpc(coord, {
        action: 'reserve',
        provider: 'beeknoee',
        model: 'bee-tok/deepseek-v4.1-flash-1214',
        rpm: 30,
        allowZeroBalance: true,
        keys: [{ keyHash: 'bee_h1', initialBudgetVnd: 2000, status: 'active' }]
    });
    assert.equal(freeAllowed.ok, true);

    // 3. Reset daily (Gemini) không xóa sổ cái tiền VND của Beeknoee
    await rpc(coord, { action: 'reset', provider: 'gemini' });
    assert.equal(coord.view().beeknoeeLedger.bee_h1.spentVnd, 2500);
});

test('Weighted Random Tier Pools: chuẩn hóa %, bốc ngẫu nhiên theo tỉ trọng & fallback tương thích', () => {
    const rawPool = [
        { model: 'qwen/qwen3.8-27b', thinkingLevel: 'low', weight: 70, enabled: true },
        { model: 'z-ai/glm-5.3:free', thinkingLevel: 'high', weight: 20, enabled: true },
        { model: 'bee-tok/deepseek-v4.1-flash-1214', thinkingLevel: 'low', weight: 10, enabled: true },
        { model: 'bee-tok/claude-opus-5-5', thinkingLevel: 'high', weight: 50, enabled: false }
    ];
    const normalized = normalizeTierPool(rawPool);
    assert.equal(normalized.length, 4);
    const pcts = computePoolPercentages(normalized);
    assert.equal(pcts[0].normalizedPct, 70);
    assert.equal(pcts[1].normalizedPct, 20);
    assert.equal(pcts[2].normalizedPct, 10);
    assert.equal(pcts[3].normalizedPct, 0);

    // Rút trúng mục đầu (rng = 0.05 -> 5/100 < 70), mục thứ 2 (rng = 0.80 -> 80/100 -> GLM), mục thứ 3 (rng = 0.95 -> DeepSeek)
    const draw1 = pickWeightedPoolOrder(rawPool, () => 0.05);
    assert.equal(draw1[0].model, 'qwen/qwen3.8-27b');
    assert.equal(draw1.length, 3);

    const draw2 = pickWeightedPoolOrder(rawPool, () => 0.80);
    assert.equal(draw2[0].model, 'z-ai/glm-5.3:free');

    const draw3 = pickWeightedPoolOrder(rawPool, () => 0.95);
    assert.equal(draw3[0].model, 'bee-tok/deepseek-v4.1-flash-1214');

    // resolveModelFromConfig đọc tierPools hoặc fallback về cấu hình cũ
    const resolved = resolveModelFromConfig('standard', false, {
        tierPools: { freeStandard: rawPool }
    }, [], { rng: () => 0.95 });
    assert.equal(resolved.primaryModel, 'bee-tok/deepseek-v4.1-flash-1214');
    assert.equal(resolved.primaryProvider, 'beeknoee');
    assert.equal(resolved.poolOrder.length, 3);

    const chain = buildFailoverChain(
        resolved.primaryModel,
        resolved.secondaryModel,
        { tierPools: { freeStandard: rawPool } },
        resolved.primaryThinking,
        resolved.secondaryThinking,
        [],
        resolved.poolOrder.slice(1)
    );
    assert.ok(chain.some(c => c.model === 'qwen/qwen3.8-27b'));
    assert.ok(chain.some(c => c.model === 'z-ai/glm-5.3:free'));
});

test('OpenRouter body stripping cho model Text (GLM 5.3) & giữ ảnh cho Vision (Nemotron 3.5 Super VL)', () => {
    const reqArgs = {
        systemInstruction: 'Bạn là gia sư Toán',
        userPrompt: 'Giải phương trình x + 1 = 2',
        images: [{ mimeType: 'image/png', data: 'A'.repeat(64) }],
        thinkingLevel: 'low'
    };

    const glmBody = buildDeployBody({ ...reqArgs, model: 'z-ai/glm-5.3:free' });
    assert.equal(typeof glmBody.messages[1].content, 'string'); // text-only -> stripped image

    const nemotronBody = buildDeployBody({ ...reqArgs, model: 'nvidia/nemotron-3.5-super-vl:free' });
    assert.equal(Array.isArray(nemotronBody.messages[1].content), true);
    assert.equal(nemotronBody.messages[1].content[1].type, 'image_url');
});

test('RBAC & Zero-Leak: staffModels chỉ lộ cho Admin/CTV, non-staff bị chặn directModel 403 & ẩn tên model', async () => {
    assert.equal(matchRoute('GET', '/api/v2/ai/models').route.auth, 'contributor');

    const staffList = listStaffSelectableModels();
    assert.ok(staffList.length >= 20);
    const beeModel = staffList.find(m => m.id === 'bee-tok/deepseek-v4.1-flash-1214');
    assert.equal(beeModel?.name, 'DeepSeek V4.1 Flash 1214');
    assert.equal(beeModel?.providerLabel, 'Beeknoee');
    assert.equal(beeModel?.brand, 'deepseek');

    const groqMeta = getModelDisplayMeta('qwen/qwen3.8-27b');
    assert.equal(groqMeta.name, 'Qwen 3.8 27B');
    assert.equal(groqMeta.providerLabel, 'Groq Cloud');
    assert.equal(groqMeta.brand, 'qwen');

    // config-service: client thường không thấy staffModels/tierPools; staff thấy staffModels
    const fullConfig = {
        planQuotas: { freeDailyLimit: 10 },
        aiModelConfig: { tierPools: { freeStandard: [{ model: 'qwen/qwen3.8-27b', weight: 100 }] } }
    };
    const clientCfg = projectForClient(fullConfig);
    assert.equal(clientCfg.aiModelConfig, undefined);
    assert.equal(clientCfg.staffModels, undefined);

    const staffCfg = projectForStaff(fullConfig);
    assert.ok(Array.isArray(staffCfg.staffModels));
    assert.ok(staffCfg.staffModels.length >= 20);

    // getMe(): User thường & thậm chí isUnlimited KHÔNG phải Admin/CTV đều không nhận staffModels
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const saJson = JSON.stringify({
        client_email: 'test-sa@demo-project.iam.gserviceaccount.com',
        private_key: privPem,
        token_uri: 'https://oauth2.googleapis.com/token',
        project_id: 'demo-project'
    });
    const env = { ...createKvEnv(), FIREBASE_SERVICE_ACCOUNT_JSON: saJson, FIREBASE_PROJECT_ID: 'demo-project' };
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth2.googleapis.com/token')) {
            return Response.json({ access_token: 'mock_sa_tok', expires_in: 3600 });
        }
        if (u.includes('firestore.googleapis.com')) {
            return new Response(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }), { status: 404 });
        }
        return new Response('not mocked', { status: 500 });
    };
    try {
        const unlimitedRes = await getMe({
            request: new Request('https://api/v2/me'),
            env,
            url: new URL('https://api/v2/me'),
            user: {
                identity: { uid: 'u_unlim', email: 'vip@example.com' },
                profile: { isPro: true, isUnlimited: true },
                roles: { role: 'user', isAdmin: false, isSuperAdmin: false, isContributor: false, isUncapped: true }
            }
        });
        assert.equal(unlimitedRes.staffModels, undefined);

        const ctvRes = await getMe({
            request: new Request('https://api/v2/me'),
            env,
            url: new URL('https://api/v2/me'),
            user: {
                identity: { uid: 'u_ctv', email: 'ctv@example.com' },
                profile: { role: 'contributor' },
                roles: { role: 'contributor', isAdmin: false, isSuperAdmin: false, isContributor: true, isUncapped: true }
            }
        });
        assert.ok(Array.isArray(ctvRes.staffModels));
        assert.ok(ctvRes.staffModels.some(m => m.id === 'nvidia/nemotron-3.5-super-vl:free'));
    } finally {
        globalThis.fetch = origFetch;
    }

    // handleSolve(): non-staff gửi directModel -> ném HttpError 403
    const reqForbidden = new Request('https://api/v2/ai/solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            question: 'Giải bài toán tìm x biết x + 2 = 5',
            subject: 'Toán Học',
            grade: '6',
            directModel: { id: 'qwen/qwen3.8-27b', provider: 'groq' }
        })
    });
    const fakeCtx = { waitUntil() {} };
    await assert.rejects(
        () => handleSolve(reqForbidden, { ...env, METRICS_COORDINATOR: null }, fakeCtx, {
            identity: { uid: 'u_unlim', email: 'vip@example.com' },
            profile: { isPro: true, isUnlimited: true },
            roles: { role: 'user', isAdmin: false, isSuperAdmin: false, isContributor: false, isUncapped: true }
        }),
        err => err && err.status === 403
    );

    // handleSolve() qua CTV dùng directModel Groq & regular user bị ẩn sạch modelName
    await keyStore.add(env, 'gsk_groq_test_key_123456789', { provider: 'groq', label: 'Groq Direct Test' });
    await keyStore.add(env, 'AIzaSyTestGeminiKey123456789012345', { provider: 'gemini', label: 'Gem Test' });
    const doState = createMemoryDoState();
    const coord = new MetricsCoordinator(doState);
    await coord.ready;
    const solveEnv = {
        ...env,
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (url, init) => coord.fetch(url instanceof Request ? url : new Request(url, init))
            })
        }
    };
    const origFetch2 = globalThis.fetch;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'mock_sa_tok', expires_in: 3600 });
        if (u.includes('firestore.googleapis.com')) return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
        if (u.includes('api.groq.com')) {
            return Response.json({
                choices: [{ message: { content: 'Ta có x = 5 - 2 = 3.' } }],
                usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 }
            });
        }
        if (u.includes('generativelanguage.googleapis.com')) {
            return Response.json({
                candidates: [{ content: { parts: [{ text: 'Đáp án là 3.' }] } }],
                usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 }
            });
        }
        return new Response('not mocked', { status: 500 });
    };
    try {
        const ctvSolveReq = new Request('https://api/v2/ai/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                question: 'Giải bài toán tìm x biết x + 2 = 5',
                subject: 'Toán Học',
                grade: '6',
                stream: false,
                directModel: { id: 'qwen/qwen3.8-27b', provider: 'groq' }
            })
        });
        const ctvSolveRes = await handleSolve(ctvSolveReq, solveEnv, fakeCtx, {
            identity: { uid: 'u_ctv', email: 'ctv@example.com' },
            profile: { role: 'contributor' },
            roles: { role: 'contributor', isAdmin: false, isSuperAdmin: false, isContributor: true, isUncapped: true }
        });
        assert.equal(ctvSolveRes.status, 200);
        const ctvJson = await ctvSolveRes.json();
        assert.equal(ctvJson.model, 'qwen/qwen3.8-27b');
        assert.equal(ctvJson.modelName, 'Qwen 3.8 27B');
        assert.equal(ctvJson.modelProviderLabel, 'Groq Cloud');
        assert.equal(ctvJson.modelBrand, 'qwen');

        const userSolveReq = new Request('https://api/v2/ai/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                question: 'Giải bài toán tìm y biết y + 2 = 7',
                subject: 'Toán Học',
                grade: '6',
                stream: false
            })
        });
        const userSolveRes = await handleSolve(userSolveReq, solveEnv, fakeCtx, {
            identity: { uid: 'u_reg', email: 'user@example.com' },
            profile: { isPro: false },
            roles: { role: 'user', isAdmin: false, isSuperAdmin: false, isContributor: false, isUncapped: false }
        });
        assert.equal(userSolveRes.status, 200);
        const userJson = await userSolveRes.json();
        assert.equal(userJson.model, undefined);
        assert.equal(userJson.modelName, undefined);
        assert.equal(userJson.modelProvider, undefined);
        assert.equal(userJson.modelBrand, undefined);
    } finally {
        globalThis.fetch = origFetch2;
    }
});

test('IFM (K2 Horizon): text-only, 30M TPD/key enforcement & deprioritize khi có ảnh', async () => {
    assert.ok(ALL_PROVIDERS.includes('ifm'));
    assert.equal(PROVIDER_LABELS.ifm, 'IFM');
    assert.equal(getModelProvider('IFM/K2-Horizon-375B-A23B'), 'ifm');
    assert.equal(IFM_MODELS['ifm/k2-horizon-375b-a23b']?.multimodal, false);
    assert.equal(IFM_MODELS['ifm/k2-horizon-375b-a23b']?.tpd, 30_000_000);
    assert.equal(IFM_DEFAULT_TPD, 30_000_000);

    const k2Meta = getModelDisplayMeta('IFM/K2-Horizon-375B-A23B');
    assert.equal(k2Meta.name, 'K2 Horizon');
    assert.equal(k2Meta.providerLabel, 'IFM');
    assert.equal(k2Meta.brand, 'ifm');

    // buildDeployBody strips images for K2 Horizon (multimodal: false) and preserves canonical casing
    const strippedBody = buildDeployBody({
        model: 'ifm/k2-horizon-375b-a23b',
        systemInstruction: 'Bạn là gia sư',
        userPrompt: 'Giải thích định luật Ôm',
        images: [{ mimeType: 'image/png', data: 'aGVsbG8=' }],
        thinkingLevel: 'medium',
        provider: 'ifm'
    });
    assert.equal(strippedBody.model, 'IFM/K2-Horizon-375B-A23B');
    assert.equal(typeof strippedBody.messages[1].content, 'string');

    // MetricsCoordinator enforces 30M TPD/key and resets on next PT day
    const doState = createMemoryDoState();
    const coord = new MetricsCoordinator(doState);
    await coord.ready;
    const keyEntry = { keyHash: 'ifm_key_1' };

    const r1 = await coord.reserve({ keys: [keyEntry], model: 'IFM/K2-Horizon-375B-A23B', rpm: 60, rpd: 10000, tpd: IFM_DEFAULT_TPD, provider: 'ifm' });
    assert.equal(r1.ok, true);
    await coord.settle({
        keyHash: 'ifm_key_1',
        model: 'IFM/K2-Horizon-375B-A23B',
        outcome: 'success',
        provider: 'ifm',
        usage: { inputTokens: 10_000_000, outputTokens: 20_000_000, totalTokens: 30_000_000 }
    });
    assert.equal(coord.data.snapshot.tpd['ifm_key_1'], 30_000_000);

    const r2 = await coord.reserve({ keys: [keyEntry], model: 'IFM/K2-Horizon-375B-A23B', rpm: 60, rpd: 10000, tpd: IFM_DEFAULT_TPD, provider: 'ifm' });
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'tpd');

    // Simulate next day -> TPD resets
    coord.data.date = '2000-01-01';
    const r3 = await coord.reserve({ keys: [keyEntry], model: 'IFM/K2-Horizon-375B-A23B', rpm: 60, rpd: 10000, tpd: IFM_DEFAULT_TPD, provider: 'ifm' });
    assert.equal(r3.ok, true);

    // handleSolve() with images runs vision model ahead of text-only K2 Horizon
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const saJson = JSON.stringify({
        client_email: 'test-sa@demo-project.iam.gserviceaccount.com',
        private_key: privPem,
        token_uri: 'https://oauth2.googleapis.com/token',
        project_id: 'demo-project'
    });
    const env = { ...createKvEnv(), FIREBASE_SERVICE_ACCOUNT_JSON: saJson, FIREBASE_PROJECT_ID: 'demo-project' };
    await keyStore.add(env, 'ifm_test_key_1234567890', { provider: 'ifm', label: 'IFM Key' });
    await keyStore.add(env, 'AIzaSyTestGeminiKey123456789012345', { provider: 'gemini', label: 'Gem Key' });

    const doState2 = createMemoryDoState();
    const coord2 = new MetricsCoordinator(doState2);
    await coord2.ready;
    const solveEnv = {
        ...env,
        METRICS_COORDINATOR: {
            idFromName: () => 'global',
            get: () => ({
                fetch: (url, init) => coord2.fetch(url instanceof Request ? url : new Request(url, init))
            })
        }
    };

    const calledUrls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'mock_sa_tok', expires_in: 3600 });
        if (u.includes('firestore.googleapis.com')) {
            if (u.includes('/config/main')) {
                return Response.json({
                    fields: {
                        aiModelConfig: {
                            mapValue: {
                                fields: {
                                    tierPools: {
                                        mapValue: {
                                            fields: {
                                                freeStandard: {
                                                    arrayValue: {
                                                        values: [
                                                            { mapValue: { fields: { model: { stringValue: 'IFM/K2-Horizon-375B-A23B' }, provider: { stringValue: 'ifm' }, thinkingLevel: { stringValue: 'medium' }, weight: { integerValue: '100' } } } },
                                                            { mapValue: { fields: { model: { stringValue: 'gemini-3.5-flash-lite' }, provider: { stringValue: 'gemini' }, thinkingLevel: { stringValue: 'low' }, weight: { integerValue: '0' } } } }
                                                        ]
                                                    }
                                                }
                                            }
                                        }
                                    },
                                    fallback: { stringValue: 'gemini-3.5-flash-lite' }
                                }
                            }
                        }
                    }
                });
            }
            return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
        }
        calledUrls.push(u);
        if (u.includes('generativelanguage.googleapis.com')) {
            return Response.json({
                candidates: [{ content: { parts: [{ text: 'Đáp án từ model có Vision.' }] } }],
                usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 12, totalTokenCount: 37 }
            });
        }
        if (u.includes('api.ifm.ai')) {
            return Response.json({
                choices: [{ message: { content: 'Đáp án từ K2 Horizon.' } }],
                usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 }
            });
        }
        return new Response('not mocked', { status: 500 });
    };
    try {
        const imgReq = new Request('https://api/v2/ai/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                question: 'Xem hình và tính diện tích tam giác',
                subject: 'Toán Học',
                grade: '8',
                profile: 'freeStandard',
                stream: false,
                images: [{ mimeType: 'image/png', data: 'aGVsbG8=' }]
            })
        });
        const imgRes = await handleSolve(imgReq, solveEnv, { waitUntil() {} }, {
            identity: { uid: 'u_ctv', email: 'ctv@example.com' },
            profile: { role: 'contributor' },
            roles: { role: 'contributor', isAdmin: false, isSuperAdmin: false, isContributor: true, isUncapped: true }
        });
        assert.equal(imgRes.status, 200);
        const imgJson = await imgRes.json();
        assert.equal(imgJson.model, 'gemini-3.5-flash-lite');
        assert.ok(calledUrls[0].includes('generativelanguage.googleapis.com'));
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('Exact thinking effort matrix across all 7 providers & Gemini Helium', () => {
    // Google AI Studio
    assert.equal(getModelProvider('gemini-helium'), 'gemini');
    assert.equal(getModelDisplayMeta('gemini-helium').name, 'Gemini Helium');
    assert.deepEqual(getSupportedThinkingLevels('gemini-helium'), ['minimal', 'low', 'medium', 'high', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('gemini-4-hydrogen'), ['low', 'medium', 'high', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('gemini-3.8-flash'), ['low', 'medium', 'high']);

    // Groq Cloud (none, low, medium, high — high maps to native xhigh)
    assert.deepEqual(getSupportedThinkingLevels('qwen/qwen3.8-27b'), ['minimal', 'low', 'medium', 'high']);
    assert.equal(resolveThinkingLevel('xhigh', 'qwen/qwen3.8-27b'), 'high');
    assert.equal(resolveDeployReasoningEffort('minimal', 'qwen/qwen3.8-27b'), 'none');
    assert.equal(resolveDeployReasoningEffort('high', 'qwen/qwen3.8-27b'), 'high');

    // OpenRouter Free
    assert.deepEqual(getSupportedThinkingLevels('z-ai/glm-5.3:free'), ['low', 'high', 'xhigh']);
    assert.equal(resolveThinkingLevel('minimal', 'z-ai/glm-5.3:free'), 'low');
    assert.equal(resolveDeployReasoningEffort('minimal', 'z-ai/glm-5.3:free'), 'low');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'z-ai/glm-5.3:free'), 'xhigh');
    assert.deepEqual(getSupportedThinkingLevels('nvidia/nemotron-3.5-super-vl:free'), ['minimal', 'low', 'medium', 'high', 'xhigh']);

    // Beeknoee (per-model effort maps + thinking-always-on models)
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/deepseek-v4.1-flash-1214'), ['minimal', 'low', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('xhigh', 'bee-tok/deepseek-v4.1-flash-1214'), 'max');
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/claude-haiku-5-5'), ['low', 'medium', 'high', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/claude-sonnet-5-5'), ['low', 'medium', 'high', 'xhigh']);
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/claude-opus-5-5'), ['low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('minimal', 'bee-tok/claude-opus-5-5'), 'low');
    assert.deepEqual(getSupportedThinkingLevels('bee/gpt-6-luna'), ['minimal', 'low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('minimal', 'bee/gpt-6-luna'), 'none');
    assert.deepEqual(getSupportedThinkingLevels('openai/gpt-6.1-terra'), ['minimal', 'low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('minimal', 'openai/gpt-6.1-terra'), 'none');
    assert.deepEqual(getSupportedThinkingLevels('cx/gpt-6.2-sol'), ['low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('minimal', 'cx/gpt-6.2-sol'), 'low');
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/gemini-4-neon'), ['low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('medium', 'bee-tok/gemini-4-neon'), 'medium');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'bee-tok/gemini-4-neon'), 'xhigh');
    assert.deepEqual(getSupportedThinkingLevels('bee-tok/gemini-4-carbon'), ['low', 'medium', 'high']);
    assert.equal(resolveDeployReasoningEffort('xhigh', 'bee-tok/gemini-4-carbon'), 'high');
    assert.deepEqual(getSupportedThinkingLevels('google/gemini-4-hydrogen'), ['low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveDeployReasoningEffort('medium', 'google/gemini-4-hydrogen'), 'medium');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'google/gemini-4-hydrogen'), 'xhigh');

    // IFM K2 Horizon (inherently reasons: low | medium | high | xhigh)
    assert.deepEqual(getSupportedThinkingLevels('IFM/K2-Horizon-375B-A23B'), ['low', 'medium', 'high', 'xhigh']);
    assert.equal(resolveThinkingLevel('minimal', 'IFM/K2-Horizon-375B-A23B'), 'low');
    assert.equal(resolveDeployReasoningEffort('minimal', 'IFM/K2-Horizon-375B-A23B'), 'low');
    assert.equal(resolveDeployReasoningEffort('xhigh', 'IFM/K2-Horizon-375B-A23B'), 'xhigh');
});
