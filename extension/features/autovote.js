/**
 * FEATURE: AUTO VOTE 5★ & BẮN TIM — Hoidap247 Automation
 * Kiến trúc Unified Zero-Loss Wave Engine:
 * - Quét trực tiếp qua API answer/listA & cập nhật Thẻ Hồ Sơ Mục Tiêu trực tiếp từ user/wInfo
 * - Điều phối nhịp bắn đồng thời Vote + xen kẽ Tim kèm mở khóa Canary chống kẹt hàng đợi
 * - Đối soát thực nhận 2 tầng (user/wInfo + answer/listA) và tự động bắn bù đạt 0% hao hụt
 * - Hỗ trợ treo máy dài hạn (WakeLock + Unthrottled Worker Timer + Checkpoint từng chặng + ETA sống)
 * - Chặn lỗi ảo (chỉ công nhận Number(json.status) === 1), bảo toàn hàng đợi khi tài khoản khóa/hết phiên
 */

import {
    BACKEND_SERVER_URL,
    EXT_ADMIN_EMAIL
} from '../core/config.js';

import {
    extUser,
    ensureFreshExtToken,
    applyUsageBarFromServer,
    requireExtAuth,
    syncDevConsolePresentation,
    getEffectiveExtRole
} from '../core/auth.js';

import {
    showToast,
    showAlert,
    showConfirm,
    showSharedQuotaModal,
    logTerminal,
    clearTerminal,
    createUpdatableTerminalLine,
    escapeHtml
} from '../core/ui.js';

import { isRunning } from './autopilot.js';

// === EXPORTED STATE (GIỮ TƯƠNG THÍCH 100% VỚI POPUP.JS & DAILYQUIZ.JS) ===
export let isVoteRunning = false;
export let voteBlacklist = new Map();
export let voteStats = {
    voted: 0,
    thanked: 0,
    scanned: 0,
    skipped: 0,
    pending: 0,
    done: 0,
    totalTarget: 0
};

export let pendingQueueGlobal = [];
export let currentVoteToken = '';
export let currentVoterId = '';
export let currentRecipientId = '';
export let currentVoteStarCount = 5;
export let currentVoteDoVote = true;
export let currentVoteDoThank = true;

// === INTERNAL ENGINE STATE ===
const HOIDAP_API_BASE = 'https://api.hoidap247.com';
const DEFAULT_AVATAR_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6366f1"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs><rect width="64" height="64" rx="32" fill="#0e1628"/><circle cx="32" cy="25" r="11" fill="url(#g)"/><path d="M14 54c3-10 11-15 18-15s15 5 18 15" fill="url(#g)"/></svg>'
);

let _voteAbortController = null;
let _wakeLockSentinel = null;
let _keepAliveTimer = null;
let _etaIntervalTimer = null;
let _etaTargetTimestamp = 0;
let _profilePreviewDebounce = null;
let _activeTargetProfile = null;
let _baselineTargetProfile = null;
let _manualConfigPeekOpen = false;
let _workerTickBlobUrl = null;
let _quotaModalResolver = null;

// === CUSTOM ERROR FOR FATAL ACCOUNT / AUTH STATES ===
class FatalHoidapAccountError extends Error {
    constructor(userMessage) {
        super(userMessage);
        this.name = 'FatalHoidapAccountError';
        this.isFatalAccount = true;
    }
}

function createStoppedError() {
    const err = new Error('__AUTO_VOTE_STOPPED__');
    err.isUserStopped = true;
    return err;
}

function assertVoteActive(signal = _voteAbortController?.signal) {
    if (!isVoteRunning || signal?.aborted) {
        throw createStoppedError();
    }
}

// === UNTHROTTLED TIMER & AFK KEEP-ALIVE (WAKE LOCK + WORKER TICK + PORT PING) ===
function waitUnthrottled(ms, signal) {
    const duration = Math.max(0, Math.round(ms));
    if (duration === 0) return Promise.resolve();

    return new Promise((resolve, reject) => {
        if (!isVoteRunning || signal?.aborted) {
            return reject(createStoppedError());
        }

        let settled = false;
        let worker = null;
        let fallbackTimer = null;

        const cleanup = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
            if (fallbackTimer) {
                clearTimeout(fallbackTimer);
                fallbackTimer = null;
            }
            if (worker) {
                try { worker.terminate(); } catch (_) { }
                worker = null;
            }
        };

        const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(createStoppedError());
        };

        if (signal) signal.addEventListener('abort', onAbort, { once: true });

        try {
            if (!_workerTickBlobUrl && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
                const blob = new Blob([
                    'self.onmessage=function(e){setTimeout(function(){self.postMessage(1);},Math.max(0,Number(e.data)||0));};'
                ], { type: 'application/javascript' });
                _workerTickBlobUrl = URL.createObjectURL(blob);
            }
            if (_workerTickBlobUrl && typeof Worker !== 'undefined') {
                worker = new Worker(_workerTickBlobUrl);
                worker.onmessage = () => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    resolve();
                };
                worker.onerror = () => {
                    if (worker) {
                        try { worker.terminate(); } catch (_) { }
                        worker = null;
                    }
                };
                worker.postMessage(duration);
            }
        } catch (_) {
            worker = null;
        }

        // Fallback / safety timer
        fallbackTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
        }, duration + (worker ? 350 : 0));
    });
}

async function acquireAfkKeepAlive() {
    releaseAfkKeepAlive();

    if (typeof navigator !== 'undefined' && navigator.wakeLock?.request) {
        try {
            _wakeLockSentinel = await navigator.wakeLock.request('screen');
            _wakeLockSentinel.addEventListener?.('release', () => {
                _wakeLockSentinel = null;
            });
        } catch (_) {
            _wakeLockSentinel = null;
        }
    }

    _keepAliveTimer = setInterval(() => {
        if (!isVoteRunning) return;
        try {
            if (typeof window.__hd247PingBackgroundPort === 'function') {
                window.__hd247PingBackgroundPort();
            } else if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                chrome.runtime.sendMessage({ action: 'HD247_GET_PANEL_STATE' }, () => {
                    void chrome.runtime?.lastError;
                });
            }
        } catch (_) { }

        if (!_wakeLockSentinel && document.visibilityState === 'visible' && navigator.wakeLock?.request) {
            navigator.wakeLock.request('screen').then((s) => {
                if (isVoteRunning) _wakeLockSentinel = s;
                else s?.release?.().catch(() => { });
            }).catch(() => { });
        }
    }, 20000);
}

function releaseAfkKeepAlive() {
    if (_keepAliveTimer) {
        clearInterval(_keepAliveTimer);
        _keepAliveTimer = null;
    }
    if (_wakeLockSentinel) {
        try { _wakeLockSentinel.release().catch(() => { }); } catch (_) { }
        _wakeLockSentinel = null;
    }
}

// === FORMATTING & PARSING HELPERS ===
export function parseTargetUserId(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return '';
    const urlMatch = raw.match(/thong-tin-ca-nhan\/(\d+)/i) || raw.match(/[?&]user_id=(\d+)/i);
    if (urlMatch) return urlMatch[1];
    const digitsOnly = raw.match(/^#?(\d{2,15})$/);
    if (digitsOnly) return digitsOnly[1];
    return '';
}

function formatCompactMetric(value) {
    const num = Math.max(0, Number(value) || 0);
    if (num >= 1_000_000) {
        const m = (num / 1_000_000).toFixed(1).replace(/\.0$/, '');
        return `${m}Tr`;
    }
    return num.toLocaleString('vi-VN');
}

function formatEtaText(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return 'Sắp xong';
    const s = Math.ceil(seconds);
    if (s < 60) return `~${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m >= 60) {
        const h = Math.floor(m / 60);
        const rm = m % 60;
        return `~${h}g ${String(rm).padStart(2, '0')}p`;
    }
    return rem > 0 ? `~${m}p ${String(rem).padStart(2, '0')}s` : `~${m}p`;
}

function cleanAnswerSnippet(html) {
    if (!html) return 'Câu trả lời trên Hoidap247';
    const text = String(html)
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return 'Câu trả lời kèm công thức / hình ảnh';
    return text.length > 110 ? `${text.slice(0, 107)}...` : text;
}

function normalizeAvatarUrl(rawAvatar) {
    const s = String(rawAvatar || '').trim();
    if (!s || s === 'null' || s === 'undefined') return DEFAULT_AVATAR_SVG;
    if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
    if (s.startsWith('//')) return `https:${s}`;
    if (s.startsWith('/')) return `https://hoidap247.com${s}`;
    return `https://img.hoidap247.com/${s.replace(/^\/+/, '')}`;
}

// === LIVE ETA TICKER ===
function startEtaCountdown(estimatedSeconds) {
    stopEtaCountdown(false);
    const badge = document.getElementById('voteEtaBadge');
    if (!Number.isFinite(estimatedSeconds) || estimatedSeconds <= 0) {
        if (badge) badge.textContent = '⏱️ ETA: Đang tính...';
        return;
    }
    _etaTargetTimestamp = Date.now() + Math.round(estimatedSeconds * 1000);
    const renderTick = () => {
        if (!badge) return;
        const leftSec = Math.max(1, Math.round((_etaTargetTimestamp - Date.now()) / 1000));
        badge.textContent = `⏱️ ETA: ${formatEtaText(leftSec)}`;
    };
    renderTick();
    _etaIntervalTimer = setInterval(renderTick, 1000);
}

function updateEtaRemainingSeconds(seconds) {
    const badge = document.getElementById('voteEtaBadge');
    if (!Number.isFinite(seconds) || seconds <= 0) {
        stopEtaCountdown(false);
        if (badge) badge.textContent = '⏱️ ETA: Sắp xong';
        return;
    }
    _etaTargetTimestamp = Date.now() + Math.round(seconds * 1000);
    if (!_etaIntervalTimer) {
        startEtaCountdown(seconds);
    } else if (badge) {
        badge.textContent = `⏱️ ETA: ${formatEtaText(seconds)}`;
    }
}

function stopEtaCountdown(markCompleted = false) {
    if (_etaIntervalTimer) {
        clearInterval(_etaIntervalTimer);
        _etaIntervalTimer = null;
    }
    _etaTargetTimestamp = 0;
    const badge = document.getElementById('voteEtaBadge');
    if (badge) {
        badge.textContent = markCompleted ? '✓ Hoàn tất' : '⏱️ ETA: --';
    }
}

// === BLACKLIST STORAGE & SERVER SYNC ===
export function loadVoteBlacklist() {
    chrome.storage.local.get(['voteBlacklist'], (data) => {
        voteBlacklist = new Map();
        if (data?.voteBlacklist && Array.isArray(data.voteBlacklist)) {
            for (const item of data.voteBlacklist) {
                const raw = String(item || '');
                if (!raw) continue;
                if (raw.includes(':')) {
                    const [ansId, status] = raw.split(':');
                    if (ansId) voteBlacklist.set(ansId, status || 'both');
                } else {
                    voteBlacklist.set(raw, 'both');
                }
            }
        }
        updateVoteBlacklistCount();
    });
}

export function serializeVoteBlacklist(limit = 5000) {
    const list = [];
    voteBlacklist.forEach((status, ansId) => {
        if (ansId && status) list.push(`${ansId}:${status}`);
    });
    return limit > 0 && list.length > limit ? list.slice(-limit) : list;
}

export function saveVoteBlacklist() {
    const list = serializeVoteBlacklist(5000);
    chrome.storage.local.set({ voteBlacklist: list });
    updateVoteBlacklistCount();
}

export function updateVoteBlacklistCount() {
    const el = document.getElementById('voteBlacklistCount');
    if (!el) return;
    let bothCount = 0;
    let starCount = 0;
    let thankCount = 0;
    voteBlacklist.forEach((status) => {
        if (status === 'both') bothCount++;
        else if (status === 'star') starCount++;
        else if (status === 'thank') thankCount++;
    });
    el.textContent = `Blacklist: ${voteBlacklist.size} (${bothCount} đủ, ${starCount} sao, ${thankCount} tim)`;
}

export async function loadVoteBlacklistFromServer(voterId, targetId) {
    if (!voterId || !targetId) return { exists: false, list: [] };
    const docId = `${voterId}_${targetId}`;
    try {
        await ensureFreshExtToken();
        const headers = {};
        if (extUser?.idToken) headers['Authorization'] = `Bearer ${extUser.idToken}`;
        const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/votes/blacklist/${encodeURIComponent(docId)}`, { headers });
        if (res.ok) {
            const data = await res.json();
            const bl = data?.blacklist;
            voteBlacklist = new Map();
            if (bl && Array.isArray(bl.votedQuestions)) {
                for (const item of bl.votedQuestions) {
                    const s = String(item || '');
                    if (!s) continue;
                    if (s.includes(':')) {
                        const [ansId, status] = s.split(':');
                        if (ansId) voteBlacklist.set(ansId, status || 'both');
                    } else {
                        voteBlacklist.set(s, 'both');
                    }
                }
                saveVoteBlacklist();
                return { exists: true, list: bl.votedQuestions };
            }
            updateVoteBlacklistCount();
            return { exists: false, list: [] };
        }
    } catch (_) { }
    return { exists: false, list: [] };
}

export async function saveVoteBlacklistToServer(voterId, targetId) {
    const list = serializeVoteBlacklist(5000);
    chrome.storage.local.set({ voteBlacklist: list });
    updateVoteBlacklistCount();

    if (!voterId || !targetId || !extUser?.idToken) return;
    const docId = `${voterId}_${targetId}`;
    const payload = {
        voterId: String(voterId),
        targetId: String(targetId),
        user_ngvote: String(voterId),
        user_dcvote: String(targetId),
        totalCount: list.length,
        votedQuestions: list
    };
    try {
        await ensureFreshExtToken();
        const headers = { 'Content-Type': 'application/json' };
        if (extUser?.idToken) headers['Authorization'] = `Bearer ${extUser.idToken}`;
        await fetch(`${BACKEND_SERVER_URL}/api/v2/votes/blacklist/${encodeURIComponent(docId)}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify(payload)
        });
    } catch (_) { }
}

// === QUEUE SNAPSHOT PERSISTENCE (CHỐNG MẤT HÀNG ĐỢI KHI ĐÓNG PANEL HOẶC ĐỔI TÀI KHOẢN) ===
function persistPendingQueueSnapshot() {
    const cleanQueue = pendingQueueGlobal.filter(item => !isQuestionFullyCompleted(item) && !item.dropped);
    pendingQueueGlobal = cleanQueue;
    try {
        if (cleanQueue.length === 0) {
            chrome.storage.local.remove(['autoVotePendingSnapshot']);
        } else {
            chrome.storage.local.set({
                autoVotePendingSnapshot: {
                    savedAt: Date.now(),
                    targetUserId: currentRecipientId,
                    starCount: currentVoteStarCount,
                    doVote: currentVoteDoVote,
                    doThank: currentVoteDoThank,
                    targetProfile: _activeTargetProfile || null,
                    queue: cleanQueue.slice(0, 2500)
                }
            });
        }
    } catch (_) { }
}

function restorePendingQueueSnapshot() {
    chrome.storage.local.get(['autoVotePendingSnapshot', 'lastVoteTargetUserId', 'voteAutoSubmitPref'], (data) => {
        const autoSubToggle = document.getElementById('voteAutoSubmit');
        if (autoSubToggle && data?.voteAutoSubmitPref !== undefined) {
            autoSubToggle.checked = data.voteAutoSubmitPref !== false;
        }

        const uidInput = document.getElementById('voteTargetUserId');
        const snap = data?.autoVotePendingSnapshot;
        if (snap && Array.isArray(snap.queue) && snap.queue.length > 0 && snap.targetUserId) {
            // Chỉ khôi phục hàng đợi trong vòng 24 giờ
            if (Date.now() - Number(snap.savedAt || 0) < 24 * 3600 * 1000) {
                currentRecipientId = String(snap.targetUserId);
                currentVoteStarCount = Number(snap.starCount) || 5;
                currentVoteDoVote = snap.doVote !== false;
                currentVoteDoThank = snap.doThank !== false;
                pendingQueueGlobal = snap.queue;
                if (uidInput && !uidInput.value) uidInput.value = currentRecipientId;
                if (snap.targetProfile) {
                    _activeTargetProfile = snap.targetProfile;
                    renderTargetProfileCard(snap.targetProfile, null);
                } else {
                    refreshTargetProfilePreview(currentRecipientId, false);
                }
                recomputeQueueStats();
                updateVoteStatsUI();
                syncAutoVoteUIState();
                return;
            }
            chrome.storage.local.remove(['autoVotePendingSnapshot']);
        }

        if (data?.lastVoteTargetUserId && uidInput && !uidInput.value) {
            uidInput.value = String(data.lastVoteTargetUserId);
            refreshTargetProfilePreview(String(data.lastVoteTargetUserId), false);
        }
        syncAutoVoteUIState();
    });
}

// === UI SYNCHRONIZATION & TARGET PROFILE RENDERER ===
function isQuestionFullyCompleted(item) {
    if (!item || item.dropped) return false;
    const voteOk = !item.needVote || Boolean(item.voteDone);
    const thankOk = !item.needThank || Boolean(item.thankDone);
    return voteOk && thankOk;
}

function recomputeQueueStats(activeList = null) {
    const source = Array.isArray(activeList) ? activeList : pendingQueueGlobal;
    let remaining = 0;
    for (const item of source) {
        if (!item || item.dropped) continue;
        if (!isQuestionFullyCompleted(item)) remaining++;
    }
    voteStats.pending = remaining;
    if (voteStats.totalTarget > 0) {
        voteStats.done = Math.min(voteStats.totalTarget, Math.max(voteStats.done, voteStats.totalTarget - remaining - countDropped(source)));
    }
}

function countDropped(list) {
    if (!Array.isArray(list)) return 0;
    let c = 0;
    for (const it of list) {
        if (it?.dropped) c++;
    }
    return c;
}

export function updateVoteStatsUI(phaseText = '') {
    const pEl = document.getElementById('voteStatPending');
    const vEl = document.getElementById('voteStatVoted');
    const tEl = document.getElementById('voteStatThanked');
    const dEl = document.getElementById('voteStatDone');
    const sEl = document.getElementById('voteStatScanned');
    const skEl = document.getElementById('voteStatSkipped');
    const fillEl = document.getElementById('voteProgressBarFill');
    const phaseEl = document.getElementById('voteLivePhaseText');
    const liveBox = document.getElementById('voteLiveStatusBox');

    if (pEl) pEl.textContent = String(Math.max(0, voteStats.pending || 0));
    if (vEl) vEl.textContent = String(Math.max(0, voteStats.voted || 0));
    if (tEl) tEl.textContent = String(Math.max(0, voteStats.thanked || 0));
    if (dEl) dEl.textContent = String(Math.max(0, voteStats.done || 0));
    if (sEl) sEl.textContent = String(Math.max(0, voteStats.scanned || 0));
    if (skEl) skEl.textContent = String(Math.max(0, voteStats.skipped || 0));

    if (phaseText && phaseEl) {
        phaseEl.textContent = phaseText;
    }

    if (fillEl) {
        const denom = Math.max(0, voteStats.totalTarget || 0);
        const pct = denom > 0
            ? Math.max(0, Math.min(100, Math.round((Math.max(0, voteStats.done) / denom) * 100)))
            : 0;
        fillEl.style.width = `${pct}%`;
    }

    const shouldShowLive = isVoteRunning
        || pendingQueueGlobal.length > 0
        || voteStats.done > 0
        || voteStats.voted > 0
        || voteStats.thanked > 0;
    if (liveBox) {
        liveBox.style.display = shouldShowLive ? 'flex' : 'none';
    }
}

export function syncAutoVoteUIState() {
    const autoVoteCard = document.getElementById('autoVoteCard');
    const startVoteBtn = document.getElementById('startVoteBtn');
    const startVoteBtnText = document.getElementById('startVoteBtnText');
    const stopVoteBtn = document.getElementById('stopVoteBtn');
    const submitVoteBtn = document.getElementById('submitVoteBtn');
    const actionBar = document.getElementById('voteActionBar');
    const toggleCfgBtn = document.getElementById('voteToggleConfigBtn');
    const autoSubmitChecked = document.getElementById('voteAutoSubmit')?.checked !== false;
    const termSec = document.getElementById('terminalSection');
    const isTermOpen = Boolean(termSec && termSec.style.display === 'flex');

    const pendingCount = pendingQueueGlobal.filter(it => !isQuestionFullyCompleted(it) && !it.dropped).length;
    voteStats.pending = pendingCount;

    if (startVoteBtnText) {
        startVoteBtnText.textContent = autoSubmitChecked ? 'BẮT ĐẦU QUÉT & GỬI' : 'BẮT ĐẦU QUÉT';
    }

    if (isVoteRunning) {
        if (autoVoteCard) {
            autoVoteCard.classList.add('is-running-compact');
            autoVoteCard.classList.remove('is-config-collapsed');
        }
        if (actionBar) actionBar.style.display = 'none';
        if (startVoteBtn) startVoteBtn.style.display = 'none';
        if (submitVoteBtn) submitVoteBtn.style.display = 'none';
        if (stopVoteBtn) stopVoteBtn.style.display = 'inline-flex';
        if (toggleCfgBtn) toggleCfgBtn.style.display = 'none';
    } else {
        if (stopVoteBtn) stopVoteBtn.style.display = 'none';
        if (actionBar) actionBar.style.display = 'flex';
        if (startVoteBtn) {
            startVoteBtn.style.display = 'flex';
            startVoteBtn.disabled = false;
        }

        if (submitVoteBtn) {
            if (pendingCount > 0) {
                const actionLabel = (currentVoteDoVote && currentVoteDoThank)
                    ? 'VOTE + TIM'
                    : (currentVoteDoVote ? 'VOTE' : 'TIM');
                submitVoteBtn.innerHTML = `⚡ GỬI TIẾP ${actionLabel} (<span id="submitVoteBtnCount">${pendingCount}</span> câu chờ)`;
                submitVoteBtn.style.display = 'flex';
                submitVoteBtn.disabled = false;
            } else {
                submitVoteBtn.style.display = 'none';
            }
        }

        if (autoVoteCard) {
            autoVoteCard.classList.remove('is-running-compact');
            if (isTermOpen && !_manualConfigPeekOpen) {
                autoVoteCard.classList.add('is-config-collapsed');
                if (toggleCfgBtn) {
                    toggleCfgBtn.style.display = 'inline-flex';
                    toggleCfgBtn.textContent = '⚙️ Mở cấu hình';
                }
            } else {
                autoVoteCard.classList.remove('is-config-collapsed');
                if (toggleCfgBtn) {
                    toggleCfgBtn.style.display = isTermOpen ? 'inline-flex' : 'none';
                    toggleCfgBtn.textContent = '▴ Thu gọn';
                }
            }
        }
    }
    updateVoteStatsUI();
}

function renderTargetProfileCard(profile, baseline = _baselineTargetProfile) {
    const card = document.getElementById('voteProfileCard');
    const avatarEl = document.getElementById('voteProfileAvatar');
    const nameEl = document.getElementById('voteProfileName');
    const uidEl = document.getElementById('voteProfileUidBadge');
    const hintEl = document.getElementById('voteProfileHint');
    const thanksEl = document.getElementById('voteProfileThanks');
    const stars5El = document.getElementById('voteProfileStars5');
    const answersEl = document.getElementById('voteProfileAnswers');
    const thanksDeltaEl = document.getElementById('voteProfileThanksDelta');
    const stars5DeltaEl = document.getElementById('voteProfileStars5Delta');
    const thankBox = document.getElementById('voteMetricThankBox');
    const starBox = document.getElementById('voteMetricStarBox');
    const answerBox = document.getElementById('voteMetricAnswerBox');

    if (!card) return;

    if (!profile || !profile.userId) {
        card.classList.add('is-empty');
        card.classList.remove('is-loaded');
        if (avatarEl) avatarEl.src = DEFAULT_AVATAR_SVG;
        if (nameEl) nameEl.textContent = 'Chưa chọn hồ sơ mục tiêu';
        if (uidEl) uidEl.textContent = 'ID: --';
        if (hintEl) hintEl.textContent = 'Nhập User ID hoặc dán link hồ sơ để xem chỉ số';
        if (thanksEl) thanksEl.textContent = '--';
        if (stars5El) stars5El.textContent = '--';
        if (answersEl) answersEl.textContent = '--';
        if (thanksDeltaEl) thanksDeltaEl.style.display = 'none';
        if (stars5DeltaEl) stars5DeltaEl.style.display = 'none';
        return;
    }

    card.classList.remove('is-empty');
    card.classList.add('is-loaded');

    if (avatarEl) {
        avatarEl.onerror = () => {
            avatarEl.onerror = null;
            avatarEl.src = DEFAULT_AVATAR_SVG;
        };
        avatarEl.src = normalizeAvatarUrl(profile.avatar);
    }
    if (nameEl) {
        nameEl.textContent = profile.displayName || `Thành viên #${profile.userId}`;
        nameEl.title = profile.displayName || '';
    }
    if (uidEl) uidEl.textContent = `#${profile.userId}`;
    if (hintEl) {
        const subParts = [];
        if (profile.username && profile.username !== profile.displayName) subParts.push(`@${profile.username}`);
        if (profile.rankTitle) subParts.push(profile.rankTitle);
        if (subParts.length === 0) subParts.push('Đã đồng bộ hồ sơ trực tiếp');
        hintEl.textContent = subParts.join(' • ');
    }

    if (thanksEl) thanksEl.textContent = formatCompactMetric(profile.totalThanks);
    if (stars5El) stars5El.textContent = formatCompactMetric(profile.totalVote5);
    if (answersEl) answersEl.textContent = formatCompactMetric(profile.totalAnswers);

    if (thankBox) thankBox.title = `Tổng Cảm ơn: ${(profile.totalThanks || 0).toLocaleString('vi-VN')}`;
    if (starBox) starBox.title = `Tổng 5 Sao: ${(profile.totalVote5 || 0).toLocaleString('vi-VN')}`;
    if (answerBox) answerBox.title = `Tổng Câu trả lời: ${(profile.totalAnswers || 0).toLocaleString('vi-VN')}`;

    if (thanksDeltaEl) {
        const deltaT = baseline ? (Number(profile.totalThanks || 0) - Number(baseline.totalThanks || 0)) : 0;
        if (deltaT > 0) {
            thanksDeltaEl.textContent = `+${formatCompactMetric(deltaT)}`;
            thanksDeltaEl.style.display = 'inline';
        } else {
            thanksDeltaEl.style.display = 'none';
        }
    }

    if (stars5DeltaEl) {
        const deltaS = baseline ? (Number(profile.totalVote5 || 0) - Number(baseline.totalVote5 || 0)) : 0;
        if (deltaS > 0) {
            stars5DeltaEl.textContent = `+${formatCompactMetric(deltaS)}`;
            stars5DeltaEl.style.display = 'inline';
        } else {
            stars5DeltaEl.style.display = 'none';
        }
    }
}

function enterVoteRunningUI(headerLabel = 'AUTO VOTE TERMINAL', clearLogs = false) {
    _manualConfigPeekOpen = false;
    const configCard = document.getElementById('configCard');
    if (configCard) configCard.style.display = 'none';
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.style.display = 'none';
    const dqBtn = document.getElementById('dailyQuizBtn');
    if (dqBtn) dqBtn.style.display = 'none';
    const manualGeoBtn = document.getElementById('manualGeometryDrawBtn');
    if (manualGeoBtn) manualGeoBtn.style.display = 'none';
    const proCodeCard = document.getElementById('proCodeCard');
    if (proCodeCard) proCodeCard.style.display = 'none';
    const devModeCard = document.getElementById('devModeCard');
    if (devModeCard) devModeCard.style.display = 'none';
    const bypassCommentCard = document.getElementById('bypassCommentCard');
    if (bypassCommentCard) bypassCommentCard.style.display = 'none';
    const roleSwitcher = document.getElementById('extRoleTestSwitcher');
    if (roleSwitcher) roleSwitcher.style.display = 'none';
    const statsRow = document.getElementById('statsRow');
    if (statsRow) statsRow.style.display = 'none';

    const autoVoteCard = document.getElementById('autoVoteCard');
    if (autoVoteCard) autoVoteCard.style.display = 'block';

    const termSec = document.getElementById('terminalSection');
    if (termSec) termSec.style.display = 'flex';
    const loopCounterUi = document.getElementById('loopCounterUi');
    if (loopCounterUi) loopCounterUi.textContent = headerLabel;

    const stopHdrBtn = document.getElementById('stopBtn');
    if (stopHdrBtn) stopHdrBtn.style.display = 'flex';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';

    if (clearLogs) {
        clearTerminal();
    }

    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.remove('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Auto Vote & Tim đang hoạt động...';

    syncAutoVoteUIState();
}

export function stopVoteUI(statusLabel = 'Auto Vote đã dừng') {
    isVoteRunning = false;
    releaseAfkKeepAlive();
    stopEtaCountdown(false);

    if (_voteAbortController) {
        try { _voteAbortController.abort(); } catch (_) { }
        _voteAbortController = null;
    }

    const stopHdrBtn = document.getElementById('stopBtn');
    if (stopHdrBtn) stopHdrBtn.style.display = 'none';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'inline-block';

    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.add('offline');
    const st = document.getElementById('statusText');
    if (st) st.textContent = statusLabel;

    syncAutoVoteUIState();
}

export function stopAutoVote() {
    const wasRunning = isVoteRunning;
    stopVoteUI('Auto Vote đã dừng');
    if (wasRunning) {
        updateVoteStatsUI('Đã tạm dừng theo yêu cầu');
        logTerminal('warn', 'Đã dừng tiến trình. Hàng đợi còn lại được giữ nguyên.');
    }
}

export function exitTerminalAndRestore() {
    if (isVoteRunning) {
        stopVoteUI('Auto Vote đã dừng');
    }
    _manualConfigPeekOpen = false;

    const terminalEl = document.getElementById('terminalSection');
    if (terminalEl) terminalEl.style.display = 'none';
    const exitHdrBtn = document.getElementById('exitTerminalHeaderBtn');
    if (exitHdrBtn) exitHdrBtn.style.display = 'none';
    const stopBtnEl = document.getElementById('stopBtn');
    if (stopBtnEl) stopBtnEl.style.display = 'none';
    const statsEl = document.getElementById('statsRow');
    if (statsEl) statsEl.style.display = 'none';

    chrome.storage.local.get(['activeExtTab', 'showDevConsole'], (data) => {
        const isVote = data?.activeExtTab === 'vote';
        const configCardEl = document.getElementById('configCard');
        if (configCardEl) configCardEl.style.display = !isVote ? 'block' : 'none';
        const autoVoteCard = document.getElementById('autoVoteCard');
        if (autoVoteCard) {
            autoVoteCard.classList.remove('is-running-compact', 'is-config-collapsed');
            autoVoteCard.style.display = isVote ? 'block' : 'none';
        }
        const bypassCommentCard = document.getElementById('bypassCommentCard');
        if (bypassCommentCard) bypassCommentCard.style.display = !isVote ? 'flex' : 'none';
        const startBtnEl = document.getElementById('startBtn');
        if (startBtnEl) startBtnEl.style.display = !isVote ? 'flex' : 'none';
        const dailyQuizBtnEl = document.getElementById('dailyQuizBtn');
        if (dailyQuizBtnEl) dailyQuizBtnEl.style.display = !isVote ? 'flex' : 'none';
        const manualGeoBtnEl = document.getElementById('manualGeometryDrawBtn');
        if (manualGeoBtnEl) manualGeoBtnEl.style.display = !isVote ? 'flex' : 'none';

        syncAutoVoteUIState();

        const effRole = getEffectiveExtRole();
        const consoleMode = effRole === 'admin' ? 'admin' : ((effRole === 'contributor' || effRole === 'ctv') ? 'ctv' : 'none');
        syncDevConsolePresentation(consoleMode, data?.showDevConsole !== false);
        const isRealAdmin = Boolean(extUser && (extUser.email === EXT_ADMIN_EMAIL || extUser.realRole === 'admin' || extUser.role === 'admin'));
        const roleSwitcher = document.getElementById('extRoleTestSwitcher');
        if (roleSwitcher) roleSwitcher.style.display = isRealAdmin ? 'flex' : 'none';
    });

    const st = document.getElementById('statusText');
    if (st) st.textContent = 'Sẵn sàng • Chờ khởi động';
    const dot = document.getElementById('statusDot');
    if (dot) dot.classList.add('offline');
}

// === NETWORK LAYER: HOIDAP247 API & STRICT RESPONSE CLASSIFIER ===
export function _buildVoteHeaders(token = '') {
    const headers = {
        'accept': 'application/json, text/plain, */*',
        'accept-language': 'vi,en-US;q=0.9,en;q=0.8',
        'content-type': 'application/json',
        'x-api-version': '0'
    };
    if (token) {
        headers['token'] = token;
    }
    return headers;
}
export const _buildFakeHeaders = _buildVoteHeaders;

async function postHoidapJson(path, bodyObj, token = '', { signal = null, timeoutMs = 12000, tabId = null, allowTabFallback = false } = {}) {
    const url = `${HOIDAP_API_BASE}${path}`;
    const headers = _buildVoteHeaders(token);
    const serialized = JSON.stringify(bodyObj);

    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    if (signal) {
        if (signal.aborted) throw createStoppedError();
        signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers,
            referrer: 'https://hoidap247.com/',
            body: serialized,
            mode: 'cors',
            credentials: 'omit',
            cache: 'no-store',
            signal: controller.signal
        });
        const json = await res.json().catch(() => null);
        return { httpStatus: res.status, ok: res.ok, json };
    } catch (fetchErr) {
        if (signal?.aborted) throw createStoppedError();
        if (allowTabFallback && typeof tabId === 'number' && tabId > 0) {
            const tabRes = await chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                func: async (apiUrl, reqHeaders, reqBody) => {
                    try {
                        const r = await fetch(apiUrl, {
                            method: 'POST',
                            headers: reqHeaders,
                            body: reqBody,
                            credentials: 'omit',
                            cache: 'no-store'
                        });
                        const j = await r.json().catch(() => null);
                        return { httpStatus: r.status, ok: r.ok, json: j };
                    } catch (e) {
                        return { httpStatus: 0, ok: false, json: null, netErr: e.message };
                    }
                },
                args: [url, headers, serialized]
            }).catch(() => null);
            const fallbackResult = tabRes?.[0]?.result;
            if (fallbackResult) return fallbackResult;
        }
        return { httpStatus: 0, ok: false, json: null, netErr: fetchErr?.message || 'Network Error' };
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onParentAbort);
    }
}

async function prewarmHoidapConnection(targetUserId, token = '', signal = null) {
    if (!targetUserId) return;
    await postHoidapJson('/user/wInfo', { user_id: String(targetUserId) }, token, {
        signal,
        timeoutMs: 3500,
        allowTabFallback: false
    }).catch(() => null);
}

/**
 * Đánh giá nghiêm ngặt phản hồi từ Hoidap247:
 * Chỉ công nhận thành công khi HTTP 2xx VÀ Number(json.status) === 1 VÀ message không báo lỗi.
 */
export function classifyHoidapResponse(httpStatus, json) {
    const rawMsg = String(json?.message || json?.msg || json?.error || '').trim();
    const norm = rawMsg.toLowerCase();

    // 1. Tài khoản bị khóa / hạn chế / hết phiên / tự vote chính mình -> DỪNG KHẨN CẤP & GIỮ NGUYÊN HÀNG ĐỢI
    if (httpStatus === 401 || httpStatus === 403) {
        return {
            kind: 'FATAL_ACCOUNT',
            reason: rawMsg || 'Phiên đăng nhập Hoidap247 đã hết hạn hoặc tài khoản bị hạn chế quyền.'
        };
    }

    if (
        /bị khóa|tạm khóa|bi khoa|tam khoa|khóa tài khoản|khoa tai khoan|banned|blocked|cấm|hạn chế quyền|không có quyền|khong co quyen/i.test(norm)
        || /vui lòng đăng nhập|chưa đăng nhập|phiên đăng nhập|hết hạn|token không hợp lệ|token het han|unauthorized|invalid token/i.test(norm)
        || /chính mình|chinh minh|câu trả lời của bạn|cau tra loi cua ban|bài của mình|tự bình chọn|tự cảm ơn/i.test(norm)
    ) {
        return {
            kind: 'FATAL_ACCOUNT',
            reason: rawMsg || 'Tài khoản Hoidap247 hiện không thể thực hiện thao tác này.'
        };
    }

    // 2. Thành công thực tế: BẮT BUỘC Number(json.status) === 1
    if (
        httpStatus >= 200
        && httpStatus < 300
        && json
        && Number(json.status) === 1
        && !/quá nhanh|qua nhanh|thử lại sau|thu lai sau|bị khóa|lỗi hệ thống/i.test(norm)
    ) {
        return { kind: 'SUCCESS', reason: '' };
    }

    // 3. Đã vote / đã tim từ trước
    if (/đã bình chọn|da binh chon|đã đánh giá|da danh gia|đã vote|da vote|đã cảm ơn|da cam on|đã thích|bạn đã chọn/i.test(norm)) {
        return { kind: 'ALREADY_DONE', reason: rawMsg };
    }

    // 4. Câu trả lời không tồn tại hoặc đã bị xóa
    if (httpStatus === 404 || /không tồn tại|khong ton tai|đã xóa|da xoa|không tìm thấy|not found/i.test(norm)) {
        return { kind: 'NOT_FOUND', reason: rawMsg };
    }

    // 5. Giới hạn tốc độ ("Bạn đang thao tác quá nhanh, vui lòng thử lại sau"...)
    if (
        httpStatus === 429
        || /quá nhanh|qua nhanh|thử lại sau|thu lai sau|vui lòng đợi|vui long doi|chờ|giới hạn|gioi han|spam|too many|rate/i.test(norm)
    ) {
        return { kind: 'RATE_LIMITED', reason: rawMsg || 'Tạm chạm ngưỡng tốc độ' };
    }

    // 6. Các lỗi mạng / máy chủ tạm thời khác
    return {
        kind: 'RETRYABLE_ERROR',
        reason: rawMsg || (httpStatus ? `Mã phản hồi ${httpStatus}` : 'Kết nối gián đoạn')
    };
}

// === ACTIVE TAB & AUTH EXTRACTION ===
async function findBestHoidapTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return null;
    const activeCur = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (activeCur?.[0]?.url?.includes('hoidap247.com')) return activeCur[0];

    const activeLast = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    if (activeLast?.[0]?.url?.includes('hoidap247.com')) return activeLast[0];

    const allHd = await chrome.tabs.query({ url: ['*://*.hoidap247.com/*', '*://hoidap247.com/*'] }).catch(() => []);
    if (allHd?.length > 0) {
        return allHd.find(t => t.active) || allHd[0];
    }
    return activeCur?.[0] || activeLast?.[0] || null;
}

export async function getHoidap247AuthInfo(tabId) {
    if (!tabId) return { token: '', currentUserId: '', username: '' };
    try {
        const results = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: () => {
                let token = '';
                let currentUserId = '';
                let username = '';

                try {
                    token = window.__HD247_AUTH_TOKEN__ || sessionStorage.getItem('__HD247_AUTH_TOKEN__') || '';
                } catch (_) { }

                try {
                    const rawUser = localStorage.getItem('user');
                    if (rawUser) {
                        const userObj = JSON.parse(rawUser);
                        const nested = userObj?.user || userObj;
                        if (!token) {
                            token = userObj?.token || userObj?.accessToken || nested?.token || nested?.accessToken || '';
                        }
                        currentUserId = String(nested?.id || nested?.user_id || userObj?.id || userObj?.user_id || '');
                        username = String(nested?.username || nested?.user_name || userObj?.username || '');
                    }
                } catch (_) { }

                if (!token) {
                    try {
                        token = localStorage.getItem('token') || localStorage.getItem('access_token') || '';
                    } catch (_) { }
                }

                if (!token) {
                    try {
                        const m = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
                        if (m) token = decodeURIComponent(m[1]);
                    } catch (_) { }
                }

                // Bóc user_id từ JWT payload nếu chưa đọc được từ localStorage
                if (token && !currentUserId && token.split('.').length === 3) {
                    try {
                        const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
                        const payload = JSON.parse(atob(b64));
                        currentUserId = String(payload?.id || payload?.user_id || payload?.sub || '');
                    } catch (_) { }
                }

                // Fallback đọc link trang cá nhân của user đang đăng nhập trên thanh header
                if (!currentUserId) {
                    try {
                        const selfLink = document.querySelector('header a[href*="/thong-tin-ca-nhan/"], .header a[href*="/thong-tin-ca-nhan/"], .user-general a[href*="/thong-tin-ca-nhan/"]');
                        const m = selfLink?.getAttribute('href')?.match(/thong-tin-ca-nhan\/(\d+)/i);
                        if (m) currentUserId = m[1];
                    } catch (_) { }
                }

                return {
                    token: String(token || '').replace(/^Bearer\s+/i, '').trim(),
                    currentUserId: String(currentUserId || '').trim(),
                    username: String(username || '').trim()
                };
            }
        });
        const info = results?.[0]?.result || { token: '', currentUserId: '', username: '' };
        if (info.username) {
            try { chrome.storage.local.set({ last_hd247_user: info.username }); } catch (_) { }
        }
        return info;
    } catch (_) {
        return { token: '', currentUserId: '', username: '' };
    }
}

// === TARGET PROFILE API (POST /user/wInfo) ===
export async function fetchTargetProfileInfo(targetUserId, token = '', tabId = null, signal = null) {
    const cleanId = parseTargetUserId(targetUserId);
    if (!cleanId) return null;

    const resp = await postHoidapJson('/user/wInfo', { user_id: String(cleanId) }, token, {
        signal,
        timeoutMs: 8500,
        tabId,
        allowTabFallback: true
    });

    if (!resp.json || (Number(resp.json.status) !== 1 && !resp.json.data)) {
        return null;
    }

    const raw = resp.json?.data?.user || resp.json?.data?.info || resp.json?.data || {};
    const displayName = String(
        raw.full_name || raw.fullname || raw.name || raw.username || raw.user_name || `Thành viên #${cleanId}`
    ).trim();
    const username = String(raw.username || raw.user_name || '').trim();
    const avatar = raw.avatar || raw.avatar_url || raw.image || '';
    const totalThanks = Math.max(0, Number(
        raw.total_thank ?? raw.thank_count ?? raw.num_thank ?? raw.thanks ?? raw.thank ?? 0
    ) || 0);
    const totalVote5 = Math.max(0, Number(
        raw.total_vote_5 ?? raw.vote_5 ?? raw.five_star ?? raw.total_five_star ?? raw.total_star_5 ?? raw.star_5 ?? 0
    ) || 0);
    const totalAnswers = Math.max(0, Number(
        raw.total_answer ?? raw.totalSupportUser ?? raw.total_support_user ?? raw.answer_count ?? raw.num_answer ?? raw.helped_count ?? 0
    ) || 0);
    const rankTitle = String(raw.rank_name || raw.level_name || raw.title || '').trim();

    return {
        userId: cleanId,
        displayName,
        username,
        avatar,
        totalThanks,
        totalVote5,
        totalAnswers,
        rankTitle
    };
}

async function refreshTargetProfilePreview(rawTargetInput, showSpinner = true) {
    const cleanId = parseTargetUserId(rawTargetInput);
    const refreshBtn = document.getElementById('voteRefreshProfileBtn');
    if (!cleanId) {
        _activeTargetProfile = null;
        renderTargetProfileCard(null, null);
        return null;
    }

    if (showSpinner && refreshBtn) refreshBtn.classList.add('is-spinning');
    try {
        const tab = await findBestHoidapTab();
        const tabId = tab?.url?.includes('hoidap247.com') ? tab.id : null;
        let token = currentVoteToken;
        if (!token && tabId) {
            const auth = await getHoidap247AuthInfo(tabId);
            token = auth.token || '';
        }
        const profile = await fetchTargetProfileInfo(cleanId, token, tabId);
        if (profile) {
            _activeTargetProfile = profile;
            renderTargetProfileCard(profile, _baselineTargetProfile?.userId === cleanId ? _baselineTargetProfile : null);
            chrome.storage.local.set({ lastVoteTargetUserId: cleanId });
            return profile;
        } else {
            renderTargetProfileCard({
                userId: cleanId,
                displayName: `Thành viên #${cleanId}`,
                username: '',
                avatar: '',
                totalThanks: 0,
                totalVote5: 0,
                totalAnswers: 0,
                rankTitle: 'Chưa đọc được chi tiết hồ sơ'
            }, null);
            return null;
        }
    } finally {
        if (refreshBtn) refreshBtn.classList.remove('is-spinning');
    }
}

// === DIRECT ANSWER SCANNER (POST /answer/listA) ===
async function scanAnswersDirectApi({
    targetUserId,
    token,
    tabId,
    startPage = 1,
    maxQuestions = 0,
    doVote = true,
    doThank = true,
    signal,
    liveScanLine
}) {
    const queue = [];
    const seenIds = new Set();
    let page = Math.max(1, parseInt(startPage, 10) || 1);
    let skippedCount = 0;
    let totalRawFetched = 0;
    const hardPageCeiling = page + 600;

    while (page <= hardPageCeiling) {
        assertVoteActive(signal);
        if (liveScanLine) {
            liveScanLine.update('active', `Đang quét danh sách câu trả lời (trang ${page}, đã gom ${queue.length} câu)...`);
        }
        updateVoteStatsUI(`Đang quét trang ${page} (${queue.length} câu)...`);

        const resp = await postHoidapJson('/answer/listA', {
            current_page: page,
            user_id: String(targetUserId)
        }, token, {
            signal,
            timeoutMs: 12000,
            tabId,
            allowTabFallback: true
        });

        if (resp.httpStatus === 401 || resp.httpStatus === 403) {
            const cls = classifyHoidapResponse(resp.httpStatus, resp.json);
            throw new FatalHoidapAccountError(cls.reason);
        }

        if (!resp.json) {
            // Thử lại 1 lần nếu mạng chập chờn ở đúng trang này
            await waitUnthrottled(600, signal);
            const retryResp = await postHoidapJson('/answer/listA', {
                current_page: page,
                user_id: String(targetUserId)
            }, token, {
                signal,
                timeoutMs: 12000,
                tabId,
                allowTabFallback: true
            });
            if (!retryResp.json) {
                throw new Error('Không thể đọc danh sách câu trả lời từ Hoidap247. Vui lòng kiểm tra mạng.');
            }
            resp.json = retryResp.json;
        }

        const rawList = Array.isArray(resp.json?.data)
            ? resp.json.data
            : (Array.isArray(resp.json?.data?.list) ? resp.json.data.list : []);

        if (rawList.length === 0) {
            break;
        }

        let unseenOnThisPage = 0;
        for (const row of rawList) {
            const ansId = String(row?.id || row?.answer_id || '').trim();
            if (!ansId || !/^\d+$/.test(ansId)) continue;
            if (seenIds.has(ansId)) continue;

            seenIds.add(ansId);
            unseenOnThisPage++;
            totalRawFetched++;

            const blStatus = voteBlacklist.get(ansId) || 'none';
            const needVote = Boolean(doVote && blStatus !== 'both' && blStatus !== 'star');
            const needThank = Boolean(doThank && blStatus !== 'both' && blStatus !== 'thank');

            if (!needVote && !needThank) {
                skippedCount++;
                continue;
            }

            queue.push({
                answerId: ansId,
                questionId: String(row?.question_id || ''),
                answerUserId: String(targetUserId),
                pageNumber: page,
                initialVotes: Math.max(0, Number(row?.total_vote ?? 0) || 0),
                initialStars: Math.max(0, Number(row?.total_star ?? 0) || 0),
                initialThanks: Math.max(0, Number(row?.total_thank ?? 0) || 0),
                needVote,
                needThank,
                voteDone: false,
                thankDone: false,
                voteAlreadyExisted: false,
                thankAlreadyExisted: false,
                creditCharged: false,
                dropped: false,
                transientErrors: 0,
                createdAt: String(row?.create_date || ''),
                snippet: cleanAnswerSnippet(row?.content || '')
            });

            if (maxQuestions > 0 && queue.length >= maxQuestions) {
                break;
            }
        }

        voteStats.scanned = totalRawFetched;
        voteStats.skipped = skippedCount;
        voteStats.pending = queue.length;
        updateVoteStatsUI();

        const pInput = document.getElementById('voteStartPage');
        if (pInput) pInput.value = String(page);

        if (maxQuestions > 0 && queue.length >= maxQuestions) {
            break;
        }

        // Chống lặp vô hạn nếu máy chủ trả trùng lại trang cuối cùng
        if (unseenOnThisPage === 0) {
            break;
        }

        page++;
        await waitUnthrottled(45, signal);
    }

    return { queue, totalRawFetched, skippedCount, lastPageScanned: page };
}

// === SINGLE VOTE & THANK CALLERS ===
export async function callVoteApi(token, answerId, userId, answerUserId, star, signal = null) {
    const resp = await postHoidapJson('/action/vote', {
        answer_id: parseInt(answerId, 10),
        user_id: parseInt(userId, 10),
        star: parseInt(star, 10),
        answer_user_id: parseInt(answerUserId, 10),
        comment: ''
    }, token, { signal, timeoutMs: 12000 });
    return { ...resp, classification: classifyHoidapResponse(resp.httpStatus, resp.json) };
}

export async function callThankApi(token, answerId, userId, signal = null) {
    const resp = await postHoidapJson('/action/thank', {
        answer_id: parseInt(answerId, 10),
        user_id: parseInt(userId, 10)
    }, token, { signal, timeoutMs: 12000 });
    return { ...resp, classification: classifyHoidapResponse(resp.httpStatus, resp.json) };
}

// === CREDITS QUOTA PRE-FLIGHT & SELECTION MODAL ===
function openQuotaQuestionPickerModal(candidates, maxAffordable, usageBar) {
    return new Promise((resolve) => {
        const modal = document.getElementById('voteQuotaSelectModal');
        const subEl = document.getElementById('voteQuotaModalSub');
        const listEl = document.getElementById('voteQuotaListContainer');
        const searchEl = document.getElementById('voteQuotaSearchInput');
        const counterEl = document.getElementById('voteQuotaSelectedCounter');
        const btnNewest = document.getElementById('voteQuotaSelectNewestBtn');
        const btnOldest = document.getElementById('voteQuotaSelectOldestBtn');
        const btnClear = document.getElementById('voteQuotaClearSelectBtn');
        const btnCancel = document.getElementById('voteQuotaCancelBtn');
        const btnConfirm = document.getElementById('voteQuotaConfirmBtn');

        if (!modal || !listEl || !btnConfirm || !btnCancel) {
            resolve(candidates.slice(0, maxAffordable));
            return;
        }

        _quotaModalResolver = resolve;
        const cap = Math.max(1, Math.min(candidates.length, maxAffordable));
        const selectedIds = new Set(candidates.slice(0, cap).map(c => c.answerId));
        let filterKeyword = '';

        const pct = typeof usageBar?.percent === 'number' ? `${usageBar.percent} %` : 'hiện tại';
        if (subEl) {
            subEl.textContent = `Hạn mức hôm nay còn ${pct} — gửi được tối đa ${cap} / ${candidates.length} câu vừa quét. Hãy chọn các câu muốn gửi:`;
        }
        if (btnNewest) btnNewest.textContent = `✨ ${cap} câu mới nhất`;
        if (btnOldest) btnOldest.textContent = `📜 ${cap} câu cũ nhất`;
        if (searchEl) searchEl.value = '';

        const syncFooter = () => {
            const count = selectedIds.size;
            if (counterEl) {
                counterEl.textContent = `Đã chọn: ${count} / ${cap}`;
                counterEl.style.color = count > 0 ? 'var(--neon-green)' : 'var(--neon-yellow)';
            }
            btnConfirm.disabled = count === 0;
            btnConfirm.style.opacity = count === 0 ? '0.5' : '1';
            btnConfirm.textContent = `Xác nhận gửi (${count} câu)`;
        };

        const renderRows = () => {
            const kw = filterKeyword.trim().toLowerCase();
            listEl.innerHTML = '';
            const frag = document.createDocumentFragment();

            candidates.forEach((item, idx) => {
                if (kw) {
                    const hay = `${item.answerId} ${item.questionId} ${item.snippet}`.toLowerCase();
                    if (!hay.includes(kw)) return;
                }
                const checked = selectedIds.has(item.answerId);
                const row = document.createElement('label');
                row.className = `vote-quota-item${checked ? ' is-checked' : ''}`;

                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = checked;
                cb.addEventListener('change', () => {
                    if (cb.checked) {
                        if (selectedIds.size >= cap) {
                            cb.checked = false;
                            showToast(`Hạn mức hiện tại chỉ chọn tối đa ${cap} câu!`, 'warning', 2200);
                            return;
                        }
                        selectedIds.add(item.answerId);
                        row.classList.add('is-checked');
                    } else {
                        selectedIds.delete(item.answerId);
                        row.classList.remove('is-checked');
                    }
                    syncFooter();
                });

                const dateShort = item.createdAt
                    ? String(item.createdAt).slice(0, 10)
                    : `Câu #${idx + 1}`;
                const body = document.createElement('div');
                body.className = 'vote-quota-item-body';
                body.innerHTML = `
                    <div class="vote-quota-item-meta">
                        <span>ID #${escapeHtml(item.answerId)}</span>
                        <span>${escapeHtml(dateShort)}</span>
                    </div>
                    <div class="vote-quota-item-text">${escapeHtml(item.snippet)}</div>
                `;

                row.appendChild(cb);
                row.appendChild(body);
                frag.appendChild(row);
            });

            if (!frag.childNodes.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'text-align:center;font-size:11px;color:var(--text-muted);padding:18px 8px;';
                empty.textContent = 'Không có câu trả lời nào khớp từ khóa.';
                frag.appendChild(empty);
            }

            listEl.appendChild(frag);
            syncFooter();
        };

        const closeAndResolve = (result) => {
            modal.style.display = 'none';
            _quotaModalResolver = null;
            resolve(result);
        };

        if (btnNewest) {
            btnNewest.onclick = () => {
                selectedIds.clear();
                candidates.slice(0, cap).forEach(c => selectedIds.add(c.answerId));
                renderRows();
            };
        }
        if (btnOldest) {
            btnOldest.onclick = () => {
                selectedIds.clear();
                candidates.slice(-cap).forEach(c => selectedIds.add(c.answerId));
                renderRows();
            };
        }
        if (btnClear) {
            btnClear.onclick = () => {
                selectedIds.clear();
                renderRows();
            };
        }
        if (searchEl) {
            searchEl.oninput = () => {
                filterKeyword = searchEl.value || '';
                renderRows();
            };
        }
        btnCancel.onclick = () => closeAndResolve(null);
        btnConfirm.onclick = () => {
            if (selectedIds.size === 0) return;
            const chosen = candidates.filter(c => selectedIds.has(c.answerId)).slice(0, cap);
            closeAndResolve(chosen);
        };

        renderRows();
        modal.style.display = 'flex';
    });
}

async function preflightCheckAndFilterByQuota(itemsToProcess, signal) {
    const unchargedItems = itemsToProcess.filter(
        it => !it.dropped && !isQuestionFullyCompleted(it) && !it.creditCharged
    );
    if (unchargedItems.length === 0) {
        return itemsToProcess;
    }

    let hd247User = '';
    try {
        const stored = await chrome.storage.local.get(['last_hd247_user']);
        hd247User = stored?.last_hd247_user || '';
    } catch (_) { }

    await ensureFreshExtToken();
    assertVoteActive(signal);

    const headers = { 'Content-Type': 'application/json' };
    if (extUser?.idToken) headers['Authorization'] = `Bearer ${extUser.idToken}`;

    const votesCount = unchargedItems.filter(i => i.needVote && !i.voteDone).length;
    const thanksCount = unchargedItems.filter(i => i.needThank && !i.thankDone).length;

    const checkRes = await fetch(`${BACKEND_SERVER_URL}/api/v2/votes/record-usage`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            questionsCount: unchargedItems.length,
            votesCount,
            thanksCount,
            dryRun: true,
            hoidap247User: hd247User
        }),
        signal
    });

    if (checkRes.ok) {
        const checkData = await checkRes.json().catch(() => ({}));
        if (checkData.usageBar) applyUsageBarFromServer(checkData.usageBar);
        logTerminal('done', `Đã xác nhận hạn mức hợp lệ cho ${unchargedItems.length} câu hỏi.`);
        return itemsToProcess;
    }

    const errData = await checkRes.json().catch(() => ({}));
    if (errData.usageBar) applyUsageBarFromServer(errData.usageBar);

    if (checkRes.status === 429) {
        const maxAffordable = Math.max(0, parseInt(errData.maxAffordableQuestions, 10) || 0);

        if (maxAffordable <= 0) {
            if (errData.sharedQuota || errData.switchedAccount) {
                await showSharedQuotaModal({
                    isExceeded: true,
                    remainingPoints: 0,
                    percent: 0
                });
            } else {
                await showAlert(
                    'Hạn mức sử dụng hôm nay đã hết (0 %). Hàng đợi câu hỏi đã được giữ nguyên để bạn tiếp tục sau khi nâng cấp gói PRO.',
                    'warning'
                );
            }
            const quotaErr = new Error('Hạn mức hôm nay đã hết (0 %).');
            quotaErr.isQuotaHandled = true;
            throw quotaErr;
        }

        // Cho phép người dùng chọn cụ thể các câu muốn gửi trong phạm vi hạn mức hiện có
        logTerminal('warn', `Số câu quét (${unchargedItems.length}) vượt hạn mức còn lại (tối đa ${maxAffordable} câu). Đang chờ chọn câu...`);
        const chosenUncharged = await openQuotaQuestionPickerModal(unchargedItems, maxAffordable, errData.usageBar);
        assertVoteActive(signal);

        if (!chosenUncharged || chosenUncharged.length === 0) {
            const cancelErr = new Error('Đã hủy chọn câu hỏi theo hạn mức.');
            cancelErr.isQuotaHandled = true;
            throw cancelErr;
        }

        const alreadyChargedItems = itemsToProcess.filter(
            it => !it.dropped && !isQuestionFullyCompleted(it) && it.creditCharged
        );
        const finalBatch = [...alreadyChargedItems, ...chosenUncharged];
        logTerminal('done', `Đã chọn ${chosenUncharged.length} câu hỏi ưu tiên trong hạn mức để gửi.`);
        return finalBatch;
    }

    throw new Error(errData.error || 'Không thể kiểm tra hạn mức lúc này. Vui lòng thử lại.');
}

async function settleWaveCredits(newlyChargedQuestionsCount, newlyVotes, newlyThanks) {
    if (newlyChargedQuestionsCount <= 0) return;
    let hd247User = '';
    try {
        const stored = await chrome.storage.local.get(['last_hd247_user']);
        hd247User = stored?.last_hd247_user || '';
    } catch (_) { }

    try {
        await ensureFreshExtToken();
        const headers = { 'Content-Type': 'application/json' };
        if (extUser?.idToken) headers['Authorization'] = `Bearer ${extUser.idToken}`;
        const deductRes = await fetch(`${BACKEND_SERVER_URL}/api/v2/votes/record-usage`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                questionsCount: newlyChargedQuestionsCount,
                votesCount: newlyVotes,
                thanksCount: newlyThanks,
                dryRun: false,
                hoidap247User: hd247User
            })
        });
        if (deductRes.ok) {
            const deductData = await deductRes.json().catch(() => ({}));
            if (deductData.usageBar) applyUsageBarFromServer(deductData.usageBar);
        }
    } catch (_) { }
}

// === BLACKLIST STATUS MERGER ===
function markActionInBlacklist(answerId, actionType) {
    const key = String(answerId);
    const prev = voteBlacklist.get(key);
    if (actionType === 'vote') {
        voteBlacklist.set(key, (prev === 'thank' || prev === 'both') ? 'both' : 'star');
    } else if (actionType === 'thank') {
        voteBlacklist.set(key, (prev === 'star' || prev === 'both') ? 'both' : 'thank');
    }
}

function rollbackActionInBlacklist(answerId, actionType) {
    const key = String(answerId);
    const prev = voteBlacklist.get(key);
    if (!prev) return;
    if (actionType === 'vote') {
        if (prev === 'both') voteBlacklist.set(key, 'thank');
        else if (prev === 'star') voteBlacklist.delete(key);
    } else if (actionType === 'thank') {
        if (prev === 'both') voteBlacklist.set(key, 'star');
        else if (prev === 'thank') voteBlacklist.delete(key);
    }
}

function updateAdminDebugPanel(voterId, targetId, token, lastRespText) {
    const isAdmin = Boolean(extUser && (extUser.email === EXT_ADMIN_EMAIL || extUser.role === 'admin' || extUser.role === 'superadmin'));
    if (!isAdmin) return;
    const vEl = document.getElementById('debugVoterId');
    const rEl = document.getElementById('debugRecipientId');
    const tEl = document.getElementById('debugToken');
    const lEl = document.getElementById('debugLastResp');
    const hEl = document.getElementById('debugHeaders');
    if (vEl) vEl.textContent = voterId || '-';
    if (rEl) rEl.textContent = targetId || '-';
    if (tEl) tEl.textContent = token ? `${token.slice(0, 14)}...${token.slice(-6)}` : '-';
    if (lEl && lastRespText) lEl.textContent = lastRespText;
    if (hEl) hEl.textContent = 'accept, content-type, token, x-api-version: 0';
}

// === GROUND-TRUTH RECONCILIATION (ĐỐI SOÁT 2 TẦNG USER/WINFO + ANSWER/LISTA) ===
async function reconcileWithHoidapServer({
    activeBatch,
    targetUserId,
    token,
    tabId,
    starCount,
    sessionNewVotes,
    sessionNewThanks,
    signal
}) {
    await waitUnthrottled(1100, signal);
    const latestProfile = await fetchTargetProfileInfo(targetUserId, token, tabId, signal);
    if (latestProfile) {
        _activeTargetProfile = latestProfile;
        renderTargetProfileCard(latestProfile, _baselineTargetProfile);
    }

    // Kiểm tra nhanh qua user/wInfo nếu vote 5★
    const canTrustProfileFastPath = Boolean(
        latestProfile
        && _baselineTargetProfile
        && Number(starCount) === 5
    );

    if (canTrustProfileFastPath) {
        const deltaVote5 = latestProfile.totalVote5 - _baselineTargetProfile.totalVote5;
        const deltaThank = latestProfile.totalThanks - _baselineTargetProfile.totalThanks;
        const voteMatched = sessionNewVotes <= 0 || deltaVote5 >= sessionNewVotes;
        const thankMatched = sessionNewThanks <= 0 || deltaThank >= sessionNewThanks;
        if (voteMatched && thankMatched) {
            return { missingCount: 0, latestProfile };
        }
    }

    // Đối soát chi tiết từng câu qua answer/listA trên đúng các trang có mặt trong lô gửi
    const pagesToVerify = [...new Set(
        activeBatch
            .filter(it => !it.dropped && (!it.voteAlreadyExisted || !it.thankAlreadyExisted))
            .map(it => Math.max(1, Number(it.pageNumber) || 1))
    )].slice(0, 45);

    if (pagesToVerify.length === 0) {
        return { missingCount: 0, latestProfile };
    }

    const liveMap = new Map();
    for (const p of pagesToVerify) {
        assertVoteActive(signal);
        const resp = await postHoidapJson('/answer/listA', {
            current_page: p,
            user_id: String(targetUserId)
        }, token, { signal, timeoutMs: 10000, tabId, allowTabFallback: true });

        const rows = Array.isArray(resp.json?.data) ? resp.json.data : [];
        for (const r of rows) {
            const id = String(r?.id || r?.answer_id || '').trim();
            if (!id) continue;
            liveMap.set(id, {
                totalVote: Math.max(0, Number(r?.total_vote ?? 0) || 0),
                totalThank: Math.max(0, Number(r?.total_thank ?? 0) || 0)
            });
        }
        await waitUnthrottled(40, signal);
    }

    let missingCount = 0;
    for (const item of activeBatch) {
        if (!item || item.dropped) continue;
        const live = liveMap.get(item.answerId);
        if (!live) continue;

        let itemReopened = false;
        if (item.needVote && item.voteDone && !item.voteAlreadyExisted && live.totalVote <= item.initialVotes) {
            item.voteDone = false;
            voteStats.voted = Math.max(0, voteStats.voted - 1);
            rollbackActionInBlacklist(item.answerId, 'vote');
            itemReopened = true;
        }
        if (item.needThank && item.thankDone && !item.thankAlreadyExisted && live.totalThank <= item.initialThanks) {
            item.thankDone = false;
            voteStats.thanked = Math.max(0, voteStats.thanked - 1);
            rollbackActionInBlacklist(item.answerId, 'thank');
            itemReopened = true;
        }
        if (itemReopened) {
            missingCount++;
        }
    }

    return { missingCount, latestProfile };
}

// === CORE UNIFIED ZERO-LOSS WAVE ENGINE ===
async function runUnifiedWaveEngine({
    activeBatch,
    token,
    voterId,
    targetUserId,
    starCount,
    tabId,
    signal
}) {
    let voteBurstSize = 28;
    let thankBurstSize = 24;
    let nextVoteReadyAt = 0;
    let nextThankReadyAt = 0;
    let thankLockStage = 0; // 0 = mở, 1+ = chế độ thăm dò Canary đơn lẻ chống làm trôi khóa
    let voteErrorStreak = 0;
    let thankErrorStreak = 0;
    let sessionNewVotes = 0;
    let sessionNewThanks = 0;
    let avgVotePerCycle = 24;
    let avgThankPerCycle = 22;

    const totalBatchTarget = activeBatch.filter(it => !it.dropped).length;
    voteStats.totalTarget = totalBatchTarget;

    const refreshCompletedCounters = () => {
        let completed = 0;
        let pending = 0;
        for (const it of activeBatch) {
            if (!it || it.dropped) continue;
            if (isQuestionFullyCompleted(it)) completed++;
            else pending++;
        }
        voteStats.done = completed;
        voteStats.pending = pendingQueueGlobal.filter(it => !isQuestionFullyCompleted(it) && !it.dropped).length;
    };

    const estimateRemainingSeconds = () => {
        const now = Date.now();
        const remVotes = activeBatch.filter(it => !it.dropped && it.needVote && !it.voteDone).length;
        const remThanks = activeBatch.filter(it => !it.dropped && it.needThank && !it.thankDone).length;
        if (remVotes === 0 && remThanks === 0) return 0;

        const voteWaitNow = remVotes > 0 ? Math.max(0, (nextVoteReadyAt - now) / 1000) : 0;
        const voteFutureCycles = remVotes > 0 ? Math.max(0, Math.ceil(remVotes / Math.max(6, avgVotePerCycle)) - 1) : 0;
        const voteEta = remVotes > 0 ? (voteWaitNow + voteFutureCycles * 32.5 + 2.5) : 0;

        const thankWaitNow = remThanks > 0 ? Math.max(0, (nextThankReadyAt - now) / 1000) : 0;
        const thankFutureCycles = remThanks > 0 ? Math.max(0, Math.ceil(remThanks / Math.max(6, avgThankPerCycle)) - 1) : 0;
        const thankCycleDur = thankLockStage > 0 ? 33 : 16;
        const thankEta = remThanks > 0 ? (thankWaitNow + thankFutureCycles * thankCycleDur + 2) : 0;

        return Math.max(2, Math.round(Math.max(voteEta, thankEta)));
    };

    const livePacingLine = createUpdatableTerminalLine('active', 'Đang điều phối gửi tương tác tự động...');

    const runWaveLoopPass = async (isHealPass = false) => {
        if (isHealPass) {
            voteBurstSize = 16;
            thankBurstSize = 16;
        }

        while (true) {
            assertVoteActive(signal);
            const pendingVotes = activeBatch.filter(it => !it.dropped && it.needVote && !it.voteDone);
            const pendingThanks = activeBatch.filter(it => !it.dropped && it.needThank && !it.thankDone);

            if (pendingVotes.length === 0 && pendingThanks.length === 0) {
                break;
            }

            let waveNewlyChargedQuestions = 0;
            let waveAcceptedVotes = 0;
            let waveAcceptedThanks = 0;
            let didWorkThisTick = false;

            // --- CHẶNG 1: VOTE 5★ ĐỒNG THỜI THUẦN KHIẾT ---
            if (pendingVotes.length > 0 && Date.now() >= nextVoteReadyAt) {
                didWorkThisTick = true;
                const voteSlice = pendingVotes.slice(0, voteBurstSize);
                livePacingLine.update('active', `Đang gửi đánh giá sao (${voteStats.done}/${totalBatchTarget} câu hoàn tất)...`);
                updateVoteStatsUI('Đang gửi đánh giá sao...');

                await prewarmHoidapConnection(targetUserId, token, signal);
                assertVoteActive(signal);

                const votePromises = voteSlice.map(item =>
                    callVoteApi(token, item.answerId, voterId, item.answerUserId, starCount, signal)
                        .then(res => ({ item, res }))
                );
                const voteOutcomes = await Promise.all(votePromises);
                const settledAt = Date.now();

                let fatalReason = '';
                let rateLimitedInWave = 0;
                let netErrInWave = 0;

                for (const { item, res } of voteOutcomes) {
                    const cls = res.classification;
                    if (cls.kind === 'FATAL_ACCOUNT') {
                        fatalReason = cls.reason;
                        break;
                    }
                    if (cls.kind === 'SUCCESS') {
                        item.voteDone = true;
                        item.transientErrors = 0;
                        voteStats.voted++;
                        waveAcceptedVotes++;
                        sessionNewVotes++;
                        markActionInBlacklist(item.answerId, 'vote');
                        if (!item.creditCharged) {
                            item.creditCharged = true;
                            waveNewlyChargedQuestions++;
                        }
                    } else if (cls.kind === 'ALREADY_DONE') {
                        item.voteDone = true;
                        item.voteAlreadyExisted = true;
                        markActionInBlacklist(item.answerId, 'vote');
                    } else if (cls.kind === 'NOT_FOUND') {
                        item.dropped = true;
                    } else if (cls.kind === 'RATE_LIMITED') {
                        rateLimitedInWave++;
                    } else {
                        netErrInWave++;
                        item.transientErrors = (item.transientErrors || 0) + 1;
                        if (item.transientErrors >= 6) {
                            item.dropped = true;
                        }
                    }
                }

                if (fatalReason) {
                    persistPendingQueueSnapshot();
                    saveVoteBlacklist();
                    throw new FatalHoidapAccountError(fatalReason);
                }

                const stillVotesLeft = activeBatch.some(it => !it.dropped && it.needVote && !it.voteDone);
                if (waveAcceptedVotes > 0) {
                    voteErrorStreak = 0;
                    avgVotePerCycle = Math.round(avgVotePerCycle * 0.45 + waveAcceptedVotes * 0.55);
                    if (!isHealPass) {
                        if (waveAcceptedVotes >= Math.floor(voteSlice.length * 0.85)) {
                            voteBurstSize = Math.min(38, voteBurstSize + 5);
                        } else if (waveAcceptedVotes < Math.floor(voteSlice.length * 0.45)) {
                            voteBurstSize = Math.max(20, Math.min(30, waveAcceptedVotes + 8));
                        }
                    }
                    if (stillVotesLeft) {
                        nextVoteReadyAt = settledAt + 31250 + Math.floor(Math.random() * 350);
                    }
                } else if (stillVotesLeft) {
                    if (netErrInWave > 0 && rateLimitedInWave === 0) {
                        voteErrorStreak++;
                        if (voteErrorStreak >= 5) {
                            throw new Error('Kết nối tới Hoidap247 liên tục gián đoạn. Hàng đợi đã được lưu để thử lại sau.');
                        }
                    }
                    nextVoteReadyAt = settledAt + (rateLimitedInWave > 0 ? 31400 : 8000);
                }
            }

            // --- CHẶNG 2: BẮN TIM ❤️ XEN KẼ + MỞ KHÓA CANARY ĐƠN LẺ CHỐNG KẸT ---
            const freshPendingThanks = activeBatch.filter(it => !it.dropped && it.needThank && !it.thankDone);
            const freshPendingVotes = activeBatch.filter(it => !it.dropped && it.needVote && !it.voteDone);
            const msUntilNextVote = freshPendingVotes.length > 0 ? (nextVoteReadyAt - Date.now()) : Infinity;

            if (freshPendingThanks.length > 0 && Date.now() >= nextThankReadyAt && msUntilNextVote >= 2200) {
                didWorkThisTick = true;
                livePacingLine.update('active', `Đang gửi lượt cảm ơn (${voteStats.done}/${totalBatchTarget} câu hoàn tất)...`);
                updateVoteStatsUI('Đang gửi lượt cảm ơn...');

                let thankBatchToFire = [];
                let canaryOpenedGate = true;

                // Nếu chặng trước chạm giới hạn tốc độ -> Chỉ gửi ĐÚNG 1 câu Canary thăm dò để không làm trôi bộ đếm khóa của máy chủ
                if (thankLockStage > 0) {
                    const canaryItem = freshPendingThanks[0];
                    const canaryRes = await callThankApi(token, canaryItem.answerId, voterId, signal);
                    const cCls = canaryRes.classification;

                    if (cCls.kind === 'FATAL_ACCOUNT') {
                        persistPendingQueueSnapshot();
                        saveVoteBlacklist();
                        throw new FatalHoidapAccountError(cCls.reason);
                    }
                    if (cCls.kind === 'RATE_LIMITED') {
                        canaryOpenedGate = false;
                        thankLockStage = Math.min(3, thankLockStage + 1);
                        nextThankReadyAt = Date.now() + (thankLockStage === 2 ? 33000 : 62000) + Math.floor(Math.random() * 400);
                    } else {
                        if (cCls.kind === 'SUCCESS') {
                            canaryItem.thankDone = true;
                            canaryItem.transientErrors = 0;
                            voteStats.thanked++;
                            waveAcceptedThanks++;
                            sessionNewThanks++;
                            markActionInBlacklist(canaryItem.answerId, 'thank');
                            if (!canaryItem.creditCharged) {
                                canaryItem.creditCharged = true;
                                waveNewlyChargedQuestions++;
                            }
                        } else if (cCls.kind === 'ALREADY_DONE') {
                            canaryItem.thankDone = true;
                            canaryItem.thankAlreadyExisted = true;
                            markActionInBlacklist(canaryItem.answerId, 'thank');
                        } else if (cCls.kind === 'NOT_FOUND') {
                            canaryItem.dropped = true;
                        }
                        thankLockStage = 0;
                        thankBatchToFire = freshPendingThanks.slice(1, thankBurstSize);
                    }
                } else {
                    thankBatchToFire = freshPendingThanks.slice(0, thankBurstSize);
                }

                if (canaryOpenedGate && thankBatchToFire.length > 0) {
                    const thankPromises = thankBatchToFire.map(item =>
                        callThankApi(token, item.answerId, voterId, signal)
                            .then(res => ({ item, res }))
                    );
                    const thankOutcomes = await Promise.all(thankPromises);
                    const thankSettledAt = Date.now();

                    let fatalReason = '';
                    let rateLimitedThanks = 0;
                    let netErrThanks = 0;

                    for (const { item, res } of thankOutcomes) {
                        const cls = res.classification;
                        if (cls.kind === 'FATAL_ACCOUNT') {
                            fatalReason = cls.reason;
                            break;
                        }
                        if (cls.kind === 'SUCCESS') {
                            item.thankDone = true;
                            item.transientErrors = 0;
                            voteStats.thanked++;
                            waveAcceptedThanks++;
                            sessionNewThanks++;
                            markActionInBlacklist(item.answerId, 'thank');
                            if (!item.creditCharged) {
                                item.creditCharged = true;
                                waveNewlyChargedQuestions++;
                            }
                        } else if (cls.kind === 'ALREADY_DONE') {
                            item.thankDone = true;
                            item.thankAlreadyExisted = true;
                            markActionInBlacklist(item.answerId, 'thank');
                        } else if (cls.kind === 'NOT_FOUND') {
                            item.dropped = true;
                        } else if (cls.kind === 'RATE_LIMITED') {
                            rateLimitedThanks++;
                        } else {
                            netErrThanks++;
                            item.transientErrors = (item.transientErrors || 0) + 1;
                            if (item.transientErrors >= 6) {
                                item.dropped = true;
                            }
                        }
                    }

                    if (fatalReason) {
                        persistPendingQueueSnapshot();
                        saveVoteBlacklist();
                        throw new FatalHoidapAccountError(fatalReason);
                    }

                    const stillThanksLeft = activeBatch.some(it => !it.dropped && it.needThank && !it.thankDone);
                    if (waveAcceptedThanks > 0) {
                        thankErrorStreak = 0;
                        avgThankPerCycle = Math.round(avgThankPerCycle * 0.45 + waveAcceptedThanks * 0.55);
                    } else if (netErrThanks > 0 && rateLimitedThanks === 0) {
                        thankErrorStreak++;
                        if (thankErrorStreak >= 5) {
                            throw new Error('Kết nối gửi Cảm ơn gián đoạn nhiều lần. Hàng đợi đã được giữ nguyên.');
                        }
                    }

                    if (stillThanksLeft) {
                        if (rateLimitedThanks > 0 || waveAcceptedThanks === 0) {
                            thankLockStage = 1;
                            nextThankReadyAt = thankSettledAt + 32200 + Math.floor(Math.random() * 400);
                        } else {
                            thankLockStage = 0;
                            nextThankReadyAt = thankSettledAt + 1650;
                        }
                    }
                }
            }

            // --- CHỐT LƯU CHECKPOINT TỪNG CHẶNG (CREDITS + BLACKLIST + PROFILE LIVE) ---
            refreshCompletedCounters();
            updateEtaRemainingSeconds(estimateRemainingSeconds());
            updateVoteStatsUI();

            if (waveNewlyChargedQuestions > 0 || waveAcceptedVotes > 0 || waveAcceptedThanks > 0) {
                persistPendingQueueSnapshot();
                await Promise.all([
                    settleWaveCredits(waveNewlyChargedQuestions, waveAcceptedVotes, waveAcceptedThanks),
                    saveVoteBlacklistToServer(voterId, targetId),
                    fetchTargetProfileInfo(targetUserId, token, tabId, signal).then((prof) => {
                        if (prof) {
                            _activeTargetProfile = prof;
                            renderTargetProfileCard(prof, _baselineTargetProfile);
                        }
                    }).catch(() => { })
                ]);

                updateAdminDebugPanel(
                    voterId,
                    targetUserId,
                    token,
                    `+${waveAcceptedVotes} vote, +${waveAcceptedThanks} tim (${voteStats.done}/${totalBatchTarget} xong)`
                );
                logTerminal('done', `Đã ghi nhận tiến trình: hoàn tất ${voteStats.done}/${totalBatchTarget} câu.`);
            }

            // --- NHỊP NGHỈ THÔNG MINH KHÔNG THROTTLE ĐẾN MỐC TIẾP THEO ---
            const remV = activeBatch.some(it => !it.dropped && it.needVote && !it.voteDone);
            const remT = activeBatch.some(it => !it.dropped && it.needThank && !it.thankDone);
            if (!remV && !remT) break;

            const now = Date.now();
            const nextCandidates = [];
            if (remV) nextCandidates.push(Math.max(now, nextVoteReadyAt));
            if (remT) {
                const candidateT = Math.max(now, nextThankReadyAt);
                if (!remV || (nextVoteReadyAt - candidateT) >= 2200 || candidateT >= nextVoteReadyAt) {
                    nextCandidates.push(candidateT);
                }
            }

            const wakeAt = nextCandidates.length > 0 ? Math.min(...nextCandidates) : (now + 1000);
            const waitMs = Math.max(didWorkThisTick ? 150 : 400, wakeAt - now);

            if (waitMs > 900) {
                updateVoteStatsUI('Đang điều tiết nhịp gửi an toàn...');
                livePacingLine.update('active', `Đang điều phối nhịp gửi an toàn, tự động tiếp tục... (đã xong ${voteStats.done}/${totalBatchTarget} câu)`);
            }

            let waited = 0;
            while (waited < waitMs) {
                assertVoteActive(signal);
                const step = Math.min(1000, waitMs - waited);
                await waitUnthrottled(step, signal);
                waited += step;
                updateEtaRemainingSeconds(estimateRemainingSeconds());
            }
        }
    };

    // Chạy luồng chính
    await runWaveLoopPass(false);

    // Chạy tối đa 3 vòng đối soát thực tế & tự động bắn bù nếu DB Hoidap247 rơi nhịp
    for (let healRound = 1; healRound <= 3; healRound++) {
        assertVoteActive(signal);
        livePacingLine.update('active', 'Đang đối soát số liệu thực nhận trên hồ sơ Hoidap247...');
        updateVoteStatsUI('Đang đối soát kết quả thực nhận...');

        const { missingCount } = await reconcileWithHoidapServer({
            activeBatch,
            targetUserId,
            token,
            tabId,
            starCount,
            sessionNewVotes,
            sessionNewThanks,
            signal
        });

        refreshCompletedCounters();
        updateVoteStatsUI();

        if (missingCount <= 0) {
            break;
        }

        logTerminal('warn', `Phát hiện ${missingCount} câu chưa ghi nhận đủ trên hồ sơ — đang tự động gửi bổ sung...`);
        nextVoteReadyAt = Date.now() + 31200;
        nextThankReadyAt = Date.now() + 5000;
        thankLockStage = 1;
        await runWaveLoopPass(true);
    }

    await saveVoteBlacklistToServer(voterId, targetUserId);
    refreshCompletedCounters();
    persistPendingQueueSnapshot();
    livePacingLine.update('done', `Đối soát hoàn tất: đã xử lý trọn vẹn ${voteStats.done}/${totalBatchTarget} câu.`);
}

// === PUBLIC FLOW 1: EXECUTE / RESUME PENDING QUEUE (ĐỌC LẠI TOKEN TƯƠI TỪ TAB) ===
export async function executePendingVoteQueue() {
    if (isVoteRunning) return;
    const remaining = pendingQueueGlobal.filter(it => !it.dropped && !isQuestionFullyCompleted(it));
    if (remaining.length === 0) {
        showToast('Không có câu trả lời nào đang chờ trong hàng đợi!', 'info');
        syncAutoVoteUIState();
        return;
    }

    if (isRunning) {
        showToast('Auto-Loop giải bài đang chạy! Vui lòng dừng trước.', 'warning');
        return;
    }

    _voteAbortController = new AbortController();
    const signal = _voteAbortController.signal;
    isVoteRunning = true;

    enterVoteRunningUI('AUTO VOTE TERMINAL', false);
    await acquireAfkKeepAlive();

    try {
        const tab = await findBestHoidapTab();
        if (!tab?.id || !tab.url?.includes('hoidap247.com')) {
            throw new FatalHoidapAccountError('Vui lòng mở tab hoidap247.com và đăng nhập tài khoản trước khi gửi!');
        }

        // Luôn đọc lại Token & Voter ID mới nhất từ tab (hỗ trợ người dùng vừa đổi tài khoản Hoidap247 sau khi bị khóa)
        const authInfo = await getHoidap247AuthInfo(tab.id);
        if (!authInfo.token) {
            throw new FatalHoidapAccountError('Chưa tìm thấy phiên đăng nhập trên Hoidap247! Vui lòng đăng nhập tài khoản rồi bấm Gửi tiếp.');
        }

        const targetUserId = String(currentRecipientId || remaining[0]?.answerUserId || '');
        if (authInfo.currentUserId && String(authInfo.currentUserId) === targetUserId) {
            throw new FatalHoidapAccountError('Không thể tự Vote / Tim cho chính tài khoản Hoidap247 đang đăng nhập! Hãy đổi sang tài khoản khác.');
        }

        const switchedVoter = Boolean(currentVoterId && authInfo.currentUserId && currentVoterId !== authInfo.currentUserId);
        currentVoteToken = authInfo.token;
        currentVoterId = authInfo.currentUserId || currentVoterId;

        if (switchedVoter && currentVoterId && targetUserId) {
            logTerminal('active', 'Đã nhận diện tài khoản Hoidap247 mới — đang đồng bộ dữ liệu...');
            await loadVoteBlacklistFromServer(currentVoterId, targetUserId);
        }

        const freshProfile = await fetchTargetProfileInfo(targetUserId, currentVoteToken, tab.id, signal);
        if (freshProfile) {
            _activeTargetProfile = freshProfile;
            if (!_baselineTargetProfile || _baselineTargetProfile.userId !== targetUserId) {
                _baselineTargetProfile = { ...freshProfile };
            }
            renderTargetProfileCard(freshProfile, _baselineTargetProfile);
        }

        updateAdminDebugPanel(currentVoterId, targetUserId, currentVoteToken, 'Chuẩn bị gửi hàng đợi...');

        // Kiểm tra hạn mức Credits (chỉ tính các câu chưa trừ Credits)
        const approvedBatch = await preflightCheckAndFilterByQuota(remaining, signal);
        assertVoteActive(signal);

        // Nếu user chọn tập con trong Modal hạn mức, chỉ chạy tập con đó và giữ hoặc cập nhật hàng đợi rõ ràng
        pendingQueueGlobal = approvedBatch;
        persistPendingQueueSnapshot();

        startEtaCountdown(Math.max(3, Math.ceil(approvedBatch.length / 25) * 32));
        await runUnifiedWaveEngine({
            activeBatch: approvedBatch,
            token: currentVoteToken,
            voterId: currentVoterId,
            targetUserId,
            starCount: currentVoteStarCount,
            tabId: tab.id,
            signal
        });

        const completedReal = voteStats.done;
        stopVoteUI('Hoàn tất Auto Vote & Tim');
        stopEtaCountdown(true);
        updateVoteStatsUI(`Hoàn tất ${completedReal} câu ✓`);

        if (completedReal > 0) {
            logTerminal(
                'done',
                `Hoàn tất thành công ${completedReal} câu trả lời!`,
                '<button id="exitVoteTerminalBottomBtn" type="button" style="background:linear-gradient(135deg,#6366f1,#8b5cf6);color:white;border:none;padding:7px 14px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;margin-top:6px;">🚪 Đóng Terminal</button>'
            );
            showToast(`Đã hoàn tất Vote/Tim ${completedReal} câu!`, 'success', 4500);
        } else {
            logTerminal('warn', 'Không có câu trả lời mới nào được ghi nhận thêm trong phiên này.');
        }

        setTimeout(() => {
            const bBtn = document.getElementById('exitVoteTerminalBottomBtn');
            if (bBtn) bBtn.onclick = exitTerminalAndRestore;
        }, 80);
    } catch (err) {
        if (err?.isUserStopped) {
            stopVoteUI('Auto Vote đã dừng');
            return;
        }
        if (err?.isQuotaHandled) {
            stopVoteUI('Tạm dừng chờ hạn mức');
            updateVoteStatsUI(`Đang giữ ${pendingQueueGlobal.length} câu trong hàng đợi`);
            return;
        }
        if (err?.isFatalAccount) {
            stopVoteUI('Cần kiểm tra tài khoản Hoidap247');
            const kept = pendingQueueGlobal.filter(it => !it.dropped && !isQuestionFullyCompleted(it)).length;
            updateVoteStatsUI(`Tạm dừng • Giữ nguyên ${kept} câu chờ`);
            logTerminal('error', `${err.message} (Đã giữ nguyên ${kept} câu chờ để đổi tài khoản gửi tiếp).`);
            await showAlert(
                `${err.message}\n\nHệ thống đã dừng ngay và giữ nguyên toàn bộ ${kept} câu trong hàng đợi. Bạn hãy đổi sang tài khoản Hoidap247 hợp lệ rồi bấm "Gửi tiếp" mà không cần quét lại.`,
                'error'
            );
            return;
        }

        stopVoteUI('Gián đoạn — Hàng đợi đã lưu');
        updateVoteStatsUI('Tạm dừng do lỗi kết nối');
        logTerminal('error', err?.message || 'Đã xảy ra lỗi không xác định.');
        showToast(err?.message || 'Lỗi khi gửi tương tác!', 'error', 5000);
    }
}

// Legacy compatibility wrapper
export async function processAllAnswersSimultaneously(batch, token, currentUserId, targetUserId, starCount, doVote, doThank) {
    pendingQueueGlobal = Array.isArray(batch) ? batch : [];
    currentVoteToken = token || currentVoteToken;
    currentVoterId = currentUserId || currentVoterId;
    currentRecipientId = targetUserId || currentRecipientId;
    currentVoteStarCount = Number(starCount) || 5;
    currentVoteDoVote = Boolean(doVote);
    currentVoteDoThank = Boolean(doThank);
    return executePendingVoteQueue();
}

// === PUBLIC FLOW 2: MAIN SCAN (+ SEAMLESS AUTO-SUBMIT) ===
export async function runAutoVoteFlow(rawTargetInput, starCount, doVote, doThank, startPage, maxQuestions = 0, autoSubmit = true) {
    if (isVoteRunning) return;
    const targetUserId = parseTargetUserId(rawTargetInput);
    if (!targetUserId) {
        showToast('Vui lòng nhập User ID hoặc dán link hồ sơ hợp lệ!', 'warning');
        return;
    }

    _voteAbortController = new AbortController();
    const signal = _voteAbortController.signal;
    isVoteRunning = true;

    currentRecipientId = targetUserId;
    currentVoteStarCount = Math.max(1, Math.min(5, parseInt(starCount, 10) || 5));
    currentVoteDoVote = Boolean(doVote);
    currentVoteDoThank = Boolean(doThank);
    pendingQueueGlobal = [];

    voteStats = {
        voted: 0,
        thanked: 0,
        scanned: 0,
        skipped: 0,
        pending: 0,
        done: 0,
        totalTarget: 0
    };

    enterVoteRunningUI('AUTO VOTE TERMINAL', true);
    updateVoteStatsUI('Đang kiểm tra kết nối & hồ sơ...');
    stopEtaCountdown(false);
    await acquireAfkKeepAlive();

    let scanDoneCleanly = false;

    try {
        const tab = await findBestHoidapTab();
        if (!tab?.id || !tab.url?.includes('hoidap247.com')) {
            throw new FatalHoidapAccountError('Không tìm thấy tab Hoidap247 đang mở! Vui lòng mở hoidap247.com trước.');
        }

        logTerminal('active', 'Đang xác thực tài khoản và tải thông tin hồ sơ mục tiêu...');
        const authInfo = await getHoidap247AuthInfo(tab.id);
        if (!authInfo.token) {
            throw new FatalHoidapAccountError('Bạn chưa đăng nhập tài khoản trên hoidap247.com! Vui lòng đăng nhập trước.');
        }

        if (authInfo.currentUserId && String(authInfo.currentUserId) === String(targetUserId)) {
            throw new FatalHoidapAccountError('Không thể tự Vote / Tim cho chính tài khoản Hoidap247 đang đăng nhập!');
        }

        currentVoteToken = authInfo.token;
        currentVoterId = authInfo.currentUserId || '';
        chrome.storage.local.set({ lastVoteTargetUserId: targetUserId });

        // Song song tải Hồ sơ mục tiêu (user/wInfo) và Blacklist từ Server
        const [profile] = await Promise.all([
            fetchTargetProfileInfo(targetUserId, currentVoteToken, tab.id, signal),
            currentVoterId
                ? loadVoteBlacklistFromServer(currentVoterId, targetUserId)
                : Promise.resolve()
        ]);

        assertVoteActive(signal);

        if (profile) {
            _activeTargetProfile = profile;
            _baselineTargetProfile = { ...profile };
            renderTargetProfileCard(profile, _baselineTargetProfile);
            logTerminal('done', `Mục tiêu: ${profile.displayName} (#${targetUserId}) • ${profile.totalAnswers.toLocaleString('vi-VN')} câu trả lời.`);
        } else {
            _baselineTargetProfile = null;
            logTerminal('warn', `Không đọc được thống kê tổng của ID #${targetUserId}, tiếp tục quét danh sách câu trả lời...`);
        }

        updateAdminDebugPanel(currentVoterId, targetUserId, currentVoteToken, 'Đang quét câu trả lời...');

        const liveScanLine = createUpdatableTerminalLine('active', 'Đang tổng hợp danh sách câu trả lời...');
        const { queue, totalRawFetched, skippedCount } = await scanAnswersDirectApi({
            targetUserId,
            token: currentVoteToken,
            tabId: tab.id,
            startPage,
            maxQuestions,
            doVote: currentVoteDoVote,
            doThank: currentVoteDoThank,
            signal,
            liveScanLine
        });

        pendingQueueGlobal = queue;
        voteStats.scanned = totalRawFetched;
        voteStats.skipped = skippedCount;
        voteStats.pending = queue.length;
        voteStats.totalTarget = queue.length;
        persistPendingQueueSnapshot();
        updateVoteStatsUI(queue.length > 0 ? `Đã quét xong ${queue.length} câu hợp lệ` : 'Không có câu mới cần gửi');

        if (queue.length === 0) {
            liveScanLine.update('warn', totalRawFetched === 0
                ? 'Hồ sơ này hiện chưa có câu trả lời nào ở phạm vi trang đã chọn.'
                : `Tất cả ${skippedCount} câu quét được đều đã được tương tác trước đó.`);
            stopVoteUI('Hoàn tất quét');
            if (totalRawFetched > 0 && skippedCount > 0) {
                showToast(`Toàn bộ ${skippedCount} câu đã được Vote/Tim từ trước!`, 'info', 4000);
            } else {
                showToast('Không tìm thấy câu trả lời nào ở trang này!', 'warning', 3500);
            }
            return;
        }

        liveScanLine.update('done', `Quét hoàn tất: sẵn sàng ${queue.length} câu trả lời${skippedCount > 0 ? ` (bỏ qua ${skippedCount} câu đã làm)` : ''}.`);
        scanDoneCleanly = true;

        if (!autoSubmit) {
            stopVoteUI(`Đã gom ${queue.length} câu sẵn sàng gửi`);
            updateVoteStatsUI(`Sẵn sàng gửi ${queue.length} câu`);
            logTerminal('done', `Đã chuẩn bị ${queue.length} câu trong hàng đợi. Nhấn nút Gửi hàng đợi phía trên để bắt đầu.`);
            showToast(`Đã quét xong ${queue.length} câu!`, 'success');
            return;
        }
    } catch (err) {
        if (err?.isUserStopped) {
            stopVoteUI('Đã dừng quét');
            return;
        }
        if (err?.isFatalAccount) {
            stopVoteUI('Không thể khởi chạy');
            updateVoteStatsUI('Tạm dừng — Kiểm tra tài khoản');
            logTerminal('error', err.message);
            await showAlert(err.message, 'error');
            return;
        }
        stopVoteUI('Lỗi khi quét dữ liệu');
        logTerminal('error', err?.message || 'Lỗi không xác định khi quét hồ sơ.');
        showToast(err?.message || 'Lỗi khi quét hồ sơ!', 'error');
        return;
    }

    // Chuyển thẳng sang pha gửi tự động + treo máy AFK nếu bật Tự động gửi
    if (scanDoneCleanly && autoSubmit && pendingQueueGlobal.length > 0) {
        isVoteRunning = false;
        releaseAfkKeepAlive();
        await executePendingVoteQueue();
    }
}

// === EVENT INITIALIZATION ===
export function initAutoVoteEvents() {
    loadVoteBlacklist();
    restorePendingQueueSnapshot();

    const uidInput = document.getElementById('voteTargetUserId');
    const detectTabBtn = document.getElementById('voteDetectTabBtn');
    const refreshProfileBtn = document.getElementById('voteRefreshProfileBtn');
    const autoSubmitToggle = document.getElementById('voteAutoSubmit');
    const toggleCfgBtn = document.getElementById('voteToggleConfigBtn');
    const startVoteBtn = document.getElementById('startVoteBtn');
    const stopVoteBtn = document.getElementById('stopVoteBtn');
    const submitVoteBtn = document.getElementById('submitVoteBtn');
    const clearBlacklistBtn = document.getElementById('voteClearBlacklistBtn');

    if (uidInput) {
        uidInput.addEventListener('input', () => {
            if (_profilePreviewDebounce) clearTimeout(_profilePreviewDebounce);
            const raw = uidInput.value.trim();
            // Nếu dán nguyên link hồ sơ -> tự bóc gọn User ID hiển thị sạch sẽ
            if (raw.includes('thong-tin-ca-nhan/')) {
                const extracted = parseTargetUserId(raw);
                if (extracted) uidInput.value = extracted;
            }
            _profilePreviewDebounce = setTimeout(() => {
                refreshTargetProfilePreview(uidInput.value, false);
            }, 420);
        });

        uidInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (_profilePreviewDebounce) clearTimeout(_profilePreviewDebounce);
                refreshTargetProfilePreview(uidInput.value, true);
            }
        });
    }

    if (detectTabBtn) {
        detectTabBtn.addEventListener('click', async () => {
            const tab = await findBestHoidapTab();
            const url = tab?.url || '';
            const match = url.match(/thong-tin-ca-nhan\/(\d+)/i);
            if (match && match[1]) {
                if (uidInput) uidInput.value = match[1];
                await refreshTargetProfilePreview(match[1], true);
                showToast(`Đã lấy hồ sơ ID #${match[1]} từ tab hiện tại!`, 'success');
                return;
            }
            // Hỗ trợ lấy ID tác giả câu trả lời nếu đang mở trang câu hỏi
            if (tab?.id && url.includes('hoidap247.com')) {
                const res = await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    func: () => {
                        const ansAuthor = document.querySelector('div[id^="answer_"] a[href*="/thong-tin-ca-nhan/"], .box-answer a[href*="/thong-tin-ca-nhan/"]');
                        const m = ansAuthor?.getAttribute('href')?.match(/thong-tin-ca-nhan\/(\d+)/i);
                        return m ? m[1] : '';
                    }
                }).catch(() => null);
                const detected = res?.[0]?.result || '';
                if (detected) {
                    if (uidInput) uidInput.value = detected;
                    await refreshTargetProfilePreview(detected, true);
                    showToast(`Đã lấy ID #${detected} từ người trả lời trên trang!`, 'success');
                    return;
                }
            }
            showToast('Hãy mở trang cá nhân của thành viên cần Vote trên Hoidap247 rồi bấm lại!', 'info', 3500);
        });
    }

    if (refreshProfileBtn) {
        refreshProfileBtn.addEventListener('click', () => {
            const val = uidInput?.value || currentRecipientId || '';
            if (!parseTargetUserId(val)) {
                showToast('Nhập User ID trước để tải hồ sơ!', 'info');
                return;
            }
            refreshTargetProfilePreview(val, true);
        });
    }

    if (autoSubmitToggle) {
        autoSubmitToggle.addEventListener('change', () => {
            chrome.storage.local.set({ voteAutoSubmitPref: autoSubmitToggle.checked });
            syncAutoVoteUIState();
        });
    }

    if (toggleCfgBtn) {
        toggleCfgBtn.addEventListener('click', () => {
            if (isVoteRunning) return;
            _manualConfigPeekOpen = !_manualConfigPeekOpen;
            syncAutoVoteUIState();
        });
    }

    if (startVoteBtn) {
        startVoteBtn.addEventListener('click', async () => {
            if (!requireExtAuth('Auto Vote & Tim')) return;

            const lockData = await new Promise(r => chrome.storage.local.get(['extFeaturesLock'], r));
            const fl = lockData?.extFeaturesLock;
            if (fl?.globalLock || fl?.lockAutoVote) {
                showAlert(fl?.lockMessage || 'Tính năng Auto Vote & Tim đang tạm khóa bởi Quản trị viên!', 'warning');
                return;
            }

            const rawTarget = (document.getElementById('voteTargetUserId')?.value || '').trim();
            const cleanTargetId = parseTargetUserId(rawTarget);
            const starCount = parseInt(document.getElementById('voteStarCount')?.value || '5', 10);
            const doVote = document.getElementById('voteDoVote')?.checked ?? true;
            const doThank = document.getElementById('voteDoThank')?.checked ?? true;
            const startPage = Math.max(1, parseInt(document.getElementById('voteStartPage')?.value || '1', 10) || 1);
            const maxQuestions = Math.max(0, parseInt(document.getElementById('voteMaxQuestions')?.value || '0', 10) || 0);
            const autoSubmit = document.getElementById('voteAutoSubmit')?.checked !== false;

            if (!cleanTargetId) {
                showToast('Vui lòng nhập User ID hợp lệ hoặc dán link trang cá nhân Hoidap247!', 'warning');
                uidInput?.focus();
                return;
            }
            if (!doVote && !doThank) {
                showToast('Vui lòng bật ít nhất Vote sao hoặc Tim cảm ơn!', 'warning');
                return;
            }
            if (isRunning) {
                showToast('Auto-Loop giải bài đang chạy! Vui lòng dừng Auto-Loop trước.', 'warning');
                return;
            }

            if (uidInput && uidInput.value !== cleanTargetId) {
                uidInput.value = cleanTargetId;
            }

            const discData = await chrome.storage.local.get(['hasSeenVoteDisclaimer']);
            if (!discData?.hasSeenVoteDisclaimer) {
                const discModal = document.getElementById('voteDisclaimerModal');
                const discConfirmBtn = document.getElementById('voteDisclaimerConfirmBtn');
                if (discModal && discConfirmBtn) {
                    discModal.style.display = 'flex';
                    discConfirmBtn.onclick = async () => {
                        await chrome.storage.local.set({ hasSeenVoteDisclaimer: true });
                        discModal.style.display = 'none';
                        runAutoVoteFlow(cleanTargetId, starCount, doVote, doThank, startPage, maxQuestions, autoSubmit);
                    };
                    return;
                }
            }

            runAutoVoteFlow(cleanTargetId, starCount, doVote, doThank, startPage, maxQuestions, autoSubmit);
        });
    }

    if (stopVoteBtn) {
        stopVoteBtn.addEventListener('click', () => {
            if (_quotaModalResolver) {
                const modal = document.getElementById('voteQuotaSelectModal');
                if (modal) modal.style.display = 'none';
                const resolve = _quotaModalResolver;
                _quotaModalResolver = null;
                resolve(null);
            }
            stopAutoVote();
        });
    }

    if (submitVoteBtn) {
        submitVoteBtn.addEventListener('click', async () => {
            if (!requireExtAuth('Auto Vote & Tim')) return;
            const lockData = await new Promise(r => chrome.storage.local.get(['extFeaturesLock'], r));
            const fl = lockData?.extFeaturesLock;
            if (fl?.globalLock || fl?.lockAutoVote) {
                showAlert(fl?.lockMessage || 'Tính năng Auto Vote & Tim đang tạm khóa bởi Quản trị viên!', 'warning');
                return;
            }
            await executePendingVoteQueue();
        });
    }

    if (clearBlacklistBtn) {
        clearBlacklistBtn.addEventListener('click', async () => {
            const ok = await showConfirm('Xóa toàn bộ Blacklist Vote hiện tại? Các câu đã tương tác có thể được quét lại.', {
                dangerConfirm: true,
                confirmText: 'Xóa'
            });
            if (ok) {
                voteBlacklist.clear();
                if (currentVoterId && currentRecipientId) {
                    await saveVoteBlacklistToServer(currentVoterId, currentRecipientId);
                } else {
                    saveVoteBlacklist();
                }
                showToast('Đã xóa Blacklist Vote!', 'success');
            }
        });
    }
}
