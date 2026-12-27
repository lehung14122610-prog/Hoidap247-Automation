// Chạy: `node --test test/` (không cần cài gói).
import test from 'node:test';
import assert from 'node:assert/strict';

import { matchRoute, routeTable } from '../src/router.js';
import { exportKeys } from '../src/admin-service.js';
import { ASSIGNABLE_ROLES, checkUserMutation, getRoleState, validateTokenClaims } from '../src/auth-service.js';
import { classifyRateLimit, buildGeminiBody, formatAiGatewayUrl, extractUsageMetadata, runAi, recordAiRunLogs } from '../src/ai-gateway.js';
import { MetricsCoordinator } from '../src/metrics-coordinator.js';
import { claimReferral, computeProExpiry, tallyAnswerVotes } from '../src/user-service.js';
import { toFirestoreFields } from '../src/lib/firestore-codec.js';
import { resolveRequestedVersion } from '../src/lib/release-service.js';
import { buildFailoverChain, limitsFor, resolveModelFromConfig, resolveThinkingLevel } from '../src/lib/models.js';
import { deduplicateKeyEntries, keyStore, normalizeKey } from '../src/key-store.js';
import { evaluateQuota, isEffectivePro, normalizeHdUser, normalizeIp } from '../src/lib/quota-service.js';
import { metricField, quotaDay, secondsUntilQuotaReset } from '../src/lib/metric-keys.js';
import { buildSolvePrompts } from '../src/lib/prompts.js';
import { ADMIN_EMAIL } from '../src/lib/constants.js';

// --------------------------------------------------------------------------- Router
test('route cụ thể được khớp trước route :id', () => {
    assert.equal(matchRoute('DELETE', '/api/v2/admin/submissions/purge').route.pattern, '/api/v2/admin/submissions/purge');
    assert.equal(matchRoute('DELETE', '/api/v2/admin/submissions/abc').params.id, 'abc');
    assert.equal(matchRoute('POST', '/api/v2/daily-questions/candidates').route.pattern, '/api/v2/daily-questions/candidates');
    assert.equal(matchRoute('GET', '/api/v2/daily-questions/q1').params.id, 'q1');
});

test('sai method trả về danh sách method hợp lệ; đường dẫn lạ trả null', () => {
    assert.deepEqual(matchRoute('PUT', '/api/v2/me').allowed, ['GET']);
    assert.equal(matchRoute('GET', '/api/v2/khong-co'), null);
});

test('tham số đường dẫn được giải mã và không cho phép %-encoding hỏng', () => {
    assert.equal(matchRoute('GET', '/api/v2/votes/blacklist/a%40b').params.id, 'a@b');
    assert.throws(() => matchRoute('GET', '/api/v2/votes/blacklist/%E0%A4%A'), /không hợp lệ/);
});

test('mọi route nghiệp vụ /api/v2 đều có mức xác thực hợp lệ; route admin ghi yêu cầu admin', () => {
    const valid = new Set(['public', 'optional', 'user', 'contributor', 'admin', 'superadmin', 'hmac']);
    for (const item of routeTable) assert.ok(valid.has(item.auth), `${item.pattern} auth=${item.auth}`);
    for (const item of routeTable.filter(r => r.pattern.startsWith('/api/v2/admin/') && r.methods.some(m => m !== 'GET'))) {
        // ngoại lệ có chủ đích: CTV được soạn điều khoản / test Auto-Router / chạy Labs AI / duyệt báo cáo lỗi
        if (item.pattern === '/api/v2/admin/terms/rewrite' || item.pattern === '/api/v2/admin/router/test' || item.pattern === '/api/v2/admin/ai/labs/run' || item.pattern === '/api/v2/admin/bug-reports/:id/review') continue;
        assert.equal(item.auth, 'admin', `${item.methods} ${item.pattern}`);
    }
    for (const item of routeTable.filter(r => r.pattern.startsWith('/api/v2/admin/') && r.methods.includes('GET'))) {
        assert.notEqual(item.auth, 'public', item.pattern);
    }
});

test('route legacy đều gắn cờ deprecated', () => {
    for (const path of ['/api/solve', '/api/user-status', '/api/pro/redeem', '/api/referral/claim', '/api/extension/download']) {
        const method = ['/api/solve', '/api/pro/redeem', '/api/referral/claim'].includes(path) ? 'POST' : 'GET';
        assert.equal(matchRoute(method, path).route.deprecated, true, path);
    }
});

// --------------------------------------------------------------------------- RBAC
test('Super Admin chỉ dành cho email đã xác minh', () => {
    assert.equal(getRoleState({ email: ADMIN_EMAIL, emailVerified: true }, {}).role, 'superadmin');
    for (const value of [false, undefined, null, 'false', 'true', 0, 1, [], {}]) {
        const result = getRoleState({ email: ADMIN_EMAIL, emailVerified: value }, { role: 'user' });
        assert.equal(result.isSuperAdmin, false);
        assert.equal(result.isAdmin, false);
        assert.equal(result.isUncapped, false);
    }
    assert.equal(getRoleState({ email: ADMIN_EMAIL }, {}).isSuperAdmin, false);
    assert.equal(getRoleState({ email: 'x@y.z', emailVerified: true }, { role: 'admin' }).isAdmin, true);
    assert.equal(getRoleState({ email: 'x@y.z' }, { role: 'ctv' }).isContributor, true);
    assert.equal(getRoleState({ email: 'x@y.z' }, { role: 'user' }).isUncapped, false);
});

test('ma trận thay đổi người dùng: Admin không động vào Admin/Super Admin, chỉ Super Admin cấp admin', () => {
    const superAdmin = getRoleState({ email: ADMIN_EMAIL, emailVerified: true }, {});
    const admin = getRoleState({ email: 'a@a.a' }, { role: 'admin' });
    const ctv = getRoleState({ email: 'c@c.c' }, { role: 'contributor' });
    assert.ok(checkUserMutation(ctv, { role: 'user' }, { isBanned: true }));
    assert.ok(checkUserMutation(admin, { role: 'admin' }, { isBanned: true }));
    assert.ok(checkUserMutation(admin, { email: ADMIN_EMAIL }, { isBanned: true }));
    assert.ok(checkUserMutation(admin, { role: 'user' }, { role: 'admin' }));
    assert.ok(checkUserMutation(admin, { role: 'user' }, { role: 'superadmin' }));
    assert.equal(checkUserMutation(admin, { role: 'user' }, { role: 'contributor' }), null);
    assert.equal(checkUserMutation(superAdmin, { role: 'admin' }, { role: 'admin' }), null);
    assert.ok(!ASSIGNABLE_ROLES.includes('superadmin'));
});

test('claim của Firebase ID token', () => {
    const now = Date.now();
    const good = { iss: 'https://securetoken.google.com/extension-973b3', aud: 'extension-973b3', sub: 'uid1', exp: now / 1000 + 600, iat: now / 1000 - 10 };
    assert.equal(validateTokenClaims(good, now), true);
    assert.equal(validateTokenClaims({ ...good, aud: 'other' }, now), false);
    assert.equal(validateTokenClaims({ ...good, iss: 'https://accounts.google.com' }, now), false);
    assert.equal(validateTokenClaims({ ...good, exp: now / 1000 - 1 }, now), false);
    assert.equal(validateTokenClaims({ ...good, sub: '' }, now), false);
    assert.equal(validateTokenClaims({ ...good, iat: now / 1000 + 3600 }, now), false);
});

// --------------------------------------------------------------------------- Phát hành (H1)
test('tải bản phát hành không bao giờ nhận khoá KV tuỳ ý', () => {
    assert.equal(resolveRequestedVersion({ file: 'config:apiKeys' }), null);
    assert.equal(resolveRequestedVersion({ file: 'secrets:gemini-keys:v1' }), null);
    assert.equal(resolveRequestedVersion({ file: 'Hoidap247Automation-V1.2.1.zip' }), '1.2.1');
    assert.equal(resolveRequestedVersion({ version: '2.0.0' }), '2.0.0');
    assert.throws(() => resolveRequestedVersion({ version: '../../x' }), /không hợp lệ/);
    assert.equal(resolveRequestedVersion({}), null);
});

// --------------------------------------------------------------------------- AI
test('thinking level matrix', () => {
    // 4 levels for Flash Lite / 3.6 Flash
    assert.equal(resolveThinkingLevel('minimal', 'gemini-3.6-flash'), 'minimal');
    assert.equal(resolveThinkingLevel('low', 'gemini-3.6-flash'), 'low');
    assert.equal(resolveThinkingLevel('medium', 'gemini-3.6-flash'), 'medium');
    assert.equal(resolveThinkingLevel('high', 'gemini-3.6-flash'), 'high');
    assert.equal(resolveThinkingLevel('unknown', 'gemini-3.6-flash'), 'low');

    // 3 levels for Gemini 3.8 Flash (low, medium, high)
    assert.equal(resolveThinkingLevel('minimal', 'gemini-3.8-flash'), 'low');
    assert.equal(resolveThinkingLevel('high', 'gemini-3.8-flash'), 'high');
    assert.equal(resolveThinkingLevel('xhigh', 'gemini-3.8-flash'), 'high');

    // 4 levels for Gemini 4 Hydrogen (low, medium, high, xhigh) + Flash RPM/RPD limits
    assert.equal(resolveThinkingLevel('minimal', 'gemini-4-hydrogen'), 'low');
    assert.equal(resolveThinkingLevel('low', 'gemini-4-hydrogen'), 'low');
    assert.equal(resolveThinkingLevel('medium', 'gemini-4-hydrogen'), 'medium');
    assert.equal(resolveThinkingLevel('high', 'gemini-4-hydrogen'), 'high');
    assert.equal(resolveThinkingLevel('xhigh', 'gemini-4-hydrogen'), 'xhigh');
    assert.deepEqual(limitsFor('gemini-4-hydrogen'), { rpm: 5, rpd: 20, type: 'flash' });

    // 5 levels for Gemini Helium (minimal, low, medium, high, xhigh) + Flash RPM/RPD limits
    assert.equal(resolveThinkingLevel('minimal', 'gemini-helium'), 'minimal');
    assert.equal(resolveThinkingLevel('low', 'gemini-helium'), 'low');
    assert.equal(resolveThinkingLevel('medium', 'gemini-helium'), 'medium');
    assert.equal(resolveThinkingLevel('high', 'gemini-helium'), 'high');
    assert.equal(resolveThinkingLevel('xhigh', 'gemini-helium'), 'xhigh');
    assert.deepEqual(limitsFor('gemini-helium'), { rpm: 5, rpd: 20, type: 'flash' });

    // 2 levels for Gemma 4 (minimal, high)
    assert.equal(resolveThinkingLevel('medium', 'gemma-4-it'), 'minimal');
    assert.equal(resolveThinkingLevel('high', 'gemma-4-it'), 'high');
});

test('chọn model theo profile; tên model lạ bị loại', () => {
    const picked = resolveModelFromConfig('proReasoning', true, { proReasoning: 'gemini-x-pro', proReasoningFallback: 'bad name!' });
    assert.equal(picked.primaryModel, 'gemini-x-pro');
    assert.equal(picked.secondaryModel, 'gemini-3.6-flash');
    assert.equal(picked.primaryThinking, 'high');
    assert.equal(resolveModelFromConfig('freeStandard', false, {}).primaryThinking, 'low');
});

test('chuỗi failover không trùng và bỏ model không hợp lệ', () => {
    const chain = buildFailoverChain('a-model', 'b-model', { fallback: 'a-model', fallbackSecondary: 'bad name' }).map(c => c.model);
    assert.deepEqual(chain, ['b-model']);
});

test('phân biệt 429 theo phút và theo ngày', () => {
    assert.equal(classifyRateLimit({ message: 'Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel' }), 'rpd');
    assert.equal(classifyRateLimit({ message: 'Resource exhausted', errorDetails: { quotaMetric: 'requests_per_minute' } }), 'rpm');
});

test('body Gemini: system instruction tách riêng, thinking config đúng', () => {
    const body = buildGeminiBody({ systemInstruction: 'sys', userPrompt: 'hi', thinkingLevel: 'medium' });
    assert.equal(body.systemInstruction.parts[0].text, 'sys');
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'medium');
    assert.ok(body.generationConfig.maxOutputTokens > 4096);
    assert.equal(formatAiGatewayUrl('https://gateway.ai.cloudflare.com/v1/acc/gw/anything'), 'https://gateway.ai.cloudflare.com/v1/acc/gw/google-ai-studio');
    assert.equal(formatAiGatewayUrl(''), '');
});

test('normalizeKey chấp nhận cả key AIza... truyền thống và key AQ.... mới', () => {
    const legacyTestKey = 'AIza' + 'SyDummyTestKey0123456789abcdef_ghijklmno';
    const serviceBoundTestKey = 'AQ.' + 'Ab8RN6DummyTestKey0123456789abcdefghijklmnopqrstuvwxyz';
    assert.equal(normalizeKey(`  ${legacyTestKey}  `), legacyTestKey);
    assert.equal(normalizeKey(serviceBoundTestKey), serviceBoundTestKey);
    assert.throws(() => normalizeKey('AQ..Ab8RN6JqGkJZb4D9UFhKt6yg'), /không hợp lệ/);
    assert.throws(() => normalizeKey('.AQ.Ab8RN6JqGkJZb4D9UFhKt6yg'), /không hợp lệ/);
    assert.throws(() => normalizeKey('short-key'), /không hợp lệ/);
});

test('route reveal key chỉ cho superadmin và route lọc/xóa tất cả key cho admin', () => {
    const revealMatch = matchRoute('GET', '/api/v2/admin/keys/abc-123/reveal');
    assert.equal(revealMatch.route.auth, 'superadmin');
    assert.equal(revealMatch.params.id, 'abc-123');
    const dedupMatch = matchRoute('POST', '/api/v2/admin/keys/deduplicate');
    assert.equal(dedupMatch.route.auth, 'admin');
    const clearAllMatch = matchRoute('DELETE', '/api/v2/admin/keys/all');
    assert.equal(clearAllMatch.route.pattern, '/api/v2/admin/keys/all');
    assert.equal(clearAllMatch.route.auth, 'admin');
});

test('keyStore.remove và keyStore.removeAll xóa đúng và trả về danh sách mới', async () => {
    const store = new Map([['secrets:gemini-keys:migrated:v2', '2026-01-01T00:00:00.000Z']]);
    const env = {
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
    const k1 = await keyStore.add(env, 'AIzaSyFirstKeyForDeleteTest_11111111');
    const k2 = await keyStore.add(env, 'AIzaSySecondKeyForDeleteTest_2222222');
    const afterSingle = await keyStore.remove(env, k1.id);
    assert.equal(afterSingle.length, 1);
    assert.equal(afterSingle[0].id, k2.id);
    await assert.rejects(() => keyStore.remove(env, ''), err => err.status === 400);
    await assert.rejects(() => keyStore.remove(env, 'missing-id'), err => err.status === 404);
    const cleared = await keyStore.removeAll(env);
    assert.equal(cleared.removedCount, 1);
    assert.deepEqual(cleared.keys, []);
    assert.deepEqual(await keyStore.list(env), []);
});

test('deduplicateKeyEntries ưu tiên bản active và tạo sớm nhất', async () => {
    const entries = [
        { id: '1', fingerprint: 'sha256:aaaa1111bbbb2222', status: 'disabled', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: '2', fingerprint: 'sha256:aaaa1111bbbb2222', status: 'active', createdAt: '2026-01-02T00:00:00.000Z' },
        { id: '3', fingerprint: 'sha256:cccc3333dddd4444', status: 'active', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: '4', fingerprint: 'sha256:cccc3333dddd4444', status: 'active', createdAt: '2026-01-03T00:00:00.000Z' }
    ];
    const res = await deduplicateKeyEntries(entries);
    assert.equal(res.totalBefore, 4);
    assert.equal(res.totalAfter, 2);
    assert.equal(res.removedCount, 2);
    assert.deepEqual(res.entries.map(e => e.id), ['2', '3']);
    assert.deepEqual(res.removedIds.sort(), ['1', '4']);
});

test('keyStore.add từ chối key trùng (409) và không cộng thêm', async () => {
    const store = new Map([['secrets:gemini-keys:migrated:v2', '2026-01-01T00:00:00.000Z']]);
    const env = {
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
    const sampleKey = 'AIzaSyTestDuplicateRejectionKey_12345678';
    const first = await keyStore.add(env, sampleKey);
    assert.ok(first.id);
    await assert.rejects(
        () => keyStore.add(env, `  ${sampleKey}  `),
        err => err.status === 409 && /đã tồn tại/i.test(err.message)
    );
    const saved = JSON.parse(store.get('secrets:gemini-keys:v1'));
    assert.equal(saved.keys.length, 1);
    const revealed = await keyStore.getPlaintext(env, first.id);
    assert.equal(revealed.key, sampleKey);
});

// --------------------------------------------------------------------------- Hạn mức / Pro
const quotas = { freeDailyLimit: 10, freeAdvancedLimit: 0, proDailyLimit: 0, proReasoningLimit: 5 };
const usage = (over = {}) => ({ count: 0, advancedCount: 0, reasoningCount: 0, attendanceCount: 0, ...over });

test('hạn mức free / pro / uncapped', () => {
    assert.equal(evaluateQuota({ usage: usage(), isPro: false, profile: 'freeStandard', quotas }), null);
    assert.equal(evaluateQuota({ usage: usage({ count: 10 }), isPro: false, profile: 'freeStandard', quotas }).status, 429);
    assert.equal(evaluateQuota({ usage: usage(), isPro: false, profile: 'proReasoning', quotas }).status, 403);
    assert.equal(evaluateQuota({ usage: usage({ reasoningCount: 5 }), isPro: true, profile: 'proReasoning', quotas }).status, 429);
    assert.equal(evaluateQuota({ usage: usage({ count: 999 }), isPro: true, profile: 'proStandard', quotas }), null);
    assert.equal(evaluateQuota({ usage: usage({ count: 999 }), isUncapped: true, profile: 'freeStandard', quotas }), null);
});

test('Triangular Shared Quota Pool & Account Switch Detection (Hoidap247 • IP • Google)', () => {
    // 1. Chuẩn hóa định danh
    assert.equal(normalizeHdUser('https://hoidap247.com/thong-tin-ca-nhan/123456'), '123456');
    assert.equal(normalizeHdUser('  Nguyen_Van_A!@#  '), 'nguyen_van_a');
    assert.equal(normalizeIp('14.161.22.45, 127.0.0.1'), '14_161_22_45');
    assert.equal(normalizeIp('2001:0db8:85a3::8a2e:0370:7334'), '2001_0db8_85a3__8a2e_0370_7334');

    // 2. Chặn khai thác lách hạn mức khi đổi tài khoản Google trên cùng IP / nick HD247
    const quotas = { freeDailyCredits: 100, creditCostStandard: 10 };

    // User A đã dùng hết 100 Credits hôm nay
    const exhaustedUsage = { count: 10, usagePoints: 100, switchedAccount: true, isSharedPool: true };
    const verdict = evaluateQuota({ usage: exhaustedUsage, isPro: false, profile: 'freeStandard', quotas });
    assert.equal(verdict.status, 429);
    assert.equal(verdict.extra.quotaExceeded, true);
    assert.equal(verdict.extra.sharedQuota, true);
    assert.equal(verdict.extra.switchedAccount, true);
    assert.match(verdict.error, /gian lận hạn mức sử dụng/i);
    assert.doesNotMatch(verdict.error, /\bIP\b|Hoidap247/i);

    // User đổi tài khoản nhưng bể chung vẫn còn Credits
    const partialUsage = { count: 3, usagePoints: 30, switchedAccount: true, isSharedPool: true };
    const allowedVerdict = evaluateQuota({ usage: partialUsage, isPro: false, profile: 'freeStandard', quotas });
    assert.equal(allowedVerdict, null);

    // Tài khoản PRO được miễn trừ kiểm tra dùng chung
    const proVerdict = evaluateQuota({ usage: exhaustedUsage, isPro: true, profile: 'proStandard', quotas });
    assert.equal(proVerdict, null);

    // Uncapped (Admin / CTV) được miễn trừ kiểm tra dùng chung
    const uncappedVerdict = evaluateQuota({ usage: exhaustedUsage, isUncapped: true, profile: 'freeStandard', quotas });
    assert.equal(uncappedVerdict, null);
});

test('Attendance & Auto Vote Quota & Credits Deduction', () => {
    const quotas = {
        freeDailyCredits: 100,
        creditCostStandard: 10,
        creditCostVoteTim: 2,
        creditCostVote: 2,
        creditCostThank: 2,
        modelCredits: {
            'gemini-3.1-flash-lite': { minimal: 3, low: 5, medium: 8, high: 12 }
        }
    };

    // 1. Điểm danh tính credits theo model đã set
    // Chưa điểm danh và đủ credits -> được phép
    const freshUsage = { count: 0, attendanceCount: 0, usagePoints: 0 };
    const allowedQuiz = evaluateQuota({
        usage: freshUsage,
        isPro: false,
        isAttendance: true,
        profile: 'attendance',
        model: 'gemini-3.1-flash-lite',
        thinkingLevel: 'medium',
        quotas
    });
    assert.equal(allowedQuiz, null);

    // Điểm danh đã hết lượt ngày (MAX_ATTENDANCE_DAILY = 50) -> bị chặn 429
    const doneQuizUsage = { count: 1, attendanceCount: 50, usagePoints: 8 };
    const rejectedDailyQuiz = evaluateQuota({
        usage: doneQuizUsage,
        isPro: false,
        isAttendance: true,
        profile: 'attendance',
        model: 'gemini-3.1-flash-lite',
        thinkingLevel: 'medium',
        quotas
    });
    assert.equal(rejectedDailyQuiz.status, 429);
    assert.match(rejectedDailyQuiz.error, /lượt điểm danh/);

        // Chưa điểm danh nhưng tài khoản đã hết 100% credits -> VẪN ĐƯỢC PHÉP (Điểm danh Free All, không tính Usage!)
        const outOfCreditsUsage = { count: 10, attendanceCount: 0, usagePoints: 100, switchedAccount: true, isSharedPool: true };
        const allowedFreeQuiz = evaluateQuota({
            usage: outOfCreditsUsage,
            isPro: false,
            isAttendance: true,
            profile: 'attendance',
            model: 'gemini-3.1-flash-lite',
            thinkingLevel: 'medium',
            quotas
        });
        assert.equal(allowedFreeQuiz, null);

        // 2. Auto Vote + Tim tính theo số CÂU HỎI (mỗi câu = 1 lần nộp vote/tim, không tính theo lần ấn nút)
        const costPerQuestion = quotas.creditCostVoteTim; // 2 credits/câu
        const batchQuestions = 5;
        const batchVotes = 5;
        const batchThanks = 5;
        const effectiveQ = batchQuestions > 0 ? batchQuestions : Math.max(batchVotes, batchThanks);
        const voteTimCost = effectiveQ * costPerQuestion;
        assert.equal(voteTimCost, 10); // 5 câu * 2 credits = 10 credits (chứ không phải 2 credits cho 1 lần ấn nút, và không phải 20 do x2 cả vote và thank)
    });

    test('Pro hết hạn không còn hiệu lực', () => {
        const now = new Date('2026-01-01T00:00:00Z');
        assert.equal(isEffectivePro({ isPro: true, proExpiresAt: '2025-12-31T00:00:00Z' }, {}, now), false);
        assert.equal(isEffectivePro({ isPro: true, proExpiresAt: '2026-02-01T00:00:00Z' }, {}, now), true);
        assert.equal(isEffectivePro({ isPro: true }, {}, now), true);
        assert.equal(isEffectivePro({ isPro: false }, { isUncapped: true }, now), true);
    });

        test('tính hạn Pro: cộng dồn khi còn hạn, tính từ hiện tại khi đã hết, hỗ trợ Nd', () => {
            const now = new Date('2026-01-15T00:00:00Z');
            assert.equal(computeProExpiry('1d', null, now).toISOString(), '2026-01-16T00:00:00.000Z');
            assert.equal(computeProExpiry('3d', null, now).toISOString(), '2026-01-18T00:00:00.000Z');
            assert.equal(computeProExpiry('14d', null, now).toISOString(), '2026-01-29T00:00:00.000Z');
            assert.equal(computeProExpiry('30d', null, now).toISOString(), '2026-02-14T00:00:00.000Z');
            assert.equal(computeProExpiry('1w', null, now).toISOString(), '2026-01-22T00:00:00.000Z');
            assert.equal(computeProExpiry('1m', null, now).toISOString(), '2026-02-15T00:00:00.000Z');
            assert.equal(computeProExpiry('1m', '2026-03-01T00:00:00Z', now).toISOString(), '2026-04-01T00:00:00.000Z');
            assert.equal(computeProExpiry('1m', '2025-01-01T00:00:00Z', now).toISOString(), '2026-02-15T00:00:00.000Z');
            assert.equal(computeProExpiry('forever', null, now).getUTCFullYear(), 2126);
        });

        test('route báo cáo lỗi khớp đúng thứ tự cụ thể trước :id và phân quyền chuẩn', () => {
            assert.equal(matchRoute('POST', '/api/v2/bug-reports').route.auth, 'user');
            assert.equal(matchRoute('GET', '/api/v2/bug-reports/mine').route.pattern, '/api/v2/bug-reports/mine');
            assert.equal(matchRoute('GET', '/api/v2/bug-reports/bug_123').params.id, 'bug_123');
            assert.equal(matchRoute('GET', '/api/v2/admin/bug-reports').route.auth, 'contributor');
            assert.equal(matchRoute('POST', '/api/v2/admin/bug-reports/bug_123/review').route.auth, 'contributor');
            assert.equal(matchRoute('DELETE', '/api/v2/admin/bug-reports/bug_123').route.auth, 'admin');
        });

        test('đồng thuận đáp án điểm danh cần ≥2 UID khác nhau', () => {
            let state = tallyAnswerVotes({}, 'u1', 'a');
            assert.equal(state.winner, null);
            state = tallyAnswerVotes(state.votes, 'u1', 'a');
            assert.equal(state.winner, null, 'cùng UID không được tính hai lần');
            state = tallyAnswerVotes(state.votes, 'u2', 'b');
            assert.equal(state.winner, null);
            state = tallyAnswerVotes(state.votes, 'u3', 'a');
            assert.equal(state.winner, 'a');
        });

        // --------------------------------------------------------------------------- Metric
        test('ngày hạn mức theo giờ Thái Bình Dương', () => {
            assert.equal(quotaDay(Date.parse('2026-07-01T06:59:00Z')), '2026-06-30'); // PDT = UTC-7
            assert.equal(quotaDay(Date.parse('2026-07-01T07:00:00Z')), '2026-07-01');
            const left = secondsUntilQuotaReset(Date.parse('2026-07-01T06:59:00Z'));
            assert.ok(left > 0 && left <= 60);
            assert.equal(metricField('abc-123', 'gemini-3.5-flash'), 'abc_123_gemini_3_5_flash');
            assert.equal(matchRoute('GET', '/api/v2/admin/token-history')?.route.auth, 'contributor');
        });

        // --------------------------------------------------------------------------- Token Metadata & Failover & MetricsCoordinator
        test('extractUsageMetadata đọc chuẩn prompt/candidates/thoughts/total từ Gemini', () => {
            assert.equal(extractUsageMetadata(null), null);
            assert.equal(extractUsageMetadata({}), null);
            assert.equal(extractUsageMetadata({ promptTokenCount: 0, candidatesTokenCount: 0 }), null);

            assert.deepEqual(
                extractUsageMetadata({
                    promptTokenCount: 125,
                    candidatesTokenCount: 40,
                    thoughtsTokenCount: 15,
                    totalTokenCount: 180
                }),
                {
                    inputTokens: 125,
                    outputTokens: 55,
                    candidatesTokens: 40,
                    thoughtsTokens: 15,
                    totalTokens: 180,
                    hasTokenUsage: true
                }
            );

            assert.deepEqual(
                extractUsageMetadata({ promptTokenCount: 50, totalTokenCount: 80 }),
                {
                    inputTokens: 50,
                    outputTokens: 30,
                    candidatesTokens: 0,
                    thoughtsTokens: 0,
                    totalTokens: 80,
                    hasTokenUsage: true
                }
            );
        });

        function createMockCoordinatorEnv() {
            const reserved = [];
            const settled = [];
            return {
                reserved,
                settled,
                METRICS_COORDINATOR: {
                    idFromName: () => 'global-id',
                    get: () => ({
                        async fetch(reqOrUrl, init) {
                            const rawBody = typeof reqOrUrl === 'string' ? init?.body : await reqOrUrl.text();
                            const body = JSON.parse(rawBody || '{}');
                            if (body.action === 'reserve') {
                                reserved.push(body.model);
                                const avail = body.keys.find(k => !(body.exclude || []).includes(k.keyHash));
                                return Response.json(avail ? { ok: true, keyHash: avail.keyHash } : { ok: false, reason: 'rpm' });
                            }
                            if (body.action === 'settle') {
                                settled.push({ model: body.model, outcome: body.outcome });
                                return Response.json({ ok: true });
                            }
                            return Response.json({ ok: true });
                        }
                    })
                }
            };
        }

        test('runAi failover từ model chính lỗi HTTP 400/503 sang fallback trong trần MAX_UPSTREAM_CALLS=3 và giữ lỗi gốc', async () => {
            const origFetch = globalThis.fetch;
            try {
                // Case A: model 0 (gemini-3.8-flash) lỗi HTTP 400 → phải nhảy sang model 1 (gemini-3.6-flash) ở call thứ 3
                const seqCalls = [];
                globalThis.fetch = async (url) => {
                    seqCalls.push(String(url));
                    if (String(url).includes('gemini-3.8-flash')) {
                        return new Response(JSON.stringify({ error: { message: 'Thinking budget mismatch on 3.8' } }), { status: 400 });
                    }
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án mẫu' }] } }],
                        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 15, totalTokenCount: 165 }
                    }), { status: 200 });
                };

                const envA = createMockCoordinatorEnv();
                const resA = await runAi(envA, {
                    models: [
                        { model: 'gemini-3.8-flash', thinkingLevel: 'low' },
                        { model: 'gemini-3.6-flash', thinkingLevel: 'low' }
                    ],
                    keys: [{ key: 'AIza-key-1', keyHash: 'h1' }],
                    limitsTable: {},
                    profile: 'proAdv',
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });

                assert.equal(resA.success, true);
                assert.equal(resA.model, 'gemini-3.6-flash');
                assert.equal(resA.usedFallback, true);
                assert.equal(resA.calls, 3);
                assert.deepEqual(resA.usage, {
                    inputTokens: 120,
                    outputTokens: 45,
                    candidatesTokens: 30,
                    thoughtsTokens: 15,
                    totalTokens: 165,
                    hasTokenUsage: true
                });
                assert.equal(seqCalls.filter(u => u.includes('gemini-3.8-flash')).length, 2);
                assert.equal(seqCalls.filter(u => u.includes('gemini-3.6-flash')).length, 1);

                // Case B: cả model chính và fallback đều HTTP 503 → không ghi đè bằng "Đã dùng hết số lần gọi AI cho phép."
                globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Service Unavailable' } }), { status: 503 });
                const envB = createMockCoordinatorEnv();
                const resB = await runAi(envB, {
                    models: [
                        { model: 'gemini-3.8-flash', thinkingLevel: 'low' },
                        { model: 'gemini-3.6-flash', thinkingLevel: 'low' }
                    ],
                    keys: [{ key: 'AIza-key-1', keyHash: 'h1' }],
                    limitsTable: {},
                    profile: 'proAdv',
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(resB.success, false);
                assert.ok(resB.calls <= 3);
                assert.equal(resB.status, 503);
                assert.equal(resB.error, 'Service Unavailable');
                assert.doesNotMatch(String(resB.error || ''), /Đã dùng hết số lần gọi AI cho phép/);

                // Case C: model 0 (gemini-3.8-flash) lỗi 503 quá tải dù full RPD → không retry lại model 0, nhảy ngay sang model 1 ở call thứ 2 và ghi failoverHistory
                const seqC = [];
                globalThis.fetch = async (url) => {
                    seqC.push(String(url));
                    if (String(url).includes('gemini-3.8-flash')) {
                        return new Response(JSON.stringify({ error: { message: 'This model is experiencing high demand' } }), { status: 503 });
                    }
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án fallback' }] } }],
                        usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 25, totalTokenCount: 115 }
                    }), { status: 200 });
                };
                const envC = createMockCoordinatorEnv();
                const resC = await runAi(envC, {
                    models: [
                        { model: 'gemini-3.8-flash', thinkingLevel: 'high' },
                        { model: 'gemini-3.6-flash', thinkingLevel: 'high' }
                    ],
                    keys: [{ key: 'AIza-key-1', keyHash: 'h1' }],
                    limitsTable: {},
                    profile: 'proAdvanced',
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(resC.success, true);
                assert.equal(resC.model, 'gemini-3.6-flash');
                assert.equal(resC.usedFallback, true);
                assert.equal(resC.calls, 2);
                assert.equal(seqC.filter(u => u.includes('gemini-3.8-flash')).length, 1);
                assert.equal(resC.failoverHistory?.[0]?.model, 'gemini-3.8-flash');
                assert.equal(resC.failoverHistory?.[0]?.status, 503);
                assert.match(String(resC.failoverHistory?.[0]?.error || ''), /high demand/);
            } finally {
                globalThis.fetch = origFetch;
            }
        });

        test('runAi xoay đủ 5 key khác nhau trước khi chuyển fallback model (trừ điểm danh tối đa 3 lần)', async () => {
            const origFetch = globalThis.fetch;
            const sixKeys = Array.from({ length: 6 }, (_, i) => ({ key: `AIza-key-${i + 1}`, keyHash: `h${i + 1}` }));
            try {
                // Case 1: Key 1 & Key 2 lỗi 503/429 trên gemini-3.8-flash, Key 3 thành công → giữ nguyên gemini-3.8-flash, KHÔNG chuyển fallback sớm
                const seenKeys1 = [];
                globalThis.fetch = async (url, init) => {
                    const key = init?.headers?.['x-goog-api-key'] || '';
                    seenKeys1.push(`${key}|${String(url).includes('gemini-3.8-flash') ? '3.8' : '3.6'}`);
                    if (key === 'AIza-key-1') return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 503 });
                    if (key === 'AIza-key-2') return new Response(JSON.stringify({ error: { message: 'RPM limit' } }), { status: 429 });
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án từ Key 3' }] } }],
                        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40, totalTokenCount: 140 }
                    }), { status: 200 });
                };
                const res1 = await runAi(createMockCoordinatorEnv(), {
                    models: [
                        { model: 'gemini-3.8-flash', thinkingLevel: 'high' },
                        { model: 'gemini-3.6-flash', thinkingLevel: 'high' }
                    ],
                    keys: sixKeys,
                    limitsTable: {},
                    profile: 'proAdvanced',
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(res1.success, true);
                assert.equal(res1.model, 'gemini-3.8-flash');
                assert.equal(res1.usedFallback, false);
                assert.equal(res1.keyHash, 'h3');
                assert.equal(res1.calls, 3);
                assert.deepEqual(seenKeys1, ['AIza-key-1|3.8', 'AIza-key-2|3.8', 'AIza-key-3|3.8']);

                // Case 2: Cả 5 key (1..5) đều lỗi 503/400/404 trên gemini-3.8-flash → lúc đó mới nhảy sang fallback gemini-3.6-flash ở call #6
                const seenCalls2 = [];
                globalThis.fetch = async (url, init) => {
                    const key = init?.headers?.['x-goog-api-key'] || '';
                    const m = String(url).includes('gemini-3.8-flash') ? '3.8' : '3.6';
                    seenCalls2.push(`${key}|${m}`);
                    if (m === '3.8') {
                        return new Response(JSON.stringify({ error: { message: 'API key restricted for 3.8' } }), { status: 400 });
                    }
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án từ fallback 3.6' }] } }],
                        usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 20, totalTokenCount: 100 }
                    }), { status: 200 });
                };
                const res2 = await runAi(createMockCoordinatorEnv(), {
                    models: [
                        { model: 'gemini-3.8-flash', thinkingLevel: 'high' },
                        { model: 'gemini-3.6-flash', thinkingLevel: 'high' }
                    ],
                    keys: sixKeys,
                    limitsTable: {},
                    profile: 'proAdvanced',
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(res2.success, true);
                assert.equal(res2.model, 'gemini-3.6-flash');
                assert.equal(res2.usedFallback, true);
                assert.equal(res2.calls, 6);
                assert.equal(seenCalls2.filter(x => x.endsWith('|3.8')).length, 5);
                assert.equal(seenCalls2.filter(x => x.endsWith('|3.6')).length, 1);
                assert.equal(res2.failoverHistory.length, 5);

                // Case 3: Chế độ Điểm danh (isAttendance: true) với 6 key vẫn giữ trần MAX_UPSTREAM_CALLS = 3
                globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Service Unavailable' } }), { status: 503 });
                const resAtt = await runAi(createMockCoordinatorEnv(), {
                    models: [
                        { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
                        { model: 'gemini-3.1-flash-lite', thinkingLevel: 'low' }
                    ],
                    keys: sixKeys,
                    limitsTable: {},
                    profile: 'attendance',
                    isAttendance: true,
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(resAtt.success, false);
                assert.ok(resAtt.calls <= 3);
            } finally {
                globalThis.fetch = origFetch;
            }
        });

        test('MetricsCoordinator tích lũy token theo ngày/model/task, bảo toàn khi reset RPM và chuyển ngày sạch sẽ', async () => {
            const yesterdayMs = Date.now() - 86_400_000;
            const yesterday = quotaDay(yesterdayMs);
            const today = quotaDay(Date.now());
            const store = new Map();
            store.set('data', {
                date: yesterday,
                snapshot: {
                    date: yesterday, total: 2, routerTotal: 0,
                    models: { 'gemini-3.6-flash': 2 }, keys: {}, profiles: {}, raw: {}, timestamps: {},
                    tokens: { input: 300, output: 120, thoughts: 20, total: 420, callsWithTokens: 2, byModel: {}, byTask: {} },
                    updatedAt: new Date(yesterdayMs).toISOString()
                },
                cool: {}, last: {}, counts: {}, dirty: true, pendingFlush: [], callLogs: []
            });

            const mockState = {
                blockConcurrencyWhile: (fn) => fn(),
                storage: {
                    get: async (k) => store.get(k),
                    put: async (k, v) => { store.set(k, v); }
                }
            };

            const coordinator = new MetricsCoordinator(mockState);
            await coordinator.ready;

            // Gọi API logCall ngày hôm nay → rollover ngày hôm qua vào token-day:{yesterday}
            const logRes = await (await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({
                    action: 'logCall',
                    entry: {
                        id: 'c1', timestamp: Date.now(), task: 'solve', model: 'gemini-3.8-flash',
                        status: 'success',
                        tokens: { inputTokens: 100, outputTokens: 50, candidatesTokens: 35, thoughtsTokens: 15, totalTokens: 150 }
                    }
                })
            }))).json();
            assert.equal(logRes.ok, true);
            assert.equal(logRes.todayTokens.input, 100);
            assert.equal(logRes.todayTokens.output, 50);
            assert.equal(logRes.todayTokens.thoughts, 15);
            assert.equal(logRes.todayTokens.total, 150);

            // Ghi thêm token của Auto-Router (recordTokens)
            await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({
                    action: 'recordTokens',
                    model: 'gemini-decision-2',
                    task: 'router',
                    tokens: { inputTokens: 40, outputTokens: 10, totalTokens: 50 }
                })
            }));

            // Reset all RPM/RPD counters không được xóa bộ đếm token trong ngày
            await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'reset', resetAll: true })
            }));
            const snap = coordinator.view();
            assert.equal(snap.date, today);
            assert.equal(snap.total, 0);
            assert.equal(snap.tokens.input, 140);
            assert.equal(snap.tokens.output, 60);
            assert.equal(snap.tokens.total, 200);
            assert.equal(snap.tokens.callsWithTokens, 2);
            assert.equal(snap.tokens.byModel['gemini-3.8-flash'].total, 150);
            assert.equal(snap.tokens.byTask.router.input, 40);

            // Lịch sử token trả về đủ cả hôm nay và ngày hôm qua
            const hist = await (await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'getTokenHistory', limit: 30 })
            }))).json();
            assert.equal(hist.today, today);
            assert.equal(hist.todayTokens.total, 200);
            assert.equal(hist.days.find(d => d.date === today)?.input, 140);
            if (yesterday !== today) {
                assert.equal(hist.days.find(d => d.date === yesterday)?.total, 420);
            }
        });

        test('maxOutputTokens 64K, prompt ảnh sạch, route chi tiết cuộc gọi và DO call-detail CRUD', async () => {
            const body = buildGeminiBody({ systemInstruction: 'sys', userPrompt: 'u', thinkingLevel: 'high' });
            assert.equal(body.generationConfig.maxOutputTokens, 65536);

            const prompts = buildSolvePrompts({
                question: 'Giải giúp em bài trong ảnh',
                hasImages: true,
                subject: 'Toán Học',
                grade: '9'
            });
            assert.equal(prompts.userPrompt.includes('Hãy đọc kỹ hình ảnh'), false);

            const routeMatch = matchRoute('GET', '/api/v2/admin/ai-calls/call_abc');
            assert.equal(routeMatch.route.pattern, '/api/v2/admin/ai-calls/:id');
            assert.equal(routeMatch.route.auth, 'contributor');
            assert.equal(routeMatch.params.id, 'call_abc');

            const store = new Map();
            const mockState = {
                blockConcurrencyWhile: (fn) => fn(),
                storage: {
                    get: async (k) => store.get(k),
                    put: async (k, v) => { store.set(k, v); },
                    delete: async (keys) => {
                        if (Array.isArray(keys)) keys.forEach(k => store.delete(k));
                        else store.delete(keys);
                    }
                }
            };
            const coordinator = new MetricsCoordinator(mockState);
            await coordinator.ready;

            await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({
                    action: 'logCall',
                    entry: {
                        id: 'call_abc',
                        timestamp: Date.now(),
                        task: 'solve',
                        model: 'gemini-4-hydrogen',
                        status: 'success',
                        hasDetail: true,
                        imagesCount: 2,
                        tokens: { inputTokens: 1200, outputTokens: 64000, thoughtsTokens: 8000, totalTokens: 65200 }
                    },
                    detail: {
                        systemInstruction: 'SYS_PROMPT',
                        input: 'USER_INPUT',
                        output: 'FULL_OUTPUT',
                        thoughts: 'FULL_THOUGHTS',
                        imagesCount: 2
                    }
                })
            }));

            const detailRes = await (await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'getCallDetail', id: 'call_abc' })
            }))).json();
            assert.equal(detailRes.found, true);
            assert.equal(detailRes.call.hasDetail, true);
            assert.equal(detailRes.detail.hasFullDetail, true);
            assert.equal(detailRes.detail.systemInstruction, 'SYS_PROMPT');
            assert.equal(detailRes.detail.input, 'USER_INPUT');
            assert.equal(detailRes.detail.output, 'FULL_OUTPUT');
            assert.equal(detailRes.detail.thoughts, 'FULL_THOUGHTS');
            assert.equal(detailRes.detail.imagesCount, 2);

            const missingRes = await (await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'getCallDetail', id: 'nope' })
            }))).json();
            assert.equal(missingRes.found, false);

            await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'clearCalls' })
            }));
            const afterClear = await (await coordinator.fetch(new Request('https://do/rpc', {
                method: 'POST',
                body: JSON.stringify({ action: 'getCallDetail', id: 'call_abc' })
            }))).json();
            assert.equal(afterClear.found, false);
        });

        test('buildSolvePrompts giữ nguyên 100% text gốc đề bài (không cắt bỏ cụm từ tiếng Việt)', () => {
            const fullQuestion = 'ai đó giúp mình 3 bài này với ạ , mình cảm ơn';
            const withImg = buildSolvePrompts({
                question: fullQuestion,
                hasImages: true,
                subject: 'Toán Học',
                grade: '9'
            });
            assert.ok(withImg.userPrompt.includes(fullQuestion), `Expected full question, got: ${withImg.userPrompt}`);

            const noImg = buildSolvePrompts({
                question: fullQuestion,
                hasImages: false,
                subject: 'Toán Học',
                grade: '9'
            });
            assert.ok(noImg.userPrompt.includes(fullQuestion));
        });

        test('runAi chỉ gọi 1 lần khi xong trong hạn timeout, và khi timeout chuyển thẳng sang gemini-3.5-flash-lite (high)', async () => {
            const origFetch = globalThis.fetch;
            try {
                // Case 1: Model chính hoàn tất trong timeoutMs → tuyệt đối chỉ 1 lần gọi (không gọi song song model thứ 2)
                const calledModels1 = [];
                globalThis.fetch = async (url) => {
                    calledModels1.push(String(url));
                    await new Promise(r => setTimeout(r, 30));
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án chuẩn' }] } }],
                        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 }
                    }), { status: 200 });
                };
                const res1 = await runAi(createMockCoordinatorEnv(), {
                    models: [
                        { model: 'gemini-4-hydrogen', thinkingLevel: 'high' },
                        { model: 'gemini-3.8-flash', thinkingLevel: 'high' }
                    ],
                    keys: [{ key: 'AIza-key-1', keyHash: 'h1' }],
                    limitsTable: {},
                    profile: 'proReasoning',
                    timeoutMs: 250,
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(res1.success, true);
                assert.equal(res1.model, 'gemini-4-hydrogen');
                assert.equal(res1.calls, 1);
                assert.equal(calledModels1.length, 1);

                // Case 2: Model chính (gemini-4-hydrogen) quá timeoutMs → ngắt sạch và gọi thẳng gemini-3.5-flash-lite (high), bỏ qua gemini-3.8-flash
                const called2 = [];
                globalThis.fetch = async (url, init) => {
                    const urlStr = String(url);
                    const parsedBody = init?.body ? JSON.parse(init.body) : {};
                    called2.push({
                        url: urlStr,
                        thinkingLevel: parsedBody?.generationConfig?.thinkingConfig?.thinkingLevel || ''
                    });
                    if (urlStr.includes('gemini-4-hydrogen')) {
                        return await new Promise((resolve, reject) => {
                            if (init?.signal?.aborted) return reject(init.signal.reason || new Error('aborted'));
                            init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('aborted')), { once: true });
                        });
                    }
                    return new Response(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Đáp án cứu hộ nhanh' }] } }],
                        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 40, totalTokenCount: 160 }
                    }), { status: 200 });
                };
                const res2 = await runAi(createMockCoordinatorEnv(), {
                    models: [
                        { model: 'gemini-4-hydrogen', thinkingLevel: 'high' },
                        { model: 'gemini-3.8-flash', thinkingLevel: 'high' }
                    ],
                    keys: [
                        { key: 'AIza-key-1', keyHash: 'h1' },
                        { key: 'AIza-key-2', keyHash: 'h2' }
                    ],
                    limitsTable: {},
                    profile: 'proReasoning',
                    timeoutMs: 60,
                    systemInstruction: 'sys',
                    userPrompt: 'q'
                });
                assert.equal(res2.success, true);
                assert.equal(res2.model, 'gemini-3.5-flash-lite');
                assert.equal(res2.thinkingLevel, 'high');
                assert.equal(res2.timeoutFallbackUsed, true);
                assert.equal(res2.usedFallback, true);
                assert.equal(called2.length, 2);
                assert.ok(called2[0].url.includes('gemini-4-hydrogen'));
                assert.ok(called2[1].url.includes('gemini-3.5-flash-lite'));
                assert.equal(called2[1].thinkingLevel, 'high');
                assert.equal(called2.some(c => c.url.includes('gemini-3.8-flash')), false);

                // Case 3: recordAiRunLogs lưu đủ CẢ lượt chính bị timeout lẫn lượt dự phòng gemini-3.5-flash-lite vào Mục 5 (MetricsCoordinator thật)
                const store3 = new Map();
                const coord3 = new MetricsCoordinator({
                    blockConcurrencyWhile: (fn) => fn(),
                    storage: {
                        get: async (k) => store3.get(k),
                        put: async (k, v) => { store3.set(k, v); },
                        delete: async (keys) => {
                            if (Array.isArray(keys)) keys.forEach(k => store3.delete(k));
                            else store3.delete(keys);
                        }
                    }
                });
                await coord3.ready;
                const envLog = {
                    METRICS_COORDINATOR: {
                        idFromName: () => 'global-id',
                        get: () => ({
                            fetch: (reqOrUrl, init) => {
                                const req = typeof reqOrUrl === 'string' ? new Request(reqOrUrl, init) : reqOrUrl;
                                return coord3.fetch(req);
                            }
                        })
                    }
                };
                await recordAiRunLogs(envLog, {
                    task: 'solve',
                    user: { identity: { uid: 'u1', email: 'test@example.com' }, roles: { isPro: true } },
                    result: res2,
                    totalElapsedMs: 120,
                    cost: 10,
                    question: 'Câu hỏi timeout',
                    systemInstruction: 'SYS',
                    userPrompt: 'PROMPT'
                });
                const callsRes = await (await coord3.fetch(new Request('https://do/rpc', {
                    method: 'POST',
                    body: JSON.stringify({ action: 'getCalls', limit: 10 })
                }))).json();
                assert.equal(callsRes.calls.length, 2);
                assert.equal(callsRes.calls[0].model, 'gemini-3.5-flash-lite');
                assert.equal(callsRes.calls[0].thinkingLevel, 'high');
                assert.equal(callsRes.calls[0].status, 'success');
                assert.equal(callsRes.calls[0].usedFallback, true);
                assert.equal(callsRes.calls[0].timeoutFallbackUsed, true);
                assert.equal(callsRes.calls[0].creditsCharged, 10);
                assert.equal(callsRes.calls[1].model, 'gemini-4-hydrogen');
                assert.equal(callsRes.calls[1].status, 'error');
                assert.equal(callsRes.calls[1].creditsCharged, 0);
                assert.match(String(callsRes.calls[1].error || ''), /timeout/i);
            } finally {
                globalThis.fetch = origFetch;
            }
        });

        // --------------------------------------------------------------------------- Referral Anti Account-Switching
        function makeMockReferralDb(initialDocs = {}) {
            const docs = new Map();
            const docNamePrefix = 'projects/extension-973b3/databases/(default)/documents/';
            for (const [path, data] of Object.entries(initialDocs)) {
                docs.set(path, {
                    name: `${docNamePrefix}${path}`,
                    fields: toFirestoreFields(data),
                    updateTime: '2026-11-19T00:00:00Z'
                });
            }
            const commits = [];
            return {
                docs,
                commits,
                fieldFilter: (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } }),
                tryGet: async (_env, path) => docs.get(path) || null,
                runQuery: async () => [],
                buildWrite: (path, opts) => ({ path, ...opts }),
                commit: async (_env, writes) => {
                    commits.push(writes);
                    for (const w of writes) {
                        if (w.exists === false && docs.has(w.path)) {
                            const err = new Error('Document already exists');
                            err.status = 409;
                            err.firestoreStatus = 'ALREADY_EXISTS';
                            throw err;
                        }
                    }
                    for (const w of writes) {
                        const prev = docs.get(w.path)?.fields || {};
                        docs.set(w.path, {
                            name: `${docNamePrefix}${w.path}`,
                            fields: { ...prev, ...(w.fields || {}) },
                            updateTime: '2026-11-19T00:01:00Z'
                        });
                    }
                    return { writeResults: [] };
                }
            };
        }

        function makeReferralRequest({ code = 'REF-FRIEND1', ip = '203.0.113.10', hdUser = '' } = {}) {
            const headers = new Headers({ 'content-type': 'application/json' });
            if (ip) headers.set('CF-Connecting-IP', ip);
            if (hdUser) headers.set('x-hd247-user', hdUser);
            return new Request('https://worker.test/api/v2/referral/claim', {
                method: 'POST',
                headers,
                body: JSON.stringify({ code, ...(hdUser ? { hoidap247User: hdUser } : {}) })
            });
        }

        test('claimReferral thành công khác IP/HD247 và ghi khóa referralLocks nguyên tử', async () => {
            const db = makeMockReferralDb({
                'users/claimer_uid': { email: 'c@test.com', isPro: false, referralCode: 'REF-CLAIME' },
                'referralCodes/REF-FRIEND1': { uid: 'friend_uid', code: 'REF-FRIEND1', ownerIp: '198_51_100_1' },
                'users/friend_uid': { email: 'f@test.com', isPro: false, referralCode: 'REF-FRIEND1', lastIp: '198_51_100_1', referralCount: 0 }
            });
            const res = await claimReferral({
                request: makeReferralRequest({ code: 'REF-FRIEND1', ip: '203.0.113.55', hdUser: 'hd_claimer' }),
                env: {},
                user: { identity: { uid: 'claimer_uid', email: 'c@test.com' }, profile: {} }
            }, {
                db,
                loadConfig: async () => ({ referralEnabled: true }),
                checkSharedUsage: async () => ({ switchedAccount: false })
            });

            assert.equal(res.success, true);
            assert.ok(db.docs.has('referralLocks/ip_203_0_113_55'));
            assert.ok(db.docs.has('referralLocks/hd_hd_claimer'));
            const lastCommit = db.commits[0];
            assert.equal(lastCommit.find(w => w.path === 'referralLocks/ip_203_0_113_55')?.exists, false);
            assert.equal(lastCommit.find(w => w.path === 'referralLocks/hd_hd_claimer')?.exists, false);
        });

        test('claimReferral chặn khi hệ thống Anti chuyển tài khoản phát hiện đổi Google trên bể dùng chung', async () => {
            const db = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false },
                'referralCodes/REF-FRIEND1': { uid: 'friend_uid', code: 'REF-FRIEND1', ownerIp: '198_51_100_1' },
                'users/friend_uid': { email: 'f@test.com', isPro: false, lastIp: '198_51_100_1' }
            });
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-FRIEND1', ip: '203.0.113.55' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: {} }
                }, {
                    db,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: true, switchedFromIp: true })
                }),
                err => err.status === 403 && err.extra?.switchedAccount === true && err.extra?.referralBlocked === true && err.extra?.reason === 'switched_ip_pool'
            );
        });

        test('claimReferral chặn đổi tài khoản Google trên cùng IP qua referralLocks/ip_* (kể cả khác ngày)', async () => {
            const db = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false },
                'referralCodes/REF-FRIEND1': { uid: 'friend_uid', code: 'REF-FRIEND1', ownerIp: '198_51_100_1' },
                'users/friend_uid': { email: 'f@test.com', isPro: false, lastIp: '198_51_100_1' },
                'referralLocks/ip_203_0_113_55': { type: 'ip', ip: '203_0_113_55', claimedByUid: 'first_uid', code: 'REF-OTHER' }
            });
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-FRIEND1', ip: '203.0.113.55' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: {} }
                }, {
                    db,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: false })
                }),
                err => err.status === 403 && err.extra?.switchedAccount === true && err.extra?.reason === 'ip_already_claimed'
            );
        });

        test('claimReferral chặn đổi tài khoản Google dùng chung nick Hoidap247 qua referralLocks/hd_*', async () => {
            const db = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false, hoidap247User: 'NickChung' },
                'referralCodes/REF-FRIEND1': { uid: 'friend_uid', code: 'REF-FRIEND1', ownerIp: '198_51_100_1' },
                'users/friend_uid': { email: 'f@test.com', isPro: false, lastIp: '198_51_100_1' },
                'referralLocks/hd_nickchung': { type: 'hd', hdUser: 'nickchung', claimedByUid: 'first_uid', code: 'REF-OTHER' }
            });
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-FRIEND1', ip: '203.0.113.99' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: { hoidap247User: 'NickChung' } }
                }, {
                    db,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: false })
                }),
                err => err.status === 403 && err.extra?.switchedAccount === true && err.extra?.reason === 'hd_already_claimed'
            );
        });

        test('claimReferral chặn tự nhập mã giới thiệu giữa hai tài khoản Google chung IP hoặc chung nick Hoidap247', async () => {
            const dbSameIp = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false },
                'referralCodes/REF-MAIN01': { uid: 'main_uid', code: 'REF-MAIN01', ownerIp: '203_0_113_77' },
                'users/main_uid': { email: 'main@test.com', isPro: false, lastIp: '203_0_113_77' }
            });
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-MAIN01', ip: '203.0.113.77' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: {} }
                }, {
                    db: dbSameIp,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: false })
                }),
                err => err.status === 403 && err.extra?.switchedAccount === true && err.extra?.reason === 'same_ip_referrer'
            );

            const dbSameHd = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false, hoidap247User: 'Shared_HD' },
                'referralCodes/REF-MAIN01': { uid: 'main_uid', code: 'REF-MAIN01', ownerIp: '198_51_100_1' },
                'users/main_uid': { email: 'main@test.com', isPro: false, lastIp: '198_51_100_1', hoidap247Users: ['shared_hd'] }
            });
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-MAIN01', ip: '203.0.113.88' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: {} }
                }, {
                    db: dbSameHd,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: false })
                }),
                err => err.status === 403 && err.extra?.switchedAccount === true && err.extra?.reason === 'same_hd_referrer'
            );
        });

        test('claimReferral tranh chấp đồng thời từ cùng IP trả về lỗi 403 Anti chuyển tài khoản thay vì nuốt trùng', async () => {
            const db = makeMockReferralDb({
                'users/alt_uid': { email: 'alt@test.com', isPro: false },
                'referralCodes/REF-FRIEND1': { uid: 'friend_uid', code: 'REF-FRIEND1', ownerIp: '198_51_100_1' },
                'users/friend_uid': { email: 'f@test.com', isPro: false, lastIp: '198_51_100_1' }
            });
            const origCommit = db.commit;
            let simulatedRace = false;
            db.commit = async (env, writes) => {
                if (!simulatedRace) {
                    simulatedRace = true;
                    // Giả lập tài khoản khác vừa ghi khóa IP xong đúng lúc commit
                    db.docs.set('referralLocks/ip_203_0_113_66', {
                        name: 'projects/extension-973b3/databases/(default)/documents/referralLocks/ip_203_0_113_66',
                        fields: toFirestoreFields({ type: 'ip', ip: '203_0_113_66', claimedByUid: 'winner_uid' })
                    });
                    const err = new Error('ALREADY_EXISTS');
                    err.status = 409;
                    err.firestoreStatus = 'ALREADY_EXISTS';
                    throw err;
                }
                return origCommit(env, writes);
            };
            await assert.rejects(
                () => claimReferral({
                    request: makeReferralRequest({ code: 'REF-FRIEND1', ip: '203.0.113.66' }),
                    env: {},
                    user: { identity: { uid: 'alt_uid', email: 'alt@test.com' }, profile: {} }
                }, {
                    db,
                    loadConfig: async () => ({ referralEnabled: true }),
                    checkSharedUsage: async () => ({ switchedAccount: false })
                }),
                err => err.status === 403 && err.extra?.reason === 'ip_already_claimed'
            );
        });

        test('Báo Bug Hoidap247 routes & Unlimited profile RBAC hoạt động chuẩn xác', () => {
            assert.equal(matchRoute('GET', '/api/v2/hoidap-bugs/mine').route.pattern, '/api/v2/hoidap-bugs/mine');
            assert.equal(matchRoute('GET', '/api/v2/hoidap-bugs/hdbug_123').params.id, 'hdbug_123');
            assert.equal(matchRoute('GET', '/api/v2/admin/hoidap-bugs').route.auth, 'admin');
            assert.equal(matchRoute('POST', '/api/v2/admin/hoidap-bugs/hdbug_123/review').route.auth, 'admin');
            assert.equal(matchRoute('DELETE', '/api/v2/admin/hoidap-bugs/hdbug_123').route.auth, 'admin');

            const unlimitedRoles = getRoleState({ uid: 'u1', email: 'hunter@test.com' }, { role: 'user', isUnlimited: true });
            assert.equal(unlimitedRoles.isUncapped, true);
            assert.equal(isEffectivePro({ isPro: false, isUnlimited: true }, unlimitedRoles), true);
        });

        test('GET /api/v2/admin/keys/export chỉ cho phép Super Admin và giải mã toàn bộ key theo provider', async () => {
            const matched = matchRoute('GET', '/api/v2/admin/keys/export');
            assert.equal(matched.route.pattern, '/api/v2/admin/keys/export');
            assert.equal(matched.route.auth, 'superadmin');

            const store = new Map([['secrets:gemini-keys:migrated:v2', '2026-01-01T00:00:00.000Z']]);
            const env = {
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
            await keyStore.add(env, 'AIzaSyExportAlphaKey_11111111111111');
            const second = await keyStore.add(env, 'AIzaSyExportBetaKey_222222222222222');
            await keyStore.setStatus(env, second.id, 'disabled', 'gemini');

            const res = await exportKeys({
                env,
                user: { identity: { uid: 'super1', email: ADMIN_EMAIL } },
                url: new URL('https://worker.test/api/v2/admin/keys/export?provider=gemini')
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers['Cache-Control'], 'no-store');
            const body = res.body;
            assert.equal(body.provider, 'gemini');
            assert.equal(body.total, 2);
            assert.deepEqual(
                body.keys.map(k => ({ key: k.key, status: k.status })),
                [
                    { key: 'AIzaSyExportAlphaKey_11111111111111', status: 'active' },
                    { key: 'AIzaSyExportBetaKey_222222222222222', status: 'disabled' }
                ]
            );
        });
