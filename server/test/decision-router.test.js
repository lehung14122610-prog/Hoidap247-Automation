import test from 'node:test';
import assert from 'node:assert/strict';

import {
    DECISION_MODEL_ID,
    DECISION_PROFILE_KEY,
    DEFAULT_AUTO_ROUTER_CONFIG,
    DIRECT_DECISIONS_ENDPOINT,
    buildAllowedCandidates,
    buildDecisionPayload,
    extractRubricScore,
    extractStructuralFeatures,
    isAutoRouterPermittedForUser,
    normalizeAutoRouterConfig,
    projectAutoRouterForClient,
    routeWithDecisionModel,
    selectRoutedModel
} from '../src/lib/decision-router.js';
import { projectForClient, projectForStaff } from '../src/lib/config-service.js';
import { MetricsCoordinator } from '../src/metrics-coordinator.js';
import { matchRoute } from '../src/router.js';
import { ALLOWED_PROFILES } from '../src/lib/constants.js';
import { DEFAULT_MODEL_LIMITS, getSupportedThinkingLevels } from '../src/lib/models.js';

function createMockDO() {
    const store = new Map();
    const state = {
        blockConcurrencyWhile: fn => fn(),
        storage: {
            get: async k => store.get(k),
            put: async (k, v) => { store.set(k, structuredClone(v)); }
        }
    };
    return new MetricsCoordinator(state);
}

test('constants & models đăng ký profile auto và gemini-decision-2', () => {
    assert.ok(ALLOWED_PROFILES.has('auto'));
    assert.equal(DECISION_MODEL_ID, 'gemini-decision-2');
    assert.deepEqual(DEFAULT_MODEL_LIMITS['gemini-decision-2'], {
        rpm: 200,
        rpd: 10000,
        type: 'decision'
    });
    assert.equal(matchRoute('POST', '/api/v2/admin/router/test').route.auth, 'contributor');
});

test('normalizeAutoRouterConfig & Zero-Trust projection ẩn nội bộ khỏi client thường', () => {
    const norm = normalizeAutoRouterConfig({
        enabled: true,
        allowedScope: 'invalid_scope',
        mode: 'always_optimize',
        confidenceThreshold: 1.5,
        timeoutMs: 120,
        uncertainStrategy: 'keep_profile',
        allowGatewayProxy: true
    });
    assert.deepEqual(norm, {
        enabled: true,
        allowedScope: DEFAULT_AUTO_ROUTER_CONFIG.allowedScope,
        mode: 'always_optimize',
        confidenceThreshold: 0.98,
        timeoutMs: 400,
        uncertainStrategy: 'keep_profile',
        calibrationMode: 'balanced',
        allowGatewayProxy: true,
        allowMathGeometryHint: true
    });

    const fullCfg = { autoRouterConfig: norm, planQuotas: {} };
    const clientView = projectForClient(fullCfg);
    assert.equal(clientView.autoRouterConfig, undefined);
    assert.deepEqual(clientView.betaAutoRouter, {
        enabled: true,
        allowedScope: 'all',
        mode: 'always_optimize'
    });

    const staffView = projectForStaff(fullCfg);
    assert.equal(staffView.autoRouterConfig.confidenceThreshold, 0.98);
    assert.deepEqual(projectAutoRouterForClient(norm), {
        enabled: true,
        allowedScope: 'all',
        mode: 'always_optimize'
    });
});

test('DEFAULT_AUTO_ROUTER_CONFIG bật mặc định cho toàn bộ gói (all) nhưng vẫn tôn trọng khi Admin tắt', () => {
    assert.equal(DEFAULT_AUTO_ROUTER_CONFIG.enabled, true);
    assert.equal(DEFAULT_AUTO_ROUTER_CONFIG.allowedScope, 'all');
    assert.equal(DEFAULT_AUTO_ROUTER_CONFIG.mode, 'opt_in_auto');

    const normalizedEmpty = normalizeAutoRouterConfig(undefined);
    assert.equal(normalizedEmpty.enabled, true);
    assert.equal(normalizedEmpty.allowedScope, 'all');
    assert.equal(normalizedEmpty.mode, 'opt_in_auto');

    assert.equal(isAutoRouterPermittedForUser({ config: normalizedEmpty, isPro: false, privileged: false, profile: 'auto' }).eligible, true);
    assert.equal(isAutoRouterPermittedForUser({ config: normalizedEmpty, isPro: true, privileged: false, profile: 'auto' }).eligible, true);
    assert.equal(isAutoRouterPermittedForUser({ config: normalizedEmpty, isPro: false, privileged: false, profile: 'freeStandard' }).eligible, false);
    assert.equal(isAutoRouterPermittedForUser({ config: normalizedEmpty, isPro: true, privileged: false, profile: 'proStandard' }).eligible, false);

    const disabledCfg = normalizeAutoRouterConfig({ enabled: false, allowedScope: 'all' });
    assert.equal(disabledCfg.enabled, false);
    assert.equal(isAutoRouterPermittedForUser({ config: disabledCfg, isPro: true, privileged: true, profile: 'auto' }).eligible, false);
});

test('isAutoRouterPermittedForUser tôn trọng scope, mode và loại trừ điểm danh', () => {
    const staffCfg = { enabled: true, allowedScope: 'staff_only', mode: 'opt_in_auto' };
    assert.equal(isAutoRouterPermittedForUser({ config: staffCfg, isPro: true, privileged: false, profile: 'auto' }).eligible, false);
    assert.equal(isAutoRouterPermittedForUser({ config: staffCfg, isPro: true, privileged: true, profile: 'auto' }).eligible, true);
    assert.equal(isAutoRouterPermittedForUser({ config: staffCfg, isPro: true, privileged: true, profile: 'proStandard' }).eligible, false);

    const allOptCfg = { enabled: true, allowedScope: 'all', mode: 'always_optimize' };
    assert.equal(isAutoRouterPermittedForUser({ config: allOptCfg, isPro: false, privileged: false, profile: 'freeStandard' }).eligible, true);
    assert.equal(isAutoRouterPermittedForUser({ config: allOptCfg, isPro: true, privileged: true, profile: 'attendance', isAttendance: true }).eligible, false);
});

test('buildAllowedCandidates lọc đúng Free vs Pro, lượt ngày, remainingPoints và loại trùng lặp', () => {
    const aiModelConfig = {
        freeStandard: 'gemini-3.5-flash-lite',
        freeStandardExtend: 'low',
        freeAdvanced: 'gemini-3.8-flash',
        freeAdvancedExtend: 'medium',
        proStandard: 'gemini-3.6-flash',
        proStandardExtend: 'low',
        proAdvanced: 'gemini-3.6-flash',
        proAdvancedExtend: 'high',
        proReasoning: 'gemini-4-hydrogen',
        proReasoningExtend: 'high'
    };
    const quotas = { freeAdvancedLimit: 2, proAdvancedLimit: 5, proReasoningLimit: 3 };

    // Free còn lượt nâng cao và đủ Credits
    const freeCands = buildAllowedCandidates({
        isPro: false,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 1 },
        usageBar: { isUnlimited: false, remainingPoints: 50 }
    });
    assert.deepEqual(freeCands.map(c => c.tierKey), ['freeStandard', 'freeAdvanced']);
    assert.ok(freeCands.every(c => !c.tierKey.startsWith('pro')));

    // Free hết lượt nâng cao -> chỉ còn 1 bậc
    const freeCapped = buildAllowedCandidates({
        isPro: false,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 2 },
        usageBar: { isUnlimited: false, remainingPoints: 50 }
    });
    assert.deepEqual(freeCapped.map(c => c.tierKey), ['freeStandard']);

    // Pro còn 18 Credits: proStandard gemini-3.6-flash low(10) đạt; freeAdvanced gemini-3.8-flash medium(20), high(25), hydrogen(30) bị loại!
    const proBudget = buildAllowedCandidates({
        isPro: true,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 0, reasoningCount: 0 },
        usageBar: { isUnlimited: false, remainingPoints: 18 }
    });
    assert.deepEqual(proBudget.map(c => c.tierKey), ['proStandard']);

    // Pro còn 22 Credits: proStandard(10) và freeAdvanced(20) đều đạt, sắp theo cost tăng dần
    const proMidBudget = buildAllowedCandidates({
        isPro: true,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 0, reasoningCount: 0 },
        usageBar: { isUnlimited: false, remainingPoints: 22 }
    });
    assert.deepEqual(proMidBudget.map(c => c.tierKey), ['proStandard', 'freeAdvanced']);

    // Pro hết lượt reasoning -> không có proReasoning dù dư Credits, và tuyệt đối không chứa freeStandard
    const proNoRea = buildAllowedCandidates({
        isPro: true,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 0, reasoningCount: 3 },
        usageBar: { isUnlimited: false, remainingPoints: 500 }
    });
    assert.deepEqual(proNoRea.map(c => c.tierKey), ['proStandard', 'freeAdvanced', 'proAdvanced']);
    assert.ok(!proNoRea.some(c => c.tierKey === 'freeStandard'));

    // Pro hết lượt nâng cao (proAdvancedLimit) -> loại cả freeAdvanced và proAdvanced (chỉ còn proStandard, proReasoning)
    const proAdvCapped = buildAllowedCandidates({
        isPro: true,
        isUncapped: false,
        aiModelConfig,
        quotas,
        usage: { advancedCount: 5, reasoningCount: 0 },
        usageBar: { isUnlimited: false, remainingPoints: 500 }
    });
    assert.deepEqual(proAdvCapped.map(c => c.tierKey), ['proStandard', 'proReasoning']);

    // Khi freeAdvanced rẻ hơn proStandard -> tự động xếp lên đầu tiên theo cost tăng dần
    const cheapFreeAdvConfig = {
        ...aiModelConfig,
        freeAdvanced: 'gemini-3.5-flash-lite',
        freeAdvancedExtend: 'low' // 6 Credits < proStandard (10 Credits)
    };
    const proSorted = buildAllowedCandidates({
        isPro: true,
        isUncapped: true,
        aiModelConfig: cheapFreeAdvConfig,
        quotas
    });
    assert.deepEqual(proSorted.map(c => c.tierKey), ['freeAdvanced', 'proStandard', 'proAdvanced', 'proReasoning']);

    // Loại trùng lặp khi proStandard và proAdvanced dùng cùng (model, thinkingLevel)
    const dupConfig = { ...aiModelConfig, proAdvancedExtend: 'low' };
    const proDedup = buildAllowedCandidates({
        isPro: true,
        isUncapped: true,
        aiModelConfig: dupConfig,
        quotas
    });
    assert.deepEqual(proDedup.map(c => c.tierKey), ['proStandard', 'freeAdvanced', 'proReasoning']);
});

test('buildDecisionPayload chuẩn hóa ảnh, giới hạn 3 ảnh và tạo questions tương ứng', () => {
    const candidates = [
        { tierKey: 'freeStandard', criteria: 'Dễ' },
        { tierKey: 'proStandard', criteria: 'Vừa' }
    ];
    const withImgs = buildDecisionPayload({
        question: 'Giải hệ phương trình ' + 'x'.repeat(5000),
        subject: 'Toán',
        grade: '9',
        images: [
            { mimeType: 'image/jpg', data: 'data:image/jpeg;base64,AAA' },
            { mimeType: 'image/png', data: 'BBB' },
            { mimeType: 'image/webp', data: 'CCC' },
            { mimeType: 'image/png', data: 'DDD' }
        ],
        candidates
    });
    assert.equal(withImgs.hasImageParts, true);
    assert.equal(withImgs.body.model, DECISION_MODEL_ID);
    assert.equal(withImgs.body.input.length, 4); // 1 text + 3 images
    assert.equal(withImgs.body.input[1].mime_type, 'image/jpeg');
    assert.equal(withImgs.body.input[1].data, 'AAA');
    assert.ok(withImgs.body.input[0].text.length < 4300);
    assert.equal(withImgs.body.questions.visual_complexity.instructions?.length > 5, true);
    assert.equal(withImgs.body.questions.route_tier.instructions?.length > 5, true);
    assert.ok(withImgs.body.questions.deep_reasoning_needed.instructions?.length > 5);

    const textOnly = buildDecisionPayload({
        question: '1 + 1 = ?',
        subject: 'Toán',
        grade: '1',
        images: [],
        candidates
    });
    assert.equal(textOnly.hasImageParts, false);
    assert.equal(typeof textOnly.body.input, 'string');
    assert.equal(textOnly.body.questions.visual_complexity, undefined);
});

test('selectRoutedModel giữ đúng lựa chọn #1 của Decision 1 (không tự nâng bậc), hỗ trợ keep_profile và whitelist', () => {
    const candidates = [
        { tierKey: 'freeStandard', model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
        { tierKey: 'proStandard', model: 'gemini-3.6-flash', thinkingLevel: 'low' },
        { tierKey: 'proReasoning', model: 'gemini-3.8-flash', thinkingLevel: 'high' }
    ];
    const def = candidates[1];

    // Confidence >= 0.72 -> chấp nhận (hỗ trợ cả field selectedKey chuẩn REST)
    const highConf = selectRoutedModel({
        decisionResult: {
            answers: {
                route_tier: { selectedKey: 'freeStandard', confidence: 0.91, probabilities: { freeStandard: 0.91, proStandard: 0.08, proReasoning: 0.01 } },
                deep_reasoning_needed: { noul: 0.1 }
            }
        },
        candidates,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice' },
        defaultCandidate: def
    });
    assert.equal(highConf.selectedCandidate.tierKey, 'freeStandard');
    assert.equal(highConf.reason, 'choice_accepted');

    // Confidence thấp + direct_choice -> giữ đúng lựa chọn #1, KHÔNG nâng lên bậc cao hơn
    const lowDirect = selectRoutedModel({
        decisionResult: {
            answers: {
                route_tier: { choice: 'proStandard', confidence: 0.55 }
            }
        },
        candidates,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice' },
        defaultCandidate: def
    });
    assert.equal(lowDirect.selectedCandidate.tierKey, 'proStandard');
    assert.equal(lowDirect.reason, 'low_confidence_direct_choice');

    // Confidence thấp + keep_profile -> về baseline defaultCandidate
    const lowKeep = selectRoutedModel({
        decisionResult: {
            answers: {
                route_tier: { choice: 'freeStandard', confidence: 0.45 }
            }
        },
        candidates,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'keep_profile' },
        defaultCandidate: def
    });
    assert.equal(lowKeep.selectedCandidate.tierKey, 'proStandard');
    assert.equal(lowKeep.reason, 'low_confidence_keep_profile');

    // Signal noul >= 0.80 KHÔNG còn tự động nhảy bậc khỏi lựa chọn #1
    const noSignalBump = selectRoutedModel({
        decisionResult: {
            answers: {
                route_tier: { choice: 'freeStandard', confidence: 0.82 },
                deep_reasoning_needed: { noul: 0.89 }
            }
        },
        candidates,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice' },
        defaultCandidate: def
    });
    assert.equal(noSignalBump.selectedCandidate.tierKey, 'freeStandard');
    assert.equal(noSignalBump.reason, 'choice_accepted');

    // Choice ngoài whitelist -> fallback default
    const badChoice = selectRoutedModel({
        decisionResult: {
            answers: { route_tier: { choice: 'hackerUltraModel', confidence: 0.99 } }
        },
        candidates,
        autoRouterCfg: { confidenceThreshold: 0.72 },
        defaultCandidate: def
    });
    assert.equal(badChoice.selectedCandidate.tierKey, 'proStandard');
    assert.equal(badChoice.reason, 'invalid_choice_fallback');
});

test('routeWithDecisionModel gọi Decisions API, xử lý gateway fallback, image 400 retry và Fail-Open', async () => {
    const candidates = [
        { tierKey: 'freeStandard', model: 'gemini-3.5-flash-lite', thinkingLevel: 'low', criteria: 'Dễ' },
        { tierKey: 'proReasoning', model: 'gemini-3.8-flash', thinkingLevel: 'high', criteria: 'Khó' }
    ];
    const keys = [{ id: 'k1', keyHash: 'hash_1', key: 'AIzaTestKey123' }];

    // 1. Success via Gateway fallback to direct Google endpoint
    const calls = [];
    const settlements = [];
    const coord = async (action, payload) => {
        if (action === 'reserve') return { ok: true, keyHash: 'hash_1' };
        if (action === 'settle') settlements.push(payload);
        return { ok: true };
    };
    const fetchProxyThenDirect = async (url, init) => {
        calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        if (url.includes('gateway.ai.cloudflare.com')) {
            return new Response('Not Found', { status: 404 });
        }
        return Response.json({
            answers: {
                route_tier: { choice: 'proReasoning', confidence: 0.94, probabilities: { freeStandard: 0.06, proReasoning: 0.94 } },
                deep_reasoning_needed: { noul: 0.85 }
            }
        }, { status: 200 });
    };

    const res1 = await routeWithDecisionModel({}, {
        question: 'Chứng minh bất đẳng thức Cauchy',
        candidates,
        defaultCandidate: candidates[0],
        autoRouterCfg: { enabled: true, allowGatewayProxy: true, timeoutMs: 2500 },
        keys,
        gatewayUrl: 'https://gateway.ai.cloudflare.com/v1/acc/gw/google-ai-studio',
        fetchImpl: fetchProxyThenDirect,
        coordinatorImpl: coord
    });
    assert.equal(res1.routed, true);
    assert.equal(res1.selectedCandidate.tierKey, 'proReasoning');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, DIRECT_DECISIONS_ENDPOINT);
    assert.equal(calls[1].headers['x-goog-api-key'], 'AIzaTestKey123');
    assert.equal(settlements[0].outcome, 'success');
    assert.equal(settlements[0].profile, DECISION_PROFILE_KEY);

    // 2. HTTP 429 RPM -> settle 'rpm' + Fail-Open
    const settlements2 = [];
    const coord2 = async (action, payload) => {
        if (action === 'reserve') return { ok: true, keyHash: 'hash_1' };
        if (action === 'settle') settlements2.push(payload);
        return { ok: true };
    };
    const res429 = await routeWithDecisionModel({}, {
        question: 'Test 429',
        candidates,
        defaultCandidate: candidates[0],
        keys,
        fetchImpl: async () => new Response('Quota exceeded per_minute', { status: 429 }),
        coordinatorImpl: coord2
    });
    assert.equal(res429.routed, false);
    assert.match(res429.fallbackReason, /429_rpm/);
    assert.equal(settlements2[0].outcome, 'rpm');

    // 3. Timeout / network error -> settle 'failure' + Fail-Open
    const settlements3 = [];
    const coord3 = async (action, payload) => {
        if (action === 'reserve') return { ok: true, keyHash: 'hash_1' };
        if (action === 'settle') settlements3.push(payload);
        return { ok: true };
    };
    const resTimeout = await routeWithDecisionModel({}, {
        question: 'Test timeout',
        candidates,
        defaultCandidate: candidates[0],
        keys,
        fetchImpl: async () => { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; },
        coordinatorImpl: coord3
    });
    assert.equal(resTimeout.routed, false);
    assert.equal(resTimeout.fallbackReason, 'timeout');
    assert.equal(settlements3[0].outcome, 'failure');

    // 4. Image schema 400 -> retry text-only once and succeed
    const imgCalls = [];
    const resImgRetry = await routeWithDecisionModel({}, {
        question: 'Tìm x biết x^2 = 4',
        images: [{ mimeType: 'image/png', data: 'iVBORw0KGgo=' }],
        candidates,
        defaultCandidate: candidates[0],
        autoRouterCfg: { enabled: true, timeoutMs: 2500 },
        keys,
        fetchImpl: async (url, init) => {
            const parsedBody = JSON.parse(init.body);
            imgCalls.push(parsedBody);
            if (Array.isArray(parsedBody.input) && parsedBody.input.some(p => p.type === 'image')) {
                return new Response('Unsupported image schema', { status: 400 });
            }
            return Response.json({
                answers: { route_tier: { selectedKey: 'freeStandard', confidence: 0.9 } }
            }, { status: 200 });
        },
        coordinatorImpl: async action => (action === 'reserve' ? { ok: true, keyHash: 'hash_1' } : { ok: true })
    });
    assert.equal(resImgRetry.routed, true);
    assert.equal(resImgRetry.selectedCandidate.tierKey, 'freeStandard');
    assert.equal(imgCalls.length, 2);
});

test('MetricsCoordinator.settle không cộng kép gemini-decision-2 vào snapshot.total', async () => {
    const coordinator = createMockDO();
    await coordinator.ready;
    const keys = [{ keyHash: 'k_router_1' }];

    const r1 = await coordinator.reserve({ keys, model: DECISION_MODEL_ID, rpm: 200, rpd: 10000 });
    assert.equal(r1.ok, true);
    await coordinator.settle({ keyHash: 'k_router_1', model: DECISION_MODEL_ID, profile: DECISION_PROFILE_KEY, outcome: 'success', rpd: 10000 });

    const snap1 = coordinator.view();
    assert.equal(snap1.total, 0);
    assert.equal(snap1.routerTotal, 1);
    assert.equal(snap1.models[DECISION_MODEL_ID], 1);

    // Câu solve thực tế vẫn cộng snapshot.total bình thường
    await coordinator.reserve({ keys, model: 'gemini-3.6-flash', rpm: 5, rpd: 20 });
    await coordinator.settle({ keyHash: 'k_router_1', model: 'gemini-3.6-flash', profile: 'proStandard', outcome: 'success', rpd: 20 });

    const snap2 = coordinator.view();
    assert.equal(snap2.total, 1);
    assert.equal(snap2.routerTotal, 1);
    assert.equal(snap2.models['gemini-3.6-flash'], 1);
});

test('Thuật toán hiệu chỉnh đa tín hiệu (~98%): semanticKey, rubric score, bảo vệ câu nhẹ & leo bậc câu khó', () => {
    // 1. Đặc trưng cấu trúc phân biệt Trắc nghiệm A/B/C/D vs Bài tự luận 3 ý nhỏ a) b) c)
    const mcFeat = extractStructuralFeatures('Chọn đáp án đúng:\nA. 1\nB. 2\nC. 3\nD. 4', 'Toán học', 0);
    assert.equal(mcFeat.isMultipleChoice, true);
    assert.equal(mcFeat.subPartCount, 0);

    const essayFeat = extractStructuralFeatures('Cho đường tròn (O):\na) Chứng minh 4 điểm cùng thuộc đường tròn\nb) Tính góc AOB\nc) Chứng minh thẳng hàng', 'Toán học', 0);
    assert.equal(essayFeat.isMultipleChoice, false);
    assert.equal(essayFeat.subPartCount, 3);
    assert.equal(essayFeat.hasComplexMath, true);

    // 2. Build payload gắn semanticKey chuẩn và đủ 4 trục tín hiệu
    const proCands = buildAllowedCandidates({
        isPro: true,
        isUncapped: true,
        aiModelConfig: {
            freeAdvanced: 'gemini-3.5-flash-lite',
            freeAdvancedExtend: 'low',     // 6 cr -> level_1_basic
            proStandard: 'gemini-3.6-flash',
            proStandardExtend: 'low',      // 10 cr -> level_2_standard
            proAdvanced: 'gemini-3.6-flash',
            proAdvancedExtend: 'high',     // 25 cr -> level_3_advanced
            proReasoning: 'gemini-4-hydrogen',
            proReasoningExtend: 'high'     // 30 cr -> level_4_expert
        }
    });
    assert.deepEqual(proCands.map(c => c.semanticKey), [
        'level_1_basic',
        'level_2_standard',
        'level_3_advanced',
        'level_4_expert'
    ]);

    const payload = buildDecisionPayload({
        question: 'Chỉ ra biện pháp tu từ chính trong câu thơ sau và nêu ngắn gọn tác dụng',
        subject: 'Ngữ văn',
        grade: '7',
        candidates: proCands
    });
    assert.ok(payload.body.questions.route_tier.criteria.level_1_basic);
    assert.equal(payload.body.questions.route_tier.criteria.freeAdvanced, undefined);
    assert.equal(payload.body.questions.difficulty_rubric.type, 'score');
    assert.equal(payload.body.questions.difficulty_rubric.criteria.length, 4);
    assert.equal(payload.body.questions.is_trivial_or_direct.type, 'noul');
    assert.equal(payload.body.questions.is_multi_part_or_long.type, 'noul');

    // 3. Case thực tế trong ảnh (Ngữ văn 7): freeAdvanced 48% vs proStandard 44%, deep=13%, trivial=82%, rubric=0.25 -> phải giữ freeAdvanced!
    const litEasy = selectRoutedModel({
        decisionResult: {
            answers: {
                route_tier: {
                    selected: 'level_1_basic',
                    confidence: 0.48,
                    probabilities: {
                        level_1_basic: 0.48,
                        level_2_standard: 0.44,
                        level_3_advanced: 0.06,
                        level_4_expert: 0.02
                    }
                },
                difficulty_rubric: { score: 0.25, confidence: 0.85 },
                is_trivial_or_direct: { probability: 0.82 },
                is_multi_part_or_long: { probability: 0.08 },
                deep_reasoning_needed: { probability: 0.13 }
            }
        },
        candidates: proCands,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice' },
        defaultCandidate: proCands[1]
    });
    assert.equal(litEasy.selectedCandidate.tierKey, 'freeAdvanced');
    assert.equal(litEasy.rawChoice, 'freeAdvanced');
    assert.equal(litEasy.reason, 'low_confidence_direct_choice');
    assert.equal(litEasy.probabilities.freeAdvanced, 0.48);
    assert.equal(litEasy.probabilities.proStandard, 0.44);

    // 4. Khi confidence thấp và strict_choice -> giữ đúng lựa chọn #1 (proStandard), còn balanced + bài cực khó -> Decision 2 nâng bậc an toàn
    const lowConfHardInput = {
        decisionResult: {
            answers: {
                route_tier: {
                    selectedKey: 'level_2_standard',
                    confidence: 0.52,
                    probabilities: {
                        level_1_basic: 0.05,
                        level_2_standard: 0.52,
                        level_3_advanced: 0.30,
                        level_4_expert: 0.13
                    }
                },
                difficulty_rubric: { score: 2.55, confidence: 0.80 },
                is_trivial_or_direct: { probability: 0.03 },
                is_multi_part_or_long: { probability: 0.55 },
                deep_reasoning_needed: { probability: 0.88 }
            }
        },
        candidates: proCands,
        defaultCandidate: proCands[1]
    };
    const strictChoice = selectRoutedModel({
        ...lowConfHardInput,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice', calibrationMode: 'strict_choice' }
    });
    assert.equal(strictChoice.selectedCandidate.tierKey, 'proStandard');
    assert.equal(strictChoice.reason, 'low_confidence_direct_choice');
    assert.equal(strictChoice.rubricScore, 2.55);
    assert.equal(strictChoice.deepScore, 0.88);
    assert.ok(strictChoice.fusedDifficulty > 1.5);

    const balancedUpgrade = selectRoutedModel({
        ...lowConfHardInput,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice', calibrationMode: 'balanced' }
    });
    assert.equal(balancedUpgrade.selectedCandidate.tierKey, 'proAdvanced');
    assert.equal(balancedUpgrade.reason, 'decision2_balanced_upgrade_hard');
    assert.equal(balancedUpgrade.calibrationApplied, true);

    // 5. Khi Admin cấu hình đảo ngược chi phí (proStandard 10cr < freeAdvanced 20cr) -> proStandard nhận level_1_basic
    const swappedProCands = buildAllowedCandidates({
        isPro: true,
        isUncapped: true,
        aiModelConfig: {
            proStandard: 'gemini-3.6-flash',
            proStandardExtend: 'low',      // 10 cr
            freeAdvanced: 'gemini-3.8-flash',
            freeAdvancedExtend: 'medium',  // 20 cr
            proAdvanced: 'gemini-3.6-flash',
            proAdvancedExtend: 'high',     // 25 cr
            proReasoning: 'gemini-4-hydrogen',
            proReasoningExtend: 'high'     // 30 cr
        }
    });
    assert.equal(swappedProCands[0].tierKey, 'proStandard');
    assert.equal(swappedProCands[0].semanticKey, 'level_1_basic');
    assert.equal(swappedProCands[1].tierKey, 'freeAdvanced');
    assert.equal(swappedProCands[1].semanticKey, 'level_2_standard');

    // 6. Free tier khi confidence thấp: direct_choice giữ đúng level_2_advanced, keep_profile trả về baseline freeStandard
    const freeCands = buildAllowedCandidates({
        isPro: false,
        isUncapped: false,
        aiModelConfig: {
            freeStandard: 'gemini-3.5-flash-lite',
            freeStandardExtend: 'low',
            freeAdvanced: 'gemini-3.8-flash',
            freeAdvancedExtend: 'medium'
        },
        quotas: { freeAdvancedLimit: 2 }
    });
    const freeDecision = {
        answers: {
            route_tier: {
                selectedKey: 'level_2_advanced',
                confidence: 0.52,
                probabilities: { level_1_basic: 0.48, level_2_advanced: 0.52 }
            },
            difficulty_rubric: { score: 0.65 },
            is_trivial_or_direct: { probability: 0.58 },
            deep_reasoning_needed: { probability: 0.18 }
        }
    };
    const freeDirect = selectRoutedModel({
        decisionResult: freeDecision,
        candidates: freeCands,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'direct_choice' },
        defaultCandidate: freeCands[0]
    });
    assert.equal(freeDirect.selectedCandidate.tierKey, 'freeAdvanced');
    assert.equal(freeDirect.reason, 'low_confidence_direct_choice');

    const freeKeep = selectRoutedModel({
        decisionResult: freeDecision,
        candidates: freeCands,
        autoRouterCfg: { confidenceThreshold: 0.72, uncertainStrategy: 'keep_profile' },
        defaultCandidate: freeCands[0]
    });
    assert.equal(freeKeep.selectedCandidate.tierKey, 'freeStandard');
    assert.equal(freeKeep.reason, 'low_confidence_keep_profile');

    // 7. extractRubricScore suy diễn từ probabilities khi score bị thiếu
    assert.equal(Math.round(extractRubricScore({ probabilities: { '0': 0.1, '1': 0.2, '2': 0.7, '3': 0 } }) * 10) / 10, 1.6);
});

test('routeWithDecisionModel Fallback 3: tự hạ về includeSignals=false nếu HTTP 400 với rubric/noul mở rộng', async () => {
    const candidates = [
        { tierKey: 'freeAdvanced', semanticKey: 'level_1_basic', canonicalLevel: 0, model: 'gemini-3.5-flash-lite', thinkingLevel: 'low', criteria: 'Dễ' },
        { tierKey: 'proStandard', semanticKey: 'level_2_standard', canonicalLevel: 1, model: 'gemini-3.6-flash', thinkingLevel: 'low', criteria: 'Vừa' }
    ];
    const keys = [{ id: 'k1', keyHash: 'hash_1', key: 'AIzaTestKey123' }];
    const bodies = [];

    const resFallback = await routeWithDecisionModel({}, {
        question: '1 + 1 = ?',
        candidates,
        defaultCandidate: candidates[0],
        autoRouterCfg: { enabled: true, timeoutMs: 2500 },
        keys,
        fetchImpl: async (_url, init) => {
            const parsed = JSON.parse(init.body);
            bodies.push(parsed);
            if (parsed.questions?.difficulty_rubric) {
                return new Response('Unsupported question type score', { status: 400 });
            }
            return Response.json({
                answers: {
                    route_tier: { selected: 'level_1_basic', confidence: 0.92, probabilities: { level_1_basic: 0.92, level_2_standard: 0.08 } }
                }
            }, { status: 200 });
        },
        coordinatorImpl: async action => (action === 'reserve' ? { ok: true, keyHash: 'hash_1' } : { ok: true })
    });

    assert.equal(resFallback.routed, true);
    assert.equal(resFallback.selectedCandidate.tierKey, 'freeAdvanced');
    assert.equal(bodies.length, 2);
    assert.ok(bodies[0].questions.difficulty_rubric);
    assert.equal(bodies[1].questions.difficulty_rubric, undefined);
});

test('normalizeAutoRouterConfig loại bỏ upgrade_tier, getSupportedThinkingLevels chuẩn hóa chữ hoa/thường và giữ đúng thinkingLevel Admin chọn', () => {
    assert.equal(DEFAULT_AUTO_ROUTER_CONFIG.uncertainStrategy, 'direct_choice');
    assert.equal(normalizeAutoRouterConfig({ uncertainStrategy: 'upgrade_tier' }).uncertainStrategy, 'direct_choice');
    assert.equal(normalizeAutoRouterConfig({ uncertainStrategy: 'keep_profile' }).uncertainStrategy, 'keep_profile');

    assert.deepEqual(
        getSupportedThinkingLevels('Custom-Upper', [{ id: 'custom-upper', thinkingLevels: ['low', 'high'] }]),
        ['low', 'high']
    );

    const cands = buildAllowedCandidates({
        isPro: true,
        isUncapped: true,
        customGeminiModels: [{ id: 'custom-upper', thinkingLevels: ['low', 'medium', 'high', 'xhigh'] }],
        aiModelConfig: {
            freeAdvanced: 'gemini-3.5-flash-lite',
            freeAdvancedExtend: 'minimal',
            proStandard: 'gemini-3.6-flash',
            proStandardExtend: 'medium',
            proAdvanced: 'Custom-Upper',
            proAdvancedExtend: 'high',
            proReasoning: 'gemini-4-hydrogen',
            proReasoningExtend: 'xhigh'
        }
    });
    const byTier = Object.fromEntries(cands.map(c => [c.tierKey, c]));
    assert.equal(byTier.freeAdvanced.model, 'gemini-3.5-flash-lite');
    assert.equal(byTier.freeAdvanced.thinkingLevel, 'minimal');
    assert.equal(byTier.proStandard.model, 'gemini-3.6-flash');
    assert.equal(byTier.proStandard.thinkingLevel, 'medium');
    assert.equal(byTier.proAdvanced.model, 'Custom-Upper');
    assert.equal(byTier.proAdvanced.thinkingLevel, 'high');
    assert.equal(byTier.proReasoning.model, 'gemini-4-hydrogen');
    assert.equal(byTier.proReasoning.thinkingLevel, 'xhigh');
});
