/**
 * Nghiệp vụ quản trị: dashboard/metrics, cấu hình, khoá API, mã Pro, người dùng, dữ liệu (feedback, submissions,
 * blacklist, câu hỏi điểm danh), yêu cầu thay đổi của CTV, phát hành, soạn điều khoản, SSE realtime.
 *
 * Quyền được router.js áp theo bảng route; ở đây chỉ còn các kiểm tra phụ thuộc DỮ LIỆU (vd. Admin không được sửa Admin).
 * Mọi đường ghi dùng CHUNG một hàm service dù đi qua route trực tiếp hay qua duyệt change-request.
 */
import { firestore, listPage } from './lib/db.js';
import { firestoreDocumentToObject, toFirestoreFields } from './lib/firestore-codec.js';
import { fieldFilter } from './lib/firestore-service.js';
import { HttpError, docPath, getCoordinatorStub, getCorsHeaders, readJson, reply, safeText } from './lib/http.js';
import { CONFIG_ALLOWED, getAiGatewayUrl, getAutoRouterConfig, getConfig, getModelLimits, getPlanQuotas, invalidateConfig, projectForStaff, updateConfig } from './lib/config-service.js';
import { DECISION_MODEL_ID, buildAllowedCandidates, normalizeAutoRouterConfig, routeWithDecisionModel } from './lib/decision-router.js';
import { resolvePrompts } from './lib/prompts.js';
import { metricField } from './lib/metric-keys.js';
import { MAX_REWRITE_CONTENT_LENGTH, MAX_REWRITE_INSTRUCTION_LENGTH } from './lib/constants.js';
import { hmacMatches, openPayload, sealPayload } from './lib/crypto-service.js';
import { checkUserMutation, getRoleState, invalidateProfile, loadProfile, verifyFirebaseToken } from './auth-service.js';
import { keyStore, normalizeProvider } from './key-store.js';
import {
    ALL_PROVIDERS,
    BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
    BEEKNOEE_MODELS,
    BEEKNOEE_MODEL_IDS,
    DEPLOY_DEFAULT_KEY_BUDGET_USD,
    DEPLOY_MODELS,
    DEPLOY_MODEL_IDS,
    GROQ_MODELS,
    GROQ_MODEL_IDS,
    IFM_MODELS,
    IFM_MODEL_IDS,
    INTELLAVUS_DEFAULT_KEY_BUDGET_USD,
    INTELLAVUS_MODELS,
    INTELLAVUS_MODEL_IDS,
    OPENROUTER_MODELS,
    OPENROUTER_MODEL_IDS,
    PROVIDER_LABELS,
    TIER_POOL_KEYS,
    isDollarQuotaProvider,
    isVndQuotaProvider,
    normalizeTierPool
} from './lib/models.js';
import { callCoordinator, countCollections, publish } from './metrics-coordinator.js';
import { generateText } from './ai-gateway.js';
import { uploadRelease } from './lib/release-service.js';

// ---------------------------------------------------------------------------
// Tiện ích
// ---------------------------------------------------------------------------

const SAFE_DOC_ID = /^[A-Za-z0-9_.@:+=-]{1,300}$/;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const PRO_DURATIONS = ['1d', '1w', '1m', '3m', '6m', '1y', 'forever'];

function isValidProDuration(duration) {
    if (PRO_DURATIONS.includes(duration)) return true;
    const m = String(duration || '').match(/^(\d{1,3})d$/);
    if (!m) return false;
    const days = parseInt(m[1], 10);
    return days >= 1 && days <= 365;
}

function assertDocId(id, label = 'ID') {
    if (!SAFE_DOC_ID.test(id || '') || /^\.+$/.test(id)) throw new HttpError(400, `${label} không hợp lệ.`);
    return id;
}

/** Ghi nhật ký quản trị; không bao giờ làm hỏng thao tác chính. */
async function audit(env, actor, action, details = {}) {
    try {
        await firestore.create(env, 'auditLogs', crypto.randomUUID(), toFirestoreFields({
            action, actorUid: actor.identity.uid, actorEmail: actor.identity.email, ...details, createdAt: new Date()
        }));
    } catch (error) { console.warn('[audit] bỏ qua:', error?.message || error); }
}

const notify = (env, collection, operation) => publish(env, 'firestore', { collection, operation, at: new Date().toISOString() });

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function summary({ env, url }) {
    const snapshot = await callCoordinator(env, 'snapshot');
    const counts = snapshot.collectionCounts;
    if (!counts?.refreshedAt || url.searchParams.get('refresh') === '1') {
        const fresh = await countCollections(env);
        await callCoordinator(env, 'refreshCounts', { counts: fresh }).catch(() => { });
        snapshot.collectionCounts = { ...fresh, refreshedAt: new Date().toISOString() };
    }
    return { metrics: snapshot, generatedAt: new Date().toISOString() };
}

function roundUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Number(n.toFixed(14));
}

function roundVnd(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Number(n.toFixed(10));
}

/** Khôi phục snapshot hôm nay & sổ cái Deploy / Intellavus ($) + Beeknoee (₫) từ bản flush Firestore nếu DO còn trống. */
async function snapshotWithHydration(env) {
    let snapshot = await callCoordinator(env, 'snapshot');
    let changed = false;
    if (snapshot.total === 0 && !Object.keys(snapshot.raw || {}).length && (snapshot.tokens?.total || 0) === 0 && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const saved = firestoreDocumentToObject(await firestore.tryGet(env, docPath('ai_metrics', snapshot.date)).catch(() => null));
        if (saved?.date === snapshot.date) {
            const { total, routerTotal, models, keys, profiles, raw, tokens, deploy, intellavus, beeknoee, updatedAt } = saved;
            const result = await callCoordinator(env, 'hydrate', {
                snapshot: {
                    date: saved.date,
                    total: total || 0,
                    routerTotal: routerTotal || 0,
                    models: models || {},
                    keys: keys || {},
                    profiles: profiles || {},
                    raw: raw || {},
                    tokens: tokens || null,
                    deploy: deploy || null,
                    intellavus: intellavus || null,
                    beeknoee: beeknoee || null,
                    updatedAt
                }
            }).catch(() => null);
            if (result?.applied) changed = true;
        }
    }
    if (!Object.keys(snapshot.deployLedger || {}).length && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const savedLedgerDoc = firestoreDocumentToObject(await firestore.tryGet(env, docPath('ai_metrics', 'deploy_ledger')).catch(() => null));
        if (savedLedgerDoc?.ledgerJson) {
            try {
                const parsedLedger = JSON.parse(savedLedgerDoc.ledgerJson);
                if (parsedLedger && typeof parsedLedger === 'object' && Object.keys(parsedLedger).length) {
                    const res = await callCoordinator(env, 'hydrateDeployLedger', { ledger: parsedLedger }).catch(() => null);
                    if (res?.applied) changed = true;
                }
            } catch { /* bỏ qua JSON hỏng */ }
        }
    }
    if (!Object.keys(snapshot.intellavusLedger || {}).length && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const savedIntellavusDoc = firestoreDocumentToObject(await firestore.tryGet(env, docPath('ai_metrics', 'intellavus_ledger')).catch(() => null));
        if (savedIntellavusDoc?.ledgerJson) {
            try {
                const parsedLedger = JSON.parse(savedIntellavusDoc.ledgerJson);
                if (parsedLedger && typeof parsedLedger === 'object' && Object.keys(parsedLedger).length) {
                    const res = await callCoordinator(env, 'hydrateIntellavusLedger', { ledger: parsedLedger }).catch(() => null);
                    if (res?.applied) changed = true;
                }
            } catch { /* bỏ qua JSON hỏng */ }
        }
    }
    if (!Object.keys(snapshot.beeknoeeLedger || {}).length && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const savedBeeknoeeDoc = firestoreDocumentToObject(await firestore.tryGet(env, docPath('ai_metrics', 'beeknoee_ledger')).catch(() => null));
        if (savedBeeknoeeDoc?.ledgerJson) {
            try {
                const parsedLedger = JSON.parse(savedBeeknoeeDoc.ledgerJson);
                if (parsedLedger && typeof parsedLedger === 'object' && Object.keys(parsedLedger).length) {
                    const res = await callCoordinator(env, 'hydrateBeeknoeeLedger', { ledger: parsedLedger }).catch(() => null);
                    if (res?.applied) changed = true;
                }
            } catch { /* bỏ qua JSON hỏng */ }
        }
    }
    if (changed) snapshot = await callCoordinator(env, 'snapshot');
    return snapshot;
}

/** Tính tổng hợp hạn mức ($) và ma trận chi tiết từng key cho nhà cung cấp dùng quota USD ($1/key: Deploy / Intellavus). */
function buildDollarProviderMetricsReport(provider, keysList, snapshot, modelsMap, modelIds, defaultBudget, now = Date.now()) {
    const providerLedger = (provider === 'intellavus' ? snapshot?.intellavusLedger : snapshot?.deployLedger) || {};
    const dailyProvider = (provider === 'intellavus' ? snapshot?.intellavus : snapshot?.deploy) || { spentUsd: 0, requests: 0, byModel: {}, byKey: {} };
    const cooldowns = snapshot?.cooldowns || {};
    const timestamps = snapshot?.timestamps || {};

    let totalBudgetUsd = 0;
    let activeBudgetUsd = 0;
    let totalSpentUsd = 0;
    let remainingUsd = 0;
    let totalRequests = 0;
    let totalRpmNow = 0;
    let activeKeys = 0;
    let exhaustedKeys = 0;
    let disabledKeys = 0;

    const modelAgg = {};
    for (const mId of modelIds) {
        const spec = modelsMap[mId];
        modelAgg[mId] = {
            id: mId,
            label: spec.label,
            pricing: spec.pricing,
            vision: spec.multimodal !== false,
            rpmPerKey: spec.rpm,
            rpmNow: 0,
            maxPoolRpm: 0,
            totalRequests: 0,
            todayRequests: Number(dailyProvider.byModel?.[mId]?.requests || 0),
            spentUsd: 0,
            todaySpentUsd: roundUsd(dailyProvider.byModel?.[mId]?.spentUsd || 0),
            inputTokens: 0,
            cachedTokens: 0,
            outputTokens: 0
        };
    }

    const rows = (keysList || []).map((entry, index) => {
        const ledger = providerLedger[entry.keyHash] || {};
        const budgetUsd = roundUsd(entry.initialBudgetUsd ?? defaultBudget) || defaultBudget;
        const spentUsd = roundUsd(ledger.spentUsd || 0);
        const remUsd = roundUsd(Math.max(0, budgetUsd - spentUsd));
        const isManuallyDisabled = entry.status === 'disabled';
        const isExhausted = Boolean(ledger.exhausted) || remUsd < 0.00001;
        const keyCooldown = cooldowns[`key:${entry.keyHash}`];
        let cooldownRemainingSec = keyCooldown?.remainingSec || 0;
        let keyRpmNow = 0;

        const models = {};
        for (const mId of modelIds) {
            const spec = modelsMap[mId];
            const field = metricField(entry.keyHash, mId);
            const rpm = (timestamps[field] || []).filter(t => now - t < 60_000).length;
            const mCool = cooldowns[`${entry.keyHash}|${mId}`];
            if (mCool) cooldownRemainingSec = Math.max(cooldownRemainingSec, mCool.remainingSec);
            keyRpmNow += rpm;
            const mStat = ledger.byModel?.[mId] || {};
            models[mId] = {
                rpm,
                maxRpm: spec.rpm,
                requests: Number(mStat.requests || 0),
                spentUsd: roundUsd(mStat.spentUsd || 0),
                inputTokens: Number(mStat.inputTokens || 0),
                cachedTokens: Number(mStat.cachedTokens || 0),
                outputTokens: Number(mStat.outputTokens || 0),
                isCooldown: Boolean(mCool || keyCooldown)
            };
            modelAgg[mId].rpmNow += rpm;
            if (!isManuallyDisabled && !isExhausted) modelAgg[mId].maxPoolRpm += spec.rpm;
            modelAgg[mId].totalRequests += Number(mStat.requests || 0);
            modelAgg[mId].spentUsd = roundUsd(modelAgg[mId].spentUsd + (Number(mStat.spentUsd) || 0));
            modelAgg[mId].inputTokens += Number(mStat.inputTokens || 0);
            modelAgg[mId].cachedTokens += Number(mStat.cachedTokens || 0);
            modelAgg[mId].outputTokens += Number(mStat.outputTokens || 0);
        }

        totalBudgetUsd = roundUsd(totalBudgetUsd + budgetUsd);
        totalSpentUsd = roundUsd(totalSpentUsd + spentUsd);
        totalRequests += Number(ledger.requests || 0);
        totalRpmNow += keyRpmNow;

        if (isManuallyDisabled) {
            disabledKeys += 1;
        } else {
            activeBudgetUsd = roundUsd(activeBudgetUsd + budgetUsd);
            if (isExhausted) {
                exhaustedKeys += 1;
            } else {
                remainingUsd = roundUsd(remainingUsd + remUsd);
                if (!cooldownRemainingSec) activeKeys += 1;
            }
        }

        const usedPct = budgetUsd > 0 ? Math.min(100, Math.round((spentUsd / budgetUsd) * 1000) / 10) : 100;
        const todayKeyStat = dailyProvider.byKey?.[entry.keyHash] || {};
        return {
            index: index + 1,
            id: entry.id,
            provider,
            keyHash: entry.keyHash,
            label: entry.label || '',
            status: entry.status || 'active',
            maskedKey: `${entry.fingerprint.slice(0, 15)}••••`,
            createdAt: entry.createdAt,
            initialBudgetUsd: budgetUsd,
            spentUsd,
            remainingUsd: isExhausted ? 0 : remUsd,
            usedPct,
            exhausted: isExhausted,
            exhaustedAt: ledger.exhaustedAt || '',
            lastUsedAt: ledger.lastUsedAt || '',
            requests: Number(ledger.requests || 0),
            todayRequests: Number(todayKeyStat.requests || 0),
            todaySpentUsd: roundUsd(todayKeyStat.spentUsd || 0),
            inputTokens: Number(ledger.inputTokens || 0),
            cachedTokens: Number(ledger.cachedTokens || 0),
            outputTokens: Number(ledger.outputTokens || 0),
            rpmNow: keyRpmNow,
            cooldownRemainingSec,
            isDisabled: isManuallyDisabled || isExhausted || cooldownRemainingSec > 0,
            models
        };
    });

    // Ước tính số câu hỏi còn lại dựa trên chi phí thực tế TB (nếu >= 3 lượt) hoặc chuẩn 1.2K in + 1K out
    const poolSummary = modelIds.map(mId => {
        const agg = modelAgg[mId];
        const p = agg.pricing;
        const benchmarkCost = (1200 / 1_000_000) * p.inputPer1M + (1000 / 1_000_000) * p.outputPer1M;
        const avgCostPerCall = (agg.totalRequests >= 3 && agg.spentUsd > 0)
            ? (agg.spentUsd / agg.totalRequests)
            : benchmarkCost;
        const estimatedRemainingCalls = avgCostPerCall > 0 ? Math.floor(remainingUsd / avgCostPerCall) : 0;
        return {
            ...agg,
            avgCostPerCallUsd: roundUsd(avgCostPerCall),
            estimatedRemainingCalls
        };
    });

    return {
        provider,
        models: modelsMap,
        defaultKeyBudgetUsd: defaultBudget,
        totalKeys: rows.length,
        activeKeys,
        exhaustedKeys,
        disabledKeys,
        totalBudgetUsd,
        activeBudgetUsd,
        totalSpentUsd,
        remainingUsd,
        spentTodayUsd: roundUsd(dailyProvider.spentUsd || 0),
        requestsToday: Number(dailyProvider.requests || 0),
        totalRequests,
        totalRpmNow,
        poolSummary,
        keys: rows
    };
}

function buildDeployMetricsReport(deployKeys, snapshot, now = Date.now()) {
    return buildDollarProviderMetricsReport(
        'deploy',
        deployKeys,
        snapshot,
        DEPLOY_MODELS,
        DEPLOY_MODEL_IDS,
        DEPLOY_DEFAULT_KEY_BUDGET_USD,
        now
    );
}

function buildIntellavusMetricsReport(intellavusKeys, snapshot, now = Date.now()) {
    return buildDollarProviderMetricsReport(
        'intellavus',
        intellavusKeys,
        snapshot,
        INTELLAVUS_MODELS,
        INTELLAVUS_MODEL_IDS,
        INTELLAVUS_DEFAULT_KEY_BUDGET_USD,
        now
    );
}

/** Tổng hợp hạn mức VND (2.000₫/key) và ma trận từng model cho Beeknoee. */
function buildBeeknoeeMetricsReport(beeknoeeKeys, snapshot, now = Date.now()) {
    const ledgerMap = snapshot?.beeknoeeLedger || {};
    const daily = snapshot?.beeknoee || { spentVnd: 0, requests: 0, byModel: {}, byKey: {} };
    const cooldowns = snapshot?.cooldowns || {};
    const timestamps = snapshot?.timestamps || {};

    let totalBudgetVnd = 0;
    let activeBudgetVnd = 0;
    let totalSpentVnd = 0;
    let remainingVnd = 0;
    let totalRequests = 0;
    let totalRpmNow = 0;
    let activeKeys = 0;
    let exhaustedKeys = 0;
    let disabledKeys = 0;

    const modelAgg = {};
    for (const mId of BEEKNOEE_MODEL_IDS) {
        const spec = BEEKNOEE_MODELS[mId];
        modelAgg[mId] = {
            id: mId,
            label: spec.label,
            brand: spec.brand,
            free: Boolean(spec.free),
            pricingVnd: spec.pricingVnd,
            vision: spec.multimodal !== false,
            rpmPerKey: spec.rpm,
            rpdPerKey: spec.rpd,
            rpmNow: 0,
            maxPoolRpm: 0,
            rpdToday: 0,
            maxPoolRpd: 0,
            totalRequests: 0,
            todayRequests: Number(daily.byModel?.[mId]?.requests || 0),
            spentVnd: 0,
            todaySpentVnd: roundVnd(daily.byModel?.[mId]?.spentVnd || 0),
            inputTokens: 0,
            cachedTokens: 0,
            outputTokens: 0
        };
    }

    const rows = (beeknoeeKeys || []).map((entry, index) => {
        const ledger = ledgerMap[entry.keyHash] || {};
        const budgetVnd = roundVnd(entry.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND) || BEEKNOEE_DEFAULT_KEY_BUDGET_VND;
        const spentVnd = roundVnd(ledger.spentVnd || 0);
        const remVnd = roundVnd(Math.max(0, budgetVnd - spentVnd));
        const isManuallyDisabled = entry.status === 'disabled';
        const isExhausted = Boolean(ledger.exhausted) || remVnd < 0.01;
        const keyCooldown = cooldowns[`key:${entry.keyHash}`];
        let cooldownRemainingSec = keyCooldown?.remainingSec || 0;
        let keyRpmNow = 0;
        let keyRpdToday = 0;

        const models = {};
        for (const mId of BEEKNOEE_MODEL_IDS) {
            const spec = BEEKNOEE_MODELS[mId];
            const field = metricField(entry.keyHash, mId);
            const rpm = (timestamps[field] || []).filter(t => now - t < 60_000).length;
            const rpd = Number(snapshot?.raw?.[field] || 0);
            const mCool = cooldowns[`${entry.keyHash}|${mId}`];
            if (mCool) cooldownRemainingSec = Math.max(cooldownRemainingSec, mCool.remainingSec);
            keyRpmNow += rpm;
            keyRpdToday += rpd;
            const mStat = ledger.byModel?.[mId] || {};
            models[mId] = {
                rpm,
                maxRpm: spec.rpm,
                rpd,
                maxRpd: spec.rpd,
                requests: Number(mStat.requests || 0),
                spentVnd: roundVnd(mStat.spentVnd || 0),
                inputTokens: Number(mStat.inputTokens || 0),
                cachedTokens: Number(mStat.cachedTokens || 0),
                outputTokens: Number(mStat.outputTokens || 0),
                isCooldown: Boolean(mCool || keyCooldown)
            };
            modelAgg[mId].rpmNow += rpm;
            modelAgg[mId].rpdToday += rpd;
            if (!isManuallyDisabled && (!isExhausted || spec.free)) {
                modelAgg[mId].maxPoolRpm += spec.rpm;
                modelAgg[mId].maxPoolRpd += spec.rpd;
            }
            modelAgg[mId].totalRequests += Number(mStat.requests || 0);
            modelAgg[mId].spentVnd = roundVnd(modelAgg[mId].spentVnd + (Number(mStat.spentVnd) || 0));
            modelAgg[mId].inputTokens += Number(mStat.inputTokens || 0);
            modelAgg[mId].cachedTokens += Number(mStat.cachedTokens || 0);
            modelAgg[mId].outputTokens += Number(mStat.outputTokens || 0);
        }

        totalBudgetVnd = roundVnd(totalBudgetVnd + budgetVnd);
        totalSpentVnd = roundVnd(totalSpentVnd + spentVnd);
        totalRequests += Number(ledger.requests || 0);
        totalRpmNow += keyRpmNow;

        if (isManuallyDisabled) {
            disabledKeys += 1;
        } else {
            activeBudgetVnd = roundVnd(activeBudgetVnd + budgetVnd);
            if (isExhausted) {
                exhaustedKeys += 1;
            } else {
                remainingVnd = roundVnd(remainingVnd + remVnd);
                if (!cooldownRemainingSec) activeKeys += 1;
            }
        }

        const usedPct = budgetVnd > 0 ? Math.min(100, Math.round((spentVnd / budgetVnd) * 1000) / 10) : 100;
        const todayKeyStat = daily.byKey?.[entry.keyHash] || {};
        return {
            index: index + 1,
            id: entry.id,
            provider: 'beeknoee',
            keyHash: entry.keyHash,
            label: entry.label || '',
            status: entry.status || 'active',
            maskedKey: `${entry.fingerprint.slice(0, 15)}••••`,
            createdAt: entry.createdAt,
            initialBudgetVnd: budgetVnd,
            spentVnd,
            remainingVnd: isExhausted ? 0 : remVnd,
            usedPct,
            exhausted: isExhausted,
            exhaustedAt: ledger.exhaustedAt || '',
            lastUsedAt: ledger.lastUsedAt || '',
            requests: Number(ledger.requests || 0),
            todayRequests: Number(todayKeyStat.requests || 0),
            todaySpentVnd: roundVnd(todayKeyStat.spentVnd || 0),
            rpdToday: keyRpdToday,
            inputTokens: Number(ledger.inputTokens || 0),
            cachedTokens: Number(ledger.cachedTokens || 0),
            outputTokens: Number(ledger.outputTokens || 0),
            rpmNow: keyRpmNow,
            cooldownRemainingSec,
            isDisabled: isManuallyDisabled || isExhausted || cooldownRemainingSec > 0,
            models
        };
    });

    const poolSummary = BEEKNOEE_MODEL_IDS.map(mId => {
        const agg = modelAgg[mId];
        const p = agg.pricingVnd || { inputPer1M: 0, outputPer1M: 0 };
        const benchmarkCost = (1200 / 1_000_000) * p.inputPer1M + (1000 / 1_000_000) * p.outputPer1M;
        const avgCostPerCall = (agg.totalRequests >= 3 && agg.spentVnd > 0)
            ? (agg.spentVnd / agg.totalRequests)
            : benchmarkCost;
        const estimatedRemainingCalls = agg.free
            ? null
            : (avgCostPerCall > 0 ? Math.floor(remainingVnd / avgCostPerCall) : 0);
        return {
            ...agg,
            avgCostPerCallVnd: roundVnd(avgCostPerCall),
            estimatedRemainingCalls
        };
    });

    return {
        provider: 'beeknoee',
        models: BEEKNOEE_MODELS,
        defaultKeyBudgetVnd: BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
        totalKeys: rows.length,
        activeKeys,
        exhaustedKeys,
        disabledKeys,
        totalBudgetVnd,
        activeBudgetVnd,
        totalSpentVnd,
        remainingVnd,
        spentTodayVnd: roundVnd(daily.spentVnd || 0),
        requestsToday: Number(daily.requests || 0),
        totalRequests,
        totalRpmNow,
        poolSummary,
        keys: rows
    };
}

/** Tổng hợp ma trận RPM/RPD cho các nhà cung cấp miễn phí (Groq Cloud, OpenRouter). */
function buildRpmProviderMetricsReport(provider, keysList, snapshot, modelsMap, modelIds, now = Date.now()) {
    const cooldowns = snapshot?.cooldowns || {};
    const timestamps = snapshot?.timestamps || {};
    const raw = snapshot?.raw || {};
    const tpdMap = snapshot?.tpd || {};
    let totalRpmNow = 0;
    let totalRpdToday = 0;
    let totalTpdToday = 0;

    const modelAgg = {};
    for (const mId of modelIds) {
        const spec = modelsMap[mId];
        modelAgg[mId] = {
            id: mId,
            label: spec.label,
            brand: spec.brand,
            vision: spec.multimodal !== false,
            rpmPerKey: spec.rpm,
            rpdPerKey: spec.rpd,
            tpdPerKey: spec.tpd || 0,
            rpmNow: 0,
            maxPoolRpm: 0,
            rpdToday: 0,
            maxPoolRpd: 0,
            tpdToday: 0,
            maxPoolTpd: 0
        };
    }

    const rows = (keysList || []).map((entry, index) => {
        const keyCooldown = cooldowns[`key:${entry.keyHash}`];
        let cooldownRemainingSec = keyCooldown?.remainingSec || 0;
        let keyRpmNow = 0;
        let keyRpdToday = 0;
        const keyTpdToday = Number(tpdMap[entry.keyHash] || 0);
        totalTpdToday += keyTpdToday;
        const isManuallyDisabled = entry.status === 'disabled';
        const models = {};

        for (const mId of modelIds) {
            const spec = modelsMap[mId];
            const field = metricField(entry.keyHash, mId);
            const rpm = (timestamps[field] || []).filter(t => now - t < 60_000).length;
            const rpd = Number(raw[field] || 0);
            const cooldown = cooldowns[`${entry.keyHash}|${mId}`];
            if (cooldown) cooldownRemainingSec = Math.max(cooldownRemainingSec, cooldown.remainingSec);
            keyRpmNow += rpm;
            keyRpdToday += rpd;
            totalRpmNow += rpm;
            totalRpdToday += rpd;
            models[mId] = {
                rpm,
                maxRpm: spec.rpm,
                rpd,
                maxRpd: spec.rpd,
                tpd: keyTpdToday,
                maxTpd: spec.tpd || 0,
                isDisabled: Boolean(cooldown || keyCooldown || (spec.tpd > 0 && keyTpdToday >= spec.tpd)),
                cooldownKind: cooldown?.kind || keyCooldown?.kind || (spec.tpd > 0 && keyTpdToday >= spec.tpd ? 'tpd' : null)
            };
            modelAgg[mId].rpmNow += rpm;
            modelAgg[mId].rpdToday += rpd;
            modelAgg[mId].tpdToday += keyTpdToday;
            if (!isManuallyDisabled && !cooldown && !keyCooldown && !(spec.tpd > 0 && keyTpdToday >= spec.tpd)) {
                modelAgg[mId].maxPoolRpm += spec.rpm;
                modelAgg[mId].maxPoolRpd += spec.rpd;
                modelAgg[mId].maxPoolTpd += spec.tpd || 0;
            }
        }

        const isDisabled = isManuallyDisabled || Object.values(models).some(m => m.isDisabled) || Boolean(keyCooldown);
        return {
            index: index + 1,
            id: entry.id,
            provider,
            keyHash: entry.keyHash,
            label: entry.label || '',
            status: entry.status || 'active',
            maskedKey: `${entry.fingerprint.slice(0, 15)}••••`,
            createdAt: entry.createdAt,
            rpmNow: keyRpmNow,
            rpdToday: keyRpdToday,
            tpdToday: keyTpdToday,
            isDisabled,
            cooldownRemainingSec,
            models
        };
    });

    return {
        provider,
        models: modelsMap,
        totalKeys: rows.length,
        activeKeys: rows.filter(r => r.status !== 'disabled' && !r.isDisabled).length,
        disabledKeys: rows.filter(r => r.status === 'disabled').length,
        totalRpmNow,
        totalRpdToday,
        totalTpdToday,
        poolSummary: modelIds.map(id => modelAgg[id]),
        keys: rows
    };
}

/** Ma trận RPM/RPD (Gemini, Groq, OpenRouter) + Hạn mức USD (Deploy, Intellavus) + Hạn mức VND (Beeknoee). */
export async function metrics({ env }) {
    const [config, keys, deployKeys, intellavusKeys, groqKeys, openrouterKeys, beeknoeeKeys, ifmKeys, snapshot] = await Promise.all([
        getConfig(env).catch(() => ({})),
        keyStore.list(env, 'gemini'),
        keyStore.list(env, 'deploy'),
        keyStore.list(env, 'intellavus'),
        keyStore.list(env, 'groq'),
        keyStore.list(env, 'openrouter'),
        keyStore.list(env, 'beeknoee'),
        keyStore.list(env, 'ifm'),
        snapshotWithHydration(env)
    ]);
    const limits = getModelLimits(config);
    const geminiLimits = Object.fromEntries(Object.entries(limits).filter(([, limit]) => !limit?.provider || limit.provider === 'gemini'));
    const now = Date.now();
    let totalRpmNow = 0;

    const rows = keys.map((entry, index) => {
        const keyCooldown = snapshot.cooldowns?.[`key:${entry.keyHash}`];
        let cooldownRemainingSec = keyCooldown?.remainingSec || 0;
        const models = {};
        for (const [model, limit] of Object.entries(geminiLimits)) {
            const field = metricField(entry.keyHash, model);
            const rpm = (snapshot.timestamps?.[field] || []).filter(t => now - t < 60_000).length;
            const cooldown = snapshot.cooldowns?.[`${entry.keyHash}|${model}`];
            if (cooldown) cooldownRemainingSec = Math.max(cooldownRemainingSec, cooldown.remainingSec);
            totalRpmNow += rpm;
            models[model] = {
                rpm, maxRpm: limit.rpm, rpd: snapshot.raw?.[field] || 0, maxRpd: limit.rpd, type: limit.type,
                isDisabled: Boolean(cooldown || keyCooldown), cooldownKind: cooldown?.kind || keyCooldown?.kind || null
            };
        }
        return {
            index: index + 1, id: entry.id, keyHash: entry.keyHash, status: entry.status,
            maskedKey: `${entry.fingerprint.slice(0, 15)}••••`,
            isDisabled: entry.status === 'disabled' || Object.values(models).some(m => m.isDisabled) || Boolean(keyCooldown),
            cooldownRemainingSec, models
        };
    });

    const deployReport = buildDeployMetricsReport(deployKeys, snapshot, now);
    const intellavusReport = buildIntellavusMetricsReport(intellavusKeys, snapshot, now);
    const groqReport = buildRpmProviderMetricsReport('groq', groqKeys, snapshot, GROQ_MODELS, GROQ_MODEL_IDS, now);
    const openrouterReport = buildRpmProviderMetricsReport('openrouter', openrouterKeys, snapshot, OPENROUTER_MODELS, OPENROUTER_MODEL_IDS, now);
    const beeknoeeReport = buildBeeknoeeMetricsReport(beeknoeeKeys, snapshot, now);
    const ifmReport = buildRpmProviderMetricsReport('ifm', ifmKeys, snapshot, IFM_MODELS, IFM_MODEL_IDS, now);

    return {
        success: true, today: snapshot.date, totalKeys: rows.length,
        activeKeys: rows.filter(row => row.status !== 'disabled' && !row.isDisabled).length,
        totalRpmNow, totalRpdToday: snapshot.total || 0, routerRpdToday: snapshot.routerTotal || 0,
        tokensToday: snapshot.tokens || { input: 0, output: 0, thoughts: 0, cached: 0, total: 0, costUsd: 0, costVnd: 0, callsWithTokens: 0, byModel: {}, byTask: {} },
        metrics: rows,
        deploy: deployReport,
        intellavus: intellavusReport,
        groq: groqReport,
        openrouter: openrouterReport,
        beeknoee: beeknoeeReport,
        ifm: ifmReport,
        cooldowns: snapshot.cooldowns || {}, updatedAt: snapshot.updatedAt
    };
}

export async function resetMetrics({ request, env, user }) {
    const body = await request.json().catch(() => ({}));
    const keyHash = typeof body.keyHash === 'string' ? body.keyHash.slice(0, 32) : '';
    const provider = body.provider ? normalizeProvider(body.provider) : 'gemini';
    const resetSpent = body.resetSpent === true;
    const keyHashes = (!keyHash && (provider === 'ifm' || provider === 'groq' || provider === 'openrouter'))
        ? (await keyStore.list(env, provider)).map(k => k.keyHash).filter(Boolean)
        : [];
    await callCoordinator(env, 'reset', keyHash
        ? { keyHash, resetAll: false, provider, resetSpent }
        : { resetAll: true, provider, resetSpent, keyHashes });
    await audit(env, user, 'admin.metrics.reset', { target: keyHash || 'all', provider, resetSpent });
    const providerLabel = PROVIDER_LABELS[provider] || provider;
    let msg;
    if (isDollarQuotaProvider(provider)) {
        msg = keyHash
            ? (resetSpent ? `Đã reset số dư & mở khóa ${providerLabel} key ${keyHash}` : `Đã mở khóa cooldown cho ${providerLabel} key ${keyHash}`)
            : (resetSpent ? `Đã reset sổ cái số dư ($) toàn bộ ${providerLabel} keys` : `Đã mở khóa cooldown toàn bộ ${providerLabel} keys`);
    } else if (isVndQuotaProvider(provider)) {
        msg = keyHash
            ? (resetSpent ? `Đã reset số dư (₫) & mở khóa Beeknoee key ${keyHash}` : `Đã mở khóa cooldown cho Beeknoee key ${keyHash}`)
            : (resetSpent ? 'Đã reset sổ cái số dư (₫) toàn bộ Beeknoee keys' : 'Đã mở khóa cooldown toàn bộ Beeknoee keys');
    } else {
        msg = keyHash
            ? `Đã mở khóa và reset hạn mức ${providerLabel} cho key ${keyHash}`
            : `Đã mở khóa và reset hạn mức tất cả ${providerLabel} keys`;
    }
    return { success: true, message: msg };
}

// ---------------------------------------------------------------------------
// Cấu hình
// ---------------------------------------------------------------------------

export async function getAdminConfig({ env }) {
    return { config: projectForStaff(await getConfig(env)) };
}

export async function patchConfig({ request, env, user }) {
    const body = await readJson(request);
    if (body && typeof body === 'object' && body.autoRouterConfig !== undefined) {
        body.autoRouterConfig = normalizeAutoRouterConfig(body.autoRouterConfig);
    }
    if (body?.aiModelConfig && typeof body.aiModelConfig === 'object' && body.aiModelConfig.tierPools && typeof body.aiModelConfig.tierPools === 'object') {
        const currentCfg = await getConfig(env).catch(() => ({}));
        const customModels = Array.isArray(body.customGeminiModels) ? body.customGeminiModels : currentCfg.customGeminiModels;
        const cleanPools = {};
        for (const tKey of TIER_POOL_KEYS) {
            if (Array.isArray(body.aiModelConfig.tierPools[tKey])) {
                cleanPools[tKey] = normalizeTierPool(body.aiModelConfig.tierPools[tKey], customModels);
            }
        }
        body.aiModelConfig = { ...body.aiModelConfig, tierPools: cleanPools };
    }
    const fields = await updateConfig(env, body, user.identity.uid);
    await audit(env, user, 'admin.config.update', { fields });
    await notify(env, 'config', 'update');
    return { ok: true, fields };
}

export async function flushCache({ env, user }) {
    await invalidateConfig(env);
    await audit(env, user, 'admin.cache.flush');
    await notify(env, 'config', 'flush');
    return { ok: true, message: 'Đã xóa sạch cache cấu hình tức thì!' };
}

// ---------------------------------------------------------------------------
// Khoá API (Google AI Studio + Deploy Models + Intellavus + Groq + OpenRouter + Beeknoee)
// ---------------------------------------------------------------------------

async function buildDollarKeysPayload(env, provider, rawKeys = null) {
    const isIntellavus = provider === 'intellavus';
    const defaultBudget = isIntellavus ? INTELLAVUS_DEFAULT_KEY_BUDGET_USD : DEPLOY_DEFAULT_KEY_BUDGET_USD;
    const [list, snapshot] = await Promise.all([
        rawKeys ? Promise.resolve(rawKeys) : keyStore.list(env, provider),
        snapshotWithHydration(env).catch(() => ({ deployLedger: {}, intellavusLedger: {}, deploy: {}, intellavus: {}, cooldowns: {}, timestamps: {} }))
    ]);
    const report = isIntellavus
        ? buildIntellavusMetricsReport(list, snapshot)
        : buildDeployMetricsReport(list, snapshot);
    const enriched = list.map(k => {
        const row = report.keys.find(r => r.id === k.id) || {};
        return {
            ...k,
            spentUsd: row.spentUsd ?? 0,
            remainingUsd: row.remainingUsd ?? (k.initialBudgetUsd ?? defaultBudget),
            usedPct: row.usedPct ?? 0,
            exhausted: Boolean(row.exhausted),
            requests: row.requests ?? 0
        };
    });
    const summary = {
        totalKeys: report.totalKeys,
        activeKeys: report.activeKeys,
        exhaustedKeys: report.exhaustedKeys,
        disabledKeys: report.disabledKeys,
        totalBudgetUsd: report.totalBudgetUsd,
        activeBudgetUsd: report.activeBudgetUsd,
        totalSpentUsd: report.totalSpentUsd,
        remainingUsd: report.remainingUsd,
        spentTodayUsd: report.spentTodayUsd
    };
    return isIntellavus
        ? { intellavusKeys: enriched, intellavusSummary: summary }
        : { deployKeys: enriched, deploySummary: summary };
}

async function buildBeeknoeeKeysPayload(env, rawKeys = null) {
    const [list, snapshot] = await Promise.all([
        rawKeys ? Promise.resolve(rawKeys) : keyStore.list(env, 'beeknoee'),
        snapshotWithHydration(env).catch(() => ({ beeknoeeLedger: {}, beeknoee: {}, cooldowns: {}, timestamps: {}, raw: {} }))
    ]);
    const report = buildBeeknoeeMetricsReport(list, snapshot);
    const enriched = list.map(k => {
        const row = report.keys.find(r => r.id === k.id) || {};
        return {
            ...k,
            initialBudgetVnd: row.initialBudgetVnd ?? (k.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND),
            spentVnd: row.spentVnd ?? 0,
            remainingVnd: row.remainingVnd ?? (k.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND),
            usedPct: row.usedPct ?? 0,
            exhausted: Boolean(row.exhausted),
            requests: row.requests ?? 0
        };
    });
    const summary = {
        totalKeys: report.totalKeys,
        activeKeys: report.activeKeys,
        exhaustedKeys: report.exhaustedKeys,
        disabledKeys: report.disabledKeys,
        totalBudgetVnd: report.totalBudgetVnd,
        activeBudgetVnd: report.activeBudgetVnd,
        totalSpentVnd: report.totalSpentVnd,
        remainingVnd: report.remainingVnd,
        spentTodayVnd: report.spentTodayVnd
    };
    return { beeknoeeKeys: enriched, beeknoeeSummary: summary };
}

async function buildProviderPack(env, provider, rawKeys = null) {
    if (isDollarQuotaProvider(provider)) return buildDollarKeysPayload(env, provider, rawKeys);
    if (isVndQuotaProvider(provider)) return buildBeeknoeeKeysPayload(env, rawKeys);
    const list = rawKeys ? rawKeys : await keyStore.list(env, provider);
    if (provider === 'groq') return { groqKeys: list };
    if (provider === 'openrouter') return { openrouterKeys: list };
    if (provider === 'ifm') return { ifmKeys: list };
    return { geminiKeys: list };
}

function extractKeysArrayFromPack(provider, pack) {
    if (provider === 'deploy') return pack.deployKeys || [];
    if (provider === 'intellavus') return pack.intellavusKeys || [];
    if (provider === 'beeknoee') return pack.beeknoeeKeys || [];
    if (provider === 'groq') return pack.groqKeys || [];
    if (provider === 'openrouter') return pack.openrouterKeys || [];
    if (provider === 'ifm') return pack.ifmKeys || [];
    return pack.geminiKeys || [];
}

export async function listKeys({ env, url }) {
    const reqProvider = url?.searchParams?.get('provider');
    const [geminiKeys, deployPack, intellavusPack, groqKeys, openrouterKeys, beeknoeePack, ifmKeys] = await Promise.all([
        keyStore.list(env, 'gemini'),
        buildDollarKeysPayload(env, 'deploy'),
        buildDollarKeysPayload(env, 'intellavus'),
        keyStore.list(env, 'groq'),
        keyStore.list(env, 'openrouter'),
        buildBeeknoeeKeysPayload(env),
        keyStore.list(env, 'ifm')
    ]);
    const normProvider = reqProvider ? normalizeProvider(reqProvider) : '';
    const extra = {
        ...deployPack,
        ...intellavusPack,
        groqKeys,
        openrouterKeys,
        ...beeknoeePack,
        ifmKeys
    };
    if (normProvider === 'deploy') return { keys: deployPack.deployKeys, ...extra };
    if (normProvider === 'intellavus') return { keys: intellavusPack.intellavusKeys, ...extra };
    if (normProvider === 'groq') return { keys: groqKeys, ...extra };
    if (normProvider === 'openrouter') return { keys: openrouterKeys, ...extra };
    if (normProvider === 'beeknoee') return { keys: beeknoeePack.beeknoeeKeys, ...extra };
    if (normProvider === 'ifm') return { keys: ifmKeys, ...extra };
    return { keys: geminiKeys, ...extra };
}

export async function addKey({ request, env, user }) {
    const body = await readJson(request);
    const provider = normalizeProvider(body.provider);
    const defaultBudgetUsd = provider === 'intellavus' ? INTELLAVUS_DEFAULT_KEY_BUDGET_USD : DEPLOY_DEFAULT_KEY_BUDGET_USD;
    const added = await keyStore.add(env, body.key, {
        provider,
        initialBudgetUsd: body.initialBudgetUsd ?? body.budgetUsd ?? defaultBudgetUsd,
        initialBudgetVnd: body.initialBudgetVnd ?? body.budgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND,
        label: body.label || ''
    });
    await audit(env, user, 'admin.key.add', {
        provider,
        keyHash: added.keyHash,
        ...(isDollarQuotaProvider(provider) ? { initialBudgetUsd: added.initialBudgetUsd } : {}),
        ...(isVndQuotaProvider(provider) ? { initialBudgetVnd: added.initialBudgetVnd } : {})
    });
    await publish(env, 'keys', { operation: 'add', provider });
    const listSnapshot = await keyStore.snapshot(env, provider);
    const pack = await buildProviderPack(env, provider, listSnapshot);
    return reply({ ok: true, provider, key: added, keys: extractKeysArrayFromPack(provider, pack), ...pack }, 201);
}

export async function removeKey({ env, user, params, url }) {
    const id = params.id || url.searchParams.get('id') || '';
    const explicitProvider = url.searchParams.get('provider');
    const provider = explicitProvider
        ? normalizeProvider(explicitProvider)
        : (await keyStore.findProviderById(env, id) || 'gemini');
    const remaining = await keyStore.remove(env, id, provider);
    await audit(env, user, 'admin.key.remove', { keyId: id, provider });
    await publish(env, 'keys', { operation: 'remove', provider });
    const pack = await buildProviderPack(env, provider, remaining);
    return { ok: true, provider, keys: extractKeysArrayFromPack(provider, pack), ...pack };
}

export async function clearAllKeys({ env, user, url }) {
    const provider = normalizeProvider(url?.searchParams?.get('provider'));
    const result = await keyStore.removeAll(env, provider);
    await audit(env, user, 'admin.key.clear-all', { provider, removedCount: result.removedCount });
    await publish(env, 'keys', { operation: 'clear-all', provider, removedCount: result.removedCount });
    const pack = await buildProviderPack(env, provider, []);
    return { ok: true, provider, removedCount: result.removedCount, keys: [], ...pack };
}

export async function setKeyStatus({ request, env, user, params, url }) {
    const body = await readJson(request);
    const explicitProvider = body.provider || url?.searchParams?.get('provider');
    const provider = explicitProvider
        ? normalizeProvider(explicitProvider)
        : (await keyStore.findProviderById(env, params.id) || 'gemini');

    if ((isDollarQuotaProvider(provider) || isVndQuotaProvider(provider))
        && (body.initialBudgetUsd !== undefined || body.budgetUsd !== undefined || body.initialBudgetVnd !== undefined || body.budgetVnd !== undefined || body.label !== undefined)) {
        if (body.status !== undefined && !['active', 'disabled'].includes(body.status)) {
            throw new HttpError(400, 'status phải là active hoặc disabled.');
        }
        const key = await keyStore.updateMeta(env, params.id, body, provider);
        if (isDollarQuotaProvider(provider) && (body.initialBudgetUsd !== undefined || body.budgetUsd !== undefined)) {
            await callCoordinator(env, 'adjustDeployKeyLedger', {
                provider,
                keyHash: key.keyHash,
                resetSpent: body.resetSpent === true,
                clearExhausted: true,
                budgetUsd: key.initialBudgetUsd
            }).catch(() => {});
        } else if (isVndQuotaProvider(provider) && (body.initialBudgetVnd !== undefined || body.budgetVnd !== undefined)) {
            await callCoordinator(env, 'adjustBeeknoeeKeyLedger', {
                keyHash: key.keyHash,
                resetSpent: body.resetSpent === true,
                clearExhausted: true,
                budgetVnd: key.initialBudgetVnd
            }).catch(() => {});
        }
        await audit(env, user, 'admin.key.update', {
            provider,
            keyId: params.id,
            status: key.status,
            ...(isDollarQuotaProvider(provider) ? { initialBudgetUsd: key.initialBudgetUsd } : {}),
            ...(isVndQuotaProvider(provider) ? { initialBudgetVnd: key.initialBudgetVnd } : {})
        });
        await publish(env, 'keys', { operation: 'update', provider });
        const pack = await buildProviderPack(env, provider, await keyStore.snapshot(env, provider));
        return { ok: true, provider, key, keys: extractKeysArrayFromPack(provider, pack), ...pack };
    }

    if (!['active', 'disabled'].includes(body.status)) throw new HttpError(400, 'status phải là active hoặc disabled.');
    const key = await keyStore.setStatus(env, params.id, body.status, provider);
    await audit(env, user, 'admin.key.status', { provider, keyId: params.id, status: body.status });
    await publish(env, 'keys', { operation: 'status', provider });
    const pack = await buildProviderPack(env, provider, await keyStore.snapshot(env, provider));
    return { ok: true, provider, key, keys: extractKeysArrayFromPack(provider, pack), ...pack };
}

export async function resetKeyCooldown({ request, env, user, params, url }) {
    const body = await request.json().catch(() => ({}));
    const explicitProvider = body.provider || url?.searchParams?.get('provider');
    const provider = explicitProvider
        ? normalizeProvider(explicitProvider)
        : (await keyStore.findProviderById(env, params.id) || 'gemini');
    const keys = await keyStore.list(env, provider);
    const entry = keys.find(item => item.id === params.id);
    if (!entry) throw new HttpError(404, 'Không tìm thấy API key.');
    const resetSpent = body.resetSpent === true;
    if (isDollarQuotaProvider(provider)) {
        await callCoordinator(env, 'adjustDeployKeyLedger', {
            provider,
            keyHash: entry.keyHash,
            resetSpent,
            clearExhausted: true,
            budgetUsd: entry.initialBudgetUsd
        });
    } else if (isVndQuotaProvider(provider)) {
        await callCoordinator(env, 'adjustBeeknoeeKeyLedger', {
            keyHash: entry.keyHash,
            resetSpent,
            clearExhausted: true,
            budgetVnd: entry.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND
        });
    } else {
        await callCoordinator(env, 'reset', { keyHash: entry.keyHash, resetAll: false, provider });
    }
    await audit(env, user, 'admin.key.cooldown-reset', { provider, keyHash: entry.keyHash, resetSpent });
    const providerLabel = PROVIDER_LABELS[provider] || provider;
    let message = `Đã mở khóa và reset hạn mức ${providerLabel} cho key ${entry.keyHash}`;
    if (isDollarQuotaProvider(provider) && resetSpent) {
        message = `Đã reset số dư về $${Number(entry.initialBudgetUsd || 1).toFixed(5)} và mở khóa ${providerLabel} key ${entry.keyHash}`;
    } else if (isVndQuotaProvider(provider) && resetSpent) {
        message = `Đã reset số dư về ${Math.round(Number(entry.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND))}₫ và mở khóa Beeknoee key ${entry.keyHash}`;
    }
    return { success: true, message };
}

async function pingGeminiKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
            method: 'GET',
            headers: { 'Accept': 'application/json', 'x-goog-api-key': key },
            signal: AbortSignal.timeout(10000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            return { ok: true, status: response.status, latencyMs, message: 'Hoạt động tốt' };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errMsg;
        } catch { /* bỏ qua */ }
        return { ok: false, status: response.status, latencyMs, message: errMsg };
    } catch (err) {
        const latencyMs = Date.now() - start;
        return { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (10s)' : (err?.message || 'Lỗi kết nối') };
    }
}

async function pingDeployKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://api.deploy.com/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`
            },
            body: JSON.stringify({
                model: 'zai-org/glm-5.3-flash',
                messages: [{ role: 'user', content: '1' }],
                max_tokens: 1,
                reasoning_effort: 'low'
            }),
            signal: AbortSignal.timeout(12000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            return { ok: true, status: response.status, latencyMs, message: 'Hoạt động tốt (Còn số dư)' };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errJson.detail || errJson.message || errMsg;
        } catch { /* bỏ qua */ }
        const exhausted = response.status === 405 || response.status === 402 || /paused|balance|credit|insufficient/i.test(errMsg);
        return {
            ok: false,
            exhausted,
            status: response.status,
            latencyMs,
            message: exhausted ? 'Hết tiền ($0.00 / Organization paused)' : errMsg
        };
    } catch (err) {
        const latencyMs = Date.now() - start;
        return { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (12s)' : (err?.message || 'Lỗi kết nối') };
    }
}

async function pingIntellavusKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://intellavus.com/api/v1/gateway/chat/completions', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`
            },
            body: JSON.stringify({
                model: 'qwen3.5-flash',
                messages: [{ role: 'user', content: '1' }],
                max_tokens: 1,
                enable_thinking: false
            }),
            signal: AbortSignal.timeout(12000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            return { ok: true, status: response.status, latencyMs, message: 'Hoạt động tốt (Còn số dư)' };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errJson.detail || errJson.message || errMsg;
        } catch { /* bỏ qua */ }
        const exhausted = response.status === 402 || response.status === 405
            || /paused|balance|credit|insufficient|arrearage|quota\s*exceeded|余额不足|欠费|额度不足/i.test(errMsg);
        const unauthorized = response.status === 401 || response.status === 403
            || /invalid_api_key|未登录|登录已过期|unauthorized/i.test(errMsg);
        return {
            ok: false,
            exhausted,
            status: response.status,
            latencyMs,
            message: exhausted
                ? 'Hết tiền ($0.00 / Hết số dư tài khoản)'
                : (unauthorized ? 'API Key không hợp lệ hoặc đã bị vô hiệu hóa' : errMsg)
        };
    } catch (err) {
        const latencyMs = Date.now() - start;
        return { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (12s)' : (err?.message || 'Lỗi kết nối') };
    }
}

async function pingGroqKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://api.groq.com/openai/v1/models', {
            method: 'GET',
            headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${key}` },
            signal: AbortSignal.timeout(10000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            return { ok: true, status: response.status, latencyMs, message: 'Groq Cloud hoạt động tốt (Free Tier)' };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errMsg;
        } catch { /* bỏ qua */ }
        return { ok: false, status: response.status, latencyMs, message: errMsg };
    } catch (err) {
        const latencyMs = Date.now() - start;
        return { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (10s)' : (err?.message || 'Lỗi kết nối') };
    }
}

async function pingOpenRouterKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://openrouter.ai/api/v1/key', {
            method: 'GET',
            headers: {
                'Accept': 'application/json',
                'Authorization': `Bearer ${key}`,
                'HTTP-Referer': 'https://hoidap247automation.netlify.app',
                'X-Title': 'Hoidap247 Automation'
            },
            signal: AbortSignal.timeout(10000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            const info = await response.json().catch(() => null);
            const rem = info?.data?.limit_remaining;
            const suffix = typeof rem === 'number' ? ` · Còn $${rem.toFixed(4)}` : ' (Free Tier)';
            return { ok: true, status: response.status, latencyMs, message: `OpenRouter hoạt động tốt${suffix}` };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errMsg;
        } catch { /* bỏ qua */ }
        return { ok: false, status: response.status, latencyMs, message: errMsg };
    } catch (err) {
        const latencyMs = Date.now() - start;
        return { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (10s)' : (err?.message || 'Lỗi kết nối') };
    }
}

async function pingBeeknoeeKey(key) {
    const start = Date.now();
    const endpoints = [
        'https://platform.beeknoee.com/v1/chat/completions',
        'https://platform.beeknoee.com/api/v1/chat/completions'
    ];
    let lastErr = null;
    for (const endpoint of endpoints) {
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${key}`
                },
                body: JSON.stringify({
                    model: 'bee-tok/deepseek-v4.1-flash-1214',
                    messages: [{ role: 'user', content: '1' }],
                    max_tokens: 1
                }),
                signal: AbortSignal.timeout(12000)
            });
            const latencyMs = Date.now() - start;
            if (response.ok) {
                return { ok: true, status: response.status, latencyMs, message: 'Beeknoee hoạt động tốt' };
            }
            let errMsg = `HTTP ${response.status}`;
            try {
                const errJson = await response.json();
                errMsg = errJson.error?.message || errJson.detail || errJson.message || errMsg;
            } catch { /* bỏ qua */ }
            if (response.status === 404 && endpoint === endpoints[0]) {
                lastErr = { ok: false, status: response.status, latencyMs, message: errMsg };
                continue;
            }
            const exhausted = response.status === 402 || response.status === 405
                || /paused|balance|credit|insufficient|hết tiền|hết số dư/i.test(errMsg);
            return {
                ok: false,
                exhausted,
                status: response.status,
                latencyMs,
                message: exhausted ? 'Hết số dư (0₫)' : errMsg
            };
        } catch (err) {
            const latencyMs = Date.now() - start;
            lastErr = { ok: false, status: 0, latencyMs, message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (12s)' : (err?.message || 'Lỗi kết nối') };
        }
    }
    return lastErr || { ok: false, status: 0, latencyMs: Date.now() - start, message: 'Không thể kết nối Beeknoee' };
}

async function pingIfmKey(key) {
    const start = Date.now();
    try {
        const response = await fetch('https://api.ifm.ai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`
            },
            body: JSON.stringify({
                model: 'IFM/K2-Horizon-375B-A23B',
                messages: [{ role: 'user', content: '1' }],
                max_tokens: 1
            }),
            signal: AbortSignal.timeout(12000)
        });
        const latencyMs = Date.now() - start;
        if (response.ok) {
            return { ok: true, status: response.status, latencyMs, message: 'IFM (K2 Horizon) hoạt động tốt' };
        }
        let errMsg = `HTTP ${response.status}`;
        try {
            const errJson = await response.json();
            errMsg = errJson.error?.message || errJson.detail || errJson.message || errMsg;
        } catch { /* bỏ qua */ }
        return {
            ok: false,
            exhausted: response.status === 402,
            status: response.status,
            latencyMs,
            message: errMsg
        };
    } catch (err) {
        return {
            ok: false,
            status: 0,
            latencyMs: Date.now() - start,
            message: err?.name === 'TimeoutError' ? 'Hết thời gian chờ (12s)' : (err?.message || 'Lỗi kết nối')
        };
    }
}

async function pingKeyByProvider(provider, key) {
    if (provider === 'deploy') return pingDeployKey(key);
    if (provider === 'intellavus') return pingIntellavusKey(key);
    if (provider === 'groq') return pingGroqKey(key);
    if (provider === 'openrouter') return pingOpenRouterKey(key);
    if (provider === 'beeknoee') return pingBeeknoeeKey(key);
    if (provider === 'ifm') return pingIfmKey(key);
    return pingGeminiKey(key);
}

export async function testKey({ env, params, url }) {
    const explicitProvider = url?.searchParams?.get('provider');
    const item = await keyStore.getPlaintext(env, params.id, explicitProvider || null);
    const provider = item.provider || 'gemini';
    const test = await pingKeyByProvider(provider, item.key);
    if (isDollarQuotaProvider(provider) && test.exhausted) {
        const defaultBudget = provider === 'intellavus' ? INTELLAVUS_DEFAULT_KEY_BUDGET_USD : DEPLOY_DEFAULT_KEY_BUDGET_USD;
        await callCoordinator(env, 'markDeployExhausted', {
            provider,
            keyHash: item.keyHash,
            budgetUsd: item.initialBudgetUsd ?? defaultBudget
        }).catch(() => {});
    } else if (isVndQuotaProvider(provider) && test.exhausted) {
        await callCoordinator(env, 'markBeeknoeeExhausted', {
            keyHash: item.keyHash,
            budgetVnd: item.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND
        }).catch(() => {});
    }
    return { id: item.id, provider, keyHash: item.keyHash, status: item.status, test };
}

export async function testAllKeys({ request, env, url }) {
    const body = await request.json().catch(() => ({}));
    const provider = normalizeProvider(body.provider || url?.searchParams?.get('provider'));
    const all = await keyStore.getAllWithPlaintext(env, provider);
    const defaultBudget = provider === 'intellavus' ? INTELLAVUS_DEFAULT_KEY_BUDGET_USD : DEPLOY_DEFAULT_KEY_BUDGET_USD;
    const results = await Promise.all(all.map(async item => {
        const test = await pingKeyByProvider(provider, item.key);
        if (isDollarQuotaProvider(provider) && test.exhausted) {
            await callCoordinator(env, 'markDeployExhausted', {
                provider,
                keyHash: item.keyHash,
                budgetUsd: item.initialBudgetUsd ?? defaultBudget
            }).catch(() => {});
        } else if (isVndQuotaProvider(provider) && test.exhausted) {
            await callCoordinator(env, 'markBeeknoeeExhausted', {
                keyHash: item.keyHash,
                budgetVnd: item.initialBudgetVnd ?? BEEKNOEE_DEFAULT_KEY_BUDGET_VND
            }).catch(() => {});
        }
        return { id: item.id, provider, keyHash: item.keyHash, status: item.status, test };
    }));
    return { provider, results };
}

export async function revealKey({ env, user, params, url }) {
    const explicitProvider = url?.searchParams?.get('provider');
    const item = await keyStore.getPlaintext(env, params.id, explicitProvider || null);
    await audit(env, user, 'admin.key.reveal', { provider: item.provider, id: item.id, keyHash: item.keyHash });
    return reply({ id: item.id, provider: item.provider, keyHash: item.keyHash, key: item.key, status: item.status }, 200, { 'Cache-Control': 'no-store' });
}

/** Xuất toàn bộ API key kèm plaintext cho Super Admin (có ghi audit log). */
export async function exportKeys({ env, user, url }) {
    const provider = normalizeProvider(url?.searchParams?.get('provider'));
    const items = await keyStore.getAllWithPlaintext(env, provider);
    await audit(env, user, 'admin.key.export', { provider, count: items.length });
    return reply({
        provider,
        exportedAt: new Date().toISOString(),
        total: items.length,
        keys: items
    }, 200, { 'Cache-Control': 'no-store' });
}

export async function deduplicateKeys({ request, env, user, url }) {
    const body = await request.json().catch(() => ({}));
    const provider = normalizeProvider(body.provider || url?.searchParams?.get('provider'));
    const result = await keyStore.deduplicate(env, provider);
    if (result.removedCount > 0) {
        await audit(env, user, 'admin.key.deduplicate', {
            provider,
            removedCount: result.removedCount,
            duplicateKeyHashes: result.duplicateKeyHashes
        });
        await publish(env, 'keys', { operation: 'deduplicate', provider, removedCount: result.removedCount });
    }
    const pack = await buildProviderPack(env, provider, result.keys);
    return { ok: true, ...result, keys: extractKeysArrayFromPack(provider, pack), ...pack };
}

// ---------------------------------------------------------------------------
// Mã Pro
// ---------------------------------------------------------------------------

export async function createProCode({ request, env, user }) {
    const body = await readJson(request);
    const code = safeText(body.code, 80).toUpperCase();
    const duration = safeText(body.duration, 12);
    if (!/^[A-Z0-9_-]{6,80}$/.test(code) || !isValidProDuration(duration)) throw new HttpError(400, 'Mã Pro hoặc thời hạn không hợp lệ.');
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new HttpError(400, 'expiresAt không hợp lệ.');
    await createCodeDoc(env, user, code, duration, expiresAt);
    return reply({ ok: true, code }, 201);
}

    async function createCodeDoc(env, actor, code, duration, expiresAt = null, extra = {}) {
        try {
            await firestore.create(env, 'proCodes', code, toFirestoreFields({
            used: false, usedBy: '', duration, createdAt: new Date(), createdBy: actor.identity.uid, expiresAt, ...extra
            }));
        } catch (error) {
            if (error?.status === 409) throw new HttpError(409, 'Mã Pro đã tồn tại.');
            throw error;
        }
    }

    // ---------------------------------------------------------------------------
    // Quản lý & Duyệt Báo cáo lỗi (Bug Reports — Admin & CTV)
    // ---------------------------------------------------------------------------

    export async function listBugReports({ env, url }) {
        const statusFilter = safeText(url.searchParams.get('status') || '', 24).toLowerCase();
        const page = await listPage(env, 'bugReports', { orderField: 'createdAt', url, defaultLimit: 100 });
        const allItems = page.items || [];
        const pendingCount = allItems.filter(i => i.status === 'pending' || i.status === 'in_progress').length;
        const items = statusFilter && ['pending', 'in_progress', 'approved', 'rejected'].includes(statusFilter)
            ? allItems.filter(i => i.status === statusFilter)
            : allItems;
        return { items, total: allItems.length, pendingCount, nextCursor: page.nextCursor };
    }

    export async function reviewBugReport({ request, env, user, params }) {
        const id = assertDocId(params.id, 'ID báo cáo lỗi');
        const body = await readJson(request);
        const nextStatus = safeText(body.status || '', 24).toLowerCase();
        if (!['in_progress', 'approved', 'rejected'].includes(nextStatus)) {
            throw new HttpError(400, 'Trạng thái duyệt phải là in_progress, approved hoặc rejected.');
        }
        const reviewNote = safeText(body.reviewNote || '', 2000);

        const path = docPath('bugReports', id);
        const doc = await firestore.tryGet(env, path);
        const report = firestoreDocumentToObject(doc);
        if (!report) throw new HttpError(404, 'Không tìm thấy báo cáo lỗi.');

        const now = new Date();
        const isAdmin = Boolean(user.roles?.isAdmin || user.roles?.isSuperAdmin);

        if (nextStatus === 'approved') {
            if (report.status === 'approved' && report.rewardCode) {
                throw new HttpError(409, `Báo cáo này đã được duyệt và cấp mã PRO (${report.rewardCode}) trước đó.`);
            }
            const rawDays = parseInt(body.rewardDays, 10);
            const minDays = isAdmin ? 1 : 7;
            const maxDays = isAdmin ? 365 : 30;
            if (!Number.isFinite(rawDays) || rawDays < minDays || rawDays > maxDays) {
                throw new HttpError(400, isAdmin
                    ? 'Số ngày PRO thưởng phải từ 1 đến 365 ngày.'
                    : 'Cộng tác viên được cấp thưởng từ 7 ngày (1 tuần) đến 30 ngày (1 tháng).');
            }
            const duration = `${rawDays}d`;
            let rewardCode = '';
            for (let i = 0; i < 4; i++) {
                const candidate = `BUG-${rawDays}D-${crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`;
                try {
                    await createCodeDoc(env, user, candidate, duration, null, {
                        source: 'bug-reward',
                        bugReportId: id,
                        targetUid: report.uid || '',
                        targetEmail: report.email || '',
                        rewardDays: rawDays
                    });
                    rewardCode = candidate;
                    break;
                } catch (err) {
                    if (err?.status === 409 && i < 3) continue;
                    throw err;
                }
            }

            await firestore.patch(env, path, toFirestoreFields({
                status: 'approved',
                rewardCode,
                rewardDays: rawDays,
                rewardDuration: duration,
                reviewNote,
                reviewedBy: user.identity.email || user.identity.uid,
                reviewedByRole: user.roles?.role || 'staff',
                reviewedAt: now,
                updatedAt: now
            }));

            if (report.uid && UID_PATTERN.test(report.uid)) {
                await firestore.patch(env, docPath('users', report.uid), toFirestoreFields({
                    latestBugReward: {
                        code: rewardCode,
                        days: rawDays,
                        duration,
                        reportId: id,
                        reportTitle: safeText(report.title || '', 120),
                        reviewNote: reviewNote.slice(0, 300),
                        awardedAt: now.toISOString()
                    }
                })).catch(err => console.warn('[bug-reward] patch user failed:', err?.message || err));
                invalidateProfile(report.uid);
            }

            await audit(env, user, 'admin.bug-report.approve', { targetId: id, rewardCode, rewardDays: rawDays, targetUid: report.uid });
            await notify(env, 'bugReports', 'approve').catch(() => { });
            return {
                ok: true,
                status: 'approved',
                rewardCode,
                rewardDays: rawDays,
                duration,
                message: `Đã duyệt báo cáo lỗi và tặng mã PRO ${rewardCode} (${rawDays} ngày) cho người dùng!`
            };
        }

        await firestore.patch(env, path, toFirestoreFields({
            status: nextStatus,
            reviewNote,
            reviewedBy: user.identity.email || user.identity.uid,
            reviewedByRole: user.roles?.role || 'staff',
            reviewedAt: now,
            updatedAt: now
        }));
        await audit(env, user, `admin.bug-report.${nextStatus}`, { targetId: id });
        await notify(env, 'bugReports', nextStatus).catch(() => { });
        return {
            ok: true,
            status: nextStatus,
            message: nextStatus === 'in_progress' ? 'Đã chuyển sang trạng thái Đang xử lý.' : 'Đã từ chối báo cáo lỗi.'
        };
    }

    export async function deleteBugReport({ env, user, params }) {
        const id = assertDocId(params.id, 'ID báo cáo lỗi');
        const path = docPath('bugReports', id);
        const existing = firestoreDocumentToObject(await firestore.tryGet(env, path));
        if (existing && Array.isArray(existing.imageKeys) && env.EXTENSION_KV) {
            await Promise.all(existing.imageKeys.slice(0, 5).map(k => env.EXTENSION_KV.delete(k).catch(() => { })));
        }
        await firestore.delete(env, path);
        await audit(env, user, 'admin.bug-report.delete', { targetId: id });
        return { ok: true };
    }

    // ---------------------------------------------------------------------------
    // Quản lý & Duyệt Báo Bug Hoidap247 (Admin Only — Unlimited / CTV / Tiền)
    // ---------------------------------------------------------------------------

    export async function listHoidapBugReports({ env, url }) {
        const statusFilter = safeText(url.searchParams.get('status') || '', 24).toLowerCase();
        const page = await listPage(env, 'hoidapBugReports', { orderField: 'createdAt', url, defaultLimit: 100 });
        const allItems = page.items || [];
        const pendingCount = allItems.filter(i => i.status === 'pending' || i.status === 'in_progress').length;
        const items = statusFilter && ['pending', 'in_progress', 'approved', 'rejected'].includes(statusFilter)
            ? allItems.filter(i => i.status === statusFilter)
            : allItems;
        return { items, total: allItems.length, pendingCount, nextCursor: page.nextCursor };
    }

    export async function reviewHoidapBugReport({ request, env, user, params }) {
        const id = assertDocId(params.id, 'ID báo cáo bug');
        const body = await readJson(request);
        const nextStatus = safeText(body.status || '', 24).toLowerCase();
        if (!['in_progress', 'approved', 'rejected'].includes(nextStatus)) {
            throw new HttpError(400, 'Trạng thái duyệt phải là in_progress, approved hoặc rejected.');
        }
        const reviewNote = safeText(body.reviewNote || '', 2000);
        const path = docPath('hoidapBugReports', id);
        const doc = await firestore.tryGet(env, path);
        const report = firestoreDocumentToObject(doc);
        if (!report) throw new HttpError(404, 'Không tìm thấy báo cáo bug Hoidap247.');

        const now = new Date();
        if (nextStatus === 'approved') {
            if (report.status === 'approved' && report.rewardGranted) {
                throw new HttpError(409, 'Báo cáo bug này đã được duyệt và trao thưởng trước đó.');
            }
            const grantUnlimited = body.grantUnlimited === true;
            const grantCtv = body.grantCtv === true;
            const cashReward = safeText(body.cashReward || '', 120);
            const otherReward = safeText(body.otherReward || '', 240);
            if (!grantUnlimited && !grantCtv && !cashReward && !otherReward) {
                throw new HttpError(400, 'Vui lòng chọn ít nhất 1 phần thưởng (Unlimited, Nâng CTV, Tiền thưởng hoặc Khác).');
            }

            const appliedRewards = [];
            if (report.uid && UID_PATTERN.test(report.uid) && (grantUnlimited || grantCtv)) {
                const targetProfile = firestoreDocumentToObject(await firestore.tryGet(env, docPath('users', report.uid))) || {};
                const userPatch = {};
                if (grantUnlimited) {
                    userPatch.isUnlimited = true;
                    userPatch.isPro = true;
                    userPatch.proActivatedAt = targetProfile.proActivatedAt || now;
                    userPatch.proExpiresAt = null;
                    appliedRewards.push('♾️ Gói Unlimited');
                }
                if (grantCtv) {
                    const currentRole = String(targetProfile.role || 'user').toLowerCase();
                    if (currentRole !== 'admin' && currentRole !== 'superadmin') {
                        const denied = checkUserMutation(user.roles, targetProfile, { role: 'contributor' });
                        if (denied) throw new HttpError(403, denied);
                        userPatch.role = 'contributor';
                    }
                    appliedRewards.push('🤝 Quyền Cộng tác viên (CTV)');
                }
                if (Object.keys(userPatch).length) {
                    await firestore.patch(env, docPath('users', report.uid), toFirestoreFields(userPatch));
                    invalidateProfile(report.uid);
                }
            } else {
                if (grantUnlimited) appliedRewards.push('♾️ Gói Unlimited');
                if (grantCtv) appliedRewards.push('🤝 Quyền CTV');
            }

            if (cashReward) appliedRewards.push(`💵 Tiền thưởng: ${cashReward}`);
            if (otherReward) appliedRewards.push(`🎁 ${otherReward}`);

            const rewardGranted = {
                unlimited: grantUnlimited,
                ctv: grantCtv,
                cashReward,
                otherReward,
                labels: appliedRewards,
                grantedAt: now.toISOString()
            };

            await firestore.patch(env, path, toFirestoreFields({
                status: 'approved',
                rewardGranted,
                reviewNote,
                reviewedBy: user.identity.email || user.identity.uid,
                reviewedAt: now,
                updatedAt: now
            }));
            await audit(env, user, 'admin.hoidap-bug.approve', {
                targetId: id,
                targetUid: report.uid,
                unlimited: grantUnlimited,
                ctv: grantCtv,
                cashReward
            });
            await notify(env, 'hoidapBugReports', 'approve').catch(() => { });
            return {
                ok: true,
                status: 'approved',
                rewardGranted,
                message: `Đã duyệt báo cáo bug Hoidap247 và trao: ${appliedRewards.join(' • ')}`
            };
        }

        await firestore.patch(env, path, toFirestoreFields({
            status: nextStatus,
            reviewNote,
            reviewedBy: user.identity.email || user.identity.uid,
            reviewedAt: now,
            updatedAt: now
        }));
        await audit(env, user, `admin.hoidap-bug.${nextStatus}`, { targetId: id });
        await notify(env, 'hoidapBugReports', nextStatus).catch(() => { });
        return {
            ok: true,
            status: nextStatus,
            message: nextStatus === 'in_progress' ? 'Đã chuyển sang Đang xác minh bug.' : 'Đã từ chối báo cáo bug.'
        };
    }

    export async function deleteHoidapBugReport({ env, user, params }) {
        const id = assertDocId(params.id, 'ID báo cáo bug');
        const path = docPath('hoidapBugReports', id);
        const existing = firestoreDocumentToObject(await firestore.tryGet(env, path));
        if (existing && Array.isArray(existing.imageKeys) && env.EXTENSION_KV) {
            await Promise.all(existing.imageKeys.slice(0, 5).map(k => env.EXTENSION_KV.delete(k).catch(() => { })));
        }
        await firestore.delete(env, path);
        await audit(env, user, 'admin.hoidap-bug.delete', { targetId: id });
        return { ok: true };
    }

    // ---------------------------------------------------------------------------
    // Danh sách / xoá dữ liệu
    // ---------------------------------------------------------------------------

    /** Handler liệt kê một collection (có phân trang). */
    export const listCollection = (collection, orderField, { filters } = {}) => async ({ env, url }) =>
        listPage(env, collection, { orderField, url, filters: filters ? filters(url) : [] });

    /** Liệt kê kho câu hỏi điểm danh, tự động đồng bộ/duyệt các câu hỏi đang chờ vào daily_questions */
    export async function listDailyQuestions({ env, url }) {
        try {
            const pendingDocs = await firestore.runQuery(env, {
                from: [{ collectionId: 'dailyQuestionCandidates' }],
                where: fieldFilter('status', 'EQUAL', { stringValue: 'pending' }),
                limit: 50
            });
            if (Array.isArray(pendingDocs) && pendingDocs.length > 0) {
                for (const doc of pendingDocs) {
                    const candidate = firestoreDocumentToObject(doc);
                    if (!candidate || candidate.status === 'rejected') continue;
                    const candDocId = doc.name.split('/documents/dailyQuestionCandidates/')[1];
                    const qId = safeText(candidate.questionId || candDocId, 120);
                    if (!qId) continue;
                    const existing = firestoreDocumentToObject(await firestore.tryGet(env, docPath('daily_questions', qId)));
                    await firestore.patch(env, docPath('daily_questions', qId), toFirestoreFields({
                        question_id: qId,
                        question: candidate.question,
                        answer_a: candidate.answer_a || '',
                        answer_b: candidate.answer_b || '',
                        answer_c: candidate.answer_c || '',
                        answer_d: candidate.answer_d || '',
                        correct_answer: String(candidate.correct_answer || 'A').toUpperCase(),
                        correct_answer_text: candidate.correct_answer_text || '',
                        image: candidate.image || '',
                        approved: true,
                        repeat_count: Number(existing?.repeat_count || 0) + 1,
                        source: 'attendance-auto-sync',
                        createdAt: existing?.createdAt || candidate.createdAt || new Date(),
                        updatedAt: new Date()
                    }));
                    if (candDocId) {
                        await firestore.patch(env, docPath('dailyQuestionCandidates', candDocId), toFirestoreFields({
                            status: 'approved',
                            updatedAt: new Date()
                        }));
                    }
                }
            }
        } catch (e) {
            console.warn('[listDailyQuestions] auto-promote pending error:', e?.message || e);
        }
        return listPage(env, 'daily_questions', { orderField: 'updatedAt', url });
    }

    /** Handler xoá một tài liệu theo `:id`. */
    export const deleteDocument = (collection, auditAction) => async ({ env, user, params }) => {
        await firestore.delete(env, docPath(collection, assertDocId(params.id)));
        await audit(env, user, auditAction, { targetId: params.id });
        return { ok: true };
    };

    export async function purgeSubmissions({ env, user, url }) {
        const days = Math.max(1, Math.min(Number(url.searchParams.get('days')) || 30, 365));
        const cutoff = new Date(Date.now() - days * 86_400_000);
        const docs = await firestore.runQuery(env, {
            from: [{ collectionId: 'submissions' }],
            where: fieldFilter('submittedAt', 'LESS_THAN', { timestampValue: cutoff.toISOString() }),
            select: { fields: [{ fieldPath: '__name__' }] }, limit: 500
        });
        const paths = docs.map(doc => doc.name.split('/documents/')[1]);
        if (paths.length) await firestore.batchDelete(env, paths);
        await audit(env, user, 'admin.submissions.purge', { days, deletedCount: paths.length });
        return { ok: true, deletedCount: paths.length, hasMore: paths.length === 500 };
    }

    // ---------------------------------------------------------------------------
    // Người dùng
    // ---------------------------------------------------------------------------

    /**
     * Một hàm duy nhất cho mọi thay đổi người dùng (route trực tiếp VÀ duyệt change-request).
     * `actor` là người thực hiện thật sự (với change-request: người duyệt), nên không thể leo thang đặc quyền qua CTV.
     */
    export async function applyUserUpdate(env, actor, uid, body) {
        if (!UID_PATTERN.test(uid || '')) throw new HttpError(400, 'UID không hợp lệ.');
        const target = firestoreDocumentToObject(await firestore.tryGet(env, docPath('users', uid))) || {};
        const denied = checkUserMutation(actor.roles, target, body);
        if (denied) throw new HttpError(/không hợp lệ/i.test(denied) ? 400 : 403, denied);

        const fields = {};
        const changes = {};
        if (body.role !== undefined) { fields.role = body.role; changes.role = body.role; }
        if (body.isBanned !== undefined) { fields.isBanned = body.isBanned === true; changes.isBanned = fields.isBanned; }
        if (body.blogChatBanned !== undefined) {
            fields.blogChatBanned = body.blogChatBanned === true;
            changes.blogChatBanned = fields.blogChatBanned;
            if (!fields.blogChatBanned) {
                fields.blogChatBanReason = '';
                fields.blogChatBanUntil = null;
                changes.blogChatBanReason = '';
                changes.blogChatBanUntil = null;
            }
        }
        if (body.blogChatBanReason !== undefined && fields.blogChatBanned !== false) {
            fields.blogChatBanReason = safeText(String(body.blogChatBanReason || ''), 300);
            changes.blogChatBanReason = fields.blogChatBanReason;
        }
        if (body.blogChatBanUntil !== undefined && fields.blogChatBanned !== false) {
            if (!body.blogChatBanUntil) {
                fields.blogChatBanUntil = null;
            } else {
                const until = new Date(body.blogChatBanUntil);
                if (Number.isNaN(until.getTime())) throw new HttpError(400, 'blogChatBanUntil không hợp lệ.');
                fields.blogChatBanUntil = until;
            }
            changes.blogChatBanUntil = fields.blogChatBanUntil;
        }
        if (body.isPro !== undefined) {
            fields.isPro = body.isPro === true;
            fields.proActivatedAt = fields.isPro ? new Date() : null;
            const expires = fields.isPro && body.proExpiresAt ? new Date(body.proExpiresAt) : null;
            if (expires && Number.isNaN(expires.getTime())) throw new HttpError(400, 'proExpiresAt không hợp lệ.');
            fields.proExpiresAt = expires;
            changes.isPro = fields.isPro;
        }
        if (body.isUnlimited !== undefined) {
            fields.isUnlimited = body.isUnlimited === true;
            changes.isUnlimited = fields.isUnlimited;
        }
        if (body.customDailyCredits !== undefined) {
            const cdc = Math.max(0, parseInt(body.customDailyCredits, 10) || 0);
            fields.customDailyCredits = cdc;
            changes.customDailyCredits = cdc;
        }
        const accounts = body.hoidap247Accounts;
        if (accounts !== undefined) {
            if (!Array.isArray(accounts)) throw new HttpError(400, 'hoidap247Accounts phải là mảng.');
            fields.hoidap247Accounts = accounts.slice(0, 20).map(item => safeText(String(item), 200)).filter(Boolean);
            fields.hoidap247User = fields.hoidap247Accounts.join(', ');
            changes.hoidap247Accounts = fields.hoidap247Accounts;
        }
        if (!Object.keys(fields).length) throw new HttpError(400, 'Không có thay đổi hợp lệ.');
        await firestore.patch(env, docPath('users', uid), toFirestoreFields(fields));
        invalidateProfile(uid);
        await audit(env, actor, 'admin.user.update', { targetUid: uid, changes });
        return { ok: true };
    }

    export async function patchUser({ request, env, user, params }) {
        return applyUserUpdate(env, user, params.id, await readJson(request));
    }

    // ---------------------------------------------------------------------------
    // Câu hỏi điểm danh
    // ---------------------------------------------------------------------------

    const QUESTION_FIELDS = ['question_id', 'question', 'answer_a', 'answer_b', 'answer_c', 'answer_d', 'correct_answer', 'correct_answer_text', 'image', 'approved', 'repeat_count'];

    export async function putDailyQuestion({ request, env, user, params }) {
        assertDocId(params.id, 'questionId');
        const body = await readJson(request);
        const update = {};
        for (const field of QUESTION_FIELDS) {
            if (body[field] === undefined) continue;
            if (field === 'approved') update[field] = body[field] === true;
            else if (field === 'repeat_count') update[field] = Math.max(0, Math.min(Number(body[field]) || 0, 1_000_000));
            else if (field === 'correct_answer') update[field] = safeText(String(body[field]), 1).toUpperCase();
            else update[field] = safeText(String(body[field]), field === 'question' ? 4000 : 3000);
        }
        if (update.correct_answer && !/^[A-D]$/.test(update.correct_answer)) throw new HttpError(400, 'correct_answer phải là A-D.');
        if (!Object.keys(update).length) throw new HttpError(400, 'Không có trường hợp lệ.');
        await firestore.patch(env, docPath('daily_questions', params.id), toFirestoreFields({ ...update, updatedAt: new Date(), updatedBy: user.identity.uid }));
        return { ok: true, id: params.id };
    }

    export const listCandidates = listCollection('dailyQuestionCandidates', 'updatedAt', {
        filters: url => [fieldFilter('status', 'EQUAL', { stringValue: url.searchParams.get('status') || 'pending' })]
    });

    async function reviewCandidate({ env, user, params }, approve) {
        const path = docPath('dailyQuestionCandidates', assertDocId(params.id));
        const candidate = firestoreDocumentToObject(await firestore.tryGet(env, path));
        if (!candidate || candidate.status !== 'pending') throw new HttpError(409, 'Candidate không tồn tại hoặc đã được xử lý.');
        if (!approve) {
            await firestore.patch(env, path, toFirestoreFields({ status: 'rejected', reviewedAt: new Date(), reviewedBy: user.identity.uid }));
            return { ok: true };
        }
        const questionId = safeText(candidate.questionId || params.id, 120);
        const existing = firestoreDocumentToObject(await firestore.tryGet(env, docPath('daily_questions', questionId)));
        await firestore.patch(env, docPath('daily_questions', questionId), toFirestoreFields({
            question_id: questionId, question: candidate.question,
            answer_a: candidate.answer_a || '', answer_b: candidate.answer_b || '', answer_c: candidate.answer_c || '', answer_d: candidate.answer_d || '',
            correct_answer: String(candidate.correct_answer || '').toUpperCase(), correct_answer_text: candidate.correct_answer_text || '', image: candidate.image || '',
            approved: true, repeat_count: Number(existing?.repeat_count || 0) + 1, source: 'attendance-admin',
            createdAt: existing?.createdAt || new Date(), updatedAt: new Date(), approvedAt: new Date(), approvedBy: user.identity.uid
        }));
        await firestore.patch(env, path, toFirestoreFields({ status: 'approved', approvedAt: new Date(), approvedBy: user.identity.uid }));
        return { ok: true, questionId };
    }
    export const approveCandidate = context => reviewCandidate(context, true);
    export const rejectCandidate = context => reviewCandidate(context, false);

    // ---------------------------------------------------------------------------
    // Phát hành
    // ---------------------------------------------------------------------------

    export async function publishRelease({ request, env, user }) {
        const body = await readJson(request);
        const version = safeText(body.version, 40);
        if (!version) throw new HttpError(400, 'Thiếu version.');
        const link = safeText(body.link, 2000);
        const notification = {
            enabled: true, version, mandatory: body.mandatory === true,
            message: safeText(body.message || body.changelog, 4000), link, fileName: safeText(body.fileName, 200),
            publishedAt: new Date().toISOString()
        };
        await updateConfig(env, { updateNotification: notification }, user.identity.uid);
        await firestore.create(env, 'extensionReleases', `release-${version}-${Date.now()}`, toFirestoreFields({
            version, name: safeText(body.name, 200), mandatory: notification.mandatory, message: notification.message, link, publishedAt: new Date()
        })).catch(error => console.warn('[release] không ghi được lịch sử:', error?.message || error));
        await audit(env, user, 'admin.release.publish', { version });
        return reply({ ok: true, version }, 201);
    }

    export async function uploadReleaseFile({ request, env, user, url }) {
        const release = await uploadRelease(request, env, url.searchParams.get('version') || '');
        await audit(env, user, 'admin.release.upload', { version: release.version, size: release.size });
        return {
            success: true, message: `Đã lưu tệp ${release.filename} thành công lên máy chủ Cloudflare!`,
            version: release.version, filename: release.filename, sizeBytes: release.size,
            downloadUrl: `${url.origin}/api/v2/releases/download?version=${encodeURIComponent(release.version)}`,
            latestUrl: `${url.origin}/api/v2/releases/download`
        };
    }

    // ---------------------------------------------------------------------------
    // Soạn điều khoản bằng AI
    // ---------------------------------------------------------------------------

    export async function rewriteTerms({ request, env, user }) {
        const body = await readJson(request);
        const { instruction = '', content = '', systemInstruction: custom = '' } = body;
        const config = await getConfig(env);
        const limits = getModelLimits(config);
        const model = (typeof body.model === 'string' && body.model.trim()) || config.aiModelConfig?.fallback || 'gemini-3.5-flash-lite';
        if (!limits[model]) throw new HttpError(400, `Model "${model}" không hợp lệ hoặc không tồn tại.`);
        if (typeof instruction !== 'string' || instruction.length > MAX_REWRITE_INSTRUCTION_LENGTH) throw new HttpError(400, `Prompt hướng dẫn quá dài (tối đa ${MAX_REWRITE_INSTRUCTION_LENGTH} ký tự).`);
        if (typeof content !== 'string' || content.length > MAX_REWRITE_CONTENT_LENGTH) throw new HttpError(400, `Nội dung quá dài (tối đa ${MAX_REWRITE_CONTENT_LENGTH} ký tự).`);
        if (typeof custom !== 'string' || custom.length > 20000) throw new HttpError(400, 'System Prompt tùy chỉnh quá dài (tối đa 20,000 ký tự).');

        const systemInstruction = custom.trim() || resolvePrompts(config).rewriteTerms;
        const userPrompt = `[YÊU CẦU / PROMPT THÊM TỪ ADMIN]:
${instruction || 'Chỉnh sửa, hoàn thiện và nâng cấp nội dung điều khoản sử dụng và chính sách bảo mật cho thật rõ ràng, mạch lạc, giàu icon sinh động và cấu trúc markdown chuyên nghiệp.'}

[NỘI DUNG ĐÃ VIẾT HIỆN TẠI]:
${content || '(Chưa có nội dung, hãy dựa vào tổng quan hệ thống và yêu cầu trên để viết nội dung điều khoản và bảo mật hoàn chỉnh)'}

HÃY BẮT ĐẦU NGAY BẰNG NỘI DUNG ĐIỀU KHOẢN HOÀN CHỈNH:`;
        const result = await generateText(env, { model, systemInstruction, userPrompt, user });
        return { success: true, content: result.content, model: result.model };
    }

    // ---------------------------------------------------------------------------
    // Yêu cầu thay đổi của CTV — registry hành động
    // ---------------------------------------------------------------------------

    const deleteAction = (collection, label) => async ({ env, targetId }) => {
        if (!targetId) return { executed: false, reason: `Không tìm thấy ID ${label} cần xóa.` };
        await firestore.delete(env, docPath(collection, assertDocId(targetId)));
        return { executed: true, targetId, message: `Đã xóa ${label} ${targetId}` };
    };

    const flag = (payload, ...names) => {
        for (const name of names) if (payload[name] !== undefined) return Boolean(payload[name]);
        return true;
    };

    async function updateUserAction({ env, admin, payload, targetId }, body) {
        const uid = payload.uid || targetId;
        if (!uid) return { executed: false, reason: 'Không tìm thấy UID người dùng.' };
        await applyUserUpdate(env, admin, uid, body);
        return { executed: true, targetUid: uid, ...body };
    }

    /** Mỗi action: tên (kèm alias cũ) → hàm thực thi dùng quyền của NGƯỜI DUYỆT. */
    const CHANGE_REQUEST_ACTIONS = [
        { names: ['deleteSubmission', 'submissions.delete'], run: deleteAction('submissions', 'Submission') },
        { names: ['deleteFeedback', 'feedback.delete'], run: deleteAction('feedbacks', 'Feedback') },
        { names: ['deleteBlacklist', 'deleteBlacklistUser', 'blacklist.delete'], run: deleteAction('voteBlacklist', 'mục Blacklist') },
        { names: ['deleteQuestion', 'questions.delete'], run: deleteAction('daily_questions', 'câu hỏi') },
        { names: ['deleteCode', 'pro-code.delete', 'deleteProCode'], run: deleteAction('proCodes', 'code') },
        {
            names: ['toggleBan', 'user.ban'],
            run: context => updateUserAction(context, { isBanned: flag(context.payload, 'targetValue', 'isBanned') })
        },
        {
            names: ['togglePro', 'user.pro'],
            run: context => updateUserAction(context, { isPro: flag(context.payload, 'targetValue', 'isPro') })
        },
        {
            names: ['user.update'],
            run: context => {
                const body = Object.fromEntries(['role', 'isBanned', 'blogChatBanned', 'blogChatBanReason', 'blogChatBanUntil', 'isPro', 'proExpiresAt', 'hoidap247Accounts'].filter(k => context.payload[k] !== undefined).map(k => [k, context.payload[k]]));
                if (context.payload.hoidap247User !== undefined && body.hoidap247Accounts === undefined) body.hoidap247Accounts = [context.payload.hoidap247User];
                return updateUserAction(context, body);
            }
        },
        {
            names: ['saveTermsConfig', 'saveTerms', 'terms.update'],
            run: async ({ env, admin, payload }) => {
                const formState = payload.formState || {};
                const termsConfig = payload.termsConfig || {
                    version: payload.version || formState.termsConfigVersion || '1.0',
                    title: payload.title || formState.termsConfigTitle || 'ĐIỀU KHOẢN SỬ DỤNG & BẢO MẬT',
                    content: payload.content || formState.termsConfigContent || '',
                    updatedAt: new Date().toISOString()
                };
                await updateConfig(env, { termsConfig, terms: termsConfig.content, termsVersion: termsConfig.version }, admin.identity.uid);
                return { executed: true, termsConfig, message: 'Đã lưu và ban hành điều khoản mới.' };
            }
        },
        {
            names: ['config.update', 'saveAiModelConfig', 'saveSystemPrompts', 'saveBroadcastNotification', 'savePlanQuotas', 'saveGeometryDrawConfig', 'saveFeaturesLock', 'saveAutoRouterConfig'],
            run: async ({ env, admin, payload, action }) => {
                const formState = payload.formState || {};
                const update = Object.fromEntries(CONFIG_ALLOWED.filter(k => payload[k] !== undefined).map(k => [k, payload[k]]));
                if (action === 'saveAiModelConfig' && !update.aiModelConfig && Object.keys(formState).length) {
                    const tiers = ['freeStandard', 'freeAdvanced', 'proStandard', 'proAdvanced', 'proReasoning', 'attendance'];
                    const aiModelConfig = {};
                    for (const tier of tiers) {
                        const suffix = tier[0].toUpperCase() + tier.slice(1);
                        if (formState[`model${suffix}`]) aiModelConfig[tier] = formState[`model${suffix}`];
                        if (formState[`model${suffix}Fallback`]) aiModelConfig[`${tier}Fallback`] = formState[`model${suffix}Fallback`];
                        if (formState[`extend${suffix}`] !== undefined) aiModelConfig[`${tier}Extend`] = formState[`extend${suffix}`] === true;
                    }
                    if (formState.modelFallback) aiModelConfig.fallback = formState.modelFallback;
                    if (formState.modelFallbackSecondary) aiModelConfig.fallbackSecondary = formState.modelFallbackSecondary;
                    if (Object.keys(aiModelConfig).length) {
                        const current = (await getConfig(env).catch(() => ({}))).aiModelConfig || {};
                        update.aiModelConfig = { ...current, ...aiModelConfig };
                    }
                }
                if (action === 'saveGeometryDrawConfig' && !update.geometryDrawConfig && Object.keys(formState).length) {
                    const current = (await getConfig(env).catch(() => ({}))).geometryDrawConfig || {};
                    const geoPatch = {};
                    if (formState.geoEnabledToggle !== undefined) geoPatch.enabled = Boolean(formState.geoEnabledToggle);
                    if (formState.geoStripTriggerToggle !== undefined) geoPatch.stripTriggerToken = Boolean(formState.geoStripTriggerToggle);
                    if (formState.geoInsertPosition) geoPatch.insertPosition = formState.geoInsertPosition;
                    if (formState.geoAllowedGroup) geoPatch.allowedGroup = formState.geoAllowedGroup;
                    const modelKeys = [
                        'geoModelFree', 'geoThinkingFree', 'geoFallbackFree', 'geoFallbackThinkingFree',
                        'geoModelPro', 'geoThinkingPro', 'geoFallbackPro', 'geoFallbackThinkingPro',
                        'geoModelReasoning', 'geoThinkingReasoning', 'geoFallbackReasoning', 'geoFallbackThinkingReasoning',
                        'geoModelAdmin', 'geoThinkingAdmin', 'geoFallbackAdmin', 'geoFallbackThinkingAdmin',
                        'geoPromptDensity', 'geoFallbackStrategy', 'geoDecorationMode', 'geoFramingMode',
                        'geoCropMode', 'geoSgkFontMode', 'geoSystemPromptInput'
                    ];
                    for (const k of modelKeys) {
                        if (formState[k] !== undefined) {
                            const targetKey = k === 'geoPromptDensity' ? 'promptDensity'
                                : k === 'geoFallbackStrategy' ? 'fallbackStrategy'
                                    : k === 'geoDecorationMode' ? 'decorationMode'
                                        : k === 'geoFramingMode' ? 'framingMode'
                                            : k === 'geoCropMode' ? 'cropMode'
                                                : k === 'geoSgkFontMode' ? 'sgkFontMode'
                                                    : k === 'geoSystemPromptInput' ? 'customSystemPrompt'
                                                        : k;
                            geoPatch[targetKey] = formState[k];
                        }
                    }
                    update.geometryDrawConfig = { ...current, ...geoPatch };
                }
                if (action === 'saveAutoRouterConfig' && !update.autoRouterConfig && Object.keys(formState).length) {
                    update.autoRouterConfig = normalizeAutoRouterConfig({
                        enabled: formState.autoRouterEnabledToggle,
                        allowedScope: formState.autoRouterScopeSelect,
                        mode: formState.autoRouterModeSelect,
                        confidenceThreshold: formState.autoRouterConfidenceInput,
                        timeoutMs: formState.autoRouterTimeoutInput,
                        uncertainStrategy: formState.autoRouterUncertainSelect,
                        calibrationMode: formState.autoRouterCalibrationSelect,
                        allowGatewayProxy: formState.autoRouterProxyToggle,
                        allowMathGeometryHint: formState.autoRouterGeoHintToggle
                    });
                } else if (update.autoRouterConfig !== undefined) {
                    update.autoRouterConfig = normalizeAutoRouterConfig(update.autoRouterConfig);
                }
                if (!Object.keys(update).length && Object.keys(formState).length) {
                    for (const key of ['promptWithImage', 'promptNoImage', 'promptInformaticsWithImage', 'promptInformaticsNoImage', 'promptAttendance', 'promptRewriteTerms', 'subjectPrompts', 'prompts']) {
                        if (formState[key] !== undefined) update[key] = formState[key];
                    }
                }
                if (!Object.keys(update).length) return { executed: true, message: 'Đã duyệt yêu cầu cập nhật cấu hình.' };
                const fields = await updateConfig(env, update, admin.identity.uid);
                return { executed: true, fields };
            }
        },
        {
            names: ['pro-code.create', 'createCode'],
            run: async ({ env, admin, payload }) => {
                const code = safeText(String(payload.code || payload.formState?.newCodeInput || ''), 80).toUpperCase() || `PRO-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
                const duration = safeText(payload.duration || payload.formState?.codeDuration || '1m', 12);
                if (!/^[A-Z0-9_-]{4,80}$/.test(code) || !PRO_DURATIONS.includes(duration)) return { executed: false, reason: 'Mã Pro hoặc thời hạn không hợp lệ.' };
                await createCodeDoc(env, admin, code, duration);
                return { executed: true, code, duration };
            }
        },
        {
            names: ['addApiKey', 'keys.add'],
            run: async ({ env, payload }) => {
                const rawKey = safeText(payload.key || payload.formState?.newApiKeyInput || '', 512);
                if (!rawKey) return { executed: false, reason: 'Không có API key hợp lệ trong yêu cầu.' };
                const added = await keyStore.add(env, rawKey);
                return { executed: true, keyId: added.id, fingerprint: added.fingerprint };
            }
        }
    ];

    const CHANGE_REQUEST_LOOKUP = new Map(CHANGE_REQUEST_ACTIONS.flatMap(entry => entry.names.map(name => [name, entry])));

    /** Tìm ID đối tượng trong payload; dự phòng: chuỗi "(id)" trong sourceLabel. */
    function resolveTargetId(payload, requestDoc) {
        const sourceLabel = safeText(String(payload.sourceLabel || requestDoc.sourceLabel || ''), 200);
        const raw = safeText(String(payload.targetId || payload.docId || payload.id || payload.uid || (Array.isArray(payload.args) ? payload.args[0] : '') || ''), 200);
        return raw || sourceLabel.match(/\(([^)]+)\)/)?.[1]?.trim() || '';
    }

    export async function reviewChangeRequest({ request, env, user, params }) {
        assertDocId(params.id, 'ID yêu cầu');
        const body = await readJson(request);
        if (!['approved', 'rejected'].includes(body.status)) throw new HttpError(400, 'Trạng thái review không hợp lệ.');
        const path = docPath('changeRequests', params.id);
        const doc = await firestore.tryGet(env, path);
        const requestDoc = firestoreDocumentToObject(doc);
        const staleProcessing = requestDoc?.status === 'processing' && Date.now() - new Date(requestDoc.updatedAt || 0).getTime() > 120_000;
        if (!requestDoc || (requestDoc.status !== 'pending' && !staleProcessing)) throw new HttpError(409, 'Yêu cầu không còn ở trạng thái chờ duyệt.');

        // Chiếm quyền xử lý (precondition updateTime): hai Admin duyệt cùng lúc → chỉ một người thắng.
        try {
            await firestore.commit(env, [firestore.buildWrite(path, { fields: toFirestoreFields({ status: 'processing', reviewedBy: user.identity.email, updatedAt: new Date() }), updateTime: doc.updateTime })]);
        } catch (error) {
            if (error?.status === 409 || error?.status === 412 || error?.firestoreStatus === 'FAILED_PRECONDITION' || error?.firestoreStatus === 'ABORTED') throw new HttpError(409, 'Yêu cầu đang được xử lý bởi quản trị viên khác.');
            throw error;
        }

        let executionResult = null;
        const reviewFields = { reviewNote: safeText(body.reviewNote, 2000), reviewedBy: user.identity.email, reviewedAt: new Date(), updatedAt: new Date() };
        if (body.status === 'approved' && requestDoc.action) {
            const payload = requestDoc.payload && typeof requestDoc.payload === 'object' ? requestDoc.payload : {};
            const entry = CHANGE_REQUEST_LOOKUP.get(requestDoc.action);
            try {
                executionResult = entry
                    ? await entry.run({ env, admin: user, payload, action: requestDoc.action, targetId: resolveTargetId(payload, requestDoc), requestDoc })
                    // Thao tác tuỳ biến: duyệt thủ công theo chỉ định của Admin.
                    : { executed: true, message: `Đã duyệt yêu cầu của CTV: ${safeText(requestDoc.sourceLabel || requestDoc.action, 200)}` };
            } catch (error) {
                const message = error instanceof HttpError ? error.message : 'Không thể thực thi yêu cầu.';
                if (!(error instanceof HttpError)) console.error('[change-request] thực thi lỗi:', error);
                await firestore.patch(env, path, toFirestoreFields({ ...reviewFields, status: 'failed', executionError: message }));
                await audit(env, user, 'change-request.failed', { targetId: params.id, error: message });
                await publish(env, 'change-request-reviewed', { id: params.id, status: 'failed' });
                return { ok: false, executionResult: { executed: false, error: message } };
            }
        }

        const status = executionResult?.executed === true ? 'executed' : body.status;
        await firestore.patch(env, path, toFirestoreFields({ ...reviewFields, status, ...(executionResult ? { executionResult } : {}) }));
        await audit(env, user, `change-request.${status}`, { targetId: params.id });
        await publish(env, 'change-request-reviewed', {
            id: params.id, status, sourceLabel: safeText(requestDoc.sourceLabel || requestDoc.action || '', 200),
            reviewNote: reviewFields.reviewNote.slice(0, 500), reviewedBy: user.identity.email
        });
        return { ok: true, executionResult };
    }

    // ---------------------------------------------------------------------------
    // Realtime (SSE) & webhook
    // ---------------------------------------------------------------------------

    const TICKET_TTL_MS = 60_000;

    /** Vé ngắn hạn để mở EventSource (không thể gắn header Authorization) mà không đưa ID token lên URL. */
    export async function createEventTicket({ env, user }) {
        return { ticket: await sealPayload(env, { kind: 'sse', uid: user.identity.uid, ts: Date.now() }), expiresInSec: TICKET_TTL_MS / 1000 };
    }

    async function isStaffToken(env, idToken) {
        const identity = await verifyFirebaseToken(idToken);
        if (!identity) return false;
        const profile = await loadProfile(env, identity.uid);
        const roles = getRoleState(identity, profile);
        return !profile.isBanned && (roles.isAdmin || roles.isContributor);
    }

    export async function streamEvents({ request, env, url }) {
        const ticket = url.searchParams.get('ticket');
        let allowed = false;
        if (ticket) {
            const payload = await openPayload(env, ticket);
            allowed = payload?.kind === 'sse' && Date.now() - Number(payload.ts || 0) < TICKET_TTL_MS;
        } else if (url.searchParams.get('token')) { // tương thích bản web cũ; sẽ bỏ cùng alias
            allowed = await isStaffToken(env, url.searchParams.get('token'));
        }
        if (!allowed) throw new HttpError(401, 'Phiên realtime không hợp lệ hoặc đã hết hạn.');
        const stream = await getCoordinatorStub(env).fetch('https://metrics/events');
        const headers = new Headers(stream.headers);
        for (const [name, value] of Object.entries(getCorsHeaders(request))) headers.set(name, value);
        return new Response(stream.body, { status: stream.status, headers });
    }

    /** Webhook Firestore → SSE. Xác thực bằng HMAC trên body, không dùng đăng nhập. */
    export async function firestoreEvent({ request, env }) {
        const raw = await request.text();
        if (!(await hmacMatches(env, raw, request.headers.get('X-Hoidap-Signature') || ''))) throw new HttpError(401, 'Webhook signature không hợp lệ.');
        let event;
        try { event = JSON.parse(raw); } catch { throw new HttpError(400, 'JSON không hợp lệ.'); }
        await notify(env, safeText(event.collection, 80), safeText(event.operation, 20));
        return { ok: true };
    }

    /** Lấy danh sách lịch sử các cuộc gọi AI chi tiết từ Durable Object */
    export async function listAiCalls({ env, url }) {
        const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit')) || 100));
        const task = url.searchParams.get('task') || '';
        const model = url.searchParams.get('model') || '';
        const status = url.searchParams.get('status') || '';
        const res = await callCoordinator(env, 'getCalls', { limit, task, model, status });
        return res;
    }

    /** Lấy đầy đủ Input / Output / Thinking của 1 cuộc gọi AI từ Durable Object */
    export async function getAiCallDetail({ env, params }) {
        const id = safeText(params?.id || '', 120);
        if (!id) throw new HttpError(400, 'Thiếu mã cuộc gọi AI.');
        const res = await callCoordinator(env, 'getCallDetail', { id });
        if (!res?.found) throw new HttpError(404, 'Không tìm thấy chi tiết cuộc gọi AI.');
        return res;
    }

    /** Lấy thống kê token thực tế (từ usageMetadata server) theo từng ngày (kết hợp DO + Firestore ai_metrics). */
    export async function listTokenHistory({ env, url }) {
        const limit = Math.min(365, Math.max(1, parseInt(url.searchParams.get('days')) || 180));
        const doData = await callCoordinator(env, 'getTokenHistory', { limit }).catch(() => ({ today: '', todayTokens: null, days: [] }));
        const merged = new Map();

        for (const day of (doData?.days || [])) {
            if (day && day.date) {
                merged.set(day.date, day);
            }
        }

        if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
            try {
                const page = await firestore.queryPage(env, 'ai_metrics', {
                    orderField: 'date',
                    direction: 'DESCENDING',
                    limit
                });
                for (const doc of (page?.docs || [])) {
                    const obj = firestoreDocumentToObject(doc);
                    if (!obj?.date) continue;
                    const fsTok = obj.tokens && typeof obj.tokens === 'object' ? obj.tokens : null;
                    if (!fsTok) continue;
                    const entry = {
                        date: obj.date,
                        input: Math.max(0, Number(fsTok.input) || 0),
                        output: Math.max(0, Number(fsTok.output) || 0),
                        thoughts: Math.max(0, Number(fsTok.thoughts) || 0),
                        cached: Math.max(0, Number(fsTok.cached) || 0),
                        total: Math.max(0, Number(fsTok.total) || 0),
                        costUsd: roundUsd(fsTok.costUsd || ((Number(obj.deploy?.spentUsd) || 0) + (Number(obj.intellavus?.spentUsd) || 0))),
                        callsWithTokens: Math.max(0, Number(fsTok.callsWithTokens) || 0),
                        byModel: fsTok.byModel && typeof fsTok.byModel === 'object' ? fsTok.byModel : {},
                        byTask: fsTok.byTask && typeof fsTok.byTask === 'object' ? fsTok.byTask : {},
                        updatedAt: obj.updatedAt || ''
                    };
                    const existing = merged.get(obj.date);
                    if (!existing || (obj.date !== doData.today && entry.total > (existing.total || 0))) {
                        merged.set(obj.date, entry);
                    }
                }
            } catch (e) {
                console.warn('[TokenHistory] Không đọc được Firestore ai_metrics:', e?.message || e);
            }
        }

        const days = Array.from(merged.values())
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .slice(0, limit);

        const totals = days.reduce((acc, d) => {
            acc.input += Number(d.input) || 0;
            acc.output += Number(d.output) || 0;
            acc.thoughts += Number(d.thoughts) || 0;
            acc.cached += Number(d.cached) || 0;
            acc.total += Number(d.total) || 0;
            acc.costUsd = roundUsd(acc.costUsd + (Number(d.costUsd) || 0));
            acc.callsWithTokens += Number(d.callsWithTokens) || 0;
            return acc;
        }, { input: 0, output: 0, thoughts: 0, cached: 0, total: 0, costUsd: 0, callsWithTokens: 0 });

        return {
            success: true,
            today: doData?.today || (days[0]?.date || ''),
            todayTokens: doData?.todayTokens || { input: 0, output: 0, thoughts: 0, total: 0, callsWithTokens: 0, byModel: {}, byTask: {} },
            totals: { ...totals, daysCount: days.length },
            days
        };
    }

    /** Xóa sạch lịch sử các cuộc gọi AI trong Durable Object (chỉ Admin) */
    export async function clearAiCalls({ env, user }) {
        await audit(env, user, 'admin.ai-calls.clear', { clearedAt: new Date().toISOString() });
        const res = await callCoordinator(env, 'clearCalls');
        return res;
    }

    /** Kiểm thử trực tiếp bộ định tuyến Gemini Decision 2 từ Admin Dashboard */
    export async function testAutoRouter({ request, env }) {
        const body = await readJson(request);
        const question = String(body?.question || '').trim();
        const images = Array.isArray(body?.images) ? body.images.slice(0, 3) : [];
        if (!question && !images.length) {
            throw new HttpError(400, 'Vui lòng nhập đề bài hoặc đính kèm ảnh để kiểm thử Decision 2.');
        }

        const simulatedTier = body?.simulatedTier === 'free' ? 'free' : 'pro';
        const isPro = simulatedTier === 'pro';
        const subject = safeText(body?.subject || 'Toán học', 100) || 'Toán học';
        const grade = safeText(body?.grade || '10', 30) || '10';

        const config = await getConfig(env);
        const quotas = getPlanQuotas(config);
        const keys = await keyStore.getActive(env);
        if (!keys.length) {
            throw new HttpError(503, 'Chưa cấu hình Google AI Studio API Key nào để thử nghiệm.');
        }

        const effectiveCustomModels = Array.isArray(body?.customGeminiModels)
            ? body.customGeminiModels
            : config.customGeminiModels;

        const baseAiModelConfig = (config.aiModelConfig && typeof config.aiModelConfig === 'object') ? config.aiModelConfig : {};
        let effectiveAiModelConfig = baseAiModelConfig;
        if (body?.aiModelConfig && typeof body.aiModelConfig === 'object' && !Array.isArray(body.aiModelConfig)) {
            const sanitizedOverride = {};
            for (const [k, v] of Object.entries(body.aiModelConfig)) {
                if (typeof v === 'string') {
                    sanitizedOverride[k] = v.trim();
                } else if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
                    sanitizedOverride[k] = v;
                } else if (k === 'tierPools' && v && typeof v === 'object' && !Array.isArray(v)) {
                    const cleanPools = {};
                    for (const tKey of TIER_POOL_KEYS) {
                        if (Array.isArray(v[tKey])) {
                            cleanPools[tKey] = normalizeTierPool(v[tKey], effectiveCustomModels);
                        }
                    }
                    sanitizedOverride.tierPools = cleanPools;
                }
            }
            effectiveAiModelConfig = { ...baseAiModelConfig, ...sanitizedOverride };
        }

        const remainingInput = body?.simulatedRemainingPoints;
        const hasNumericRemaining = remainingInput !== undefined && remainingInput !== null && remainingInput !== '' && Number.isFinite(Number(remainingInput));
        const usageBar = hasNumericRemaining
            ? { isUnlimited: false, remainingPoints: Math.max(0, Number(remainingInput)), maxPoints: 1000, usedPoints: Math.max(0, 1000 - Number(remainingInput)) }
            : { isUnlimited: true, remainingPoints: Infinity };

        let effectiveQuotas = quotas;
        if (body?.modelCredits && typeof body.modelCredits === 'object' && !Array.isArray(body.modelCredits)) {
            const sanitizedCredits = {};
            for (const [mKey, levels] of Object.entries(body.modelCredits)) {
                if (!levels || typeof levels !== 'object' || Array.isArray(levels)) continue;
                const cleanLevels = {};
                for (const [lvl, val] of Object.entries(levels)) {
                    const n = Number(val);
                    if (Number.isFinite(n) && n > 0 && n <= 10000) {
                        cleanLevels[String(lvl).toLowerCase().trim()] = Math.round(n);
                    }
                }
                if (Object.keys(cleanLevels).length) {
                    sanitizedCredits[String(mKey).toLowerCase().trim()] = cleanLevels;
                }
            }
            if (Object.keys(sanitizedCredits).length) {
                effectiveQuotas = {
                    ...quotas,
                    modelCredits: { ...(quotas?.modelCredits || {}), ...sanitizedCredits }
                };
            }
        }

        const candidates = buildAllowedCandidates({
            isPro,
            isUncapped: false,
            aiModelConfig: effectiveAiModelConfig,
            customGeminiModels: effectiveCustomModels,
            quotas: effectiveQuotas,
            usage: {},
            usageBar,
            hasGeometry: false
        });

        const defaultCandidate = candidates.find(c => c.tierKey === (isPro ? 'proStandard' : 'freeStandard')) || candidates[0];
        const cfg = normalizeAutoRouterConfig({
            ...getAutoRouterConfig(config),
            ...(body?.autoRouterConfig && typeof body.autoRouterConfig === 'object' ? body.autoRouterConfig : {}),
            enabled: true
        });

        if (candidates.length < 2) {
            return {
                success: true,
                simulatedTier,
                routed: false,
                decisionModel: DECISION_MODEL_ID,
                latencyMs: 0,
                fallbackReason: 'insufficient_candidates',
                selectedCandidate: defaultCandidate,
                defaultCandidate,
                candidates
            };
        }

        const decision = await routeWithDecisionModel(env, {
            question,
            subject,
            grade,
            images,
            candidates,
            defaultCandidate,
            autoRouterCfg: cfg,
            keys,
            modelLimits: getModelLimits(config),
            gatewayUrl: getAiGatewayUrl(env, config)
        });

        return {
            success: true,
            simulatedTier,
            routed: Boolean(decision.routed),
            decisionModel: decision.decisionModel || DECISION_MODEL_ID,
            latencyMs: decision.latencyMs || 0,
            rawChoice: decision.rawChoice || null,
            confidence: decision.confidence ?? null,
            probabilities: decision.probabilities || {},
            deepScore: decision.deepScore ?? null,
            visualScore: decision.visualScore ?? null,
            rubricScore: decision.rubricScore ?? null,
            trivialScore: decision.trivialScore ?? null,
            multiScore: decision.multiScore ?? null,
            fusedDifficulty: decision.fusedDifficulty ?? null,
            decisionMargin: decision.decisionMargin ?? null,
            rubricConfidence: decision.rubricConfidence ?? null,
            codeScore: decision.codeScore ?? null,
            precisionScore: decision.precisionScore ?? null,
            decisionEntropy: decision.decisionEntropy ?? null,
            calibrationMode: decision.calibrationMode || cfg.calibrationMode,
            calibrationApplied: Boolean(decision.calibrationApplied),
            reason: decision.reason || null,
            fallbackReason: decision.fallbackReason || null,
            error: decision.error || null,
            selectedCandidate: decision.selectedCandidate || defaultCandidate,
            defaultCandidate,
            candidates
        };
    }
