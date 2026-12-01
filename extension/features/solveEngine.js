/**
 * SOLVE ENGINE — Hoidap247 Automation
 * Backend AI Solver, submission logging, and queue management.
 * Extracted from autopilot.js to reduce file size.
 */

import {
    BACKEND_SERVER_URL,
    EXT_ADMIN_EMAIL,
    extractHoidap247UsernameFromPage,
    saveHoidap247Username
} from '../core/config.js';

import {
    extUser,
    ensureFreshExtToken,
    refreshFirebaseToken
} from '../core/auth.js';

import { logTerminal } from '../core/ui.js';

const EXT_SUBMISSION_QUEUE_KEY = 'ext_submission_queue_v1';

export function buildSubmissionDocId(uid, questionId) {
    const q = (questionId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'unknown';
    return `${uid}_${q}_${Date.now()}`;
}

export async function enqueueSubmissionDraft(draft) {
    const cur = await chrome.storage.local.get([EXT_SUBMISSION_QUEUE_KEY]);
    const queue = Array.isArray(cur[EXT_SUBMISSION_QUEUE_KEY]) ? cur[EXT_SUBMISSION_QUEUE_KEY] : [];
    queue.push({ ...draft, _queuedAt: Date.now(), _attempts: 0 });
    await chrome.storage.local.set({ [EXT_SUBMISSION_QUEUE_KEY]: queue.slice(-200) });
}

export async function flushSubmissionQueue() {
    if (!extUser || !extUser.idToken) return;
    const cur = await chrome.storage.local.get([EXT_SUBMISSION_QUEUE_KEY]);
    const queue = Array.isArray(cur[EXT_SUBMISSION_QUEUE_KEY]) ? cur[EXT_SUBMISSION_QUEUE_KEY] : [];
    if (!queue.length) return;

    const remaining = [];
    for (const item of queue) {
        try {
            await ensureFreshExtToken();
            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/submissions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${extUser.idToken}` },
                body: JSON.stringify(item.plainPayload || {})
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => null);
                const msg = errData?.error || `HTTP ${res.status}`;
                throw new Error(msg);
            }
        } catch (e) {
            const attempts = (item._attempts || 0) + 1;
            if (attempts <= 5) remaining.push({ ...item, _attempts: attempts, _lastErr: String(e?.message || e) });
        }
    }
    await chrome.storage.local.set({ [EXT_SUBMISSION_QUEUE_KEY]: remaining });
}

export async function logSubmission(questionResult, answerText, aiModel, currentTabId, solveToken = '') {
    if (!extUser || !extUser.idToken) throw new Error('Not authenticated');

    await ensureFreshExtToken();
    let hd247User = '';
    try {
        const tabInfo = await chrome.scripting.executeScript({
            target: { tabId: currentTabId },
            func: extractHoidap247UsernameFromPage
        });
        hd247User = tabInfo[0]?.result || '';
        await saveHoidap247Username(hd247User);
    } catch (e) { }

    if (!hd247User) {
        try {
            const stored = await chrome.storage.local.get(['last_hd247_user']);
            hd247User = stored?.last_hd247_user || '';
        } catch (_) {}
    }

    const qid = questionResult?.id || '';
    const docId = buildSubmissionDocId(extUser.uid, qid);
    const plainPayload = {
        questionId: qid,
        answer: (answerText || '').substring(0, 4000),
        subject: questionResult.info?.subject || '',
        questionText: (questionResult.text || '').substring(0, 3000),
        grade: questionResult.info?.grade || '',
        aiModel: aiModel || '',
        hoidap247User: hd247User,
        googleName: extUser.displayName || '',
        questionLink: qid ? `https://hoidap247.com/cau-hoi/${qid}` : '',
        solveToken: solveToken || undefined
    };

    try {
        const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/submissions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${extUser.idToken}` },
            body: JSON.stringify(plainPayload)
        });
        if (!res.ok) {
            const errData = await res.json().catch(() => null);
            throw new Error(errData?.error || `HTTP ${res.status}`);
        }
    } catch (e) {
        await enqueueSubmissionDraft({ docId, plainPayload });
        try { await flushSubmissionQueue(); } catch (e2) { }
        throw e;
    }
}

// === ZERO-TRUST BACKEND AI SOLVER ===
export async function solveWithBackend(payload) {
    await ensureFreshExtToken();
    if (!extUser || !extUser.idToken) {
        throw new Error('Vui lòng đăng nhập Google trên Extension để giải bài.');
    }

    let hd247User = payload?.hoidap247User || '';
    if (!hd247User) {
        try {
            const stored = await chrome.storage.local.get(['last_hd247_user']);
            hd247User = stored?.last_hd247_user || '';
        } catch (_) {}
    }

    let attempt = 0;
    while (attempt < 2) {
        attempt++;
        const controller = new AbortController();
        // TIMEOUT 300s (5 phút): Hỗ trợ suy luận sâu (15k+ tokens) mà không bị client ngắt kết nối
        const timeoutId = setTimeout(() => controller.abort(new Error('Quá thời gian chờ AI giải bài (300s)')), 300000);
        try {
            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/ai/solve`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'text/event-stream, application/json',
                    'Authorization': `Bearer ${extUser.idToken}`
                },
                body: JSON.stringify({ ...payload, hoidap247User: hd247User, stream: true }),
                signal: controller.signal
            });

            if (!res.ok) {
                clearTimeout(timeoutId);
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
                const errDetail = data.error || (isPrivileged ? `Lỗi AI Server (HTTP ${res.status})` : 'Không thể kết nối AI. Vui lòng thử lại sau.');
                const err = new Error(errDetail);
                err.status = res.status;
                err.quotaExceeded = data.quotaExceeded;
                err.sharedQuota = data.sharedQuota;
                err.switchedAccount = data.switchedAccount;
                err.reasoningLimitExceeded = data.reasoningLimitExceeded;
                err.advancedLimitExceeded = data.advancedLimitExceeded;
                err.details = data.details;
                throw err;
            }

            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('text/event-stream') && res.body) {
                // 🌊 Đọc phản hồi HTTP Streaming (SSE)
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                let finalData = null;
                let lastThoughtLog = 0;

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
                                if (evt.type === 'thought') {
                                    const now = Date.now();
                                    if (now - lastThoughtLog > 2000) {
                                        lastThoughtLog = now;
                                        logTerminal('info', '🧠 AI đang suy luận chuyên sâu...');
                                    }
                                } else if (evt.type === 'router') {
                                    const isAdminOnly = extUser?.role === 'admin' || extUser?.role === 'superadmin';
                                    const suffix = (isAdminOnly && evt.model) ? ` [${evt.model} • ${evt.latencyMs || 0}ms]` : '';
                                    logTerminal('info', `${evt.message || '🧠 Auto đã tối ưu mô hình'}${suffix}`);
                                } else if (evt.type === 'failover') {
                                    logTerminal('warn', `⚠️ ${evt.message || 'Đang chuyển mô hình...'}`);
                                } else if (evt.type === 'done') {
                                    finalData = evt;
                                } else if (evt.type === 'error') {
                                    const isPrivileged = extUser?.isUncapped || extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.role === 'ctv' || extUser?.email === EXT_ADMIN_EMAIL;
                                    const err = new Error(isPrivileged ? (evt.detailedError || evt.error) : (evt.error || 'Không thể kết nối AI. Vui lòng thử lại sau.'));
                                    err.status = evt.status;
                                    err.quotaExceeded = evt.quotaExceeded;
                                    err.sharedQuota = evt.sharedQuota;
                                    err.switchedAccount = evt.switchedAccount;
                                    throw err;
                                }
                            } catch (pe) {
                                if (pe.message && !pe.message.includes('JSON')) throw pe;
                            }
                        }
                    }
                }

                if (!finalData || !finalData.answer) {
                    throw new Error('Không nhận được lời giải hoàn chỉnh từ AI Gateway');
                }
                clearTimeout(timeoutId);
                const cleanedStream = stripGeometryTriggerFromClient(finalData.answer);
                finalData.answer = cleanedStream.text;
                finalData.hasGeometryTrigger = Boolean(finalData.hasGeometryTrigger || cleanedStream.hasGeometryTrigger);
                return finalData;
            } else {
                // Fallback blocking JSON
                const data = await res.json();
                clearTimeout(timeoutId);
                if (data && typeof data.answer === 'string') {
                    const cleanedJson = stripGeometryTriggerFromClient(data.answer);
                    data.answer = cleanedJson.text;
                    data.hasGeometryTrigger = Boolean(data.hasGeometryTrigger || cleanedJson.hasGeometryTrigger);
                }
                return data;
            }
        } catch (e) {
            clearTimeout(timeoutId);
            if (attempt >= 2) throw e;
            if (e.message && e.message.includes('Phiên đăng nhập') && extUser.refreshToken) {
                const refreshed = await refreshFirebaseToken(extUser.refreshToken);
                if (refreshed && refreshed.id_token) {
                    extUser.idToken = refreshed.id_token;
                    extUser.refreshToken = refreshed.refresh_token || extUser.refreshToken;
                    chrome.storage.local.set({ ext_auth_user: extUser });
                    continue;
                }
            }
            throw e;
        }
    }
}

/**
 * Lớp bảo vệ phía Client: Quét & cắt bỏ hoàn toàn chuỗi kích hoạt `T-P-R-A-D-T-B-D`
 * đảm bảo 100% chuỗi này không bao giờ xuất hiện trong bài nộp lên Hoidap247.
 */
export function stripGeometryTriggerFromClient(rawText) {
    if (!rawText || typeof rawText !== 'string') {
        return { text: '', hasGeometryTrigger: false };
    }
    const hasGeometryTrigger = /\bT-P-R-A-D-T-B-D\b/i.test(rawText);
    if (!hasGeometryTrigger) {
        return { text: rawText, hasGeometryTrigger: false };
    }
    const cleaned = rawText
        .replace(/(?:\r?\n|\s)*[`*_\s(\[]*\bT-P-R-A-D-T-B-D\b[`*_\s).\]]*(?=\r?\n|$)/gi, '')
        .replace(/\bT-P-R-A-D-T-B-D\b[\s.]*/gi, '')
        .trim();
    return { text: cleaned, hasGeometryTrigger: true };
}

/**
 * Gọi AI Server Vẽ Hình Tự Động (Beta) — Zero-Trust Endpoint
 */
export async function drawGeometryWithBackend(payload) {
    await ensureFreshExtToken();
    if (!extUser || !extUser.idToken) {
        throw new Error('Vui lòng đăng nhập Google trên Extension.');
    }

    let hd247User = payload?.hoidap247User || '';
    if (!hd247User) {
        try {
            const stored = await chrome.storage.local.get(['last_hd247_user']);
            hd247User = stored?.last_hd247_user || '';
        } catch (_) {}
    }

    let attempt = 0;
    while (attempt < 2) {
        attempt++;
        const controller = new AbortController();
        const timeoutMs = attempt === 1 ? 75000 : 60000;
        const timeoutId = setTimeout(() => {
            controller.abort(new Error(`Quá thời gian chờ AI dựng hình (${Math.round(timeoutMs / 1000)}s)`));
        }, timeoutMs);

        try {
            const reqPayload = attempt === 2
                ? { ...(payload || {}), hoidap247User: hd247User, promptVariant: 'compact' }
                : { ...(payload || {}), hoidap247User: hd247User };
            const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/ai/draw-geometry`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${extUser.idToken}`
                },
                body: JSON.stringify(reqPayload),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                if (res.status === 401 && attempt === 1 && extUser.refreshToken) {
                    const refreshed = await refreshFirebaseToken(extUser.refreshToken);
                    if (refreshed && refreshed.id_token) {
                        extUser.idToken = refreshed.id_token;
                        extUser.refreshToken = refreshed.refresh_token || extUser.refreshToken;
                        chrome.storage.local.set({ ext_auth_user: extUser });
                        continue;
                    }
                }
                if ((res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429) && attempt === 1) {
                    continue;
                }
                throw new Error(data.error || `HTTP ${res.status}`);
            }
            return data;
        } catch (e) {
            clearTimeout(timeoutId);
            const rawMsg = String(e?.message || e || '');
            const isAbort = e?.name === 'AbortError' || /aborted|timeout|Quá thời gian/i.test(rawMsg);
            if (attempt < 2 && (isAbort || /Failed to fetch|NetworkError/i.test(rawMsg))) {
                continue;
            }
            if (/aborted without reason/i.test(rawMsg)) {
                throw new Error('Quá thời gian chờ AI dựng hình');
            }
            throw e instanceof Error ? e : new Error(rawMsg || 'Lỗi kết nối AI dựng hình');
        }
    }
}
