/**
 * MAIN POPUP ENTRYPOINT — Hoidap247 Automation
 * Điều phối các module Core & Features, khởi tạo giao diện và gắn kết các sự kiện người dùng.
 */

import {
    cloudConfig,
    loadCloudConfig,
    BACKEND_SERVER_URL,
    EXT_FIREBASE_API_KEY,
    EXT_ADMIN_EMAIL,
    GRADE_SUBJECT_MAP,
    louisagaMode,
    louisagaAdvancedMode,
    setLouisagaAdvancedMode,
    louisagaReasoningAdvance,
    setLouisagaReasoningAdvance,
    setLouisagaAutoRouterMode,
    setLouisagaDirectModel,
    getHoidap247UsernameFromActiveTab,
    saveHoidap247Username,
    serverApiKey,
    termsConfig,
    planQuotas
} from './core/config.js';

import {
    extUser,
    initExtAuth,
    ensureFreshExtToken,
    extRedeemProCode,
    updateExtAuthUI,
    saveExtAuthUser,
    requireExtAuth,
    getEffectiveExtRole
} from './core/auth.js';

import {
    showToast,
    showAlert,
    showConfirm,
    escapeHtml,
    logTerminal,
    clearTerminal,
    initMultiSelects,
    updateSubjectDropdown,
    updateModelDropdown,
    runIntroAnimation
} from './core/ui.js';

import {
    isRunning,
    startAutoPilot,
    stopAutoPilot,
    solveWithBackend,
    runManualGeometryDrawFlow
} from './features/autopilot.js';

import { SmartFilter } from './features/smartFilter.js';

import {
    initAutoVoteEvents,
    isVoteRunning,
    stopAutoVote,
    exitTerminalAndRestore,
    syncAutoVoteUIState
} from './features/autovote.js';

import {
    runDailyQuizFlow,
    isDailyQuizRunning,
    stopDailyQuiz
} from './features/dailyQuiz.js';

// === APPLICATION INITIALIZATION ===
async function initApp() {
    // FAIL-SAFE: Cho phép click để tắt ngay Intro và đảm bảo tự tắt sau 5.5 giây
    const introOverlayEl = document.getElementById('introOverlay');
    if (introOverlayEl) {
        introOverlayEl.style.cursor = 'pointer';
        introOverlayEl.addEventListener('click', () => {
            introOverlayEl.classList.add('fade-out');
            const appContainer = document.getElementById('appContainer');
            if (appContainer) appContainer.classList.remove('hidden-during-intro');
            document.body.classList.remove('intro-active');
            setTimeout(() => { if (introOverlayEl.parentNode) introOverlayEl.remove(); }, 300);
        });
        setTimeout(() => {
            if (introOverlayEl.parentNode) {
                introOverlayEl.classList.add('fade-out');
                const appContainer = document.getElementById('appContainer');
                if (appContainer) appContainer.classList.remove('hidden-during-intro');
                document.body.classList.remove('intro-active');
                setTimeout(() => { if (introOverlayEl.parentNode) introOverlayEl.remove(); }, 300);
            }
        }, 5500);
    }

    // 1. Play Intro Animation
    try {
        runIntroAnimation();
    } catch (eIntro) {
        console.warn('runIntroAnimation error:', eIntro);
    }

    // === CHẾ ĐỘ AN TOÀN & NGỮ CẢNH TRANG TRẢ LỜI HOIDAP247.COM ===
    function isAnswerPageUrl(url = '') {
        return /\/(?:answer_question|cau-hoi)\/\d+/i.test(String(url || ''));
    }

    function checkTabSafety() {
        if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) return;
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const overlay = document.getElementById('extSafetyOverlay');
            const filterRows = document.getElementById('questionFilterRows');
            const startBtnText = document.getElementById('startBtnText');
            const currentTab = tabs && tabs[0];
            const currentUrl = (currentTab && (currentTab.pendingUrl || currentTab.url)) || '';
            const isHoidap = Boolean(currentUrl && currentUrl.includes('hoidap247.com'));

            if (overlay) {
                overlay.style.display = isHoidap ? 'none' : 'flex';
            }

            const onAnswerPage = isHoidap && isAnswerPageUrl(currentUrl);
            if (filterRows) {
                filterRows.style.display = onAnswerPage ? 'none' : '';
            }
            if (startBtnText) {
                startBtnText.textContent = onAnswerPage ? 'GIẢI NGAY' : 'KHỞI ĐỘNG AUTO';
            }
        });
    }

    const openHoidapBtn = document.getElementById('openHoidapBtn');
    if (openHoidapBtn) {
        openHoidapBtn.onclick = () => {
            if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query && chrome.tabs.update && chrome.tabs.create) {
                chrome.tabs.query({ url: ['*://*.hoidap247.com/*', '*://hoidap247.com/*'] }, (tabs) => {
                    if (tabs && tabs.length > 0) {
                        const target = tabs.find(t => t.windowId) || tabs[0];
                        if (target.windowId && chrome.windows && chrome.windows.update) {
                            chrome.windows.update(target.windowId, { focused: true }, () => { });
                        }
                        chrome.tabs.update(target.id, { active: true });
                    } else {
                        chrome.tabs.create({ url: 'https://hoidap247.com', active: true });
                    }
                });
            } else if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
                chrome.tabs.create({ url: 'https://hoidap247.com', active: true });
            } else {
                window.open('https://hoidap247.com', '_blank');
            }
        };
    }

    if (typeof chrome !== 'undefined' && chrome.tabs) {
        if (chrome.tabs.onActivated) {
            chrome.tabs.onActivated.addListener(() => checkTabSafety());
        }
        if (chrome.tabs.onUpdated) {
            chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
                if (changeInfo.url || changeInfo.status === 'complete') {
                    checkTabSafety();
                }
            });
        }
    }
    checkTabSafety();

    // === KẾT NỐI TRẠNG THÁI SIDE PANEL VỚI BACKGROUND (ẨN/HIỆN NÚT GIẢI AI THEO PANEL) ===
    let _panelPort = null;
    let _panelUnloading = false;
    function connectSidePanelLifecyclePort() {
        if (_panelUnloading || typeof chrome === 'undefined' || !chrome.runtime?.connect) return;
        try {
            _panelPort = chrome.runtime.connect({ name: 'hd247-sidepanel' });
            _panelPort.onDisconnect.addListener(() => {
                _panelPort = null;
                // Nếu SW ngủ giữa chừng trong lúc panel vẫn mở, tự kết nối lại ngay
                if (!_panelUnloading) {
                    setTimeout(connectSidePanelLifecyclePort, 200);
                }
            });
        } catch (_) { }
    }
    connectSidePanelLifecyclePort();
    window.__hd247PingBackgroundPort = () => {
        try {
            if (_panelPort) {
                _panelPort.postMessage({ type: 'KEEPALIVE_PING' });
            }
        } catch (_) { }
    };
    const handlePanelUnload = () => {
        _panelUnloading = true;
        try {
            if (_panelPort) {
                _panelPort.postMessage({ type: 'PANEL_CLOSING' });
                _panelPort.disconnect();
                _panelPort = null;
            }
        } catch (_) { }
    };
    window.addEventListener('pagehide', handlePanelUnload);
    window.addEventListener('beforeunload', handlePanelUnload);

    // 2. Initialize MultiSelect Dropdowns
    try {
        initMultiSelects();
    } catch (eMs) {
        console.error('initMultiSelects error:', eMs);
    }

    // 3. Initialize AutoVote Events
    try {
        initAutoVoteEvents();
    } catch (eAv) {
        console.error('initAutoVoteEvents error:', eAv);
    }

    // 4. Initialize Firebase Authentication
    try {
        await initExtAuth();
    } catch (eAuth) {
        console.error('initExtAuth error:', eAuth);
    }

    // 5. Load Remote Cloud Configuration
    try {
        await loadCloudConfig(() => {
            updateModelDropdown(extUser, isRunning, isVoteRunning, isDailyQuizRunning);
        });
    } catch (eCfg) {
        console.error('loadCloudConfig error:', eCfg);
    }

    // 5.1. Initialize Full-Screen Terms & Privacy Modal (with 30s Countdown)
    try {
        await initTermsModal();
    } catch (eTerms) {
        console.error('initTermsModal error:', eTerms);
    }

    // 5.2. Xử lý kích hoạt giải 1 câu từ nút "Giải AI" trên thẻ câu hỏi Hoidap247
    let _lastSingleSolveNonce = '';
    const consumePendingSingleSolve = (job) => {
        if (!job || !job.questionId || !job.nonce) return;
        if (job.nonce === _lastSingleSolveNonce) return;
        if (Date.now() - Number(job.ts || 0) > 30_000) {
            chrome.storage.local.remove(['pendingSingleSolve']);
            return;
        }
        const termsOverlay = document.getElementById('termsModalOverlay');
        if (termsOverlay && termsOverlay.style.display === 'flex') return;

        _lastSingleSolveNonce = job.nonce;
        chrome.storage.local.remove(['pendingSingleSolve']);

        if (!requireExtAuth('nút Giải AI')) {
            return;
        }

        if (typeof selectExtTab === 'function') {
            selectExtTab('task');
        }
        checkTabSafety();
        startAutoPilot({
            singleQuestionId: String(job.questionId),
            tabId: typeof job.tabId === 'number' ? job.tabId : null
        });
    };

    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
        chrome.runtime.onMessage.addListener((msg) => {
            if (msg && msg.action === 'HD247_EXECUTE_SINGLE_SOLVE') {
                consumePendingSingleSolve(msg);
            }
        });
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'local' && changes.pendingSingleSolve?.newValue) {
                consumePendingSingleSolve(changes.pendingSingleSolve.newValue);
            }
        });
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get(['pendingSingleSolve'], (data) => {
            if (data && data.pendingSingleSolve) {
                consumePendingSingleSolve(data.pendingSingleSolve);
            }
        });
    }

    // 6. Update Header Status Model Display (Chỉ hiển thị model cho Admin)
    const modelDisp = document.getElementById('statusModel');
    const modelSep = document.getElementById('statusModelSep');
    const apiKeyDisp = document.getElementById('apiKeyStatus');
    const apiKeySep = document.getElementById('apiKeyStatusSep');
    const isAdminUser = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.email === EXT_ADMIN_EMAIL;

    if (isAdminUser) {
        if (modelDisp) {
            modelDisp.textContent = extUser?.isPro ? 'Gemini 3.5 Flash' : 'Gemini 3.5 Flash Lite';
            modelDisp.style.display = 'inline-block';
        }
        if (modelSep) modelSep.style.display = 'inline-block';
        if (apiKeyDisp) {
            apiKeyDisp.style.display = 'inline-block';
            apiKeyDisp.textContent = '🛡️ CF Active';
            apiKeyDisp.title = 'API Key: Cloudflare Zero-Trust Active';
        }
        if (apiKeySep) apiKeySep.style.display = 'inline-block';
    } else {
        if (modelDisp) modelDisp.style.display = 'none';
        if (modelSep) modelSep.style.display = 'none';
        if (apiKeyDisp) apiKeyDisp.style.display = 'none';
        if (apiKeySep) apiKeySep.style.display = 'none';
    }

    // 7. Bind Start, Stop & Exit Terminal Buttons (Unified across AutoPilot, DailyQuiz & AutoVote)
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.addEventListener('click', startAutoPilot);

    const stopBtn = document.getElementById('stopBtn');
    if (stopBtn) {
        stopBtn.addEventListener('click', () => {
            if (isDailyQuizRunning) {
                stopDailyQuiz(false);
            } else if (isVoteRunning) {
                stopAutoVote();
            } else {
                stopAutoPilot();
            }
        });
    }

    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) {
        exitHdrBtn.addEventListener('click', () => {
            if (isDailyQuizRunning) {
                stopDailyQuiz(true);
                return;
            }
            if (isRunning) {
                stopAutoPilot();
                return;
            }
            if (isVoteRunning) {
                stopAutoVote();
            }
            stopDailyQuiz(true);
            exitTerminalAndRestore();
        });
    }

    // 8. Bind Daily Quiz & Manual Geometry Draw Buttons
    const dailyQuizBtn = document.getElementById('dailyQuizBtn');
    if (dailyQuizBtn) dailyQuizBtn.addEventListener('click', runDailyQuizFlow);

    const manualGeometryDrawBtn = document.getElementById('manualGeometryDrawBtn');
    if (manualGeometryDrawBtn) manualGeometryDrawBtn.addEventListener('click', runManualGeometryDrawFlow);

    const cardManualGeometryBtn = document.getElementById('cardManualGeometryBtn');
    if (cardManualGeometryBtn) cardManualGeometryBtn.addEventListener('click', runManualGeometryDrawFlow);

    // 9. Bind Pro Code Redeem
    const extRedeemBtn = document.getElementById('extRedeemBtn');
    if (extRedeemBtn) extRedeemBtn.addEventListener('click', extRedeemProCode);

    // 10. Scroll & Open/Close Pro Card (Khi ấn 💎 hoặc Free 10/10)
    function openAndScrollToProCard() {
        if (window.__extIsPro) return;
        const proCard = document.getElementById('proCodeCard');
        if (!proCard) return;

        // Nếu Pro Card đang hiển thị -> Bấm lại lần nữa thì ẩn đi
        const isVisible = proCard.style.display !== 'none' && proCard.style.display !== '';
        if (isVisible) {
            proCard.style.opacity = '0';
            proCard.style.transform = 'translateY(12px)';
            setTimeout(() => {
                proCard.style.display = 'none';
            }, 250);
            return;
        }

        proCard.style.display = 'flex';
        proCard.style.opacity = '0';
        proCard.style.transform = 'translateY(12px)';

        // Trigger reflow
        void proCard.offsetHeight;

        proCard.style.opacity = '1';
        proCard.style.transform = 'translateY(0)';
        proCard.style.boxShadow = '0 0 25px rgba(251, 191, 36, 0.4), 0 0 50px rgba(245, 158, 11, 0.2)';
        proCard.style.borderColor = '#fbbf24';

        // Cuộn mượt mà từ từ xuống card Pro
        proCard.scrollIntoView({ behavior: 'smooth', block: 'center' });

        // Focus sau khi cuộn xong và dùng preventScroll để không giật màn hình
        setTimeout(() => {
            const input = document.getElementById('extProCodeInput');
            if (input) input.focus({ preventScroll: true });
        }, 500);

        setTimeout(() => {
            if (proCard) {
                proCard.style.boxShadow = '';
                proCard.style.borderColor = 'rgba(251,191,36,0.3)';
            }
        }, 2500);
    }
    window.openAndScrollToProCard = openAndScrollToProCard;

    const toggleProCardBtn = document.getElementById('toggleProCardBtn');
    if (toggleProCardBtn) {
        toggleProCardBtn.addEventListener('click', openAndScrollToProCard);
    }

    const closeProCardBtn = document.getElementById('closeProCardBtn');
    if (closeProCardBtn) {
        closeProCardBtn.addEventListener('click', () => {
            const proCard = document.getElementById('proCodeCard');
            if (proCard) {
                proCard.style.opacity = '0';
                proCard.style.transform = 'translateY(12px)';
                setTimeout(() => { proCard.style.display = 'none'; }, 200);
            }
        });
    }

    const extUsagePillEl = document.getElementById('extUsagePill');
    if (extUsagePillEl) {
        extUsagePillEl.addEventListener('click', () => {
            if (window.__extIsPro) return;
            openAndScrollToProCard();
        });
    }

    // 11. Signature Configuration & Live Preview (Sleek B/I/U + Color Swatches + Picker)
    const sigEnabled = document.getElementById('sigEnabled');
    const sigConfigArea = document.getElementById('sigConfigArea');
    const sigText = document.getElementById('sigText');
    const sigColor = document.getElementById('sigColor');
    const sigColorPicker = document.getElementById('sigColorPicker');
    const sigStyle = document.getElementById('sigStyle');
    const sigPreviewText = document.getElementById('sigPreviewText');
    const sigLatexBadge = document.getElementById('sigLatexBadge');
    const sigStyleBtns = Array.from(document.querySelectorAll('.sig-style-btn'));
    const sigSwatchBtns = Array.from(document.querySelectorAll('.sig-swatch[data-color]'));

    const NAMED_SIG_COLORS = {
        blue: '#2563eb',
        violet: '#7c3aed',
        purple: '#7c3aed',
        red: '#dc2626',
        green: '#059669',
        orange: '#ea580c',
        magenta: '#db2777',
        pink: '#db2777',
        cyan: '#0891b2',
        black: '#1e293b',
        yellow: '#ca8a04'
    };

    function resolveSigHex(raw) {
        const val = String(raw || '').trim().toLowerCase();
        if (/^#[0-9a-f]{6}$/i.test(val)) return val;
        if (/^#[0-9a-f]{3}$/i.test(val)) {
            return '#' + val[1] + val[1] + val[2] + val[2] + val[3] + val[3];
        }
        return NAMED_SIG_COLORS[val] || '#2563eb';
    }

    function parseSigStyleFlags(styleVal) {
        const s = String(styleVal || 'normal').toLowerCase();
        return {
            bold: s.includes('bold'),
            italic: s.includes('italic'),
            underline: s.includes('underline')
        };
    }

    function composeSigStyle(flags) {
        if (flags.bold && flags.underline) return 'boldunderline';
        if (flags.bold && flags.italic) return 'bolditalic';
        if (flags.bold) return 'bold';
        if (flags.italic) return 'italic';
        if (flags.underline) return 'underline';
        return 'normal';
    }

    function syncSigControlsUI() {
        const flags = parseSigStyleFlags(sigStyle?.value || 'normal');
        sigStyleBtns.forEach(btn => {
            const flag = btn.dataset.sigFlag;
            btn.classList.toggle('active', Boolean(flags[flag]));
        });
        const hex = resolveSigHex(sigColor?.value || '#2563eb');
        if (sigColorPicker) sigColorPicker.value = hex;
        sigSwatchBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.color.toLowerCase() === hex.toLowerCase());
        });
    }

    function updateSigPreview() {
        if (!sigPreviewText) return;
        const text = (sigText?.value || '').trim() || 'Admin';
        const color = (sigColor?.value || '').trim() || '#2563eb';
        const style = sigStyle?.value || 'normal';
        const safeColor = /^(#[0-9a-f]{3,6}|[a-z]{3,20})$/i.test(color) ? color : '#2563eb';

        const isRawLatex = text.includes('$') || text.includes('\\');
        if (isRawLatex) {
            let cleanLatex = text;
            if (cleanLatex.startsWith('[tex]') && cleanLatex.endsWith('[/tex]')) {
                cleanLatex = `$${cleanLatex.slice(5, -6).trim()}$`;
            } else if (!cleanLatex.startsWith('$')) {
                cleanLatex = `$${cleanLatex}$`;
            }
            sigPreviewText.innerHTML = `<span style="color:${safeColor}; font-weight:600;">${escapeHtml(text)}</span>`;
            if (sigLatexBadge) sigLatexBadge.textContent = cleanLatex;
            return;
        }

        const safeText = escapeHtml(text.replace(/[\\$]/g, ''));
        const rawText = text.replace(/[\\$]/g, '');
        let visualHtml = `<span style="color:${safeColor};">${safeText}</span>`;
        let latexCode = `\\text{${rawText}}`;
        if (style === 'bold') { visualHtml = `<b style="color:${safeColor};">${safeText}</b>`; latexCode = `\\textbf{${rawText}}`; }
        else if (style === 'italic') { visualHtml = `<i style="color:${safeColor};">${safeText}</i>`; latexCode = `\\textit{${rawText}}`; }
        else if (style === 'bolditalic') { visualHtml = `<b><i style="color:${safeColor};">${safeText}</i></b>`; latexCode = `\\textbf{\\textit{${rawText}}}`; }
        else if (style === 'underline') { visualHtml = `<u style="color:${safeColor};">${safeText}</u>`; latexCode = `\\underline{\\text{${rawText}}}`; }
        else if (style === 'boldunderline') { visualHtml = `<b><u style="color:${safeColor};">${safeText}</u></b>`; latexCode = `\\underline{\\textbf{${rawText}}}`; }

        sigPreviewText.innerHTML = visualHtml;
        if (sigLatexBadge) sigLatexBadge.textContent = `$\\color{${safeColor}}{${latexCode}}$`;
    }

    function saveSigConfig() {
        if (!sigEnabled || !sigText || !sigColor || !sigStyle) return;
        chrome.storage.local.set({
            sigEnabled: sigEnabled.checked,
            sigText: (sigText.value || '').trim() || 'Admin',
            sigColor: (sigColor.value || '').trim() || '#2563eb',
            sigStyle: sigStyle.value || 'normal'
        });
        syncSigControlsUI();
        updateSigPreview();
    }

    if (sigEnabled) {
        sigEnabled.addEventListener('change', () => {
            if (sigConfigArea) sigConfigArea.style.display = sigEnabled.checked ? 'flex' : 'none';
            saveSigConfig();
        });
    }
    if (sigText) sigText.addEventListener('input', saveSigConfig);
    if (sigColor) sigColor.addEventListener('input', saveSigConfig);
    if (sigColorPicker) {
        sigColorPicker.addEventListener('input', () => {
            if (sigColor) sigColor.value = sigColorPicker.value;
            saveSigConfig();
        });
    }
    sigSwatchBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (sigColor) sigColor.value = btn.dataset.color;
            saveSigConfig();
        });
    });
    sigStyleBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const flag = btn.dataset.sigFlag;
            const flags = parseSigStyleFlags(sigStyle?.value || 'normal');
            flags[flag] = !flags[flag];
            // Hoidap247 LaTeX supports bold+italic or bold+underline cleanly
            if (flag === 'italic' && flags.italic) flags.underline = false;
            if (flag === 'underline' && flags.underline) flags.italic = false;
            if (sigStyle) sigStyle.value = composeSigStyle(flags);
            saveSigConfig();
        });
    });

    // 12. Mode Switcher (Task Config vs Auto Vote) - Segmented Control + Legacy Compatibility
    const switchTask = document.getElementById('switchTaskConfig');
    const switchVote = document.getElementById('switchAutoVote');
    const configCard = document.getElementById('configCard');
    const autoVoteCard = document.getElementById('autoVoteCard');
    const modeFlipToggle = document.getElementById('modeFlipToggle');
    const taskBadge = document.getElementById('taskModeBadge');
    const voteBadge = document.getElementById('voteModeBadge');
    const lblTask = document.getElementById('lblTask');
    const lblVote = document.getElementById('lblVote');
    const segmentTaskBtn = document.getElementById('segmentTaskBtn');
    const segmentVoteBtn = document.getElementById('segmentVoteBtn');

    function selectExtTab(tab, userInitiated = false) {
        const isVote = (tab === 'vote');

        if (switchTask) switchTask.classList.toggle('active', !isVote);
        if (switchVote) switchVote.classList.toggle('active', isVote);

        if (taskBadge) taskBadge.textContent = isVote ? 'CHỌN CHẾ ĐỘ' : 'ĐANG CHỌN';
        if (voteBadge) voteBadge.textContent = isVote ? 'ĐANG CHỌN' : 'CHỌN CHẾ ĐỘ';

        if (modeFlipToggle) modeFlipToggle.checked = isVote;

        if (lblTask) lblTask.classList.toggle('active', !isVote);
        if (lblVote) lblVote.classList.toggle('active', isVote);

        // Sync segmented control buttons smoothly
        if (segmentTaskBtn) {
            segmentTaskBtn.className = 'mode-segment-btn' + (isVote ? '' : ' active-task');
        }
        if (segmentVoteBtn) {
            segmentVoteBtn.className = 'mode-segment-btn' + (isVote ? ' active-vote' : '');
        }

        chrome.storage.local.set({ activeExtTab: isVote ? 'vote' : 'task' });

        // Nếu người dùng chủ động chuyển tab khi mọi tiến trình đã dừng, tự đóng Terminal cũ để hiện ngay tab mới
        const termSec = document.getElementById('terminalSection');
        const wasTermOpen = Boolean(termSec && termSec.style.display === 'flex');
        if (userInitiated && wasTermOpen && !isRunning && !isVoteRunning && !isDailyQuizRunning) {
            stopDailyQuiz(true);
            exitTerminalAndRestore();
            return;
        }

        const isTermOpen = Boolean(termSec && termSec.style.display === 'flex');
        const isVoteTermActive = isTermOpen && Boolean(document.getElementById('loopCounterUi')?.textContent?.includes('VOTE'));
        const bypassCommentCard = document.getElementById('bypassCommentCard');

        if (configCard) {
            configCard.style.display = (!isVote && !isTermOpen) ? 'block' : 'none';
            if (!isVote && !isTermOpen) configCard.classList.add('card-fade-anim');
        }
        if (autoVoteCard) {
            const showVoteCard = isVote && (!isTermOpen || isVoteTermActive);
            autoVoteCard.style.display = showVoteCard ? 'block' : 'none';
            if (showVoteCard && !isTermOpen) autoVoteCard.classList.add('card-fade-anim');
        }
        if (bypassCommentCard) {
            bypassCommentCard.style.display = (!isVote && !isTermOpen) ? 'flex' : 'none';
        }

        // Synchronize start, manual geometry draw, daily quiz & auto vote buttons safely
        if (startBtn) {
            startBtn.style.display = (!isVote && !isTermOpen) ? 'flex' : 'none';
        }
        if (manualGeometryDrawBtn) {
            manualGeometryDrawBtn.style.display = (!isVote && !isTermOpen) ? 'flex' : 'none';
        }
        if (dailyQuizBtn) {
            dailyQuizBtn.style.display = (!isVote && !isTermOpen) ? 'flex' : 'none';
        }

        syncAutoVoteUIState();
    }

    // Segmented control event bindings
    if (segmentTaskBtn) segmentTaskBtn.addEventListener('click', () => selectExtTab('task', true));
    if (segmentVoteBtn) segmentVoteBtn.addEventListener('click', () => selectExtTab('vote', true));

    // Legacy event bindings (kept for backward compat)
    if (switchTask) switchTask.addEventListener('click', () => selectExtTab('task', true));
    if (switchVote) switchVote.addEventListener('click', () => selectExtTab('vote', true));
    if (modeFlipToggle) {
        modeFlipToggle.addEventListener('change', (e) => {
            selectExtTab(e.target.checked ? 'vote' : 'task', true);
        });
    }
    if (lblTask) lblTask.addEventListener('click', () => selectExtTab('task', true));
    if (lblVote) lblVote.addEventListener('click', () => selectExtTab('vote', true));

    chrome.storage.local.get(['activeExtTab'], (data) => {
        if (data.activeExtTab === 'vote') {
            selectExtTab('vote');
        } else {
            selectExtTab('task');
        }
    });

    // 13. Smart Filter v3.0 Configuration, Tags, Presets & Live Tester
    const kwTextarea = document.getElementById('smartFilterKeywords');
    const kwInput = document.getElementById('sfKeywordInput');
    const addIncBtn = document.getElementById('sfAddIncludeBtn');
    const addExcBtn = document.getElementById('sfAddExcludeBtn');
    const tagsContainer = document.getElementById('sfTagsList');
    const sfMinWordsEl = document.getElementById('sfMinWords');
    const sfMaxWordsEl = document.getElementById('sfMaxWords');
    const SF_CHIP_IDS = [
        'sfGeometry', 'sfOnlyGeometry', 'sfProve',
        'sfSkipMultiChoice', 'sfOnlyMultiChoice',
        'sfShort', 'sfLong', 'sfLinks', 'sfEnglish',
        'sfCode', 'sfImageOnly', 'sfOnlyImage'
    ];

    function syncChipVisual(id, isChecked) {
        const input = document.getElementById(id);
        if (!input) return;
        if (isChecked !== undefined) input.checked = !!isChecked;
        const parentLabel = input.closest('.filter-chip-card');
        if (parentLabel) {
            parentLabel.classList.toggle('active', input.checked);
        }
    }

    function syncAllChipsVisual() {
        SF_CHIP_IDS.forEach(id => syncChipVisual(id));
    }

    function saveFilterConfig() {
        chrome.storage.local.set({
            smartFilterKeywords: kwTextarea?.value || '',
            sfGeometry: document.getElementById('sfGeometry')?.checked || false,
            sfOnlyGeometry: document.getElementById('sfOnlyGeometry')?.checked || false,
            sfProve: document.getElementById('sfProve')?.checked || false,
            sfSkipMultiChoice: document.getElementById('sfSkipMultiChoice')?.checked || false,
            sfOnlyMultiChoice: document.getElementById('sfOnlyMultiChoice')?.checked || false,
            sfShort: document.getElementById('sfShort')?.checked || false,
            sfLong: document.getElementById('sfLong')?.checked || false,
            sfLinks: document.getElementById('sfLinks')?.checked || false,
            sfEnglish: document.getElementById('sfEnglish')?.checked || false,
            sfCode: document.getElementById('sfCode')?.checked || false,
            sfImageOnly: document.getElementById('sfImageOnly')?.checked || false,
            sfOnlyImage: document.getElementById('sfOnlyImage')?.checked || false,
            sfMinWords: sfMinWordsEl?.value || '',
            sfMaxWords: sfMaxWordsEl?.value || ''
        });
    }

    function renderFilterTags() {
        if (!tagsContainer || !kwTextarea) return;
        tagsContainer.innerHTML = '';
        const raw = kwTextarea.value || '';
        const tokens = raw.split(',').map(s => s.trim()).filter(Boolean);
        tokens.forEach(tok => {
            const isInc = tok.startsWith('+');
            const isExc = tok.startsWith('-');
            const chip = document.createElement('span');
            chip.className = `filter-tag-chip ${isInc ? 'include' : (isExc ? 'exclude' : '')}`;
            chip.textContent = tok + ' ';
            const removeBtn = document.createElement('span');
            removeBtn.className = 'remove-tag';
            removeBtn.textContent = '×';
            removeBtn.style.cursor = 'pointer';
            removeBtn.style.marginLeft = '4px';
            removeBtn.onclick = (e) => {
                e.stopPropagation();
                const newTokens = tokens.filter(t => t !== tok);
                kwTextarea.value = newTokens.join(', ');
                saveFilterConfig();
                renderFilterTags();
            };
            chip.appendChild(removeBtn);
            tagsContainer.appendChild(chip);
        });
    }

    function addFilterTag(prefix) {
        if (!kwInput || !kwTextarea) return;
        const val = kwInput.value.trim().replace(/^[\+\-]/, '');
        if (!val) return;
        const currentTokens = (kwTextarea.value || '').split(',').map(s => s.trim()).filter(Boolean);
        const tokenToAdd = `${prefix}${val}`;
        if (!currentTokens.includes(tokenToAdd)) {
            currentTokens.push(tokenToAdd);
            kwTextarea.value = currentTokens.join(', ');
            saveFilterConfig();
            renderFilterTags();
        }
        kwInput.value = '';
    }

    if (addIncBtn) addIncBtn.addEventListener('click', () => addFilterTag('+'));
    if (addExcBtn) addExcBtn.addEventListener('click', () => addFilterTag('-'));
    if (kwInput) {
        kwInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addFilterTag('+');
            }
        });
    }
    if (kwTextarea) {
        kwTextarea.addEventListener('input', () => {
            saveFilterConfig();
            renderFilterTags();
        });
    }

    document.querySelectorAll('.filter-preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const preset = btn.dataset.preset;
            const sfGeo = document.getElementById('sfGeometry');
            const sfOnlyGeo = document.getElementById('sfOnlyGeometry');
            const sfPrv = document.getElementById('sfProve');
            const sfSkipMc = document.getElementById('sfSkipMultiChoice');
            const sfOnlyMc = document.getElementById('sfOnlyMultiChoice');
            const sfSho = document.getElementById('sfShort');
            const sfLng = document.getElementById('sfLong');
            const sfImg = document.getElementById('sfImageOnly');
            const sfOnly = document.getElementById('sfOnlyImage');
            const sfCod = document.getElementById('sfCode');

            // Reset conflicting positive filters first
            if (sfOnlyGeo) sfOnlyGeo.checked = false;
            if (sfOnlyMc) sfOnlyMc.checked = false;
            if (sfSkipMc) sfSkipMc.checked = false;

            if (preset === 'quick-choice') {
                if (sfGeo) sfGeo.checked = true;
                if (sfPrv) sfPrv.checked = true;
                if (sfSho) sfSho.checked = false;
                if (sfLng) sfLng.checked = true;
                if (sfCod) sfCod.checked = true;
            } else if (preset === 'only-choice') {
                if (sfOnlyMc) sfOnlyMc.checked = true;
                if (sfGeo) sfGeo.checked = false;
                if (sfPrv) sfPrv.checked = true;
            } else if (preset === 'short-essay') {
                if (sfGeo) sfGeo.checked = true;
                if (sfPrv) sfPrv.checked = false;
                if (sfSho) sfSho.checked = true;
                if (sfLng) sfLng.checked = true;
                if (sfSkipMc) sfSkipMc.checked = true;
            } else if (preset === 'only-geometry') {
                if (sfGeo) sfGeo.checked = false;
                if (sfOnlyGeo) sfOnlyGeo.checked = true;
                if (sfPrv) sfPrv.checked = false;
            } else if (preset === 'no-geo') {
                if (sfGeo) sfGeo.checked = true;
                if (sfOnlyGeo) sfOnlyGeo.checked = false;
                if (sfPrv) sfPrv.checked = false;
            } else if (preset === 'images-only') {
                if (sfOnly) sfOnly.checked = true;
                if (sfImg) sfImg.checked = false;
            } else if (preset === 'reset') {
                SF_CHIP_IDS.forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.checked = false;
                });
                if (kwTextarea) kwTextarea.value = '';
                if (sfMinWordsEl) sfMinWordsEl.value = '';
                if (sfMaxWordsEl) sfMaxWordsEl.value = '';
            }
            syncAllChipsVisual();
            saveFilterConfig();
            renderFilterTags();
        });
    });

    SF_CHIP_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', () => {
                // Mutual exclusion between opposite chips
                if (id === 'sfGeometry' && el.checked) syncChipVisual('sfOnlyGeometry', false);
                if (id === 'sfOnlyGeometry' && el.checked) syncChipVisual('sfGeometry', false);
                if (id === 'sfSkipMultiChoice' && el.checked) syncChipVisual('sfOnlyMultiChoice', false);
                if (id === 'sfOnlyMultiChoice' && el.checked) syncChipVisual('sfSkipMultiChoice', false);
                if (id === 'sfImageOnly' && el.checked) syncChipVisual('sfOnlyImage', false);
                if (id === 'sfOnlyImage' && el.checked) syncChipVisual('sfImageOnly', false);
                syncChipVisual(id);
                saveFilterConfig();
            });
        }
    });
    if (kwTextarea) {
        kwTextarea.addEventListener('input', saveFilterConfig);
    }
    if (sfMinWordsEl) sfMinWordsEl.addEventListener('input', saveFilterConfig);
    if (sfMaxWordsEl) sfMaxWordsEl.addEventListener('input', saveFilterConfig);

    // Live Smart Filter Tester
    const sfTestInput = document.getElementById('sfTestInput');
    const sfTestRunBtn = document.getElementById('sfTestRunBtn');
    const sfTestResult = document.getElementById('sfTestResult');
    if (sfTestRunBtn && sfTestInput && sfTestResult) {
        const runFilterTest = () => {
            const sample = (sfTestInput.value || '').trim();
            if (!sample) {
                sfTestResult.style.display = 'block';
                sfTestResult.innerHTML = `<span style="color:#fbbf24;">⚠️ Nhập câu hỏi mẫu để kiểm thử bộ lọc!</span>`;
                return;
            }
            const presets = {
                skipGeometry: !!document.getElementById('sfGeometry')?.checked,
                onlyGeometry: !!document.getElementById('sfOnlyGeometry')?.checked,
                skipProve: !!document.getElementById('sfProve')?.checked,
                skipMultiChoice: !!document.getElementById('sfSkipMultiChoice')?.checked,
                onlyMultiChoice: !!document.getElementById('sfOnlyMultiChoice')?.checked,
                skipShort: !!document.getElementById('sfShort')?.checked,
                skipLong: !!document.getElementById('sfLong')?.checked,
                skipLinks: !!document.getElementById('sfLinks')?.checked,
                skipEnglish: !!document.getElementById('sfEnglish')?.checked,
                skipCode: !!document.getElementById('sfCode')?.checked,
                skipImageOnly: !!document.getElementById('sfImageOnly')?.checked,
                onlyWithImage: !!document.getElementById('sfOnlyImage')?.checked
            };
            const minW = parseInt(sfMinWordsEl?.value || '0', 10) || 0;
            const maxW = parseInt(sfMaxWordsEl?.value || '0', 10) || 0;
            const evalRes = SmartFilter.evaluateQuestion(sample, kwTextarea?.value || '', {
                hasImage: false,
                presets,
                minWords: minW,
                maxWords: maxW
            });
            const tags = SmartFilter.classifyQuestion ? SmartFilter.classifyQuestion(sample, false) : [];
            const tagBadges = tags.map(t => `<span style="background:rgba(56,189,248,0.14);color:#7dd3fc;padding:1px 5px;border-radius:4px;font-size:8.5px;font-weight:700;">${t}</span>`).join(' ');
            sfTestResult.style.display = 'block';
            if (evalRes.allowed) {
                sfTestResult.style.borderColor = 'rgba(16,185,129,0.45)';
                sfTestResult.innerHTML = `<div style="color:#34d399;font-weight:700;">✅ HỢP LỆ (Pass • ${evalRes.details.wordCount} từ • Score ${evalRes.score}%)</div><div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap;">${tagBadges}</div>`;
            } else {
                sfTestResult.style.borderColor = 'rgba(239,68,68,0.45)';
                sfTestResult.innerHTML = `<div style="color:#f87171;font-weight:700;">⛔ BỊ LOẠI: ${evalRes.reason} (${evalRes.details.wordCount} từ)</div><div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap;">${tagBadges}</div>`;
            }
        };
        sfTestRunBtn.addEventListener('click', runFilterTest);
        sfTestInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                runFilterTest();
            }
        });
    }

    // 14. Terminal Details Toggle
    const toggleDetailsBtn = document.getElementById('toggleTerminalDetailsBtn');
    let isCompactTerminal = false;
    if (toggleDetailsBtn) {
        toggleDetailsBtn.addEventListener('click', () => {
            isCompactTerminal = !isCompactTerminal;
            const tb = document.getElementById('terminalBody');
            if (tb) {
                tb.classList.toggle('compact-view', isCompactTerminal);
            }
            toggleDetailsBtn.textContent = isCompactTerminal ? '👁️ Tất cả' : '👁️ Chi tiết';
        });
    }

    const customPromptEl = document.getElementById('customPrompt');
    if (customPromptEl) {
        customPromptEl.addEventListener('input', () => {
            chrome.storage.local.set({ customPrompt: customPromptEl.value });
        });
    }

    const submitSpeedSelect = document.getElementById('submitSpeedSelect');
    if (submitSpeedSelect) {
        submitSpeedSelect.addEventListener('change', () => {
            chrome.storage.local.set({ submitSpeed: submitSpeedSelect.value });
        });
    }

    const geometryDrawToggle = document.getElementById('geometryDrawToggle');
    const geometryDrawModeBar = document.getElementById('geometryDrawModeBar');
    const geometryDrawModeInput = document.getElementById('geometryDrawModeInput');
    const geoModePills = document.querySelectorAll('#geometryDrawModeBar .geo-mode-pill');

    function syncGeometryModeUI(modeVal, isEnabled) {
        const cleanMode = modeVal === 'always' ? 'always' : 'auto';
        if (geometryDrawModeInput) geometryDrawModeInput.value = cleanMode;
        geoModePills.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.geoMode === cleanMode);
        });
        if (geometryDrawModeBar) {
            geometryDrawModeBar.classList.toggle('is-disabled', isEnabled === false);
        }
    }

    if (geometryDrawToggle) {
        geometryDrawToggle.addEventListener('change', (e) => {
            const on = e.target.checked;
            chrome.storage.local.set({ geometryDrawEnabled: on });
            if (geometryDrawModeBar) {
                geometryDrawModeBar.classList.toggle('is-disabled', !on);
            }
        });
    }

    geoModePills.forEach(btn => {
        btn.addEventListener('click', () => {
            const chosen = btn.dataset.geoMode === 'always' ? 'always' : 'auto';
            syncGeometryModeUI(chosen, geometryDrawToggle ? geometryDrawToggle.checked : true);
            chrome.storage.local.set({ geometryDrawMode: chosen });
        });
    });

    const bypassCommentToggle = document.getElementById('bypassCommentToggle');
    if (bypassCommentToggle) {
        bypassCommentToggle.addEventListener('change', (e) => {
            if (!extUser || !extUser.idToken) {
                e.target.checked = !e.target.checked;
                requireExtAuth('Bypass bộ lọc từ cấm');
                return;
            }
            const enabled = e.target.checked;
            chrome.storage.local.set({ bypassComment: enabled });

            // Gửi tin nhắn đồng bộ tức thời 0ms tới tất cả các tab Hoidap247 đang mở
            if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
                chrome.tabs.query({ url: "*://*.hoidap247.com/*" }, (tabs) => {
                    if (tabs && tabs.length > 0) {
                        tabs.forEach(t => {
                            if (t.id) {
                                chrome.tabs.sendMessage(t.id, {
                                    type: 'HD247_BYPASS_COMMENT_SET',
                                    enabled: enabled
                                }).catch(() => { });
                            }
                        });
                    }
                });
            }
        });
    }

    // Features Lock Application Engine
    function applyFeaturesLock(locks) {
        if (!locks) return;
        const globalLock = locks.globalLock === true;
        const lockMsg = locks.lockMessage || 'Hệ thống đang tạm khóa để bảo trì hoặc nâng cấp. Vui lòng quay lại sau!';

        const globalOverlay = document.getElementById('globalLockOverlay');
        const globalMsgEl = document.getElementById('globalLockMessage');
        const interactiveWrapper = document.getElementById('interactiveSectionsWrapper');
        const statusText = document.getElementById('statusText');

        if (globalOverlay) {
            globalOverlay.style.display = globalLock ? 'block' : 'none';
            if (globalMsgEl) globalMsgEl.textContent = lockMsg;
        }

        if (interactiveWrapper) {
            if (globalLock) {
                interactiveWrapper.style.opacity = '0.12';
                interactiveWrapper.style.pointerEvents = 'none';
                interactiveWrapper.style.filter = 'blur(2px)';
            } else {
                interactiveWrapper.style.opacity = '1';
                interactiveWrapper.style.pointerEvents = 'auto';
                interactiveWrapper.style.filter = 'none';
            }
        }

        if (statusText) {
            if (globalLock) {
                statusText.textContent = 'Đã Khóa • Chờ mở khóa';
                statusText.style.color = '#f87171';
            } else if (statusText.textContent === 'Đã Khóa • Chờ mở khóa') {
                statusText.textContent = 'Sẵn sàng • Chờ khởi động';
                statusText.style.color = 'var(--text-secondary)';
            }
        }

        // Granular feature locks (only apply when not globalLock)
        const taskLockOverlay = document.getElementById('taskConfigLockOverlay');
        if (taskLockOverlay) {
            taskLockOverlay.style.display = (!globalLock && locks.lockTaskConfig === true) ? 'flex' : 'none';
        }

        const autoVoteLockOverlay = document.getElementById('autoVoteLockOverlay');
        if (autoVoteLockOverlay) {
            autoVoteLockOverlay.style.display = (!globalLock && locks.lockAutoVote === true) ? 'flex' : 'none';
        }

        const bypassLockOverlay = document.getElementById('bypassLockOverlay');
        if (bypassLockOverlay) {
            bypassLockOverlay.style.display = (!globalLock && locks.lockBypass === true) ? 'flex' : 'none';
            if (bypassCommentToggle) bypassCommentToggle.disabled = (!globalLock && locks.lockBypass === true);
        }

        const smartFilterLock = document.getElementById('smartFilterLock');
        if (smartFilterLock && !globalLock && locks.lockSmartFilter === true) {
            smartFilterLock.style.display = 'flex';
            const lockText = smartFilterLock.querySelector('span:last-child');
            if (lockText) lockText.textContent = 'BỘ LỌC TẠM KHÓA BỞI ADMIN';
        }

        const dqBtn = document.getElementById('dailyQuizBtn');
        if (dqBtn && !globalLock && locks.lockDailyQuiz === true) {
            dqBtn.style.opacity = '0.4';
            dqBtn.style.pointerEvents = 'none';
            dqBtn.title = 'Tính năng Điểm Danh đang tạm khóa';
        } else if (dqBtn) {
            dqBtn.style.opacity = '1';
            dqBtn.style.pointerEvents = 'auto';
            dqBtn.title = '🎁 Điểm Danh';
        }

        const geoLockOverlay = document.getElementById('geometryDrawLockOverlay');
        if (geoLockOverlay) {
            const isGeoLocked = !globalLock && (locks.lockGeometryDraw === true || cloudConfig.betaGeometryDraw?.enabled === false);
            geoLockOverlay.style.display = isGeoLocked ? 'flex' : 'none';
            if (geometryDrawToggle) geometryDrawToggle.disabled = isGeoLocked;
        }
    }
    window.applyFeaturesLock = applyFeaturesLock;

    // Listen to realtime storage changes for featuresLock
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.extFeaturesLock || changes.extBetaGeometryDraw)) {
            if (changes.extBetaGeometryDraw?.newValue) {
                cloudConfig.betaGeometryDraw = changes.extBetaGeometryDraw.newValue;
            }
            applyFeaturesLock(changes.extFeaturesLock ? changes.extFeaturesLock.newValue : featuresLock);
        }
    });

    // Load saved settings from Chrome Storage
    chrome.storage.local.get([
        'sigEnabled', 'sigText', 'sigColor', 'sigStyle',
        'smartFilterKeywords', 'sfGeometry', 'sfOnlyGeometry', 'sfProve',
        'sfSkipMultiChoice', 'sfOnlyMultiChoice', 'sfShort', 'sfLong',
        'sfLinks', 'sfEnglish', 'sfCode', 'sfImageOnly', 'sfOnlyImage',
        'sfMinWords', 'sfMaxWords',
        'louisagaAdvancedMode', 'louisagaReasoningAdvance', 'louisagaAutoRouterMode', 'louisagaDirectModel', 'customPrompt', 'submitSpeed', 'bypassComment',
        'geometryDrawEnabled', 'geometryDrawMode', 'geometryInsertPos', 'extBetaGeometryDraw', 'extBetaAutoRouter', 'extFeaturesLock'
    ], (data) => {
        if (data.extBetaGeometryDraw) {
            cloudConfig.betaGeometryDraw = data.extBetaGeometryDraw;
        }
        if (data.extBetaAutoRouter) {
            cloudConfig.betaAutoRouter = data.extBetaAutoRouter;
        }
        const isGeoEnabled = data.geometryDrawEnabled !== false;
        if (geometryDrawToggle) {
            geometryDrawToggle.checked = isGeoEnabled;
        }
        syncGeometryModeUI(data.geometryDrawMode || 'auto', isGeoEnabled);
        if (sfMinWordsEl && data.sfMinWords !== undefined) sfMinWordsEl.value = data.sfMinWords;
        if (sfMaxWordsEl && data.sfMaxWords !== undefined) sfMaxWordsEl.value = data.sfMaxWords;
        if (data.extFeaturesLock) {
            applyFeaturesLock(data.extFeaturesLock);
        }
        if (data.submitSpeed && submitSpeedSelect) {
            submitSpeedSelect.value = data.submitSpeed;
        }
        if (bypassCommentToggle) {
            const isBypass = data.bypassComment !== false;
            bypassCommentToggle.checked = isBypass;
        }
        if (data.sigEnabled && sigEnabled) { sigEnabled.checked = true; if (sigConfigArea) sigConfigArea.style.display = 'flex'; }
        if (data.sigText && sigText) sigText.value = data.sigText;
        if (data.sigColor && sigColor) sigColor.value = data.sigColor;
        if (data.sigStyle && sigStyle) sigStyle.value = data.sigStyle;
        syncSigControlsUI();
        updateSigPreview();

        if (data.customPrompt !== undefined && customPromptEl) {
            customPromptEl.value = data.customPrompt;
        }

        if (data.louisagaAdvancedMode !== undefined) setLouisagaAdvancedMode(data.louisagaAdvancedMode);
        if (data.louisagaReasoningAdvance !== undefined) setLouisagaReasoningAdvance(data.louisagaReasoningAdvance);
        if (data.louisagaAutoRouterMode !== undefined) setLouisagaAutoRouterMode(data.louisagaAutoRouterMode);
        if (data.louisagaDirectModel !== undefined) setLouisagaDirectModel(data.louisagaDirectModel);
        updateModelDropdown(extUser, isRunning, isVoteRunning, isDailyQuizRunning);

        const sfKw = document.getElementById('smartFilterKeywords');
        if (data.smartFilterKeywords !== undefined && sfKw) sfKw.value = data.smartFilterKeywords;

        SF_CHIP_IDS.forEach(id => {
            if (data[id] !== undefined) {
                syncChipVisual(id, data[id]);
            } else {
                syncChipVisual(id);
            }
        });

        renderFilterTags();
    });

        // 13. Bug Report, Hoidap247 Bug Bounty, History, Blog & Website Navigation
        const openBugReportBtn = document.getElementById('openBugReportBtn');
        if (openBugReportBtn) openBugReportBtn.onclick = () => {
            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/report' });
        };
        const openHoidapBugBtn = document.getElementById('openHoidapBugBtn');
        if (openHoidapBugBtn) openHoidapBugBtn.onclick = () => {
            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/hoidap-bug' });
        };
        const openHistoryBtn = document.getElementById('openHistoryBtn');
        if (openHistoryBtn) openHistoryBtn.onclick = () => {
            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/history.html' });
        };
        const openBlogBtn = document.getElementById('openBlogBtn');
        if (openBlogBtn) openBlogBtn.onclick = () => {
            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/blog' });
        };
        const openWebsiteBtn = document.getElementById('openWebsiteBtn');
        if (openWebsiteBtn) openWebsiteBtn.onclick = () => {
            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/' });
        };

        // 15. Staff Developer Console (2 Editions: Admin & CTV — Compact, Practical, Abortable)
        const devHeaderBar = document.getElementById('devConsoleHeaderBar');
        const devCollapsible = document.getElementById('devConsoleCollapsible');
        const devCollapseBtn = document.getElementById('devConsoleCollapseBtn');
        const devQuickStopBtn = document.getElementById('devQuickStopAllBtn');
        const devConsoleDot = document.getElementById('devConsoleDot');
        const devOutBox = document.getElementById('devConsoleOutputBox');
        const devOutTitle = document.getElementById('devConsoleOutputTitle');
        const devOutPre = document.getElementById('devConsoleOutput');
        const devAbortBtn = document.getElementById('devConsoleAbortBtn');
        const devCopyBtn = document.getElementById('devConsoleCopyBtn');
        const devCloseOutBtn = document.getElementById('devConsoleCloseOutBtn');
        const devOpenAdminPanelBtn = document.getElementById('devOpenAdminPanelBtn');
        const devViewConfigBtn = document.getElementById('devViewConfigBtn');

        let _devTaskController = null;
        let _devExpanded = false;

        function setDevBusy(busy, title = '') {
            if (devConsoleDot) devConsoleDot.classList.toggle('is-busy', busy);
            if (devAbortBtn) devAbortBtn.style.display = busy ? 'inline-block' : 'none';
            if (title && devOutTitle) devOutTitle.textContent = title;
        }

                function showDevOutput(title, content, busy = false) {
                    if (devOutBox) devOutBox.style.display = 'block';
                    if (devOutTitle) devOutTitle.textContent = title;
                    if (devOutPre) devOutPre.textContent = content;
                    setDevBusy(busy);
                }

                function abortDevTask(silent = false) {
                    if (_devTaskController) {
                        try { _devTaskController.abort(); } catch (_) { }
                        _devTaskController = null;
                        setDevBusy(false);
                        if (!silent) {
                            showDevOutput('Đã hủy tác vụ Console', '⏹️ Đã dừng tác vụ đang chạy theo yêu cầu.');
                        }
                    }
            }

                function forceStopEverything() {
                    abortDevTask(true);
                    try { if (isRunning) stopAutoPilot(); } catch (_) { }
                    try { if (isDailyQuizRunning) stopDailyQuiz(true); } catch (_) { }
                    try { if (isVoteRunning) stopAutoVote(); } catch (_) { }
                    try {
                const termSec = document.getElementById('terminalSection');
                if (termSec && termSec.style.display === 'flex') {
                    exitTerminalAndRestore();
                }
            } catch (_) { }
            showToast('⛔ Đã dừng khẩn cấp toàn bộ tiến trình.', 'success');
        }

        async function refreshDevTelemetry() {
            if (!extUser?.idToken) return;
            const effRole = getEffectiveExtRole();
            if (effRole !== 'admin' && effRole !== 'contributor' && effRole !== 'ctv') return;
            const telWorker = document.getElementById('devTelWorker');
            const telKeys = document.getElementById('devTelKeys');
            const telBugs = document.getElementById('devTelBugs');
            const adminBugLbl = document.getElementById('devAdminBugLabel');
            const ctvBugLbl = document.getElementById('devCtvBugLabel');

            try {
                await ensureFreshExtToken();
                const t0 = performance.now();
                const [mRes, bRes] = await Promise.all([
                    fetch(`${BACKEND_SERVER_URL}/api/v2/admin/metrics`, { headers: { Authorization: `Bearer ${extUser.idToken}` } }).catch(() => null),
                    fetch(`${BACKEND_SERVER_URL}/api/v2/admin/bug-reports`, { headers: { Authorization: `Bearer ${extUser.idToken}` } }).catch(() => null)
                ]);
                const ms = Math.round(performance.now() - t0);
                if (telWorker) telWorker.textContent = mRes?.ok ? `Worker: ${ms}ms` : 'Worker: Offline';
                if (mRes?.ok) {
                    const mData = await mRes.json().catch(() => ({}));
                    if (telKeys) telKeys.textContent = `Keys: ${mData.activeKeys ?? 0}/${mData.totalKeys ?? 0} • RPD ${mData.totalRpdToday ?? 0}`;
                }
                if (bRes?.ok) {
                    const bData = await bRes.json().catch(() => ({}));
                    const pending = Number(bData.pendingCount ?? 0);
                    if (telBugs) telBugs.textContent = `Lỗi chờ: ${pending}`;
                    if (adminBugLbl) adminBugLbl.textContent = pending > 0 ? `Báo lỗi (${pending})` : 'Báo lỗi';
                    if (ctvBugLbl) ctvBugLbl.textContent = pending > 0 ? `Duyệt lỗi (${pending})` : 'Duyệt lỗi';
                }
            } catch (_) { }
        }

        function toggleDevCollapsible(forceState) {
            _devExpanded = typeof forceState === 'boolean' ? forceState : !_devExpanded;
            if (devCollapsible) devCollapsible.style.display = _devExpanded ? 'flex' : 'none';
            if (devCollapseBtn) devCollapseBtn.textContent = _devExpanded ? '▴' : '▾';
            if (_devExpanded) refreshDevTelemetry();
        }

            if (devHeaderBar) {
                devHeaderBar.addEventListener('click', (e) => {
                    if (e.target.closest('button')) return;
                    toggleDevCollapsible();
                });
            }
            if (devCollapseBtn) devCollapseBtn.addEventListener('click', () => toggleDevCollapsible());
            if (devQuickStopBtn) devQuickStopBtn.addEventListener('click', (e) => { e.stopPropagation(); forceStopEverything(); });
            if (devAbortBtn) devAbortBtn.addEventListener('click', () => abortDevTask(false));
            if (devCloseOutBtn) devCloseOutBtn.addEventListener('click', () => {
                abortDevTask(true);
                if (devOutBox) devOutBox.style.display = 'none';
            });
            if (devCopyBtn) devCopyBtn.addEventListener('click', async () => {
                const txt = devOutPre?.textContent || '';
                if (!txt) return;
                try {
                    await navigator.clipboard.writeText(txt);
                    showToast('Đã sao chép output Console!', 'success');
                } catch (_) {
                    showToast('Không thể sao chép!', 'error');
                }
        });
        if (devOpenAdminPanelBtn) {
            devOpenAdminPanelBtn.addEventListener('click', () => {
                chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/admin.html' });
            });
        }
        if (devViewConfigBtn) {
            devViewConfigBtn.addEventListener('click', () => {
                if (devOutBox && devOutBox.style.display === 'block' && devOutTitle?.textContent === 'Cloud Config JSON') {
                    devOutBox.style.display = 'none';
                    return;
                }
                showDevOutput('Cloud Config JSON', JSON.stringify({
                    version: chrome.runtime?.getManifest?.().version || '2.0.1',
                    backendUrl: BACKEND_SERVER_URL,
                    autoRouter: cloudConfig.betaAutoRouter,
                    geometryDraw: cloudConfig.betaGeometryDraw,
                    planQuotas,
                    featuresLock: cloudConfig.featuresLock
                }, null, 2));
            });
        }

        async function runDevAction(action) {
            if (action === 'stop-all') {
                forceStopEverything();
                return;
            }
            if (action === 'export-logs') {
                const manifestVer = chrome.runtime?.getManifest?.().version || '2.0.1';
                const logs = document.getElementById('terminalBody')?.innerText || '(Trống)';
                const report = [
                    `=== Hoidap247 Automation Diagnostic Log ===`,
                    `Time: ${new Date().toISOString()}`,
                    `Version: v${manifestVer} | Role: ${getEffectiveExtRole()}`,
                    `Backend: ${BACKEND_SERVER_URL}`,
                    `--- TERMINAL ---`,
                    logs
                ].join('\n');
                const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `hd247-log-${Date.now()}.txt`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 4000);
                showToast('Đã xuất file log chẩn đoán!', 'success');
                return;
            }

        abortDevTask(true);
        const controller = new AbortController();
        _devTaskController = controller;

        try {
            if (action === 'sync-admin' || action === 'sync-ctv') {
                showDevOutput('Sync Cloud Config', '⏳ Đang đồng bộ cấu hình từ máy chủ...', true);
                let flushed = false;
                if (action === 'sync-admin' && extUser?.idToken) {
                    await ensureFreshExtToken();
                    const flushRes = await fetch(`${ BACKEND_SERVER_URL }/api/v2 / admin / cache / flush`, {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${ extUser.idToken } ` },
                        signal: controller.signal
                    });
                    flushed = flushRes.ok;
                }
                await loadCloudConfig(() => updateModelDropdown(extUser, isRunning, isVoteRunning, isDailyQuizRunning));
                await refreshDevTelemetry();
                showDevOutput('Sync Cloud Config', `✅ Đồng bộ thành công!${ flushed ? '\n• Đã xóa cache Worker (flush).' : '' } \n• AutoRouter: ${ cloudConfig.betaAutoRouter?.enabled !== false ? 'ON' : 'OFF' } \n• GeoAI: ${ cloudConfig.betaGeometryDraw?.enabled !== false ? 'ON' : 'OFF' } `);
                return;
            }

                                if (action === 'inspect-tab') {
                                    showDevOutput('Soi trang Hoidap247', '🔍 Đang đọc dữ liệu tab hiện tại...', true);
                                    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
                                    const tab = tabs?.[0];
                                    if (!tab?.id || !tab.url?.includes('hoidap247.com')) {
                                        showDevOutput('Soi trang Hoidap247', '⚠️ Tab hiện tại không phải hoidap247.com.');
                                        return;
                                    }
                                    const [{ result }] = await chrome.scripting.executeScript({
                                        target: { tabId: tab.id },
                                        func: () => {
                                            const url = location.href;
                                            const qidMatch = url.match(/\/(?:cau-hoi|answer_question)\/(\d+)/i);
                                            const breadcrumb = Array.from(document.querySelectorAll('.breadcrumb a, .bread-crumb a, .tag-subject, .subject-name')).map(e => e.textContent.trim()).filter(Boolean).slice(0, 4);
                                            const qEl = document.querySelector('.question-content, .detail-question, .content-question, .ask-content, h1');
                                            const qText = (qEl?.textContent || '').replace(/\s+/g, ' ').trim();
                                            const imgs = Array.from(document.querySelectorAll('.question-content img, .detail-question img, .content-question img')).length;
                                            const hasEditor = Boolean(document.querySelector('iframe[id*="mce"], .tox-tinymce, textarea[name="content"], #answer_content'));
                                            return { url, qid: qidMatch ? qidMatch[1] : null, breadcrumb, qText: qText.slice(0, 220), imgs, hasEditor };
                                        }
                                    });
                                    const hdNick = await getHoidap247UsernameFromActiveTab().catch(() => '');
                                    let filterLine = 'N/A (mở trang câu hỏi để test SmartFilter)';
                                    if (result?.qText) {
                                        const sfRes = SmartFilter.evaluateQuestion(result.qText, document.getElementById('smartFilterKeywords')?.value || '', {
                                            hasImage: (result.imgs || 0) > 0,
                                            presets: {
                                                skipGeometry: !!document.getElementById('sfGeometry')?.checked,
                                                onlyGeometry: !!document.getElementById('sfOnlyGeometry')?.checked,
                                                skipProve: !!document.getElementById('sfProve')?.checked,
                                                skipMultiChoice: !!document.getElementById('sfSkipMultiChoice')?.checked,
                                                onlyMultiChoice: !!document.getElementById('sfOnlyMultiChoice')?.checked
                                            }
                                    });
                                    filterLine = sfRes.allowed ? `✅ PASS (${sfRes.details.wordCount} từ)` : `⛔ SKIP (${sfRes.reason})`;
                                }
                                showDevOutput('Soi trang Hoidap247', [
                                    `URL: ${result?.url || tab.url}`,
                                    `Question ID: ${result?.qid || 'Trang danh sách'}`,
                                    `Nick HD247: ${hdNick || '(Chưa nhận diện)'}`,
                                    `Tags/Môn: ${(result?.breadcrumb || []).join(' › ') || '-'}`,
                                    `Ảnh đề: ${result?.imgs ?? 0} | TinyMCE: ${result?.hasEditor ? 'Có' : 'Không'}`,
                                    `SmartFilter: ${filterLine}`,
                                    result?.qText ? `Preview: "${result.qText.slice(0, 110)}..."` : ''
                                ].filter(Boolean).join('\n'));
                                return;
                            }

                                if (action === 'test-ai') {
                                    showDevOutput('Test AI Gateway', '⚡ Đang gọi /api/v2/ai/solve (nhấn ⏹️ Dừng để hủy)...', true);
                                    await ensureFreshExtToken();
                                        const t0 = performance.now();
                                        const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/ai/solve`, {
                                            method: 'POST',
                                            headers: {
                                                'Content-Type': 'application/json',
                                                Authorization: `Bearer ${extUser?.idToken || ''}`
                                            },
                                            body: JSON.stringify({
                        question: '2 + 3 = ? Chỉ trả lời đúng 1 số.',
                                            subject: 'Toán',
                                            grade: '1',
                                            profile: 'attendance',
                                            isQuiz: true,
                                            stream: false
                                        }),
                                        signal: controller.signal
                                    });
                                    const ms = Math.round(performance.now() - t0);
                                    const data = await res.json().catch(() => ({}));
                                    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
                                    showDevOutput('Test AI Gateway', [
                                        `Trạng thái: ✅ OK (${ms}ms • 0 Usage)`,
                                        `Model: ${data.model || 'Gemini'}`,
                                        `Fallback: ${data.usedFallback ? 'Có' : 'Không'}`,
                                        `Trả lời: ${String(data.answer || '').trim().slice(0, 120)}`
                                    ].join('\n'));
                                    return;
                                }

                        if (action === 'api-health') {
                            showDevOutput('API Keys & Metrics', '🔑 Đang lấy chỉ số live từ Durable Object...', true);
                            await ensureFreshExtToken();
                            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/admin/metrics`, {
                                headers: { Authorization: `Bearer ${extUser?.idToken || ''}` },
                                signal: controller.signal
                            });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
                            const tok = data.tokensToday || {};
                            showDevOutput('API Keys & Metrics', [
                                `Ngày quota (PT): ${data.today || '-'}`,
                                `Keys hoạt động: ${data.activeKeys ?? 0} / ${data.totalKeys ?? 0}`,
                                `RPM hiện tại: ${data.totalRpmNow ?? 0} | RPD hôm nay: ${data.totalRpdToday ?? 0}`,
                                `Auto-Router RPD: ${data.routerRpdToday ?? 0}`,
                                `Token hôm nay: In ${(tok.input || 0).toLocaleString()} • Out ${(tok.output || 0).toLocaleString()}`
                            ].join('\n'));
                            await refreshDevTelemetry();
                            return;
                        }

                        if (action === 'bug-queue') {
                            showDevOutput('Báo cáo lỗi chờ duyệt', '🐛 Đang tải danh sách báo cáo lỗi...', true);
                            await ensureFreshExtToken();
                            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/admin/bug-reports`, {
                                headers: { Authorization: `Bearer ${extUser?.idToken || ''}` },
                                signal: controller.signal
                            });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
                            const pending = (data.items || []).filter(i => i.status === 'pending' || i.status === 'in_progress');
                            const lines = [
                                `Tổng: ${data.total ?? 0} báo cáo | Đang chờ: ${pending.length}`,
                                ...pending.slice(0, 4).map((b, i) => `${i + 1}. [${(b.severity || 'med').toUpperCase()}] ${b.title} (${b.displayName || b.email || 'User'})`),
                                pending.length === 0 ? '✅ Không còn báo cáo lỗi nào đang chờ duyệt!' : '',
                                `→ Đang mở trang duyệt báo cáo lỗi...`
                            ].filter(Boolean);
                            showDevOutput('Báo cáo lỗi chờ duyệt', lines.join('\n'));
                            chrome.tabs.create({ url: 'https://hoidap247automation.netlify.app/admin.html#bug-reports' });
                            return;
                        }

                            if (action === 'clear-cache') {
                                const ok = await showConfirm('Xóa cache cấu hình & trạng thái tạm (giữ nguyên phiên đăng nhập)?', { confirmText: 'Reset Cache' });
                                if (!ok) return;
                                await new Promise(r => chrome.storage.local.remove(['extFeaturesLock', 'extBetaGeometryDraw', 'extBetaAutoRouter', 'pendingSingleSolve', 'ext_terms_accepted_version'], r));
                                await loadCloudConfig();
                                showDevOutput('Reset Cache', '✅ Đã xóa cache tạm và tải lại cấu hình (giữ nguyên đăng nhập).');
                                showToast('Đã reset cache tạm thành công!', 'success');
                                return;
                            }
                        } catch (err) {
                            if (err?.name === 'AbortError') return;
                            showDevOutput('Lỗi thao tác Console', `❌ ${err?.message || err}`);
                        } finally {
                            if (_devTaskController === controller) {
                                _devTaskController = null;
                                setDevBusy(false);
                            }
                        }
                    }

                    document.querySelectorAll('[data-dev-action]').forEach(btn => {
                        btn.addEventListener('click', () => runDevAction(btn.dataset.devAction));
                    });
                }

                // === TERMS & PRIVACY POLICY FULL-SCREEN MODAL (WITH 30s COUNTDOWN) ===
                let _termsCountdownTimer = null;
                async function initTermsModal() {
                    const termsModal = document.getElementById('termsModalOverlay');
                    const termsTitle = document.getElementById('termsModalTitle');
                    const termsVer = document.getElementById('termsModalVersion');
                    const termsBody = document.getElementById('termsModalBody');
                    const termsCheck = document.getElementById('termsAgreementCheckbox');
                    const termsBtn = document.getElementById('btnAcceptTerms');
                    if (!termsModal || !termsBtn || !termsCheck) return;

                    let localAcceptedVer = null;
                    let syncAcceptedVer = null;
                    let webAcceptedVer = null;

                    // 1. Kiểm tra từ chrome.storage.local
                    try {
                        const localData = await new Promise(r => chrome.storage.local.get(['ext_terms_accepted_version', 'extTermsConfig'], r));
                        localAcceptedVer = localData?.ext_terms_accepted_version;
                    } catch (e) { }

                    // 2. Kiểm tra từ chrome.storage.sync (tồn tại xuyên suốt khi cập nhật hoặc cài lại)
                    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
                        try {
                            const syncData = await new Promise(r => chrome.storage.sync.get(['ext_terms_accepted_version'], r));
                            syncAcceptedVer = syncData?.ext_terms_accepted_version;
                        } catch (e) { }
                    }

                    // 3. Kiểm tra từ localStorage dự phòng
                    try {
                        webAcceptedVer = localStorage.getItem('ext_terms_accepted_version');
                    } catch (e) { }

                    // 4. Kiểm tra từ hồ sơ tài khoản đang đăng nhập
                    const userAcceptedVer = extUser?.acceptedTermsVersion || extUser?.profile?.acceptedTermsVersion;

                    const acceptedVersion = localAcceptedVer || syncAcceptedVer || webAcceptedVer || userAcceptedVer;
                    const activeTerms = (termsConfig && termsConfig.content) ? termsConfig : (termsConfig || {});
                    const requiredVersion = activeTerms.version || '1.0';

                    if (acceptedVersion && acceptedVersion === requiredVersion) {
                        // Đồng bộ chéo lại vào các bộ nhớ để đảm bảo lần sau không bao giờ hỏi lại
                        if (!localAcceptedVer && typeof chrome !== 'undefined' && chrome.storage?.local) chrome.storage.local.set({ ext_terms_accepted_version: requiredVersion });
                        if (!syncAcceptedVer && typeof chrome !== 'undefined' && chrome.storage?.sync) chrome.storage.sync.set({ ext_terms_accepted_version: requiredVersion }).catch?.(() => { });
                        try { localStorage.setItem('ext_terms_accepted_version', requiredVersion); } catch (e) { }

                        termsModal.style.display = 'none';
                        if (_termsCountdownTimer) {
                            clearInterval(_termsCountdownTimer);
                            _termsCountdownTimer = null;
                        }
                        return;
                    }

                    if (_termsCountdownTimer) return;

                    // Hiện modal chặn toàn màn hình khi chưa đồng ý phiên bản hiện tại
                    termsModal.style.display = 'flex';
                    if (termsTitle) termsTitle.textContent = activeTerms.title || 'ĐIỀU KHOẢN SỬ DỤNG & BẢO MẬT';
                    if (termsVer) termsVer.textContent = `Phiên bản v${requiredVersion} • Bắt buộc chấp thuận`;

                    // Render nội dung Điều khoản
                    const defaultContent = `
<div style="font-family: inherit;">
    <h4 style="color: #38bdf8; margin-bottom: 6px; font-size: 12px;">1. Mục Đích Sử Dụng & Trách Nhiệm Học Sinh</h4>
    <p style="margin-bottom: 10px;">- Tiện ích Hoidap247 Automation được phát triển với mục đích hỗ trợ học sinh, sinh viên tham khảo lời giải chi tiết, phục vụ học tập, ôn luyện và nâng cao kiến thức.<br>
    - Người dùng cam kết <b>KHÔNG</b> sử dụng tiện ích để gian lận trong các kỳ thi, kiểm tra chính quy hoặc bất kỳ hoạt động nào vi phạm quy chế học vụ của nhà trường và cơ quan giáo dục.</p>

    <h4 style="color: #38bdf8; margin-bottom: 6px; font-size: 12px;">2. Cơ Chế Hoạt Động & Bảo Mật Dữ Liệu</h4>
    <p style="margin-bottom: 10px;">- Tiện ích hoạt động theo mô hình Zero-Trust Gateway, toàn bộ dữ liệu câu hỏi được xử lý qua máy chủ trung gian để bảo vệ tính toàn vẹn.<br>
    - Chúng tôi tôn trọng quyền riêng tư của bạn: Không thu thập dữ liệu nhạy cảm ngoài câu hỏi và hình ảnh gửi giải bài. Đăng nhập Google được chứng thực trực tiếp qua Firebase OAuth2 chuẩn.</p>

    <h4 style="color: #38bdf8; margin-bottom: 6px; font-size: 12px;">3. Quản Lý Hạn Mức & Quyền Hạn Dịch Vụ</h4>
    <p style="margin-bottom: 10px;">- Ban quản trị có toàn quyền điều chỉnh hạn mức gói dịch vụ (Free/Pro), bổ sung/loại bỏ tính năng hoặc khóa tài khoản vi phạm mà không cần thông báo trước.<br>
    - Khi có phiên bản cập nhật điều khoản mới, tiện ích sẽ yêu cầu bạn xác nhận lại trước khi tiếp tục thao tác.</p>
</div>
`;
                    let contentHtml = activeTerms.content ? activeTerms.content.replace(/\n/g, '<br>') : defaultContent;
                    if (termsBody) termsBody.innerHTML = contentHtml;

                    // Bắt đầu đếm ngược 30 giây bắt buộc
                    let secondsLeft = 30;
                    termsCheck.disabled = true;
                    termsCheck.checked = false;
                    termsBtn.disabled = true;
                    termsBtn.style.opacity = '0.5';
                    termsBtn.style.cursor = 'not-allowed';
                    termsBtn.textContent = `⏳ Vui lòng đọc điều khoản (${secondsLeft}s)`;

                    if (_termsCountdownTimer) clearInterval(_termsCountdownTimer);
                    _termsCountdownTimer = setInterval(() => {
                        secondsLeft--;
                        if (secondsLeft > 0) {
                            termsBtn.textContent = `⏳ Vui lòng đọc điều khoản (${secondsLeft}s)`;
                        } else {
                            clearInterval(_termsCountdownTimer);
                            _termsCountdownTimer = null;
                            termsCheck.disabled = false;
                            termsBtn.textContent = 'Vui lòng tích chọn cam kết';
                        }
                    }, 1000);

                    termsCheck.onchange = () => {
                        if (secondsLeft <= 0 && termsCheck.checked) {
                            termsBtn.disabled = false;
                            termsBtn.style.opacity = '1';
                            termsBtn.style.cursor = 'pointer';
                            termsBtn.style.boxShadow = '0 0 15px rgba(99,102,241,0.5)';
                            termsBtn.textContent = '✅ Tôi Đã Đọc & Đồng Ý Tiếp Tục';
                        } else {
                            termsBtn.disabled = true;
                            termsBtn.style.opacity = '0.5';
                            termsBtn.style.cursor = 'not-allowed';
                            termsBtn.style.boxShadow = 'none';
                            if (secondsLeft <= 0) termsBtn.textContent = 'Vui lòng tích chọn cam kết';
                        }
                    };

                    termsBtn.onclick = () => {
                        if (secondsLeft > 0 || !termsCheck.checked) return;
                        // Lưu vào cả local, sync và localStorage để vĩnh viễn không bị hỏi lại
                        if (typeof chrome !== 'undefined' && chrome.storage?.local) chrome.storage.local.set({ ext_terms_accepted_version: requiredVersion });
                        if (typeof chrome !== 'undefined' && chrome.storage?.sync) chrome.storage.sync.set({ ext_terms_accepted_version: requiredVersion }).catch?.(() => { });
                        try { localStorage.setItem('ext_terms_accepted_version', requiredVersion); } catch (e) { }
                        if (extUser) {
                            extUser.acceptedTermsVersion = requiredVersion;
                            saveExtAuthUser(extUser);
                        }
                        termsModal.style.opacity = '0';
                        termsModal.style.transition = 'opacity 0.3s ease';
                        setTimeout(() => {
                            termsModal.style.display = 'none';
                        }, 300);
                        showToast('Đã xác nhận điều khoản sử dụng!', 'success');
                    };
                }

                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', initApp);
                } else {
                    initApp();
                }