/**
 * FEATURE: AUTOPILOT ENGINE (AUTO-LOOP & SOLVE) — Hoidap247 Automation
 * Vòng lặp tự động quét đề bài, lọc thông minh, gọi Zero-Trust AI Backend giải bài và dán nộp.
 */

import {
    cloudConfig,
    BACKEND_SERVER_URL,
    EXT_FIREBASE_API_KEY,
    EXT_ADMIN_EMAIL,
    FREE_DAILY_LIMIT,
    planQuotas,
    louisagaMode,
    louisagaAdvancedMode,
    louisagaReasoningAdvance,
    louisagaAutoRouterMode,
    louisagaDirectModel,
    isStaffUser,
    isAutoRouterAvailableForUser,
    setLouisagaAdvancedMode,
    setLouisagaReasoningAdvance,
    resolveLouisagaProfile,
    stripAsterisks,
    formatAnswerToHtml,
    SUBJECT_URL_MAP,
    extractHoidap247UsernameFromPage,
    saveHoidap247Username
} from '../core/config.js';

import {
    extUser,
    ensureFreshExtToken,
    getTodayUsage,
    refreshFirebaseToken,
    updateExtAuthUI,
    updateExtQuotaDisplay,
    applyUsageBarFromServer,
    requireExtAuth,
    syncDevConsolePresentation,
    getEffectiveExtRole
} from '../core/auth.js';

import {
    showToast,
    showAlert,
    showSharedQuotaModal,
    logTerminal,
    clearTerminal,
    scrollTerminalIfPinned,
    startGeometryProgressWidget,
    formatTime,
    escapeHtml,
    getModelBrandLogoSvg,
    getCheckedGrades,
    getCheckedSubjects,
    getCheckedPoints,
    updateModelDropdown
} from '../core/ui.js';

import { SmartFilter } from './smartFilter.js';
import {
    solveWithBackend,
    drawGeometryWithBackend,
    stripGeometryTriggerFromClient,
    logSubmission,
    flushSubmissionQueue,
    buildSubmissionDocId,
    enqueueSubmissionDraft
} from './solveEngine.js';
import { renderGeometryBlueprintToPng } from './geometryRenderer.js';

export let isRunning = false;
export let currentLoop = 0;
export let maxLoops = 1;
export let currentTabId = null;
export let completedCount = 0;
export let timerInterval = null;
export let timerSeconds = 0;
export let answeredQuestions = [];
export let skippedQuestions = [];
export let currentQId = null;
export let _isInternalNavigation = false;
export let _navStopListener = null;
let _activeAiTimerCleanup = null;
let _singleQuestionOnly = false;
let _singleTargetQuestionId = null;

function finishSingleQuestionEarly(message, level = 'warn') {
    isRunning = false;
    _singleQuestionOnly = false;
    _singleTargetQuestionId = null;
    logTerminal(level, message, `<br><button id="exitTerminalBtn" style="background: #3fb950; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; margin-top: 10px;">Exit Terminal</button>`);
    setTimeout(() => {
        const exitBtn = document.getElementById('exitTerminalBtn');
        if (exitBtn) exitBtn.addEventListener('click', () => location.reload());
    }, 100);
}

async function waitForTabLoadComplete(tabId, expectedSubstring = '', timeoutMs = 10000) {
    if (!tabId) return null;
    try {
        const cur = await chrome.tabs.get(tabId);
        if (cur && cur.status === 'complete' && (!expectedSubstring || (cur.url || '').includes(expectedSubstring))) {
            return cur;
        }
    } catch (_) { }
    return await new Promise((resolve) => {
        let resolved = false;
        const cleanup = (t) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timer);
            chrome.tabs.onUpdated.removeListener(listener);
            resolve(t || null);
        };
        const timer = setTimeout(() => cleanup(null), timeoutMs);
        const listener = (tId, info, updatedTab) => {
            if (tId !== tabId) return;
            const u = updatedTab?.url || info?.url || '';
            if (info.status === 'complete' && (!expectedSubstring || u.includes(expectedSubstring))) {
                cleanup(updatedTab);
            }
        };
        chrome.tabs.onUpdated.addListener(listener);
    });
}

// Re-export from solveEngine.js for backward compatibility
export { solveWithBackend, logSubmission, flushSubmissionQueue, buildSubmissionDocId, enqueueSubmissionDraft };

export function updateStats() {
    const el1 = document.getElementById('statLoop');
    if (el1) el1.textContent = `${currentLoop}/${maxLoops}`;
    const el2 = document.getElementById('statDone');
    if (el2) el2.textContent = completedCount;
}

export function setupNavStopListener() {
    if (_navStopListener) chrome.tabs.onUpdated.removeListener(_navStopListener);
    _navStopListener = (tabId, changeInfo, tab) => {
        if (!isRunning || tabId !== currentTabId) return;
        if (_isInternalNavigation) return;
        if (changeInfo.url) {
            const url = changeInfo.url;
            if (!url.includes('hoidap247.com')) {
                logTerminal('warn', '⚠️ Đã rời khỏi Hoidap247. Tự động dừng...');
                stopAutoPilot();
                return;
            }
        }
    };
    chrome.tabs.onUpdated.addListener(_navStopListener);
}

export const startAutoPilot = async (options = {}) => {
    const singleOpts = (options && typeof options === 'object' && typeof options.singleQuestionId === 'string' && /^\d+$/.test(options.singleQuestionId))
        ? options
        : null;

    if (isRunning) {
        if (singleOpts) {
            showToast('Extension đang chạy giải bài, vui lòng đợi xong hoặc bấm Dừng trước!', 'warning');
        }
        return;
    }

    if (!requireExtAuth('Auto Giải Bài')) {
        return;
    }

    try {
        await ensureFreshExtToken();
        const meRes = await fetch(`${BACKEND_SERVER_URL}/api/v2/me`, {
            headers: { Authorization: `Bearer ${extUser.idToken}` }
        });
        if (meRes.ok) {
            const meData = await meRes.json();
            const profile = meData.profile || {};
            const role = meData.role || extUser.role || 'user';
            const isUncapped = role === 'superadmin' || role === 'admin' || role === 'contributor' || role === 'ctv' || extUser.email === EXT_ADMIN_EMAIL;
            if (profile.isBanned) {
                showAlert('Tài khoản của bạn đã bị cấm sử dụng. Liên hệ admin.', 'error');
                extUser = null;
                chrome.storage.local.remove(['ext_auth_user']);
                updateExtAuthUI(false);
                return;
            }
            extUser.role = role;
            extUser.isUncapped = isUncapped;
            extUser.isPro = isUncapped || profile.isPro === true;
            if (!extUser.isPro) {
                setLouisagaReasoningAdvance(false);
            }
            updateModelDropdown(extUser);
        }
    } catch (e) { console.error('Ban check error:', e); }

    const lockData = await new Promise(r => chrome.storage.local.get(['extFeaturesLock'], r));
    const fl = lockData?.extFeaturesLock;
    if (fl?.globalLock || fl?.lockTaskConfig) {
        showAlert(fl?.lockMessage || 'Tính năng Cấu Hình Nhiệm Vụ đang tạm khóa bởi Quản trị viên!', 'warning');
        return;
    }

    if (!extUser.isPro) {
        const todayCount = await getTodayUsage();
        if (todayCount >= FREE_DAILY_LIMIT) {
            showAlert(`Bạn đã dùng hết ${FREE_DAILY_LIMIT} câu miễn phí hôm nay! Nhập code Pro để tiếp tục.`, 'warning');
            const proCard = document.getElementById('proCodeCard');
            if (proCard) proCard.style.display = 'flex';
            return;
        }
    }

    if (singleOpts) {
        _singleQuestionOnly = true;
        _singleTargetQuestionId = singleOpts.singleQuestionId;
        maxLoops = 1;
        currentTabId = (typeof singleOpts.tabId === 'number' && singleOpts.tabId >= 0) ? singleOpts.tabId : null;
    } else {
        _singleQuestionOnly = false;
        _singleTargetQuestionId = null;
        maxLoops = parseInt(document.getElementById('loopCount')?.value) || 1;
        const effectiveFreeLimit = (typeof planQuotas !== 'undefined' && planQuotas?.freeDailyLimit) ? planQuotas.freeDailyLimit : FREE_DAILY_LIMIT;
        if (!extUser.isPro && maxLoops > (effectiveFreeLimit - await getTodayUsage())) {
            maxLoops = effectiveFreeLimit - await getTodayUsage();
            if (maxLoops < 1) maxLoops = 1;
            const loopCountEl = document.getElementById('loopCount');
            if (loopCountEl) loopCountEl.value = maxLoops;
        }
    }
    currentLoop = 1;
    completedCount = 0;
    skippedQuestions = [];
    isRunning = true;

    // UI mode switch - Hide all config and extra cards so terminal has full focus
    const configCard = document.getElementById('configCard');
    if (configCard) configCard.style.display = 'none';
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.style.display = 'none';
    const dqBtn = document.getElementById('dailyQuizBtn');
    if (dqBtn) dqBtn.style.display = 'none';

    const autoVoteCard = document.getElementById('autoVoteCard');
    if (autoVoteCard) autoVoteCard.style.display = 'none';
    const proCodeCard = document.getElementById('proCodeCard');
    if (proCodeCard) proCodeCard.style.display = 'none';
    const devModeCard = document.getElementById('devModeCard');
    if (devModeCard) devModeCard.style.display = 'none';
    const bypassCommentCard = document.getElementById('bypassCommentCard');
    if (bypassCommentCard) bypassCommentCard.style.display = 'none';
    const extRoleTestSwitcher = document.getElementById('extRoleTestSwitcher');
    if (extRoleTestSwitcher) extRoleTestSwitcher.style.display = 'none';

    const termSec = document.getElementById('terminalSection');
    if (termSec) termSec.style.display = 'flex';
    const stopBtn = document.getElementById('stopBtn');
    if (stopBtn) stopBtn.style.display = 'flex';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';
    const statsRow = document.getElementById('statsRow');
    if (statsRow) statsRow.style.display = 'flex';

    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.remove('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Đang chạy...';

    timerSeconds = 0;
    updateStats();
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        timerSeconds++;
        const el = document.getElementById('statTimer');
        if (el) el.textContent = formatTime(timerSeconds);
    }, 1000);

    clearTerminal();
    setupNavStopListener();
    runAgentCycle();
};

export const stopAutoPilot = () => {
    isRunning = false;
    _singleQuestionOnly = false;
    _singleTargetQuestionId = null;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (typeof _activeAiTimerCleanup === 'function') {
        try { _activeAiTimerCleanup('stopped'); } catch (_) { }
        _activeAiTimerCleanup = null;
    }
    const terminalEl = document.getElementById('terminalSection');
    const stopBtnEl = document.getElementById('stopBtn');
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    const statsEl = document.getElementById('statsRow');

    if (terminalEl) terminalEl.style.display = 'none';
    if (stopBtnEl) stopBtnEl.style.display = 'none';
    if (exitHdrBtn) exitHdrBtn.style.display = 'none';
    if (statsEl) statsEl.style.display = 'none';

    // Restore UI based on active tab
    chrome.storage.local.get(['activeExtTab', 'showDevConsole'], (data) => {
        const isVote = data.activeExtTab === 'vote';
        const configCardEl = document.getElementById('configCard');
        const startBtnEl = document.getElementById('startBtn');
        const dailyQuizBtnEl = document.getElementById('dailyQuizBtn');
        const autoVoteCard = document.getElementById('autoVoteCard');
        const bypassCommentCard = document.getElementById('bypassCommentCard');

        if (configCardEl) configCardEl.style.display = !isVote ? 'block' : 'none';
        if (startBtnEl) startBtnEl.style.display = !isVote ? 'flex' : 'none';
        if (dailyQuizBtnEl) dailyQuizBtnEl.style.display = !isVote ? 'flex' : 'none';
        if (bypassCommentCard) bypassCommentCard.style.display = !isVote ? 'flex' : 'none';
        if (autoVoteCard) autoVoteCard.style.display = isVote ? 'block' : 'none';

        const effRole = getEffectiveExtRole();
        const consoleMode = effRole === 'admin' ? 'admin' : ((effRole === 'contributor' || effRole === 'ctv') ? 'ctv' : 'none');
        syncDevConsolePresentation(consoleMode, data.showDevConsole !== false);
        const isRealAdmin = Boolean(extUser && (extUser.email === EXT_ADMIN_EMAIL || extUser.realRole === 'admin' || extUser.role === 'admin'));
        const roleSwitcher = document.getElementById('extRoleTestSwitcher');
        if (roleSwitcher) roleSwitcher.style.display = isRealAdmin ? 'flex' : 'none';
    });

    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.add('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Đã dừng';
};

// Listen for message from injected script
chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "AGENT_ABORTED") {
        logTerminal('error', `[ABORT] Agent #${currentLoop} cancelled by user`);
        stopAutoPilot();
    }
});

export const runAgentCycle = async () => {
    if (!isRunning) return;

    if (extUser && !extUser.isPro) {
        try {
            const todayCount = await getTodayUsage();
            if (todayCount >= FREE_DAILY_LIMIT) {
                logTerminal('warn', `Đã hết ${FREE_DAILY_LIMIT} câu miễn phí hôm nay!`);
                stopAutoPilot();
                const proCard = document.getElementById('proCodeCard');
                if (proCard) proCard.style.display = 'flex';
                return;
            }
        } catch (e) { }
    }

    const loopCounterUi = document.getElementById('loopCounterUi');
    if (loopCounterUi) loopCounterUi.innerText = `AGENT TERMINAL (LƯỢT ${currentLoop}/${maxLoops})`;
    updateStats();
    logTerminal('active', `Starting round ${currentLoop}/${maxLoops}...`);

    try {
        let tab = null;

        // 1. Nếu đã có currentTabId từ vòng lặp trước, tiếp tục dùng tab đó (kể cả khi người dùng chuyển sang tab khác)
        if (currentTabId) {
            try {
                const existingTab = await chrome.tabs.get(currentTabId);
                if (existingTab && existingTab.url && existingTab.url.includes('hoidap247.com')) {
                    tab = existingTab;
                }
            } catch (e) {
                currentTabId = null;
            }
        }

        // 2. Nếu chưa có, kiểm tra active tab hiện tại
        if (!tab) {
            let tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            let candidate = tabs && tabs[0];
            if (candidate && candidate.url && candidate.url.includes('hoidap247.com')) {
                tab = candidate;
            }
        }

        // 3. Nếu active tab không phải hoidap247, tìm bất kỳ tab hoidap247 nào đang mở
        if (!tab) {
            const hdTabs = await chrome.tabs.query({ url: "*://*.hoidap247.com/*" });
            if (hdTabs && hdTabs.length > 0) {
                tab = hdTabs[0];
            }
        }

        if (!tab || !tab.id) {
            logTerminal('error', 'Không tìm thấy trang hoidap247.com nào đang mở!');
            stopAutoPilot();
            return;
        }
        currentTabId = tab.id;

        if (_singleQuestionOnly && _singleTargetQuestionId) {
            const expectedPath = `/answer_question/${_singleTargetQuestionId}`;
            const curUrl = tab.pendingUrl || tab.url || '';
            if (!curUrl.includes(expectedPath)) {
                logTerminal('active', `Đang mở câu hỏi #${_singleTargetQuestionId}...`);
                _isInternalNavigation = true;
                await chrome.tabs.update(currentTabId, { url: `https://hoidap247.com${expectedPath}` });
            }
            const loadedTab = await waitForTabLoadComplete(currentTabId, expectedPath, 12000);
            _isInternalNavigation = false;
            if (!isRunning) return;
            if (loadedTab) tab = loadedTab;
            await new Promise(r => setTimeout(r, 400));
        }

        const staffActive = isStaffUser(extUser);
        const directSel = (staffActive && louisagaDirectModel?.id) ? louisagaDirectModel : null;

        let selectedModel = directSel
            ? `${directSel.name} (${directSel.providerLabel})`
            : ((louisagaAutoRouterMode && isAutoRouterAvailableForUser(extUser))
                ? 'Auto'
                : (extUser?.isPro
                    ? (louisagaReasoningAdvance ? 'AI Reasoning Ultra' : (louisagaAdvancedMode ? 'AI Reasoning Pro' : 'AI Reasoning Standard'))
                    : (louisagaAdvancedMode ? 'AI Pro' : 'AI Standard')));
        const filterGrade = getCheckedGrades();
        const filterSubject = getCheckedSubjects();
        const filterPoints = getCheckedPoints();

        // 1. Tự động chuyển trang khi chọn đúng 1 môn học
        if (filterSubject.length === 1 && filterSubject[0] !== 'all' && SUBJECT_URL_MAP[filterSubject[0]]) {
            const targetSubjectUrl = SUBJECT_URL_MAP[filterSubject[0]];
            const currentUrl = tab.url || '';
            const isDirectSolvingPage = currentUrl.includes('/cau-hoi/') || currentUrl.includes('/answer_question/');

            if (!isDirectSolvingPage && !currentUrl.startsWith(targetSubjectUrl)) {
                logTerminal('active', `Tự động chuyển chuyên mục: ${filterSubject[0]}...`);
                _isInternalNavigation = true;
                await chrome.tabs.update(tab.id, { url: targetSubjectUrl });

                await new Promise((resolve) => {
                    let resolved = false;
                    const timeoutId = setTimeout(() => {
                        if (!resolved) {
                            resolved = true;
                            chrome.tabs.onUpdated.removeListener(navListener);
                            _isInternalNavigation = false;
                            resolve();
                        }
                    }, 10000);
                    const navListener = (tId, info) => {
                        if (tId === tab.id && info.status === 'complete') {
                            if (!resolved) {
                                resolved = true;
                                clearTimeout(timeoutId);
                                chrome.tabs.onUpdated.removeListener(navListener);
                                _isInternalNavigation = false;
                                resolve();
                            }
                        }
                    };
                    chrome.tabs.onUpdated.addListener(navListener);
                });
                await new Promise(r => setTimeout(r, 1200));
            }
        }

        // 2. Đồng bộ bộ lọc Lớp trên giao diện Web (div#filterhomepage)
        try {
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: (selectedGrades) => {
                    try {
                        const filterContainer = document.getElementById('filterhomepage');
                        if (!filterContainer) return;
                        const optSelectChild = filterContainer.querySelector('ul.opt-select-child');
                        if (!optSelectChild) return;

                        const items = optSelectChild.querySelectorAll('li a');
                        const isAll = !selectedGrades || selectedGrades.length === 0 || selectedGrades.includes('all');

                        for (const a of items) {
                            const txt = (a.textContent || '').trim();
                            const gradeMatch = txt.match(/lớp\s*(\d+)/i);
                            const isTatCa = txt.toLowerCase().includes('tất cả');

                            if (isAll) {
                                if (isTatCa && !a.classList.contains('active') && !a.parentElement.classList.contains('active')) {
                                    a.click();
                                }
                            } else {
                                if (gradeMatch) {
                                    const gNum = gradeMatch[1];
                                    const shouldBeActive = selectedGrades.includes(gNum);
                                    const hasActive = a.classList.contains('active') || a.parentElement.classList.contains('active') || a.innerHTML.includes('fa-check') || !!a.querySelector('i');
                                    if (shouldBeActive && !hasActive) {
                                        a.click();
                                    } else if (!shouldBeActive && hasActive) {
                                        a.click();
                                    }
                                }
                            }
                        }
                    } catch (e) { console.warn('Sync grade filter error:', e); }
                },
                args: [filterGrade]
            });
        } catch (eSync) { }

        logTerminal('active', 'Scanning & filtering questions...');
        const injectionResults = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: async (fGrade, fSubject, fPoints, cloudCfg, answeredList, skippedList) => {
                const getQText = (docObj) => {
                    let contentQues = docObj.querySelector('.content-ques');
                    if (contentQues) {
                        let ps = contentQues.querySelectorAll('p');
                        let pTexts = [];
                        for (let p of ps) {
                            let t = (p.textContent || '').trim();
                            if (t.length > 2) pTexts.push(t);
                        }
                        if (pTexts.length > 0) {
                            let result = pTexts.join('\n').trim();
                            if (result.length > 5) return result;
                        }
                        let clone = contentQues.cloneNode(true);
                        clone.querySelectorAll('h1, a, b, script, style').forEach(el => el.remove());
                        let cloneTxt = (clone.textContent || '').replace(/^[\s\-\.]+/, '').trim();
                        if (cloneTxt.length > 5) return cloneTxt;
                    }
                    let mainNode = docObj.querySelector(cloudCfg.selectors.qBox) || docObj;
                    let styleQ = mainNode.querySelector('h2.style-question');
                    if (styleQ) {
                        let txt = (styleQ.textContent || styleQ.innerText || '').trim();
                        if (txt.length > 5) return txt;
                    }

                    let selectors = cloudCfg.selectors.qText.split(',').map(s => s.trim());
                    const answerContainerSelectors = cloudCfg.answerBlacklist;

                    for (let sel of selectors) {
                        let els = mainNode.querySelectorAll(sel);
                        for (let el of els) {
                            if (el.closest && el.closest(answerContainerSelectors)) continue;
                            let h3s = el.querySelectorAll('h3');
                            let isAnswerZone = false;
                            for (let h3 of h3s) {
                                if ((h3.textContent || '').trim().toUpperCase().includes('TRẢ LỜI')) { isAnswerZone = true; break; }
                            }
                            if (isAnswerZone) continue;

                            let txt = (el.textContent || el.innerText || "");
                            if (el && txt && txt.trim().length > 5) {
                                let cleanTxt = txt.trim().toLowerCase();
                                if (cleanTxt.startsWith('đáp án') || cleanTxt.startsWith('lời giải') || cleanTxt.startsWith('hướng dẫn giải') || cleanTxt.startsWith('bài giải') || cleanTxt.startsWith('trả lời')) continue;
                                return txt.trim();
                            }
                        }
                    }
                    let meta = docObj.querySelector('meta[name="description"]');
                    if (meta && meta.content && meta.content.length > 10) return meta.content;
                    return "";
                };

                const getQImages = (docObj) => {
                    let imageArray = [];
                    const answerContainerSelectors = cloudCfg.answerBlacklist;
                    const extendedAnswerSels = answerContainerSelectors + ', .box-answer-content, .content-answer-1, .box-answering, .enable-event-click';

                    let questionScope = docObj.querySelector('.content-ques');
                    if (!questionScope) questionScope = docObj.querySelector('#hd247-question-detail');
                    if (!questionScope) questionScope = docObj.querySelector('.h-question') || docObj.querySelector('.box-q');
                    if (!questionScope) {
                        let imgBoxSels = cloudCfg.selectors.imgBox.split(',').map(s => s.trim());
                        for (let sel of imgBoxSels) {
                            if (sel.includes('.box-answer') && !sel.includes('#hd247-question-detail')) continue;
                            let found = docObj.querySelector(sel);
                            if (found) { questionScope = found; break; }
                        }
                    }
                    if (!questionScope) questionScope = docObj;

                    let selectors = cloudCfg.selectors.imgList.split(',').map(s => s.trim());

                    for (let sel of selectors) {
                        let imgs = questionScope.querySelectorAll(sel);
                        for (let img of imgs) {
                            if (img.closest && img.closest(extendedAnswerSels)) continue;
                            let boxAnswer = img.closest && img.closest('.box-answer');
                            if (boxAnswer && !boxAnswer.closest('#hd247-question-detail') && !boxAnswer.closest('.content-ques')) continue;

                            let src = img.getAttribute('data-src') || img.src;
                            if (src && src.includes('picture/question') && !src.includes('avatar') && !src.includes('icon') && !src.includes('logo') && !src.includes('mathjax') && !src.includes('picture/answer')) {
                                if (!imageArray.includes(src)) imageArray.push(src);
                            }
                        }
                    }
                    return imageArray;
                };

                const getSubjectAndGrade = (docObj, overrideUrl = null) => {
                    let subject = "Khác";
                    let grade = '';

                    const urlSubjectMap = {
                        'toan-hoc': 'Toán Học', 'toan': 'Toán Học',
                        'vat-ly': 'Vật Lý', 'vat-li': 'Vật Lý', 'ly': 'Vật Lý',
                        'hoa-hoc': 'Hóa Học', 'hoa': 'Hóa Học',
                        'sinh-hoc': 'Sinh Học', 'sinh': 'Sinh Học',
                        'ngu-van': 'Ngữ Văn', 'van': 'Ngữ Văn',
                        'tieng-anh': 'Tiếng Anh', 'anh': 'Tiếng Anh',
                        'tieng-viet': 'Tiếng Việt',
                        'lich-su-va-dia-ly': 'Lịch Sử & Địa Lý', 'lich-su-dia-ly': 'Lịch Sử & Địa Lý', 'ls-dl': 'Lịch Sử & Địa Lý',
                        'lich-su': 'Lịch Sử', 'su': 'Lịch Sử',
                        'dia-ly': 'Địa Lý', 'dia-li': 'Địa Lý', 'dia': 'Địa Lý',
                        'khtn': 'KHTN', 'khoa-hoc-tu-nhien': 'KHTN',
                        'gdcd': 'GDCD', 'giao-duc-cong-dan': 'GDCD',
                        'tin-hoc': 'Tin Học', 'tin': 'Tin Học',
                        'cong-nghe': 'Công Nghệ',
                        'dao-duc': 'Đạo đức',
                        'nhac-hoa': 'Nhạc Họa', 'am-nhac': 'Nhạc Họa', 'my-thuat': 'Nhạc Họa', 'mi-thuat': 'Nhạc Họa',
                        'khac': 'Môn khác', 'mon-khac': 'Môn khác'
                    };
                    const sortedSlugs = Object.keys(urlSubjectMap).sort((a, b) => b.length - a.length);

                    const matchSubjectFromHref = (href) => {
                        if (!href) return null;
                        for (let slug of sortedSlugs) {
                            if (href.includes('/mon-' + slug + '/') || href.includes('/mon-' + slug + '?') || href.endsWith('/mon-' + slug) || href.includes('/mon-' + slug + '-lop-')) {
                                return urlSubjectMap[slug];
                            }
                            if (slug.length >= 5 && (href.includes('/' + slug + '/') || href.endsWith('/' + slug))) {
                                return urlSubjectMap[slug];
                            }
                        }
                        return null;
                    };

                    const matchSubjectFromText = (rawText) => {
                        if (!rawText) return null;
                        const norm = rawText.toLowerCase().replace(/\s+/g, ' ').trim();
                        const subjectList = [
                            { name: 'Lịch Sử & Địa Lý', aliases: ['lịch sử & địa lý', 'lịch sử và địa lý', 'lịch sử địa lý', 'ls & đl', 'ls&đl', 'ls-dl'] },
                            { name: 'KHTN', aliases: ['khoa học tự nhiên', 'khtn'] },
                            { name: 'GDCD', aliases: ['giáo dục công dân', 'gdcd'] },
                            { name: 'Tiếng Anh', aliases: ['tiếng anh', 'môn tiếng anh', 'anh văn', 'tieng anh'] },
                            { name: 'Tiếng Việt', aliases: ['tiếng việt', 'môn tiếng việt', 'tieng viet'] },
                            { name: 'Toán Học', aliases: ['toán học', 'môn toán', 'toán', 'toan hoc', 'toan'] },
                            { name: 'Vật Lý', aliases: ['vật lý', 'vật lí', 'môn vật lý', 'môn vật lí', 'môn lý', 'vat ly', 'vat li'] },
                            { name: 'Hóa Học', aliases: ['hóa học', 'môn hóa học', 'môn hóa', 'hóa', 'hoa hoc', 'hoa'] },
                            { name: 'Sinh Học', aliases: ['sinh học', 'môn sinh học', 'môn sinh', 'sinh', 'sinh hoc'] },
                            { name: 'Ngữ Văn', aliases: ['ngữ văn', 'môn ngữ văn', 'môn văn', 'văn', 'ngu van'] },
                            { name: 'Lịch Sử', aliases: ['lịch sử', 'môn lịch sử', 'môn sử', 'sử', 'lich su'] },
                            { name: 'Địa Lý', aliases: ['địa lý', 'địa lí', 'môn địa lý', 'môn địa lí', 'môn địa', 'địa', 'dia ly', 'dia li'] },
                            { name: 'Tin Học', aliases: ['tin học', 'môn tin học', 'môn tin', 'tin', 'tin hoc'] },
                            { name: 'Công Nghệ', aliases: ['công nghệ', 'môn công nghệ', 'cong nghe'] },
                            { name: 'Đạo đức', aliases: ['đạo đức', 'môn đạo đức', 'dao duc'] },
                            { name: 'Nhạc Họa', aliases: ['nhạc họa', 'âm nhạc', 'mỹ thuật', 'mĩ thuật', 'nhac hoa'] },
                            { name: 'Môn khác', aliases: ['môn khác', 'khác', 'mon khac'] }
                        ];

                        for (const sub of subjectList) {
                            for (const alias of sub.aliases) {
                                if (norm === alias || norm === `môn ${alias}` || norm.startsWith(`${alias} -`) || norm.startsWith(`${alias} |`) || norm.startsWith(`${alias} lớp`) || norm.startsWith(`${alias} khối`)) {
                                    return sub.name;
                                }
                            }
                        }
                        return null;
                    };

                    const breadcrumbs = docObj.querySelectorAll ? docObj.querySelectorAll('.breadcrumb, ol.breadcrumb, ul.breadcrumb, nav[aria-label="breadcrumb"], .bread-crumb, .box-breadcrumb') : [];
                    for (const bc of breadcrumbs) {
                        const links = bc.querySelectorAll('a, li, span');
                        for (const el of links) {
                            const href = el.getAttribute ? (el.getAttribute('href') || el.href || '') : '';
                            if (href) {
                                if (!grade) {
                                    const gHrefMatch = href.match(/(?:^|\/|-)(?:lop|khoi)-?([1-9]|1[0-2])(?:\/|\?|$|-)/i);
                                    if (gHrefMatch) grade = gHrefMatch[1];
                                }
                                if (subject === 'Khác') {
                                    const mSub = matchSubjectFromHref(href);
                                    if (mSub) subject = mSub;
                                }
                            }
                            const txt = (el.textContent || '').trim();
                            if (txt) {
                                if (!grade) {
                                    const gTextMatch = txt.match(/\b(?:lớp|khối)\s*([1-9]|1[0-2])\b/i);
                                    if (gTextMatch) grade = gTextMatch[1];
                                }
                                if (subject === 'Khác') {
                                    const mSubText = matchSubjectFromText(txt);
                                    if (mSubText) subject = mSubText;
                                }
                            }
                        }
                    }

                    if (!grade || subject === 'Khác') {
                        const questionScopes = [];
                        if (docObj.querySelectorAll) {
                            const sels = ['.info-question1', '.info-q', '.info-ques', '.info-question', '.detail-ques-info', '.box-info-question', '.info-detail-question', '#hd247-question-detail', '.h-question', '.content-ques', '.question-detail', '.box-question', '.item-question', '.content-page-answer'];
                            for (const sel of sels) {
                                const found = docObj.querySelectorAll(sel);
                                found.forEach(el => questionScopes.push(el));
                            }
                        }

                        for (const scope of questionScopes) {
                            if (scope.closest && scope.closest('header, nav, .navbar, .menu, .sidebar, .scroll-sub, .list-sub, footer, #header, #footer')) continue;

                            const elements = scope.querySelectorAll ? scope.querySelectorAll('a, span, li, b, p') : [];
                            for (const el of elements) {
                                const href = el.getAttribute ? (el.getAttribute('href') || el.href || '') : '';
                                if (href) {
                                    if (!grade) {
                                        const hrefGrade = href.match(/(?:^|\/|-)(?:lop|khoi)-?([1-9]|1[0-2])(?:\/|\?|$|-)/i);
                                        if (hrefGrade) grade = hrefGrade[1];
                                    }
                                    if (subject === 'Khác') {
                                        const matched = matchSubjectFromHref(href);
                                        if (matched) subject = matched;
                                    }
                                }
                                const linkText = (el.textContent || '').trim();
                                if (linkText && linkText.length <= 50) {
                                    if (!grade) {
                                        const gMatch = linkText.match(/\b(?:lớp|khối)\s*([1-9]|1[0-2])\b/i);
                                        if (gMatch) grade = gMatch[1];
                                    }
                                    if (subject === 'Khác') {
                                        const matched = matchSubjectFromText(linkText);
                                        if (matched) subject = matched;
                                    }
                                }
                                if (grade && subject !== 'Khác') break;
                            }
                            if (grade && subject !== 'Khác') break;
                        }
                    }

                    if (!grade || subject === 'Khác') {
                        let titleText = '';
                        try { titleText = (docObj.title || '').trim(); } catch (e) { }
                        let metaDesc = '';
                        try { metaDesc = (docObj.querySelector ? docObj.querySelector('meta[name="description"]')?.content : '') || ''; } catch (e) { }
                        const combined = `${titleText} ${metaDesc}`;

                        if (combined) {
                            if (!grade) {
                                const gMatch = combined.match(/\b(?:lớp|khối)\s*([1-9]|1[0-2])\b/i) ||
                                    combined.match(/(?:toán|vật lí|vật lý|hóa học|hóa|sinh học|sinh|văn|ngữ văn|tiếng anh|lịch sử|địa lí|địa lý|tin học|công nghệ|gdcd|khtn)\s*([1-9]|1[0-2])(?!\d)/i);
                                if (gMatch) grade = gMatch[1];
                            }
                            if (subject === 'Khác') {
                                const matched = matchSubjectFromText(combined);
                                if (matched) subject = matched;
                            }
                        }
                    }

                    if (!grade || subject === 'Khác') {
                        let pageUrl = overrideUrl || '';
                        if (!pageUrl) {
                            try { pageUrl = docObj.URL || docObj.baseURI || window.location.href || ''; } catch (e) { }
                        }
                        if (pageUrl) {
                            if (!grade) {
                                const urlGradeMatch = pageUrl.match(/(?:^|\/|-)(?:lop|khoi)-?([1-9]|1[0-2])(?:\/|\?|$|-)/i);
                                if (urlGradeMatch) grade = urlGradeMatch[1];
                            }
                            if (subject === 'Khác') {
                                const matched = matchSubjectFromHref(pageUrl);
                                if (matched) subject = matched;
                            }
                        }
                    }

                    return { subject: subject === 'Khác' ? 'Môn khác' : subject, grade: grade || '' };
                };

                const getQPoints = (docOrEl) => {
                    if (!docOrEl) return null;

                    const pointClassEls = docOrEl.querySelectorAll ? docOrEl.querySelectorAll('.point, .score, .diem, .badge-point, .badge-score, .item-point, .point-ques, .info-point') : [];
                    for (const el of pointClassEls) {
                        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
                        const m = t.match(/(\d+)/);
                        if (m) {
                            const val = parseInt(m[1]);
                            if (!isNaN(val) && val > 0) return val;
                        }
                    }

                    const infoEls = docOrEl.querySelectorAll ? docOrEl.querySelectorAll('.info-question1 li, .info-question1 span, .info-question1 b, .info-q li, .info-q span, .info-ques li, .info-ques span, .info-question li, .info-question span, .detail-ques-info span, .detail-ques-info li, .box-info-question li, .box-info-question span, .h-question span, .h-question li, .item-question span, .item-question li, .breadcrumb li, .breadcrumb span, .content-ques span, .content-ques li') : [];
                    for (const el of infoEls) {
                        if (el.closest && el.closest('header, nav, .navbar, .menu, .sidebar, footer')) continue;
                        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
                        const m = t.match(/^(\d+)\s*(?:đ|điểm|pts)$/i) ||
                            t.match(/\b(\d+)\s*(?:đ|điểm|pts)\b/i) ||
                            t.match(/(?:\+|điểm|diem|🪙)\s*:?\s*(\d+)/i) ||
                            t.match(/(\d+)\s*(?:điểm|đ)\b/i);
                        if (m) {
                            const val = parseInt(m[1]);
                            if (!isNaN(val) && val > 0) return val;
                        }
                    }

                    const infoContainer = docOrEl.querySelector ? docOrEl.querySelector('.info-question1, .info-q, .info-ques, .info-question, .detail-ques-info, .box-info-question') : null;
                    if (infoContainer) {
                        const text = (infoContainer.textContent || '').replace(/\s+/g, ' ').trim();
                        const m = text.match(/(\d+)\s*(?:đ|điểm)\b/i) || text.match(/(?:\+|điểm|🪙)\s*(\d+)/i);
                        if (m) {
                            const val = parseInt(m[1]);
                            if (!isNaN(val) && val > 0) return val;
                        }
                    }
                    return null;
                };

                const matchPointFilter = (qPoints, allowedPoints) => {
                    if (!allowedPoints || allowedPoints.length === 0 || allowedPoints.includes('all')) return true;
                    if (qPoints === null) return false;
                    return allowedPoints.includes(String(qPoints));
                };

                let path = window.location.pathname;
                let qText = window.getSelection().toString().trim();
                let qId = null;

                if (path.includes('/answer_question/')) {
                    qId = path.match(/\/(\d+)/)?.[1] || null;
                    let text = getQText(document);
                    if (!text || text.length < 5) text = '(live-extract)';
                    text = text.replace(/\s*[-–—|]\s*hoidap247\.com.*/i, '').replace(/\s*câu hỏi\s*\d+\s*[-–—|]?.*/i, '').trim();
                    let info = getSubjectAndGrade(document);
                    let points = getQPoints(document);

                    if (qId && (info.subject === 'Môn khác' || info.subject === 'Khác' || !info.grade || points === null)) {
                        try {
                            let res = await fetch(`https://hoidap247.com/cau-hoi/${qId}`);
                            if (res.ok) {
                                let html = await res.text();
                                let doc = new DOMParser().parseFromString(html, 'text/html');
                                let fetchedInfo = getSubjectAndGrade(doc, `https://hoidap247.com/cau-hoi/${qId}`);
                                let fetchedPoints = getQPoints(doc);
                                if (fetchedInfo.subject && fetchedInfo.subject !== 'Khác' && fetchedInfo.subject !== 'Môn khác') info.subject = fetchedInfo.subject;
                                if (fetchedInfo.grade) info.grade = fetchedInfo.grade;
                                if (fetchedPoints !== null) points = fetchedPoints;
                                if (!text || text === '(live-extract)' || text.length < 10) {
                                    let fetchedText = getQText(doc);
                                    if (fetchedText && fetchedText.length > 5) text = fetchedText;
                                }
                            }
                        } catch (e) { }
                    }
                    return { status: 'on_form', id: qId, text: text, images: getQImages(document), info: { ...info, points } };
                }

                if (path.includes('/cau-hoi/')) {
                    qId = path.match(/\/cau-hoi\/(\d+)/)?.[1] || null;
                    if (!qText) qText = getQText(document);
                    qText = (qText || '').replace(/\s*[-–—|]\s*hoidap247\.com.*/i, '').replace(/\s*câu hỏi\s*\d+\s*[-–—|]?.*/i, '').trim();
                    let info = getSubjectAndGrade(document);
                    let points = getQPoints(document);

                    if (qId && (info.subject === 'Môn khác' || info.subject === 'Khác' || !info.grade || points === null)) {
                        try {
                            let res = await fetch(`https://hoidap247.com/cau-hoi/${qId}`);
                            if (res.ok) {
                                let html = await res.text();
                                let doc = new DOMParser().parseFromString(html, 'text/html');
                                let fetchedInfo = getSubjectAndGrade(doc, `https://hoidap247.com/cau-hoi/${qId}`);
                                let fetchedPoints = getQPoints(doc);
                                if (fetchedInfo.subject && fetchedInfo.subject !== 'Khác' && fetchedInfo.subject !== 'Môn khác') info.subject = fetchedInfo.subject;
                                if (fetchedInfo.grade) info.grade = fetchedInfo.grade;
                                if (fetchedPoints !== null) points = fetchedPoints;
                            }
                        } catch (e) { }
                    }
                    return { status: 'need_redirect', id: qId, text: qText, images: getQImages(document), info: { ...info, points } };
                }

                let isHuntingPage = (path === '/' || path === '/index.php' || path === '' || path.startsWith('/mon-') || path.startsWith('/lop-') || path.startsWith('/moi-nhat') || path.startsWith('/chua-tra-loi') || /^\/(toan|ly|hoa|sinh|van|anh|su|dia|tin|gdcd|cong-nghe|khtn)/.test(path));
                if (!isHuntingPage && !path.includes('/cau-hoi/') && !path.includes('/answer_question/')) {
                    let testLinks = document.querySelectorAll('a[href*="/cau-hoi/"]');
                    if (testLinks.length > 0) isHuntingPage = true;
                }
                if (isHuntingPage) {
                    // 1. Thu thập danh sách câu hỏi duy nhất và thẻ card tương ứng trên DOM
                    const seenQIds = new Set();
                    const candidates = [];
                    const qLinks = document.querySelectorAll('a[href*="/cau-hoi/"]');

                    for (let a of qLinks) {
                        let match = a.href.match(/\/cau-hoi\/(\d+)/);
                        if (!match) continue;
                        let qIdCandidate = match[1];
                        if (seenQIds.has(qIdCandidate)) continue;
                        seenQIds.add(qIdCandidate);

                        // Tìm thẻ card cha chuẩn xác (không dùng generic 'div')
                        let parentCard = a.closest('.item-question, .box-question, .question-item, .item-quesion, .h-question, li, article, .card')
                            || (a.closest('#form-question-item') ? a.closest('#form-question-item > div') : null)
                            || a.parentElement;

                        candidates.push({ qId: qIdCandidate, url: a.href, card: parentCard });
                    }

                    // 2. Quét qua từng câu hỏi từ trên xuống dưới
                    for (const candidate of candidates) {
                        qId = candidate.qId;
                        let parentCard = candidate.card;

                        if (answeredList.includes(qId) || skippedList.includes(qId)) continue;

                        // Pre-filter trực tiếp trên DOM (nhanh và không tốn fetch)
                        if (parentCard) {
                            let cardText = (parentCard.textContent || '').toLowerCase();
                            let ansCountMatch = cardText.match(/(\d+)\s*câu trả lời/);
                            if (ansCountMatch && parseInt(ansCountMatch[1]) >= 2) continue;
                            if (cardText.includes('đã có đủ') || cardText.includes('đã trả lời đầy đủ') || cardText.includes('hết lượt')) continue;
                            let typingMatch = cardText.match(/(\d+)\s*người (?:đang )?trả lời/);
                            if (typingMatch && parseInt(typingMatch[1]) >= 2) continue;

                            let hasDisabledBtn = !!parentCard.querySelector('.btn-send-answer[disabled], .lock-answer, .btn-full-answer, .btn-disabled, .bg-answer');
                            if (hasDisabledBtn) continue;

                            let cardPoints = getQPoints(parentCard);
                            if (cardPoints !== null && !matchPointFilter(cardPoints, fPoints)) continue;

                            let cardInfo = getSubjectAndGrade(parentCard, candidate.url);
                            if (cardInfo.subject && cardInfo.subject !== 'Khác' && cardInfo.subject !== 'Môn khác') {
                                let subjLow = cardInfo.subject.toLowerCase();
                                let skipList = cloudCfg.skipSubjects.split(',').map(s => s.trim());
                                let shouldSkip = false;
                                for (let sk of skipList) { if (subjLow.includes(sk) || subjLow === sk) { shouldSkip = true; break; } }
                                if (shouldSkip) continue;
                                if (fSubject && fSubject.length > 0 && !fSubject.includes('all') && !fSubject.includes(cardInfo.subject)) continue;
                            }
                            if (cardInfo.grade && fGrade && fGrade.length > 0 && !fGrade.includes('all') && !fGrade.includes(cardInfo.grade)) continue;
                        }

                        // Fetch chi tiết chỉ cho các câu hợp lệ
                        try {
                            let res = await fetch(candidate.url);
                            let html = await res.text();
                            let doc = new DOMParser().parseFromString(html, 'text/html');

                            let answerBlocks = doc.querySelectorAll('div[id^="answer_"], .box-answering, .content-answer-1, .box-reply, .item-answer, [itemprop="suggestedAnswer"], [itemprop="acceptedAnswer"]').length;
                            let docBodyText = (doc.body.textContent || "").toLowerCase();

                            let holdingMatch = docBodyText.match(/(\d+)\s*người (?:đang )?trả lời/);
                            let holdingCount = holdingMatch ? parseInt(holdingMatch[1]) : 0;
                            if (!holdingMatch && docBodyText.includes('đang trả lời câu hỏi này')) holdingCount = 1;
                            let typingUsers = doc.querySelectorAll('.user-check.is_typing, .is_typing').length;
                            if (typingUsers > holdingCount) holdingCount = typingUsers;

                            let totalOccupied = answerBlocks + holdingCount;
                            let ansTextMatch = docBodyText.match(/(\d+)\s*câu trả lời/);
                            if (ansTextMatch && parseInt(ansTextMatch[1]) >= 2) continue;

                            let isFullWarning = false;
                            let fullTexts = cloudCfg.fullDetectTexts.split(',').map(s => s.trim());
                            for (let ft of fullTexts) { if (docBodyText.includes(ft)) { isFullWarning = true; break; } }
                            let isOwnQuestion = doc.querySelector('.edit-question') !== null;

                            let hasDisabledBtn = !!doc.querySelector(cloudCfg.fullDetectSelectors);
                            if (totalOccupied >= 2 || isFullWarning || isOwnQuestion || hasDisabledBtn) continue;

                            let info = getSubjectAndGrade(doc, candidate.url);
                            let docPoints = getQPoints(doc) || (parentCard ? getQPoints(parentCard) : null);
                            if (!matchPointFilter(docPoints, fPoints)) continue;

                            let subjLow = info.subject.toLowerCase();
                            let skipList = cloudCfg.skipSubjects.split(',').map(s => s.trim());
                            let shouldSkip = false;
                            for (let sk of skipList) { if (subjLow.includes(sk) || subjLow === sk) { shouldSkip = true; break; } }
                            if (shouldSkip) continue;
                            if (fGrade && fGrade.length > 0 && !fGrade.includes('all') && !fGrade.includes(info.grade)) continue;
                            if (fSubject && fSubject.length > 0 && !fSubject.includes('all') && !fSubject.includes(info.subject)) continue;

                            qText = getQText(doc);
                            qText = (qText || '').replace(/\s*[-–—|]\s*hoidap247\.com.*/i, '').replace(/\s*câu hỏi\s*\d+\s*[-–—|]?.*/i, '').trim();
                            if (!qText || qText.length < 5) continue;
                            return { status: 'need_redirect', id: qId, text: qText, images: getQImages(doc), info: { ...info, points: docPoints } };
                        } catch (e) { }
                    }
                    return { status: 'no_targets' };
                }
                return { error: "Chưa tìm thấy mục tiêu khả thi." };
            },
            args: [filterGrade, filterSubject, filterPoints, cloudConfig, answeredQuestions, skippedQuestions]
        });

        let result = injectionResults[0]?.result;

        if (result?.status === 'no_targets') {
            logTerminal('warn', `No valid targets found. Reloading in 5s...`);
            setTimeout(() => {
                if (isRunning) {
                    chrome.tabs.reload(currentTabId);
                    let reloadResolved = false;
                    const reloadTimer = setTimeout(() => {
                        if (!reloadResolved) {
                            reloadResolved = true;
                            chrome.tabs.onUpdated.removeListener(reloadListener);
                            if (isRunning) runAgentCycle();
                        }
                    }, 12000);
                    const reloadListener = (tId, info) => {
                        if (tId === currentTabId && info.status === 'complete') {
                            if (!reloadResolved) {
                                reloadResolved = true;
                                clearTimeout(reloadTimer);
                                chrome.tabs.onUpdated.removeListener(reloadListener);
                                runAgentCycle();
                            }
                        }
                    };
                    chrome.tabs.onUpdated.addListener(reloadListener);
                }
            }, 5000);
            return;
        }

        if (result?.error) {
            logTerminal('error', result.error);
            stopAutoPilot(); return;
        }
        if (!result?.text && result?.status !== 'on_form') {
            logTerminal('error', 'Scan failed. No target found.');
            stopAutoPilot(); return;
        }

        currentQId = result.id;
        logTerminal('done', `Target locked successfully! ID: ${currentQId}`);

        let pointBadge = result.info?.points ? ` &nbsp;|&nbsp; 🪙 ${result.info.points} ĐIỂM` : '';
        let imagesHtml = result.images && result.images.length > 0 ? `<div class="target-imgs">${result.images.map(img => `<img src="${escapeHtml(img)}" />`).join('')}</div>` : '';
        let infoHtml = `
            <div class="target-box">
                <div class="target-badge">📚 ${escapeHtml(result.info?.subject || 'Khác').toUpperCase()} &nbsp;|&nbsp; 🎓 LỚP ${escapeHtml(result.info?.grade || 'Chung')}${pointBadge}</div>
                <div class="target-text">${escapeHtml(result.text).replace(/\n/g, '<br>')}</div>
                ${imagesHtml}
            </div>
        `;
        logTerminal('active', 'Extracted target data:', infoHtml);

        // Smart Filter evaluation (v3.0) — bỏ qua khi đang giải 1 câu cụ thể (nút Giải AI hoặc đang ở trang trả lời/câu hỏi)
        const skipSmartFilterForSingle = _singleQuestionOnly || result.status === 'on_form' || result.status === 'need_redirect';
        if (!skipSmartFilterForSingle && SmartFilter && (extUser?.isPro || extUser?.role === 'admin' || extUser?.role === 'contributor' || window.__extUserPrivileged)) {
            let filterConfig = document.getElementById('smartFilterKeywords')?.value || '';
            const presets = {
                skipGeometry: !!document.getElementById('sfGeometry')?.checked,
                skipProve: !!document.getElementById('sfProve')?.checked,
                skipShort: !!document.getElementById('sfShort')?.checked,
                skipLong: !!document.getElementById('sfLong')?.checked,
                skipLinks: !!document.getElementById('sfLinks')?.checked,
                skipEnglish: !!document.getElementById('sfEnglish')?.checked,
                skipCode: !!document.getElementById('sfCode')?.checked,
                skipImageOnly: !!document.getElementById('sfImageOnly')?.checked,
                onlyWithImage: !!document.getElementById('sfOnlyImage')?.checked,
                skipMultiChoice: !!document.getElementById('sfSkipMultiChoice')?.checked,
                onlyMultiChoice: !!document.getElementById('sfOnlyMultiChoice')?.checked,
                onlyGeometry: !!document.getElementById('sfOnlyGeometry')?.checked
            };
            const minWordsVal = parseInt(document.getElementById('sfMinWords')?.value || '0', 10) || 0;
            const maxWordsVal = parseInt(document.getElementById('sfMaxWords')?.value || '0', 10) || 0;

            const filterResult = SmartFilter.evaluateQuestion(result.text, filterConfig, {
                hasImage: result.images && result.images.length > 0,
                presets: presets,
                minWords: minWordsVal,
                maxWords: maxWordsVal
            });

            if (!filterResult.allowed) {
                logTerminal('warn', `Câu hỏi bị bỏ qua bởi Bộ Lọc Nâng Cao: ${filterResult.reason} (Score: ${filterResult.score}%)`);
                if (currentQId) skippedQuestions.push(currentQId);
                if (isRunning) {
                    updateStats();
                    setTimeout(runAgentCycle, 5000);
                }
                return;
            }
        }

        if (result.status === 'need_redirect') {
            logTerminal('active', 'Navigating to answer form...');

            await new Promise((resolve) => {
                _isInternalNavigation = true;
                chrome.tabs.update(currentTabId, { url: `https://hoidap247.com/answer_question/${result.id}` });
                let resolved = false;
                const waitNav = (tId, info) => {
                    if (tId === currentTabId && info.status === 'complete' && !resolved) {
                        resolved = true;
                        chrome.tabs.onUpdated.removeListener(waitNav);
                        _isInternalNavigation = false;
                        resolve();
                    }
                };
                chrome.tabs.onUpdated.addListener(waitNav);
                setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        chrome.tabs.onUpdated.removeListener(waitNav);
                        _isInternalNavigation = false;
                        resolve();
                    }
                }, 10000);
            });
            logTerminal('done', 'Answer page loaded!');
        }

        await new Promise((resolve) => setTimeout(resolve, 5000));

        let liveCheckResults = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                if (!isRunning) {
                    logTerminal('warn', 'Agent stopped by user.');
                    return;
                }
                liveCheckResults = await chrome.scripting.executeScript({
                    target: { tabId: currentTabId },
                    func: (detectTexts, detectSelectors, blacklistSelectors, qTextSelector) => {
                        let hasForm = document.querySelector('form, #answer-form, .form-answer, textarea, .cke_editable, [contenteditable="true"]') !== null;
                        let answers = document.querySelectorAll('div[id^="answer_"], .box-answering, .content-answer-1, .box-reply, .item-answer, [itemprop="suggestedAnswer"], [itemprop="acceptedAnswer"]');
                        let ansCount = answers.length;

                        let typingUsers = document.querySelectorAll('.user-check.is_typing, .is_typing').length;
                        let answeringCount = typingUsers;

                        let docBodyText = (document.body.textContent || "").toLowerCase();
                        let isFull = false;
                        let fullTexts = detectTexts.split(',').map(s => s.trim());
                        for (let ft of fullTexts) { if (docBodyText.includes(ft)) { isFull = true; break; } }

                        let hasDisabledBtn = !!document.querySelector(detectSelectors);
                        let isViewOnly = !document.querySelector('form, .btn-answer, #btn-answer, button[type="submit"], .btn-send');

                        let liveQText = '';
                        let qTextEl = document.querySelector(qTextSelector || '.content-ques, .detail-ques-info, #hd247-question-detail');
                        if (qTextEl) {
                            liveQText = qTextEl.innerText || qTextEl.textContent || '';
                            liveQText = liveQText.replace(/\s*[-–—|]\s*hoidap247\.com.*/i, '').replace(/\s*câu hỏi\s*\d+\s*[-–—|]?.*/i, '').trim();
                        }

                        let liveImages = [];
                        let allImgs = document.querySelectorAll('img');
                        for (let img of allImgs) {
                            let ba = img.closest('div[id^="answer_"], .box-answering, .content-answer-1, .box-reply, .item-answer');
                            if (ba && !ba.closest('#hd247-question-detail') && !ba.closest('.content-ques')) continue;
                            let src = img.getAttribute('data-src') || img.src;
                            if (src && src.includes('picture/question') && !src.includes('avatar') && !src.includes('icon') && !src.includes('logo') && !src.includes('mathjax') && !src.includes('picture/answer')) {
                                if (!liveImages.includes(src)) liveImages.push(src);
                            }
                        }
                        let liveSubject = null;
                        let liveGrade = null;
                        let livePoints = null;

                        // 1. Breadcrumbs
                        const bcNodes = document.querySelectorAll('.breadcrumb a, .breadcrumb li, .breadcrumb span, ol.breadcrumb a, ol.breadcrumb li, ul.breadcrumb a, ul.breadcrumb li');
                        for (let el of bcNodes) {
                            let href = el.getAttribute('href') || el.href || '';
                            let t = (el.textContent || '').trim();
                            if (href) {
                                if (!liveGrade) {
                                    let hg = href.match(/(?:^|\/|-)(?:lop|khoi)-?([1-9]|1[0-2])(?:\/|\?|$|-)/i);
                                    if (hg) liveGrade = hg[1];
                                }
                                if (!liveSubject) {
                                    let sm = href.match(/\/mon-([a-z0-9-]+)/i);
                                    if (sm) {
                                        let s = sm[1];
                                        if (s.includes('toan')) liveSubject = 'Toán Học';
                                        else if (s.includes('vat-ly') || s.includes('vat-li') || s === 'ly') liveSubject = 'Vật Lý';
                                        else if (s.includes('hoa')) liveSubject = 'Hóa Học';
                                        else if (s.includes('sinh')) liveSubject = 'Sinh Học';
                                        else if (s.includes('van')) liveSubject = 'Ngữ Văn';
                                        else if (s.includes('anh')) liveSubject = 'Tiếng Anh';
                                        else if (s.includes('lich-su-va-dia-ly') || s.includes('ls-dl')) liveSubject = 'Lịch Sử & Địa Lý';
                                        else if (s.includes('su') || s.includes('lich-su')) liveSubject = 'Lịch Sử';
                                        else if (s.includes('dia')) liveSubject = 'Địa Lý';
                                        else if (s.includes('tin')) liveSubject = 'Tin Học';
                                        else if (s.includes('gdcd') || s.includes('cong-dan')) liveSubject = 'GDCD';
                                        else if (s.includes('cong-nghe')) liveSubject = 'Công Nghệ';
                                        else if (s.includes('khtn')) liveSubject = 'KHTN';
                                        else if (s.includes('tieng-viet')) liveSubject = 'Tiếng Việt';
                                        else if (s.includes('dao-duc')) liveSubject = 'Đạo đức';
                                        else if (s.includes('nhac') || s.includes('hoa') || s.includes('thuat')) liveSubject = 'Nhạc Họa';
                                    }
                                }
                            }
                            if (t) {
                                if (!liveGrade) {
                                    let gMatch = t.match(/\b(?:lớp|khối)\s*([1-9]|1[0-2])\b/i);
                                    if (gMatch) liveGrade = gMatch[1];
                                }
                            }
                        }

                        // 2. Question Info container
                        const infoNodes = document.querySelectorAll('.info-question1 a, .info-question1 span, .info-question1 li, .info-q a, .info-q span, .info-q li, .info-ques a, .info-ques span, .info-ques li, .detail-ques-info a, .detail-ques-info span, .detail-ques-info li, .box-info-question a, .box-info-question span, .box-info-question li, #hd247-question-detail a, #hd247-question-detail span, .content-ques span, .content-ques li');
                        for (let el of infoNodes) {
                            if (el.closest && el.closest('header, nav, .navbar, .menu, .sidebar, .scroll-sub, .list-sub, footer, #header, #footer')) continue;
                            let href = el.getAttribute('href') || '';
                            let t = (el.textContent || '').replace(/\s+/g, ' ').trim();
                            if (href) {
                                if (!liveGrade) {
                                    let hg = href.match(/(?:^|\/|-)(?:lop|khoi)-?([1-9]|1[0-2])(?:\/|\?|$|-)/i);
                                    if (hg) liveGrade = hg[1];
                                }
                                if (!liveSubject) {
                                    let sm = href.match(/\/mon-([a-z0-9-]+)/i);
                                    if (sm) {
                                        let s = sm[1];
                                        if (s.includes('toan')) liveSubject = 'Toán Học';
                                        else if (s.includes('vat-ly') || s.includes('vat-li') || s === 'ly') liveSubject = 'Vật Lý';
                                        else if (s.includes('hoa')) liveSubject = 'Hóa Học';
                                        else if (s.includes('sinh')) liveSubject = 'Sinh Học';
                                        else if (s.includes('van')) liveSubject = 'Ngữ Văn';
                                        else if (s.includes('anh')) liveSubject = 'Tiếng Anh';
                                        else if (s.includes('lich-su-va-dia-ly') || s.includes('ls-dl')) liveSubject = 'Lịch Sử & Địa Lý';
                                        else if (s.includes('su') || s.includes('lich-su')) liveSubject = 'Lịch Sử';
                                        else if (s.includes('dia')) liveSubject = 'Địa Lý';
                                        else if (s.includes('tin')) liveSubject = 'Tin Học';
                                        else if (s.includes('gdcd') || s.includes('cong-dan')) liveSubject = 'GDCD';
                                        else if (s.includes('cong-nghe')) liveSubject = 'Công Nghệ';
                                        else if (s.includes('khtn')) liveSubject = 'KHTN';
                                        else if (s.includes('tieng-viet')) liveSubject = 'Tiếng Việt';
                                        else if (s.includes('dao-duc')) liveSubject = 'Đạo đức';
                                        else if (s.includes('nhac') || s.includes('hoa') || s.includes('thuat')) liveSubject = 'Nhạc Họa';
                                    }
                                }
                            }
                            if (t) {
                                if (!liveGrade) {
                                    let gMatch = t.match(/\b(?:lớp|khối)\s*([1-9]|1[0-2])\b/i);
                                    if (gMatch) liveGrade = gMatch[1];
                                }
                                if (!livePoints) {
                                    let m = t.match(/^(\d+)\s*(?:đ|điểm|pts)$/i) || t.match(/\b(\d+)\s*(?:đ|điểm|pts)\b/i) || t.match(/(?:\+|điểm|diem|🪙)\s*:?\s*(\d+)/i) || t.match(/(\d+)\s*(?:điểm|đ)\b/i);
                                    if (m) {
                                        let v = parseInt(m[1]);
                                        if (!isNaN(v) && v > 0) livePoints = v;
                                    }
                                }
                            }
                        }

                        // 3. Fallback Document Title & Meta Description
                        if (!liveGrade) {
                            let titleText = (document.title || '').toLowerCase();
                            let titleGrade = titleText.match(/(?:lớp|khối)\s*([1-9]|1[0-2])(?!\d)/i) ||
                                titleText.match(/(?:toán|vật lí|vật lý|hóa học|hóa|sinh học|sinh|văn|tiếng anh|lịch sử|địa lí|địa lý|tin học|công nghệ|gdcd|khtn)\s*([1-9]|1[0-2])(?!\d)/i);
                            if (titleGrade) liveGrade = titleGrade[1];
                        }
                        if (!liveGrade) {
                            let metaDesc = '';
                            try { metaDesc = (document.querySelector('meta[name="description"]')?.content || '').toLowerCase(); } catch (e) { }
                            if (metaDesc) {
                                let metaGrade = metaDesc.match(/(?:lớp|khối)\s*([1-9]|1[0-2])(?!\d)/i) ||
                                    metaDesc.match(/(?:toán|vật lí|vật lý|hóa học|hóa|sinh học|sinh|văn|tiếng anh|lịch sử|địa lí|địa lý|tin học|công nghệ|gdcd|khtn)\s*([1-9]|1[0-2])(?!\d)/i);
                                if (metaGrade) liveGrade = metaGrade[1];
                            }
                        }

                        if (!liveGrade) liveGrade = '';

                        return { hasForm, ansCount, isFull: isFull || hasDisabledBtn || isViewOnly, answeringCount, liveQText, liveImages, liveInfo: { subject: liveSubject, grade: liveGrade, points: livePoints } };
                    },
                    args: [cloudConfig.fullDetectTexts, cloudConfig.fullDetectSelectors, cloudConfig.answerBlacklist, cloudConfig.selectors.qText]
                });
                if (liveCheckResults && liveCheckResults[0] && liveCheckResults[0].result) {
                    break;
                }
            } catch (errLive) {
                if (attempt < 3) await new Promise(r => setTimeout(r, 1500));
            }
        }

        if (!liveCheckResults || !liveCheckResults[0] || !liveCheckResults[0].result) {
            if (_singleQuestionOnly) {
                finishSingleQuestionEarly('⚠️ Không thể đọc được giao diện câu hỏi này lúc này. Hãy thử tải lại trang.', 'error');
                return;
            }
            logTerminal('warn', '⚠️ Không thể phân tích giao diện câu hỏi lúc này. Trở về trang chủ để thử câu khác...');
            _isInternalNavigation = true;
            chrome.tabs.update(currentTabId, { url: 'https://hoidap247.com/' });
            await new Promise(r => setTimeout(r, 4000));
            if (isRunning) runAgentCycle();
            return;
        }

        let liveCheck = liveCheckResults[0].result;
        let totalSlots = liveCheck.ansCount + liveCheck.answeringCount;
        if (!liveCheck.hasForm || liveCheck.isFull || liveCheck.ansCount >= 2 || totalSlots >= 2) {
            if (currentQId) answeredQuestions.push(currentQId);
            if (_singleQuestionOnly) {
                finishSingleQuestionEarly(`⚠️ Câu hỏi #${currentQId || _singleTargetQuestionId} đã đủ lượt trả lời hoặc bị khóa — dừng (không tự chuyển sang câu khác).`, 'warn');
                return;
            }
            logTerminal('warn', `Slot locked (ID: ${currentQId}, ans: ${liveCheck.ansCount}, typing: ${liveCheck.answeringCount})! Blacklisted. Returning to homepage...`);
            _isInternalNavigation = true;
            chrome.tabs.update(currentTabId, { url: 'https://hoidap247.com/' });
            await new Promise((resolve) => {
                let resolved = false;
                const timer = setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        chrome.tabs.onUpdated.removeListener(waitHome);
                        _isInternalNavigation = false;
                        resolve();
                    }
                }, 10000);
                const waitHome = (tId, info) => {
                    if (tId === currentTabId && info.status === 'complete') {
                        if (!resolved) {
                            resolved = true;
                            clearTimeout(timer);
                            chrome.tabs.onUpdated.removeListener(waitHome);
                            _isInternalNavigation = false;
                            resolve();
                        }
                    }
                };
                chrome.tabs.onUpdated.addListener(waitHome);
            });
            await new Promise(r => setTimeout(r, 3000));
            if (isRunning) runAgentCycle();
            return;
        }
        logTerminal('done', 'Slot confirmed open! Solving...');

        if (liveCheck.liveImages && liveCheck.liveImages.length > 0) {
            result.images = liveCheck.liveImages;
        }
        if (liveCheck.liveInfo) {
            if (liveCheck.liveInfo.subject && liveCheck.liveInfo.subject !== 'Khác' && (!result.info.subject || result.info.subject === 'Khác' || result.info.subject === 'Môn khác')) {
                result.info.subject = liveCheck.liveInfo.subject;
            }
            if (liveCheck.liveInfo.grade && liveCheck.liveInfo.grade.trim() && (!result.info.grade || !result.info.grade.trim())) {
                result.info.grade = liveCheck.liveInfo.grade.trim();
            }
            if (liveCheck.liveInfo.points && !result.info.points) {
                result.info.points = liveCheck.liveInfo.points;
            }
            logTerminal('active', `Live detect: ${result.info.subject} | Lớp ${result.info.grade || 'Chung'}${result.info.points ? ` | 🪙 ${result.info.points} điểm` : ''}`);
        }
        if (liveCheck.liveQText && liveCheck.liveQText.length > 5) {
            logTerminal('active', 'Re-extracted question from live DOM ✓');
            result.text = liveCheck.liveQText;
        } else if (result.text === '(live-extract)' || !result.text || result.text.length < 5) {
            logTerminal('warn', 'Live extract failed, trying document.title fallback...');
            const titleResults = await chrome.scripting.executeScript({
                target: { tabId: currentTabId },
                func: () => {
                    let t = document.title || '';
                    t = t.replace(/\s*[-–—|]\s*hoidap247\.com.*/i, '').replace(/\s*câu hỏi\s*\d+\s*[-–—|]?.*/i, '').trim();
                    return t || 'Câu hỏi không xác định';
                }
            });
            result.text = titleResults[0].result;
        }

        let cleanText = result.text.replace(/[\r\n\t]+/g, ' ').trim();
        const hasImages = Array.isArray(result.images) && result.images.length > 0;
        const isPrivilegedUser = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL || extUser?.isUncapped;
        const isPro = !!(extUser && (extUser.isPro || isPrivilegedUser));

        let solveProfile = 'freeStandard';
        let profileLabel = 'AI Standard';
        let directModelPayload = null;
        if (directSel) {
            solveProfile = 'proReasoning';
            profileLabel = `${directSel.name} (${directSel.providerLabel})`;
            directModelPayload = { id: directSel.id, provider: directSel.provider };
        } else if (louisagaAutoRouterMode && isAutoRouterAvailableForUser(extUser)) {
            solveProfile = 'auto';
            profileLabel = 'Auto';
        } else if (isPro) {
            if (louisagaReasoningAdvance) {
                solveProfile = 'proReasoning';
                profileLabel = 'AI Reasoning Ultra';
            } else if (louisagaAdvancedMode) {
                solveProfile = 'proAdvanced';
                profileLabel = 'AI Reasoning Pro';
            } else {
                solveProfile = 'proStandard';
                profileLabel = 'AI Reasoning Standard';
            }
        } else {
            if (louisagaAdvancedMode) {
                solveProfile = 'freeAdvanced';
                profileLabel = 'AI Pro';
            } else {
                solveProfile = 'freeStandard';
                profileLabel = 'AI Standard';
            }
        }

        logTerminal('active', `🚀 Đang gửi đề bài tới AI Server (${profileLabel})...`);

        let imagePayloads = [];
        if (result.images && result.images.length > 0) {
            for (let imgUrl of result.images.slice(0, 5)) {
                try {
                    let imgRes = await fetch(imgUrl);
                    let blob = await imgRes.blob();
                    let reader = new FileReader();
                    let base64data = await new Promise((resolve) => {
                        reader.onloadend = () => resolve(reader.result.split(',')[1]);
                        reader.readAsDataURL(blob);
                    });
                    if (base64data && base64data.length <= 2750000) {
                        imagePayloads.push({ mimeType: blob.type, data: base64data });
                    }
                } catch (err) { }
            }
        }

        // === AI SOLVING TIMER (dùng closure reference riêng từng lượt để không kẹt 00:00.0 khi retry nhiều lần) ===
        if (typeof _activeAiTimerCleanup === 'function') {
            try { _activeAiTimerCleanup('superseded'); } catch (_) { }
            _activeAiTimerCleanup = null;
        }
        const aiTimerStartMs = Date.now();
        let aiTimerInterval = null;
        let timerRowEl = null;
        let timerValueEl = null;
        let timerClosed = false;
        const fmtTime = (ms) => {
            const safeMs = Math.max(0, Number(ms) || 0);
            const m = Math.floor(safeMs / 60000);
            const s = Math.floor((safeMs % 60000) / 1000);
            const t = Math.floor((safeMs % 1000) / 100);
            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`;
        };
        const closeAiTimer = (mode = 'stopped', solveMeta = null) => {
            if (aiTimerInterval) { clearInterval(aiTimerInterval); aiTimerInterval = null; }
            if (timerClosed) return;
            timerClosed = true;
            if (_activeAiTimerCleanup === closeAiTimer) _activeAiTimerCleanup = null;
            const elapsed = fmtTime(Date.now() - aiTimerStartMs);
            if (!timerRowEl) return;
            if (mode === 'success') {
                timerRowEl.className = 'log-line log-success';
                const modelName = (solveMeta && typeof solveMeta === 'object') ? (solveMeta.modelName || solveMeta.model || '') : '';
                const modelBrand = (solveMeta && typeof solveMeta === 'object') ? (solveMeta.modelBrand || solveMeta.model || '') : '';
                const showModelTag = Boolean(isStaffUser(extUser) && modelName);
                const modelBadgeHtml = showModelTag
                    ? ` <span class="ai-solve-dot" style="color:var(--text-muted); margin:0 4px;">·</span> <span class="ai-solve-done-meta"><span class="ai-brand-inline-logo">${getModelBrandLogoSvg(modelBrand)}</span><span>${escapeHtml(modelName)}</span></span>`
                    : '';
                timerRowEl.innerHTML = `<div class="log-icon">✓</div><div class="log-msg">Đã giải xong trong <span style="font-family:'Courier New',monospace;font-weight:700;color:var(--neon-green,#34d399);letter-spacing:.5px;">${elapsed}</span>${modelBadgeHtml}</div>`;
            } else if (mode === 'error') {
                timerRowEl.className = 'log-line log-error';
                timerRowEl.innerHTML = `<div class="log-icon">✖</div><div class="log-msg">🧠 Lỗi sau <span style="font-family:'Courier New',monospace;font-weight:700;color:var(--neon-red,#f87171);letter-spacing:.5px;">${elapsed}</span></div>`;
            } else {
                timerRowEl.className = 'log-line log-warn';
                timerRowEl.innerHTML = `<div class="log-icon">⏹</div><div class="log-msg">Đã dừng giải bài <span style="font-family:'Courier New',monospace;font-weight:700;color:#fbbf24;letter-spacing:.5px;">(${elapsed})</span></div>`;
            }
            scrollTerminalIfPinned();
        };
        const startAiTimer = () => {
            const tb = document.getElementById('terminalBody');
            if (!tb) return;
            const row = document.createElement('div');
            row.className = 'log-line log-info';
            row.innerHTML = `<div class="log-icon"><span class="blink">⏱</span></div><div class="log-msg">Đang giải… <span class="ai-timer-value" style="font-variant-numeric:tabular-nums;font-family:'Courier New',monospace;color:var(--neon-cyan,#22d3ee);font-weight:700;letter-spacing:.5px;">00:00.0</span></div>`;
            tb.appendChild(row);
            timerRowEl = row;
            timerValueEl = row.querySelector('.ai-timer-value');
            _activeAiTimerCleanup = closeAiTimer;
            scrollTerminalIfPinned();
            aiTimerInterval = setInterval(() => {
                if (timerClosed || !timerValueEl) return;
                timerValueEl.textContent = fmtTime(Date.now() - aiTimerStartMs);
            }, 100);
        };
        const stopAiTimer = (solveMeta = null) => closeAiTimer('success', solveMeta);
        startAiTimer();

        let answer = null;
        let actualUsedModel = selectedModel;
        let currentSolveToken = '';
        let hasGeometryTrigger = false;
        let geometryImagePayload = null;
        try {
            let customPromptVal = (document.getElementById('customPrompt')?.value || '').trim();
            if (!customPromptVal) {
                try {
                    const stored = await new Promise(r => chrome.storage.local.get(['customPrompt', 'custom_prompt'], r));
                    customPromptVal = (stored?.customPrompt || stored?.custom_prompt || '').trim();
                } catch (e) { }
            }
            const solveRes = await solveWithBackend({
                questionId: currentQId || result.id || '',
                question: result.text || cleanText,
                images: imagePayloads,
                subject: result.info?.subject || 'Môn khác',
                grade: result.info?.grade || 'Chung',
                profile: solveProfile,
                ...(directModelPayload ? { directModel: directModelPayload } : {}),
                customPrompt: customPromptVal
            });
            const strippedClient = stripGeometryTriggerFromClient(solveRes.answer || '');
            answer = strippedClient.text;
            hasGeometryTrigger = Boolean(solveRes.hasGeometryTrigger || strippedClient.hasGeometryTrigger);
            currentSolveToken = solveRes.solveToken || '';
            if (solveRes.usageBar || solveRes.usage) {
                applyUsageBarFromServer(solveRes.usageBar, solveRes.usage);
            }
            if (solveRes.model) {
                actualUsedModel = solveRes.model;
                selectedModel = solveRes.model;
            }
            stopAiTimer({
                model: solveRes.model || '',
                modelName: solveRes.modelName || directSel?.name || '',
                modelBrand: solveRes.modelBrand || directSel?.brand || solveRes.model || ''
            });
        } catch (solveErr) {
            closeAiTimer('error');
            if (solveErr.sharedQuota || solveErr.switchedAccount) {
                logTerminal('warn', `⚠️ ${solveErr.message}`);
                showToast(solveErr.message, 'warning', 6000);
                stopAutoPilot();
                await showSharedQuotaModal({ isExceeded: true, remainingPoints: 0, percent: 0 });
                return;
            }
            if (solveErr.quotaExceeded) {
                logTerminal('error', `❌ ${solveErr.message}`);
                showToast(solveErr.message, 'error', 6000);
                stopAutoPilot();
                return;
            }
            if (solveErr.reasoningLimitExceeded) {
                logTerminal('warn', `⚠️ ${solveErr.message}`);
                showToast(solveErr.message, 'warning', 4000);
                setLouisagaReasoningAdvance(false);
                chrome.storage.local.set({ louisagaReasoningAdvance: false });
                try { updateModelDropdown(extUser); } catch (e) { }
                logTerminal('active', 'ℹ️ Tự động chuyển về AI Reasoning Standard để tiếp tục...');
                setTimeout(runAgentCycle, 2000);
                return;
            }
            if (solveErr.advancedLimitExceeded) {
                logTerminal('warn', `⚠️ ${solveErr.message}`);
                showToast(solveErr.message, 'warning', 4000);
                setLouisagaAdvancedMode(false);
                chrome.storage.local.set({ louisagaAdvancedMode: false });
                try { updateModelDropdown(extUser); } catch (e) { }
                logTerminal('active', `ℹ️ Tự động chuyển về ${extUser?.isPro ? 'AI Reasoning Standard' : 'AI Standard'} để tiếp tục...`);
                setTimeout(runAgentCycle, 2000);
                return;
            }
            const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
            if (isPrivileged) {
                const cleanSolveMsg = String(solveErr.message || '').replace(/^(?:\[Admin\/CTV Chi Tiết\]\s*)+/i, '').trim();
                logTerminal('error', `❌ [Admin/CTV Chi Tiết] Lỗi AI Server: ${cleanSolveMsg || 'Lỗi không xác định'}`);
            } else {
                const safeUserMsg = (!solveErr.status || solveErr.status >= 500)
                    ? 'Không thể kết nối AI. Vui lòng thử lại sau.'
                    : (solveErr.message || 'Không thể kết nối AI. Vui lòng thử lại sau.');
                logTerminal('error', `Lỗi AI Server: ${safeUserMsg}`);
            }
            if (currentQId && !skippedQuestions.includes(currentQId)) {
                skippedQuestions.push(currentQId);
            }
            logTerminal('warn', 'Bỏ qua câu hỏi này và chuyển tiếp sau 3s...');
            _isInternalNavigation = true;
            try {
                chrome.tabs.update(currentTabId, { url: 'https://hoidap247.com/' });
            } catch (eNav) { }
            setTimeout(() => {
                _isInternalNavigation = false;
                if (isRunning) runAgentCycle();
            }, 3000);
            return;
        }

        if (!answer || answer.trim().length < 3) {
            logTerminal('error', 'AI Server trả về đáp án rỗng.');
            if (currentQId) skippedQuestions.push(currentQId);
            logTerminal('warn', `Retrying in 5s...`);
            setTimeout(runAgentCycle, 5000);
            return;
        }

        // Đảm bảo 100% không bao giờ còn chuỗi kích hoạt T-P-R-A-D-T-B-D trong câu trả lời
        answer = stripGeometryTriggerFromClient(stripAsterisks(answer)).text;

        // === LUỒNG KÍCH HOẠT TỰ ĐỘNG AI SERVER VẼ HÌNH (CHẾ ĐỘ KHI ĐỀ YÊU CẦU / LUÔN LUÔN VẼ) ===
        const geoToggleEl = document.getElementById('geometryDrawToggle');
        const isClientGeoOn = geoToggleEl ? geoToggleEl.checked : true;
        const isServerGeoEnabled = cloudConfig.betaGeometryDraw?.enabled !== false && !cloudConfig.featuresLock?.lockGeometryDraw;
        let geoMode = document.getElementById('geometryDrawModeInput')?.value || '';
        if (!geoMode) {
            try {
                const stGeo = await chrome.storage.local.get(['geometryDrawMode']);
                geoMode = stGeo.geometryDrawMode || 'auto';
            } catch (_) {
                geoMode = 'auto';
            }
        }
        const rawQuestionForGeo = result.text || cleanText || '';
        const combinedMathCheckText = `${rawQuestionForGeo}\n${answer || ''}`;
        const isMathSubj = /toán/i.test(result.info?.subject || '') || SmartFilter.isGeometryText(rawQuestionForGeo);
        const geoShapeRegex = /\b(tam\s*giác|đường\s*tròn|nửa\s*đường\s*tròn|tứ\s*giác|đa\s*giác|lục\s*giác|ngũ\s*giác|hình\s*(vuông|chữ\s*nhật|thang|bình\s*hành|thoi|chiếu|chóp|hộp|nón|trụ|cầu)|tiếp\s*tuyến|cát\s*tuyến|dây\s*cung|đường\s*kính|bán\s*kính|đường\s*cao|phân\s*giác|trung\s*tuyến|trung\s*trực|trực\s*tâm|trọng\s*tâm|nội\s*tiếp|ngoại\s*tiếp|vuông\s*góc|song\s*song|giao\s*điểm|trung\s*điểm|tứ\s*diện|lăng\s*trụ|lập\s*phương|mặt\s*phẳng|mặt\s*cầu|đường\s*sinh|thiết\s*diện|tia\s*[A-Z]|góc\s*[A-Zˆ^]|đoạn\s*thẳng)\b/i;
        const explicitDrawReqRegex = /\b(vẽ\s*hình|dựng\s*hình|hình\s*vẽ\s*minh\s*họa|minh\s*họa\s*bằng\s*hình|vẽ\s*(tam\s*giác|đường\s*tròn|nửa\s*đường\s*tròn|tứ\s*giác|hình|chóp|lăng\s*trụ|góc|đoạn|tia))\b/i;

        const shouldAutoDraw = isClientGeoOn && isServerGeoEnabled && (
            geoMode === 'always'
                ? (hasGeometryTrigger || SmartFilter.isGeometryText(rawQuestionForGeo) || (isMathSubj && (geoShapeRegex.test(rawQuestionForGeo) || geoShapeRegex.test(combinedMathCheckText))))
                : (hasGeometryTrigger || (isMathSubj && explicitDrawReqRegex.test(rawQuestionForGeo)))
        );

        if (shouldAutoDraw) {
            const geoWidget = startGeometryProgressWidget(
                geoMode === 'always' ? '📐 AI Vẽ Hình (Luôn vẽ • x2 Usage)' : '📐 AI Vẽ Hình (Beta • x2 Usage)'
            );
            try {
                // Giữ nguyên 100% đề bài tiếng Việt (bổ sung toàn bộ ngữ cảnh các câu a,b,c từ lời giải nếu đề bài gốc là ảnh)
                const hasQuestionGeoContext = SmartFilter.isGeometryText(rawQuestionForGeo) || geoShapeRegex.test(rawQuestionForGeo) || rawQuestionForGeo.trim().length >= 45;
                const questionPayloadForGeo = hasQuestionGeoContext
                    ? rawQuestionForGeo
                    : `${rawQuestionForGeo}\n\n[Dữ kiện hình học trích từ đề ảnh & toàn bộ các câu a,b,c]:\n${String(answer || '').slice(0, 4000)}`;

                const geoRes = await drawGeometryWithBackend({
                    questionId: currentQId || result.id || '',
                    question: questionPayloadForGeo,
                    subject: result.info?.subject || 'Toán Học',
                    grade: result.info?.grade || 'Chung',
                    profile: solveProfile
                });
                if (geoRes?.usageBar) {
                    applyUsageBarFromServer(geoRes.usageBar);
                }
                if (geoRes?.blueprint) {
                    geoWidget.setStage('Đang kết xuất ảnh Vector chuẩn SGK...');
                    const renderCfg = geoRes.renderConfig || cloudConfig.betaGeometryDraw?.renderConfig || {};
                    const rendered = await renderGeometryBlueprintToPng(geoRes.blueprint, renderCfg);
                    if (rendered?.dataUrl) {
                        geometryImagePayload = {
                            dataUrl: rendered.dataUrl,
                            width: rendered.width,
                            height: rendered.height
                        };
                        geoWidget.setStage('Đang tải ảnh gốc lên Hoidap247...');
                        // Đảm bảo tab trả lời đã tải xong hoàn toàn trước khi đính kèm ảnh gốc
                        try {
                            const tabCheck = await chrome.tabs.get(currentTabId);
                            if (tabCheck && tabCheck.status !== 'complete') {
                                await new Promise((resolve) => {
                                    const tm = setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpd); resolve(); }, 6000);
                                    const onUpd = (tId, info) => {
                                        if (tId === currentTabId && info.status === 'complete') {
                                            clearTimeout(tm);
                                            chrome.tabs.onUpdated.removeListener(onUpd);
                                            resolve();
                                        }
                                    };
                                    chrome.tabs.onUpdated.addListener(onUpd);
                                });
                            }
                        } catch (_) { }

                        let uploadRes = await injectGeometryImageIntoTab(currentTabId, geometryImagePayload);
                        if (!uploadRes?.injected) {
                            await new Promise(r => setTimeout(r, 750));
                            uploadRes = await injectGeometryImageIntoTab(currentTabId, geometryImagePayload);
                        }
                        if (uploadRes?.injected) {
                            geoWidget.succeed('Đã dựng hình & tải ảnh gốc lên Hoidap247', rendered.dataUrl);
                        } else {
                            geoWidget.fail('Đã dựng hình nhưng chưa gắn được vào ô Gửi ảnh → nộp lời giải chữ');
                        }
                    } else {
                        geoWidget.fail('Không kết xuất được ảnh hình học → nộp lời giải chữ');
                    }
                } else {
                    geoWidget.fail('Không có dữ liệu dựng hình → nộp lời giải chữ');
                }
            } catch (geoErr) {
                const isPriv = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.email === EXT_ADMIN_EMAIL;
                geoWidget.fail(isPriv
                    ? `Vẽ hình lỗi (${geoErr.message}) → nộp lời giải chữ`
                    : 'Bỏ qua hình minh họa → nộp lời giải chữ');
            }
        }

        let sigHtml = '';
        try {
            const sigData = await chrome.storage.local.get(['sigEnabled', 'sigText', 'sigColor', 'sigStyle']);
            const isSigOn = sigData.sigEnabled === true || String(sigData.sigEnabled) === 'true';
            if (isSigOn) {
                let rawSig = (sigData.sigText && String(sigData.sigText).trim()) ? String(sigData.sigText).trim() : 'Admin';
                let sigColor = (sigData.sigColor && String(sigData.sigColor).trim()) ? String(sigData.sigColor).trim() : 'blue';
                let sigStyleVal = (sigData.sigStyle && String(sigData.sigStyle).trim()) ? String(sigData.sigStyle).trim() : 'normal';

                let latexFull = '';
                // Nếu người dùng chủ động nhập chuỗi LaTeX (có chứa $ hoặc \)
                if (rawSig.includes('$') || rawSig.includes('\\')) {
                    if (rawSig.startsWith('$') && rawSig.endsWith('$')) {
                        latexFull = rawSig;
                    } else if (rawSig.startsWith('$$') && rawSig.endsWith('$$')) {
                        latexFull = rawSig;
                    } else if (rawSig.startsWith('[tex]') && rawSig.endsWith('[/tex]')) {
                        latexFull = `$${rawSig.slice(5, -6).trim()}$`;
                    } else {
                        latexFull = `$${rawSig}$`;
                    }
                } else {
                    const safeSigText = rawSig.replace(/[\\$]/g, '');
                    let latexInner = `\\text{${safeSigText}}`;
                    if (sigStyleVal === 'bold') {
                        latexInner = `\\textbf{${safeSigText}}`;
                    } else if (sigStyleVal === 'italic') {
                        latexInner = `\\textit{${safeSigText}}`;
                    } else if (sigStyleVal === 'bolditalic') {
                        latexInner = `\\textbf{\\textit{${safeSigText}}}`;
                    } else if (sigStyleVal === 'underline') {
                        latexInner = `\\underline{\\text{${safeSigText}}}`;
                    } else if (sigStyleVal === 'boldunderline') {
                        latexInner = `\\underline{\\textbf{${safeSigText}}}`;
                    }
                    latexFull = `$\\color{${sigColor}}{${latexInner}}$`;
                }

                sigHtml = `<br><br><p>${latexFull}</p>`;
                logTerminal('active', `✍️ Ký tên (LaTeX): ${latexFull}`);
            }
        } catch (e) { }

        const isDraftMode = document.getElementById('draftModeToggle')?.checked || false;
        const submitSpeed = document.getElementById('submitSpeedSelect')?.value || 'medium';
        const isBypass = (await chrome.storage.local.get(['bypassComment'])).bypassComment !== false;

        let homeTargetUrl = 'https://hoidap247.com/';
        if (filterSubject.length === 1 && filterSubject[0] !== 'all' && SUBJECT_URL_MAP[filterSubject[0]]) {
            homeTargetUrl = SUBJECT_URL_MAP[filterSubject[0]];
        }

        const autoFillCode = async (answerText, cloudInjectionStr, signatureHtml, isDraftMode, submitSpeed, isBypass = true, targetQuestionId = '', geoImgPayload = null) => {
            // Helper chuẩn hóa mã ngôn ngữ TinyMCE codesample trên Hoidap247
            const normalizeCodeLanguage = (lang, codeSnippet = '') => {
                const raw = (lang || '').toLowerCase().trim().replace(/[^a-z0-9#+-]/g, '');
                if (['cpp', 'c++', 'cxx', 'cc', 'h', 'hpp'].includes(raw)) return 'cpp';
                if (['python', 'py', 'python3', 'py3'].includes(raw)) return 'python';
                if (['pascal', 'pas', 'delphi'].includes(raw)) return 'pascal';
                if (['csharp', 'c#', 'cs'].includes(raw)) return 'csharp';
                if (raw === 'c') return 'c';
                if (['java'].includes(raw)) return 'java';
                if (['javascript', 'js', 'node', 'nodejs', 'ts', 'typescript'].includes(raw)) return 'javascript';
                if (['html', 'xml', 'markup', 'svg', 'xhtml'].includes(raw)) return 'markup';
                if (['css', 'scss', 'sass', 'less'].includes(raw)) return 'css';
                if (['php'].includes(raw)) return 'php';
                if (['ruby', 'rb'].includes(raw)) return 'ruby';

                if (codeSnippet) {
                    if (/program\s+\w+|begin[\s\S]+end\.|writeln|readln|var\s+\w+\s*:/i.test(codeSnippet)) return 'pascal';
                    if (/#include\s*<|std::|cout\s*<<|cin\s*>>|using\s+namespace\s+std/i.test(codeSnippet)) return 'cpp';
                    if (/printf\s*\(|scanf\s*\(|#include\s*<stdio\.h>/i.test(codeSnippet)) return 'c';
                    if (/def\s+\w+\s*\(|import\s+\w+|print\s*\(|elif\s+|input\s*\(/i.test(codeSnippet)) return 'python';
                    if (/public\s+class\s+\w+|System\.out\.println/i.test(codeSnippet)) return 'java';
                    if (/using\s+System|Console\.WriteLine|namespace\s+\w+/i.test(codeSnippet)) return 'csharp';
                    if (/function\s+\w+\s*\(|const\s+\w+\s*=|let\s+\w+\s*=|console\.log/i.test(codeSnippet)) return 'javascript';
                    if (/<\?php|echo\s+\$/i.test(codeSnippet)) return 'php';
                    if (/<!DOCTYPE\s+html|<html|<div|<p\b/i.test(codeSnippet)) return 'markup';
                }
                return 'cpp';
            };

            const escapeCodeHtml = (code) => {
                if (!code) return '';
                return code
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
            };

            const formatAnswer = (rawText) => {
                if (!rawText) return '';
                let text = String(rawText)
                    .replace(/(?:\r?\n|\s)*[`*_\s(\[]*\bT-P-R-A-D-T-B-D\b[`*_\s).\]]*(?=\r?\n|$)/gi, '')
                    .replace(/\bT-P-R-A-D-T-B-D\b[\s.]*/gi, '')
                    .trim();
                const preserved = [];
                // 1. Giữ các khối pre/code đã có sẵn
                text = text.replace(/<pre\b[^>]*class=["']language-([^"']+)["'][^>]*>([\s\S]*?)<\/pre>/gi, (match) => {
                    preserved.push(match);
                    return `__PRESERVED_BLOCK_${preserved.length - 1}__`;
                });
                // 2. Chuyển đổi markdown code blocks ```lang ... ``` sang <pre class="language-lang"><code>...</code></pre>
                text = text.replace(/```([a-zA-Z0-9_#+-]*)\r?\n([\s\S]*?)```/g, (match, lang, codeContent) => {
                    const cleanCode = codeContent.replace(/^\r?\n+|\r?\n+$/g, '');
                    const normLang = normalizeCodeLanguage(lang, cleanCode);
                    const encodedCode = escapeCodeHtml(cleanCode);
                    preserved.push(`<pre class="language-${normLang}"><code>${encodedCode}</code></pre>`);
                    return `__PRESERVED_BLOCK_${preserved.length - 1}__`;
                });
                // 3. Inline code
                text = text.replace(/`([^`\n]+)`/g, (match, inlineCode) => {
                    return `<code>${escapeCodeHtml(inlineCode)}</code>`;
                });
                // 4. Thay \n thành <br> ở text thường
                let parts = text.split(/(__PRESERVED_BLOCK_\d+__)/g);
                for (let i = 0; i < parts.length; i++) {
                    if (!parts[i].startsWith('__PRESERVED_BLOCK_')) {
                        parts[i] = parts[i].replace(/\r?\n/g, '<br>');
                    }
                }
                text = parts.join('');
                // 5. Khôi phục các khối code sample
                text = text.replace(/__PRESERVED_BLOCK_(\d+)__/g, (_, idx) => preserved[parseInt(idx)]);
                return text;
            };

            let fullHtml = formatAnswer(answerText);
            if (signatureHtml) fullHtml += signatureHtml;

            // TARGETED SELECTIVE MASKING: Bảo vệ LaTeX và HTML, chỉ lách trúng đích từ cấm và link/URL
            if (isBypass) {
                try {
                    const engine = window.__HD247_TEXT_MASK__;
                    if (engine && typeof engine.processBypassText === 'function') {
                        fullHtml = engine.processBypassText(fullHtml);
                    }
                } catch (e) { }
            }

            // Lưu ý: KHÔNG ghép trực tiếp chuỗi base64 100KB vào fullHtml trước khi chạy humanTypeIntoEditor
            // vì vòng lặp gõ từng từ sẽ bị nghẽn hoặc làm TinyMCE lọc mất ảnh chưa upload.
            // Thay vào đó, gõ lời giải văn bản trước rồi thực thi 6-Layer In-Memory Image Upload & TinyMCE Sync!

            let success = false;
            const sendSubmittedOnce = () => {
                try {
                    if (window.__HD247_SUBMITTED_ONCE__) return;
                    window.__HD247_SUBMITTED_ONCE__ = true;
                    chrome.runtime.sendMessage({ action: "AGENT_SUBMITTED", questionId: targetQuestionId });
                } catch (e) { }
            };

            // 1. Lắng nghe thông điệp hoàn thành từ Network Interceptor (Fetch / XHR)
            try {
                window.addEventListener('message', (evt) => {
                    if (evt?.data?.type === '__HD247_ANSWER_SUBMITTED__') {
                        sendSubmittedOnce();
                    }
                });
            } catch (e) { }

            // 2. Lắng nghe HTML form submit
            try {
                document.addEventListener('submit', (e) => {
                    const f = e?.target;
                    if (!f) return;
                    const html = String(f.innerHTML || '');
                    const act = String(f.getAttribute?.('action') || '');
                    if (html.includes('answer_content') || act.includes('answer') || act.includes('answer_question')) {
                        sendSubmittedOnce();
                    }
                }, true);
            } catch (e) { }

            // 3. Lắng nghe Click toàn diện trên các nút trả lời của Hoidap247 ngay từ đầu
            try {
                const isSubmitButton = (el) => {
                    if (!el || el === document.body || el === document.documentElement) return false;
                    if (el.id === 'agent-cancel-btn') return false;

                    // A. Selector đặc trưng trên Hoidap247
                    if (el.matches?.('.btn-answer, #btn_answer, #btn-answer, .btn-send-answer, .btn-submit-answer, .btn-add-answer, #btn-submit-answer, [class*="submit-answer"], [class*="send-answer"], .btn-send, button.btn-primary, button[type="submit"], input[type="submit"]')) {
                        return true;
                    }

                    // B. Nằm trong container form trả lời
                    const inAnswerForm = !!el.closest('#form_answer, .answer-form, .form-answer, .box-answer, .box-answering');
                    const isClickable = el.matches?.('button, a, input[type="submit"], input[type="button"], [role="button"], div.btn, span.btn, .btn');

                    const txt = (el.textContent || el.innerText || el.value || '').toLowerCase().trim();
                    const id = (el.id || '').toLowerCase();
                    const cls = (el.className || '').toString().toLowerCase();

                    if (inAnswerForm && isClickable) {
                        if (txt.includes('gửi') || txt.includes('trả lời') || txt.includes('nộp') || id.includes('answer') || id.includes('submit') || cls.includes('answer') || cls.includes('submit')) {
                            return true;
                        }
                    }

                    if (isClickable) {
                        if (txt === 'gửi trả lời' || txt === 'trả lời' || txt === 'gửi câu trả lời' || txt === 'nộp' || txt.includes('gửi trả lời') || txt.includes('gửi câu trả lời')) {
                            return true;
                        }
                        if (id.includes('btn-answer') || id.includes('btn_answer') || id.includes('btn-send-answer') || id.includes('submit-answer')) {
                            return true;
                        }
                        if (cls.includes('btn-send-answer') || cls.includes('btn-answer') || cls.includes('btn-submit-answer')) {
                            return true;
                        }
                    }

                    return false;
                };

                document.addEventListener('click', (e) => {
                    const target = e?.target;
                    if (!target) return;
                    const btn = target.closest?.('button, a, input[type="submit"], input[type="button"], [role="button"], div.btn, span.btn, .btn, .btn-answer, #btn_answer, #btn-answer, .btn-send-answer, .btn-submit-answer') || target;
                    if (isSubmitButton(btn)) {
                        sendSubmittedOnce();
                    }
                }, true);
            } catch (e) { }

            // === HUMAN-LIKE TYPING SIMULATION ===
            // Chiến lược: Chia HTML thành các "word group" (từ + tags liền kề),
            // progressive setContent tăng dần từng nhóm từ → người dùng NHÌN THẤY
            // text xuất hiện từ từ trong editor, giống người gõ.
            const humanTypeIntoEditor = async (htmlContent) => {
                // Tách HTML thành các nhóm từ để progressive setContent
                // Mỗi nhóm = 1-3 từ text + bất kỳ tags nào đi kèm
                const splitIntoWordGroups = (html) => {
                    const groups = [];
                    // Regex tách tags khỏi text
                    const parts = html.split(/(<[^>]+>)/g).filter(p => p.length > 0);
                    let currentGroup = '';
                    let wordCount = 0;
                    const wordsPerGroup = () => Math.floor(Math.random() * 3) + 1; // 1-3 từ/nhóm
                    let targetWords = wordsPerGroup();

                    for (const part of parts) {
                        if (part.startsWith('<')) {
                            // HTML tag → luôn gom vào group hiện tại
                            currentGroup += part;
                        } else {
                            // Text → đếm từ, tách khi đủ
                            const chars = [...part];
                            for (const ch of chars) {
                                currentGroup += ch;
                                if (ch === ' ' || ch === '\n') {
                                    wordCount++;
                                    if (wordCount >= targetWords) {
                                        groups.push(currentGroup);
                                        currentGroup = '';
                                        wordCount = 0;
                                        targetWords = wordsPerGroup();
                                    }
                                }
                            }
                        }
                    }
                    if (currentGroup) groups.push(currentGroup);
                    return groups;
                };

                // Delay giữa các nhóm từ — mô phỏng tốc độ gõ thực
                const getGroupDelay = (groupText) => {
                    const stripped = groupText.replace(/<[^>]+>/g, '');
                    const lastChar = stripped.slice(-1);
                    // Kết thúc câu → nghỉ lâu (suy nghĩ)
                    if ('.!?'.includes(lastChar)) return Math.floor(Math.random() * 300) + 250;
                    // Xuống dòng → nghỉ vừa
                    if (lastChar === '\n' || stripped.includes('\n')) return Math.floor(Math.random() * 200) + 150;
                    // Dấu phẩy, chấm phẩy → nghỉ nhẹ
                    if (',;:'.includes(lastChar)) return Math.floor(Math.random() * 120) + 80;
                    // Random "thinking pause" (8% xác suất)
                    if (Math.random() < 0.08) return Math.floor(Math.random() * 250) + 200;
                    // Gõ bình thường: ~80-200ms per word group
                    return Math.floor(Math.random() * 120) + 80;
                };

                const wordGroups = splitIntoWordGroups(htmlContent);
                if (wordGroups.length === 0) return false;

                // Phương pháp 1: TinyMCE API — progressive setContent từng nhóm từ
                try {
                    let script = document.createElement('script');
                    script.textContent = 'document.body.setAttribute("data-tinymce-available", typeof tinymce !== "undefined" && (tinymce.get("answer_content") || tinymce.activeEditor) ? "true" : "false");';
                    (document.head || document.documentElement).appendChild(script); script.remove();
                    const hasTinymce = document.body.getAttribute('data-tinymce-available') === 'true';

                    if (hasTinymce) {
                        let accumulated = '';
                        for (let i = 0; i < wordGroups.length; i++) {
                            accumulated += wordGroups[i];
                            // setContent mỗi group → text xuất hiện dần
                            let setScript = document.createElement('script');
                            let jsonChunk = JSON.stringify(accumulated);
                            setScript.textContent = 'if(typeof tinymce!=="undefined"){var e=tinymce.get("answer_content")||tinymce.activeEditor;if(e){e.setContent(' + jsonChunk + ');e.fire("input");e.fire("change");document.body.setAttribute("data-filled","true");}}';
                            (document.head || document.documentElement).appendChild(setScript); setScript.remove();
                            // Delay tự nhiên giữa các nhóm từ
                            const delay = getGroupDelay(wordGroups[i]);
                            if (delay > 0 && i < wordGroups.length - 1) {
                                await new Promise(r => setTimeout(r, delay));
                            }
                        }
                        // Fire final nodeChanged
                        let finalScript = document.createElement('script');
                        finalScript.textContent = 'if(typeof tinymce!=="undefined"){var e=tinymce.get("answer_content")||tinymce.activeEditor;if(e){e.fire("change");e.nodeChanged();}}';
                        (document.head || document.documentElement).appendChild(finalScript); finalScript.remove();
                        if (document.body.getAttribute('data-filled') === 'true') return true;
                    }
                } catch (e) { }

                // Phương pháp 2: iframe TinyMCE body — progressive innerHTML
                try {
                    let iframe = document.getElementById('answer_content_ifr') || document.querySelector('iframe.tox-edit-area__iframe');
                    if (iframe) {
                        let innerDoc = iframe.contentDocument || iframe.contentWindow.document;
                        let tinymceBody = innerDoc.getElementById('tinymce') || innerDoc.body;
                        if (tinymceBody) {
                            let accumulated = '';
                            for (let i = 0; i < wordGroups.length; i++) {
                                accumulated += wordGroups[i];
                                tinymceBody.innerHTML = accumulated;
                                tinymceBody.dispatchEvent(new Event('input', { bubbles: true }));
                                const delay = getGroupDelay(wordGroups[i]);
                                if (delay > 0 && i < wordGroups.length - 1) {
                                    await new Promise(r => setTimeout(r, delay));
                                }
                            }
                            tinymceBody.dispatchEvent(new Event('change', { bubbles: true }));
                            return true;
                        }
                    }
                } catch (e) { }

                // Phương pháp 3: Textarea — gõ từng ký tự thật
                try {
                    let textarea = document.querySelector('textarea#answer_content, textarea[name="answer_content"]');
                    if (textarea) {
                        const textContent = htmlContent.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
                        let typed = '';
                        for (const ch of textContent) {
                            typed += ch;
                            textarea.value = typed;
                            textarea.dispatchEvent(new Event('input', { bubbles: true }));
                            const delay = ch === ' ' || ch === '\n'
                                ? Math.floor(Math.random() * 100) + 60
                                : Math.floor(Math.random() * 50) + 20;
                            await new Promise(r => setTimeout(r, delay));
                        }
                        return true;
                    }
                } catch (e) { }

                return false;
            };

            try {
                success = await humanTypeIntoEditor(fullHtml);
            } catch (e) {
                // Fallback: instant paste nếu typing simulation lỗi
                try {
                    let script = document.createElement('script');
                    let jsonContent = JSON.stringify(fullHtml);
                    let code = 'if(typeof tinymce!=="undefined"){var e=tinymce.get("answer_content")||tinymce.activeEditor;if(e){e.setContent(' + jsonContent + ');e.save();if(typeof tinymce.triggerSave==="function")tinymce.triggerSave();e.fire("change");document.body.setAttribute("data-filled","true");}}';
                    script.textContent = code;
                    (document.head || document.documentElement).appendChild(script); script.remove();
                    success = document.body.getAttribute('data-filled') === 'true';
                } catch (e2) { }
            }

            let overlay = document.createElement('div');
            overlay.style.cssText = "position:fixed; top:30px; right:30px; background:linear-gradient(135deg, #0d1117, #21262d); color:#c9d1d9; padding:15px 25px; border-radius:12px; z-index:999999; box-shadow:0 10px 30px rgba(0,0,0,0.5); font-family:'Courier New', monospace; font-size: 14px; border: 1px solid #30363d; display: flex; flex-direction: column; align-items: flex-end; gap: 8px;";
            document.body.appendChild(overlay);

            // Tính toán thời gian chờ theo độ dài câu trả lời và tốc độ được cấu hình
            let speed = submitSpeed || 'medium';
            let countdown = 120;
            const textLen = (answerText || '').length;

            if (speed === 'instant') {
                countdown = 0;
            } else if (speed === 'fast') {
                countdown = Math.ceil(textLen * 0.08) + 30;
                if (countdown < 30) countdown = 30;
                if (countdown > 150) countdown = 150;
            } else if (speed === 'slow') {
                countdown = Math.ceil(textLen * 0.16) + 100;
                if (countdown < 100) countdown = 100;
                if (countdown > 350) countdown = 350;
            } else { // medium
                countdown = Math.ceil(textLen * 0.12) + 60;
                if (countdown < 60) countdown = 60;
                if (countdown > 240) countdown = 240;
            }

            let isCancelled = false;
            window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });

            if (isDraftMode) {
                overlay.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 10px; font-weight: bold;">
                        <span style="color:#fbbf24;">[DRAFT MODE]</span> Đã điền sẵn đáp án.
                    </div>
                    <div style="font-size: 11px; margin-top: 5px; color: var(--text-muted);">
                        Vui lòng tự kiểm duyệt, chỉnh sửa và ấn "Gửi trả lời".
                    </div>
                `;
                return;
            }

            const executeSubmit = () => {
                overlay.innerHTML = `<span style="color:#58a6ff; font-weight:bold;">[AUTO]</span> Đang nộp bài...`;
                try {
                    let syncScr = document.createElement('script');
                    syncScr.textContent = 'if(typeof tinymce!=="undefined"){var e=tinymce.get("answer_content")||tinymce.activeEditor;if(e){e.save();}if(typeof tinymce.triggerSave==="function")tinymce.triggerSave();}';
                    (document.head || document.documentElement).appendChild(syncScr); syncScr.remove();
                } catch (_) { }

                let clicked = false;
                let exactBtns = document.querySelectorAll('a.btn-send-answer, #btn-submit-answer, .btn-submit-answer, .btn-add-answer, button.btn-primary');
                for (let b of exactBtns) { if (b.offsetWidth > 0 || b.offsetHeight > 0 || b.getClientRects().length > 0) { b.click(); clicked = true; break; } }

                if (!clicked) {
                    let allBtns = document.querySelectorAll('button, input[type="submit"], input[type="button"], a.btn, div.btn, a');
                    for (let b of allBtns) {
                        if (b.offsetWidth === 0 && b.offsetHeight === 0) continue;
                        let text = (b.textContent || b.innerText || b.value || '').toLowerCase().trim();
                        if (text === 'gửi trả lời' || text === 'trả lời' || text === 'gửi câu trả lời') { b.click(); clicked = true; break; }
                    }
                }

                if (!clicked) {
                    let forms = document.querySelectorAll('form');
                    for (let f of forms) {
                        if (f.innerHTML.includes('answer_content') || (f.action && f.action.includes('answer'))) {
                            let submitEvent = new Event('submit', { cancelable: true, bubbles: true });
                            f.dispatchEvent(submitEvent);
                            if (!submitEvent.defaultPrevented) f.submit();
                            clicked = true; break;
                        }
                    }
                }

                if (clicked) {
                    overlay.innerHTML = `<span style="color:#3fb950; font-weight:bold;">[SUCCESS]</span> Submitted! System will redirect in 5s...`;
                    sendSubmittedOnce();
                } else {
                    overlay.innerHTML = `<span style="color:#f85149; font-weight:bold;">[ERROR]</span> Lỗi ấn nút. Hủy Auto!`;
                    chrome.runtime.sendMessage({ action: "AGENT_ABORTED" });
                }
            };

            // Nếu người dùng chọn chế độ Nộp luôn (instant)
            if (speed === 'instant') {
                overlay.innerHTML = `<span style="color:#58a6ff; font-weight:bold;">[AUTO]</span> Đang nộp luôn...`;
                setTimeout(() => {
                    if (!isCancelled) executeSubmit();
                }, 500);
                return;
            }

            const renderOverlay = () => {
                if (isCancelled) return;
                overlay.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 10px; font-weight: bold;">
                        <span style="color:#58a6ff;">[AUTO]</span> Tự nộp sau <b style="color:#ff7b72; font-size:16px;">${countdown}s</b>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button id="agent-cancel-btn" style="background: #f85149; color: white; border: none; padding: 6px 15px; border-radius: 6px; font-weight: bold; cursor: pointer;">🛑 HỦY AUTO</button>
                    </div>
                `;
                let cBtn = document.getElementById('agent-cancel-btn');
                if (cBtn) {
                    cBtn.addEventListener('click', () => {
                        isCancelled = true;
                        clearInterval(timer);
                        overlay.innerHTML = `<span style="color:#fbbf24; font-weight:bold;">[THỦ CÔNG]</span> Đã dừng tự động nộp. Bạn hãy kiểm tra lại bài và ấn <b>"Gửi trả lời"</b> trên web khi sẵn sàng.`;
                        chrome.runtime.sendMessage({ action: "AGENT_PAUSED_AUTO" });
                        setTimeout(() => overlay.remove(), 4000);
                    });
                }
            };
            renderOverlay();

            let timer = setInterval(() => {
                if (isCancelled) return;
                countdown--;
                if (countdown > 0) renderOverlay();
                else {
                    clearInterval(timer);
                    executeSubmit();
                }
            }, 1000);
        };

        logTerminal('active', 'Injecting auto-fill & submit script...');

        const injectAndListen = async () => {
            const messageHandler = (msg) => {
                if (msg.action === "AGENT_SUBMITTED") {
                    chrome.runtime.onMessage.removeListener(messageHandler);
                    logTerminal('active', 'Submitted! Saving to Firebase...');

                    completedCount++;
                    (async () => {
                        try {
                            await ensureFreshExtToken();
                            await logSubmission(result, answer, actualUsedModel || selectedModel, currentTabId, currentSolveToken);
                            if (currentQId) answeredQuestions.push(currentQId);
                            const isPrivilegedUser = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.email === EXT_ADMIN_EMAIL;
                            if (isPrivilegedUser) {
                                logTerminal('done', 'Saved submission to Firebase!');
                            }
                        } catch (e) {
                            if (currentQId) answeredQuestions.push(currentQId);
                            const isPrivilegedUser = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.email === EXT_ADMIN_EMAIL;
                            if (isPrivilegedUser) {
                                logTerminal('warn', 'Save error: ' + e.message);
                            }
                        }
                        updateStats();
                    })();

                    const submitListener = (tId, info) => {
                        if (tId === currentTabId && info.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(submitListener);
                            logTerminal('active', 'Page loaded. Redirecting to home/subject page in 5s...');

                            setTimeout(() => {
                                if (!isRunning) return;
                                _isInternalNavigation = true;
                                chrome.tabs.update(currentTabId, { url: homeTargetUrl });

                                const homeListener = (hId, hInfo, hTab) => {
                                    if (hId === currentTabId && hInfo.status === 'complete') {
                                        chrome.tabs.onUpdated.removeListener(homeListener);
                                        _isInternalNavigation = false;
                                        if (!isRunning) return;

                                        logTerminal('done', `Round ${currentLoop} completed!`);

                                        if (currentLoop < maxLoops) {
                                            currentLoop++;
                                            updateStats();
                                            logTerminal('active', 'Cooldown 10s before next round...');
                                            setTimeout(runAgentCycle, 10000);
                                        } else {
                                            logTerminal('done', `🎉 COMPLETED ALL ${maxLoops} TASKS!`, `<br><button id="exitTerminalBtn" style="background: #3fb950; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; margin-top: 10px;">Exit Terminal</button>`);
                                            isRunning = false;
                                            _singleQuestionOnly = false;
                                            _singleTargetQuestionId = null;
                                            setTimeout(() => {
                                                let exitBtn = document.getElementById('exitTerminalBtn');
                                                if (exitBtn) exitBtn.addEventListener('click', () => location.reload());
                                            }, 100);
                                        }
                                    }
                                };
                                chrome.tabs.onUpdated.addListener(homeListener);
                            }, 5000);
                        }
                    };
                    chrome.tabs.onUpdated.addListener(submitListener);
                } else if (msg.action === "AGENT_PAUSED_AUTO") {
                    isRunning = false;
                    _singleQuestionOnly = false;
                    _singleTargetQuestionId = null;
                    logTerminal('warn', 'Tạm dừng auto: Giữ phiên chờ bạn nộp bài thủ công trên trang Hoidap247...');
                } else if (msg.action === "AGENT_ABORTED") {
                    chrome.runtime.onMessage.removeListener(messageHandler);
                }
            };

            chrome.runtime.onMessage.addListener(messageHandler);
            chrome.scripting.executeScript({ target: { tabId: currentTabId }, func: autoFillCode, args: [answer, cloudConfig.injectionCode, sigHtml, isDraftMode, submitSpeed, isBypass, currentQId || result.id || '', geometryImagePayload] });
        };

        if (result.status === 'need_redirect') {
            chrome.tabs.get(currentTabId, (cTab) => {
                if (cTab.status === 'complete') injectAndListen();
                else {
                    const waitLoadListener = (tId, info) => {
                        if (tId === currentTabId && info.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(waitLoadListener);
                            injectAndListen();
                        }
                    };
                    chrome.tabs.onUpdated.addListener(waitLoadListener);
                }
            });
        } else {
            injectAndListen();
        }

    } catch (e) {
        if (typeof _activeAiTimerCleanup === 'function') {
            try { _activeAiTimerCleanup('error'); } catch (_) { }
            _activeAiTimerCleanup = null;
        }
        logTerminal('error', 'Lỗi chu kỳ: ' + (e.message || 'Mất kết nối DOM'));
        if (isRunning) {
            if (_singleQuestionOnly) {
                finishSingleQuestionEarly('⚠️ Đã dừng chu kỳ giải đơn do gặp lỗi.', 'warn');
                return;
            }
            logTerminal('warn', 'Tự động phục hồi và tiếp tục chu kỳ sau 5s...');
            setTimeout(async () => {
                if (!isRunning) return;
                try {
                    _isInternalNavigation = true;
                    if (currentTabId) {
                        await chrome.tabs.update(currentTabId, { url: 'https://hoidap247.com/' });
                    }
                } catch (errNav) { }
                _isInternalNavigation = false;
                setTimeout(runAgentCycle, 3000);
            }, 5000);
        }
    }
};

// === IN-MEMORY HOIDAP247 NATIVE IMAGE UPLOAD (MAIN WORLD: GỬI ẢNH 📎 -> CROPPER MODAL -> DÙNG ẢNH GỐC) ===
export async function injectGeometryImageIntoTab(tabId, geoImgPayload) {
    if (!tabId || !geoImgPayload?.dataUrl) return { injected: false };
    try {
        const results = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: async (payload) => {
                try {
                    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                    const normVi = (s) => String(s || '')
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .replace(/đ/gi, 'd')
                        .replace(/\s+/g, ' ')
                        .trim()
                        .toLowerCase();

                    const rawSrc = String(payload?.dataUrl || '');
                    if (!rawSrc.startsWith('data:image/')) {
                        return { injected: false, error: 'invalid_data_url' };
                    }

                    // 1. Khởi tạo File PNG trực tiếp trong RAM của MAIN world (không lưu về ổ cứng)
                    const commaIdx = rawSrc.indexOf(',');
                    const base64 = commaIdx >= 0 ? rawSrc.slice(commaIdx + 1) : '';
                    const binStr = atob(base64);
                    const arr = new Uint8Array(binStr.length);
                    for (let i = 0; i < binStr.length; i++) arr[i] = binStr.charCodeAt(i);
                    const blob = new Blob([arr], { type: 'image/png' });
                    const fileName = `hinh-ve-sgk-${Date.now()}.png`;
                    const file = new File([blob], fileName, { type: 'image/png', lastModified: Date.now() });

                    const isVisible = (el) => {
                        if (!el || !el.getBoundingClientRect) return false;
                        const rect = el.getBoundingClientRect();
                        if (rect.width <= 0 || rect.height <= 0) return false;
                        const st = window.getComputedStyle(el);
                        return st.display !== 'none' && st.visibility !== 'hidden';
                    };

                    const isExcludedArea = (el) => {
                        if (!el || !el.closest) return true;
                        if (el.closest('header, nav, #header, .navbar, footer, #footer, .form-ask-ques, [class*="form-ask"], [id*="ask-question"], [id*="ask_question"], #modal-ask, .modal-ask, [id*="avatar"], [class*="avatar"]')) {
                            return true;
                        }
                        const parentModal = el.closest('.modal');
                        if (parentModal && !isVisible(parentModal)) {
                            return true;
                        }
                        return false;
                    };

                    // 2. Xác định vùng khung soạn thảo trả lời của Hoidap247
                    const editorAnchor = document.getElementById('answer_content_ifr')
                        || document.getElementById('answer_content')
                        || document.querySelector('.mce-tinymce iframe, .tox-tinymce iframe, textarea[name*="answer"]');

                    const findAnswerContainer = () => {
                        if (editorAnchor) {
                            let cur = editorAnchor.parentElement;
                            for (let depth = 0; depth < 7 && cur && cur !== document.body; depth++) {
                                const txt = normVi(cur.innerText || cur.textContent || '');
                                if (txt.includes('gui anh') || txt.includes('gui tra loi') || cur.tagName === 'FORM') {
                                    return cur;
                                }
                                cur = cur.parentElement;
                            }
                            return editorAnchor.parentElement?.parentElement || document.body;
                        }
                        return document.querySelector('#form_answer, .form-answer, .box-answer, .box-answering, .answer-form') || document.body;
                    };

                    const answerContainer = findAnswerContainer();

                    // Đếm số lượng ảnh đính kèm hiện có trong khung trả lời trước khi tải lên
                    const countAnswerAttachments = () => {
                        if (!answerContainer) return 0;
                        let count = 0;
                        const imgs = answerContainer.querySelectorAll('img');
                        for (const img of imgs) {
                            if (isExcludedArea(img)) continue;
                            const r = img.getBoundingClientRect();
                            if (r.width >= 24 && r.height >= 24) count++;
                        }
                        const bgNodes = answerContainer.querySelectorAll('div, span, li, a');
                        for (const node of bgNodes) {
                            if (isExcludedArea(node)) continue;
                            const r = node.getBoundingClientRect();
                            if (r.width < 24 || r.height < 24 || r.width > 360) continue;
                            const bg = window.getComputedStyle(node).backgroundImage || '';
                            if (bg && bg !== 'none' && bg.includes('url(')) count++;
                        }
                        const hiddenInputs = answerContainer.querySelectorAll('input[type="hidden"]');
                        for (const hi of hiddenInputs) {
                            const nm = String(hi.name || hi.id || '').toLowerCase();
                            const vl = String(hi.value || '').trim();
                            if (vl && /(img|image|photo|attach|file|upload)/.test(nm)) count++;
                        }
                        return count;
                    };

                    const beforeAttachCount = countAnswerAttachments();

                    // 3. Tìm nút "Gửi ảnh: 📎" (tooltip "Thêm ảnh") ngay dưới TinyMCE
                    const findAddImageTrigger = () => {
                        const anchorRect = editorAnchor?.getBoundingClientRect?.() || null;
                        const distToAnchor = (el) => {
                            if (!anchorRect || !el?.getBoundingClientRect) return 0;
                            const r = el.getBoundingClientRect();
                            return Math.abs(r.top - anchorRect.bottom) + Math.abs(r.left - anchorRect.left) * 0.25;
                        };

                        const byTitle = Array.from(document.querySelectorAll('[title*="Thêm ảnh" i], [data-original-title*="Thêm ảnh" i], [aria-label*="Thêm ảnh" i]'))
                            .filter((el) => !isExcludedArea(el) && isVisible(el));
                        if (byTitle.length > 0) {
                            byTitle.sort((a, b) => distToAnchor(a) - distToAnchor(b));
                            return byTitle[0];
                        }

                        const scopeRoot = answerContainer || document.body;
                        const candidates = Array.from(scopeRoot.querySelectorAll('label, a, button, span, div, i'))
                            .filter((el) => {
                                if (isExcludedArea(el) || !isVisible(el)) return false;
                                const t = normVi(el.getAttribute?.('title') || el.getAttribute?.('data-original-title') || el.innerText || el.textContent || '');
                                return t === 'gui anh:' || t === 'gui anh' || t === 'them anh' || (t.includes('gui anh') && t.length <= 24);
                            });
                        if (candidates.length > 0) {
                            candidates.sort((a, b) => (a.children.length - b.children.length) || (distToAnchor(a) - distToAnchor(b)));
                            return candidates[0];
                        }
                        return null;
                    };

                    const addImgTrigger = findAddImageTrigger();

                    // 4. Bắt chính xác <input type="file"> của mục "Gửi ảnh: 📎" mà KHÔNG mở hộp thoại chọn file của hệ điều hành
                    let targetInput = null;

                    if (addImgTrigger) {
                        if (addImgTrigger.tagName === 'INPUT' && String(addImgTrigger.type).toLowerCase() === 'file') {
                            targetInput = addImgTrigger;
                        }
                        if (!targetInput) {
                            const lbl = addImgTrigger.tagName === 'LABEL' ? addImgTrigger : addImgTrigger.closest('label');
                            if (lbl) {
                                if (lbl.control && String(lbl.control.type || '').toLowerCase() === 'file') {
                                    targetInput = lbl.control;
                                } else if (lbl.htmlFor) {
                                    const byFor = document.getElementById(lbl.htmlFor);
                                    if (byFor && String(byFor.type || '').toLowerCase() === 'file') targetInput = byFor;
                                }
                            }
                        }
                        if (!targetInput) {
                            const directInner = addImgTrigger.querySelector?.('input[type="file"]')
                                || addImgTrigger.parentElement?.querySelector?.('.moxie-shim input[type="file"], input[type="file"]');
                            if (directInner && !isExcludedArea(directInner)) {
                                targetInput = directInner;
                            }
                        }

                        // Kích hoạt click-interception để bắt đúng input[type="file"] do JS của Hoidap247 gọi .click()
                        if (!targetInput) {
                            let intercepted = null;
                            const origProtoClick = HTMLInputElement.prototype.click;
                            HTMLInputElement.prototype.click = function () {
                                if (this && String(this.type || '').toLowerCase() === 'file') {
                                    intercepted = this;
                                    return;
                                }
                                return origProtoClick.apply(this, arguments);
                            };
                            const onCaptureClick = (ev) => {
                                const t = ev?.target;
                                if (t && t.tagName === 'INPUT' && String(t.type || '').toLowerCase() === 'file') {
                                    intercepted = t;
                                    ev.preventDefault();
                                    ev.stopImmediatePropagation();
                                }
                            };
                            window.addEventListener('click', onCaptureClick, true);
                            try {
                                addImgTrigger.click();
                                if (!intercepted) {
                                    const innerClickable = addImgTrigger.querySelector?.('i, svg, img, a, label, button, span');
                                    if (innerClickable) innerClickable.click();
                                }
                                if (!intercepted && window.jQuery) {
                                    try { window.jQuery(addImgTrigger).trigger('click'); } catch (_) { }
                                }
                                await sleep(80);
                            } finally {
                                HTMLInputElement.prototype.click = origProtoClick;
                                window.removeEventListener('click', onCaptureClick, true);
                            }
                            if (intercepted) targetInput = intercepted;
                        }
                    }

                    // Fallback tìm trong khung trả lời (loại trừ tuyệt đối modal Đặt câu hỏi & header)
                    if (!targetInput && answerContainer) {
                        const scopedInputs = Array.from(answerContainer.querySelectorAll('input[type="file"]'))
                            .filter((inp) => !isExcludedArea(inp));
                        if (scopedInputs.length > 0) targetInput = scopedInputs[0];
                    }
                    if (!targetInput) {
                        const pageInputs = Array.from(document.querySelectorAll('input[type="file"]'))
                            .filter((inp) => !isExcludedArea(inp));
                        if (pageInputs.length > 0) {
                            // Ưu tiên input có accept ảnh hoặc id/name liên quan answer/image
                            pageInputs.sort((a, b) => {
                                const score = (el) => {
                                    const meta = `${el.id || ''} ${el.name || ''} ${el.className || ''} ${el.accept || ''}`.toLowerCase();
                                    let s = 0;
                                    if (meta.includes('answer')) s += 4;
                                    if (meta.includes('image') || meta.includes('img')) s += 2;
                                    return s;
                                };
                                return score(b) - score(a);
                            });
                            targetInput = pageInputs[0];
                        }
                    }

                    if (!targetInput) {
                        return { injected: false, error: 'file_input_not_found' };
                    }

                    // Helper tìm nút "DÙNG ẢNH GỐC" trong modal cropper "Chọn vùng ảnh chứa câu trả lời:"
                    const findUseOriginalBtn = () => {
                        const nodes = document.querySelectorAll('button, a, input[type="button"], input[type="submit"], div.btn, span.btn, span, div');
                        let best = null;
                        for (let i = 0; i < nodes.length; i++) {
                            const el = nodes[i];
                            const txt = normVi(el.value || el.innerText || el.textContent || '');
                            if (txt !== 'dung anh goc') continue;
                            if (!isVisible(el)) continue;
                            const rect = el.getBoundingClientRect();
                            if (rect.width < 20 || rect.height < 14) continue;
                            if (!best || el.children.length <= best.children.length) {
                                best = el;
                            }
                        }
                        return best;
                    };

                    // 5. Gán File vào targetInput qua native descriptor + DataTransfer
                    const dt = new DataTransfer();
                    dt.items.add(file);
                    try {
                        const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
                        if (nativeSetter) nativeSetter.call(targetInput, dt.files);
                        else targetInput.files = dt.files;
                    } catch (_) {
                        targetInput.files = dt.files;
                    }
                    if (targetInput._valueTracker && typeof targetInput._valueTracker.setValue === 'function') {
                        try { targetInput._valueTracker.setValue(''); } catch (_) { }
                    }

                    targetInput.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                    targetInput.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

                    // Nếu sau 550ms modal cropper chưa mở và chưa có preview mới, thử kích hoạt qua jQuery change
                    await sleep(550);
                    if (!findUseOriginalBtn() && countAnswerAttachments() <= beforeAttachCount && window.jQuery) {
                        try { window.jQuery(targetInput).trigger('change'); } catch (_) { }
                    }

                    // 6. Chờ Modal "Chọn vùng ảnh chứa câu trả lời:" xuất hiện và bấm "DÙNG ẢNH GỐC" đúng 1 lần sạch sẽ
                    let clickedOriginal = false;
                    for (let tick = 0; tick < 60; tick++) {
                        const useOrigBtn = findUseOriginalBtn();
                        if (useOrigBtn) {
                            // Chờ ảnh trong Cropper load xong + hiệu ứng mở modal ổn định
                            const modalBox = useOrigBtn.closest('.modal, [role="dialog"]') || useOrigBtn.parentElement?.parentElement;
                            if (modalBox) {
                                for (let wImg = 0; wImg < 8; wImg++) {
                                    const cropImg = modalBox.querySelector('img');
                                    if (!cropImg || (cropImg.complete && cropImg.naturalWidth > 0)) break;
                                    await sleep(100);
                                }
                            }
                            await sleep(340);
                            const freshBtn = findUseOriginalBtn() || useOrigBtn;
                            try { freshBtn.click(); } catch (_) { }
                            clickedOriginal = true;
                            break;
                        }
                        if (countAnswerAttachments() > beforeAttachCount) {
                            // Trường hợp Hoidap247 tải thẳng ảnh không qua modal crop
                            await sleep(400);
                            return { injected: true, clickedOriginal: false, hasPreview: true };
                        }
                        await sleep(120);
                    }

                    if (!clickedOriginal) {
                        return {
                            injected: countAnswerAttachments() > beforeAttachCount,
                            clickedOriginal: false,
                            error: 'cropper_modal_not_shown'
                        };
                    }

                    // 7. Chờ Hoidap247 tải ảnh gốc lên server, đóng modal và hiển thị thumbnail đính kèm dưới TinyMCE
                    let modalClosedAt = 0;
                    let fallbackClicked = false;
                    for (let waitTick = 0; waitTick < 55; waitTick++) {
                        await sleep(150);
                        const stillOpenBtn = findUseOriginalBtn();
                        if (stillOpenBtn) {
                            // Nếu sau ~1.2s nút DÙNG ẢNH GỐC vẫn còn mở, kích hoạt fallback click 1 lần duy nhất
                            if (!fallbackClicked && waitTick >= 8) {
                                fallbackClicked = true;
                                try {
                                    stillOpenBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                                } catch (_) { }
                                if (window.jQuery) {
                                    try { window.jQuery(stillOpenBtn).trigger('click'); } catch (_) { }
                                }
                            }
                            continue;
                        }

                        if (!modalClosedAt) modalClosedAt = Date.now();
                        const hasNewAttachment = countAnswerAttachments() > beforeAttachCount;
                        if (hasNewAttachment) {
                            await sleep(450);
                            return { injected: true, clickedOriginal: true, hasPreview: true };
                        }
                        // Nếu modal đã đóng hoàn toàn trên 1.8s (yêu cầu AJAX đính kèm đã hoàn tất)
                        if (Date.now() - modalClosedAt >= 1800) {
                            return { injected: true, clickedOriginal: true, hasPreview: false };
                        }
                    }

                    return {
                        injected: !findUseOriginalBtn() || countAnswerAttachments() > beforeAttachCount,
                        clickedOriginal: true,
                        hasPreview: countAnswerAttachments() > beforeAttachCount
                    };
                } catch (err) {
                    console.warn('[HD247 MAIN Image Upload]', err);
                    return { injected: false, error: err?.message || String(err) };
                }
            },
            args: [geoImgPayload]
        });
        return results?.[0]?.result || { injected: false };
    } catch (e) {
        console.warn('injectGeometryImageIntoTab error:', e);
        return { injected: false, error: e.message };
    }
}

export async function runManualGeometryDrawFlow() {
    if (!requireExtAuth('AI Vẽ Hình Toán')) return;
    showToast('Hình học Toán được vẽ & tải lên tự động khi giải bài Toán!', 'info');
}
