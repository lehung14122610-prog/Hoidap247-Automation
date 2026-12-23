import { adminV2, escapeHtml, showAdminToast } from './bridge.mjs';
// ============ MỤC 5: LỊCH SỬ GỌI AI CHI TIẾT & THỐNG KÊ TOKEN THEO NGÀY ============
let _cachedAiCalls = [];
let _cachedTokenHistory = null;

function formatTokenCount(n) {
    const val = Math.max(0, Math.round(Number(n) || 0));
    return val.toLocaleString('en-US');
}

function updateTodayTokenSummaryUI(todayDate, todayTokens) {
    if (!todayTokens || typeof todayTokens !== 'object') return;
    const inVal = Math.max(0, Number(todayTokens.input) || 0);
    const outVal = Math.max(0, Number(todayTokens.output) || 0);
    const thVal = Math.max(0, Number(todayTokens.thoughts) || 0);
    const totVal = Math.max(0, Number(todayTokens.total) || (inVal + outVal));

    const elIn = document.getElementById('aiCallStatTokenIn');
    const elOut = document.getElementById('aiCallStatTokenOut');
    const elTh = document.getElementById('aiCallStatTokenThoughts');
    const elTot = document.getElementById('aiCallStatTokenTotal');
    const elDate = document.getElementById('aiCallStatTokenDate');

    if (elIn) elIn.textContent = formatTokenCount(inVal);
    if (elOut) elOut.textContent = formatTokenCount(outVal);
    if (elTh) elTh.textContent = thVal > 0 ? `Gồm Thinking: ${formatTokenCount(thVal)}` : 'Server output tokens';
    if (elTot) elTot.textContent = formatTokenCount(totVal);
    if (elDate && todayDate) elDate.textContent = `Ngày PT: ${todayDate}`;
}

function handleRealtimeAiCallSSE(entry) {
    if (!entry) return;
    _cachedAiCalls.unshift(entry);
    if (_cachedAiCalls.length > 500) _cachedAiCalls = _cachedAiCalls.slice(0, 500);

    if (entry.todayTokens) {
        updateTodayTokenSummaryUI(entry.todayDate || '', entry.todayTokens);
        if (_cachedTokenHistory && Array.isArray(_cachedTokenHistory.days)) {
            const targetDate = entry.todayDate || _cachedTokenHistory.today;
            if (targetDate) {
                const updatedDay = { date: targetDate, ...entry.todayTokens, updatedAt: new Date().toISOString() };
                const idx = _cachedTokenHistory.days.findIndex(d => d.date === targetDate);
                if (idx >= 0) {
                    _cachedTokenHistory.days[idx] = updatedDay;
                } else {
                    _cachedTokenHistory.days.unshift(updatedDay);
                }
                _cachedTokenHistory.today = targetDate;
                _cachedTokenHistory.todayTokens = entry.todayTokens;
            }
        }
    }

    const secHistory = document.getElementById('aiSection-history');
    if (secHistory && secHistory.style.display !== 'none') {
        renderAiCallsTableFromCache();
        if (entry.todayTokens && _cachedTokenHistory) {
            renderTokenHistoryTable(_cachedTokenHistory);
        }
    }
}

async function loadAiCallsHistory(force = false) {
    const tbody = document.getElementById('aiCallsTableBody');
    if (!tbody) return;
    if (force || _cachedAiCalls.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--text-muted); padding: 30px;"><div class="ext-spinner" style="display:inline-block; margin-right: 8px;"></div> Đang tải lịch sử cuộc gọi AI từ Cloudflare Worker...</td></tr>`;
    }
    try {
        const [data] = await Promise.all([
            adminV2('/api/v2/admin/ai-calls?limit=200'),
            loadTokenHistory(force).catch(() => null)
        ]);
        _cachedAiCalls = Array.isArray(data?.calls) ? data.calls : [];
        if (data?.todayTokens) {
            updateTodayTokenSummaryUI(data.todayDate || '', data.todayTokens);
        }
        renderAiCallsTableFromCache();
    } catch (e) {
        console.error('[AI Calls History Error]', e);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--neon-red); padding: 30px;">❌ Không tải được lịch sử cuộc gọi AI: ${escapeHtml(e.message)}</td></tr>`;
        }
    }
}

async function loadTokenHistory(force = false) {
    const tbody = document.getElementById('aiTokenHistoryTableBody');
    const summaryEl = document.getElementById('aiTokenAllTimeSummary');
    if (!tbody && !summaryEl) return null;

    if (force && tbody) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 24px;"><div class="ext-spinner" style="display:inline-block; margin-right: 8px;"></div> Đang tải lịch sử token theo ngày...</td></tr>`;
    }

    const daysParam = Math.min(365, Math.max(7, parseInt(document.getElementById('tokenHistoryDaysFilter')?.value || '90', 10) || 90));
    try {
        const res = await adminV2(`/api/v2/admin/token-history?days=${daysParam}`);
        _cachedTokenHistory = res;
        if (res?.todayTokens) {
            updateTodayTokenSummaryUI(res.today || '', res.todayTokens);
        }
        renderTokenHistoryTable(res);
        return res;
    } catch (e) {
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--neon-red); padding: 24px;">❌ Không tải được lịch sử token: ${escapeHtml(e.message)}</td></tr>`;
        }
        return null;
    }
}

function renderTokenHistoryTable(data) {
    const tbody = document.getElementById('aiTokenHistoryTableBody');
    const summaryEl = document.getElementById('aiTokenAllTimeSummary');
    const days = Array.isArray(data?.days) ? data.days : [];
    const today = data?.today || '';

    const recomputedTotals = days.reduce((acc, d) => {
        acc.input += Number(d.input) || 0;
        acc.output += Number(d.output) || 0;
        acc.thoughts += Number(d.thoughts) || 0;
        acc.total += Number(d.total) || 0;
        acc.costUsd += Number(d.costUsd) || 0;
        acc.costVnd += Number(d.costVnd) || 0;
        acc.callsWithTokens += Number(d.callsWithTokens) || 0;
        return acc;
    }, { input: 0, output: 0, thoughts: 0, total: 0, costUsd: 0, costVnd: 0, callsWithTokens: 0 });

    if (summaryEl) {
        summaryEl.innerHTML = `
            <span style="font-weight:700; color:#f8fafc;">📅 Lưu trữ: <span style="color:#34d399;">${days.length}</span> ngày (${formatTokenCount(recomputedTotals.callsWithTokens)} lượt)</span>
            <span style="color:#38bdf8; font-family:'JetBrains Mono',monospace;">📥 Tổng In: <b>${formatTokenCount(recomputedTotals.input)}</b></span>
            <span style="color:#a78bfa; font-family:'JetBrains Mono',monospace;">📤 Tổng Out: <b>${formatTokenCount(recomputedTotals.output)}</b>${recomputedTotals.thoughts > 0 ? ` <span style="color:#94a3b8;">(Thinking: ${formatTokenCount(recomputedTotals.thoughts)})</span>` : ''}</span>
            <span style="color:#34d399; font-family:'JetBrains Mono',monospace;">🧮 Tổng Cộng: <b>${formatTokenCount(recomputedTotals.total)}</b></span>
            ${recomputedTotals.costUsd > 0 ? `<span style="color:#fbbf24; font-family:'JetBrains Mono',monospace;">💵 Chi phí ($): <b>$${recomputedTotals.costUsd.toFixed(5)}</b></span>` : ''}
            ${recomputedTotals.costVnd > 0 ? `<span style="color:#fde68a; font-family:'JetBrains Mono',monospace;">🐝 Beeknoee: <b>${Math.round(recomputedTotals.costVnd).toLocaleString('vi-VN')}₫</b></span>` : ''}
        `;
    }

    if (!tbody) return;
    if (days.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 28px;">Chưa có dữ liệu token nào được ghi nhận từ server.</td></tr>`;
        return;
    }

    const taskNames = {
        solve: 'Autopilot',
        attendance: 'Điểm danh',
        geometry: 'Vẽ hình',
        rewriteTerms: 'Soạn ĐK',
        aiLab: 'Labs AI',
        autoRouter: 'Router'
    };

    tbody.innerHTML = days.map(d => {
        const isToday = today && d.date === today;
        const dateBadge = isToday
            ? `<span style="font-weight:800; color:#34d399; font-family:'JetBrains Mono',monospace;">${escapeHtml(d.date)}</span> <span style="font-size:10px; background:rgba(16,185,129,0.2); color:#34d399; border:1px solid rgba(16,185,129,0.4); padding:1px 6px; border-radius:4px; font-weight:700;">Hôm nay</span>`
            : `<span style="font-weight:600; color:#e2e8f0; font-family:'JetBrains Mono',monospace;">${escapeHtml(d.date)}</span>`;

        const outDetail = Number(d.thoughts) > 0
            ? `<div style="font-size:10px; color:var(--text-muted);">Thinking: ${formatTokenCount(d.thoughts)}</div>`
            : '';

        const modelPills = Object.entries(d.byModel || {})
            .sort((a, b) => ((b[1]?.total || 0) - (a[1]?.total || 0)))
            .map(([mId, mStat]) => {
                const mTot = formatTokenCount(mStat?.total || ((mStat?.input || 0) + (mStat?.output || 0)));
                const mIn = formatTokenCount(mStat?.input || 0);
                const mOut = formatTokenCount(mStat?.output || 0);
                return `<span title="In: ${mIn} • Out: ${mOut} • ${mStat?.calls || 0} lượt" style="display:inline-flex; align-items:center; gap:4px; background:rgba(56,189,248,0.1); border:1px solid rgba(56,189,248,0.25); color:#bae6fd; padding:2px 7px; border-radius:5px; font-size:10.5px; font-family:'JetBrains Mono',monospace; margin:2px 4px 2px 0;"><b>${escapeHtml(mId)}</b>: ${mTot} <span style="opacity:0.7;">(${mIn}/${mOut})</span></span>`;
            }).join('');

        const taskPills = Object.entries(d.byTask || {})
            .sort((a, b) => ((b[1]?.total || 0) - (a[1]?.total || 0)))
            .map(([tId, tStat]) => {
                const label = taskNames[tId] || tId;
                return `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.28); color:#ddd6fe; padding:1px 6px; border-radius:4px; font-size:10px; margin:2px 4px 2px 0;">${escapeHtml(label)}: ${formatTokenCount(tStat?.total || 0)}</span>`;
            }).join('');

        const breakdownHtml = (modelPills || taskPills)
            ? `<div style="display:flex; flex-direction:column; gap:2px;"><div>${modelPills}</div><div>${taskPills}</div></div>`
            : `<span style="color:var(--text-muted); font-size:11px;">Chưa có chi tiết</span>`;

        return `<tr style="${isToday ? 'background:rgba(16,185,129,0.05);' : ''}">
            <td>${dateBadge}</td>
            <td style="text-align:center; font-family:'JetBrains Mono',monospace; color:var(--text-secondary);">${formatTokenCount(d.callsWithTokens || 0)}</td>
            <td style="text-align:right; font-family:'JetBrains Mono',monospace; font-weight:700; color:#38bdf8;">${formatTokenCount(d.input || 0)}</td>
            <td style="text-align:right; font-family:'JetBrains Mono',monospace; font-weight:700; color:#a78bfa;">${formatTokenCount(d.output || 0)}${outDetail}</td>
            <td style="text-align:right; font-family:'JetBrains Mono',monospace; font-weight:800; color:#34d399;">${formatTokenCount(d.total || 0)}</td>
            <td>${breakdownHtml}</td>
        </tr>`;
    }).join('');
}

function renderAiCallsTableFromCache() {
    const tbody = document.getElementById('aiCallsTableBody');
    if (!tbody) return;

    const taskFilter = document.getElementById('aiCallFilterTask')?.value || '';
    const modelFilter = document.getElementById('aiCallFilterModel')?.value || '';
    const statusFilter = document.getElementById('aiCallFilterStatus')?.value || '';

    let filtered = _cachedAiCalls || [];
    if (taskFilter) filtered = filtered.filter(c => c.task === taskFilter);
    if (modelFilter) filtered = filtered.filter(c => String(c.model || '').toLowerCase().includes(modelFilter.toLowerCase()));
    if (statusFilter) {
        if (statusFilter === 'success') filtered = filtered.filter(c => c.status === 'success' && !c.speculativeRaceWon && !c.timeoutFallbackUsed && !c.usedFallback);
        else if (statusFilter === 'hedged') filtered = filtered.filter(c => c.speculativeRaceWon === true || c.timeoutFallbackUsed === true || c.usedFallback === true);
        else if (statusFilter === 'error') filtered = filtered.filter(c => c.status !== 'success');
    }

    // Thống kê
    const total = _cachedAiCalls.length;
    const successCount = _cachedAiCalls.filter(c => c.status === 'success').length;
    const hedgedCount = _cachedAiCalls.filter(c => c.speculativeRaceWon === true || c.timeoutFallbackUsed === true || c.usedFallback === true).length;
    const successRate = total > 0 ? ((successCount / total) * 100).toFixed(1) + '%' : '100%';
    const totalElapsed = _cachedAiCalls.reduce((sum, c) => sum + (Number(c.elapsedMs) || 0), 0);
    const avgSec = total > 0 ? (totalElapsed / total / 1000).toFixed(1) + 's' : '0s';

    const elTotal = document.getElementById('aiCallStatTotal');
    const elSuccess = document.getElementById('aiCallStatSuccess');
    const elHedged = document.getElementById('aiCallStatHedged');
    const elAvg = document.getElementById('aiCallStatAvgTime');
    const elCounter = document.getElementById('aiCallsCounterText');

    if (elTotal) elTotal.textContent = total;
    if (elSuccess) elSuccess.textContent = successRate;
    if (elHedged) elHedged.textContent = `${hedgedCount} lượt`;
    if (elAvg) elAvg.textContent = avgSec;
    if (elCounter) elCounter.textContent = `Đang hiển thị ${filtered.length} / ${total} cuộc gọi`;

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--text-muted); padding: 36px;">Chưa có dữ liệu cuộc gọi AI nào phù hợp với bộ lọc.</td></tr>`;
        return;
    }

    const badgeBase = 'display:inline-flex; align-items:center; gap:5px; white-space:nowrap; padding:4px 10px; border-radius:6px; font-weight:700; font-size:11.5px; line-height:1.2;';
    const taskBadges = {
        solve: `<span style="${badgeBase} background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3);">🎯 Autopilot</span>`,
        attendance: `<span style="${badgeBase} background:rgba(251,146,60,0.15); color:#fb923c; border:1px solid rgba(251,146,60,0.3);">📅 Điểm danh</span>`,
        geometry: `<span style="${badgeBase} background:rgba(236,72,153,0.15); color:#ec4899; border:1px solid rgba(236,72,153,0.3);">📐 Vẽ hình SGK</span>`,
        rewriteTerms: `<span style="${badgeBase} background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3);">📝 Soạn Đ.Khoản</span>`,
        aiLab: `<span style="${badgeBase} background:rgba(168,85,247,0.16); color:#c084fc; border:1px solid rgba(168,85,247,0.35);">🧪 Labs AI</span>`
    };

    const tierBadges = {
        SuperAdmin: '<span style="color:#ef4444; font-weight:800; font-size:10px;">★ SuperAdmin</span>',
        Admin: '<span style="color:#f59e0b; font-weight:700; font-size:10px;">Admin</span>',
        CTV: '<span style="color:#a855f7; font-weight:700; font-size:10px;">CTV</span>',
        Pro: '<span style="color:#38bdf8; font-weight:700; font-size:10px;">💎 PRO</span>',
        Free: '<span style="color:var(--text-muted); font-size:10px;">Free</span>'
    };

    tbody.innerHTML = filtered.map(c => {
        const d = new Date(c.timestamp || Date.now());
        const timeStr = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')} <span style="opacity:0.6; font-size:10.5px;">${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}</span>`;
        const taskBadge = taskBadges[c.task] || `<span class="badge">${escapeHtml(c.task || 'Khác')}</span>`;
        const tierBadge = tierBadges[c.userTier] || '';
        const userHtml = `<div style="display:flex; flex-direction:column; gap:2px;"><span style="font-weight:600; color:var(--text-primary); font-size:11.5px;" title="${escapeHtml(c.uid || '')}">${escapeHtml(c.email || c.uid || 'Ẩn danh')}</span><div>${tierBadge}</div></div>`;

        const pKey = c.provider || (String(c.model || '').includes('/') ? 'deploy' : 'gemini');
        const pBadgeMap = {
            groq: { color: '#fb923c', bg: 'rgba(249,115,22,0.18)', bd: 'rgba(249,115,22,0.38)', label: '⚡ Groq' },
            openrouter: { color: '#38bdf8', bg: 'rgba(56,189,248,0.18)', bd: 'rgba(56,189,248,0.38)', label: '🌀 OpenRouter' },
            beeknoee: { color: '#fbbf24', bg: 'rgba(245,158,11,0.18)', bd: 'rgba(245,158,11,0.38)', label: '🐝 Beeknoee' },
            ifm: { color: '#34d399', bg: 'rgba(16,185,129,0.18)', bd: 'rgba(16,185,129,0.38)', label: '🛰️ IFM' },
            intellavus: { color: '#c084fc', bg: 'rgba(168,85,247,0.18)', bd: 'rgba(168,85,247,0.38)', label: '🌌 Intellavus' },
            deploy: { color: '#22d3ee', bg: 'rgba(6,182,212,0.18)', bd: 'rgba(6,182,212,0.35)', label: '🚀 Deploy' }
        };
        const pBadge = pBadgeMap[pBadgeMap[pKey] ? pKey : ''] || null;
        const modelColor = pBadge ? pBadge.color : '#cbd5e1';
        let modelHtml = `<span style="font-family:'JetBrains Mono',monospace; font-weight:700; color:${modelColor};">${escapeHtml(c.model || 'n/a')}</span>`;
        if (pBadge) {
            modelHtml += ` <span style="font-size:9.5px; padding:1px 5px; border-radius:3px; background:${pBadge.bg}; color:${pBadge.color}; border:1px solid ${pBadge.bd}; font-weight:700;">${pBadge.label}</span>`;
        }
        if (c.thinkingLevel && c.thinkingLevel !== 'standard') {
            modelHtml += ` <span style="font-size:10px; padding:1px 5px; border-radius:3px; background:rgba(255,255,255,0.08); color:#94a3b8;">${escapeHtml(c.thinkingLevel)}</span>`;
        }
        if (c.speculativeRaceWon) {
            modelHtml += `<div style="margin-top:3px;"><span style="font-size:10px; background:rgba(251,146,60,0.2); color:#fb923c; border:1px solid rgba(251,146,60,0.4); padding:1px 6px; border-radius:4px; font-weight:700;">⚡ Hedged Fallback Race</span></div>`;
        } else if (c.timeoutFallbackUsed) {
            modelHtml += `<div style="margin-top:3px;"><span style="font-size:10px; background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid rgba(245,158,11,0.35); padding:1px 6px; border-radius:4px; font-weight:700;">⏱️ Dự phòng Quá Giờ (Timeout)</span></div>`;
        } else if (c.usedFallback) {
            modelHtml += `<div style="margin-top:3px;"><span style="font-size:10px; background:rgba(168,85,247,0.2); color:#c084fc; border:1px solid rgba(168,85,247,0.3); padding:1px 6px; border-radius:4px;">↩️ Mô hình Dự phòng</span></div>`;
        }
        if (Array.isArray(c.failoverHistory) && c.failoverHistory.length) {
            const fhTip = c.failoverHistory.map(f => `${f.model} (${f.status || '?'}): ${f.error || ''}`).join(' → ');
            const firstFail = c.failoverHistory[0];
            modelHtml += `<div style="margin-top:3px;"><span title="${escapeHtml(fhTip)}" style="font-size:10px; background:rgba(239,68,68,0.12); color:#fca5a5; border:1px solid rgba(239,68,68,0.3); padding:1px 6px; border-radius:4px;">⏭️ ${escapeHtml(firstFail.model)} lỗi ${escapeHtml(String(firstFail.status || 'upstream'))}</span></div>`;
        }
        if (c.router && c.router.used) {
            const tierNames = {
                freeStandard: 'AI Standard',
                freeAdvanced: 'AI Pro',
                proStandard: 'AI Reasoning Standard',
                proAdvanced: 'AI Reasoning Pro',
                proReasoning: 'AI Reasoning Ultra'
            };
            const tierTitle = tierNames[c.router.selectedTier] || c.router.selectedTier || 'Tối ưu';
            const confText = typeof c.router.confidence === 'number' ? `${Math.round(c.router.confidence * 100)}%` : 'N/A';
            const msText = `${Math.round(c.router.latencyMs || 0)}ms`;
            const rubricText = typeof c.router.rubricScore === 'number' ? ` • Rubric: ${c.router.rubricScore.toFixed(1)}/3` : '';
            const tooltip = `${c.router.selectedTier || ''} (${c.router.reason || 'routed'}${rubricText})`;
            modelHtml += `<div style="margin-top:3px;"><span title="${escapeHtml(tooltip)}" style="font-size:10px; background:rgba(167,139,250,0.18); color:#c4b5fd; border:1px solid rgba(167,139,250,0.35); padding:1px 6px; border-radius:4px; font-weight:600;">🧠 Auto → ${escapeHtml(tierTitle)} (${confText} • ${msText})</span></div>`;
        } else if (c.router && c.router.fallbackReason && c.router.fallbackReason !== 'insufficient_candidates') {
            const fbLabels = {
                timeout: 'Quá thời gian chờ',
                no_api_keys: 'Hết key Router',
                insufficient_candidates: 'Chưa đủ >=2 bậc khác nhau',
                fail_open: 'Chạy mức Tiêu chuẩn'
            };
            const fbText = fbLabels[c.router.fallbackReason] || c.router.fallbackReason;
            modelHtml += `<div style="margin-top:3px;"><span title="${escapeHtml(c.router.fallbackReason)}" style="font-size:10px; background:rgba(245,158,11,0.15); color:#fbbf24; border:1px solid rgba(245,158,11,0.3); padding:1px 6px; border-radius:4px;">⚠️ Auto bỏ qua: ${escapeHtml(fbText)}</span></div>`;
        }

        const secNum = ((Number(c.elapsedMs) || 0) / 1000).toFixed(1);
        const timeColor = (c.elapsedMs > 50000) ? '#fb923c' : (c.elapsedMs > 20000) ? '#facc15' : '#38bdf8';
        const durationHtml = `<span style="font-family:'JetBrains Mono',monospace; font-weight:700; color:${timeColor};">${secNum}s</span>`;

        const creditsHtml = c.creditsCharged > 0
            ? `<span style="color:#f43f5e; font-weight:700; font-family:'JetBrains Mono',monospace;">-${c.creditsCharged} cr</span>`
            : `<span style="color:var(--text-muted); font-size:11px;">0 cr</span>`;

        let tokenHtml = `<span style="color:var(--text-muted); font-size:11px;">—</span>`;
        if (c.tokens && (c.tokens.inputTokens > 0 || c.tokens.outputTokens > 0 || c.tokens.totalTokens > 0)) {
            const tIn = formatTokenCount(c.tokens.inputTokens || 0);
            const tOut = formatTokenCount(c.tokens.outputTokens || 0);
            const tCache = Number(c.tokens.cachedTokens || 0);
            const tTot = formatTokenCount(c.tokens.totalTokens || ((c.tokens.inputTokens || 0) + (c.tokens.outputTokens || 0)));
            const costLine = Number(c.costVnd) > 0
                ? `<div style="color:#fbbf24; font-size:10px; font-weight:700;">🐝 ${Number(c.costVnd).toFixed(4)}₫</div>`
                : (Number(c.costUsd) > 0
                    ? `<div style="color:#fbbf24; font-size:10px; font-weight:700;">💵 $${Number(c.costUsd).toFixed(5)}</div>`
                    : '');
            const extraCostTitle = Number(c.costVnd) > 0
                ? ` • Chi phí (₫): ${Number(c.costVnd).toFixed(4)}₫`
                : (Number(c.costUsd) > 0 ? ` • Chi phí ($): $${Number(c.costUsd).toFixed(6)}` : '');
            const tTitle = `In: ${tIn}${tCache > 0 ? ` (Cache: ${formatTokenCount(tCache)})` : ''} • Out: ${tOut} (Candidates: ${formatTokenCount(c.tokens.candidatesTokens || 0)}, Thinking: ${formatTokenCount(c.tokens.thoughtsTokens || 0)}) • Tổng: ${tTot}${extraCostTitle}`;
            tokenHtml = `<div title="${escapeHtml(tTitle)}" style="font-family:'JetBrains Mono',monospace; font-size:11px; line-height:1.35;">
                <div><span style="color:#7dd3fc;">In:</span> <b style="color:#38bdf8;">${tIn}</b></div>
                <div><span style="color:#c4b5fd;">Out:</span> <b style="color:#a78bfa;">${tOut}</b></div>
                ${costLine}
            </div>`;
        }

        let statusHtml = '';
        if (c.status === 'success') {
            if (c.timeoutFallbackUsed) {
                statusHtml = `<span style="color:#fbbf24; font-weight:700; font-size:11.5px;">⏱️ Cứu hộ Quá Giờ</span>`;
            } else if (c.speculativeRaceWon) {
                statusHtml = `<span style="color:#fb923c; font-weight:700; font-size:11.5px;">⚡ Đua Fallback</span>`;
            } else if (c.usedFallback) {
                statusHtml = `<span style="color:#c084fc; font-weight:700; font-size:11.5px;">↩️ Dự phòng OK</span>`;
            } else {
                statusHtml = `<span style="color:#10b981; font-weight:700; font-size:11.5px;">✅ Thành công</span>`;
            }
        } else {
            statusHtml = `<span style="color:#ef4444; font-weight:700; font-size:11.5px;" title="${escapeHtml(c.error || '')}">❌ Thất bại</span>`;
        }

        const summaryText = escapeHtml(c.questionSummary || (c.error ? `Lỗi: ${c.error}` : 'Không có tóm tắt'));
        const safeCallId = escapeHtml(c.id || '');
        const hasDetailHint = c.hasDetail
            ? '<span style="font-size:10px; color:#38bdf8; margin-left:6px; opacity:0.85;">🔍 Xem full</span>'
            : '<span style="font-size:10px; color:var(--text-muted); margin-left:6px; opacity:0.7;">📋 Chi tiết</span>';

        return `<tr>
            <td style="font-family:'JetBrains Mono',monospace; font-size:11px; white-space:nowrap;">${timeStr}</td>
            <td style="white-space:nowrap;">${taskBadge}</td>
            <td>${userHtml}</td>
            <td>${modelHtml}</td>
            <td style="text-align:right; white-space:nowrap;">${durationHtml}</td>
            <td style="text-align:right; white-space:nowrap;">${creditsHtml}</td>
            <td style="text-align:right; white-space:nowrap;">${tokenHtml}</td>
            <td style="text-align:center; white-space:nowrap;">${statusHtml}</td>
            <td onclick="AdminAI.openAiCallDetail('${safeCallId}')" style="cursor:pointer; color:var(--text-secondary); font-size:11.5px; max-width:300px;" title="Ấn để xem full Input + Output + Thinking">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${summaryText}</span>
                    <span style="flex-shrink:0;">${hasDetailHint}</span>
                </div>
            </td>
        </tr>`;
    }).join('');
}

let _currentDetailTextMap = {};

function closeAiCallDetail() {
    const modal = document.getElementById('aiCallDetailModal');
    if (modal) modal.style.display = 'none';
}

function copyAiCallDetailSection(key) {
    const text = _currentDetailTextMap[key];
    if (!text) return;
    navigator.clipboard?.writeText(text)
        .then(() => showAdminToast('Đã sao chép nội dung!', 'success'))
        .catch(() => {});
}

function renderAiCallDetailSection({ key, title, icon, accentColor, bgStyle, content, collapsed = false, emptyNote = 'Không có dữ liệu.' }) {
    const hasVal = Boolean(content && content.trim());
    _currentDetailTextMap[key] = content || '';
    const charLen = hasVal ? content.length.toLocaleString('en-US') : '0';
    const copyBtn = hasVal
        ? `<button type="button" onclick="AdminAI.copyAiCallDetailSection('${key}')" class="btn-admin" style="padding:3px 9px; font-size:11px; background:rgba(255,255,255,0.08); color:#e2e8f0; border:1px solid rgba(255,255,255,0.16);">📋 Sao chép</button>`
        : '';
    const inner = hasVal
        ? `<pre style="margin:0; white-space:pre-wrap; word-break:break-word; font-family:'JetBrains Mono',monospace; font-size:12px; line-height:1.58; color:#e2e8f0; max-height:360px; overflow-y:auto;">${escapeHtml(content)}</pre>`
        : `<div style="font-size:12px; color:var(--text-muted); font-style:italic;">${escapeHtml(emptyNote)}</div>`;

    if (collapsed) {
        return `<details style="border:1px solid rgba(255,255,255,0.1); border-radius:10px; padding:12px 14px; background:rgba(15,23,42,0.5);">
            <summary style="cursor:pointer; display:flex; align-items:center; justify-content:space-between; font-weight:700; font-size:12.5px; color:${accentColor}; list-style:none;">
                <span>${icon} ${escapeHtml(title)} <span style="font-weight:400; color:var(--text-muted); font-size:11px;">(${charLen} ký tự)</span></span>
                ${copyBtn}
            </summary>
            <div style="margin-top:10px;">${inner}</div>
        </details>`;
    }

    return `<div style="border:1px solid ${accentColor}44; border-radius:10px; padding:12px 14px; ${bgStyle}">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
            <span style="font-weight:700; font-size:12.5px; color:${accentColor};">${icon} ${escapeHtml(title)} <span style="font-weight:400; color:var(--text-muted); font-size:11px;">(${charLen} ký tự)</span></span>
            ${copyBtn}
        </div>
        ${inner}
    </div>`;
}

async function openAiCallDetail(callId) {
    if (!callId) return;
    const modal = document.getElementById('aiCallDetailModal');
    const metaEl = document.getElementById('aiCallDetailMeta');
    const bodyEl = document.getElementById('aiCallDetailBody');
    const titleEl = document.getElementById('aiCallDetailTitle');
    if (!modal || !bodyEl) return;

    const cached = (_cachedAiCalls || []).find(c => c.id === callId) || null;
    modal.style.display = 'flex';
    if (titleEl) titleEl.textContent = `📜 Chi tiết cuộc gọi AI (${cached?.taskLabel || 'AI'})`;
    if (metaEl) metaEl.textContent = cached ? `${cached.email || cached.uid || ''} • ${cached.model || ''}` : callId;
    bodyEl.innerHTML = `<div style="text-align:center; padding:36px; color:var(--text-muted);">⏳ Đang tải toàn bộ Input / Thinking / Output từ máy chủ...</div>`;

    let call = cached;
    let detail = null;
    let fetchErr = '';
    try {
        const res = await adminV2(`/api/v2/admin/ai-calls/${encodeURIComponent(callId)}`);
        if (res?.call) call = res.call;
        if (res?.detail) detail = res.detail;
    } catch (e) {
        fetchErr = e?.message || 'Không tải được chi tiết đầy đủ.';
    }

    const d = new Date(call?.timestamp || Date.now());
    const fullTime = `${d.toLocaleTimeString('vi-VN')} ${d.toLocaleDateString('vi-VN')}`;
    const tok = call?.tokens;
    const tokenLine = tok
        ? `In: ${formatTokenCount(tok.inputTokens)}${tok.cachedTokens > 0 ? ` (Cache: ${formatTokenCount(tok.cachedTokens)})` : ''} • Out: ${formatTokenCount(tok.outputTokens)} (Thinking: ${formatTokenCount(tok.thoughtsTokens)}, Candidates: ${formatTokenCount(tok.candidatesTokens)}) • Tổng: ${formatTokenCount(tok.totalTokens)}${Number(call?.costVnd) > 0 ? ` • 🐝 ${Number(call.costVnd).toFixed(4)}₫` : (Number(call?.costUsd) > 0 ? ` • 💵 $${Number(call.costUsd).toFixed(6)}` : '')}`
        : 'Chưa có usageMetadata';
    const imgBadge = (detail?.imagesCount || call?.imagesCount || 0) > 0
        ? `🖼️ ${(detail?.imagesCount || call?.imagesCount)} ảnh đính kèm`
        : '';

    if (metaEl) {
        const pills = [
            `🕒 ${fullTime}`,
            `👤 ${call?.email || call?.uid || 'Ẩn danh'} (${call?.userTier || 'User'})`,
            `🤖 ${call?.model || 'unknown'} (${call?.thinkingLevel || 'standard'})`,
            `⏱️ ${((Number(call?.elapsedMs) || 0) / 1000).toFixed(1)}s`,
            `🪙 ${tokenLine}`
        ];
        if (imgBadge) pills.push(imgBadge);
        metaEl.innerHTML = pills.map(p => `<span style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:6px; padding:2px 8px; font-size:11px;">${escapeHtml(p)}</span>`).join('');
    }

    _currentDetailTextMap = {};
    const sections = [];

    if (call?.error) {
        sections.push(renderAiCallDetailSection({
            key: 'error',
            title: 'Thông báo lỗi (Error)',
            icon: '❌',
            accentColor: '#f87171',
            bgStyle: 'background:rgba(239,68,68,0.08);',
            content: call.error
        }));
    }

    if (Array.isArray(call?.failoverHistory) && call.failoverHistory.length) {
        const fhText = call.failoverHistory.map((f, i) => `${i + 1}. ${f.model} [HTTP ${f.status || '?'}]: ${f.error || ''}`).join('\n');
        sections.push(renderAiCallDetailSection({
            key: 'failover',
            title: `Lịch sử xoay key / Failover (${call.failoverHistory.length} lần thử trước)`,
            icon: '⏭️',
            accentColor: '#fbbf24',
            bgStyle: 'background:rgba(245,158,11,0.08);',
            content: fhText
        }));
    }

    const inputContent = detail?.input || call?.questionSummary || '';
    sections.push(renderAiCallDetailSection({
        key: 'in',
        title: `Input (Đề bài & Prompt gửi đi)${imgBadge ? ` — ${imgBadge}` : ''}`,
        icon: '📥',
        accentColor: '#38bdf8',
        bgStyle: 'background:rgba(56,189,248,0.06);',
        content: inputContent,
        emptyNote: 'Không có nội dung Input.'
    }));

    sections.push(renderAiCallDetailSection({
        key: 'thinking',
        title: 'Thinking (Quá trình suy luận của AI)',
        icon: '🧠',
        accentColor: '#c084fc',
        bgStyle: 'background:rgba(168,85,247,0.07);',
        content: detail?.thoughts || '',
        emptyNote: detail?.hasFullDetail
            ? 'Model không trả về phần Thinking riêng (hoặc tắt/rỗng).'
            : (fetchErr || 'Dữ liệu Thinking đầy đủ chỉ được lưu cho các cuộc gọi mới từ bản cập nhật này.')
    }));

    sections.push(renderAiCallDetailSection({
        key: 'out',
        title: 'Output (Câu trả lời hoàn chỉnh từ AI)',
        icon: '📤',
        accentColor: '#34d399',
        bgStyle: 'background:rgba(16,185,129,0.07);',
        content: detail?.output || '',
        emptyNote: detail?.hasFullDetail
            ? 'Không có nội dung Output.'
            : (fetchErr || 'Dữ liệu Output đầy đủ chỉ được lưu cho các cuộc gọi mới từ bản cập nhật này.')
    }));

    if (detail?.systemInstruction) {
        sections.push(renderAiCallDetailSection({
            key: 'sys',
            title: 'System Instruction áp dụng',
            icon: '⚙️',
            accentColor: '#94a3b8',
            bgStyle: 'background:rgba(15,23,42,0.5);',
            content: detail.systemInstruction,
            collapsed: true
        }));
    }

    bodyEl.innerHTML = sections.join('');
}

async function clearAiCallsHistory() {
    if (!confirm('Bạn có chắc chắn muốn xóa danh sách 500 cuộc gọi gần nhất? (Thống kê tổng Token theo ngày vẫn được giữ nguyên!)')) return;
    try {
        await adminV2('/api/v2/admin/ai-calls', { method: 'DELETE' });
        _cachedAiCalls = [];
        renderAiCallsTableFromCache();
        showAdminToast('Đã xóa danh sách cuộc gọi gần nhất (lịch sử Token theo ngày vẫn được giữ nguyên)!', 'success');
    } catch (e) {
        alert('Lỗi khi xóa lịch sử: ' + e.message);
    }
}

export function clearCachedAiCalls() {
    _cachedAiCalls = [];
    renderAiCallsTableFromCache();
}

export {
    handleRealtimeAiCallSSE,
    loadAiCallsHistory,
    loadTokenHistory,
    openAiCallDetail,
    closeAiCallDetail,
    copyAiCallDetailSection,
    renderAiCallsTableFromCache,
    clearAiCallsHistory
};
