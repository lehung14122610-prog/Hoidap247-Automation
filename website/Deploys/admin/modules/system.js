// ============ ADMIN MODULE: SYSTEM & RELEASES MANAGEMENT ============

let _uploadedZipFile = null;
let _detectedZipVersion = '';
let _detectedZipName = '';

async function saveBackendUrl() {
    const input = document.getElementById('backendUrlInput');
    const status = document.getElementById('backendHealthDetail');
    let url = (input?.value || '').trim();
    if (!url) { alert('Vui lòng nhập URL Cloudflare Worker!'); return; }
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        url = 'https://' + url;
        if (input) input.value = url;
    }
    url = url.replace(/\/+$/, '');

    try {
        if (status) { status.textContent = '⏳ Đang lưu Backend URL...'; status.style.color = 'var(--text-muted)'; }
        await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ backendUrl: url }) });
        if (status) { status.textContent = '✅ Đã lưu Backend URL!'; status.style.color = 'var(--neon-green)'; }
        showAdminToast('✅ Đã lưu Backend URL!', 'success');
        setTimeout(() => checkBackendHealth(), 500);
    } catch (e) {
        if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

async function checkBackendHealth() {
    const input = document.getElementById('backendUrlInput');
    const badge = document.getElementById('backendStatusBadge');
    const detail = document.getElementById('backendHealthDetail');
    let url = (input?.value || '').trim();
    if (!url) { if (detail) { detail.textContent = '⚠️ Chưa cấu hình URL!'; detail.style.color = 'var(--neon-yellow)'; } return; }
    if (!url.startsWith('http://') && !url.startsWith('https://')) url = 'https://' + url;
    url = url.replace(/\/+$/, '');

    if (badge) { badge.textContent = 'Đang kiểm tra...'; badge.style.background = 'rgba(245,158,11,0.15)'; badge.style.color = '#f59e0b'; }
    if (detail) { detail.textContent = `⏳ Đang gửi request tới ${url}/api/v2/health...`; detail.style.color = 'var(--text-muted)'; }

    const startTime = Date.now();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(`${url}/api/v2/health`, { method: 'GET', signal: controller.signal });
        clearTimeout(timeoutId);
        const latency = Date.now() - startTime;

        if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (badge) { badge.textContent = `🟢 ONLINE (${latency}ms)`; badge.style.background = 'rgba(16,185,129,0.15)'; badge.style.color = '#10b981'; }
            if (detail) { detail.textContent = `✅ Server phản hồi tốt (${latency}ms) • Version: ${data.version || '?'}`; detail.style.color = 'var(--neon-green)'; }
        } else {
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
    } catch (e) {
        if (badge) { badge.textContent = '🔴 OFFLINE / LỖI'; badge.style.background = 'rgba(239,68,68,0.15)'; badge.style.color = '#ef4444'; }
        if (detail) { detail.textContent = `❌ Không thể kết nối: ${e.message}`; detail.style.color = 'var(--neon-red)'; }
    }
}

async function saveFeaturesLock() {
    const globalLock = document.getElementById('lockGlobalToggle')?.checked || false;
    const lockMessage = document.getElementById('lockGlobalMessage')?.value.trim() || 'Hệ thống đang tạm khóa để bảo trì, vui lòng quay lại sau.';
    const lockTaskConfig = document.getElementById('lockTaskConfigToggle')?.checked || false;
    const lockAutoVote = document.getElementById('lockAutoVoteToggle')?.checked || false;
    const lockBypass = document.getElementById('lockBypassToggle')?.checked || false;
    const lockSmartFilter = document.getElementById('lockSmartFilterToggle')?.checked || false;
    const lockDailyQuiz = document.getElementById('lockDailyQuizToggle')?.checked || false;
    const lockGeometryDraw = document.getElementById('lockGeometryDrawToggle')?.checked || false;
    const status = document.getElementById('featuresLockStatus');

    if (status) {
        status.textContent = '⏳ Đang lưu cấu hình khóa...';
        status.style.color = 'var(--accent-light)';
    }

    try {
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                featuresLock: {
                    globalLock,
                    lockMessage,
                    lockTaskConfig,
                    lockAutoVote,
                    lockBypass,
                    lockSmartFilter,
                    lockDailyQuiz,
                    lockGeometryDraw,
                    updatedAt: new Date().toISOString()
                }
            })
        });

        if (status) {
            status.textContent = '✅ Đã lưu và kích hoạt khóa tính năng tức thì!';
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
        showAdminToast('✅ Đã lưu cấu hình khóa tính năng!', 'success');
    } catch (e) {
        if (status) {
            status.textContent = '❌ Lỗi: ' + e.message;
            status.style.color = 'var(--neon-red)';
        }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

async function saveUpdateNotification() {
    const enabled = document.getElementById('updateNotifToggle')?.checked || false;
    const version = document.getElementById('updateNotifVersion')?.value.trim() || '1.0.1';
    const mandatory = document.getElementById('updateNotifMandatory')?.checked || false;
    const message = document.getElementById('updateNotifMessage')?.value.trim() || '';
    let link = document.getElementById('updateNotifLink')?.value.trim() || '';
    const status = document.getElementById('updateNotifStatus');

    if (link && link.includes('.netlify.app') && !link.endsWith('.zip') && !link.includes('/download')) {
        if (status) {
            status.textContent = '❌ Lỗi: Không thể dùng link trang web Netlify làm link tải tệp .zip. Hãy nhập link tải trực tiếp hoặc để trống để hệ thống tự động trỏ tới Cloudflare Worker!';
            status.style.color = 'var(--neon-red)';
            return;
        }
    }

    const backendInput = document.getElementById('backendUrlInput');
    const bUrl = (backendInput?.value || '').trim() || 'https://hoidap-backend.lehung14122610.workers.dev';
    if (!link) {
        link = `${bUrl}/api/v2/releases/download?version=${encodeURIComponent(version)}`;
        const linkInput = document.getElementById('updateNotifLink');
        if (linkInput) linkInput.value = link;
    }

    try {
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                updateNotification: {
                    enabled,
                    version,
                    mandatory,
                    message,
                    link,
                    updatedAt: new Date().toISOString()
                }
            })
        });

        if (status) {
            status.textContent = '✅ Đã lưu cấu hình cập nhật & đồng bộ tức thì tới toàn bộ Extension!';
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
        showAdminToast('✅ Đã lưu cấu hình cập nhật Extension!', 'success');
    } catch (e) {
        if (status) {
            status.textContent = '❌ Lỗi: ' + e.message;
            status.style.color = 'var(--neon-red)';
        }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

async function saveBroadcastNotification() {
    const enabled = document.getElementById('broadcastNotifToggle')?.checked || false;
    const type = document.getElementById('broadcastNotifType')?.value || 'info';
    const message = document.getElementById('broadcastNotifMessage')?.value.trim() || '';
    const status = document.getElementById('broadcastNotifStatus');

    if (enabled && !message) {
        if (status) { status.textContent = '⚠️ Vui lòng nhập nội dung tin nhắn!'; status.style.color = 'var(--neon-yellow)'; }
        return;
    }

    try {
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                systemBroadcast: {
                    enabled,
                    type,
                    message,
                    updatedAt: new Date().toISOString()
                },
                broadcastNotification: {
                    enabled,
                    type,
                    message,
                    updatedAt: new Date().toISOString()
                }
            })
        });

        if (status) {
            status.textContent = enabled ? '✅ Đã bắn thông báo tin nhắn tới toàn bộ Extension!' : '✅ Đã tắt thông báo tin nhắn!';
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
        showAdminToast(enabled ? '✅ Đã bắn thông báo tin nhắn!' : 'Đã tắt thông báo tin nhắn!', 'success');
    } catch (e) {
        if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

function updateAdminUsageBarPreview() {
    const previewEl = document.getElementById('adminUsageFormulaPreview');
    const freeHintEl = document.getElementById('quotaFreeEquivalentHint');
    const proHintEl = document.getElementById('quotaProEquivalentHint');

    const mult = Math.max(1, parseFloat(document.getElementById('quotaGeometryMultiplier')?.value) || 2);
    const freeUsage = Math.max(10, parseInt(document.getElementById('quotaFreeDailyUsage')?.value) || 100);
    const proUsage = Math.max(0, parseInt(document.getElementById('quotaProDailyUsage')?.value) || 0);

    const c4hX = parseInt(document.getElementById('modelCredit_4h_xhigh')?.value) || 40;
    const c4hH = parseInt(document.getElementById('modelCredit_4h_high')?.value) || 30;
    const c38H = parseInt(document.getElementById('modelCredit_38_high')?.value) || 30;
    const c38M = parseInt(document.getElementById('modelCredit_38_medium')?.value) || 20;
    const c36H = parseInt(document.getElementById('modelCredit_36_high')?.value) || 25;
    const c36M = parseInt(document.getElementById('modelCredit_36_medium')?.value) || 15;
    const c35M = parseInt(document.getElementById('modelCredit_35_medium')?.value) || 10;
    const c31M = parseInt(document.getElementById('modelCredit_31_medium')?.value) || 8;

    const freeNormalQuestions = Math.floor(freeUsage / c35M);
    const freeGeoQuestions = Math.floor(freeUsage / (c35M * mult));
    const proSummary = proUsage <= 0
        ? '∞ Vô hạn Credits'
        : `${proUsage} Credits (~${Math.floor(proUsage / c36M)} câu 3.6 Medium hoặc ~${Math.floor(proUsage / c38H)} câu 3.8 High)`;

    if (freeHintEl) {
        freeHintEl.textContent = `💡 Tương đương ~${freeNormalQuestions} câu Gemini 3.5 Lite hoặc ~${freeGeoQuestions} câu Toán có vẽ hình`;
    }
    if (proHintEl) {
        proHintEl.textContent = proUsage <= 0
            ? '💎 Không giới hạn số câu (Vô hạn)'
            : `💎 Tương đương ~${Math.floor(proUsage / c36M)} câu 3.6 Med hoặc ~${Math.floor(proUsage / c38H)} câu 3.8 High`;
    }

    if (previewEl) {
        previewEl.innerHTML = `💡 <b>Định giá Credits Chi Tiết:</b> 4 Hydrogen XHigh = <b style="color:#f472b6;">${c4hX}C</b> (High: <b>${c4hH}C</b>) • 3.8 Flash High = <b style="color:#fb923c;">${c38H}C</b> (Med: <b>${c38M}C</b>) • 3.6 Flash High = <b style="color:#a78bfa;">${c36H}C</b> (Med: <b>${c36M}C</b>) • 3.5 Lite Med = <b style="color:#38bdf8;">${c35M}C</b> • 3.1 Lite Med = <b style="color:#94a3b8;">${c31M}C</b><br>`
            + `📐 <b>Hệ số Vẽ Hình Toán = <span style="color:#f472b6;">x${mult}</span></b> (Ví dụ: 3.5 Lite Med vẽ hình = <b>${Math.round(c35M * mult)} Credits</b>)<br>`
            + `🆓 <b>Gói Free (${freeUsage} Credits/ngày):</b> Tương đương <b>${freeNormalQuestions} câu 3.5 Lite</b> hoặc <b>${freeGeoQuestions} câu Toán có vẽ hình</b> • 💎 <b>Gói PRO:</b> <b>${proSummary}</b><br>`
            + `📱 <i>Bên ngoài người dùng chỉ nhìn thấy thanh % tiến trình (0% → 100%), hệ thống tự động trừ Credits ngầm để tính %.</i>`;
    }
}

async function savePlanQuotas() {
    const status = document.getElementById('planQuotasStatus');
    const geometryUsageMultiplier = Math.max(1, parseFloat(document.getElementById('quotaGeometryMultiplier')?.value) || 2);
    const creditCostVoteTim = Math.max(0, parseInt(document.getElementById('quotaCreditCostVoteTim')?.value) || 1);

    const modelCredits = {
        'gemini-helium': {
            xhigh: Math.max(1, parseInt(document.getElementById('modelCredit_he_xhigh')?.value) || 40),
            high: Math.max(1, parseInt(document.getElementById('modelCredit_he_high')?.value) || 30),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_he_medium')?.value) || 20),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_he_low')?.value) || 15),
            minimal: Math.max(1, parseInt(document.getElementById('modelCredit_he_minimal')?.value) || 10)
        },
        'gemini-4-hydrogen': {
            xhigh: Math.max(1, parseInt(document.getElementById('modelCredit_4h_xhigh')?.value) || 40),
            high: Math.max(1, parseInt(document.getElementById('modelCredit_4h_high')?.value) || 30),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_4h_medium')?.value) || 20),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_4h_low')?.value) || 15)
        },
        'gemini-3.8-flash': {
            high: Math.max(1, parseInt(document.getElementById('modelCredit_38_high')?.value) || 30),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_38_medium')?.value) || 20),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_38_low')?.value) || 15)
        },
        'gemini-3.6-flash': {
            high: Math.max(1, parseInt(document.getElementById('modelCredit_36_high')?.value) || 25),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_36_medium')?.value) || 15),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_36_low')?.value) || 10),
            minimal: Math.max(1, parseInt(document.getElementById('modelCredit_36_minimal')?.value) || 8)
        },
        'gemini-3.5-flash-lite': {
            high: Math.max(1, parseInt(document.getElementById('modelCredit_35_high')?.value) || 15),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_35_medium')?.value) || 10),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_35_low')?.value) || 6),
            minimal: Math.max(1, parseInt(document.getElementById('modelCredit_35_minimal')?.value) || 5)
        },
        'gemini-3.1-flash-lite': {
            high: Math.max(1, parseInt(document.getElementById('modelCredit_31_high')?.value) || 12),
            medium: Math.max(1, parseInt(document.getElementById('modelCredit_31_medium')?.value) || 8),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_31_low')?.value) || 5),
            minimal: Math.max(1, parseInt(document.getElementById('modelCredit_31_minimal')?.value) || 3)
        },
        'deepseek-ai/deepseek-v4.1-flash-1017': {
            xhigh: Math.max(1, parseInt(document.getElementById('modelCredit_ds41_xhigh')?.value) || 20),
            high: Math.max(1, parseInt(document.getElementById('modelCredit_ds41_high')?.value) || 15),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_ds41_low')?.value) || 8),
            minimal: Math.max(1, parseInt(document.getElementById('modelCredit_ds41_minimal')?.value) || 5)
        },
        'zai-org/glm-5.3-flash': {
            xhigh: Math.max(1, parseInt(document.getElementById('modelCredit_glm53_xhigh')?.value) || 15),
            high: Math.max(1, parseInt(document.getElementById('modelCredit_glm53_high')?.value) || 10),
            low: Math.max(1, parseInt(document.getElementById('modelCredit_glm53_low')?.value) || 5)
        }
    };

    const extraProviderGroups = [
        ['int', window.AdminAI?.intellavusModels || []],
        ['groq', window.AdminAI?.groqModels || []],
        ['or', window.AdminAI?.openrouterModels || []],
        ['bee', window.AdminAI?.beeknoeeModels || []],
        ['ifm', window.AdminAI?.ifmModels || []]
    ];
    extraProviderGroups.forEach(([prefix, models]) => {
        (models || []).forEach(m => {
            if (!m || !m.id) return;
            const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
            const obj = {};
            (m.thinkingLevels || ['minimal', 'low']).forEach(lvl => {
                const inputEl = document.getElementById(`modelCredit_${prefix}_${cId}_${lvl}`);
                const defVal = m.defaultCredits?.[lvl] ?? 10;
                obj[lvl] = Math.max(1, parseInt(inputEl?.value) || defVal);
            });
            if (Object.keys(obj).length) {
                modelCredits[m.id] = obj;
            }
        });
    });

    const customModels = window.AdminAI?.customModels || [];
    const normFn = window.AdminAI?.normalizeCustomModel || window.normalizeCustomModel;
    (customModels || []).forEach(rawM => {
        const m = typeof normFn === 'function' ? normFn(rawM) : rawM;
        if (!m || !m.id) return;
        const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const customObj = {};
        (m.thinkingLevels || ['minimal', 'low', 'medium', 'high']).forEach(lvl => {
            const inputEl = document.getElementById(`modelCredit_${cId}_${lvl}`);
            if (inputEl) {
                customObj[lvl] = Math.max(1, parseInt(inputEl.value) || 10);
            }
        });
        if (Object.keys(customObj).length) {
            modelCredits[m.id] = customObj;
        }
    });

    const usageCostStandard = modelCredits['gemini-3.5-flash-lite'].medium || 10;
    const usageCostAdvanced = modelCredits['gemini-3.6-flash'].medium || 15;
    const usageCostReasoning = modelCredits['gemini-3.8-flash'].high || 30;

    const freeDailyUsage = Math.max(10, parseInt(document.getElementById('quotaFreeDailyUsage')?.value) || 100);
    const freeDaily = parseInt(document.getElementById('quotaFreeDailyLimit')?.value) || Math.max(1, Math.floor(freeDailyUsage / usageCostStandard));
    const freeAdvanced = parseInt(document.getElementById('quotaFreeAdvancedLimit')?.value) || 0;
    const freeReasoning = parseInt(document.getElementById('quotaFreeReasoningLimit')?.value) || 0;
    const freeMaxLoops = parseInt(document.getElementById('quotaFreeMaxLoops')?.value) || 10;

    const proDailyUsage = Math.max(0, parseInt(document.getElementById('quotaProDailyUsage')?.value) || 0);
    const proDaily = parseInt(document.getElementById('quotaProDailyLimit')?.value) || 0;
    const proAdvanced = parseInt(document.getElementById('quotaProAdvancedLimit')?.value) || 0;
    const proReasoning = parseInt(document.getElementById('quotaProReasoningLimit')?.value) || 5;
    const proMaxLoops = parseInt(document.getElementById('quotaProMaxLoops')?.value) || 100;

    try {
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                planQuotas: {
                    freeDailyLimit: freeDaily,
                    freeDailyUsage,
                    freeDailyCredits: freeDailyUsage,
                    freeAdvancedLimit: freeAdvanced,
                    freeReasoningLimit: freeReasoning,
                    freeMaxLoops: freeMaxLoops,
                    proDailyLimit: proDaily,
                    proDailyUsage,
                    proDailyCredits: proDailyUsage,
                    proAdvancedLimit: proAdvanced,
                    proReasoningLimit: proReasoning,
                    proMaxLoops: proMaxLoops,
                    usageCostStandard,
                    creditCostStandard: usageCostStandard,
                    usageCostAdvanced,
                    creditCostAdvanced: usageCostAdvanced,
                    usageCostReasoning,
                    creditCostReasoning: usageCostReasoning,
                    creditCostGeometry: Math.round(usageCostStandard * (geometryUsageMultiplier - 1)),
                    geometryUsageMultiplier,
                    creditCostVoteTim,
                    creditCostVote: creditCostVoteTim,
                    creditCostThank: creditCostVoteTim,
                    modelCredits,
                    updatedAt: new Date().toISOString()
                }
            })
        });

        if (status) {
            status.textContent = `✅ Đã lưu Ma Trận Credits Chi Tiết & Hạn Mức (Free: ${freeDailyUsage} Credits • Vẽ hình x${geometryUsageMultiplier}) thành công! Đồng bộ tức thì tới Extension & Worker.`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
        showAdminToast('✅ Đã lưu cấu hình Hạn mức & Credits!', 'success');
    } catch (e) {
        if (status) {
            status.textContent = '❌ Lỗi: ' + e.message;
            status.style.color = 'var(--neon-red)';
        }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

async function saveTermsConfig() {
    const status = document.getElementById('termsConfigStatus');
    const version = document.getElementById('termsConfigVersion')?.value.trim() || '1.0';
    const title = document.getElementById('termsConfigTitle')?.value.trim() || 'ĐIỀU KHOẢN SỬ DỤNG & BẢO MẬT';
    const content = document.getElementById('termsConfigContent')?.value.trim() || '';

    try {
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                termsConfig: {
                    version,
                    title,
                    content,
                    updatedAt: new Date().toISOString()
                }
            })
        });

        if (status) {
            status.textContent = `✅ Đã lưu và ban hành Điều khoản v${version} thành công! Toàn bộ Extension sẽ yêu cầu xác nhận lại.`;
            status.style.color = 'var(--neon-green)';
            setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
        }
        showAdminToast(`✅ Đã ban hành Điều khoản v${version}!`, 'success');
    } catch (e) {
        if (status) {
            status.textContent = '❌ Lỗi: ' + e.message;
            status.style.color = 'var(--neon-red)';
        }
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

async function handleExtensionZipUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const titleEl = document.getElementById('zipFileTitle');
    const subtitleEl = document.getElementById('zipFileSubtitle');
    const infoEl = document.getElementById('zipExtractedInfo');
    const nameEl = document.getElementById('zipExtName');
    const verEl = document.getElementById('zipExtVersion');
    const sizeEl = document.getElementById('zipExtSize');
    const publishBtn = document.getElementById('publishZipBtn');
    const statusEl = document.getElementById('zipPublishStatus');

    if (!file.name.toLowerCase().endsWith('.zip')) {
        alert('Vui lòng chọn đúng tệp có định dạng .zip!');
        return;
    }

    if (titleEl) titleEl.textContent = `📦 Đang phân tích: ${file.name}...`;

    try {
        const match = file.name.match(/(?:Hoidap247Automation[-_]?)?[vV]?([0-9]+(?:\.[0-9]+)+)/i);
        let extractedVersion = '';
        if (match && match[1]) {
            extractedVersion = match[1];
        } else {
            const fallbackMatch = file.name.match(/([0-9]+\.[0-9]+(?:\.[0-9]+)?)/);
            if (fallbackMatch && fallbackMatch[1]) {
                extractedVersion = fallbackMatch[1];
            }
        }

        if (!extractedVersion) {
            throw new Error(`Không thể nhận diện phiên bản từ tên file "${file.name}"! Tên file zip cần chứa phiên bản (ví dụ: Hoidap247Automation-V1.0.1.zip).`);
        }

        _uploadedZipFile = file;
        _detectedZipVersion = extractedVersion;
        _detectedZipName = 'Hoidap247 Automation';

        if (titleEl) titleEl.textContent = `✅ Đã nhận tệp: ${file.name}`;
        if (subtitleEl) subtitleEl.textContent = `Đã trích xuất phiên bản v${_detectedZipVersion} từ tên file ${file.name}`;
        if (nameEl) nameEl.textContent = _detectedZipName;
        if (verEl) verEl.textContent = `v${_detectedZipVersion}`;
        if (sizeEl) sizeEl.textContent = `${(file.size / 1024 / 1024).toFixed(2)} MB`;
        if (infoEl) infoEl.style.display = 'block';

        const verInput = document.getElementById('updateNotifVersion');
        if (verInput) verInput.value = _detectedZipVersion;

        const mandCheck = document.getElementById('updateNotifMandatory');
        if (mandCheck) mandCheck.checked = true;

        const toggle = document.getElementById('updateNotifToggle');
        if (toggle) {
            toggle.checked = true;
            const toggleLbl = document.getElementById('updateNotifToggleLabel');
            if (toggleLbl) toggleLbl.textContent = 'Đang Bật';
        }

        const msgInput = document.getElementById('updateNotifMessage');
        if (msgInput && !msgInput.value) {
            msgInput.value = `Phiên bản mới v${_detectedZipVersion} đã sẵn sàng. Vui lòng cập nhật để đảm bảo hệ thống hoạt động ổn định nhất!`;
        }

        if (publishBtn) {
            publishBtn.disabled = false;
            publishBtn.style.opacity = '1';
        }

        if (statusEl) {
            statusEl.textContent = `Sẵn sàng phát hành phiên bản v${_detectedZipVersion}!`;
            statusEl.style.color = 'var(--neon-green)';
        }
    } catch (err) {
        console.error('handleExtensionZipUpload error:', err);
        if (titleEl) titleEl.textContent = '❌ Lỗi đọc tệp .zip';
        if (subtitleEl) subtitleEl.textContent = err.message;
        if (publishBtn) {
            publishBtn.disabled = true;
            publishBtn.style.opacity = '0.5';
        }
    }
}

async function publishZipRelease() {
    if (!_detectedZipVersion) {
        alert('Chưa nhận diện được phiên bản từ file .zip!');
        return;
    }

    const publishBtn = document.getElementById('publishZipBtn');
    const statusEl = document.getElementById('zipPublishStatus');
    const linkInput = document.getElementById('updateNotifLink');
    const msgInput = document.getElementById('updateNotifMessage');
    const mandCheck = document.getElementById('updateNotifMandatory');

    let downloadUrl = linkInput?.value.trim() || '';
    const changelog = msgInput?.value.trim() || `Phiên bản v${_detectedZipVersion} vừa được cập nhật.`;
    const mandatory = mandCheck ? mandCheck.checked : true;

    if (publishBtn) {
        publishBtn.disabled = true;
        publishBtn.textContent = '⏳ Đang phát hành...';
    }

    try {
        const backendInput = document.getElementById('backendUrlInput');
        const bUrl = (backendInput?.value || '').trim() || 'https://hoidap-backend.lehung14122610.workers.dev';

        if (_uploadedZipFile && bUrl) {
            try {
                if (statusEl) statusEl.textContent = '⏳ Đang tải tệp .zip lên Cloudflare Worker Server...';
                const filename = `Hoidap247Automation-V${_detectedZipVersion}.zip`;
                const uploadEndpoint = `${bUrl}/api/v2/admin/releases/upload?version=${encodeURIComponent(_detectedZipVersion)}`;

                const uploadRes = await fetch(uploadEndpoint, {
                    method: 'PUT',
                    headers: {
                        'Authorization': 'Bearer ' + (window.adminToken || ''),
                        'Content-Type': 'application/zip'
                    },
                    body: _uploadedZipFile
                });

                if (uploadRes.ok) {
                    const uploadJson = await uploadRes.json();
                    if (uploadJson.downloadUrl) {
                        downloadUrl = uploadJson.downloadUrl;
                        if (linkInput) linkInput.value = downloadUrl;
                        console.log(`[Release] Uploaded ${filename} to Cloudflare Server:`, downloadUrl);
                    }
                } else {
                    const errData = await uploadRes.json().catch(() => ({}));
                    console.warn('[Release] Lỗi upload Cloudflare Worker:', errData);
                    if (statusEl) statusEl.textContent = '⚠️ Cloudflare upload: ' + (errData.error || uploadRes.statusText);
                }
            } catch (cfErr) {
                console.warn('[Release] Exception upload Cloudflare:', cfErr);
            }
        }

        if (!downloadUrl) {
            downloadUrl = `${bUrl}/api/v2/releases/download?version=${encodeURIComponent(_detectedZipVersion)}`;
            if (linkInput) linkInput.value = downloadUrl;
        }

        await adminV2('/api/v2/admin/release', {
            method: 'POST', body: JSON.stringify({
                version: _detectedZipVersion,
                name: _detectedZipName,
                mandatory: mandatory,
                message: changelog,
                link: downloadUrl,
                fileName: _uploadedZipFile ? _uploadedZipFile.name : ''
            })
        });

        if (statusEl) {
            statusEl.innerHTML = `🎉 ĐÃ PHÁT HÀNH v${_detectedZipVersion} THÀNH CÔNG! Toàn bộ Extension sẽ nhận được thông báo cập nhật ngay lập tức.`;
            statusEl.style.color = 'var(--neon-green)';
        }

        const toggle = document.getElementById('updateNotifToggle');
        if (toggle) toggle.checked = true;
        const toggleLbl = document.getElementById('updateNotifToggleLabel');
        if (toggleLbl) toggleLbl.textContent = 'Đang Bật';

        showAdminToast(`🎉 Đã phát hành phiên bản v${_detectedZipVersion} thành công!`, 'success');
        alert(`🎉 Đã phát hành phiên bản v${_detectedZipVersion} thành công!\nToàn bộ Extension sẽ nhận được thông báo cập nhật.`);
    } catch (e) {
        console.error('publishZipRelease error:', e);
        if (statusEl) {
            statusEl.textContent = '❌ Lỗi phát hành: ' + e.message;
            statusEl.style.color = 'var(--neon-red)';
        }
        showAdminToast('Lỗi: ' + e.message, 'error');
    } finally {
        if (publishBtn) {
            publishBtn.disabled = false;
            publishBtn.textContent = '🚀 Phát Hành Bản Cập Nhật Này';
        }
    }
}

async function loadReferralState() {
    try {
        const data = await adminV2('/api/v2/admin/config');
        const cfgData = data.config || {};
        const enabled = cfgData.referralEnabled !== false;
        const toggle = document.getElementById('referralToggle');
        const label = document.getElementById('referralToggleLabel');
        if (toggle) toggle.checked = enabled;
        if (label) {
            label.textContent = enabled ? 'Đang Bật' : 'Đã Tắt';
            label.style.color = enabled ? 'var(--neon-green)' : 'var(--neon-red)';
        }
    } catch (e) {
        console.warn('loadReferralState error:', e);
    }
}

async function toggleReferralSystem(enabled) {
    const label = document.getElementById('referralToggleLabel');
    const statusEl = document.getElementById('referralToggleStatus');
    try {
        if (statusEl) statusEl.textContent = '⏳ Đang cập nhật...';
        await adminV2('/api/v2/admin/config', {
            method: 'PATCH', body: JSON.stringify({
                referralEnabled: enabled
            })
        });
        if (label) {
            label.textContent = enabled ? 'Đang Bật' : 'Đã Tắt';
            label.style.color = enabled ? 'var(--neon-green)' : 'var(--neon-red)';
        }
        if (statusEl) {
            statusEl.textContent = enabled
                ? '✅ Hệ thống mã giới thiệu đã được BẬT. Người dùng có thể nhập mã.'
                : '⛔ Hệ thống mã giới thiệu đã bị TẮT. Người dùng không thể nhập mã.';
            statusEl.style.color = enabled ? 'var(--neon-green)' : '#fbbf24';
        }
        showAdminToast(enabled ? 'Đã bật mã giới thiệu' : 'Đã tắt mã giới thiệu', 'info');
    } catch (e) {
        if (statusEl) { statusEl.textContent = '❌ Lỗi: ' + e.message; statusEl.style.color = 'var(--neon-red)'; }
        const toggle = document.getElementById('referralToggle');
        if (toggle) toggle.checked = !enabled;
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

window.saveBackendUrl = saveBackendUrl;
window.checkBackendHealth = checkBackendHealth;
window.saveFeaturesLock = saveFeaturesLock;
window.saveUpdateNotification = saveUpdateNotification;
window.saveBroadcastNotification = saveBroadcastNotification;
window.updateAdminUsageBarPreview = updateAdminUsageBarPreview;
window.savePlanQuotas = savePlanQuotas;
window.saveTermsConfig = saveTermsConfig;
window.handleExtensionZipUpload = handleExtensionZipUpload;
window.publishZipRelease = publishZipRelease;
window.loadReferralState = loadReferralState;
window.toggleReferralSystem = toggleReferralSystem;

