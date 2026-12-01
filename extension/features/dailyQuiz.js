/**
 * FEATURE: DAILY QUIZ & ATTENDANCE — Hoidap247 Automation
 * Tự động điểm danh hàng ngày và giải câu hỏi vui nhận quà bằng AI Backend.
 */

import {
    BACKEND_SERVER_URL,
    EXT_ADMIN_EMAIL
} from '../core/config.js';

import {
    extUser,
    ensureFreshExtToken,
    refreshFirebaseToken,
    requireExtAuth,
    syncDevConsolePresentation,
    getEffectiveExtRole
} from '../core/auth.js';

import {
    showToast,
    logTerminal,
    escapeHtml
} from '../core/ui.js';

import { isRunning } from './autopilot.js';
import { isVoteRunning, syncAutoVoteUIState } from './autovote.js';

export let isDailyQuizRunning = false;
let _quizAutoDismissTimer = null;
let _isInternalNavigation = false;
let _dailyQuizAbortController = null;

function assertQuizRunning() {
    if (!isDailyQuizRunning || _dailyQuizAbortController?.signal?.aborted) {
        const err = new Error('__DAILY_QUIZ_STOPPED__');
        err.isUserStopped = true;
        throw err;
    }
}

function sleepQuiz(ms) {
    return new Promise((resolve, reject) => {
        if (!isDailyQuizRunning || _dailyQuizAbortController?.signal?.aborted) {
            const err = new Error('__DAILY_QUIZ_STOPPED__');
            err.isUserStopped = true;
            return reject(err);
        }
        const onAbort = () => {
            clearTimeout(timer);
            const err = new Error('__DAILY_QUIZ_STOPPED__');
            err.isUserStopped = true;
            reject(err);
        };
        const timer = setTimeout(() => {
            _dailyQuizAbortController?.signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        _dailyQuizAbortController?.signal?.addEventListener('abort', onAbort, { once: true });
    });
}

// Helper: Solve attendance quiz via backend Zero-Trust
async function solveQuizWithBackend(payload) {
    await ensureFreshExtToken();
    if (!extUser || !extUser.idToken) {
        throw new Error('Vui lòng đăng nhập Google trên Extension.');
    }

    let attempt = 0;
    while (attempt < 2) {
        assertQuizRunning();
        attempt++;
        const controller = new AbortController();
        const onUserAbort = () => controller.abort();
        _dailyQuizAbortController?.signal?.addEventListener('abort', onUserAbort, { once: true });
        // TIMEOUT 300s (5 phút): Hỗ trợ suy luận sâu (Thinking High) và Speculative Race mà không bị client ngắt kết nối
        const timeoutId = setTimeout(() => controller.abort(), 300000);
        try {
            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/ai/solve`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'text/event-stream, application/json',
                    'Authorization': `Bearer ${extUser.idToken}`
                },
                body: JSON.stringify({ ...payload, stream: true }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            _dailyQuizAbortController?.signal?.removeEventListener('abort', onUserAbort);

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                if (res.status === 401 && attempt === 1 && extUser.refreshToken) {
                    const refreshed = await refreshFirebaseToken(extUser.refreshToken);
                    if (refreshed && refreshed.id_token) {
                        extUser.idToken = refreshed.id_token;
                        extUser.refreshToken = refreshed.refresh_token || extUser.refreshToken;
                        chrome.storage.local.set({ ext_auth_user: extUser });
                        continue;
                    }
                }
                const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
                const detail = (data.quotaExceeded || data.sharedQuota || data.switchedAccount)
                    ? (data.error || 'Hạn mức sử dụng đã hết.')
                    : (isPrivileged
                        ? (data.error || (data.status ? `Google HTTP ${data.status}` : '') || `Lỗi AI Server (${res.status})`)
                        : (data.error || 'Không thể kết nối AI. Vui lòng thử lại sau.'));
                const tech = (isPrivileged && data.endpoint) ? ` [${data.endpoint}]` : '';
                const err = new Error(`${detail}${tech}`);
                err.status = res.status;
                err.quotaExceeded = data.quotaExceeded;
                err.sharedQuota = data.sharedQuota;
                err.switchedAccount = data.switchedAccount;
                err.usageBar = data.usageBar;
                throw err;
            }

            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('text/event-stream') && res.body) {
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                let finalData = null;

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop();

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (trimmed.startsWith('data: ')) {
                            try {
                                const evt = JSON.parse(trimmed.substring(6));
                                if (evt.type === 'done') {
                                    finalData = evt;
                                } else if (evt.type === 'error') {
                                    const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
                                    const detail = (evt.quotaExceeded || evt.sharedQuota || evt.switchedAccount)
                                        ? (evt.error || 'Hạn mức sử dụng đã hết.')
                                        : (isPrivileged ? (evt.detailedError || evt.error) : (evt.error || 'Không thể kết nối AI. Vui lòng thử lại sau.'));
                                    const err = new Error(detail);
                                    err.quotaExceeded = evt.quotaExceeded;
                                    err.sharedQuota = evt.sharedQuota;
                                    err.switchedAccount = evt.switchedAccount;
                                    err.usageBar = evt.usageBar;
                                    throw err;
                                }
                            } catch (pe) {
                                if (pe.message && !pe.message.includes('JSON')) throw pe;
                            }
                        }
                    }
                }

                if (!finalData || !finalData.answer) {
                    throw new Error('Không nhận được kết quả điểm danh từ AI Gateway');
                }
                return finalData;
            } else {
                const data = await res.json().catch(() => ({}));
                return data;
            }
        } catch (e) {
            clearTimeout(timeoutId);
            if (attempt >= 2 || !e.message?.includes('401')) {
                throw e;
            }
        }
    }
}

// === Server-backed Question Storage ===
async function lookupQuestionInStore(_questionText, questionId) {
    if (!questionId) return null;
    try {
        await ensureFreshExtToken();
        const response = await fetch(`${BACKEND_SERVER_URL}/api/v2/daily-questions/${encodeURIComponent(questionId)}`, {
            headers: extUser?.idToken ? { Authorization: `Bearer ${extUser.idToken}` } : {}
        });
        return response.ok ? (await response.json()).question || null : null;
    } catch (error) {
        console.warn('[Question Storage] Server lookup error:', error);
        return null;
    }
}

async function saveQuestionToStore(data) {
    if (!data?.question_id || (!data.correct_answer_text && !data.correct_answer)) return false;
    try {
        await ensureFreshExtToken();
        const response = await fetch(`${BACKEND_SERVER_URL}/api/v2/daily-questions/candidates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(extUser?.idToken ? { Authorization: `Bearer ${extUser.idToken}` } : {}) },
            body: JSON.stringify(data)
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || response.statusText);
        console.log(`[Question Storage] Candidate #${data.question_id} submitted for Admin approval.`);
        return true;
    } catch (error) {
        console.warn('[Question Storage] Candidate submit error:', error);
        return false;
    }
}

// Helper: Query Hoidap247 Daily Question Status & DOM Status from Tab Context (MAIN WORLD)
async function getHoidap247DailyStatus(tabId) {
    try {
        const res = await chrome.scripting.executeScript({
            target: { tabId },
            world: "MAIN",
            func: async () => {
                try {
                    // 1. Kiểm tra biến toàn cục do Interceptor bắt được trong MAIN world
                    let tq = window.__HD247_TODAY_QUESTION__;
                    if (!tq) {
                        try { tq = JSON.parse(sessionStorage.getItem('__HD247_TODAY_QUESTION__') || 'null'); } catch (e) { }
                    }
                    let ansRes = window.__HD247_ANSWER_RESULT__;
                    if (!ansRes) {
                        try { ansRes = JSON.parse(sessionStorage.getItem('__HD247_ANSWER_RESULT__') || 'null'); } catch (e) { }
                    }
                    let startQ = window.__HD247_START_QUESTION__;
                    if (!startQ) {
                        try { startQ = JSON.parse(sessionStorage.getItem('__HD247_START_QUESTION__') || 'null'); } catch (e) { }
                    }

                    // 2. Tìm Token xác thực từ nhiều nguồn
                    let token = window.__HD247_AUTH_TOKEN__ || '';
                    if (!token) {
                        try { token = sessionStorage.getItem('__HD247_AUTH_TOKEN__') || ''; } catch (e) { }
                    }
                    if (!token) {
                        try {
                            const u = JSON.parse(localStorage.getItem('user'));
                            if (u) token = u.token || u.accessToken || (u.user && (u.user.token || u.user.accessToken));
                        } catch (e) { }
                    }
                    if (!token) {
                        try { token = localStorage.getItem('token') || localStorage.getItem('access_token') || ''; } catch (e) { }
                    }
                    if (!token) {
                        const m = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
                        if (m) token = m[1];
                    }

                    // 3. Chủ động gọi API checkDailyQuestionStatus trong MAIN world
                    let resStatus = null;
                    try {
                        const headers = { 'Content-Type': 'application/json' };
                        if (token) {
                            headers['token'] = token;
                            headers['Token'] = token;
                        }
                        resStatus = await fetch('https://api.hoidap247.com/question/checkDailyQuestionStatus', {
                            headers: headers,
                            credentials: 'include'
                        }).then(r => r.json()).catch(() => null);

                        if (resStatus && resStatus.data) {
                            if (resStatus.data.today_question) {
                                tq = resStatus.data.today_question;
                                window.__HD247_TODAY_QUESTION__ = tq;
                            } else if (resStatus.data.question_id) {
                                tq = resStatus.data;
                                window.__HD247_TODAY_QUESTION__ = tq;
                            }
                        }
                    } catch (e) { }

                    // 4. Lấy đáp án đúng chính thức (KHÔNG ĐƯỢC MẶC ĐỊNH LÀ A)
                    let resolvedCorrectAnswer = '';
                    let resolvedCorrectAnswerText = '';
                    if (tq && tq.correct_answer) {
                        resolvedCorrectAnswer = String(tq.correct_answer).toLowerCase();
                    } else if (ansRes && ansRes.correct_answer) {
                        resolvedCorrectAnswer = String(ansRes.correct_answer).toLowerCase();
                    }

                    // 5. Kiểm tra visual DOM (nếu có ô xanh lá, lấy TRỰC TIẾP text câu đúng & ánh xạ sortAnswers)
                    try {
                        const modal = document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                            document.querySelector('.form-ask-ques:not(.not-login)');
                        if (modal) {
                            const boxes = Array.from(modal.querySelectorAll('.answerBox'));
                            boxes.forEach((b, idx) => {
                                const styleBg = window.getComputedStyle(b).backgroundColor || '';
                                if (b.classList.contains('right') || b.classList.contains('correct') ||
                                    b.classList.contains('is-true') || styleBg.includes('40, 167, 69') || styleBg.includes('34, 197, 94')) {
                                    const span = b.querySelector('span');
                                    const rawTxt = (span ? span.textContent : b.textContent || '').trim();
                                    if (rawTxt) resolvedCorrectAnswerText = rawTxt;

                                    const refData = tq || startQ;
                                    if (refData && Array.isArray(refData.sortAnswers) && refData.sortAnswers[idx]) {
                                        resolvedCorrectAnswer = String(refData.sortAnswers[idx]).toLowerCase();
                                    } else if (refData) {
                                        const cleanTxt = rawTxt.toLowerCase();
                                        ['a', 'b', 'c', 'd'].forEach(letter => {
                                            const v = (refData['answer_' + letter] || '').trim().toLowerCase();
                                            if (v && (v === cleanTxt || v.includes(cleanTxt) || cleanTxt.includes(v))) {
                                                resolvedCorrectAnswer = letter;
                                            }
                                        });
                                    }
                                }
                            });
                        }
                    } catch (e) { }

                    // Nếu chưa có text câu đúng nhưng đã có letter và dữ liệu câu hỏi
                    const refData = tq || startQ;
                    if (!resolvedCorrectAnswerText && resolvedCorrectAnswer && refData) {
                        resolvedCorrectAnswerText = (refData['answer_' + resolvedCorrectAnswer] || '').trim();
                    }

                    return {
                        ok: true,
                        today_question: tq,
                        answer_result: ansRes,
                        start_question: startQ,
                        correct_answer: resolvedCorrectAnswer,
                        correct_answer_text: resolvedCorrectAnswerText,
                        token: token
                    };
                } catch (err) {
                    return { error: err.message };
                }
            }
        });
        return res[0]?.result;
    } catch (e) {
        return { error: e.message };
    }
}

export function scheduleQuizAutoDismiss(seconds = 5) {
    if (_quizAutoDismissTimer) clearInterval(_quizAutoDismissTimer);
    isDailyQuizRunning = false;
    const stopBtnEl = document.getElementById('stopBtn');
    if (stopBtnEl) stopBtnEl.style.display = 'none';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';

    logTerminal('done', `Terminal điểm danh sẽ tự động đóng sau ${seconds} giây...`);
    let remaining = seconds;
    _quizAutoDismissTimer = setInterval(() => {
        remaining--;
        const st = document.getElementById('statusText');
        if (st) st.textContent = `Điểm danh xong • Tự đóng sau ${remaining}s...`;
        if (remaining <= 0) {
            clearInterval(_quizAutoDismissTimer);
            _quizAutoDismissTimer = null;
            stopDailyQuizUI(true);
        }
    }, 1000);
}

export function stopDailyQuiz(exitNow = false) {
    if (_quizAutoDismissTimer) {
        clearInterval(_quizAutoDismissTimer);
        _quizAutoDismissTimer = null;
    }
    const wasRunning = isDailyQuizRunning;
    isDailyQuizRunning = false;
    if (_dailyQuizAbortController) {
        try { _dailyQuizAbortController.abort(); } catch (_) { }
        _dailyQuizAbortController = null;
    }
    const stopBtnEl = document.getElementById('stopBtn');
    if (stopBtnEl) stopBtnEl.style.display = 'none';

    if (exitNow) {
        stopDailyQuizUI(true);
        return;
    }
    if (wasRunning) {
        logTerminal('warn', 'Đã dừng điểm danh theo yêu cầu.');
    }
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';
    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.add('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Đã dừng điểm danh';
}

export function stopDailyQuizUI(hideTerminal = false) {
    if (_quizAutoDismissTimer) {
        clearInterval(_quizAutoDismissTimer);
        _quizAutoDismissTimer = null;
    }
    isDailyQuizRunning = false;
    const stopBtnEl = document.getElementById('stopBtn');
    if (stopBtnEl) stopBtnEl.style.display = 'none';

    if (hideTerminal) {
        const terminalSec = document.getElementById('terminalSection');
        if (terminalSec) terminalSec.style.display = 'none';
        const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
        if (exitHdrBtn) exitHdrBtn.style.display = 'none';

        chrome.storage.local.get(['activeExtTab', 'showDevConsole'], (data) => {
            const isVote = data.activeExtTab === 'vote';
            const configCard = document.getElementById('configCard');
            const startBtnEl = document.getElementById('startBtn');
            const dailyBtnEl = document.getElementById('dailyQuizBtn');
            const manualGeoBtnEl = document.getElementById('manualGeometryDrawBtn');
            const autoVoteCard = document.getElementById('autoVoteCard');
            const devModeCard = document.getElementById('devModeCard');
            const bypassCommentCard = document.getElementById('bypassCommentCard');

            if (configCard) configCard.style.display = !isVote ? 'block' : 'none';
            if (startBtnEl) startBtnEl.style.display = !isVote ? 'flex' : 'none';
            if (dailyBtnEl) dailyBtnEl.style.display = !isVote ? 'flex' : 'none';
            if (manualGeoBtnEl) manualGeoBtnEl.style.display = !isVote ? 'flex' : 'none';
            if (bypassCommentCard) bypassCommentCard.style.display = !isVote ? 'flex' : 'none';
            if (autoVoteCard) {
                autoVoteCard.classList.remove('is-running-compact', 'is-config-collapsed');
                autoVoteCard.style.display = isVote ? 'block' : 'none';
            }
            syncAutoVoteUIState();

            const effRole = getEffectiveExtRole();
            const consoleMode = effRole === 'admin' ? 'admin' : ((effRole === 'contributor' || effRole === 'ctv') ? 'ctv' : 'none');
            if (devModeCard) syncDevConsolePresentation(consoleMode, data.showDevConsole !== false);
            const isRealAdmin = extUser?.email === EXT_ADMIN_EMAIL || extUser?.realRole === 'admin' || extUser?.role === 'admin';
            const roleSwitcher = document.getElementById('extRoleTestSwitcher');
            if (roleSwitcher) roleSwitcher.style.display = isRealAdmin ? 'flex' : 'none';
        });

        const dot = document.getElementById('statusDot');
        const st = document.getElementById('statusText');
        if (dot) dot.classList.add('offline');
        if (st) st.textContent = 'Sẵn sàng • Chờ khởi động';
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

export async function runDailyQuizFlow() {
    const lockData = await new Promise(r => chrome.storage.local.get(['extFeaturesLock'], r));
    const fl = lockData?.extFeaturesLock;
    if (fl?.globalLock || fl?.lockDailyQuiz) {
        showToast(fl?.lockMessage || 'Tính năng Điểm Danh đang tạm khóa bởi Quản trị viên!', 'warning');
        return;
    }

    if (!requireExtAuth('Điểm Danh Hằng Ngày')) {
        return;
    }
    if (isRunning || isVoteRunning) {
        showToast('Đang chạy tác vụ khác, vui lòng dừng trước!', 'warning');
        return;
    }

    if (_quizAutoDismissTimer) {
        clearInterval(_quizAutoDismissTimer);
        _quizAutoDismissTimer = null;
    }
    if (_dailyQuizAbortController) {
        try { _dailyQuizAbortController.abort(); } catch (_) { }
    }
    _dailyQuizAbortController = new AbortController();
    isDailyQuizRunning = true;

    // Switch UI to running state
    const configCard = document.getElementById('configCard');
    if (configCard) configCard.style.display = 'none';
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.style.display = 'none';
    const dqBtnEl = document.getElementById('dailyQuizBtn');
    if (dqBtnEl) dqBtnEl.style.display = 'none';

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
    const loopCounterUi = document.getElementById('loopCounterUi');
    if (loopCounterUi) loopCounterUi.innerText = 'ĐIỂM DANH TERMINAL';
    const stopBtn = document.getElementById('stopBtn');
    if (stopBtn) stopBtn.style.display = 'flex';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';
    const statsRow = document.getElementById('statsRow');
    if (statsRow) statsRow.style.display = 'none';

    const tb = document.getElementById('terminalBody');
    if (tb) tb.innerHTML = '';

    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.remove('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Đang điểm danh...';

    const waitForTabLoad = (tabId, timeoutMs = 10000) => new Promise(resolve => {
        const listener = (tId, info) => {
            if (tId === tabId && info.status === 'complete') {
                chrome.tabs.onUpdated.removeListener(listener);
                resolve(true);
            }
        };
        chrome.tabs.onUpdated.addListener(listener);
        setTimeout(() => { chrome.tabs.onUpdated.removeListener(listener); resolve(false); }, timeoutMs);
    });

    try {
        let tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        let tab = tabs && tabs[0];
        if (!tab) {
            const lastTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            tab = lastTabs && lastTabs[0];
        }
        if (!tab) {
            const anyActive = await chrome.tabs.query({ active: true });
            tab = anyActive && anyActive[0];
        }
        if (!tab || !tab.id) {
            logTerminal('error', 'Không tìm thấy tab trình duyệt hoạt động!');
            stopDailyQuizUI(true);
            return;
        }

        // Navigate to homepage if not already on hoidap247
        if (!tab.url || !tab.url.includes('hoidap247.com')) {
            logTerminal('active', 'Đang chuyển đến hoidap247.com...');
            _isInternalNavigation = true;
            chrome.tabs.update(tab.id, { url: 'https://hoidap247.com/' });
            await waitForTabLoad(tab.id);
            _isInternalNavigation = false;
            await sleepQuiz(2000);
        }

        assertQuizRunning();
        // STEP 1: Click avatar to open user menu
        logTerminal('active', 'Bước 1: Click vào avatar để mở menu...');
        const step1Result = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const avatarSelectors = [
                    '.pc-option.pc-option-user-shadow',
                    'a.h-login',
                    '.h-login',
                    '.user-general',
                    '.headAvatar'
                ];
                for (const sel of avatarSelectors) {
                    const el = document.querySelector(sel);
                    if (el) { el.click(); return { clicked: true, sel }; }
                }
                return { clicked: false };
            }
        });

        if (!step1Result[0]?.result?.clicked) {
            logTerminal('error', 'Không tìm thấy avatar. Bạn có đang đăng nhập trên hoidap247.com?');
            stopDailyQuizUI(true);
            return;
        }
        logTerminal('done', `Đã click avatar (${step1Result[0].result.sel})`);

        await sleepQuiz(1200);
        assertQuizRunning();

        // STEP 2: Click "Điểm danh nhận quà"
        logTerminal('active', 'Bước 2: Tìm và click Điểm danh nhận quà...');
        const step2Result = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const allAnchors = Array.from(document.querySelectorAll('a'));
                for (const a of allAnchors) {
                    const t = (a.textContent || '').trim();
                    if (t.length < 25 && t.includes('Điểm danh') && t.includes('nhận quà')) {
                        const href = a.href || '';
                        a.click();
                        return { clicked: true, text: t, href: href, method: 'anchor-exact' };
                    }
                }
                const menuItems = Array.from(document.querySelectorAll('li, span'));
                for (const el of menuItems) {
                    const directText = Array.from(el.childNodes)
                        .filter(n => n.nodeType === 3)
                        .map(n => n.textContent.trim())
                        .join('');
                    const fullText = (el.textContent || '').trim();
                    const checkText = directText || fullText;
                    if (checkText.length < 25 && checkText.includes('Điểm danh') && checkText.includes('nhận quà')) {
                        const parentA = el.closest('a');
                        if (parentA) { parentA.click(); return { clicked: true, text: checkText, href: parentA.href, method: 'parent-anchor' }; }
                        el.click();
                        return { clicked: true, text: checkText, href: '', method: 'direct-click' };
                    }
                }
                for (const a of allAnchors) {
                    const href = (a.href || '').toLowerCase();
                    if (href.includes('diem-danh') || href.includes('diemdanh') || href.includes('attendance') || href.includes('check-in')) {
                        a.click();
                        return { clicked: true, text: a.textContent.trim().substring(0, 30), href: a.href, method: 'href-match' };
                    }
                }
                return { clicked: false };
            }
        });

        if (!step2Result[0]?.result?.clicked) {
            logTerminal('error', 'Không tìm thấy link "Điểm danh nhận quà" trong menu.');
            stopDailyQuizUI(true);
            return;
        }
        logTerminal('done', `Đã click: "${step2Result[0].result.text}" [${step2Result[0].result.method}]`);

        await sleepQuiz(2500);
        assertQuizRunning();

        // STEP 2.2: Click the active attendance day block in the grid
        logTerminal('active', 'Bước 2.2: Điểm danh ngày trong lưới...');
        const stepGridResult = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const getVisibleModal = () => {
                    const modals = Array.from(document.querySelectorAll('.form-ask-ques, [class*="form-ask"]'));
                    for (const m of modals) {
                        if (m.classList.contains('not-login')) continue;
                        const s = window.getComputedStyle(m);
                        if (s.visibility !== 'hidden' && s.display !== 'none' && m.offsetHeight > 50) {
                            return m;
                        }
                    }
                    return document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                        document.querySelector('.form-ask-ques:not(.not-login)');
                };
                const modal = getVisibleModal();
                if (!modal) return { clicked: false, error: 'no-modal' };

                const activeItem = modal.querySelector('.itemDaily.itemActive, [class*="itemDaily"][class*="Active"]');
                if (activeItem) {
                    activeItem.click();
                    return { clicked: true, text: activeItem.textContent.trim(), tag: activeItem.tagName };
                }
                return { clicked: false, error: 'no-active-day' };
            }
        });
        if (stepGridResult[0]?.result?.clicked) {
            logTerminal('done', `Đã click điểm danh ngày: "${stepGridResult[0].result.text}"`);
            await sleepQuiz(1500);
        } else {
            logTerminal('done', 'Hôm nay đã điểm danh ngày trong lưới hoặc không tìm thấy ngày Active.');
        }

        assertQuizRunning();
        // STEP 2.5: Click "Câu hỏi vui" tab inside the attendance modal
        logTerminal('active', 'Bước 2.5: Click tab Câu hỏi vui...');
        let tabClicked = false;
        for (let tabAttempt = 0; tabAttempt < 5; tabAttempt++) {
            assertQuizRunning();
            const stepTabResult = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: () => {
                    const getVisibleModal = () => {
                        const modals = Array.from(document.querySelectorAll('.form-ask-ques, [class*="form-ask"]'));
                        for (const m of modals) {
                            if (m.classList.contains('not-login')) continue;
                            const s = window.getComputedStyle(m);
                            if (s.visibility !== 'hidden' && s.display !== 'none' && m.offsetHeight > 50) {
                                return m;
                            }
                        }
                        return document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                            document.querySelector('.form-ask-ques:not(.not-login)');
                    };
                    const modal = getVisibleModal();
                    if (modal) {
                        const allInside = Array.from(modal.querySelectorAll('*'));
                        for (const el of allInside) {
                            const t = (el.textContent || '').trim();
                            if (t === 'Câu hỏi vui') {
                                el.click();
                                return { clicked: true, text: t, tag: el.tagName, method: 'modal-child-exact' };
                            }
                        }
                    }
                    const allEls = Array.from(document.querySelectorAll('div, span, p, a'));
                    for (const el of allEls) {
                        const t = (el.textContent || '').trim();
                        if (t === 'Câu hỏi vui') {
                            el.click();
                            return { clicked: true, text: t, tag: el.tagName, method: 'global-exact' };
                        }
                    }
                    const modalCls = modal ? modal.className : 'no-modal';
                    return { clicked: false, modalCls };
                }
            });

            if (stepTabResult[0]?.result?.clicked) {
                logTerminal('done', `Đã click tab: "${stepTabResult[0].result.text}" <${stepTabResult[0].result.tag}> [${stepTabResult[0].result.method}]`);
                tabClicked = true;
                break;
            }
            const ri = stepTabResult[0]?.result;
            logTerminal('warn', `Chưa click được tab (modal: ${ri?.modalCls || 'N/A'}). Thử lại... (${tabAttempt + 1}/5)`);
            await sleepQuiz(1500);
        }
        if (!tabClicked) {
            logTerminal('warn', 'Không click được tab Câu hỏi vui. Tiếp tục thử tìm Trả lời ngay...');
        }
        await sleepQuiz(1500);
        assertQuizRunning();

        // STEP 3: Click "Trả lời ngay" inside .form-ask-ques modal
        logTerminal('active', 'Bước 3: Tìm nút Trả lời ngay...');
        let step3Clicked = false;
        for (let attempt = 0; attempt < 5; attempt++) {
            assertQuizRunning();
            const step3Result = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: () => {
                    const getVisibleModal = () => {
                        const modals = Array.from(document.querySelectorAll('.form-ask-ques, [class*="form-ask"]'));
                        for (const m of modals) {
                            if (m.classList.contains('not-login')) continue;
                            const s = window.getComputedStyle(m);
                            if (s.visibility !== 'hidden' && s.display !== 'none' && m.offsetHeight > 50) {
                                return m;
                            }
                        }
                        return document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                            document.querySelector('.form-ask-ques:not(.not-login)');
                    };
                    const modal = getVisibleModal();

                    if (modal) {
                        const allInside = Array.from(modal.querySelectorAll('*'));
                        for (const el of allInside) {
                            if ((el.textContent || '').trim() === 'Xem lại') {
                                return { clicked: false, alreadyAnswered: true };
                            }
                        }
                    }
                    const allPageElements = Array.from(document.querySelectorAll('div, span, button, a'));
                    for (const el of allPageElements) {
                        if ((el.textContent || '').trim() === 'Xem lại') {
                            return { clicked: false, alreadyAnswered: true };
                        }
                    }

                    if (modal) {
                        const allInside = Array.from(modal.querySelectorAll('*'));
                        for (const el of allInside) {
                            const t = (el.textContent || '').trim();
                            if (t === 'Trả lời ngay' || t === 'Trả lời câu hỏi') {
                                el.click();
                                return { clicked: true, text: t, tag: el.tagName, method: 'modal-inner' };
                            }
                        }
                    }
                    const targetTexts = ['Trả lời ngay', 'Trả lời câu hỏi'];
                    const allClickable = Array.from(document.querySelectorAll('button, a, [role="button"], .btn, [class*="btn"]'));
                    for (const txt of targetTexts) {
                        for (const el of allClickable) {
                            const t = (el.textContent || '').trim();
                            if (t === txt || (t.length < 25 && t.includes(txt))) {
                                el.click();
                                return { clicked: true, text: t, tag: el.tagName, method: 'global-btn' };
                            }
                        }
                    }
                    const allEls = Array.from(document.querySelectorAll('div, span, p'));
                    for (const el of allEls) {
                        const t = (el.textContent || '').trim();
                        if (t === 'Trả lời ngay' || t === 'Trả lời câu hỏi') {
                            el.click();
                            return { clicked: true, text: t, tag: el.tagName, method: 'text-exact' };
                        }
                    }
                    const modalInfo = modal ? modal.className : 'no-modal';
                    return { clicked: false, modalInfo };
                }
            });

            const ri = step3Result[0]?.result;

            if (ri?.alreadyAnswered) {
                logTerminal('done', 'Hôm nay bạn đã hoàn thành câu hỏi vui rồi (tìm thấy nút "Xem lại").');
                logTerminal('active', 'Đang về trang chủ...');
                _isInternalNavigation = true;
                chrome.tabs.update(tab.id, { url: 'https://hoidap247.com/' });
                await waitForTabLoad(tab.id);
                _isInternalNavigation = false;
                logTerminal('done', '🎉 Điểm danh hoàn tất!');
                scheduleQuizAutoDismiss(5);
                return;
            }

            if (ri?.clicked) {
                logTerminal('done', `Đã click: "${ri.text}" <${ri.tag}> [${ri.method}]`);
                step3Clicked = true;
                break;
            }
            logTerminal('warn', `Chưa tìm thấy nút (modal: ${ri?.modalInfo || 'N/A'}). Thử lại... (${attempt + 1}/5)`);
            await sleepQuiz(1500);
        }
        if (!step3Clicked) {
            logTerminal('error', 'Không tìm thấy nút "Trả lời ngay" sau 5 lần thử.');
            scheduleQuizAutoDismiss(5);
            return;
        }

        await sleepQuiz(2000);
        assertQuizRunning();

        // STEP 4: Extract question and 4 answer options
        logTerminal('active', 'Bước 4: Đọc câu hỏi và đáp án...');
        let quiz = null;
        for (let step4Attempt = 0; step4Attempt < 5; step4Attempt++) {
            assertQuizRunning();
            const quizData = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: () => {
                    const getVisibleModal = () => {
                        const modals = Array.from(document.querySelectorAll('.form-ask-ques, [class*="form-ask"]'));
                        for (const m of modals) {
                            if (m.classList.contains('not-login')) continue;
                            const s = window.getComputedStyle(m);
                            if (s.visibility !== 'hidden' && s.display !== 'none' && m.offsetHeight > 50) {
                                return m;
                            }
                        }
                        return document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                            document.querySelector('.form-ask-ques:not(.not-login)');
                    };
                    const modal = getVisibleModal();
                    if (!modal) {
                        return { error: 'Không tìm thấy modal .form-ask-ques' };
                    }

                    let questionText = '';

                    // 1. Ưu tiên lấy câu hỏi sạch từ Interceptor nếu có
                    try {
                        const rawIntercept = window.__HD247_START_QUESTION__ || window.__HD247_TODAY_QUESTION__ ||
                            JSON.parse(sessionStorage.getItem('__HD247_START_QUESTION__') || 'null') ||
                            JSON.parse(sessionStorage.getItem('__HD247_TODAY_QUESTION__') || 'null');
                        if (rawIntercept && rawIntercept.question) {
                            questionText = String(rawIntercept.question).trim();
                        }
                    } catch (e) { }

                    // 2. Nếu chưa có, trích xuất sạch từ DOM (loại bỏ ô đáp án và đồng hồ đếm ngược)
                    if (!questionText) {
                        try {
                            const clone = modal.cloneNode(true);
                            // Xóa triệt để các ô đáp án, đồng hồ 15s, nút bấm, header/footer
                            clone.querySelectorAll('.answerBox, [class*="answer"], [class*="time"], [class*="clock"], [class*="count"], button, .btn, [class*="btn"], .close, [class*="close"], svg, img, script, style').forEach(el => el.remove());

                            const paragraphs = Array.from(clone.querySelectorAll('p, div, span, b, strong, h1, h2, h3, h4'));
                            let bestText = '';
                            for (const p of paragraphs) {
                                const t = (p.textContent || '').trim().replace(/\s+/g, ' ');
                                if (t.length > 5 && t.length < 300 && !t.includes('Bạn có biết') && !t.includes('Mỗi ngày') && !t.includes('15 giây')) {
                                    if (t.includes('?') || t.endsWith('?')) {
                                        if (!bestText || t.length < bestText.length) {
                                            bestText = t;
                                        }
                                    }
                                }
                            }
                            questionText = bestText || (clone.textContent || '').trim().replace(/\s+/g, ' ');
                        } catch (e) { }
                    }

                    const answerBoxes = Array.from(modal.querySelectorAll('.answerBox'));
                    const answers = answerBoxes.map((box, i) => {
                        const span = box.querySelector('span');
                        const text = (span ? span.textContent : box.textContent || '').trim();
                        return { index: i, text, cls: 'answerBox' };
                    }).filter(a => a.text.length > 0);

                    const debugInfo = {
                        modalCls: (modal.className || '').substring(0, 80),
                        answerBoxCount: answerBoxes.length,
                        questionFound: !!questionText
                    };

                    return { questionText, answers, modalFound: true, modalClass: (modal.className || '').toString().substring(0, 80), debugInfo };
                }
            });

            const res = quizData[0]?.result;
            if (res && !res.error && res.answers && res.answers.length > 0) {
                quiz = res;
                break;
            }
            logTerminal('warn', `Đang tải nội dung câu hỏi và đáp án... (${step4Attempt + 1}/5)`);
            await sleepQuiz(1500);
        }

        if (!quiz || quiz.error || !quiz.answers || quiz.answers.length === 0) {
            const debugInfo = quiz?.debugInfo ? '\nDebug: ' + 'Modal: ' + (quiz.debugInfo.modalCls || '') + ', answerBox: ' + (quiz.debugInfo.answerBoxCount || 0) : '';
            logTerminal('error', 'Lỗi đọc câu hỏi: ' + (quiz?.error || 'Không tìm thấy câu hỏi/đáp án') + debugInfo);
            scheduleQuizAutoDismiss(5);
            return;
        }

        logTerminal('done', `Câu hỏi: "${escapeHtml(quiz.questionText.substring(0, 100))}"`);
        quiz.answers.forEach((a, i) => logTerminal('active', `  ${String.fromCharCode(65 + i)}. ${escapeHtml(a.text)}`));

        // STEP 5: Check Question Storage first, fallback to AI (Zero-Trust)
        logTerminal('active', 'Bước 5: Kiểm tra Question Storage trên Firebase...');

        let questionId = null;
        let initialHdStatus = null;
        try {
            initialHdStatus = await getHoidap247DailyStatus(tab.id);
            if (initialHdStatus?.today_question?.question_id) {
                questionId = Number(initialHdStatus.today_question.question_id);
            } else if (initialHdStatus?.start_question?.question_id) {
                questionId = Number(initialHdStatus.start_question.question_id);
            }
        } catch (e) { }

        const storeItem = await lookupQuestionInStore(quiz.questionText, questionId);
        let chosenIndex = 0;
        let chosenLetter = 'A';
        let isFromStore = false;

        // Lấy nội dung câu đúng đã lưu trong Question Storage
        const storeCorrectText = (storeItem?.correct_answer_text ||
            (storeItem?.correct_answer ? storeItem['answer_' + storeItem.correct_answer.toLowerCase()] : '') || '').trim();

        if (storeItem && (storeCorrectText || storeItem.correct_answer)) {
            isFromStore = true;
            logTerminal('done', `⚡ [Question Storage] TÌM THẤY TRONG KHO (ID: #${storeItem.question_id || questionId || 'N/A'})!`);
            if (storeItem.repeat_count) {
                logTerminal('active', `📊 Câu hỏi này đã xuất hiện ${storeItem.repeat_count} lần trong hệ thống.`);
            }

            // QUÉT BẰNG CÂU ĐÚNG (TEXT MATCHING THAY VÌ A,B,C,D):
            // Duyệt qua tất cả các lựa chọn trên màn hình hiện tại để tìm ô có nội dung khớp với câu đúng
            let matchFound = false;
            if (storeCorrectText && quiz.answers && quiz.answers.length > 0) {
                const normTarget = storeCorrectText.toLowerCase().replace(/^[a-d][.)]\s*/i, '').replace(/\s+/g, ' ').trim();

                // 1. Tìm khớp chính xác 100% nội dung
                for (let i = 0; i < quiz.answers.length; i++) {
                    const ansText = (quiz.answers[i].text || '').trim();
                    const normAns = ansText.toLowerCase().replace(/^[a-d][.)]\s*/i, '').replace(/\s+/g, ' ').trim();
                    if (normAns === normTarget) {
                        chosenIndex = i;
                        matchFound = true;
                        break;
                    }
                }

                // 2. Nếu chưa thấy khớp 100%, tìm khớp chứa chuỗi (inclusion / fuzzy)
                if (!matchFound) {
                    for (let i = 0; i < quiz.answers.length; i++) {
                        const ansText = (quiz.answers[i].text || '').trim();
                        const normAns = ansText.toLowerCase().replace(/^[a-d][.)]\s*/i, '').replace(/\s+/g, ' ').trim();
                        if (normAns && normTarget && (normAns.includes(normTarget) || normTarget.includes(normAns))) {
                            chosenIndex = i;
                            matchFound = true;
                            break;
                        }
                    }
                }
            }

            // 3. Fallback: Nếu câu hỏi cũ chưa có text hoặc không khớp text, dùng sortAnswers / letter cũ
            if (!matchFound) {
                const correctAnsLetter = (storeItem.correct_answer || 'a').toLowerCase();
                if (Array.isArray(storeItem.sortAnswers)) {
                    chosenIndex = storeItem.sortAnswers.findIndex(s => String(s).toLowerCase() === correctAnsLetter);
                }
                if (chosenIndex === -1) {
                    chosenIndex = correctAnsLetter.charCodeAt(0) - 97;
                }
            }

            if (chosenIndex < 0 || chosenIndex >= quiz.answers.length) chosenIndex = 0;
            chosenLetter = String.fromCharCode(65 + chosenIndex);

            const matchedAnswerText = quiz.answers[chosenIndex]?.text || storeCorrectText;
            logTerminal('done', `🎯 Đáp án chuẩn: "${storeCorrectText || matchedAnswerText}" -> Khớp vị trí [${chosenLetter}] trên màn hình! (Không cần gọi AI)`);
        } else {
            logTerminal('active', '🤖 [AI Solver] Câu hỏi chưa có trong Question Storage. Gửi AI phân tích...');
            const answersText = quiz.answers.map((a, i) => `${String.fromCharCode(65 + i)}. ${a.text}`).join('\n');
            const quizPrompt = `Câu hỏi: ${quiz.questionText}\n\nCác đáp án:\n${answersText}`;

            let storedHd = null;
            try {
                storedHd = await chrome.storage.local.get(['last_hd247_user']);
            } catch (_) { }
            const hd247User = storedHd?.last_hd247_user || '';

            try {
                const solveRes = await solveQuizWithBackend({
                    question: quizPrompt,
                    subject: 'Điểm danh',
                    grade: 'Chung',
                    profile: 'attendance',
                    isQuiz: true,
                    hoidap247User: hd247User
                });
                const aiReply = (solveRes.answer || 'A').trim().toUpperCase();
                const letterMatch = aiReply.match(/[A-D]/);
                chosenLetter = letterMatch ? letterMatch[0] : 'A';
                const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
                const modelLabel = (isPrivileged && solveRes.model) ? ` (${solveRes.model})` : '';
                logTerminal('done', `✅ Hệ thống AI${modelLabel} chọn đáp án: ${chosenLetter} — "${quiz.answers[chosenLetter.charCodeAt(0) - 65]?.text || ''}" (Miễn phí • 0 Usage)`);
            } catch (e) {
                if (!isDailyQuizRunning || e?.isUserStopped || e?.message === '__DAILY_QUIZ_STOPPED__' || e?.name === 'AbortError') {
                    throw e;
                }
                const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
                if (isPrivileged) {
                    logTerminal('error', `❌ [Admin/CTV Chi Tiết] Lỗi gọi AI: ${e.message}. Mặc định chọn A.`);
                } else {
                    logTerminal('error', `Lỗi gọi AI: ${e.message || 'Không thể kết nối AI. Vui lòng thử lại sau.'}. Mặc định chọn A.`);
                }
                chosenLetter = 'A';
            }
            chosenIndex = chosenLetter.charCodeAt(0) - 65;
            if (chosenIndex < 0 || chosenIndex >= quiz.answers.length) chosenIndex = 0;
        }

        await sleepQuiz(500);
        assertQuizRunning();

        // STEP 6: Click the chosen .answerBox (Multi-layer fallback)
        logTerminal('active', `Bước 6: Click đáp án ${chosenLetter}...`);
        let step6Success = false;
        for (let clickAttempt = 0; clickAttempt < 3 && !step6Success; clickAttempt++) {
            assertQuizRunning();
            if (clickAttempt > 0) await sleepQuiz(800);
            const step6Result = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                args: [chosenIndex, clickAttempt],
                func: (ansIdx, attempt) => {
                    const getVisibleModal = () => {
                        const modals = Array.from(document.querySelectorAll('.form-ask-ques, [class*="form-ask"]'));
                        for (const m of modals) {
                            if (m.classList.contains('not-login')) continue;
                            const s = window.getComputedStyle(m);
                            if (s.visibility !== 'hidden' && s.display !== 'none' && m.offsetHeight > 50) {
                                return m;
                            }
                        }
                        return document.querySelector('.form-ask-ques-show:not(.not-login)') ||
                            document.querySelector('.form-ask-ques:not(.not-login)');
                    };

                    // Tầng 1: Tìm answerBox trong modal hiện tại
                    const modal = getVisibleModal();
                    let answerBoxes = modal ? Array.from(modal.querySelectorAll('.answerBox')) : [];

                    // Tầng 2: Tìm answerBox trên toàn trang nếu modal không có
                    if (answerBoxes.length === 0) {
                        answerBoxes = Array.from(document.querySelectorAll('.answerBox'));
                    }

                    // Tầng 3: Tìm các phần tử chứa đáp án A/B/C/D nếu vẫn không có .answerBox
                    if (answerBoxes.length === 0) {
                        const candidates = Array.from(document.querySelectorAll('[class*="answer"], [class*="Answer"], [data-answer]'));
                        if (candidates.length >= 4) answerBoxes = candidates;
                    }

                    if (answerBoxes.length === 0) return { clicked: false, error: 'No answerBox found (attempt ' + attempt + ')', total: 0 };

                    const targetIdx = Math.min(ansIdx, answerBoxes.length - 1);
                    if (!answerBoxes[targetIdx]) return { clicked: false, error: 'No answerBox at index ' + ansIdx, total: answerBoxes.length };

                    answerBoxes[targetIdx].click();
                    const span = answerBoxes[targetIdx].querySelector('span');
                    return { clicked: true, text: (span ? span.textContent : answerBoxes[targetIdx].textContent || '').trim() };
                }
            });
            if (step6Result[0]?.result?.clicked) {
                logTerminal('done', `Đã click: "${step6Result[0].result.text}"`);
                step6Success = true;
            } else if (clickAttempt >= 2) {
                logTerminal('error', 'Không click được đáp án: ' + (step6Result[0]?.result?.error || 'unknown'));
            }
        }

        await sleepQuiz(1500);
        assertQuizRunning();

        // STEP 7: Read official result from Hoidap247 & Save to Question Storage
        logTerminal('active', 'Bước 7: Đọc kết quả chính thức từ Hoidap247 & Lưu Question Storage...');
        let officialData = null;
        let finalCorrectAnswer = '';
        let finalCorrectText = '';

        for (let retry = 0; retry < 5; retry++) {
            await sleepQuiz(1200);
            assertQuizRunning();
            const afterStatus = await getHoidap247DailyStatus(tab.id);

            const tq = afterStatus?.today_question;
            const ansRes = afterStatus?.answer_result;
            const startQ = afterStatus?.start_question;

            if (afterStatus?.correct_answer) {
                finalCorrectAnswer = afterStatus.correct_answer;
            }
            if (afterStatus?.correct_answer_text) {
                finalCorrectText = afterStatus.correct_answer_text;
            }

            if (tq && tq.question_id) {
                officialData = tq;
                if (!officialData.correct_answer && finalCorrectAnswer) {
                    officialData.correct_answer = finalCorrectAnswer;
                }
                break;
            }
            if (startQ && (finalCorrectAnswer || finalCorrectText)) {
                officialData = {
                    ...startQ,
                    correct_answer: finalCorrectAnswer
                };
                break;
            }
        }

        // TẦNG DỰ PHÒNG: Nếu sau khi nộp bài Hoidap247 không trả lại today_question (do đã trả lời xong),
        // tận dụng initialHdStatus bắt được ở Bước 5 hoặc dữ liệu DOM đã bóc tách từ quiz!
        if (!officialData) {
            const fallbackQ = initialHdStatus?.today_question || initialHdStatus?.start_question;
            if (fallbackQ && fallbackQ.question_id) {
                officialData = { ...fallbackQ };
            }
        }

        let questionToSave = null;
        if (officialData && officialData.question_id) {
            const finalAns = String(officialData.correct_answer || finalCorrectAnswer || chosenLetter || '').toLowerCase();

            // XÁC ĐỊNH CHÍNH XÁC NỘI DUNG CÂU ĐÚNG (TEXT):
            let correctText = (finalCorrectText || '').trim();
            if (!correctText && finalAns) {
                correctText = (officialData['answer_' + finalAns] || quiz.answers[finalAns.charCodeAt(0) - 97]?.text || '').trim();
            }
            if (!correctText && quiz.answers && quiz.answers[chosenIndex]) {
                correctText = quiz.answers[chosenIndex].text.trim();
            }

            questionToSave = {
                question_id: Number(officialData.question_id),
                question: (officialData.question || quiz.questionText || '').trim(),
                answer_a: (officialData.answer_a || quiz.answers[0]?.text || '').trim(),
                answer_b: (officialData.answer_b || quiz.answers[1]?.text || '').trim(),
                answer_c: (officialData.answer_c || quiz.answers[2]?.text || '').trim(),
                answer_d: (officialData.answer_d || quiz.answers[3]?.text || '').trim(),
                correct_answer: finalAns || (chosenLetter || 'a').toLowerCase(),
                correct_answer_text: correctText || quiz.answers[chosenIndex]?.text || '',
                sortAnswers: officialData.sortAnswers || ['a', 'b', 'c', 'd'],
                image: officialData.image || ''
            };
        } else if ((questionId || (storeItem && storeItem.question_id)) && quiz.answers && quiz.answers.length >= 2) {
            // Dự phòng từ quiz DOM + questionId
            const qId = Number(questionId || storeItem.question_id);
            questionToSave = {
                question_id: qId,
                question: (quiz.questionText || '').trim(),
                answer_a: (quiz.answers[0]?.text || '').trim(),
                answer_b: (quiz.answers[1]?.text || '').trim(),
                answer_c: (quiz.answers[2]?.text || '').trim(),
                answer_d: (quiz.answers[3]?.text || '').trim(),
                correct_answer: (finalCorrectAnswer || chosenLetter || 'a').toLowerCase(),
                correct_answer_text: (finalCorrectText || quiz.answers[chosenIndex]?.text || '').trim(),
                sortAnswers: ['a', 'b', 'c', 'd'],
                image: ''
            };
        }

        if (questionToSave && questionToSave.question_id && (questionToSave.correct_answer_text || questionToSave.correct_answer)) {
            const officialCorrect = (questionToSave.correct_answer || chosenLetter || 'A').toUpperCase();
            const correctText = questionToSave.correct_answer_text || questionToSave['answer_' + questionToSave.correct_answer] || quiz.answers[chosenIndex]?.text || '';
            logTerminal('done', `🎯 Đáp án ghi nhận: "${correctText}" [Vị trí: ${officialCorrect}] (ID câu hỏi: #${questionToSave.question_id})`);

            // Lưu câu hỏi vào Question Storage (chạy ngầm, chỉ hiển thị log cho CTV/Admin)
            const saved = await saveQuestionToStore(questionToSave);
            const isStaff = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL || window.__extUserPrivileged;
            if (saved && isStaff) {
                logTerminal('done', `💾 [Question Storage] Đã lưu/cập nhật câu hỏi #${questionToSave.question_id} với đáp án đúng: "${correctText}" lên Máy chủ!`);
            }
        } else {
            logTerminal('done', `🎯 Đã chọn đáp án [${chosenLetter}]. Điểm danh thành công!`);
        }

        await sleepQuiz(1500);
        assertQuizRunning();

        logTerminal('done', '🎉 Điểm danh hoàn tất! Đang về trang chủ...');
        _isInternalNavigation = true;
        chrome.tabs.update(tab.id, { url: 'https://hoidap247.com/' });
        await new Promise(resolve => {
            const homeListener = (tId, info, updatedTab) => {
                if (tId === tab.id && info.status === 'complete' && updatedTab.url && (updatedTab.url === 'https://hoidap247.com/' || updatedTab.url.includes('hoidap247.com/index.php'))) {
                    chrome.tabs.onUpdated.removeListener(homeListener);
                    _isInternalNavigation = false;
                    resolve();
                }
            };
            chrome.tabs.onUpdated.addListener(homeListener);
            setTimeout(() => { chrome.tabs.onUpdated.removeListener(homeListener); _isInternalNavigation = false; resolve(); }, 10000);
        });

        if (!isDailyQuizRunning) return;
        logTerminal('done', '✅ Đã về trang chủ. Điểm danh thành công!');
        scheduleQuizAutoDismiss(5);

    } catch (e) {
        if (!isDailyQuizRunning || e?.isUserStopped || e?.message === '__DAILY_QUIZ_STOPPED__' || e?.name === 'AbortError') {
            return;
        }
        const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
        if (e?.quotaExceeded || e?.sharedQuota || e?.switchedAccount) {
            logTerminal('error', `❌ ${e.message}`);
        } else if (isPrivileged) {
            logTerminal('error', `❌ [Admin/CTV Chi Tiết] Lỗi điểm danh: ${e.message}`);
        } else {
            logTerminal('error', 'Lỗi điểm danh: Không thể kết nối. Vui lòng thử lại sau.');
        }
        scheduleQuizAutoDismiss(8);
    }
}
