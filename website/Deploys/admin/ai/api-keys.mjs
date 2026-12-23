import { adminV2, escapeHtml, isPanelSuperAdmin, showAdminToast } from './bridge.mjs';
import { downloadXlsxFile } from './xlsx-export.mjs';

let currentApiKeys = [];
let currentDeployApiKeys = [];
let currentDeploySummary = {
    totalKeys: 0,
    activeKeys: 0,
    exhaustedKeys: 0,
    disabledKeys: 0,
    totalBudgetUsd: 0,
    activeBudgetUsd: 0,
    totalSpentUsd: 0,
    remainingUsd: 0,
    spentTodayUsd: 0
};
let currentIntellavusApiKeys = [];
let currentIntellavusSummary = {
    totalKeys: 0,
    activeKeys: 0,
    exhaustedKeys: 0,
    disabledKeys: 0,
    totalBudgetUsd: 0,
    activeBudgetUsd: 0,
    totalSpentUsd: 0,
    remainingUsd: 0,
    spentTodayUsd: 0
};
const revealedKeys = new Map();
const revealedDeployKeys = new Map();
const revealedIntellavusKeys = new Map();
const revealedExtraKeys = {
    groq: new Map(),
    openrouter: new Map(),
    beeknoee: new Map(),
    ifm: new Map()
};

let currentGroqApiKeys = [];
let currentOpenRouterApiKeys = [];
let currentBeeknoeeApiKeys = [];
let currentIfmApiKeys = [];
let currentBeeknoeeSummary = {
    totalKeys: 0,
    activeKeys: 0,
    exhaustedKeys: 0,
    disabledKeys: 0,
    totalBudgetVnd: 0,
    activeBudgetVnd: 0,
    totalSpentVnd: 0,
    remainingVnd: 0,
    spentTodayVnd: 0
};

function formatUsd(val, decimals = 5) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return `$${(0).toFixed(decimals)}`;
    return `$${n.toFixed(decimals)}`;
}

function formatVnd(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '0₫';
    if (n >= 100 || decimals === 0) {
        return `${Math.round(n).toLocaleString('vi-VN')}₫`;
    }
    return `${n.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: decimals })}₫`;
}

export function getGroqApiKeysState() { return currentGroqApiKeys; }
export function getOpenRouterApiKeysState() { return currentOpenRouterApiKeys; }
export function getBeeknoeeApiKeysState() { return currentBeeknoeeApiKeys; }
export function getBeeknoeeSummaryState() { return currentBeeknoeeSummary; }
export function getIfmApiKeysState() { return currentIfmApiKeys; }

export function getApiKeysState() {
    return currentApiKeys;
}

export function getDeployApiKeysState() {
    return currentDeployApiKeys;
}

export function getDeploySummaryState() {
    return currentDeploySummary;
}

export function getIntellavusApiKeysState() {
    return currentIntellavusApiKeys;
}

export function getIntellavusSummaryState() {
    return currentIntellavusSummary;
}

export function setApiKeysState(keys) {
    currentApiKeys = Array.isArray(keys) ? keys : [];
    renderApiKeysList();
    updateWorkerKeyBadgeCount(currentApiKeys.length);
}

export function setDeployApiKeysState(keys, summary = null) {
    currentDeployApiKeys = Array.isArray(keys) ? keys : [];
    if (summary && typeof summary === 'object') {
        currentDeploySummary = { ...currentDeploySummary, ...summary };
    } else {
        const totalBudgetUsd = currentDeployApiKeys.reduce((s, k) => s + (Number(k?.initialBudgetUsd) || 1), 0);
        const totalSpentUsd = currentDeployApiKeys.reduce((s, k) => s + (Number(k?.spentUsd) || 0), 0);
        const remainingUsd = currentDeployApiKeys.reduce((s, k) => {
            if (k?.status === 'disabled' || k?.exhausted) return s;
            const budget = Number(k?.initialBudgetUsd) || 1;
            const spent = Number(k?.spentUsd) || 0;
            return s + Math.max(0, budget - spent);
        }, 0);
        currentDeploySummary = {
            ...currentDeploySummary,
            totalKeys: currentDeployApiKeys.length,
            activeKeys: currentDeployApiKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
            exhaustedKeys: currentDeployApiKeys.filter(k => k?.exhausted).length,
            disabledKeys: currentDeployApiKeys.filter(k => k?.status === 'disabled').length,
            totalBudgetUsd: Number(totalBudgetUsd.toFixed(14)),
            totalSpentUsd: Number(totalSpentUsd.toFixed(14)),
            remainingUsd: Number(remainingUsd.toFixed(14))
        };
    }
    renderDeployApiKeysList();
    updateDeployHeaderBadges();
}

export function setIntellavusApiKeysState(keys, summary = null) {
    currentIntellavusApiKeys = Array.isArray(keys) ? keys : [];
    if (summary && typeof summary === 'object') {
        currentIntellavusSummary = { ...currentIntellavusSummary, ...summary };
    } else {
        const totalBudgetUsd = currentIntellavusApiKeys.reduce((s, k) => s + (Number(k?.initialBudgetUsd) || 1), 0);
        const totalSpentUsd = currentIntellavusApiKeys.reduce((s, k) => s + (Number(k?.spentUsd) || 0), 0);
        const remainingUsd = currentIntellavusApiKeys.reduce((s, k) => {
            if (k?.status === 'disabled' || k?.exhausted) return s;
            const budget = Number(k?.initialBudgetUsd) || 1;
            const spent = Number(k?.spentUsd) || 0;
            return s + Math.max(0, budget - spent);
        }, 0);
        currentIntellavusSummary = {
            ...currentIntellavusSummary,
            totalKeys: currentIntellavusApiKeys.length,
            activeKeys: currentIntellavusApiKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
            exhaustedKeys: currentIntellavusApiKeys.filter(k => k?.exhausted).length,
            disabledKeys: currentIntellavusApiKeys.filter(k => k?.status === 'disabled').length,
            totalBudgetUsd: Number(totalBudgetUsd.toFixed(14)),
            totalSpentUsd: Number(totalSpentUsd.toFixed(14)),
            remainingUsd: Number(remainingUsd.toFixed(14))
        };
    }
    renderIntellavusApiKeysList();
    updateIntellavusHeaderBadges();
}

function updateSimpleKvHeaderBadges(providerKey, keys, { kvBadgeId, countBadgeId }) {
    const count = keys.length;
    const kvBadge = document.getElementById(kvBadgeId);
    if (kvBadge) {
        kvBadge.textContent = count ? `Worker KV: ${count} key (mã hoá)` : 'Worker KV: Chưa có key';
        kvBadge.style.background = count ? 'rgba(16, 185, 129, 0.15)' : 'rgba(100, 116, 139, 0.2)';
        kvBadge.style.color = count ? '#34d399' : 'var(--text-muted)';
    }
    const countBadge = document.getElementById(countBadgeId);
    if (countBadge) countBadge.textContent = `${count} keys`;
}

function updateBeeknoeeHeaderBadges() {
    updateSimpleKvHeaderBadges('beeknoee', currentBeeknoeeApiKeys, {
        kvBadgeId: 'workerBeeknoeeKvSyncBadge',
        countBadgeId: 'beeknoeeApiKeysCountBadge'
    });
    const totalBudget = Number(currentBeeknoeeSummary.totalBudgetVnd || 0);
    const remaining = Number(currentBeeknoeeSummary.remainingVnd || 0);
    const count = currentBeeknoeeApiKeys.length;
    const totalBadge = document.getElementById('beeknoeeTotalBudgetBadge');
    if (totalBadge) totalBadge.textContent = `💵 Tổng ngân sách: ${formatVnd(totalBudget, 0)}`;
    const remBadge = document.getElementById('beeknoeeRemainingBudgetBadge');
    if (remBadge) {
        remBadge.textContent = `💰 Còn lại: ${formatVnd(remaining, 2)}`;
        const pct = totalBudget > 0 ? (remaining / totalBudget) * 100 : 0;
        remBadge.style.color = pct <= 15 && count > 0 ? '#f87171' : (pct <= 40 && count > 0 ? '#fbbf24' : '#34d399');
    }
}

export function setGroqApiKeysState(keys) {
    currentGroqApiKeys = Array.isArray(keys) ? keys : [];
    renderGroqApiKeysList();
    updateSimpleKvHeaderBadges('groq', currentGroqApiKeys, {
        kvBadgeId: 'workerGroqKvSyncBadge',
        countBadgeId: 'groqApiKeysCountBadge'
    });
}

export function setOpenRouterApiKeysState(keys) {
    currentOpenRouterApiKeys = Array.isArray(keys) ? keys : [];
    renderOpenRouterApiKeysList();
    updateSimpleKvHeaderBadges('openrouter', currentOpenRouterApiKeys, {
        kvBadgeId: 'workerOpenRouterKvSyncBadge',
        countBadgeId: 'openRouterApiKeysCountBadge'
    });
}

export function setIfmApiKeysState(keys) {
    currentIfmApiKeys = Array.isArray(keys) ? keys : [];
    renderIfmApiKeysList();
    updateSimpleKvHeaderBadges('ifm', currentIfmApiKeys, {
        kvBadgeId: 'workerIfmKvSyncBadge',
        countBadgeId: 'ifmApiKeysCountBadge'
    });
}

export function setBeeknoeeApiKeysState(keys, summary = null) {
    currentBeeknoeeApiKeys = Array.isArray(keys) ? keys : [];
    if (summary && typeof summary === 'object') {
        currentBeeknoeeSummary = { ...currentBeeknoeeSummary, ...summary };
    } else {
        const totalBudgetVnd = currentBeeknoeeApiKeys.reduce((s, k) => s + (Number(k?.initialBudgetVnd) || 2000), 0);
        const totalSpentVnd = currentBeeknoeeApiKeys.reduce((s, k) => s + (Number(k?.spentVnd) || 0), 0);
        const remainingVnd = currentBeeknoeeApiKeys.reduce((s, k) => {
            if (k?.status === 'disabled' || k?.exhausted) return s;
            const budget = Number(k?.initialBudgetVnd) || 2000;
            const spent = Number(k?.spentVnd) || 0;
            return s + Math.max(0, budget - spent);
        }, 0);
        currentBeeknoeeSummary = {
            ...currentBeeknoeeSummary,
            totalKeys: currentBeeknoeeApiKeys.length,
            activeKeys: currentBeeknoeeApiKeys.filter(k => k?.status !== 'disabled' && !k?.exhausted).length,
            exhaustedKeys: currentBeeknoeeApiKeys.filter(k => k?.exhausted).length,
            disabledKeys: currentBeeknoeeApiKeys.filter(k => k?.status === 'disabled').length,
            totalBudgetVnd: Number(totalBudgetVnd.toFixed(6)),
            totalSpentVnd: Number(totalSpentVnd.toFixed(6)),
            remainingVnd: Number(remainingVnd.toFixed(6))
        };
    }
    renderBeeknoeeApiKeysList();
    updateBeeknoeeHeaderBadges();
}

function updateWorkerKeyBadgeCount(count) {
    const badge = document.getElementById('workerKvSyncBadge');
    if (!badge) return;
    badge.textContent = count ? `Worker KV: ${count} key (mã hoá)` : 'Worker KV: Chưa có key';
    badge.style.background = count ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)';
    badge.style.color = count ? '#34d399' : '#ef4444';
}

function updateDeployHeaderBadges() {
    const count = currentDeployApiKeys.length;
    const totalBudget = Number(currentDeploySummary.totalBudgetUsd || 0);
    const remaining = Number(currentDeploySummary.remainingUsd || 0);

    const kvBadge = document.getElementById('workerDeployKvSyncBadge');
    if (kvBadge) {
        kvBadge.textContent = count ? `Worker KV: ${count} key (mã hoá)` : 'Worker KV: Chưa có key';
        kvBadge.style.background = count ? 'rgba(16, 185, 129, 0.15)' : 'rgba(100, 116, 139, 0.2)';
        kvBadge.style.color = count ? '#34d399' : 'var(--text-muted)';
    }
    const countBadge = document.getElementById('deployApiKeysCountBadge');
    if (countBadge) countBadge.textContent = `${count} keys`;

    const totalBadge = document.getElementById('deployTotalBudgetBadge');
    if (totalBadge) totalBadge.textContent = `💵 Tổng ngân sách: ${formatUsd(totalBudget, 5)}`;

    const remBadge = document.getElementById('deployRemainingBudgetBadge');
    if (remBadge) {
        remBadge.textContent = `💰 Còn lại: ${formatUsd(remaining, 5)}`;
        const pct = totalBudget > 0 ? (remaining / totalBudget) * 100 : 0;
        remBadge.style.color = pct <= 15 && count > 0 ? '#f87171' : (pct <= 40 && count > 0 ? '#fbbf24' : '#34d399');
    }
}

function updateIntellavusHeaderBadges() {
    const count = currentIntellavusApiKeys.length;
    const totalBudget = Number(currentIntellavusSummary.totalBudgetUsd || 0);
    const remaining = Number(currentIntellavusSummary.remainingUsd || 0);

    const kvBadge = document.getElementById('workerIntellavusKvSyncBadge');
    if (kvBadge) {
        kvBadge.textContent = count ? `Worker KV: ${count} key (mã hoá)` : 'Worker KV: Chưa có key';
        kvBadge.style.background = count ? 'rgba(16, 185, 129, 0.15)' : 'rgba(100, 116, 139, 0.2)';
        kvBadge.style.color = count ? '#34d399' : 'var(--text-muted)';
    }
    const countBadge = document.getElementById('intellavusApiKeysCountBadge');
    if (countBadge) countBadge.textContent = `${count} keys`;

    const totalBadge = document.getElementById('intellavusTotalBudgetBadge');
    if (totalBadge) totalBadge.textContent = `💵 Tổng ngân sách: ${formatUsd(totalBudget, 5)}`;

    const remBadge = document.getElementById('intellavusRemainingBudgetBadge');
    if (remBadge) {
        remBadge.textContent = `💰 Còn lại: ${formatUsd(remaining, 5)}`;
        const pct = totalBudget > 0 ? (remaining / totalBudget) * 100 : 0;
        remBadge.style.color = pct <= 15 && count > 0 ? '#f87171' : (pct <= 40 && count > 0 ? '#fbbf24' : '#34d399');
    }
}

export function renderApiKeysList() {
    const list = document.getElementById('apiKeysList');
    const badge = document.getElementById('apiKeysCountBadge');
    if (!list) return;

    const canReveal = isPanelSuperAdmin();
    if (!canReveal && revealedKeys.size > 0) revealedKeys.clear();
    const exportBtn = document.getElementById('exportGeminiKeysBtn');
    if (exportBtn) exportBtn.style.display = canReveal ? '' : 'none';

    if (badge) badge.textContent = `${currentApiKeys.length} keys`;

    if (currentApiKeys.length === 0) {
        list.innerHTML = '<div style="font-size:12px; color:var(--text-muted); padding:12px; text-align:center; background:rgba(0,0,0,0.15); border-radius:8px;">⚠️ Chưa có Google AI Studio API Key nào.</div>';
        return;
    }

    list.innerHTML = '';
    currentApiKeys.forEach((key, idx) => {
        const isObj = key && typeof key === 'object';
        const id = isObj ? (key.id || String(idx)) : String(idx);
        const keyHash = isObj ? key.keyHash : null;
        const fingerprint = isObj ? (key.fingerprint || key.id) : (key.length > 20 ? key.substring(0, 10) + '••••••••' + key.substring(key.length - 4) : key);
        const isActive = isObj ? (key.status !== 'disabled') : true;
        const isRevealed = canReveal && revealedKeys.has(id);

        const div = document.createElement('div');
        div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:var(--bg-primary); padding:8px 12px; border-radius:8px; border:1px solid var(--border); flex-wrap:wrap; gap:8px;';
        div.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; flex:1; min-width:200px; flex-wrap:wrap;">
                <span style="font-size:12px; color:#fbbf24; font-weight:700;">#${idx + 1}</span>
                <span id="keyLabel_${escapeHtml(id)}" style="font-family:'JetBrains Mono', monospace; font-size:11px; color:${isRevealed ? '#e2e8f0' : 'var(--text-secondary)'}; word-break:break-all;">${escapeHtml(keyHash ? `keyHash:${keyHash}` : fingerprint)}</span>
                <span id="keyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; ${!isActive ? 'background:rgba(239,68,68,0.15); color:#f87171;' : 'background:rgba(16,185,129,0.15); color:#34d399;'}">${!isActive ? 'Đã tắt' : 'Đang bật'}</span>
                <span id="keyTestBadge_${escapeHtml(id)}" style="font-size:10px; font-family:'JetBrains Mono',monospace;"></span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-shrink:0; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; font-size:11px; color:var(--text-primary); user-select:none;" title="Bật hoặc Tắt key này không cần xóa">
                    <input type="checkbox" ${isActive ? 'checked' : ''} onchange="AdminAI.toggleApiKeyStatus('${escapeHtml(id)}', this.checked)" style="accent-color:var(--neon-green); cursor:pointer;">
                    <span>${isActive ? 'Bật' : 'Tắt'}</span>
                </label>
                ${canReveal ? `<button class="btn-admin" style="padding:4px 10px; font-size:11px; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.35); cursor:pointer;" onclick="AdminAI.revealApiKey('${escapeHtml(id)}', this)">${isRevealed ? '🙈 Ẩn key' : '👁️ Xem key gốc'}</button>` : ''}
                ${isRevealed ? `<button class="btn-admin" style="padding:4px 10px; font-size:11px; background:rgba(34,197,94,0.15); color:#4ade80; border:1px solid rgba(34,197,94,0.35); cursor:pointer;" onclick="AdminAI.copyRevealedApiKey('${escapeHtml(id)}')">📋 Copy</button>` : ''}
                <button class="btn-admin" style="padding:4px 10px; font-size:11px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); cursor:pointer;" onclick="AdminAI.testApiKey('${escapeHtml(id)}', this)">⚡ Kiểm tra</button>
                <button class="btn-admin btn-admin-danger" style="padding:4px 10px; font-size:11px; flex-shrink:0;" onclick="AdminAI.removeApiKey('${escapeHtml(id)}')">🗑️ Xóa</button>
            </div>
        `;
        if (isRevealed) {
            const labelEl = div.querySelector(`#keyLabel_${CSS.escape(id)}`);
            if (labelEl) labelEl.textContent = revealedKeys.get(id) || '';
        }
        list.appendChild(div);
    });

    const secMetrics = document.getElementById('aiSection-metrics');
    if (secMetrics && secMetrics.style.display !== 'none') {
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    }
}

export function renderDeployApiKeysList() {
    const list = document.getElementById('deployApiKeysList');
    if (!list) return;

    const canReveal = isPanelSuperAdmin();
    if (!canReveal && revealedDeployKeys.size > 0) revealedDeployKeys.clear();

    if (currentDeployApiKeys.length === 0) {
        list.innerHTML = '<div style="font-size:12px; color:var(--text-muted); padding:14px; text-align:center; background:rgba(0,0,0,0.15); border-radius:8px;">💡 Chưa có Deploy Models API Key nào. Nhập key từ <a href="https://portal.deploy.com" target="_blank" rel="noopener" style="color:#38bdf8;">portal.deploy.com</a> — mỗi key free mặc định cộng thêm <b style="color:#34d399;">+$1.00</b> vào tổng ngân sách!</div>';
        return;
    }

    list.innerHTML = '';
    currentDeployApiKeys.forEach((key, idx) => {
        const id = key.id || String(idx);
        const keyHash = key.keyHash || '';
        const isActive = key.status !== 'disabled';
        const isExhausted = Boolean(key.exhausted);
        const isRevealed = canReveal && revealedDeployKeys.has(id);
        const budgetUsd = Number(key.initialBudgetUsd) || 1.0;
        const spentUsd = Number(key.spentUsd) || 0;
        const remainingUsd = isExhausted ? 0 : Math.max(0, budgetUsd - spentUsd);
        const remPct = budgetUsd > 0 ? Math.max(0, Math.min(100, Math.round((remainingUsd / budgetUsd) * 1000) / 10)) : 0;
        const barColor = isExhausted || remPct <= 10 ? '#ef4444' : (remPct <= 35 ? '#f59e0b' : '#10b981');
        const labelPill = key.label
            ? `<span style="font-size:10px; padding:2px 7px; border-radius:4px; background:rgba(56,189,248,0.14); color:#7dd3fc; border:1px solid rgba(56,189,248,0.28);">${escapeHtml(key.label)}</span>`
            : '';

        let statusHtml;
        if (!isActive) {
            statusHtml = `<span id="deployKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(239,68,68,0.15); color:#f87171;">Đã tắt</span>`;
        } else if (isExhausted) {
            statusHtml = `<span id="deployKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:700; background:rgba(239,68,68,0.2); color:#fca5a5; border:1px solid rgba(239,68,68,0.35);">💸 Hết tiền ($0)</span>`;
        } else {
            statusHtml = `<span id="deployKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(16,185,129,0.15); color:#34d399;">Đang bật</span>`;
        }

        const div = document.createElement('div');
        div.style.cssText = `display:flex; justify-content:space-between; align-items:center; background:var(--bg-primary); padding:10px 12px; border-radius:8px; border:1px solid ${isExhausted ? 'rgba(239,68,68,0.35)' : 'var(--border)'}; flex-wrap:wrap; gap:10px;`;
        div.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:5px; flex:1; min-width:240px;">
                <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <span style="font-size:12px; color:#22d3ee; font-weight:800;">#${idx + 1}</span>
                    <span id="deployKeyLabel_${escapeHtml(id)}" style="font-family:'JetBrains Mono', monospace; font-size:11px; color:${isRevealed ? '#e2e8f0' : 'var(--text-secondary)'}; word-break:break-all;">${escapeHtml(keyHash ? `keyHash:${keyHash}` : (key.fingerprint || id))}</span>
                    ${labelPill}
                    ${statusHtml}
                    <span id="deployKeyTestBadge_${escapeHtml(id)}" style="font-size:10px; font-family:'JetBrains Mono',monospace;"></span>
                </div>
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:11px; font-family:'JetBrains Mono',monospace;">
                    <span style="color:${barColor}; font-weight:700;">💰 Còn ${formatUsd(remainingUsd, 5)} / ${formatUsd(budgetUsd, 5)}</span>
                    <div style="width:90px; height:5px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                        <div style="width:${remPct}%; height:100%; background:${barColor}; transition:width 0.3s;"></div>
                    </div>
                    <span style="color:var(--text-muted); font-size:10px;">Đã dùng: ${formatUsd(spentUsd, 5)} (${Number(key.requests || 0).toLocaleString()} lượt)</span>
                </div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer; font-size:11px; color:var(--text-primary); user-select:none;" title="Bật hoặc Tắt key này không cần xóa">
                    <input type="checkbox" ${isActive ? 'checked' : ''} onchange="AdminAI.toggleDeployApiKeyStatus('${escapeHtml(id)}', this.checked)" style="accent-color:var(--neon-green); cursor:pointer;">
                    <span>${isActive ? 'Bật' : 'Tắt'}</span>
                </label>
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.3); cursor:pointer;" onclick="AdminAI.editDeployKeyBudget('${escapeHtml(id)}')" title="Điều chỉnh hạn mức ($) hoặc nhãn cho key này">💵 Sửa $</button>
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3); cursor:pointer;" onclick="AdminAI.resetDeployKeyBalance('${escapeHtml(id)}')" title="Reset số đã chi tiêu về $0 và mở khóa key">🔄 Reset $</button>
                ${canReveal ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.35); cursor:pointer;" onclick="AdminAI.revealDeployApiKey('${escapeHtml(id)}', this)">${isRevealed ? '🙈 Ẩn' : '👁️ Xem key'}</button>` : ''}
                ${isRevealed ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(34,197,94,0.15); color:#4ade80; border:1px solid rgba(34,197,94,0.35); cursor:pointer;" onclick="AdminAI.copyRevealedDeployApiKey('${escapeHtml(id)}')">📋 Copy</button>` : ''}
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); cursor:pointer;" onclick="AdminAI.testDeployApiKey('${escapeHtml(id)}', this)">⚡ Kiểm tra</button>
                <button class="btn-admin btn-admin-danger" style="padding:4px 8px; font-size:11px; flex-shrink:0;" onclick="AdminAI.removeDeployApiKey('${escapeHtml(id)}')">🗑️ Xóa</button>
            </div>
        `;
        if (isRevealed) {
            const labelEl = div.querySelector(`#deployKeyLabel_${CSS.escape(id)}`);
            if (labelEl) labelEl.textContent = revealedDeployKeys.get(id) || '';
        }
        list.appendChild(div);
    });

    const secMetrics = document.getElementById('aiSection-metrics');
    if (secMetrics && secMetrics.style.display !== 'none') {
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    }
}

export function renderIntellavusApiKeysList() {
    const list = document.getElementById('intellavusApiKeysList');
    if (!list) return;

    const canReveal = isPanelSuperAdmin();
    if (!canReveal && revealedIntellavusKeys.size > 0) revealedIntellavusKeys.clear();

    if (currentIntellavusApiKeys.length === 0) {
        list.innerHTML = '<div style="font-size:12px; color:var(--text-muted); padding:14px; text-align:center; background:rgba(0,0,0,0.15); border-radius:8px;">💡 Chưa có Intellavus API Key nào. Nhập key từ <a href="https://intellavus.com/app/api-keys" target="_blank" rel="noopener" style="color:#c084fc;">intellavus.com/app/api-keys</a> — mỗi key free mặc định cộng thêm <b style="color:#34d399;">+$1.00</b> vào tổng ngân sách!</div>';
        return;
    }

    list.innerHTML = '';
    currentIntellavusApiKeys.forEach((key, idx) => {
        const id = key.id || String(idx);
        const keyHash = key.keyHash || '';
        const isActive = key.status !== 'disabled';
        const isExhausted = Boolean(key.exhausted);
        const isRevealed = canReveal && revealedIntellavusKeys.has(id);
        const budgetUsd = Number(key.initialBudgetUsd) || 1.0;
        const spentUsd = Number(key.spentUsd) || 0;
        const remainingUsd = isExhausted ? 0 : Math.max(0, budgetUsd - spentUsd);
        const remPct = budgetUsd > 0 ? Math.max(0, Math.min(100, Math.round((remainingUsd / budgetUsd) * 1000) / 10)) : 0;
        const barColor = isExhausted || remPct <= 10 ? '#ef4444' : (remPct <= 35 ? '#f59e0b' : '#10b981');
        const labelPill = key.label
            ? `<span style="font-size:10px; padding:2px 7px; border-radius:4px; background:rgba(168,85,247,0.16); color:#d8b4fe; border:1px solid rgba(168,85,247,0.32);">${escapeHtml(key.label)}</span>`
            : '';

        let statusHtml;
        if (!isActive) {
            statusHtml = `<span id="intellavusKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(239,68,68,0.15); color:#f87171;">Đã tắt</span>`;
        } else if (isExhausted) {
            statusHtml = `<span id="intellavusKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:700; background:rgba(239,68,68,0.2); color:#fca5a5; border:1px solid rgba(239,68,68,0.35);">💸 Hết tiền ($0)</span>`;
        } else {
            statusHtml = `<span id="intellavusKeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(16,185,129,0.15); color:#34d399;">Đang bật</span>`;
        }

        const div = document.createElement('div');
        div.style.cssText = `display:flex; justify-content:space-between; align-items:center; background:var(--bg-primary); padding:10px 12px; border-radius:8px; border:1px solid ${isExhausted ? 'rgba(239,68,68,0.35)' : 'var(--border)'}; flex-wrap:wrap; gap:10px;`;
        div.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:5px; flex:1; min-width:240px;">
                <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <span style="font-size:12px; color:#c084fc; font-weight:800;">#${idx + 1}</span>
                    <span id="intellavusKeyLabel_${escapeHtml(id)}" style="font-family:'JetBrains Mono', monospace; font-size:11px; color:${isRevealed ? '#e2e8f0' : 'var(--text-secondary)'}; word-break:break-all;">${escapeHtml(keyHash ? `keyHash:${keyHash}` : (key.fingerprint || id))}</span>
                    ${labelPill}
                    ${statusHtml}
                    <span id="intellavusKeyTestBadge_${escapeHtml(id)}" style="font-size:10px; font-family:'JetBrains Mono',monospace;"></span>
                </div>
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:11px; font-family:'JetBrains Mono',monospace;">
                    <span style="color:${barColor}; font-weight:700;">💰 Còn ${formatUsd(remainingUsd, 5)} / ${formatUsd(budgetUsd, 5)}</span>
                    <div style="width:90px; height:5px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                        <div style="width:${remPct}%; height:100%; background:${barColor}; transition:width 0.3s;"></div>
                    </div>
                    <span style="color:var(--text-muted); font-size:10px;">Đã dùng: ${formatUsd(spentUsd, 5)} (${Number(key.requests || 0).toLocaleString()} lượt)</span>
                </div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer; font-size:11px; color:var(--text-primary); user-select:none;" title="Bật hoặc Tắt key này không cần xóa">
                    <input type="checkbox" ${isActive ? 'checked' : ''} onchange="AdminAI.toggleIntellavusApiKeyStatus('${escapeHtml(id)}', this.checked)" style="accent-color:var(--neon-green); cursor:pointer;">
                    <span>${isActive ? 'Bật' : 'Tắt'}</span>
                </label>
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.3); cursor:pointer;" onclick="AdminAI.editIntellavusKeyBudget('${escapeHtml(id)}')" title="Điều chỉnh hạn mức ($) hoặc nhãn cho key này">💵 Sửa $</button>
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3); cursor:pointer;" onclick="AdminAI.resetIntellavusKeyBalance('${escapeHtml(id)}')" title="Reset số đã chi tiêu về $0 và mở khóa key">🔄 Reset $</button>
                ${canReveal ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.35); cursor:pointer;" onclick="AdminAI.revealIntellavusApiKey('${escapeHtml(id)}', this)">${isRevealed ? '🙈 Ẩn' : '👁️ Xem key'}</button>` : ''}
                ${isRevealed ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(34,197,94,0.15); color:#4ade80; border:1px solid rgba(34,197,94,0.35); cursor:pointer;" onclick="AdminAI.copyRevealedIntellavusApiKey('${escapeHtml(id)}')">📋 Copy</button>` : ''}
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); cursor:pointer;" onclick="AdminAI.testIntellavusApiKey('${escapeHtml(id)}', this)">⚡ Kiểm tra</button>
                <button class="btn-admin btn-admin-danger" style="padding:4px 8px; font-size:11px; flex-shrink:0;" onclick="AdminAI.removeIntellavusApiKey('${escapeHtml(id)}')">🗑️ Xóa</button>
            </div>
        `;
        if (isRevealed) {
            const labelEl = div.querySelector(`#intellavusKeyLabel_${CSS.escape(id)}`);
            if (labelEl) labelEl.textContent = revealedIntellavusKeys.get(id) || '';
        }
        list.appendChild(div);
    });

    const secMetrics = document.getElementById('aiSection-metrics');
    if (secMetrics && secMetrics.style.display !== 'none') {
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    }
}

// =========================================================================
// Google AI Studio Key Actions
// =========================================================================

export async function toggleApiKeyStatus(id, isChecked) {
    const status = isChecked ? 'active' : 'disabled';
    const statusBadge = document.getElementById(`keyStatusBadge_${id}`);
    if (statusBadge) {
        statusBadge.textContent = 'Đang lưu...';
        statusBadge.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status, provider: 'gemini' })
        });
        if (Array.isArray(res?.keys)) setApiKeysState(res.keys);
        else await loadEncryptedApiKeys();
    } catch (err) {
        alert(`Lỗi thay đổi trạng thái key: ${err.message}`);
        await loadEncryptedApiKeys();
    }
}

export async function testApiKey(id, btn) {
    const badge = document.getElementById(`keyTestBadge_${id}`);
    if (btn) btn.disabled = true;
    if (badge) {
        badge.textContent = '⏳ Đang kiểm tra...';
        badge.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/test?provider=gemini`, { method: 'POST' });
        if (badge) {
            if (res.test?.ok) {
                badge.textContent = `✅ OK (${res.test.latencyMs}ms)`;
                badge.style.color = 'var(--neon-green)';
            } else {
                badge.textContent = `❌ ${res.test?.message || 'Lỗi'} (${res.test?.latencyMs || 0}ms)`;
                badge.style.color = 'var(--neon-red)';
            }
        }
    } catch (err) {
        if (badge) {
            badge.textContent = `❌ ${err.message}`;
            badge.style.color = 'var(--neon-red)';
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

export async function testAllApiKeys() {
    const statusEl = document.getElementById('apiKeysStatus');
    if (statusEl) {
        statusEl.textContent = '⏳ Đang kiểm tra toàn bộ API Keys kết nối tới Google AI Studio...';
        statusEl.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2('/api/v2/admin/keys/test-all?provider=gemini', {
            method: 'POST',
            body: JSON.stringify({ provider: 'gemini' })
        });
        const results = res.results || [];
        let okCount = 0;
        let failCount = 0;
        results.forEach(r => {
            const badge = document.getElementById(`keyTestBadge_${r.id}`);
            if (badge) {
                if (r.test?.ok) {
                    badge.textContent = `✅ OK (${r.test.latencyMs}ms)`;
                    badge.style.color = 'var(--neon-green)';
                    okCount++;
                } else {
                    badge.textContent = `❌ ${r.test?.message || 'Lỗi'} (${r.test?.latencyMs || 0}ms)`;
                    badge.style.color = 'var(--neon-red)';
                    failCount++;
                }
            }
        });
        if (statusEl) {
            statusEl.textContent = `Kết quả kiểm tra: ${okCount} keys hoạt động tốt, ${failCount} keys lỗi.`;
            statusEl.style.color = failCount === 0 ? 'var(--neon-green)' : '#f59e0b';
        }
    } catch (err) {
        if (statusEl) {
            statusEl.textContent = `Lỗi kiểm tra keys: ${err.message}`;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}

export async function addApiKey() {
    return addEncryptedApiKey();
}

export async function removeApiKey(idOrIdx) {
    return removeEncryptedApiKey(idOrIdx);
}

export async function loadEncryptedApiKeys() {
    try {
        const res = await adminV2('/api/v2/admin/keys');
        setApiKeysState(res.keys || []);
        setDeployApiKeysState(res.deployKeys || [], res.deploySummary || null);
        setIntellavusApiKeysState(res.intellavusKeys || [], res.intellavusSummary || null);
        setGroqApiKeysState(res.groqKeys || []);
        setOpenRouterApiKeysState(res.openrouterKeys || []);
        setBeeknoeeApiKeysState(res.beeknoeeKeys || [], res.beeknoeeSummary || null);
        setIfmApiKeysState(res.ifmKeys || []);
    } catch (error) {
        console.warn('Encrypted key list unavailable:', error);
        setApiKeysState([]);
        setDeployApiKeysState([], null);
        setIntellavusApiKeysState([], null);
        setGroqApiKeysState([]);
        setOpenRouterApiKeysState([]);
        setBeeknoeeApiKeysState([], null);
        setIfmApiKeysState([]);
    }
}

export async function addEncryptedApiKey() {
    const input = document.getElementById('newApiKeyInput');
    const status = document.getElementById('apiKeysStatus');
    const key = (input?.value || '').trim();
    if (!key) { alert('Vui lòng dán API Key!'); return; }
    try {
        if (status) { status.textContent = 'Đang mã hóa và lưu trên Worker...'; status.style.color = 'var(--text-muted)'; }
        const res = await adminV2('/api/v2/admin/keys', { method: 'POST', body: JSON.stringify({ key, provider: 'gemini' }) });
        if (input) input.value = '';
        if (Array.isArray(res?.keys)) setApiKeysState(res.keys);
        else await loadEncryptedApiKeys();
        if (status) { status.textContent = 'Đã lưu key mã hóa.'; status.style.color = 'var(--neon-green)'; }
    } catch (error) {
        const isDuplicate = error?.status === 409 || /đã tồn tại/i.test(error?.message || '');
        if (status) {
            status.textContent = isDuplicate
                ? '⚠️ API Key này đã tồn tại trong hệ thống (không cộng thêm).'
                : `Lỗi: ${error.message}`;
            status.style.color = isDuplicate ? '#fbbf24' : 'var(--neon-red)';
        }
        if (isDuplicate) showAdminToast('API Key này đã tồn tại trong hệ thống — không cộng thêm.', 'warning');
    }
}

export async function revealApiKey(id, btnEl) {
    if (!isPanelSuperAdmin()) {
        showAdminToast('Chỉ Super Admin mới có quyền xem key gốc.', 'warning');
        return;
    }
    if (revealedKeys.has(id)) {
        revealedKeys.delete(id);
        renderApiKeysList();
        return;
    }
    const prevText = btnEl?.textContent || '👁️ Xem key gốc';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Đang giải mã...'; }
    try {
        const data = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/reveal?provider=gemini`);
        revealedKeys.set(id, data.key || '');
        renderApiKeysList();
    } catch (error) {
        showAdminToast(`Không thể xem key gốc: ${error.message}`, 'error');
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
}

export async function copyRevealedApiKey(id) {
    const rawKey = revealedKeys.get(id);
    if (!rawKey) return;
    try {
        await navigator.clipboard.writeText(rawKey);
        showAdminToast('Đã copy API Key gốc vào clipboard.', 'success');
    } catch (error) {
        showAdminToast(`Không copy được key: ${error.message}`, 'error');
    }
}

export async function deduplicateApiKeys() {
    const status = document.getElementById('apiKeysStatus');
    if (status) { status.textContent = '⏳ Đang rà soát và lọc key trùng trên Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        const res = await adminV2('/api/v2/admin/keys/deduplicate?provider=gemini', {
            method: 'POST',
            body: JSON.stringify({ provider: 'gemini' })
        });
        revealedKeys.clear();
        if (Array.isArray(res?.keys)) setApiKeysState(res.keys);
        else await loadEncryptedApiKeys();
        const msg = res.removedCount > 0
            ? `✅ Đã lọc ${res.totalBefore} keys → xóa ${res.removedCount} bản trùng lặp (còn ${res.totalAfter} keys).`
            : `✅ Đã kiểm tra ${res.totalAfter} keys — không có key nào bị trùng lặp.`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } catch (error) {
        if (status) { status.textContent = `❌ Lỗi lọc key trùng: ${error.message}`; status.style.color = 'var(--neon-red)'; }
        showAdminToast(`Lỗi lọc key trùng: ${error.message}`, 'error');
    }
}

export async function exportGeminiKeysExcel(btnEl) {
    if (!isPanelSuperAdmin()) {
        showAdminToast('Chỉ Super Admin mới có quyền xuất file Excel API Keys.', 'warning');
        return;
    }
    const status = document.getElementById('apiKeysStatus');
    const prevText = btnEl?.textContent || '📥 Xuất Excel (.xlsx)';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Đang xuất...'; }
    if (status) { status.textContent = '⏳ Đang giải mã và tạo file Excel danh sách Google AI Studio keys...'; status.style.color = '#38bdf8'; }
    try {
        const res = await adminV2('/api/v2/admin/keys/export?provider=gemini');
        const keys = Array.isArray(res?.keys) ? res.keys : [];
        if (keys.length === 0) {
            const emptyMsg = '⚠️ Không có Google AI Studio API Key nào để xuất.';
            if (status) { status.textContent = emptyMsg; status.style.color = '#fbbf24'; }
            showAdminToast(emptyMsg, 'warning');
            return;
        }
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
        const rows = keys.map((item, idx) => [
            idx + 1,
            item?.key || '',
            item?.status === 'disabled' ? 'Đã tắt' : 'Đang bật',
            item?.keyHash || '',
            item?.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : '',
            item?.id || ''
        ]);
        downloadXlsxFile({
            filename: `google-ai-studio-keys-${stamp}.xlsx`,
            sheetName: 'Google AI Studio Keys',
            columns: [
                { header: 'STT', width: 8 },
                { header: 'API Key (Google AI Studio)', width: 46 },
                { header: 'Trạng thái', width: 14 },
                { header: 'Key Hash', width: 18 },
                { header: 'Ngày tạo', width: 24 },
                { header: 'ID', width: 40 }
            ],
            rows
        });
        const okMsg = `✅ Đã xuất ${keys.length} Google AI Studio keys ra file Excel (.xlsx).`;
        if (status) { status.textContent = okMsg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(okMsg, 'success');
    } catch (error) {
        const errMsg = `❌ Lỗi xuất Excel keys: ${error.message}`;
        if (status) { status.textContent = errMsg; status.style.color = 'var(--neon-red)'; }
        showAdminToast(errMsg, 'error');
    } finally {
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
}

export async function removeEncryptedApiKey(idOrIndex) {
    const isIndex = typeof idOrIndex === 'number' || /^\d+$/.test(String(idOrIndex));
    const idx = isIndex ? Number(idOrIndex) : currentApiKeys.findIndex(k => String(k?.id || '') === String(idOrIndex));
    const item = idx >= 0 ? currentApiKeys[idx] : null;
    const targetId = item?.id || (!isIndex ? String(idOrIndex) : '');
    if (!targetId) {
        await loadEncryptedApiKeys();
        return;
    }
    const labelIdx = idx >= 0 ? `#${idx + 1}` : targetId;
    if (!confirm(`Xóa Google AI Studio Key ${labelIdx}?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(targetId)}?provider=gemini`, { method: 'DELETE' });
        revealedKeys.delete(targetId);
        if (Array.isArray(res?.keys)) {
            setApiKeysState(res.keys);
        } else {
            setApiKeysState(currentApiKeys.filter(k => String(k?.id || '') !== String(targetId)));
        }
        showAdminToast(`Đã xóa API Key ${labelIdx}.`, 'success');
    } catch (error) {
        if (error?.status === 404 || /Không tìm thấy API key/i.test(error?.message || '')) {
            revealedKeys.delete(targetId);
            setApiKeysState(currentApiKeys.filter(k => String(k?.id || '') !== String(targetId)));
            showAdminToast('Key này đã được xóa trước đó — đã đồng bộ lại danh sách.', 'warning');
            return;
        }
        showAdminToast(`Lỗi xóa key: ${error.message}`, 'error');
    }
}

// =========================================================================
// Deploy Models ($1/key Free — portal.deploy.com) Key Actions
// =========================================================================

export async function addDeployApiKey() {
    const input = document.getElementById('newDeployApiKeyInput');
    const budgetInput = document.getElementById('newDeployKeyBudgetInput');
    const labelInput = document.getElementById('newDeployKeyLabelInput');
    const status = document.getElementById('deployApiKeysStatus');

    const rawText = (input?.value || '').trim();
    if (!rawText) {
        alert('Vui lòng dán Deploy Models API Key (hỗ trợ dán nhiều key, mỗi dòng 1 key)!');
        return;
    }
    const parsedBudget = parseFloat(budgetInput?.value || '1');
    const initialBudgetUsd = (Number.isFinite(parsedBudget) && parsedBudget >= 0.00001) ? Number(parsedBudget.toFixed(14)) : 1.0;
    const label = (labelInput?.value || '').trim();

    // Hỗ trợ nhập 1 key hoặc nhiều key cùng lúc (ngăn cách bằng xuống dòng hoặc dấu phẩy)
    const keyList = rawText.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    if (!keyList.length) return;

    let addedCount = 0;
    let duplicateCount = 0;
    let failedMsgs = [];
    let lastDeployKeys = null;
    let lastDeploySummary = null;

    if (status) {
        status.textContent = `⏳ Đang mã hóa và nạp ${keyList.length} Deploy API key (+${formatUsd(keyList.length * initialBudgetUsd, 5)})...`;
        status.style.color = '#38bdf8';
    }

    for (let i = 0; i < keyList.length; i++) {
        const k = keyList[i];
        const keyLabel = label ? (keyList.length > 1 ? `${label} #${i + 1}` : label) : '';
        try {
            const res = await adminV2('/api/v2/admin/keys', {
                method: 'POST',
                body: JSON.stringify({ key: k, provider: 'deploy', initialBudgetUsd, label: keyLabel })
            });
            addedCount += 1;
            if (Array.isArray(res?.deployKeys)) lastDeployKeys = res.deployKeys;
            if (res?.deploySummary) lastDeploySummary = res.deploySummary;
        } catch (error) {
            if (error?.status === 409 || /đã tồn tại/i.test(error?.message || '')) {
                duplicateCount += 1;
            } else {
                failedMsgs.push(error?.message || 'Lỗi không xác định');
            }
        }
    }

    if (addedCount > 0) {
        if (input) input.value = '';
        if (labelInput) labelInput.value = '';
    }

    if (lastDeployKeys) {
        setDeployApiKeysState(lastDeployKeys, lastDeploySummary);
    } else {
        await loadEncryptedApiKeys();
    }

    const totalAddedUsd = formatUsd(addedCount * initialBudgetUsd, 5);
    const newPoolTotal = formatUsd(currentDeploySummary.totalBudgetUsd || 0, 5);
    if (addedCount > 0 && failedMsgs.length === 0) {
        const dupNote = duplicateCount > 0 ? ` (bỏ qua ${duplicateCount} key trùng)` : '';
        const msg = `✅ Đã thêm ${addedCount} Deploy key (+${totalAddedUsd}) → Tổng ngân sách: ${newPoolTotal}${dupNote}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } else if (duplicateCount > 0 && addedCount === 0 && failedMsgs.length === 0) {
        const msg = '⚠️ API Key này đã tồn tại trong kho Deploy Models (không cộng thêm).';
        if (status) { status.textContent = msg; status.style.color = '#fbbf24'; }
        showAdminToast(msg, 'warning');
    } else {
        const msg = `⚠️ Thêm thành công ${addedCount}, trùng ${duplicateCount}, lỗi ${failedMsgs.length}: ${failedMsgs[0] || ''}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-red)'; }
        showAdminToast(msg, 'error');
    }
}

export async function toggleDeployApiKeyStatus(id, isChecked) {
    const status = isChecked ? 'active' : 'disabled';
    const badge = document.getElementById(`deployKeyStatusBadge_${id}`);
    if (badge) {
        badge.textContent = 'Đang lưu...';
        badge.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=deploy`, {
            method: 'PATCH',
            body: JSON.stringify({ status, provider: 'deploy' })
        });
        if (Array.isArray(res?.deployKeys)) setDeployApiKeysState(res.deployKeys, res.deploySummary || null);
        else await loadEncryptedApiKeys();
    } catch (err) {
        alert(`Lỗi thay đổi trạng thái Deploy key: ${err.message}`);
        await loadEncryptedApiKeys();
    }
}

export async function editDeployKeyBudget(id) {
    const item = currentDeployApiKeys.find(k => k.id === id);
    if (!item) return;
    const curBudget = Number(item.initialBudgetUsd) || 1.0;
    const rawBudget = window.prompt(
        `Điều chỉnh hạn mức ngân sách ($) cho Deploy key ${item.keyHash}:\n(Mặc định $1.00 free/key; nếu nạp thêm credit hãy nhập tổng ngân sách mới)`,
        String(curBudget)
    );
    if (rawBudget === null) return;
    const parsed = parseFloat(rawBudget);
    if (!Number.isFinite(parsed) || parsed < 0.00001 || parsed > 100000) {
        alert('Vui lòng nhập số tiền hợp lệ từ $0.00001 đến $100,000.');
        return;
    }
    const rawLabel = window.prompt('Nhãn ghi chú cho key này (VD: tên tài khoản, để trống nếu không đổi):', item.label || '');
    const patch = { provider: 'deploy', initialBudgetUsd: Number(parsed.toFixed(14)) };
    if (rawLabel !== null) patch.label = rawLabel.trim();

    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=deploy`, {
            method: 'PATCH',
            body: JSON.stringify(patch)
        });
        if (Array.isArray(res?.deployKeys)) setDeployApiKeysState(res.deployKeys, res.deploySummary || null);
        else await loadEncryptedApiKeys();
        showAdminToast(`✅ Đã cập nhật hạn mức key ${item.keyHash} → ${formatUsd(parsed, 5)}`, 'success');
    } catch (err) {
        showAdminToast(`Lỗi cập nhật key: ${err.message}`, 'error');
    }
}

export async function resetDeployKeyBalance(id) {
    const item = currentDeployApiKeys.find(k => k.id === id);
    if (!item) return;
    if (!confirm(`Reset số tiền đã tiêu về $0.00000 và mở khóa lại Deploy key ${item.keyHash} (Hạn mức ${formatUsd(Number(item.initialBudgetUsd) || 1, 5)})?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/cooldown-reset?provider=deploy`, {
            method: 'POST',
            body: JSON.stringify({ provider: 'deploy', resetSpent: true })
        });
        await loadEncryptedApiKeys();
        showAdminToast(res.message || '✅ Đã reset số dư Deploy key!', 'success');
    } catch (err) {
        showAdminToast(`Lỗi reset số dư: ${err.message}`, 'error');
    }
}

export async function testDeployApiKey(id, btn) {
    const badge = document.getElementById(`deployKeyTestBadge_${id}`);
    if (btn) btn.disabled = true;
    if (badge) {
        badge.textContent = '⏳ Đang ping Deploy...';
        badge.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/test?provider=deploy`, { method: 'POST' });
        if (badge) {
            if (res.test?.ok) {
                badge.textContent = `✅ OK (${res.test.latencyMs}ms)`;
                badge.style.color = 'var(--neon-green)';
            } else {
                badge.textContent = `❌ ${res.test?.message || 'Lỗi'} (${res.test?.latencyMs || 0}ms)`;
                badge.style.color = 'var(--neon-red)';
            }
        }
        if (res.test?.exhausted) {
            await loadEncryptedApiKeys();
        }
    } catch (err) {
        if (badge) {
            badge.textContent = `❌ ${err.message}`;
            badge.style.color = 'var(--neon-red)';
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

export async function testAllDeployApiKeys() {
    const statusEl = document.getElementById('deployApiKeysStatus');
    if (statusEl) {
        statusEl.textContent = '⏳ Đang kiểm tra toàn bộ Deploy Models API Keys (tình trạng & số dư)...';
        statusEl.style.color = '#38bdf8';
    }
    try {
        const res = await adminV2('/api/v2/admin/keys/test-all?provider=deploy', {
            method: 'POST',
            body: JSON.stringify({ provider: 'deploy' })
        });
        const results = res.results || [];
        let okCount = 0;
        let exhaustedCount = 0;
        let failCount = 0;
        results.forEach(r => {
            const badge = document.getElementById(`deployKeyTestBadge_${r.id}`);
            if (badge) {
                if (r.test?.ok) {
                    badge.textContent = `✅ OK (${r.test.latencyMs}ms)`;
                    badge.style.color = 'var(--neon-green)';
                    okCount++;
                } else if (r.test?.exhausted) {
                    badge.textContent = `💸 Hết tiền (${r.test.latencyMs}ms)`;
                    badge.style.color = '#f87171';
                    exhaustedCount++;
                } else {
                    badge.textContent = `❌ ${r.test?.message || 'Lỗi'} (${r.test?.latencyMs || 0}ms)`;
                    badge.style.color = 'var(--neon-red)';
                    failCount++;
                }
            }
        });
        if (exhaustedCount > 0) await loadEncryptedApiKeys();
        if (statusEl) {
            statusEl.textContent = `Kết quả kiểm tra Deploy: ${okCount} hoạt động tốt, ${exhaustedCount} hết tiền ($0), ${failCount} lỗi khác.`;
            statusEl.style.color = (exhaustedCount === 0 && failCount === 0) ? 'var(--neon-green)' : '#f59e0b';
        }
    } catch (err) {
        if (statusEl) {
            statusEl.textContent = `Lỗi kiểm tra Deploy keys: ${err.message}`;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}

export async function revealDeployApiKey(id, btnEl) {
    if (!isPanelSuperAdmin()) {
        showAdminToast('Chỉ Super Admin mới có quyền xem key gốc.', 'warning');
        return;
    }
    if (revealedDeployKeys.has(id)) {
        revealedDeployKeys.delete(id);
        renderDeployApiKeysList();
        return;
    }
    const prevText = btnEl?.textContent || '👁️ Xem key';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳...'; }
    try {
        const data = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/reveal?provider=deploy`);
        revealedDeployKeys.set(id, data.key || '');
        renderDeployApiKeysList();
    } catch (error) {
        showAdminToast(`Không thể xem key gốc: ${error.message}`, 'error');
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
}

export async function copyRevealedDeployApiKey(id) {
    const rawKey = revealedDeployKeys.get(id);
    if (!rawKey) return;
    try {
        await navigator.clipboard.writeText(rawKey);
        showAdminToast('Đã copy Deploy API Key gốc vào clipboard.', 'success');
    } catch (error) {
        showAdminToast(`Không copy được key: ${error.message}`, 'error');
    }
}

export async function deduplicateDeployApiKeys() {
    const status = document.getElementById('deployApiKeysStatus');
    if (status) { status.textContent = '⏳ Đang rà soát và lọc Deploy key trùng trên Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        const res = await adminV2('/api/v2/admin/keys/deduplicate?provider=deploy', {
            method: 'POST',
            body: JSON.stringify({ provider: 'deploy' })
        });
        revealedDeployKeys.clear();
        if (Array.isArray(res?.deployKeys)) setDeployApiKeysState(res.deployKeys, res.deploySummary || null);
        else await loadEncryptedApiKeys();
        const msg = res.removedCount > 0
            ? `✅ Đã lọc ${res.totalBefore} Deploy keys → xóa ${res.removedCount} bản trùng lặp (còn ${res.totalAfter} keys).`
            : `✅ Đã kiểm tra ${res.totalAfter} Deploy keys — không có key nào bị trùng lặp.`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } catch (error) {
        if (status) { status.textContent = `❌ Lỗi lọc key trùng: ${error.message}`; status.style.color = 'var(--neon-red)'; }
        showAdminToast(`Lỗi lọc key trùng: ${error.message}`, 'error');
    }
}

export async function removeDeployApiKey(id) {
    const idx = currentDeployApiKeys.findIndex(k => String(k?.id || '') === String(id));
    const item = idx >= 0 ? currentDeployApiKeys[idx] : null;
    const labelIdx = idx >= 0 ? `#${idx + 1}` : id;
    const budget = Number(item?.initialBudgetUsd) || 1.0;
    if (!confirm(`Xóa Deploy API Key ${labelIdx} (-${formatUsd(budget, 5)} khỏi tổng ngân sách)?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=deploy`, { method: 'DELETE' });
        revealedDeployKeys.delete(id);
        if (Array.isArray(res?.deployKeys)) {
            setDeployApiKeysState(res.deployKeys, res.deploySummary || null);
        } else {
            await loadEncryptedApiKeys();
        }
        showAdminToast(`Đã xóa Deploy API Key ${labelIdx}.`, 'success');
    } catch (error) {
        showAdminToast(`Lỗi xóa Deploy key: ${error.message}`, 'error');
    }
}

export async function syncDeployApiKeysManually() {
    const status = document.getElementById('deployApiKeysStatus');
    if (status) { status.textContent = '⏳ Đang tải lại danh sách Deploy keys & số dư từ Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        await loadEncryptedApiKeys();
        const count = currentDeployApiKeys.length;
        const total = formatUsd(currentDeploySummary.totalBudgetUsd || 0, 5);
        const rem = formatUsd(currentDeploySummary.remainingUsd || 0, 5);
        if (status) {
            status.textContent = `✅ Worker đang giữ ${count} Deploy keys • Tổng ${total} • Còn lại ${rem}.`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 5000);
        }
    } catch (e) {
        if (status) { status.textContent = '❌ Lỗi tải danh sách Deploy keys: ' + e.message; status.style.color = 'var(--neon-red)'; }
    }
}

// =========================================================================
// Intellavus ($1/key Free — intellavus.com) Key Actions
// =========================================================================

export async function addIntellavusApiKey() {
    const input = document.getElementById('newIntellavusApiKeyInput');
    const budgetInput = document.getElementById('newIntellavusKeyBudgetInput');
    const labelInput = document.getElementById('newIntellavusKeyLabelInput');
    const status = document.getElementById('intellavusApiKeysStatus');

    const rawText = (input?.value || '').trim();
    if (!rawText) {
        alert('Vui lòng dán Intellavus API Key (hỗ trợ dán nhiều key, mỗi dòng 1 key)!');
        return;
    }
    const parsedBudget = parseFloat(budgetInput?.value || '1');
    const initialBudgetUsd = (Number.isFinite(parsedBudget) && parsedBudget >= 0.00001) ? Number(parsedBudget.toFixed(14)) : 1.0;
    const label = (labelInput?.value || '').trim();

    const keyList = rawText.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    if (!keyList.length) return;

    let addedCount = 0;
    let duplicateCount = 0;
    let failedMsgs = [];
    let lastKeys = null;
    let lastSummary = null;

    if (status) {
        status.textContent = `⏳ Đang mã hóa và nạp ${keyList.length} Intellavus API key (+${formatUsd(keyList.length * initialBudgetUsd, 5)})...`;
        status.style.color = '#c084fc';
    }

    for (let i = 0; i < keyList.length; i++) {
        const k = keyList[i];
        const keyLabel = label ? (keyList.length > 1 ? `${label} #${i + 1}` : label) : '';
        try {
            const res = await adminV2('/api/v2/admin/keys', {
                method: 'POST',
                body: JSON.stringify({ key: k, provider: 'intellavus', initialBudgetUsd, label: keyLabel })
            });
            addedCount += 1;
            if (Array.isArray(res?.intellavusKeys)) lastKeys = res.intellavusKeys;
            if (res?.intellavusSummary) lastSummary = res.intellavusSummary;
        } catch (error) {
            if (error?.status === 409 || /đã tồn tại/i.test(error?.message || '')) {
                duplicateCount += 1;
            } else {
                failedMsgs.push(error?.message || 'Lỗi không xác định');
            }
        }
    }

    if (addedCount > 0) {
        if (input) input.value = '';
        if (labelInput) labelInput.value = '';
    }

    if (lastKeys) {
        setIntellavusApiKeysState(lastKeys, lastSummary);
    } else {
        await loadEncryptedApiKeys();
    }

    const totalAddedUsd = formatUsd(addedCount * initialBudgetUsd, 5);
    const newPoolTotal = formatUsd(currentIntellavusSummary.totalBudgetUsd || 0, 5);
    if (addedCount > 0 && failedMsgs.length === 0) {
        const dupNote = duplicateCount > 0 ? ` (bỏ qua ${duplicateCount} key trùng)` : '';
        const msg = `✅ Đã thêm ${addedCount} Intellavus key (+${totalAddedUsd}) → Tổng ngân sách: ${newPoolTotal}${dupNote}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } else if (duplicateCount > 0 && addedCount === 0 && failedMsgs.length === 0) {
        const msg = '⚠️ API Key này đã tồn tại trong kho Intellavus (không cộng thêm).';
        if (status) { status.textContent = msg; status.style.color = '#fbbf24'; }
        showAdminToast(msg, 'warning');
    } else {
        const msg = `⚠️ Thêm thành công ${addedCount}, trùng ${duplicateCount}, lỗi ${failedMsgs.length}: ${failedMsgs[0] || ''}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-red)'; }
        showAdminToast(msg, 'error');
    }
}

export async function toggleIntellavusApiKeyStatus(id, isChecked) {
    const status = isChecked ? 'active' : 'disabled';
    const badge = document.getElementById(`intellavusKeyStatusBadge_${id}`);
    if (badge) {
        badge.textContent = 'Đang lưu...';
        badge.style.color = '#c084fc';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=intellavus`, {
            method: 'PATCH',
            body: JSON.stringify({ status, provider: 'intellavus' })
        });
        if (Array.isArray(res?.intellavusKeys)) setIntellavusApiKeysState(res.intellavusKeys, res.intellavusSummary || null);
        else await loadEncryptedApiKeys();
    } catch (err) {
        alert(`Lỗi thay đổi trạng thái Intellavus key: ${err.message}`);
        await loadEncryptedApiKeys();
    }
}

export async function editIntellavusKeyBudget(id) {
    const item = currentIntellavusApiKeys.find(k => k.id === id);
    if (!item) return;
    const curBudget = Number(item.initialBudgetUsd) || 1.0;
    const rawBudget = window.prompt(
        `Điều chỉnh hạn mức ngân sách ($) cho Intellavus key ${item.keyHash}:\n(Mặc định $1.00 free/key; nếu nạp thêm credit hãy nhập tổng ngân sách mới)`,
        String(curBudget)
    );
    if (rawBudget === null) return;
    const parsed = parseFloat(rawBudget);
    if (!Number.isFinite(parsed) || parsed < 0.00001 || parsed > 100000) {
        alert('Vui lòng nhập số tiền hợp lệ từ $0.00001 đến $100,000.');
        return;
    }
    const rawLabel = window.prompt('Nhãn ghi chú cho key này (VD: tên tài khoản, để trống nếu không đổi):', item.label || '');
    const patch = { provider: 'intellavus', initialBudgetUsd: Number(parsed.toFixed(14)) };
    if (rawLabel !== null) patch.label = rawLabel.trim();

    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=intellavus`, {
            method: 'PATCH',
            body: JSON.stringify(patch)
        });
        if (Array.isArray(res?.intellavusKeys)) setIntellavusApiKeysState(res.intellavusKeys, res.intellavusSummary || null);
        else await loadEncryptedApiKeys();
        showAdminToast(`✅ Đã cập nhật hạn mức Intellavus key ${item.keyHash} → ${formatUsd(parsed, 5)}`, 'success');
    } catch (err) {
        showAdminToast(`Lỗi cập nhật key: ${err.message}`, 'error');
    }
}

export async function resetIntellavusKeyBalance(id) {
    const item = currentIntellavusApiKeys.find(k => k.id === id);
    if (!item) return;
    if (!confirm(`Reset số tiền đã tiêu về $0.00000 và mở khóa lại Intellavus key ${item.keyHash} (Hạn mức ${formatUsd(Number(item.initialBudgetUsd) || 1, 5)})?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/cooldown-reset?provider=intellavus`, {
            method: 'POST',
            body: JSON.stringify({ provider: 'intellavus', resetSpent: true })
        });
        await loadEncryptedApiKeys();
        showAdminToast(res.message || '✅ Đã reset số dư Intellavus key!', 'success');
    } catch (err) {
        showAdminToast(`Lỗi reset số dư: ${err.message}`, 'error');
    }
}

export async function testIntellavusApiKey(id, btn) {
    const badge = document.getElementById(`intellavusKeyTestBadge_${id}`);
    if (btn) btn.disabled = true;
    if (badge) {
        badge.textContent = '⏳ Đang ping Intellavus...';
        badge.style.color = '#c084fc';
    }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/test?provider=intellavus`, { method: 'POST' });
        if (badge) {
            if (res.test?.ok) {
                badge.textContent = `✅ OK (${res.test.latencyMs}ms)`;
                badge.style.color = 'var(--neon-green)';
            } else {
                badge.textContent = `❌ ${res.test?.message || 'Lỗi'} (${res.test?.latencyMs || 0}ms)`;
                badge.style.color = 'var(--neon-red)';
            }
        }
        if (res.test?.exhausted) {
            await loadEncryptedApiKeys();
        }
    } catch (err) {
        if (badge) {
            badge.textContent = `❌ ${err.message}`;
            badge.style.color = 'var(--neon-red)';
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

export async function testAllIntellavusApiKeys() {
    const statusEl = document.getElementById('intellavusApiKeysStatus');
    if (statusEl) {
        statusEl.textContent = '⏳ Đang kiểm tra toàn bộ Intellavus API Keys (tình trạng & số dư)...';
        statusEl.style.color = '#c084fc';
    }
    try {
        const res = await adminV2('/api/v2/admin/keys/test-all?provider=intellavus', {
            method: 'POST',
            body: JSON.stringify({ provider: 'intellavus' })
        });
        const results = res.results || [];
        let okCount = 0;
        let exhaustedCount = 0;
        let failCount = 0;
        results.forEach(r => {
            const badge = document.getElementById(`intellavusKeyTestBadge_${r.id}`);
            if (badge) {
                if (r.test?.ok) {
                    badge.textContent = `✅ OK (${r.test.latencyMs}ms)`;
                    badge.style.color = 'var(--neon-green)';
                    okCount++;
                } else if (r.test?.exhausted) {
                    badge.textContent = `💸 Hết tiền (${r.test.latencyMs}ms)`;
                    badge.style.color = '#f87171';
                    exhaustedCount++;
                } else {
                    badge.textContent = `❌ ${r.test?.message || 'Lỗi'} (${r.test?.latencyMs || 0}ms)`;
                    badge.style.color = 'var(--neon-red)';
                    failCount++;
                }
            }
        });
        if (exhaustedCount > 0) await loadEncryptedApiKeys();
        if (statusEl) {
            statusEl.textContent = `Kết quả kiểm tra Intellavus: ${okCount} hoạt động tốt, ${exhaustedCount} hết tiền ($0), ${failCount} lỗi khác.`;
            statusEl.style.color = (exhaustedCount === 0 && failCount === 0) ? 'var(--neon-green)' : '#f59e0b';
        }
    } catch (err) {
        if (statusEl) {
            statusEl.textContent = `Lỗi kiểm tra Intellavus keys: ${err.message}`;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}

export async function revealIntellavusApiKey(id, btnEl) {
    if (!isPanelSuperAdmin()) {
        showAdminToast('Chỉ Super Admin mới có quyền xem key gốc.', 'warning');
        return;
    }
    if (revealedIntellavusKeys.has(id)) {
        revealedIntellavusKeys.delete(id);
        renderIntellavusApiKeysList();
        return;
    }
    const prevText = btnEl?.textContent || '👁️ Xem key';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳...'; }
    try {
        const data = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/reveal?provider=intellavus`);
        revealedIntellavusKeys.set(id, data.key || '');
        renderIntellavusApiKeysList();
    } catch (error) {
        showAdminToast(`Không thể xem key gốc: ${error.message}`, 'error');
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
}

export async function copyRevealedIntellavusApiKey(id) {
    const rawKey = revealedIntellavusKeys.get(id);
    if (!rawKey) return;
    try {
        await navigator.clipboard.writeText(rawKey);
        showAdminToast('Đã copy Intellavus API Key gốc vào clipboard.', 'success');
    } catch (error) {
        showAdminToast(`Không copy được key: ${error.message}`, 'error');
    }
}

export async function deduplicateIntellavusApiKeys() {
    const status = document.getElementById('intellavusApiKeysStatus');
    if (status) { status.textContent = '⏳ Đang rà soát và lọc Intellavus key trùng trên Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        const res = await adminV2('/api/v2/admin/keys/deduplicate?provider=intellavus', {
            method: 'POST',
            body: JSON.stringify({ provider: 'intellavus' })
        });
        revealedIntellavusKeys.clear();
        if (Array.isArray(res?.intellavusKeys)) setIntellavusApiKeysState(res.intellavusKeys, res.intellavusSummary || null);
        else await loadEncryptedApiKeys();
        const msg = res.removedCount > 0
            ? `✅ Đã lọc ${res.totalBefore} Intellavus keys → xóa ${res.removedCount} bản trùng lặp (còn ${res.totalAfter} keys).`
            : `✅ Đã kiểm tra ${res.totalAfter} Intellavus keys — không có key nào bị trùng lặp.`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } catch (error) {
        if (status) { status.textContent = `❌ Lỗi lọc key trùng: ${error.message}`; status.style.color = 'var(--neon-red)'; }
        showAdminToast(`Lỗi lọc key trùng: ${error.message}`, 'error');
    }
}

export async function removeIntellavusApiKey(id) {
    const idx = currentIntellavusApiKeys.findIndex(k => String(k?.id || '') === String(id));
    const item = idx >= 0 ? currentIntellavusApiKeys[idx] : null;
    const labelIdx = idx >= 0 ? `#${idx + 1}` : id;
    const budget = Number(item?.initialBudgetUsd) || 1.0;
    if (!confirm(`Xóa Intellavus API Key ${labelIdx} (-${formatUsd(budget, 5)} khỏi tổng ngân sách)?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=intellavus`, { method: 'DELETE' });
        revealedIntellavusKeys.delete(id);
        if (Array.isArray(res?.intellavusKeys)) {
            setIntellavusApiKeysState(res.intellavusKeys, res.intellavusSummary || null);
        } else {
            await loadEncryptedApiKeys();
        }
        showAdminToast(`Đã xóa Intellavus API Key ${labelIdx}.`, 'success');
    } catch (error) {
        showAdminToast(`Lỗi xóa Intellavus key: ${error.message}`, 'error');
    }
}

export async function syncIntellavusApiKeysManually() {
    const status = document.getElementById('intellavusApiKeysStatus');
    if (status) { status.textContent = '⏳ Đang tải lại danh sách Intellavus keys & số dư từ Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        await loadEncryptedApiKeys();
        const count = currentIntellavusApiKeys.length;
        const total = formatUsd(currentIntellavusSummary.totalBudgetUsd || 0, 5);
        const rem = formatUsd(currentIntellavusSummary.remainingUsd || 0, 5);
        if (status) {
            status.textContent = `✅ Worker đang giữ ${count} Intellavus keys • Tổng ${total} • Còn lại ${rem}.`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 5000);
        }
    } catch (e) {
        if (status) { status.textContent = '❌ Lỗi tải danh sách Intellavus keys: ' + e.message; status.style.color = 'var(--neon-red)'; }
    }
}

export async function syncApiKeysToWorkerManually() {
    const status = document.getElementById('apiKeysStatus');
    if (status) { status.textContent = '⏳ Đang tải lại danh sách key từ Worker...'; status.style.color = 'var(--text-muted)'; }
    try {
        const count = await refreshWorkerKeyBadge();
        await loadEncryptedApiKeys();
        if (status) {
            status.textContent = `✅ Worker đang giữ ${count} key (đã mã hoá).`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
    } catch (e) {
        if (status) { status.textContent = '❌ Lỗi tải danh sách key: ' + e.message; status.style.color = 'var(--neon-red)'; }
    }
}

export async function refreshWorkerKeyBadge() {
    const data = await adminV2('/api/v2/admin/keys');
    const count = (data.keys || []).length;
    updateWorkerKeyBadgeCount(count);
    if (Array.isArray(data.deployKeys)) {
        setDeployApiKeysState(data.deployKeys, data.deploySummary || null);
    }
    if (Array.isArray(data.intellavusKeys)) {
        setIntellavusApiKeysState(data.intellavusKeys, data.intellavusSummary || null);
    }
    if (Array.isArray(data.groqKeys)) {
        setGroqApiKeysState(data.groqKeys);
    }
    if (Array.isArray(data.openrouterKeys)) {
        setOpenRouterApiKeysState(data.openrouterKeys);
    }
    if (Array.isArray(data.beeknoeeKeys)) {
        setBeeknoeeApiKeysState(data.beeknoeeKeys, data.beeknoeeSummary || null);
    }
    if (Array.isArray(data.ifmKeys)) {
        setIfmApiKeysState(data.ifmKeys);
    }
    return count;
}

export async function autoSyncApiKeysToWorkerKV() {
    try { await refreshWorkerKeyBadge(); } catch (e) { console.warn('[Admin] refreshWorkerKeyBadge error:', e); }
}

// =========================================================================
// Unified Parameterized Actions for Groq Cloud, OpenRouter Free & Beeknoee
// =========================================================================

const EXTRA_PROVIDER_UI = {
    groq: {
        provider: 'groq',
        displayName: 'Groq Cloud',
        listId: 'groqApiKeysList',
        statusId: 'groqApiKeysStatus',
        inputId: 'newGroqApiKeyInput',
        labelInputId: 'newGroqKeyLabelInput',
        accentColor: '#fb923c',
        resKeysField: 'groqKeys',
        emptyHtml: '💡 Chưa có Groq Cloud API Key nào. Lấy key miễn phí tại <a href="https://console.groq.com/keys" target="_blank" rel="noopener" style="color:#fb923c;">console.groq.com/keys</a> để dùng Qwen 3.8 27B (Free Tier)!',
        fnPrefix: 'Groq',
        hasVndBudget: false,
        getKeys: () => currentGroqApiKeys,
        applyResponse: res => {
            if (Array.isArray(res?.groqKeys)) setGroqApiKeysState(res.groqKeys);
        }
    },
    openrouter: {
        provider: 'openrouter',
        displayName: 'OpenRouter Free',
        listId: 'openRouterApiKeysList',
        statusId: 'openRouterApiKeysStatus',
        inputId: 'newOpenRouterApiKeyInput',
        labelInputId: 'newOpenRouterKeyLabelInput',
        accentColor: '#38bdf8',
        resKeysField: 'openrouterKeys',
        emptyHtml: '💡 Chưa có OpenRouter API Key nào. Lấy key tại <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener" style="color:#38bdf8;">openrouter.ai/settings/keys</a> để chạy GLM 5.3 &amp; Nvidia Nemotron 3.5 Super VL (:free)!',
        fnPrefix: 'OpenRouter',
        hasVndBudget: false,
        getKeys: () => currentOpenRouterApiKeys,
        applyResponse: res => {
            if (Array.isArray(res?.openrouterKeys)) setOpenRouterApiKeysState(res.openrouterKeys);
        }
    },
    beeknoee: {
        provider: 'beeknoee',
        displayName: 'Beeknoee',
        listId: 'beeknoeeApiKeysList',
        statusId: 'beeknoeeApiKeysStatus',
        inputId: 'newBeeknoeeApiKeyInput',
        budgetInputId: 'newBeeknoeeKeyBudgetInput',
        labelInputId: 'newBeeknoeeKeyLabelInput',
        accentColor: '#fbbf24',
        resKeysField: 'beeknoeeKeys',
        resSummaryField: 'beeknoeeSummary',
        emptyHtml: '💡 Chưa có Beeknoee API Key nào. Nhập key từ <a href="https://platform.beeknoee.com" target="_blank" rel="noopener" style="color:#fbbf24;">beeknoee.com</a> — mỗi tài khoản/key mặc định được cấp <b style="color:#34d399;">+2.000₫</b> miễn phí (DeepSeek V4.1 Flash 1214 miễn phí 0₫)!',
        fnPrefix: 'Beeknoee',
        hasVndBudget: true,
        defaultBudgetVnd: 2000,
        getKeys: () => currentBeeknoeeApiKeys,
        applyResponse: res => {
            if (Array.isArray(res?.beeknoeeKeys)) {
                setBeeknoeeApiKeysState(res.beeknoeeKeys, res.beeknoeeSummary || null);
            }
        }
    },
    ifm: {
        provider: 'ifm',
        displayName: 'IFM',
        listId: 'ifmApiKeysList',
        statusId: 'ifmApiKeysStatus',
        inputId: 'newIfmApiKeyInput',
        labelInputId: 'newIfmKeyLabelInput',
        accentColor: '#34d399',
        resKeysField: 'ifmKeys',
        emptyHtml: '💡 Chưa có IFM API Key nào. Nhập key IFM để chạy K2 Horizon (chỉ xử lý text, giới hạn 30M token/ngày/key).',
        fnPrefix: 'Ifm',
        hasVndBudget: false,
        getKeys: () => currentIfmApiKeys,
        applyResponse: res => {
            if (Array.isArray(res?.ifmKeys)) setIfmApiKeysState(res.ifmKeys);
        }
    }
};

function renderExtraProviderKeysList(providerKey) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const list = document.getElementById(cfg.listId);
    if (!list) return;

    const keys = cfg.getKeys();
    const revealedMap = revealedExtraKeys[providerKey];
    const canReveal = isPanelSuperAdmin();
    if (!canReveal && revealedMap.size > 0) revealedMap.clear();

    if (keys.length === 0) {
        list.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:14px; text-align:center; background:rgba(0,0,0,0.15); border-radius:8px;">${cfg.emptyHtml}</div>`;
        return;
    }

    list.innerHTML = '';
    keys.forEach((key, idx) => {
        const id = key.id || String(idx);
        const keyHash = key.keyHash || '';
        const isActive = key.status !== 'disabled';
        const isExhausted = Boolean(key.exhausted);
        const isRevealed = canReveal && revealedMap.has(id);
        const labelPill = key.label
            ? `<span style="font-size:10px; padding:2px 7px; border-radius:4px; background:rgba(148,163,184,0.14); color:#cbd5e1; border:1px solid rgba(148,163,184,0.28);">${escapeHtml(key.label)}</span>`
            : '';

        let statusHtml;
        if (!isActive) {
            statusHtml = `<span id="${providerKey}KeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(239,68,68,0.15); color:#f87171;">Đã tắt</span>`;
        } else if (isExhausted) {
            statusHtml = `<span id="${providerKey}KeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:700; background:rgba(239,68,68,0.2); color:#fca5a5; border:1px solid rgba(239,68,68,0.35);">💸 Hết tiền (0₫)</span>`;
        } else {
            statusHtml = `<span id="${providerKey}KeyStatusBadge_${escapeHtml(id)}" style="font-size:10px; padding:2px 8px; border-radius:4px; font-weight:600; background:rgba(16,185,129,0.15); color:#34d399;">Đang bật</span>`;
        }

        let budgetHtml = '';
        let extraButtonsHtml = '';
        if (cfg.hasVndBudget) {
            const budgetVnd = Number(key.initialBudgetVnd) || 2000;
            const spentVnd = Number(key.spentVnd) || 0;
            const remainingVnd = isExhausted ? 0 : Math.max(0, budgetVnd - spentVnd);
            const remPct = budgetVnd > 0 ? Math.max(0, Math.min(100, Math.round((remainingVnd / budgetVnd) * 1000) / 10)) : 0;
            const barColor = isExhausted || remPct <= 10 ? '#ef4444' : (remPct <= 35 ? '#f59e0b' : '#10b981');
            budgetHtml = `
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:11px; font-family:'JetBrains Mono',monospace;">
                    <span style="color:${barColor}; font-weight:700;">💰 Còn ${formatVnd(remainingVnd, 2)} / ${formatVnd(budgetVnd, 0)}</span>
                    <div style="width:90px; height:5px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                        <div style="width:${remPct}%; height:100%; background:${barColor}; transition:width 0.3s;"></div>
                    </div>
                    <span style="color:var(--text-muted); font-size:10px;">Đã dùng: ${formatVnd(spentVnd, 2)} (${Number(key.requests || 0).toLocaleString()} lượt)</span>
                </div>`;
            extraButtonsHtml = `
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.3); cursor:pointer;" onclick="AdminAI.editBeeknoeeKeyBudget('${escapeHtml(id)}')" title="Điều chỉnh hạn mức (₫) hoặc nhãn">💵 Sửa ₫</button>
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.3); cursor:pointer;" onclick="AdminAI.resetBeeknoeeKeyBalance('${escapeHtml(id)}')" title="Reset số đã tiêu về 0₫ và mở khóa">🔄 Reset ₫</button>`;
        }

        const div = document.createElement('div');
        div.style.cssText = `display:flex; justify-content:space-between; align-items:center; background:var(--bg-primary); padding:10px 12px; border-radius:8px; border:1px solid ${isExhausted ? 'rgba(239,68,68,0.35)' : 'var(--border)'}; flex-wrap:wrap; gap:10px;`;
        div.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:5px; flex:1; min-width:240px;">
                <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <span style="font-size:12px; color:${cfg.accentColor}; font-weight:800;">#${idx + 1}</span>
                    <span id="${providerKey}KeyLabel_${escapeHtml(id)}" style="font-family:'JetBrains Mono', monospace; font-size:11px; color:${isRevealed ? '#e2e8f0' : 'var(--text-secondary)'}; word-break:break-all;">${escapeHtml(keyHash ? `keyHash:${keyHash}` : (key.fingerprint || id))}</span>
                    ${labelPill}
                    ${statusHtml}
                    <span id="${providerKey}KeyTestBadge_${escapeHtml(id)}" style="font-size:10px; font-family:'JetBrains Mono',monospace;"></span>
                </div>
                ${budgetHtml}
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:4px; cursor:pointer; font-size:11px; color:var(--text-primary); user-select:none;">
                    <input type="checkbox" ${isActive ? 'checked' : ''} onchange="AdminAI.toggle${cfg.fnPrefix}ApiKeyStatus('${escapeHtml(id)}', this.checked)" style="accent-color:var(--neon-green); cursor:pointer;">
                    <span>${isActive ? 'Bật' : 'Tắt'}</span>
                </label>
                ${extraButtonsHtml}
                ${canReveal ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.35); cursor:pointer;" onclick="AdminAI.reveal${cfg.fnPrefix}ApiKey('${escapeHtml(id)}', this)">${isRevealed ? '🙈 Ẩn' : '👁️ Xem key'}</button>` : ''}
                ${isRevealed ? `<button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(34,197,94,0.15); color:#4ade80; border:1px solid rgba(34,197,94,0.35); cursor:pointer;" onclick="AdminAI.copyRevealed${cfg.fnPrefix}ApiKey('${escapeHtml(id)}')">📋 Copy</button>` : ''}
                <button class="btn-admin" style="padding:4px 8px; font-size:11px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); cursor:pointer;" onclick="AdminAI.test${cfg.fnPrefix}ApiKey('${escapeHtml(id)}', this)">⚡ Kiểm tra</button>
                <button class="btn-admin btn-admin-danger" style="padding:4px 8px; font-size:11px; flex-shrink:0;" onclick="AdminAI.remove${cfg.fnPrefix}ApiKey('${escapeHtml(id)}')">🗑️ Xóa</button>
            </div>
        `;
        if (isRevealed) {
            const labelEl = div.querySelector(`#${providerKey}KeyLabel_${CSS.escape(id)}`);
            if (labelEl) labelEl.textContent = revealedMap.get(id) || '';
        }
        list.appendChild(div);
    });

    const secMetrics = document.getElementById('aiSection-metrics');
    if (secMetrics && secMetrics.style.display !== 'none') {
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    }
}

async function addExtraProviderApiKey(providerKey) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const input = document.getElementById(cfg.inputId);
    const labelInput = document.getElementById(cfg.labelInputId);
    const budgetInput = cfg.budgetInputId ? document.getElementById(cfg.budgetInputId) : null;
    const status = document.getElementById(cfg.statusId);

    const rawText = (input?.value || '').trim();
    if (!rawText) {
        alert(`Vui lòng dán ${cfg.displayName} API Key (hỗ trợ dán nhiều key, mỗi dòng 1 key)!`);
        return;
    }
    const label = (labelInput?.value || '').trim();
    let initialBudgetVnd = cfg.defaultBudgetVnd || 2000;
    if (cfg.hasVndBudget) {
        const parsed = parseFloat(budgetInput?.value || String(initialBudgetVnd));
        initialBudgetVnd = (Number.isFinite(parsed) && parsed >= 1) ? Number(parsed.toFixed(6)) : 2000;
    }

    const keyList = rawText.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    if (!keyList.length) return;

    let addedCount = 0;
    let duplicateCount = 0;
    const failedMsgs = [];
    let lastRes = null;

    if (status) {
        const extraNote = cfg.hasVndBudget ? ` (+${formatVnd(keyList.length * initialBudgetVnd, 0)})` : '';
        status.textContent = `⏳ Đang mã hóa và nạp ${keyList.length} ${cfg.displayName} API key${extraNote}...`;
        status.style.color = cfg.accentColor;
    }

    for (let i = 0; i < keyList.length; i++) {
        const k = keyList[i];
        const keyLabel = label ? (keyList.length > 1 ? `${label} #${i + 1}` : label) : '';
        try {
            const payload = { key: k, provider: providerKey, label: keyLabel };
            if (cfg.hasVndBudget) payload.initialBudgetVnd = initialBudgetVnd;
            const res = await adminV2('/api/v2/admin/keys', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            addedCount += 1;
            lastRes = res;
        } catch (error) {
            if (error?.status === 409 || /đã tồn tại/i.test(error?.message || '')) {
                duplicateCount += 1;
            } else {
                failedMsgs.push(error?.message || 'Lỗi không xác định');
            }
        }
    }

    if (addedCount > 0) {
        if (input) input.value = '';
        if (labelInput) labelInput.value = '';
    }
    if (lastRes) cfg.applyResponse(lastRes);
    else await loadEncryptedApiKeys();

    if (addedCount > 0 && failedMsgs.length === 0) {
        const dupNote = duplicateCount > 0 ? ` (bỏ qua ${duplicateCount} key trùng)` : '';
        const budgetMsg = cfg.hasVndBudget ? ` (+${formatVnd(addedCount * initialBudgetVnd, 0)})` : '';
        const msg = `✅ Đã thêm ${addedCount} ${cfg.displayName} key${budgetMsg}${dupNote}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } else if (duplicateCount > 0 && addedCount === 0 && failedMsgs.length === 0) {
        const msg = `⚠️ API Key này đã tồn tại trong kho ${cfg.displayName} (không cộng thêm).`;
        if (status) { status.textContent = msg; status.style.color = '#fbbf24'; }
        showAdminToast(msg, 'warning');
    } else {
        const msg = `⚠️ Thêm thành công ${addedCount}, trùng ${duplicateCount}, lỗi ${failedMsgs.length}: ${failedMsgs[0] || ''}`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-red)'; }
        showAdminToast(msg, 'error');
    }
}

async function toggleExtraProviderApiKeyStatus(providerKey, id, isChecked) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const status = isChecked ? 'active' : 'disabled';
    const badge = document.getElementById(`${providerKey}KeyStatusBadge_${id}`);
    if (badge) { badge.textContent = 'Đang lưu...'; badge.style.color = '#38bdf8'; }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=${providerKey}`, {
            method: 'PATCH',
            body: JSON.stringify({ status, provider: providerKey })
        });
        cfg.applyResponse(res);
        if (!res?.[cfg.resKeysField]) await loadEncryptedApiKeys();
    } catch (err) {
        alert(`Lỗi thay đổi trạng thái ${cfg.displayName} key: ${err.message}`);
        await loadEncryptedApiKeys();
    }
}

async function testExtraProviderApiKey(providerKey, id, btn) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const badge = document.getElementById(`${providerKey}KeyTestBadge_${id}`);
    if (btn) btn.disabled = true;
    if (badge) { badge.textContent = `⏳ Đang ping ${cfg.displayName}...`; badge.style.color = '#38bdf8'; }
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/test?provider=${providerKey}`, { method: 'POST' });
        if (badge) {
            if (res.test?.ok) {
                badge.textContent = `✅ OK (${res.test.latencyMs}ms)`;
                badge.style.color = 'var(--neon-green)';
            } else {
                badge.textContent = `❌ ${res.test?.message || 'Lỗi'} (${res.test?.latencyMs || 0}ms)`;
                badge.style.color = 'var(--neon-red)';
            }
        }
        if (res.test?.exhausted) await loadEncryptedApiKeys();
    } catch (err) {
        if (badge) { badge.textContent = `❌ ${err.message}`; badge.style.color = 'var(--neon-red)'; }
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function testAllExtraProviderApiKeys(providerKey) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const statusEl = document.getElementById(cfg.statusId);
    if (statusEl) { statusEl.textContent = `⏳ Đang kiểm tra toàn bộ ${cfg.displayName} API Keys...`; statusEl.style.color = '#38bdf8'; }
    try {
        const res = await adminV2(`/api/v2/admin/keys/test-all?provider=${providerKey}`, {
            method: 'POST',
            body: JSON.stringify({ provider: providerKey })
        });
        const results = res.results || [];
        let okCount = 0; let exhaustedCount = 0; let failCount = 0;
        results.forEach(r => {
            const badge = document.getElementById(`${providerKey}KeyTestBadge_${r.id}`);
            if (badge) {
                if (r.test?.ok) {
                    badge.textContent = `✅ OK (${r.test.latencyMs}ms)`; badge.style.color = 'var(--neon-green)'; okCount++;
                } else if (r.test?.exhausted) {
                    badge.textContent = `💸 Hết tiền (${r.test.latencyMs}ms)`; badge.style.color = '#f87171'; exhaustedCount++;
                } else {
                    badge.textContent = `❌ ${r.test?.message || 'Lỗi'} (${r.test?.latencyMs || 0}ms)`; badge.style.color = 'var(--neon-red)'; failCount++;
                }
            }
        });
        if (exhaustedCount > 0) await loadEncryptedApiKeys();
        if (statusEl) {
            statusEl.textContent = `Kết quả kiểm tra ${cfg.displayName}: ${okCount} hoạt động tốt, ${exhaustedCount} hết tiền, ${failCount} lỗi khác.`;
            statusEl.style.color = (exhaustedCount === 0 && failCount === 0) ? 'var(--neon-green)' : '#f59e0b';
        }
    } catch (err) {
        if (statusEl) { statusEl.textContent = `Lỗi kiểm tra ${cfg.displayName} keys: ${err.message}`; statusEl.style.color = 'var(--neon-red)'; }
    }
}

async function revealExtraProviderApiKey(providerKey, id, btnEl) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const revealedMap = revealedExtraKeys[providerKey];
    if (!isPanelSuperAdmin()) {
        showAdminToast('Chỉ Super Admin mới có quyền xem key gốc.', 'warning');
        return;
    }
    if (revealedMap.has(id)) {
        revealedMap.delete(id);
        renderExtraProviderKeysList(providerKey);
        return;
    }
    const prevText = btnEl?.textContent || '👁️ Xem key';
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳...'; }
    try {
        const data = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/reveal?provider=${providerKey}`);
        revealedMap.set(id, data.key || '');
        renderExtraProviderKeysList(providerKey);
    } catch (error) {
        showAdminToast(`Không thể xem key gốc: ${error.message}`, 'error');
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText; }
    }
}

async function copyRevealedExtraProviderApiKey(providerKey, id) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const rawKey = revealedExtraKeys[providerKey].get(id);
    if (!rawKey) return;
    try {
        await navigator.clipboard.writeText(rawKey);
        showAdminToast(`Đã copy ${cfg.displayName} API Key gốc vào clipboard.`, 'success');
    } catch (error) {
        showAdminToast(`Không copy được key: ${error.message}`, 'error');
    }
}

async function deduplicateExtraProviderApiKeys(providerKey) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const status = document.getElementById(cfg.statusId);
    if (status) { status.textContent = `⏳ Đang lọc ${cfg.displayName} key trùng trên Worker...`; status.style.color = 'var(--text-muted)'; }
    try {
        const res = await adminV2(`/api/v2/admin/keys/deduplicate?provider=${providerKey}`, {
            method: 'POST',
            body: JSON.stringify({ provider: providerKey })
        });
        revealedExtraKeys[providerKey].clear();
        cfg.applyResponse(res);
        if (!res?.[cfg.resKeysField]) await loadEncryptedApiKeys();
        const msg = res.removedCount > 0
            ? `✅ Đã lọc ${res.totalBefore} ${cfg.displayName} keys → xóa ${res.removedCount} bản trùng (còn ${res.totalAfter} keys).`
            : `✅ Đã kiểm tra ${res.totalAfter} ${cfg.displayName} keys — không có key nào trùng lặp.`;
        if (status) { status.textContent = msg; status.style.color = 'var(--neon-green)'; }
        showAdminToast(msg, 'success');
    } catch (error) {
        if (status) { status.textContent = `❌ Lỗi lọc key trùng: ${error.message}`; status.style.color = 'var(--neon-red)'; }
        showAdminToast(`Lỗi lọc key trùng: ${error.message}`, 'error');
    }
}

async function removeExtraProviderApiKey(providerKey, id) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const keys = cfg.getKeys();
    const idx = keys.findIndex(k => String(k?.id || '') === String(id));
    const labelIdx = idx >= 0 ? `#${idx + 1}` : id;
    if (!confirm(`Xóa ${cfg.displayName} API Key ${labelIdx}?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=${providerKey}`, { method: 'DELETE' });
        revealedExtraKeys[providerKey].delete(id);
        cfg.applyResponse(res);
        if (!res?.[cfg.resKeysField]) await loadEncryptedApiKeys();
        showAdminToast(`Đã xóa ${cfg.displayName} API Key ${labelIdx}.`, 'success');
    } catch (error) {
        showAdminToast(`Lỗi xóa ${cfg.displayName} key: ${error.message}`, 'error');
    }
}

async function syncExtraProviderApiKeysManually(providerKey) {
    const cfg = EXTRA_PROVIDER_UI[providerKey];
    const status = document.getElementById(cfg.statusId);
    if (status) { status.textContent = `⏳ Đang tải lại danh sách ${cfg.displayName} keys từ Worker...`; status.style.color = 'var(--text-muted)'; }
    try {
        await loadEncryptedApiKeys();
        const count = cfg.getKeys().length;
        if (status) {
            const extra = cfg.hasVndBudget
                ? ` • Tổng ${formatVnd(currentBeeknoeeSummary.totalBudgetVnd || 0, 0)} • Còn lại ${formatVnd(currentBeeknoeeSummary.remainingVnd || 0, 2)}`
                : '';
            status.textContent = `✅ Worker đang giữ ${count} ${cfg.displayName} keys${extra}.`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 5000);
        }
    } catch (e) {
        if (status) { status.textContent = `❌ Lỗi tải ${cfg.displayName} keys: ` + e.message; status.style.color = 'var(--neon-red)'; }
    }
}

export async function editBeeknoeeKeyBudget(id) {
    const item = currentBeeknoeeApiKeys.find(k => k.id === id);
    if (!item) return;
    const curBudget = Number(item.initialBudgetVnd) || 2000;
    const rawBudget = window.prompt(
        `Điều chỉnh hạn mức ngân sách (₫ VND) cho Beeknoee key ${item.keyHash}:\n(Mặc định 2.000₫/tài khoản)`,
        String(curBudget)
    );
    if (rawBudget === null) return;
    const parsed = parseFloat(rawBudget);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1000000000) {
        alert('Vui lòng nhập số tiền hợp lệ từ 1₫ đến 1.000.000.000₫.');
        return;
    }
    const rawLabel = window.prompt('Nhãn ghi chú cho key này (VD: tên tài khoản, để trống nếu không đổi):', item.label || '');
    const patch = { provider: 'beeknoee', initialBudgetVnd: Number(parsed.toFixed(6)) };
    if (rawLabel !== null) patch.label = rawLabel.trim();
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}?provider=beeknoee`, {
            method: 'PATCH',
            body: JSON.stringify(patch)
        });
        if (Array.isArray(res?.beeknoeeKeys)) setBeeknoeeApiKeysState(res.beeknoeeKeys, res.beeknoeeSummary || null);
        else await loadEncryptedApiKeys();
        showAdminToast(`✅ Đã cập nhật hạn mức Beeknoee key ${item.keyHash} → ${formatVnd(parsed, 0)}`, 'success');
    } catch (err) {
        showAdminToast(`Lỗi cập nhật key: ${err.message}`, 'error');
    }
}

export async function resetBeeknoeeKeyBalance(id) {
    const item = currentBeeknoeeApiKeys.find(k => k.id === id);
    if (!item) return;
    if (!confirm(`Reset số tiền đã tiêu về 0₫ và mở khóa lại Beeknoee key ${item.keyHash} (Hạn mức ${formatVnd(Number(item.initialBudgetVnd) || 2000, 0)})?`)) return;
    try {
        const res = await adminV2(`/api/v2/admin/keys/${encodeURIComponent(id)}/cooldown-reset?provider=beeknoee`, {
            method: 'POST',
            body: JSON.stringify({ provider: 'beeknoee', resetSpent: true })
        });
        await loadEncryptedApiKeys();
        showAdminToast(res.message || '✅ Đã reset số dư Beeknoee key!', 'success');
    } catch (err) {
        showAdminToast(`Lỗi reset số dư: ${err.message}`, 'error');
    }
}

export function renderGroqApiKeysList() { renderExtraProviderKeysList('groq'); }
export const addGroqApiKey = () => addExtraProviderApiKey('groq');
export const toggleGroqApiKeyStatus = (id, chk) => toggleExtraProviderApiKeyStatus('groq', id, chk);
export const testGroqApiKey = (id, btn) => testExtraProviderApiKey('groq', id, btn);
export const testAllGroqApiKeys = () => testAllExtraProviderApiKeys('groq');
export const revealGroqApiKey = (id, btn) => revealExtraProviderApiKey('groq', id, btn);
export const copyRevealedGroqApiKey = id => copyRevealedExtraProviderApiKey('groq', id);
export const deduplicateGroqApiKeys = () => deduplicateExtraProviderApiKeys('groq');
export const removeGroqApiKey = id => removeExtraProviderApiKey('groq', id);
export const syncGroqApiKeysManually = () => syncExtraProviderApiKeysManually('groq');

export function renderOpenRouterApiKeysList() { renderExtraProviderKeysList('openrouter'); }
export const addOpenRouterApiKey = () => addExtraProviderApiKey('openrouter');
export const toggleOpenRouterApiKeyStatus = (id, chk) => toggleExtraProviderApiKeyStatus('openrouter', id, chk);
export const testOpenRouterApiKey = (id, btn) => testExtraProviderApiKey('openrouter', id, btn);
export const testAllOpenRouterApiKeys = () => testAllExtraProviderApiKeys('openrouter');
export const revealOpenRouterApiKey = (id, btn) => revealExtraProviderApiKey('openrouter', id, btn);
export const copyRevealedOpenRouterApiKey = id => copyRevealedExtraProviderApiKey('openrouter', id);
export const deduplicateOpenRouterApiKeys = () => deduplicateExtraProviderApiKeys('openrouter');
export const removeOpenRouterApiKey = id => removeExtraProviderApiKey('openrouter', id);
export const syncOpenRouterApiKeysManually = () => syncExtraProviderApiKeysManually('openrouter');

export function renderBeeknoeeApiKeysList() { renderExtraProviderKeysList('beeknoee'); }
export const addBeeknoeeApiKey = () => addExtraProviderApiKey('beeknoee');
export const toggleBeeknoeeApiKeyStatus = (id, chk) => toggleExtraProviderApiKeyStatus('beeknoee', id, chk);
export const testBeeknoeeApiKey = (id, btn) => testExtraProviderApiKey('beeknoee', id, btn);
export const testAllBeeknoeeApiKeys = () => testAllExtraProviderApiKeys('beeknoee');
export const revealBeeknoeeApiKey = (id, btn) => revealExtraProviderApiKey('beeknoee', id, btn);
export const copyRevealedBeeknoeeApiKey = id => copyRevealedExtraProviderApiKey('beeknoee', id);
export const deduplicateBeeknoeeApiKeys = () => deduplicateExtraProviderApiKeys('beeknoee');
export const removeBeeknoeeApiKey = id => removeExtraProviderApiKey('beeknoee', id);
export const syncBeeknoeeApiKeysManually = () => syncExtraProviderApiKeysManually('beeknoee');

export function renderIfmApiKeysList() { renderExtraProviderKeysList('ifm'); }
export const addIfmApiKey = () => addExtraProviderApiKey('ifm');
export const toggleIfmApiKeyStatus = (id, chk) => toggleExtraProviderApiKeyStatus('ifm', id, chk);
export const testIfmApiKey = (id, btn) => testExtraProviderApiKey('ifm', id, btn);
export const testAllIfmApiKeys = () => testAllExtraProviderApiKeys('ifm');
export const revealIfmApiKey = (id, btn) => revealExtraProviderApiKey('ifm', id, btn);
export const copyRevealedIfmApiKey = id => copyRevealedExtraProviderApiKey('ifm', id);
export const deduplicateIfmApiKeys = () => deduplicateExtraProviderApiKeys('ifm');
export const removeIfmApiKey = id => removeExtraProviderApiKey('ifm', id);
export const syncIfmApiKeysManually = () => syncExtraProviderApiKeysManually('ifm');
