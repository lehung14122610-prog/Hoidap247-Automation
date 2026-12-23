import { getAiGatewayState } from './gateway.mjs';
import {
    BUILTIN_INTELLAVUS_MODELS,
    BUILTIN_GROQ_MODELS,
    BUILTIN_OPENROUTER_MODELS,
    BUILTIN_BEEKNOEE_MODELS,
    BUILTIN_IFM_MODELS
} from './custom-models.mjs';
import { adminV2, escapeHtml, showAdminToast } from './bridge.mjs';

let _metricsInterval = null;
let _lastMetricsData = null;
let _metricsRequestId = 0;
let _metricsProviderFilter = 'all';

function formatUsd(val, decimals = 5) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return `$${(0).toFixed(decimals)}`;
    return `$${n.toFixed(decimals)}`;
}

function formatVnd(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '0₫';
    if (n >= 100 || decimals === 0) return `${Math.round(n).toLocaleString('vi-VN')}₫`;
    return `${n.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: decimals })}₫`;
}

function formatCompactTokens(n) {
    const val = Math.max(0, Number(n) || 0);
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
    return val.toLocaleString('en-US');
}

function startAiMetricsPolling() {
    stopAiMetricsPolling();
    _metricsInterval = setInterval(() => {
        loadAiMetricsRealtime();
    }, 3000);
}

function stopAiMetricsPolling() {
    if (_metricsInterval) {
        clearInterval(_metricsInterval);
        _metricsInterval = null;
    }
}

function switchMetricsProviderFilter(provider = 'all') {
    const valid = ['all', 'gemini', 'groq', 'openrouter', 'beeknoee', 'ifm', 'deploy', 'intellavus'];
    _metricsProviderFilter = valid.includes(provider) ? provider : 'all';
    const wraps = {
        gemini: 'metricsProviderGeminiWrap',
        groq: 'metricsProviderGroqWrap',
        openrouter: 'metricsProviderOpenRouterWrap',
        beeknoee: 'metricsProviderBeeknoeeWrap',
        ifm: 'metricsProviderIfmWrap',
        deploy: 'metricsProviderDeployWrap',
        intellavus: 'metricsProviderIntellavusWrap'
    };
    for (const [k, elId] of Object.entries(wraps)) {
        const el = document.getElementById(elId);
        if (el) el.style.display = (_metricsProviderFilter === 'all' || _metricsProviderFilter === k) ? 'block' : 'none';
    }

    const styleMap = {
        all: { bg: 'rgba(99,102,241,0.25)', border: '#818cf8', color: '#c7d2fe' },
        gemini: { bg: 'rgba(99,102,241,0.25)', border: '#818cf8', color: '#c7d2fe' },
        groq: { bg: 'rgba(249,115,22,0.24)', border: '#fb923c', color: '#fed7aa' },
        openrouter: { bg: 'rgba(56,189,248,0.24)', border: '#38bdf8', color: '#bae6fd' },
        beeknoee: { bg: 'rgba(245,158,11,0.24)', border: '#fbbf24', color: '#fde68a' },
        ifm: { bg: 'rgba(16,185,129,0.24)', border: '#34d399', color: '#a7f3d0' },
        deploy: { bg: 'rgba(6,182,212,0.22)', border: '#22d3ee', color: '#22d3ee' },
        intellavus: { bg: 'rgba(168,85,247,0.24)', border: '#c084fc', color: '#e9d5ff' }
    };

    valid.forEach(key => {
        const btn = document.getElementById(`metricsFilterBtn-${key}`);
        if (!btn) return;
        const active = key === _metricsProviderFilter;
        const st = styleMap[key];
        btn.style.background = active ? st.bg : 'rgba(255,255,255,0.04)';
        btn.style.borderColor = active ? st.border : 'var(--border)';
        btn.style.color = active ? st.color : 'var(--text-secondary)';
    });
}

function handleRealtimeAiMetricsSSE(data) {
    if (!data) return;
    const now = Date.now();

    if (_lastMetricsData && (Array.isArray(_lastMetricsData.metrics) || _lastMetricsData.deploy || _lastMetricsData.intellavus)) {
        _lastMetricsData.isLive = true;
        let totalRpmNow = 0;
        let totalRpdToday = typeof data.total === 'number' ? data.total : (_lastMetricsData.totalRpdToday || 0);

        (_lastMetricsData.metrics || []).forEach(k => {
            if (!k.models) return;
            for (const mId in k.models) {
                const m = k.models[mId];
                const cleanModel = mId.replace(/[^a-zA-Z0-9_]/g, '_');
                const colonField = `${k.keyHash}:${mId}`;
                const legacyField = `${k.keyHash}_${cleanModel}`;

                if (data.raw) {
                    const rpdVal = data.raw[colonField] ?? data.raw[legacyField] ?? (data.total === 0 ? 0 : undefined);
                    if (typeof rpdVal === 'number') m.rpd = rpdVal;
                }
                if (data.timestamps) {
                    const tsList = data.timestamps[colonField] || data.timestamps[legacyField] || [];
                    if (Array.isArray(tsList)) m.rpm = tsList.filter(t => now - t < 60000).length;
                }
                totalRpmNow += (m.rpm || 0);
            }
        });

        _lastMetricsData.totalRpmNow = totalRpmNow;
        _lastMetricsData.totalRpdToday = typeof data.total === 'number' ? data.total : totalRpdToday;
        if (typeof data.routerTotal === 'number') {
            _lastMetricsData.routerRpdToday = data.routerTotal;
        }
        // Nếu SSE có cập nhật deployLedger/intellavusLedger hoặc daily → tải lại đầy đủ để số liệu $ khớp 100%
        if (data.deployLedger || data.deploy || data.intellavusLedger || data.intellavus || data.beeknoeeLedger || data.beeknoee) {
            loadAiMetricsRealtime(true);
            return;
        }
        renderAiMetricsUI(_lastMetricsData);
    } else {
        loadAiMetricsRealtime(true);
    }
}

function buildFallbackMetricsFromFirestore() {
    const state = getAiGatewayState();
    const totalKeys = state.currentApiKeys.length;
    const metrics = state.currentApiKeys.map((k, idx) => {
        const masked = typeof k === 'object' ? (k.fingerprint || k.id || `Key #${idx + 1}`) : `Key ${idx + 1}`;
        const keyHash = (typeof k === 'object' && k.keyHash) ? k.keyHash : 'key_' + idx;
        return {
            index: idx + 1,
            keyHash,
            maskedKey: masked,
            isDisabled: k?.status === 'disabled',
            cooldownRemainingSec: 0,
            models: {
                'gemini-helium': { rpm: 0, maxRpm: 5, rpd: 0, maxRpd: 20 },
                'gemini-4-hydrogen': { rpm: 0, maxRpm: 5, rpd: 0, maxRpd: 20 },
                'gemini-3.8-flash': { rpm: 0, maxRpm: 5, rpd: 0, maxRpd: 20 },
                'gemini-3.6-flash': { rpm: 0, maxRpm: 5, rpd: 0, maxRpd: 20 },
                'gemini-3.1-flash-lite': { rpm: 0, maxRpm: 15, rpd: 0, maxRpd: 500 },
                'gemini-3.5-flash-lite': { rpm: 0, maxRpm: 15, rpd: 0, maxRpd: 500 },
                'gemini-decision-2': { rpm: 0, maxRpm: 200, rpd: 0, maxRpd: 10000 }
            }
        };
    });

    const deployKeys = state.deployApiKeys || [];
    const totalBudgetUsd = deployKeys.reduce((s, k) => s + (Number(k?.initialBudgetUsd) || 1), 0);
    const totalSpentUsd = deployKeys.reduce((s, k) => s + (Number(k?.spentUsd) || 0), 0);
    const remainingUsd = deployKeys.reduce((s, k) => {
        if (k?.status === 'disabled' || k?.exhausted) return s;
        return s + Math.max(0, (Number(k?.initialBudgetUsd) || 1) - (Number(k?.spentUsd) || 0));
    }, 0);

    const intellavusKeys = state.intellavusApiKeys || [];
    const intTotalBudgetUsd = intellavusKeys.reduce((s, k) => s + (Number(k?.initialBudgetUsd) || 1), 0);
    const intTotalSpentUsd = intellavusKeys.reduce((s, k) => s + (Number(k?.spentUsd) || 0), 0);
    const intRemainingUsd = intellavusKeys.reduce((s, k) => {
        if (k?.status === 'disabled' || k?.exhausted) return s;
        return s + Math.max(0, (Number(k?.initialBudgetUsd) || 1) - (Number(k?.spentUsd) || 0));
    }, 0);

    return {
        success: true,
        isLive: false,
        totalKeys,
        activeKeys: metrics.filter(m => !m.isDisabled).length,
        totalRpmNow: 0,
        totalRpdToday: 0,
        metrics,
        deploy: {
            totalKeys: deployKeys.length,
            activeKeys: deployKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
            exhaustedKeys: deployKeys.filter(k => k?.exhausted).length,
            disabledKeys: deployKeys.filter(k => k?.status === 'disabled').length,
            totalBudgetUsd,
            activeBudgetUsd: totalBudgetUsd,
            totalSpentUsd,
            remainingUsd,
            spentTodayUsd: 0,
            requestsToday: 0,
            totalRequests: 0,
            totalRpmNow: 0,
            poolSummary: [
                {
                    id: 'deepseek-ai/deepseek-v4.1-flash-1017',
                    label: 'DeepSeek-V4.1-Flash-1017',
                    pricing: { inputPer1M: 0.10, outputPer1M: 0.35, cachePer1M: 0.003 },
                    rpmPerKey: 60, rpmNow: 0, maxPoolRpm: deployKeys.length * 60,
                    totalRequests: 0, todayRequests: 0, spentUsd: 0, todaySpentUsd: 0,
                    inputTokens: 0, cachedTokens: 0, outputTokens: 0,
                    estimatedRemainingCalls: Math.floor(remainingUsd / 0.00047)
                },
                {
                    id: 'zai-org/glm-5.3-flash',
                    label: 'Z.AI GLM-5.3-Flash',
                    pricing: { inputPer1M: 0.05, outputPer1M: 0.17, cachePer1M: 0.01 },
                    rpmPerKey: 60, rpmNow: 0, maxPoolRpm: deployKeys.length * 60,
                    totalRequests: 0, todayRequests: 0, spentUsd: 0, todaySpentUsd: 0,
                    inputTokens: 0, cachedTokens: 0, outputTokens: 0,
                    estimatedRemainingCalls: Math.floor(remainingUsd / 0.00023)
                }
            ],
            keys: deployKeys.map((k, idx) => ({
                index: idx + 1,
                id: k.id,
                keyHash: k.keyHash || `dep_${idx}`,
                label: k.label || '',
                status: k.status || 'active',
                maskedKey: k.fingerprint ? `${k.fingerprint.slice(0, 15)}••••` : `Key #${idx + 1}`,
                initialBudgetUsd: Number(k.initialBudgetUsd) || 1.0,
                spentUsd: Number(k.spentUsd) || 0,
                remainingUsd: Math.max(0, (Number(k.initialBudgetUsd) || 1.0) - (Number(k.spentUsd) || 0)),
                usedPct: 0,
                exhausted: Boolean(k.exhausted),
                requests: Number(k.requests) || 0,
                todayRequests: 0,
                todaySpentUsd: 0,
                inputTokens: 0,
                cachedTokens: 0,
                outputTokens: 0,
                rpmNow: 0,
                cooldownRemainingSec: 0,
                isDisabled: k.status === 'disabled' || Boolean(k.exhausted),
                models: {}
            }))
        },
        intellavus: {
            totalKeys: intellavusKeys.length,
            activeKeys: intellavusKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
            exhaustedKeys: intellavusKeys.filter(k => k?.exhausted).length,
            disabledKeys: intellavusKeys.filter(k => k?.status === 'disabled').length,
            totalBudgetUsd: intTotalBudgetUsd,
            activeBudgetUsd: intTotalBudgetUsd,
            totalSpentUsd: intTotalSpentUsd,
            remainingUsd: intRemainingUsd,
            spentTodayUsd: 0,
            requestsToday: 0,
            totalRequests: 0,
            totalRpmNow: 0,
            poolSummary: BUILTIN_INTELLAVUS_MODELS.map(m => {
                const benchmarkCost = (1200 / 1_000_000) * m.pricing.inputPer1M + (1000 / 1_000_000) * m.pricing.outputPer1M;
                return {
                    id: m.id,
                    label: m.label,
                    pricing: m.pricing,
                    vision: m.vision,
                    rpmPerKey: m.rpm || 300,
                    rpmNow: 0,
                    maxPoolRpm: intellavusKeys.length * (m.rpm || 300),
                    totalRequests: 0,
                    todayRequests: 0,
                    spentUsd: 0,
                    todaySpentUsd: 0,
                    inputTokens: 0,
                    cachedTokens: 0,
                    outputTokens: 0,
                    avgCostPerCallUsd: benchmarkCost,
                    estimatedRemainingCalls: benchmarkCost > 0 ? Math.floor(intRemainingUsd / benchmarkCost) : 0
                };
            }),
            keys: intellavusKeys.map((k, idx) => ({
                index: idx + 1,
                id: k.id,
                keyHash: k.keyHash || `int_${idx}`,
                label: k.label || '',
                status: k.status || 'active',
                maskedKey: k.fingerprint ? `${k.fingerprint.slice(0, 15)}••••` : `Key #${idx + 1}`,
                initialBudgetUsd: Number(k.initialBudgetUsd) || 1.0,
                spentUsd: Number(k.spentUsd) || 0,
                remainingUsd: Math.max(0, (Number(k.initialBudgetUsd) || 1.0) - (Number(k.spentUsd) || 0)),
                usedPct: 0,
                exhausted: Boolean(k.exhausted),
                requests: Number(k.requests) || 0,
                todayRequests: 0,
                todaySpentUsd: 0,
                inputTokens: 0,
                cachedTokens: 0,
                outputTokens: 0,
                rpmNow: 0,
                cooldownRemainingSec: 0,
                isDisabled: k.status === 'disabled' || Boolean(k.exhausted),
                models: {}
            }))
        }
    };
}

async function loadAiMetricsRealtime(manual = false) {
    const input = document.getElementById('backendUrlInput');
    let backendUrl = (input?.value || '').trim().replace(/\/+$/, '') || 'https://hoidap-backend.lehung14122610.workers.dev';
    if (!backendUrl.startsWith('http://') && !backendUrl.startsWith('https://')) {
        backendUrl = 'https://' + backendUrl;
    }

    _metricsRequestId = (_metricsRequestId || 0) + 1;
    const thisRequestId = _metricsRequestId;

    let fetchedData = null;

    if (backendUrl) {
        try {
            const data = await adminV2('/api/v2/admin/metrics');
            if (thisRequestId !== _metricsRequestId) return;
            if (data && data.success && (Array.isArray(data.metrics) || data.deploy || data.intellavus)) {
                data.isLive = true;
                fetchedData = data;
            }
        } catch (e) {
            // Worker unreachable — fall back gracefully
        }
    }

    if (thisRequestId !== _metricsRequestId) return;

    if (!fetchedData) {
        if (!_lastMetricsData || !_lastMetricsData.isLive) {
            fetchedData = buildFallbackMetricsFromFirestore();
        } else {
            fetchedData = _lastMetricsData;
        }
    }

    _lastMetricsData = fetchedData;
    renderAiMetricsUI(fetchedData);
}

function renderAiMetricsUI(data) {
    const totalKeys = data.totalKeys || 0;

    // 1. UPDATE CONNECTION BADGE
    const badge = document.getElementById('metricsConnectionBadge');
    const deployBadge = document.getElementById('deployMetricsConnectionBadge');
    const intellavusBadge = document.getElementById('intellavusMetricsConnectionBadge');
    const liveHtml = data.isLive
        ? '🟢 <b style="color:#10b981;">Live Gateway (Worker Active)</b>'
        : '🟡 <b style="color:#fbbf24;">Standby (Worker Chưa Kết Nối)</b>';
    const liveBg = data.isLive ? 'rgba(16,185,129,0.15)' : 'rgba(251,191,36,0.15)';
    if (badge) { badge.innerHTML = liveHtml; badge.style.background = liveBg; }
    if (deployBadge) { deployBadge.innerHTML = liveHtml; deployBadge.style.background = liveBg; }
    if (intellavusBadge) { intellavusBadge.innerHTML = liveHtml; intellavusBadge.style.background = liveBg; }

    // 2. UPDATE 6 GEMINI METRIC BOXES
    let computedTotalRpd = 0;
    let computedTotalRpm = 0;
    if (Array.isArray(data.metrics)) {
        data.metrics.forEach(k => {
            if (k.models) {
                for (const mId in k.models) {
                    if (mId !== 'gemini-decision-1' && mId !== 'gemini-decision-2') computedTotalRpd += (k.models[mId].rpd || 0);
                    computedTotalRpm += (k.models[mId].rpm || 0);
                }
            }
        });
    }
    const finalTotalRpd = (typeof data.totalRpdToday === 'number') ? data.totalRpdToday : computedTotalRpd;
    const finalTotalRpm = (typeof data.totalRpmNow === 'number') ? data.totalRpmNow : computedTotalRpm;

    const elTotalKeys = document.getElementById('metricsTotalKeys');
    if (elTotalKeys) elTotalKeys.textContent = totalKeys;
    const elActiveKeys = document.getElementById('metricsActiveKeys');
    if (elActiveKeys) elActiveKeys.textContent = data.activeKeys || 0;
    const elTotalRpm = document.getElementById('metricsTotalRpm');
    if (elTotalRpm) elTotalRpm.textContent = finalTotalRpm;
    const elTotalRpd = document.getElementById('metricsTotalRpd');
    if (elTotalRpd) elTotalRpd.textContent = finalTotalRpd;
    const elRouterRpdSub = document.getElementById('metricsRouterRpdSub');
    if (elRouterRpdSub) {
        elRouterRpdSub.textContent = `Decision 2 Router: ${Number(data.routerRpdToday || 0).toLocaleString()} lượt`;
    }

    const elFlashCap = document.getElementById('metricsFlashCapacity');
    if (elFlashCap) elFlashCap.textContent = `${totalKeys * 5} RPM • ${totalKeys * 20} RPD`;
    const elFlashLiteCap = document.getElementById('metricsFlashLiteCapacity');
    if (elFlashLiteCap) elFlashLiteCap.textContent = `${totalKeys * 15} RPM • ${(totalKeys * 500).toLocaleString()} RPD`;

    // 3. COMPUTE & RENDER GEMINI MODEL POOL SUMMARY TABLE
    const summaryBody = document.getElementById('modelPoolSummaryBody');
    const modelsMeta = [
        { id: 'gemini-helium', name: 'Gemini Helium', tier: 'Flash', color: '#38bdf8', rpm: 5, rpd: 20 },
        { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', tier: 'Flash', color: '#f472b6', rpm: 5, rpd: 20 },
        { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', tier: 'Flash', color: '#f472b6', rpm: 5, rpd: 20 },
        { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', tier: 'Flash', color: '#f472b6', rpm: 5, rpd: 20 },
        { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', tier: 'Flash Lite', color: '#38bdf8', rpm: 15, rpd: 500 },
        { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', tier: 'Flash Lite', color: '#38bdf8', rpm: 15, rpd: 500 },
        { id: 'gemini-decision-2', name: 'Gemini Decision 2 (Router)', tier: 'Decision', color: '#a78bfa', rpm: 200, rpd: 10000 }
    ];

    const customMeta = (getAiGatewayState().customGeminiModels || []).map(m => {
        if (!m || !m.id) return null;
        return { id: m.id, name: m.id, tier: 'Custom Studio', color: '#c084fc', rpm: m.rpm || 5, rpd: m.rpd || 20 };
    }).filter(Boolean);
    const allModelsMeta = [...modelsMeta, ...customMeta];

    if (summaryBody) {
        if (totalKeys === 0) {
            summaryBody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:20px; color:var(--neon-yellow);">⚠️ Chưa có Google AI Studio API Key nào trong hệ thống. Vui lòng thêm key ở Mục 1.</td></tr>';
        } else {
            summaryBody.innerHTML = '';
            allModelsMeta.forEach(m => {
                const totalPoolRpm = totalKeys * m.rpm;
                const totalPoolRpd = totalKeys * m.rpd;

                let usedRpdToday = 0;
                let usedRpmNow = 0;
                (data.metrics || []).forEach(k => {
                    const km = k.models?.[m.id];
                    if (km) {
                        usedRpdToday += (km.rpd || 0);
                        usedRpmNow += (km.rpm || 0);
                    }
                });

                const remainingRpd = Math.max(0, totalPoolRpd - usedRpdToday);
                const loadPct = totalPoolRpd > 0 ? Math.min(100, Math.round((usedRpdToday / totalPoolRpd) * 100)) : 0;
                const loadColor = loadPct >= 90 ? '#ef4444' : (loadPct >= 60 ? '#f59e0b' : '#10b981');

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td style="font-weight:700; color:var(--text-primary);">
                        <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${m.color}; margin-right:6px;"></span>
                        ${escapeHtml(m.name)}
                    </td>
                    <td style="text-align:center;">
                        <span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:4px; background:${m.tier === 'Flash' ? 'rgba(244,114,182,0.15)' : (m.tier === 'Decision' ? 'rgba(167,139,250,0.18)' : 'rgba(56,189,248,0.15)')}; color:${m.color};">
                            ${escapeHtml(m.tier)}
                        </span>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; color:var(--text-secondary);">${m.rpm} RPM • ${m.rpd} RPD</td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:${usedRpmNow > 0 ? '#60a5fa' : 'var(--text-muted)'};">${usedRpmNow} / ${totalPoolRpm} RPM</td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; color:var(--text-primary);">${totalPoolRpd.toLocaleString()} RPD</td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:${loadColor};">${usedRpdToday.toLocaleString()}</td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#10b981;">${remainingRpd.toLocaleString()}</td>
                    <td style="text-align:center;">
                        <div style="display:flex; align-items:center; gap:6px; justify-content:center;">
                            <div style="width:60px; height:5px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                                <div style="width:${loadPct}%; height:100%; background:${loadColor};"></div>
                            </div>
                            <span style="font-size:11px; font-weight:700; color:${loadColor};">${loadPct}%</span>
                        </div>
                    </td>
                `;
                summaryBody.appendChild(tr);
            });
        }
    }

    // 4. RENDER GEMINI KEY MATRIX
    renderFilteredMatrixTable();

    // 5. RENDER DEPLOY MODELS DOLLAR QUOTA DASHBOARD
    renderDeployMetricsUI(data.deploy || null);

    // 6. RENDER INTELLAVUS DOLLAR QUOTA DASHBOARD
    renderIntellavusMetricsUI(data.intellavus || null);

    // 7. RENDER GROQ CLOUD, OPENROUTER FREE, BEEKNOEE & IFM
    renderSimpleProviderMetricsUI('groq', data.groq || buildFallbackRpmReport('groq', BUILTIN_GROQ_MODELS));
    renderSimpleProviderMetricsUI('openrouter', data.openrouter || buildFallbackRpmReport('openrouter', BUILTIN_OPENROUTER_MODELS));
    renderBeeknoeeMetricsUI(data.beeknoee || buildFallbackBeeknoeeReport());
    renderSimpleProviderMetricsUI('ifm', data.ifm || buildFallbackRpmReport('ifm', BUILTIN_IFM_MODELS));
}

function renderDeployMetricsUI(deploy) {
    if (!deploy) return;
    const totalKeys = Number(deploy.totalKeys || 0);
    const activeKeys = Number(deploy.activeKeys || 0);
    const exhaustedKeys = Number(deploy.exhaustedKeys || 0);
    const totalBudget = Number(deploy.totalBudgetUsd || 0);
    const activeBudget = Number(deploy.activeBudgetUsd || 0);
    const totalSpent = Number(deploy.totalSpentUsd || 0);
    const remainingUsd = Number(deploy.remainingUsd || 0);
    const spentToday = Number(deploy.spentTodayUsd || 0);
    const reqToday = Number(deploy.requestsToday || 0);
    const totalReq = Number(deploy.totalRequests || 0);
    const totalRpm = Number(deploy.totalRpmNow || 0);
    const remPct = activeBudget > 0 ? Math.max(0, Math.min(100, Math.round((remainingUsd / activeBudget) * 1000) / 10)) : 0;
    const remColor = remPct <= 15 && totalKeys > 0 ? '#ef4444' : (remPct <= 40 && totalKeys > 0 ? '#f59e0b' : '#10b981');

    const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setEl('deployMetricsTotalKeys', String(totalKeys));
    setEl('deployMetricsKeysSub', `${activeKeys} sẵn sàng • ${exhaustedKeys} hết tiền`);
    setEl('deployMetricsTotalBudget', formatUsd(totalBudget, 5));
    setEl('deployMetricsBudgetSub', `Khả dụng: ${formatUsd(activeBudget, 5)} • $1.00/key`);
    setEl('deployMetricsRemainingUsd', formatUsd(remainingUsd, 5));
    const remPctEl = document.getElementById('deployMetricsRemainingPct');
    if (remPctEl) {
        remPctEl.textContent = totalKeys > 0 ? `Còn ${remPct}% ngân sách khả dụng` : 'Thêm key để cộng +$1.00/key';
        remPctEl.style.color = remColor;
    }
    const remBar = document.getElementById('deployMetricsRemainingBar');
    if (remBar) {
        remBar.style.width = `${remPct}%`;
        remBar.style.background = remColor;
    }
    setEl('deployMetricsTotalSpent', formatUsd(totalSpent, 5));
    setEl('deployMetricsTodaySpent', `Hôm nay: ${formatUsd(spentToday, 5)}`);
    setEl('deployMetricsTotalRpm', `${totalRpm} RPM`);
    setEl('deployMetricsRequestsSub', `Hôm nay: ${reqToday.toLocaleString()} • Tổng: ${totalReq.toLocaleString()} lượt`);

    const summaryList = Array.isArray(deploy.poolSummary) ? deploy.poolSummary : [];
    const dsSummary = summaryList.find(m => m.id === 'deepseek-ai/deepseek-v4.1-flash-1017');
    const glmSummary = summaryList.find(m => m.id === 'zai-org/glm-5.3-flash');
    setEl('deployMetricsEstCalls', glmSummary ? `~${Number(glmSummary.estimatedRemainingCalls || 0).toLocaleString()} câu` : '0 câu');
    setEl('deployMetricsEstSub', `GLM-5.3 • ~${Number(dsSummary?.estimatedRemainingCalls || 0).toLocaleString()} câu DeepSeek-V4.1`);

    // Pool Summary Table (2 Deploy models + exact pricing)
    const poolBody = document.getElementById('deployModelPoolSummaryBody');
    if (poolBody) {
        if (!summaryList.length) {
            poolBody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">Chưa có dữ liệu mô hình Deploy Models.</td></tr>';
        } else {
            poolBody.innerHTML = summaryList.map(m => {
                const isDs = m.id.includes('deepseek');
                const accent = isDs ? '#38bdf8' : '#a78bfa';
                const icon = isDs ? '🐋' : '⚡';
                const p = m.pricing || {};
                const totalTok = (m.inputTokens || 0) + (m.cachedTokens || 0) + (m.outputTokens || 0);
                return `<tr>
                    <td style="font-weight:700; color:var(--text-primary);">
                        <div style="display:flex; align-items:center; gap:7px;">
                            <span>${icon}</span>
                            <div>
                                <div style="color:${accent}; font-weight:800;">${escapeHtml(m.label)}</div>
                                <div style="font-size:10px; font-family:'JetBrains Mono',monospace; color:var(--text-muted);">${escapeHtml(m.id)}</div>
                            </div>
                        </div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:11px;">
                        <span style="color:#7dd3fc;">In: $${p.inputPer1M}</span> •
                        <span style="color:#c4b5fd;">Out: $${p.outputPer1M}</span> •
                        <span style="color:#34d399;">Cache: $${p.cachePer1M}</span>
                        <div style="font-size:9.5px; color:var(--text-muted);">/ 1M tokens</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:${m.rpmNow > 0 ? '#38bdf8' : 'var(--text-muted)'};">
                        ${m.rpmNow} / ${m.maxPoolRpm.toLocaleString()} RPM
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace;">
                        <b style="color:var(--text-primary);">${Number(m.todayRequests || 0).toLocaleString()}</b>
                        <span style="color:var(--text-muted);"> / ${Number(m.totalRequests || 0).toLocaleString()}</span>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">
                        <span style="color:#7dd3fc;">In:${formatCompactTokens(m.inputTokens)}</span> •
                        <span style="color:#34d399;">C:${formatCompactTokens(m.cachedTokens)}</span> •
                        <span style="color:#c4b5fd;">Out:${formatCompactTokens(m.outputTokens)}</span>
                        <div style="font-size:9.5px; color:var(--text-muted);">Tổng: ${formatCompactTokens(totalTok)}</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#fbbf24;">
                        ${formatUsd(m.spentUsd, 5)}
                        <div style="font-size:9.5px; color:var(--text-muted);">Hôm nay: ${formatUsd(m.todaySpentUsd, 5)}</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#34d399;">
                        ~${Number(m.estimatedRemainingCalls || 0).toLocaleString()} câu
                        <div style="font-size:9.5px; color:var(--text-muted);">TB ${formatUsd(m.avgCostPerCallUsd, 5)}/câu</div>
                    </td>
                </tr>`;
            }).join('');
        }
    }

    renderDeployMatrixTable();
}

function filterMatrixTable() {
    renderFilteredMatrixTable();
}

function filterDeployMatrixTable() {
    renderDeployMatrixTable();
}

function filterIntellavusMatrixTable() {
    renderIntellavusMatrixTable();
}

function renderIntellavusMetricsUI(intellavus) {
    if (!intellavus) return;
    const totalKeys = Number(intellavus.totalKeys || 0);
    const activeKeys = Number(intellavus.activeKeys || 0);
    const exhaustedKeys = Number(intellavus.exhaustedKeys || 0);
    const totalBudget = Number(intellavus.totalBudgetUsd || 0);
    const activeBudget = Number(intellavus.activeBudgetUsd || 0);
    const totalSpent = Number(intellavus.totalSpentUsd || 0);
    const remainingUsd = Number(intellavus.remainingUsd || 0);
    const spentToday = Number(intellavus.spentTodayUsd || 0);
    const reqToday = Number(intellavus.requestsToday || 0);
    const totalReq = Number(intellavus.totalRequests || 0);
    const totalRpm = Number(intellavus.totalRpmNow || 0);
    const remPct = activeBudget > 0 ? Math.max(0, Math.min(100, Math.round((remainingUsd / activeBudget) * 1000) / 10)) : 0;
    const remColor = remPct <= 15 && totalKeys > 0 ? '#ef4444' : (remPct <= 40 && totalKeys > 0 ? '#f59e0b' : '#10b981');

    const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setEl('intellavusMetricsTotalKeys', String(totalKeys));
    setEl('intellavusMetricsKeysSub', `${activeKeys} sẵn sàng • ${exhaustedKeys} hết tiền`);
    setEl('intellavusMetricsTotalBudget', formatUsd(totalBudget, 5));
    setEl('intellavusMetricsBudgetSub', `Khả dụng: ${formatUsd(activeBudget, 5)} • $1.00/key`);
    setEl('intellavusMetricsRemainingUsd', formatUsd(remainingUsd, 5));
    const remPctEl = document.getElementById('intellavusMetricsRemainingPct');
    if (remPctEl) {
        remPctEl.textContent = totalKeys > 0 ? `Còn ${remPct}% ngân sách khả dụng` : 'Thêm key để cộng +$1.00/key';
        remPctEl.style.color = remColor;
    }
    const remBar = document.getElementById('intellavusMetricsRemainingBar');
    if (remBar) {
        remBar.style.width = `${remPct}%`;
        remBar.style.background = remColor;
    }
    setEl('intellavusMetricsTotalSpent', formatUsd(totalSpent, 5));
    setEl('intellavusMetricsTodaySpent', `Hôm nay: ${formatUsd(spentToday, 5)}`);
    setEl('intellavusMetricsTotalRpm', `${totalRpm} RPM`);
    setEl('intellavusMetricsRequestsSub', `Hôm nay: ${reqToday.toLocaleString()} • Tổng: ${totalReq.toLocaleString()} lượt`);

    const summaryList = Array.isArray(intellavus.poolSummary) ? intellavus.poolSummary : [];
    const q35 = summaryList.find(m => m.id === 'qwen3.5-flash');
    const q38 = summaryList.find(m => m.id === 'qwen3.8-flash');
    const q37 = summaryList.find(m => m.id === 'qwen3.7-plus');
    setEl('intellavusMetricsEstCalls', q35 ? `~${Number(q35.estimatedRemainingCalls || 0).toLocaleString()} câu` : '0 câu');
    setEl('intellavusMetricsEstSub', `Qwen 3.5 Flash • ~${Number(q38?.estimatedRemainingCalls || 0).toLocaleString()} Qwen 3.8 • ~${Number(q37?.estimatedRemainingCalls || 0).toLocaleString()} 3.7 Plus`);

    const poolBody = document.getElementById('intellavusModelPoolSummaryBody');
    if (poolBody) {
        if (!summaryList.length) {
            poolBody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">Chưa có dữ liệu mô hình Intellavus.</td></tr>';
        } else {
            poolBody.innerHTML = summaryList.map(m => {
                const isQwen = m.id.startsWith('qwen');
                const isKimi = m.id.startsWith('kimi');
                const isDs = m.id.startsWith('deepseek');
                const accent = isQwen ? '#a78bfa' : (isKimi ? '#f472b6' : (isDs ? '#38bdf8' : '#34d399'));
                const icon = isQwen ? '🌌' : (isKimi ? '🌙' : (isDs ? '🐋' : '⚡'));
                const p = m.pricing || {};
                const totalTok = (m.inputTokens || 0) + (m.outputTokens || 0);
                const visionTag = m.vision !== false
                    ? '<span style="font-size:9px; padding:1px 5px; border-radius:4px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.28); margin-left:4px;">👁️ Vision</span>'
                    : '<span style="font-size:9px; padding:1px 5px; border-radius:4px; background:rgba(148,163,184,0.14); color:#94a3b8; border:1px solid rgba(148,163,184,0.28); margin-left:4px;">📝 Text</span>';
                return `<tr>
                    <td style="font-weight:700; color:var(--text-primary);">
                        <div style="display:flex; align-items:center; gap:7px;">
                            <span>${icon}</span>
                            <div>
                                <div style="color:${accent}; font-weight:800;">${escapeHtml(m.label)}${visionTag}</div>
                                <div style="font-size:10px; font-family:'JetBrains Mono',monospace; color:var(--text-muted);">${escapeHtml(m.id)}</div>
                            </div>
                        </div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:11px;">
                        <span style="color:#7dd3fc;">In: $${p.inputPer1M}</span> •
                        <span style="color:#c4b5fd;">Out: $${p.outputPer1M}</span>
                        <div style="font-size:9.5px; color:var(--text-muted);">/ 1M tokens</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:${m.rpmNow > 0 ? '#c084fc' : 'var(--text-muted)'};">
                        ${m.rpmNow} / ${(m.maxPoolRpm || 0).toLocaleString()} RPM
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace;">
                        <b style="color:var(--text-primary);">${Number(m.todayRequests || 0).toLocaleString()}</b>
                        <span style="color:var(--text-muted);"> / ${Number(m.totalRequests || 0).toLocaleString()}</span>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">
                        <span style="color:#7dd3fc;">In:${formatCompactTokens(m.inputTokens)}</span> •
                        <span style="color:#c4b5fd;">Out:${formatCompactTokens(m.outputTokens)}</span>
                        <div style="font-size:9.5px; color:var(--text-muted);">Tổng: ${formatCompactTokens(totalTok)}</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#fbbf24;">
                        ${formatUsd(m.spentUsd, 5)}
                        <div style="font-size:9.5px; color:var(--text-muted);">Hôm nay: ${formatUsd(m.todaySpentUsd, 5)}</div>
                    </td>
                    <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#34d399;">
                        ~${Number(m.estimatedRemainingCalls || 0).toLocaleString()} câu
                        <div style="font-size:9.5px; color:var(--text-muted);">TB ${formatUsd(m.avgCostPerCallUsd, 5)}/câu</div>
                    </td>
                </tr>`;
            }).join('');
        }
    }

    renderIntellavusMatrixTable();
}

function renderIntellavusMatrixTable() {
    const tbody = document.getElementById('intellavusMetricsTableBody');
    const intellavus = _lastMetricsData?.intellavus;
    if (!tbody || !intellavus) return;

    const searchTerm = (document.getElementById('intellavusMatrixSearchInput')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('intellavusMatrixStatusFilter')?.value || 'all';

    let filtered = Array.isArray(intellavus.keys) ? intellavus.keys : [];
    if (searchTerm) {
        filtered = filtered.filter(k =>
            String(k.index).includes(searchTerm) ||
            String(k.keyHash || '').toLowerCase().includes(searchTerm) ||
            String(k.maskedKey || '').toLowerCase().includes(searchTerm) ||
            String(k.label || '').toLowerCase().includes(searchTerm)
        );
    }
    if (statusFilter === 'active') {
        filtered = filtered.filter(k => k.status !== 'disabled' && !k.exhausted && !k.cooldownRemainingSec);
    } else if (statusFilter === 'exhausted') {
        filtered = filtered.filter(k => k.exhausted);
    } else if (statusFilter === 'cooldown') {
        filtered = filtered.filter(k => k.status === 'disabled' || k.cooldownRemainingSec > 0);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:26px; color:var(--text-muted);">Chưa có Intellavus API Key nào phù hợp. Thêm key ở Mục 1 để cộng +$1.00/key!</td></tr>';
        return;
    }

    tbody.innerHTML = filtered.map(k => {
        const budget = Number(k.initialBudgetUsd) || 1.0;
        const spent = Number(k.spentUsd) || 0;
        const rem = k.exhausted ? 0 : Math.max(0, Number(k.remainingUsd ?? (budget - spent)));
        const usedPct = Math.min(100, Number(k.usedPct || (budget > 0 ? Math.round((spent / budget) * 1000) / 10 : 100)));
        const remPct = Math.max(0, Math.round((100 - usedPct) * 10) / 10);
        const barColor = k.exhausted || usedPct >= 90 ? '#ef4444' : (usedPct >= 65 ? '#f59e0b' : '#10b981');

        const usedModels = Object.entries(k.models || {})
            .filter(([, m]) => (m?.requests || 0) > 0 || (m?.rpm || 0) > 0)
            .sort((a, b) => (b[1]?.spentUsd || 0) - (a[1]?.spentUsd || 0) || (b[1]?.requests || 0) - (a[1]?.requests || 0));

        const modelsBreakdownHtml = usedModels.length
            ? usedModels.slice(0, 4).map(([mId, m]) => `
                <span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:4px; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.28); font-size:10px; font-family:'JetBrains Mono',monospace; color:#e9d5ff; margin:2px;">
                    <b>${escapeHtml(mId)}</b>: ${formatUsd(m.spentUsd, 5)} (${m.requests}l${m.rpm > 0 ? ` • ${m.rpm}rpm` : ''})
                </span>
            `).join('') + (usedModels.length > 4 ? `<span style="font-size:10px; color:var(--text-muted); margin-left:4px;">+${usedModels.length - 4} khác</span>` : '')
            : `<span style="font-size:11px; color:var(--text-muted);">Chưa phát sinh lượt gọi • ${k.rpmNow || 0}/300 RPM</span>`;

        let statusBadge;
        if (k.status === 'disabled') {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#94a3b8; background:rgba(148,163,184,0.15); padding:2px 7px; border-radius:4px;">Đã tắt</span>';
        } else if (k.exhausted) {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#ef4444; background:rgba(239,68,68,0.18); padding:2px 7px; border-radius:4px;">💸 Hết tiền ($0)</span>';
        } else if (k.cooldownRemainingSec > 0) {
            statusBadge = `<span style="font-size:10px; font-weight:700; color:#f59e0b; background:rgba(245,158,11,0.15); padding:2px 7px; border-radius:4px;">⏳ Cooldown (${k.cooldownRemainingSec}s)</span>`;
        } else {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); padding:2px 7px; border-radius:4px;">🟢 Sẵn Sàng</span>';
        }

        return `<tr style="${k.exhausted ? 'background:rgba(239,68,68,0.06);' : ''}">
            <td style="padding:10px 12px;">
                <div style="display:flex; flex-direction:column; gap:3px;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span style="font-weight:800; color:#c084fc; font-size:12px;">#${k.index}</span>
                        ${k.label ? `<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(168,85,247,0.16); color:#d8b4fe;">${escapeHtml(k.label)}</span>` : ''}
                    </div>
                    <span style="font-family:'JetBrains Mono', monospace; font-size:10px; color:var(--text-secondary);">${escapeHtml(k.maskedKey)}</span>
                </div>
            </td>
            <td style="padding:10px 10px; min-width:195px;">
                <div style="display:flex; flex-direction:column; gap:4px; font-family:'JetBrains Mono',monospace;">
                    <div style="display:flex; justify-content:space-between; font-size:11px;">
                        <span style="color:${barColor}; font-weight:800;">Còn ${formatUsd(rem, 5)}</span>
                        <span style="color:var(--text-muted);">/ ${formatUsd(budget, 5)}</span>
                    </div>
                    <div style="width:100%; height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                        <div style="width:${remPct}%; height:100%; background:${barColor}; transition:width 0.3s;"></div>
                    </div>
                    <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--text-muted);">
                        <span>Đã dùng: <b style="color:#fbbf24;">${formatUsd(spent, 5)}</b> (${usedPct}%)</span>
                        <span>${k.requests.toLocaleString()} lượt</span>
                    </div>
                </div>
            </td>
            <td style="padding:10px 8px; max-width:340px;">
                <div style="display:flex; flex-wrap:wrap; align-items:center;">${modelsBreakdownHtml}</div>
            </td>
            <td style="padding:10px 8px; text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">
                <div style="color:#7dd3fc;">In: ${formatCompactTokens(k.inputTokens)}</div>
                <div style="color:#c4b5fd;">Out: ${formatCompactTokens(k.outputTokens)}</div>
            </td>
            <td style="padding:10px 8px; text-align:center;">
                <div style="display:flex; flex-direction:column; gap:5px; align-items:center;">
                    ${statusBadge}
                    <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center;">
                        ${k.cooldownRemainingSec > 0 ? `<button class="btn-admin btn-admin-warning" style="padding:2px 7px; font-size:10px;" onclick="AdminAI.resetIntellavusKeyCooldown('${escapeHtml(k.keyHash)}', false)">🔓 Mở khóa</button>` : ''}
                        <button class="btn-admin" style="padding:2px 7px; font-size:10px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3);" onclick="AdminAI.resetIntellavusKeyCooldown('${escapeHtml(k.keyHash)}', true)" title="Reset số đã tiêu về $0">🔄 Reset $</button>
                    </div>
                </div>
            </td>
        </tr>`;
    }).join('');
}

function renderDeployMatrixTable() {
    const tbody = document.getElementById('deployMetricsTableBody');
    const deploy = _lastMetricsData?.deploy;
    if (!tbody || !deploy) return;

    const searchTerm = (document.getElementById('deployMatrixSearchInput')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('deployMatrixStatusFilter')?.value || 'all';

    let filtered = Array.isArray(deploy.keys) ? deploy.keys : [];
    if (searchTerm) {
        filtered = filtered.filter(k =>
            String(k.index).includes(searchTerm) ||
            String(k.keyHash || '').toLowerCase().includes(searchTerm) ||
            String(k.maskedKey || '').toLowerCase().includes(searchTerm) ||
            String(k.label || '').toLowerCase().includes(searchTerm)
        );
    }
    if (statusFilter === 'active') {
        filtered = filtered.filter(k => k.status !== 'disabled' && !k.exhausted && !k.cooldownRemainingSec);
    } else if (statusFilter === 'exhausted') {
        filtered = filtered.filter(k => k.exhausted);
    } else if (statusFilter === 'cooldown') {
        filtered = filtered.filter(k => k.status === 'disabled' || k.cooldownRemainingSec > 0);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:26px; color:var(--text-muted);">Chưa có Deploy API Key nào phù hợp. Thêm key ở Mục 1 để cộng +$1.00/key!</td></tr>';
        return;
    }

    tbody.innerHTML = filtered.map(k => {
        const budget = Number(k.initialBudgetUsd) || 1.0;
        const spent = Number(k.spentUsd) || 0;
        const rem = k.exhausted ? 0 : Math.max(0, Number(k.remainingUsd ?? (budget - spent)));
        const usedPct = Math.min(100, Number(k.usedPct || (budget > 0 ? Math.round((spent / budget) * 1000) / 10 : 100)));
        const remPct = Math.max(0, Math.round((100 - usedPct) * 10) / 10);
        const barColor = k.exhausted || usedPct >= 90 ? '#ef4444' : (usedPct >= 65 ? '#f59e0b' : '#10b981');

        const ds = k.models?.['deepseek-ai/deepseek-v4.1-flash-1017'] || { rpm: 0, maxRpm: 60, requests: 0, spentUsd: 0 };
        const glm = k.models?.['zai-org/glm-5.3-flash'] || { rpm: 0, maxRpm: 60, requests: 0, spentUsd: 0 };

        let statusBadge;
        if (k.status === 'disabled') {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#94a3b8; background:rgba(148,163,184,0.15); padding:2px 7px; border-radius:4px;">Đã tắt</span>';
        } else if (k.exhausted) {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#ef4444; background:rgba(239,68,68,0.18); padding:2px 7px; border-radius:4px;">💸 Hết tiền ($0)</span>';
        } else if (k.cooldownRemainingSec > 0) {
            statusBadge = `<span style="font-size:10px; font-weight:700; color:#f59e0b; background:rgba(245,158,11,0.15); padding:2px 7px; border-radius:4px;">⏳ Cooldown (${k.cooldownRemainingSec}s)</span>`;
        } else {
            statusBadge = '<span style="font-size:10px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); padding:2px 7px; border-radius:4px;">🟢 Sẵn Sàng</span>';
        }

        return `<tr style="${k.exhausted ? 'background:rgba(239,68,68,0.06);' : ''}">
            <td style="padding:10px 12px;">
                <div style="display:flex; flex-direction:column; gap:3px;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span style="font-weight:800; color:#22d3ee; font-size:12px;">#${k.index}</span>
                        ${k.label ? `<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(56,189,248,0.15); color:#7dd3fc;">${escapeHtml(k.label)}</span>` : ''}
                    </div>
                    <span style="font-family:'JetBrains Mono', monospace; font-size:10px; color:var(--text-secondary);">${escapeHtml(k.maskedKey)}</span>
                </div>
            </td>
            <td style="padding:10px 10px; min-width:190px;">
                <div style="display:flex; flex-direction:column; gap:4px; font-family:'JetBrains Mono',monospace;">
                    <div style="display:flex; justify-content:space-between; font-size:11px;">
                        <span style="color:${barColor}; font-weight:800;">Còn ${formatUsd(rem, 5)}</span>
                        <span style="color:var(--text-muted);">/ ${formatUsd(budget, 5)}</span>
                    </div>
                    <div style="width:100%; height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                        <div style="width:${remPct}%; height:100%; background:${barColor}; transition:width 0.3s;"></div>
                    </div>
                    <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--text-muted);">
                        <span>Đã dùng: <b style="color:#fbbf24;">${formatUsd(spent, 5)}</b> (${usedPct}%)</span>
                        <span>${k.requests.toLocaleString()} lượt</span>
                    </div>
                </div>
            </td>
            <td style="padding:10px 8px; text-align:center; font-family:'JetBrains Mono',monospace; font-size:11px;">
                <div style="color:#38bdf8; font-weight:700;">${formatUsd(ds.spentUsd, 5)}</div>
                <div style="font-size:10px; color:var(--text-muted);">${ds.requests} lượt • ${ds.rpm}/${ds.maxRpm} RPM</div>
            </td>
            <td style="padding:10px 8px; text-align:center; font-family:'JetBrains Mono',monospace; font-size:11px;">
                <div style="color:#a78bfa; font-weight:700;">${formatUsd(glm.spentUsd, 5)}</div>
                <div style="font-size:10px; color:var(--text-muted);">${glm.requests} lượt • ${glm.rpm}/${glm.maxRpm} RPM</div>
            </td>
            <td style="padding:10px 8px; text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">
                <div><span style="color:#7dd3fc;">In: ${formatCompactTokens(k.inputTokens)}</span> • <span style="color:#34d399;">C: ${formatCompactTokens(k.cachedTokens)}</span></div>
                <div style="color:#c4b5fd;">Out: ${formatCompactTokens(k.outputTokens)}</div>
            </td>
            <td style="padding:10px 8px; text-align:center;">
                <div style="display:flex; flex-direction:column; gap:5px; align-items:center;">
                    ${statusBadge}
                    <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:center;">
                        ${k.cooldownRemainingSec > 0 ? `<button class="btn-admin btn-admin-warning" style="padding:2px 7px; font-size:10px;" onclick="AdminAI.resetDeployKeyCooldown('${escapeHtml(k.keyHash)}', false)">🔓 Mở khóa</button>` : ''}
                        <button class="btn-admin" style="padding:2px 7px; font-size:10px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3);" onclick="AdminAI.resetDeployKeyCooldown('${escapeHtml(k.keyHash)}', true)" title="Reset số đã tiêu về $0">🔄 Reset $</button>
                    </div>
                </div>
            </td>
        </tr>`;
    }).join('');
}

function renderFilteredMatrixTable() {
    const tbody = document.getElementById('metricsTableBody');
    if (!tbody || !_lastMetricsData) return;

    const searchTerm = (document.getElementById('matrixSearchInput')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('matrixStatusFilter')?.value || 'all';

    let filtered = _lastMetricsData.metrics || [];

    if (searchTerm) {
        filtered = filtered.filter(k =>
            String(k.index).includes(searchTerm) ||
            k.keyHash.toLowerCase().includes(searchTerm) ||
            k.maskedKey.toLowerCase().includes(searchTerm)
        );
    }

    if (statusFilter === 'active') {
        filtered = filtered.filter(k => !k.isDisabled);
    } else if (statusFilter === 'cooldown') {
        filtered = filtered.filter(k => k.isDisabled);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">Không có Google AI Studio API Key nào phù hợp bộ lọc.</td></tr>';
        return;
    }

    const modelsOrder = [
        'gemini-helium',
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.6-flash',
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite'
    ];

    tbody.innerHTML = '';
    filtered.forEach(k => {
        const tr = document.createElement('tr');
        tr.style.background = k.isDisabled ? 'rgba(239,68,68,0.06)' : 'transparent';

        const keyCellHtml = `
            <div style="display:flex; flex-direction:column; gap:3px;">
                <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-weight:700; color:#fbbf24; font-size:12px;">#${k.index}</span>
                    <span style="font-size:10px; font-weight:700; color:${k.isDisabled ? '#ef4444' : '#10b981'}; background:${k.isDisabled ? 'rgba(239,68,68,0.15)' : 'rgba(16,185,129,0.15)'}; padding:1px 6px; border-radius:4px;">
                        ${k.isDisabled ? 'Cooldown' : 'Active'}
                    </span>
                </div>
                <span style="font-family:'JetBrains Mono', monospace; font-size:10px; color:var(--text-secondary);">${escapeHtml(k.maskedKey)}</span>
            </div>
        `;

        const modelCellsHtml = modelsOrder.map(mId => {
            const m = k.models?.[mId] || { rpm: 0, maxRpm: 5, rpd: 0, maxRpd: 20 };
            const remRpm = Math.max(0, m.maxRpm - m.rpm);
            const remRpd = Math.max(0, m.maxRpd - m.rpd);
            const rpmPct = Math.min(100, Math.round((m.rpm / m.maxRpm) * 100));
            const rpdPct = Math.min(100, Math.round((m.rpd / m.maxRpd) * 100));
            const rpmColor = rpmPct >= 90 ? '#ef4444' : (rpmPct >= 60 ? '#f59e0b' : '#10b981');
            const rpdColor = rpdPct >= 90 ? '#ef4444' : (rpdPct >= 60 ? '#f59e0b' : '#10b981');

            return `
                <td style="padding:10px 8px; text-align:center;">
                    <div style="display:flex; flex-direction:column; gap:4px; align-items:center; width:100%; max-width:130px; margin:0 auto;">
                        <div style="display:flex; justify-content:space-between; width:100%; font-size:10px;">
                            <span style="color:var(--text-muted);">RPM:</span>
                            <span><b style="color:${rpmColor};">${m.rpm}</b><span style="color:var(--text-muted);">/${m.maxRpm}</span> <span style="font-size:9px; color:var(--text-muted);">(còn ${remRpm})</span></span>
                        </div>
                        <div style="width:100%; height:4px; background:rgba(255,255,255,0.08); border-radius:2px; overflow:hidden;">
                            <div style="width:${rpmPct}%; height:100%; background:${rpmColor}; transition:width 0.3s;"></div>
                        </div>
                        <div style="display:flex; justify-content:space-between; width:100%; font-size:10px; margin-top:2px;">
                            <span style="color:var(--text-muted);">RPD:</span>
                            <span><b style="color:${rpdColor};">${m.rpd}</b><span style="color:var(--text-muted);">/${m.maxRpd}</span> <span style="font-size:9px; color:var(--text-muted);">(còn ${remRpd})</span></span>
                        </div>
                        <div style="width:100%; height:4px; background:rgba(255,255,255,0.08); border-radius:2px; overflow:hidden;">
                            <div style="width:${rpdPct}%; height:100%; background:${rpdColor}; transition:width 0.3s;"></div>
                        </div>
                    </div>
                </td>
            `;
        }).join('');

        const statusCellHtml = k.isDisabled
            ? `<div style="display:flex; flex-direction:column; gap:4px; align-items:center;">
                <span style="font-size:10px; font-weight:700; color:#ef4444;">⏳ Cooldown (${k.cooldownRemainingSec}s)</span>
                <button class="btn-admin btn-admin-warning" style="padding:2px 8px; font-size:10px;" onclick="AdminAI.resetSingleKeyCooldown('${k.keyHash}')">🔓 Mở khóa</button>
              </div>`
            : `<div style="display:flex; flex-direction:column; gap:2px; align-items:center;">
                <span style="display:inline-block; font-size:11px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); padding:3px 8px; border-radius:6px;">🟢 Sẵn Sàng</span>
              </div>`;

        tr.innerHTML = `
            <td style="padding:10px 12px;">${keyCellHtml}</td>
            ${modelCellsHtml}
            <td style="padding:10px 8px; text-align:center;">${statusCellHtml}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function resetSingleKeyCooldown(keyHash) {
    try {
        await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST', body: JSON.stringify({ keyHash, provider: 'gemini' })
        });
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetAllKeyCooldowns() {
    if (!confirm('Mở khóa tất cả Google AI Studio keys đang bị Cooldown và Reset toàn bộ chỉ số RPD/RPM hôm nay về 0?\n(Số dư $ Deploy Models & Intellavus sẽ được giữ nguyên)')) return;
    try {
        await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST', body: JSON.stringify({ provider: 'gemini' })
        });
        showAdminToast('✅ Đã mở khóa tất cả Google AI Studio keys và reset chỉ số hôm nay về 0!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetDeployKeyCooldown(keyHash, resetSpent = false) {
    if (resetSpent && !confirm(`Reset số tiền đã tiêu của Deploy key ${keyHash} về $0.00000 và mở khóa?`)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ keyHash, provider: 'deploy', resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || '✅ Đã cập nhật Deploy key!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetAllDeployCooldowns(resetSpent = false) {
    const promptMsg = resetSpent
        ? '⚠️ Reset toàn bộ số tiền đã chi tiêu ($) của TẤT CẢ Deploy API keys về $0.00000?'
        : 'Mở khóa tất cả Deploy API keys đang bị Cooldown RPM (giữ nguyên số dư $ đã tiêu)?';
    if (!confirm(promptMsg)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ provider: 'deploy', resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || '✅ Đã mở khóa Deploy keys!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetIntellavusKeyCooldown(keyHash, resetSpent = false) {
    if (resetSpent && !confirm(`Reset số tiền đã tiêu của Intellavus key ${keyHash} về $0.00000 và mở khóa?`)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ keyHash, provider: 'intellavus', resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || '✅ Đã cập nhật Intellavus key!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetAllIntellavusCooldowns(resetSpent = false) {
    const promptMsg = resetSpent
        ? '⚠️ Reset toàn bộ số tiền đã chi tiêu ($) của TẤT CẢ Intellavus API keys về $0.00000?'
        : 'Mở khóa tất cả Intellavus API keys đang bị Cooldown RPM (giữ nguyên số dư $ đã tiêu)?';
    if (!confirm(promptMsg)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ provider: 'intellavus', resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || '✅ Đã mở khóa Intellavus keys!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

export {
    startAiMetricsPolling,
    stopAiMetricsPolling,
    switchMetricsProviderFilter,
    handleRealtimeAiMetricsSSE,
    loadAiMetricsRealtime,
    filterMatrixTable,
    filterDeployMatrixTable,
    filterIntellavusMatrixTable,
    renderFilteredMatrixTable,
    renderDeployMatrixTable,
    renderIntellavusMatrixTable,
    resetSingleKeyCooldown,
    resetAllKeyCooldowns,
    resetDeployKeyCooldown,
    resetAllDeployCooldowns,
    resetIntellavusKeyCooldown,
    resetAllIntellavusCooldowns,
    resetBeeknoeeKeyCooldown,
    resetAllProviderCooldowns
};

function buildFallbackRpmReport(provider, builtinModels) {
    const state = getAiGatewayState();
    const rawKeys = provider === 'groq'
        ? (state.groqApiKeys || [])
        : (provider === 'ifm' ? (state.ifmApiKeys || []) : (state.openrouterApiKeys || []));
    return {
        provider,
        totalKeys: rawKeys.length,
        activeKeys: rawKeys.filter(k => k?.status !== 'disabled').length,
        disabledKeys: rawKeys.filter(k => k?.status === 'disabled').length,
        totalRpmNow: 0,
        totalRpdToday: 0,
        totalTpdToday: 0,
        poolSummary: builtinModels.map(m => ({
            id: m.id,
            label: m.label,
            rpmPerKey: m.rpm || 20,
            rpdPerKey: m.rpd || 1000,
            tpdPerKey: m.tpd || 0,
            rpmNow: 0,
            rpdToday: 0,
            tpdToday: 0,
            maxPoolRpm: rawKeys.length * (m.rpm || 20),
            maxPoolRpd: rawKeys.length * (m.rpd || 1000),
            maxPoolTpd: rawKeys.length * (m.tpd || 0),
            free: true
        })),
        keys: rawKeys.map((k, idx) => ({
            index: idx + 1,
            id: k.id,
            keyHash: k.keyHash || `${provider}_${idx}`,
            label: k.label || '',
            status: k.status || 'active',
            rpmNow: 0,
            rpdToday: 0,
            tpdToday: 0,
            cooldownRemainingSec: 0,
            models: {}
        }))
    };
}

function buildFallbackBeeknoeeReport() {
    const state = getAiGatewayState();
    const rawKeys = state.beeknoeeApiKeys || [];
    const totalBudgetVnd = rawKeys.reduce((s, k) => s + (Number(k?.initialBudgetVnd) || 2000), 0);
    const totalSpentVnd = rawKeys.reduce((s, k) => s + (Number(k?.spentVnd) || 0), 0);
    const remainingVnd = rawKeys.reduce((s, k) => {
        if (k?.status === 'disabled' || k?.exhausted) return s;
        return s + Math.max(0, (Number(k?.initialBudgetVnd) || 2000) - (Number(k?.spentVnd) || 0));
    }, 0);
    return {
        provider: 'beeknoee',
        totalKeys: rawKeys.length,
        activeKeys: rawKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
        exhaustedKeys: rawKeys.filter(k => k?.exhausted).length,
        disabledKeys: rawKeys.filter(k => k?.status === 'disabled').length,
        totalBudgetVnd,
        activeBudgetVnd: totalBudgetVnd,
        totalSpentVnd,
        remainingVnd,
        spentTodayVnd: 0,
        requestsToday: 0,
        totalRequests: 0,
        totalRpmNow: 0,
        poolSummary: BUILTIN_BEEKNOEE_MODELS.map(m => ({
            id: m.id,
            label: m.label,
            free: Boolean(m.free),
            pricingVnd: m.pricingVnd,
            vision: m.vision,
            rpmPerKey: m.rpm || 30,
            rpmNow: 0,
            maxPoolRpm: rawKeys.length * (m.rpm || 30),
            totalRequests: 0,
            todayRequests: 0,
            spentVnd: 0,
            todaySpentVnd: 0,
            inputTokens: 0,
            cachedTokens: 0,
            outputTokens: 0
        })),
        keys: rawKeys.map((k, idx) => ({
            index: idx + 1,
            id: k.id,
            keyHash: k.keyHash || `bee_${idx}`,
            label: k.label || '',
            status: k.status || 'active',
            initialBudgetVnd: Number(k?.initialBudgetVnd) || 2000,
            spentVnd: Number(k?.spentVnd) || 0,
            remainingVnd: Math.max(0, (Number(k?.initialBudgetVnd) || 2000) - (Number(k?.spentVnd) || 0)),
            exhausted: Boolean(k?.exhausted),
            requests: Number(k?.requests) || 0,
            inputTokens: 0,
            outputTokens: 0,
            rpmNow: 0,
            cooldownRemainingSec: 0,
            models: {}
        }))
    };
}

function renderSimpleProviderMetricsUI(providerKey, report) {
    if (!report) return;
    const prefix = providerKey === 'groq' ? 'groq' : (providerKey === 'ifm' ? 'ifm' : 'openrouter');
    const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setEl(`${prefix}MetricsTotalKeys`, String(report.totalKeys || 0));
    setEl(`${prefix}MetricsActiveKeys`, String(report.activeKeys || 0));
    setEl(`${prefix}MetricsTotalRpm`, String(report.totalRpmNow || 0));
    setEl(`${prefix}MetricsTotalRpd`, providerKey === 'ifm'
        ? `${formatCompactTokens(report.totalTpdToday || 0)} TPD`
        : String(report.totalRpdToday || 0));

    const summaryBody = document.getElementById(`${prefix}ModelPoolSummaryBody`);
    if (summaryBody) {
        const list = Array.isArray(report.poolSummary) ? report.poolSummary : [];
        summaryBody.innerHTML = list.length ? list.map(m => `
            <tr>
                <td style="font-weight:700; color:var(--text-primary);">
                    <div>${escapeHtml(m.label || m.id)}</div>
                    <div style="font-size:10px; font-family:'JetBrains Mono',monospace; color:var(--text-muted);">${escapeHtml(m.id)}</div>
                </td>
                <td style="text-align:center;"><span style="font-size:10px; padding:2px 7px; border-radius:4px; background:rgba(16,185,129,0.14); color:#34d399; font-weight:700;">${providerKey === 'ifm' ? 'Text-only • Free' : 'Free $0'}</span></td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace;">${m.rpmPerKey || 20} RPM • ${m.tpdPerKey ? `${formatCompactTokens(m.tpdPerKey)} TPD` : `${(m.rpdPerKey || 1000).toLocaleString()} RPD`}</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:${m.rpmNow > 0 ? '#38bdf8' : 'var(--text-muted)'};">${m.rpmNow || 0} / ${(m.maxPoolRpm || 0).toLocaleString()}</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#a78bfa;">${m.tpdPerKey ? `${formatCompactTokens(m.tpdToday || 0)} / ${formatCompactTokens(m.maxPoolTpd || 0)}` : `${(m.rpdToday || 0).toLocaleString()} / ${(m.maxPoolRpd || 0).toLocaleString()}`}</td>
            </tr>`).join('')
            : '<tr><td colspan="5" style="text-align:center; padding:16px; color:var(--text-muted);">Chưa có dữ liệu mô hình.</td></tr>';
    }

    const keysBody = document.getElementById(`${prefix}MetricsKeysBody`);
    if (keysBody) {
        const keys = Array.isArray(report.keys) ? report.keys : [];
        keysBody.innerHTML = keys.length ? keys.map(k => `
            <tr>
                <td style="padding:8px 10px; font-weight:700;">#${k.index} <code style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(k.keyHash || '')}</code> ${k.label ? `<span style="font-size:10px; color:#7dd3fc;">(${escapeHtml(k.label)})</span>` : ''}</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace;">${k.rpmNow || 0} RPM</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace;">${providerKey === 'ifm' ? `${formatCompactTokens(k.tpdToday || 0)} / 30M TPD` : `${(k.rpdToday || 0).toLocaleString()} RPD`}</td>
                <td style="text-align:center;">${k.status === 'disabled' ? '<span style="color:#f87171;">Đã tắt</span>' : (k.cooldownRemainingSec > 0 ? `<span style="color:#fbbf24;">Cooldown ${k.cooldownRemainingSec}s</span>` : '<span style="color:#34d399;">🟢 Sẵn sàng</span>')}</td>
            </tr>`).join('')
            : '<tr><td colspan="4" style="text-align:center; padding:18px; color:var(--text-muted);">Chưa có API Key nào.</td></tr>';
    }
}

function renderBeeknoeeMetricsUI(bee) {
    if (!bee) return;
    const totalKeys = Number(bee.totalKeys || 0);
    const activeKeys = Number(bee.activeKeys || 0);
    const exhaustedKeys = Number(bee.exhaustedKeys || 0);
    const totalBudget = Number(bee.totalBudgetVnd || 0);
    const activeBudget = Number(bee.activeBudgetVnd || 0);
    const totalSpent = Number(bee.totalSpentVnd || 0);
    const remainingVnd = Number(bee.remainingVnd || 0);
    const spentToday = Number(bee.spentTodayVnd || 0);
    const totalRpm = Number(bee.totalRpmNow || 0);
    const remPct = activeBudget > 0 ? Math.max(0, Math.min(100, Math.round((remainingVnd / activeBudget) * 1000) / 10)) : 0;

    const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setEl('beeknoeeMetricsTotalKeys', String(totalKeys));
    setEl('beeknoeeMetricsKeysSub', `${activeKeys} sẵn sàng • ${exhaustedKeys} hết tiền`);
    setEl('beeknoeeMetricsTotalBudget', formatVnd(totalBudget, 0));
    setEl('beeknoeeMetricsRemainingVnd', formatVnd(remainingVnd, 2));
    setEl('beeknoeeMetricsRemainingPct', totalKeys > 0 ? `Còn ${remPct}% ngân sách khả dụng` : 'Mỗi key/tài khoản +2.000₫');
    setEl('beeknoeeMetricsTotalSpent', formatVnd(totalSpent, 2));
    setEl('beeknoeeMetricsTodaySpent', `Hôm nay: ${formatVnd(spentToday, 2)}`);
    setEl('beeknoeeMetricsTotalRpm', `${totalRpm} RPM`);

    const summaryBody = document.getElementById('beeknoeeModelPoolSummaryBody');
    if (summaryBody) {
        const list = Array.isArray(bee.poolSummary) ? bee.poolSummary : [];
        summaryBody.innerHTML = list.length ? list.map(m => {
            const pv = m.pricingVnd || {};
            const priceHtml = m.free
                ? `<span style="color:#34d399; font-weight:800;">Miễn phí 0₫</span> <span style="font-size:10px; color:var(--text-muted);">(Cache ${pv.cachePer1M || 165}₫/1M)</span>`
                : `<span style="color:#fbbf24;">${Number(pv.inputPer1M || 0).toLocaleString('vi-VN')}₫</span> / <span style="color:#f472b6;">${Number(pv.outputPer1M || 0).toLocaleString('vi-VN')}₫</span> <span style="font-size:10px; color:var(--text-muted);">/1M</span>`;
            const totalTok = (m.inputTokens || 0) + (m.cachedTokens || 0) + (m.outputTokens || 0);
            return `<tr>
                <td style="font-weight:700; color:var(--text-primary);">
                    <div>🐝 ${escapeHtml(m.label || m.id)}</div>
                    <div style="font-size:10px; font-family:'JetBrains Mono',monospace; color:var(--text-muted);">${escapeHtml(m.id)}</div>
                </td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:11px;">${priceHtml}</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace;">${m.rpmNow || 0} / ${(m.maxPoolRpm || 0).toLocaleString()} RPM</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace;"><b>${(m.todayRequests || 0).toLocaleString()}</b> / ${(m.totalRequests || 0).toLocaleString()}</td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">In:${formatCompactTokens(m.inputTokens)} • Out:${formatCompactTokens(m.outputTokens)}<div style="font-size:9.5px; color:var(--text-muted);">Tổng: ${formatCompactTokens(totalTok)}</div></td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-weight:700; color:#fbbf24;">${formatVnd(m.spentVnd || 0, 2)}</td>
            </tr>`;
        }).join('')
            : '<tr><td colspan="6" style="text-align:center; padding:18px; color:var(--text-muted);">Chưa có dữ liệu Beeknoee.</td></tr>';
    }

    const tableBody = document.getElementById('beeknoeeMetricsTableBody');
    if (tableBody) {
        const keys = Array.isArray(bee.keys) ? bee.keys : [];
        tableBody.innerHTML = keys.length ? keys.map(k => {
            const budget = Number(k.initialBudgetVnd) || 2000;
            const spent = Number(k.spentVnd) || 0;
            const rem = k.exhausted ? 0 : Math.max(0, Number(k.remainingVnd ?? (budget - spent)));
            const remShare = budget > 0 ? Math.max(0, Math.min(100, Math.round((rem / budget) * 1000) / 10)) : 0;
            const barColor = k.exhausted || remShare <= 10 ? '#ef4444' : (remShare <= 35 ? '#f59e0b' : '#10b981');
            return `<tr>
                <td style="padding:10px 12px;">
                    <div style="font-weight:800; color:#fbbf24;">#${k.index} ${k.label ? `<span style="font-size:10px; color:#fde68a;">(${escapeHtml(k.label)})</span>` : ''}</div>
                    <div style="font-size:10px; font-family:'JetBrains Mono',monospace; color:var(--text-muted);">${escapeHtml(k.keyHash || '')}</div>
                </td>
                <td style="padding:10px 8px;">
                    <div style="display:flex; justify-content:space-between; font-size:11px;">
                        <span style="color:${barColor}; font-weight:800;">Còn ${formatVnd(rem, 2)}</span>
                        <span style="color:var(--text-muted);">/ ${formatVnd(budget, 0)}</span>
                    </div>
                    <div style="width:100%; height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden; margin:4px 0;">
                        <div style="width:${remShare}%; height:100%; background:${barColor};"></div>
                    </div>
                    <div style="font-size:10px; color:var(--text-muted);">Đã tiêu: ${formatVnd(spent, 2)} (${(k.requests || 0).toLocaleString()} lượt)</div>
                </td>
                <td style="text-align:center; font-family:'JetBrains Mono',monospace; font-size:10.5px;">In: ${formatCompactTokens(k.inputTokens)} / Out: ${formatCompactTokens(k.outputTokens)}</td>
                <td style="text-align:center;">
                    ${k.status === 'disabled' ? '<span style="color:#94a3b8;">Đã tắt</span>' : (k.exhausted ? '<span style="color:#ef4444; font-weight:700;">💸 Hết tiền</span>' : '<span style="color:#10b981; font-weight:700;">🟢 Sẵn sàng</span>')}
                    <div style="margin-top:4px;"><button class="btn-admin" style="padding:2px 7px; font-size:10px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3);" onclick="AdminAI.resetBeeknoeeKeyCooldown('${escapeHtml(k.keyHash)}', true)">🔄 Reset ₫</button></div>
                </td>
            </tr>`;
        }).join('')
            : '<tr><td colspan="4" style="text-align:center; padding:24px; color:var(--text-muted);">Chưa có Beeknoee API Key nào. Mỗi key/tài khoản thêm mới sẽ được cấp +2.000₫!</td></tr>';
    }
}

async function resetBeeknoeeKeyCooldown(keyHash, resetSpent = false) {
    if (resetSpent && !confirm(`Reset số tiền đã tiêu của Beeknoee key ${keyHash} về 0₫ và mở khóa?`)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ keyHash, provider: 'beeknoee', resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || '✅ Đã cập nhật Beeknoee key!', 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}

async function resetAllProviderCooldowns(provider, resetSpent = false) {
    if (resetSpent && !confirm(`⚠️ Reset toàn bộ số tiền đã chi tiêu của TẤT CẢ ${provider} keys về 0?`)) return;
    try {
        const res = await adminV2('/api/v2/admin/metrics/reset', {
            method: 'POST',
            body: JSON.stringify({ provider, resetSpent: Boolean(resetSpent) })
        });
        showAdminToast(res.message || `✅ Đã reset ${provider} keys!`, 'success');
        loadAiMetricsRealtime(true);
    } catch (e) {
        alert('Lỗi: ' + e.message);
    }
}
