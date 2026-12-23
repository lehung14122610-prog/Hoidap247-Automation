/**
 * CORE UI UTILITIES & COMPONENTS — Hoidap247 Automation
 * Quản lý Toast, Modal, Terminal, Dropdown MultiSelect, Animation.
 */

import {
    GRADE_SUBJECT_MAP,
    aiModelsConfig,
    louisagaMode,
    louisagaAdvancedMode,
    setLouisagaAdvancedMode,
    louisagaReasoningAdvance,
    setLouisagaReasoningAdvance,
    louisagaAutoRouterMode,
    setLouisagaAutoRouterMode,
    louisagaDirectModel,
    setLouisagaDirectModel,
    isStaffUser,
    isAutoRouterAvailableForUser,
    LOUISAGA_DEFAULT_MODEL
} from './config.js';

// === HTML ESCAPE UTILITY (ANTI-XSS) ===
export function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
}

// === CUSTOM TOAST & MODAL SYSTEM ===
const _TOAST_ICONS = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };

export function showToast(msg, type = 'info', durationMs = 3000) {
    const container = document.getElementById('hdToastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `hd-toast ${type}`;
    toast.innerHTML = `<span class="hd-toast-icon">${_TOAST_ICONS[type] || 'ℹ️'}</span><span class="hd-toast-text">${escapeHtml(msg)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('removing');
        setTimeout(() => toast.remove(), 300);
    }, durationMs);
}

export function showModal(title, msg, options = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById('hdModalOverlay');
        const iconEl = document.getElementById('hdModalIcon');
        const titleEl = document.getElementById('hdModalTitle');
        const msgEl = document.getElementById('hdModalMsg');
        const btnsEl = document.getElementById('hdModalBtns');
        if (!overlay) { resolve(options.isConfirm ? false : undefined); return; }

        const type = options.type || 'info';
        const iconMap = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '❌' };
        iconEl.className = `hd-modal-icon ${type}`;
        iconEl.textContent = iconMap[type] || 'ℹ️';
        titleEl.textContent = title;
        msgEl.innerHTML = escapeHtml(msg).replace(/\n/g, '<br>');
        btnsEl.innerHTML = '';

        const closeModal = (val) => {
            overlay.classList.remove('active');
            setTimeout(() => resolve(val), 300);
        };

        if (options.isConfirm) {
            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'hd-modal-btn-cancel';
            cancelBtn.textContent = options.cancelText || 'Hủy';
            cancelBtn.onclick = () => closeModal(false);
            btnsEl.appendChild(cancelBtn);

            const okBtn = document.createElement('button');
            okBtn.className = options.dangerConfirm ? 'hd-modal-btn-danger' : 'hd-modal-btn-primary';
            okBtn.textContent = options.confirmText || 'Đồng ý';
            okBtn.onclick = () => closeModal(true);
            btnsEl.appendChild(okBtn);
        } else {
            const okBtn = document.createElement('button');
            okBtn.className = 'hd-modal-btn-primary';
            okBtn.textContent = options.okText || 'OK';
            okBtn.onclick = () => closeModal(undefined);
            btnsEl.appendChild(okBtn);
        }

        overlay.classList.add('active');
    });
}

export function showAlert(msg, type = 'info') {
    const titles = { info: 'Thông báo', success: 'Thành công', warning: 'Cảnh báo', error: 'Lỗi' };
    return showModal(titles[type] || 'Thông báo', msg, { type });
}

export function showConfirm(msg, options = {}) {
    return showModal(options.title || 'Xác nhận', msg, { type: options.type || 'warning', isConfirm: true, ...options });
}

/**
 * Modal cảnh báo hạn mức sử dụng khi hệ thống phát hiện bất thường / gian lận hạn mức.
 * Không tiết lộ chi tiết cơ chế kỹ thuật (IP, nick Hoidap247...) ra phía người dùng.
 */
export async function showSharedQuotaModal({ remainingPoints = 0, percent = 0, isExceeded = false } = {}) {
    const isOutOfQuota = isExceeded || remainingPoints <= 0 || percent <= 0;
    const title = '🛡️ Cảnh Báo Hạn Mức Sử Dụng';
    const msg = isOutOfQuota
        ?`Hệ thống phát hiện hành vi bất thường hoặc gian lận hạn mức sử dụng.\n\nNhằm đảm bảo công bằng cho tất cả người dùng, hạn mức miễn phí của phiên này hiện đã hết (0%).\n\n💎 Vui lòng nâng cấp gói PRO để tiếp tục sử dụng thoải mái với hạn mức riêng biệt!`
        : `Hệ thống phát hiện dấu hiệu bất thường liên quan đến hạn mức sử dụng miễn phí.\n\nNhằm đảm bảo công bằng, hệ thống đã áp dụng giới hạn chung cho phiên này (hiện còn ${percent}%).\n\n💎 Bạn có thể nâng cấp gói PRO để có hạn mức riêng biệt và ổn định hơn!`;

    const choice = await showModal(title, msg, {
        type: 'warning',
        isConfirm: true,
        cancelText: 'Đã hiểu',
        confirmText: '💎 Nâng cấp PRO'
    });

    if (choice === true) {
        // Nâng cấp PRO: mở thẻ nhập mã code PRO với hiệu ứng phát sáng
        const proCard = document.getElementById('proCodeCard');
        if (proCard) {
            proCard.style.display = 'flex';
            proCard.style.opacity = '1';
            proCard.style.transform = 'translateY(0)';
            proCard.style.boxShadow = '0 0 25px rgba(251, 191, 36, 0.4), 0 0 50px rgba(245, 158, 11, 0.2)';
            proCard.style.borderColor = '#fbbf24';
            proCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
            window.open('https://hoidap247automation.netlify.app/#pricing', '_blank');
        }
    }
}

// === PRIVILEGED USER CHECK & LOG SANITIZATION ===
export function isPrivilegedUser() {
    if (window.__extUserPrivileged) return true;
    const badge = document.getElementById('extUserBadge');
    if (badge && (badge.textContent.includes('ADMIN') || badge.textContent.includes('CONTRIBUTOR'))) {
        return true;
    }
    return false;
}

export function sanitizeTerminalLog(text) {
    if (!text || typeof text !== 'string') return text;
    if (isPrivilegedUser()) return text;

    let sanitized = text;

    // Mask URLs
    sanitized = sanitized.replace(/https?:\/\/[a-zA-Z0-9\-_.]+\.workers\.dev[^\s]*/gi, '[Server API]');
    sanitized = sanitized.replace(/https?:\/\/[a-zA-Z0-9\-_.]+\.id\.vn[^\s]*/gi, '[Server API]');
    sanitized = sanitized.replace(/https?:\/\/firestore\.googleapis\.com[^\s]*/gi, '[Cloud Database]');
    sanitized = sanitized.replace(/https?:\/\/identitytoolkit\.googleapis\.com[^\s]*/gi, '[Auth Server]');

    // Mask AI model names & providers (Zero-Leak tuyệt đối — mọi nhà cung cấp)
    sanitized = sanitized.replace(/gemini-[0-9a-zA-Z\.\-]+/gi, 'Hệ thống AI');
    sanitized = sanitized.replace(/gemini\s*[34]\.[0-9]?\s*(flash|pro|lite|neon|carbon|hydrogen|helium)?/gi, 'Hệ thống AI');
    sanitized = sanitized.replace(/(?:deepseek-ai\/|zai-org\/|qwen\/|z-ai\/|nvidia\/|bee-tok\/|bee\/|openai\/|cx\/|google\/|ifm\/)?(?:deepseek-[0-9a-zA-Z\.\-]+|glm-[0-9a-zA-Z\.\-:]+|qwen[0-9a-zA-Z\.\-]+|kimi-[0-9a-zA-Z\.\-]+|claude-[0-9a-zA-Z\.\-]+|gpt-[0-9a-zA-Z\.\-]+|nemotron-[0-9a-zA-Z\.\-:]+|k2-[0-9a-zA-Z\.\-]+)/gi, 'Hệ thống AI');
    sanitized = sanitized.replace(/\b(Google AI Studio|Google AI|Gemini|Deploy Models|Intellavus|Groq Cloud|Groq|OpenRouter|Beeknoee|IFM|Anthropic|OpenAI|Nvidia|Nemotron|Claude|Opus|Sonnet|Haiku|Luna|Terra|DashScope|DeepSeek|Z\.AI|Qwen|Kimi|Sol|Neon|Carbon|Hydrogen|Helium|K2-Horizon-375B-A23B|K2 Horizon|Horizon)\b/gi, 'Hệ thống AI');
    sanitized = sanitized.replace(/https?:\/\/[a-zA-Z0-9\-_.]*(?:deploy|intellavus|beeknoee|groq|openrouter|ifm)\.[a-z]+[^\s]*/gi, '[Server AI]');
    sanitized = sanitized.replace(/models\/[0-9a-zA-Z\.\-]+/gi, 'Hệ thống AI');

    // Mask worker / firebase internals
    sanitized = sanitized.replace(/\bworker\.js\b/gi, 'hệ thống');
    sanitized = sanitized.replace(/\bCloudflare Worker\b/gi, 'Máy chủ');
    sanitized = sanitized.replace(/\bFirebase server\b/gi, 'Máy chủ');
    sanitized = sanitized.replace(/\bFirebase\b/gi, 'Máy chủ');
    sanitized = sanitized.replace(/\bFirestore\b/gi, 'Cơ sở dữ liệu');

    return sanitized;
}

// === TERMINAL LOGGER (COMPACT + SMART STICKY AUTO-SCROLL) ===
let _terminalPinnedToBottom = true;
let _terminalScrollBound = false;
let _isProgrammaticScroll = false;
let _lastTerminalScrollTop = 0;

function syncTerminalJumpButton() {
    const jumpBtn = document.getElementById('terminalJumpBottomBtn');
    const tb = document.getElementById('terminalBody');
    if (!jumpBtn || !tb) return;
    const canScroll = (tb.scrollHeight - tb.clientHeight) > 24;
    const shouldShow = !_terminalPinnedToBottom && canScroll;
    jumpBtn.style.display = shouldShow ? 'inline-flex' : 'none';
}

export function ensureTerminalScrollBinding() {
    const tb = document.getElementById('terminalBody');
    if (!tb || _terminalScrollBound) return;
    _terminalScrollBound = true;

    tb.addEventListener('wheel', (e) => {
        if (e.deltaY < 0 && (tb.scrollHeight - tb.clientHeight) > 4) {
            _terminalPinnedToBottom = false;
            syncTerminalJumpButton();
        }
    }, { passive: true });

    let touchStartY = null;
    tb.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) {
            touchStartY = e.touches[0].clientY;
        }
    }, { passive: true });

    tb.addEventListener('touchmove', (e) => {
        if (touchStartY === null || !e.touches || e.touches.length !== 1) return;
        const dy = e.touches[0].clientY - touchStartY;
        if (dy > 4 && (tb.scrollHeight - tb.clientHeight) > 4) {
            // Vuốt kéo nội dung xuống = xem log phía trên -> tắt auto-scroll ngay
            _terminalPinnedToBottom = false;
            syncTerminalJumpButton();
        }
    }, { passive: true });

    tb.addEventListener('scroll', () => {
        if (_isProgrammaticScroll) {
            _lastTerminalScrollTop = tb.scrollTop;
            return;
        }
        const currentTop = tb.scrollTop;
        const distFromBottom = tb.scrollHeight - currentTop - tb.clientHeight;

        if (currentTop < _lastTerminalScrollTop - 2 && distFromBottom > 6) {
            // Người dùng vừa cuộn lên trên -> tắt auto-scroll tức thì
            _terminalPinnedToBottom = false;
        } else if (distFromBottom <= 14) {
            // Chỉ khi cuộn sát đáy mới bật lại auto-scroll
            _terminalPinnedToBottom = true;
        }
        _lastTerminalScrollTop = currentTop;
        syncTerminalJumpButton();
    }, { passive: true });

    const jumpBtn = document.getElementById('terminalJumpBottomBtn');
    if (jumpBtn && !jumpBtn.dataset.boundJump) {
        jumpBtn.dataset.boundJump = '1';
        jumpBtn.addEventListener('click', () => {
            _terminalPinnedToBottom = true;
            scrollTerminalIfPinned();
        });
    }
}

export function isTerminalPinnedToBottom() {
    return _terminalPinnedToBottom;
}

export function scrollTerminalIfPinned() {
    const tb = document.getElementById('terminalBody');
    if (!tb) return;
    ensureTerminalScrollBinding();
    if (_terminalPinnedToBottom) {
        _isProgrammaticScroll = true;
        tb.scrollTop = tb.scrollHeight;
        _lastTerminalScrollTop = tb.scrollTop;
        requestAnimationFrame(() => {
            _isProgrammaticScroll = false;
            syncTerminalJumpButton();
        });
    } else {
        syncTerminalJumpButton();
    }
}

export function condenseTerminalText(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';
    let s = rawText.trim();

    // Strip leading emojis/symbols because .log-icon already shows status
    s = s.replace(/^(?:[⏳✓✔⚠️✖❌🚀🛑📐🧠🔍📡🎯💡🎉🔥⚡🛡️🔄📋📎🖼️✨⏱️]+\s*)+/u, '');

    // Shorten common verbose phrases to ultra-compact status lines
    const replacements = [
        [/\[AI Vẽ Hình\]\s*Không thể dựng hình\s*\(([^)]+)\)\s*—\s*tiếp tục nộp lời giải văn bản\.?/gi, 'Vẽ hình lỗi ($1) → nộp lời giải chữ'],
        [/\[AI Vẽ Hình\]\s*Phát hiện bài Hình học phẳng\s*—\s*đang dựng hình chuẩn SGK\.\.\./gi, 'Toán Hình → đang vẽ hình SGK...'],
        [/\[AI Vẽ Hình\]\s*Đã đính kèm hình vẽ chuẩn SGK\s*\(([^)]+)\)\.?/gi, 'Đã đính kèm hình SGK ($1)'],
        [/\[AI Vẽ Hình\]\s*/gi, 'Vẽ hình: '],
        [/AI đang suy luận chuyên sâu\.\.\./gi, 'AI đang suy luận...'],
        [/Đang kết nối AI Server\.\.\./gi, 'Đang gọi AI...'],
        [/Đang gửi yêu cầu giải bài lên hệ thống AI\.\.\./gi, 'Đang giải bài...'],
        [/Đang tìm kiếm câu hỏi phù hợp\.\.\./gi, 'Đang quét câu hỏi...'],
        [/Không tìm thấy câu hỏi phù hợp\.?\s*/gi, 'Chưa có câu phù hợp. '],
        [/Đang chuyển sang trang câu hỏi/gi, 'Mở câu hỏi'],
        [/Đã điền đáp án vào khung soạn thảo/gi, 'Đã điền đáp án'],
        [/Đã nộp câu trả lời thành công!?/gi, 'Nộp bài thành công!'],
        [/tiếp tục nộp lời giải văn bản\.?/gi, 'nộp lời giải chữ'],
        [/signal is aborted without reason/gi, 'quá thời gian chờ'],
        [/\s+/g, ' ']
    ];
    for (const [pattern, rep] of replacements) {
        s = s.replace(pattern, rep);
    }

    if (s.length > 110) {
        s = s.slice(0, 107).trimEnd() + '...';
    }
    return s;
}

export function logTerminal(type, text, htmlContent = '') {
    const tb = document.getElementById('terminalBody');
    if (!tb) return;
    ensureTerminalScrollBinding();

    let icon = "⏳";
    let colorClass = "log-info";

    if (type === 'active') { icon = "<span class='blink'>></span>"; colorClass = "log-info"; }
    else if (type === 'done') { icon = "✓"; colorClass = "log-success"; }
    else if (type === 'warn') { icon = "⚠️"; colorClass = "log-warn"; }
    else if (type === 'error') { icon = "✖"; colorClass = "log-error"; }

    const displayText = condenseTerminalText(sanitizeTerminalLog(text));

    const logDiv = document.createElement('div');
    logDiv.className = `log-line ${colorClass}`;
    logDiv.innerHTML = `<div class="log-icon">${icon}</div><div class="log-msg">${escapeHtml(displayText)}</div>`;
    tb.appendChild(logDiv);

    if (htmlContent) {
        const contentDiv = document.createElement('div');
        contentDiv.className = 'log-extra';
        contentDiv.innerHTML = htmlContent;
        tb.appendChild(contentDiv);
    }

    // Keep DOM lean when pinned to bottom (preserve pinned live-status lines)
    if (_terminalPinnedToBottom && tb.children.length > 150) {
        let idx = 0;
        while (tb.children.length > 120 && idx < tb.children.length) {
            const candidate = tb.children[idx];
            if (candidate && candidate.dataset && candidate.dataset.pinnedLine === '1') {
                idx++;
                continue;
            }
            tb.removeChild(candidate);
        }
    }

    scrollTerminalIfPinned();
}

export function createUpdatableTerminalLine(initialType = 'active', initialText = '') {
    const tb = document.getElementById('terminalBody');
    ensureTerminalScrollBinding();

    const resolveMeta = (type) => {
        if (type === 'active') return { icon: "<span class='blink'>></span>", colorClass: 'log-info' };
        if (type === 'done') return { icon: '✓', colorClass: 'log-success' };
        if (type === 'warn') return { icon: '⚠️', colorClass: 'log-warn' };
        if (type === 'error') return { icon: '✖', colorClass: 'log-error' };
        return { icon: '⏳', colorClass: 'log-info' };
    };

    const meta = resolveMeta(initialType);
    const logDiv = document.createElement('div');
    logDiv.className = `log-line ${meta.colorClass}`;
    logDiv.dataset.pinnedLine = '1';

    const iconDiv = document.createElement('div');
    iconDiv.className = 'log-icon';
    iconDiv.innerHTML = meta.icon;

    const msgDiv = document.createElement('div');
    msgDiv.className = 'log-msg';
    msgDiv.textContent = condenseTerminalText(sanitizeTerminalLog(initialText));

    logDiv.appendChild(iconDiv);
    logDiv.appendChild(msgDiv);

    if (tb) {
        tb.appendChild(logDiv);
        scrollTerminalIfPinned();
    }

    return {
        el: logDiv,
        update(type, text) {
            const nextMeta = resolveMeta(type);
            logDiv.className = `log-line ${nextMeta.colorClass}`;
            iconDiv.innerHTML = nextMeta.icon;
            msgDiv.textContent = condenseTerminalText(sanitizeTerminalLog(text));
            if (type === 'done' || type === 'error') {
                delete logDiv.dataset.pinnedLine;
            }
            scrollTerminalIfPinned();
        },
        remove() {
            if (logDiv.parentNode) {
                logDiv.parentNode.removeChild(logDiv);
            }
            syncTerminalJumpButton();
        }
    };
}

export function clearTerminal() {
    const tb = document.getElementById('terminalBody');
    if (tb) {
        tb.innerHTML = '';
        _terminalPinnedToBottom = true;
        _lastTerminalScrollTop = 0;
        syncTerminalJumpButton();
    }
}

export function formatTime(s) {
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// === GEMINI APP-STYLE LIVE GEOMETRY DRAWING PROGRESS WIDGET ===
const _GEO_PROGRESS_STAGES = [
    { atMs: 0, text: 'Đang phân tích đề & giả thiết...' },
    { atMs: 2200, text: 'Đang phác thảo tọa độ các điểm...' },
    { atMs: 4800, text: 'Đang chạy lệnh dựng hình phẳng...' },
    { atMs: 7800, text: 'Đang kiểm tra giao điểm & kí hiệu...' },
    { atMs: 11200, text: 'Đang tinh chỉnh bố cục chuẩn SGK...' },
    { atMs: 15000, text: 'Đang hoàn tất bản vẽ hình học...' }
];

export function startGeometryProgressWidget(initialTitle = '📐 AI Vẽ Hình (Beta)') {
    const tb = document.getElementById('terminalBody');
    const startMs = Date.now();
    let timerId = null;
    let manualStageLocked = false;
    let finished = false;

    const fmtElapsed = (ms) => {
        const m = Math.floor(ms / 60000);
        const s = Math.floor((ms % 60000) / 1000);
        const t = Math.floor((ms % 1000) / 100);
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`;
    };

    const card = document.createElement('div');
    card.className = 'geo-gemini-card';
    card.innerHTML = `
        <div class="geo-gemini-row">
            <div class="geo-gemini-spinner-wrap"><div class="geo-gemini-spinner"></div></div>
            <div class="geo-gemini-main">
                <div class="geo-gemini-title">${escapeHtml(initialTitle)}</div>
                <div class="geo-gemini-step">${escapeHtml(_GEO_PROGRESS_STAGES[0].text)}</div>
            </div>
            <div class="geo-gemini-timer">00:00.0</div>
        </div>
    `;

    if (tb) {
        ensureTerminalScrollBinding();
        tb.appendChild(card);
        scrollTerminalIfPinned();
    }

    const spinnerWrap = card.querySelector('.geo-gemini-spinner-wrap');
    const titleEl = card.querySelector('.geo-gemini-title');
    const stepEl = card.querySelector('.geo-gemini-step');
    const timerEl = card.querySelector('.geo-gemini-timer');

    timerId = setInterval(() => {
        if (finished) return;
        const elapsed = Date.now() - startMs;
        if (timerEl) timerEl.textContent = fmtElapsed(elapsed);
        if (!manualStageLocked && stepEl) {
            let activeText = _GEO_PROGRESS_STAGES[0].text;
            for (const st of _GEO_PROGRESS_STAGES) {
                if (elapsed >= st.atMs) activeText = st.text;
            }
            if (stepEl.textContent !== activeText) {
                stepEl.textContent = activeText;
            }
        }
    }, 100);

    const stopTimers = () => {
        finished = true;
        if (timerId) {
            clearInterval(timerId);
            timerId = null;
        }
        if (timerEl) timerEl.textContent = fmtElapsed(Date.now() - startMs);
    };

    return {
        setStage(msg) {
            if (finished) return;
            manualStageLocked = true;
            if (stepEl && msg) stepEl.textContent = sanitizeTerminalLog(msg);
            scrollTerminalIfPinned();
        },
        succeed(msg, previewDataUrl = '') {
            stopTimers();
            card.classList.add('is-done');
            if (spinnerWrap) {
                spinnerWrap.innerHTML = `<span style="color:#34d399;font-size:13px;font-weight:900;">✓</span>`;
            }
            if (titleEl) titleEl.textContent = '📐 Đã vẽ & đính kèm hình SGK';
            if (stepEl) stepEl.textContent = sanitizeTerminalLog(msg || 'Đã tải ảnh gốc lên Hoidap247');
            if (previewDataUrl) {
                const prev = document.createElement('div');
                prev.className = 'geo-gemini-preview';
                prev.innerHTML = `<img src="${previewDataUrl}" alt="Hình vẽ SGK" />`;
                card.appendChild(prev);
            }
            scrollTerminalIfPinned();
        },
        fail(msg) {
            stopTimers();
            card.classList.add('is-warn');
            if (spinnerWrap) {
                spinnerWrap.innerHTML = `<span style="color:#fbbf24;font-size:12px;font-weight:900;">⚠️</span>`;
            }
            if (titleEl) titleEl.textContent = '📐 Bỏ qua hình vẽ';
            if (stepEl) stepEl.textContent = condenseTerminalText(sanitizeTerminalLog(msg || 'Tiếp tục nộp lời giải chữ'));
            scrollTerminalIfPinned();
        }
    };
}

// === GRADE & SUBJECT MULTISELECT DROPDOWNS ===
export function getCheckedGrades() {
    const dropdown = document.getElementById('gradeDropdown');
    if (!dropdown) return ['all'];
    const checked = Array.from(dropdown.querySelectorAll('input[type="checkbox"]:checked')).map(el => el.value);
    if (checked.length === 0) return ['all'];
    return checked;
}

export function getCheckedSubjects() {
    const dropdown = document.getElementById('subjectDropdown');
    if (!dropdown) return ['all'];
    const checked = Array.from(dropdown.querySelectorAll('input[type="checkbox"]:checked')).map(el => el.value);
    if (checked.length === 0) return ['all'];
    return checked;
}

export function updateGradeTriggerText() {
    const trigger = document.getElementById('gradeTrigger');
    if (!trigger) return;
    const checked = getCheckedGrades();
    if (checked.includes('all')) {
        trigger.textContent = 'Tất cả lớp';
    } else {
        trigger.textContent = 'Lớp ' + checked.join(', ');
    }
}

export function updateSubjectTriggerText() {
    const trigger = document.getElementById('subjectTrigger');
    if (!trigger) return;
    const checked = getCheckedSubjects();
    if (checked.includes('all')) {
        trigger.textContent = 'Tất cả môn';
    } else if (checked.length <= 2) {
        trigger.textContent = checked.join(', ');
    } else {
        trigger.textContent = checked.slice(0, 2).join(', ') + '... (' + checked.length + ')';
    }
}

export function bindGradeCheckboxEvents() {
    const dropdown = document.getElementById('gradeDropdown');
    if (!dropdown) return;
    const checkboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
        cb.replaceWith(cb.cloneNode(true));
    });

    const newCheckboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    newCheckboxes.forEach(cb => {
        cb.addEventListener('change', (e) => {
            const val = e.target.value;
            const checked = e.target.checked;

            if (val === 'all') {
                if (checked) {
                    newCheckboxes.forEach(other => {
                        if (other.value !== 'all') other.checked = false;
                    });
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) e.target.checked = true;
                }
            } else {
                if (checked) {
                    const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                    if (allCb) allCb.checked = false;
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) {
                        const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                        if (allCb) allCb.checked = true;
                    }
                }
            }
            updateGradeTriggerText();
            updateSubjectDropdown(getCheckedGrades());
        });
    });
}

export function bindSubjectCheckboxEvents() {
    const dropdown = document.getElementById('subjectDropdown');
    if (!dropdown) return;
    const checkboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
        cb.replaceWith(cb.cloneNode(true));
    });
    const newCheckboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    newCheckboxes.forEach(cb => {
        cb.addEventListener('change', (e) => {
            const val = e.target.value;
            const checked = e.target.checked;

            if (val === 'all') {
                if (checked) {
                    newCheckboxes.forEach(other => {
                        if (other.value !== 'all') other.checked = false;
                    });
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) e.target.checked = true;
                }
            } else {
                if (checked) {
                    const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                    if (allCb) allCb.checked = false;
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) {
                        const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                        if (allCb) allCb.checked = true;
                    }
                }
            }
            updateSubjectTriggerText();
        });
    });
}

export function updateSubjectDropdown(selectedGrades) {
    const dropdown = document.getElementById('subjectDropdown');
    if (!dropdown) return;

    const prevChecked = getCheckedSubjects();

    let subjects = [];
    if (selectedGrades.includes('all') || selectedGrades.length === 0) {
        const seen = new Set();
        for (const subs of Object.values(GRADE_SUBJECT_MAP)) {
            for (const s of subs) {
                if (!seen.has(s)) { seen.add(s); subjects.push(s); }
            }
        }
    } else {
        const seen = new Set();
        for (const grade of selectedGrades) {
            const subs = GRADE_SUBJECT_MAP[grade] || [];
            for (const s of subs) {
                if (!seen.has(s)) { seen.add(s); subjects.push(s); }
            }
        }
    }

    dropdown.innerHTML = '';

    // Add "Tất cả môn"
    const allLabel = document.createElement('label');
    allLabel.className = 'multiselect-option';
    const allInput = document.createElement('input');
    allInput.type = 'checkbox';
    allInput.value = 'all';
    allInput.checked = prevChecked.includes('all') || prevChecked.length === 0;
    allLabel.appendChild(allInput);
    allLabel.appendChild(document.createTextNode(' Tất cả môn'));
    dropdown.appendChild(allLabel);

    // Add other subjects
    for (const subj of subjects) {
        const label = document.createElement('label');
        label.className = 'multiselect-option';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = subj;
        input.checked = !prevChecked.includes('all') && prevChecked.includes(subj);
        label.appendChild(input);
        label.appendChild(document.createTextNode(' ' + subj));
        dropdown.appendChild(label);
    }

    bindSubjectCheckboxEvents();
    updateSubjectTriggerText();
}

export function getCheckedPoints() {
    const dropdown = document.getElementById('pointDropdown');
    if (!dropdown) return ['all'];
    const checked = Array.from(dropdown.querySelectorAll('input[type="checkbox"]:checked')).map(el => el.value);
    if (checked.length === 0) return ['all'];
    return checked;
}

export function updatePointTriggerText() {
    const trigger = document.getElementById('pointTrigger');
    if (!trigger) return;
    const checked = getCheckedPoints();
    if (checked.includes('all')) {
        trigger.textContent = 'Tất cả điểm';
    } else {
        const labels = checked.map(val => val + 'đ');
        if (labels.length <= 3) {
            trigger.textContent = labels.join(', ');
        } else {
            trigger.textContent = labels.slice(0, 2).join(', ') + '... (' + labels.length + ')';
        }
    }
}

export function bindPointCheckboxEvents() {
    const dropdown = document.getElementById('pointDropdown');
    if (!dropdown) return;
    const checkboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
        cb.replaceWith(cb.cloneNode(true));
    });
    const newCheckboxes = dropdown.querySelectorAll('input[type="checkbox"]');
    newCheckboxes.forEach(cb => {
        cb.addEventListener('change', (e) => {
            const val = e.target.value;
            const checked = e.target.checked;

            if (val === 'all') {
                if (checked) {
                    newCheckboxes.forEach(other => {
                        if (other.value !== 'all') other.checked = false;
                    });
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) e.target.checked = true;
                }
            } else {
                if (checked) {
                    const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                    if (allCb) allCb.checked = false;
                } else {
                    const anyChecked = Array.from(newCheckboxes).some(other => other.value !== 'all' && other.checked);
                    if (!anyChecked) {
                        const allCb = Array.from(newCheckboxes).find(other => other.value === 'all');
                        if (allCb) allCb.checked = true;
                    }
                }
            }
            updatePointTriggerText();
        });
    });
}

export function initMultiSelects() {
    const gradeMs = document.getElementById('gradeMultiselect');
    const gradeTrigger = document.getElementById('gradeTrigger');
    const subjectMs = document.getElementById('subjectMultiselect');
    const subjectTrigger = document.getElementById('subjectTrigger');
    const pointMs = document.getElementById('pointMultiselect');
    const pointTrigger = document.getElementById('pointTrigger');

    if (gradeTrigger && gradeMs) {
        gradeTrigger.replaceWith(gradeTrigger.cloneNode(true));
        const newGradeTrigger = document.getElementById('gradeTrigger');
        newGradeTrigger.addEventListener('click', (e) => {
            e.stopPropagation();
            gradeMs.classList.toggle('active');
            if (subjectMs) subjectMs.classList.remove('active');
            if (pointMs) pointMs.classList.remove('active');
        });
    }

    if (subjectTrigger && subjectMs) {
        subjectTrigger.replaceWith(subjectTrigger.cloneNode(true));
        const newSubjectTrigger = document.getElementById('subjectTrigger');
        newSubjectTrigger.addEventListener('click', (e) => {
            e.stopPropagation();
            subjectMs.classList.toggle('active');
            if (gradeMs) gradeMs.classList.remove('active');
            if (pointMs) pointMs.classList.remove('active');
        });
    }

    if (pointTrigger && pointMs) {
        pointTrigger.replaceWith(pointTrigger.cloneNode(true));
        const newPointTrigger = document.getElementById('pointTrigger');
        newPointTrigger.addEventListener('click', (e) => {
            e.stopPropagation();
            pointMs.classList.toggle('active');
            if (gradeMs) gradeMs.classList.remove('active');
            if (subjectMs) subjectMs.classList.remove('active');
        });
    }

    document.addEventListener('click', (e) => {
        if (gradeMs && !gradeMs.contains(e.target)) {
            gradeMs.classList.remove('active');
        }
        if (subjectMs && !subjectMs.contains(e.target)) {
            subjectMs.classList.remove('active');
        }
        if (pointMs && !pointMs.contains(e.target)) {
            pointMs.classList.remove('active');
        }
    });

    bindGradeCheckboxEvents();
    updateGradeTriggerText();
    updateSubjectDropdown(getCheckedGrades());
    bindPointCheckboxEvents();
    updatePointTriggerText();
}

export function getAdvancedModeTexts(isPro, advancedEnabled) {
    if (isPro) {
        return advancedEnabled
            ? { name: 'AI Reasoning Pro', desc: 'Phân tích nhiều bước và giải chi tiết' }
            : { name: 'AI Reasoning Standard', desc: 'Cân bằng tốc độ và độ chính xác' };
    }
    return advancedEnabled
        ? { name: 'AI Pro', desc: 'Khả năng lập luận nâng cao' }
        : { name: 'AI Standard', desc: 'Trả lời nhanh và chính xác' };
}

const AI_TONE_SVGS = {
    standard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
    pro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"></path><path d="M19 15l.9 2.1 2.1.9-2.1.9L19 21l-.9-2.1-2.1-.9 2.1-.9L19 15z"></path></svg>',
    ultra: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 0-4 4v1a3 3 0 0 0-3 3c0 1.3.8 2.4 2 2.8V15a3 3 0 0 0 3 3h1"></path><path d="M12 2a4 4 0 0 1 4 4v1a3 3 0 0 1 3 3c0 1.3-.8 2.4-2 2.8V15a3 3 0 0 1-3 3h-1"></path><line x1="12" y1="6" x2="12" y2="21"></line></svg>',
    auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"></path></svg>'
};

const MODEL_BRAND_SVGS = {
    google: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 2C12.7 7.1 16.9 11.3 22 12c-5.1.7-9.3 4.9-10 10-.7-5.1-4.9-9.3-10-10 5.1-.7 9.3-4.9 10-10Z" fill="#60A5FA"/></svg>',
    deepseek: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 14c1.5-5 6-8 10.5-8 2.8 0 5.3 1.3 6.8 3.5.7 1 .4 2.5-.7 3.2-1.2.8-2.2 1.8-2.6 3.3-.6 2.1-2.7 3.5-5.3 3.5C7 19.5 3.6 17.3 3 14Z" fill="#3B82F6"/><circle cx="14.5" cy="10.5" r="1.2" fill="#E0F2FE"/></svg>',
    anthropic: '<svg viewBox="0 0 24 24" fill="none"><path d="M13.8 4h2.5L22 20h-2.7l-1.3-3.7h-5.8L10.9 20H8.3L13.8 4Zm-.8 10.1h4.1L15 8.1l-2 6ZM2 20 7.7 4h2.5l-2 5.6L4.6 20H2Z" fill="#F59E0B"/></svg>',
    openai: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="#10B981" stroke-width="2"/><path d="M12 4.5v15M5.5 8.2l13 7.6M18.5 8.2l-13 7.6" stroke="#10B981" stroke-width="1.5" stroke-linecap="round"/></svg>',
    qwen: '<svg viewBox="0 0 24 24" fill="none"><polygon points="12,2.5 20.5,7.2 20.5,16.8 12,21.5 3.5,16.8 3.5,7.2" stroke="#A78BFA" stroke-width="2" fill="rgba(167,139,250,0.16)"/><circle cx="12" cy="12" r="2.8" fill="#A78BFA"/></svg>',
    kimi: '<svg viewBox="0 0 24 24" fill="none"><path d="M17.5 14.5A6.5 6.5 0 0 1 9.5 6.5c0-.9.2-1.8.5-2.5A8 8 0 1 0 20 14c-.7.3-1.6.5-2.5.5Z" fill="#38BDF8"/></svg>',
    zai: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 6h14l-9.5 12H19" stroke="#2DD4BF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    nvidia: '<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="3.5" fill="#76B900" fill-opacity="0.22" stroke="#84CC16" stroke-width="1.8"/><path d="M7.5 15.5c2-4.8 6.5-5.5 9-2.8-1.8 2.8-5.3 3.4-9 2.8Z" fill="#84CC16"/></svg>',
    groq: '<svg viewBox="0 0 24 24" fill="none"><polygon points="13,2 4,14 11,14 10,22 20,10 13,10" fill="#FB923C"/></svg>',
    openrouter: '<svg viewBox="0 0 24 24" fill="none"><circle cx="6.5" cy="12" r="2.5" fill="#38BDF8"/><circle cx="17.5" cy="6.5" r="2.5" fill="#38BDF8"/><circle cx="17.5" cy="17.5" r="2.5" fill="#38BDF8"/><path d="M8.8 11l6.4-3.4M8.8 13l6.4 3.4" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round"/></svg>',
    beeknoee: '<svg viewBox="0 0 24 24" fill="none"><polygon points="12,3 19.5,7.5 19.5,16.5 12,21 4.5,16.5 4.5,7.5" stroke="#FBBF24" stroke-width="2" fill="rgba(251,191,36,0.18)"/><circle cx="12" cy="12" r="2.4" fill="#FBBF24"/></svg>',
    ifm: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="#34D399" stroke-width="2"/><path d="M7 14.5c2.8-5.5 7.2-5.5 10 0" stroke="#34D399" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="9.5" r="2" fill="#34D399"/></svg>'
};

export function inferBrandFromModelId(brandOrModelId = '') {
    const raw = String(brandOrModelId || '').trim().toLowerCase();
    if (MODEL_BRAND_SVGS[raw]) return raw;
    if (raw.includes('claude') || raw.includes('haiku') || raw.includes('sonnet') || raw.includes('opus')) return 'anthropic';
    if (raw.includes('gpt') || raw.includes('luna') || raw.includes('terra') || raw.includes('sol')) return 'openai';
    if (raw.includes('deepseek')) return 'deepseek';
    if (raw.includes('qwen')) return 'qwen';
    if (raw.includes('kimi')) return 'kimi';
    if (raw.includes('glm') || raw.includes('zai')) return 'zai';
    if (raw.includes('nvidia') || raw.includes('nemotron')) return 'nvidia';
    if (raw.includes('groq')) return 'groq';
    if (raw.includes('openrouter')) return 'openrouter';
    if (raw.includes('bee')) return 'beeknoee';
    if (raw.includes('k2-horizon') || raw === 'ifm' || raw.startsWith('ifm/')) return 'ifm';
    return 'google';
}

export function getModelBrandLogoSvg(brandOrModelId = '') {
    const key = inferBrandFromModelId(brandOrModelId);
    return MODEL_BRAND_SVGS[key] || MODEL_BRAND_SVGS.google;
}

const AI_CHECK_SVG = '<svg class="ai-model-option-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

function getAiModelOptions(isPro, showAutoRouter, extUser = null) {
    const options = [];
    if (showAutoRouter) {
        options.push({
            id: 'auto',
            tone: 'auto',
            title: 'Auto',
            kind: 'tier'
        });
    }
    if (isPro) {
        options.push(
            {
                id: 'proStandard',
                tone: 'standard',
                title: 'AI Reasoning Standard',
                kind: 'tier'
            },
            {
                id: 'proAdvanced',
                tone: 'pro',
                title: 'AI Reasoning Pro',
                kind: 'tier'
            },
            {
                id: 'proReasoning',
                tone: 'ultra',
                title: 'AI Reasoning Ultra',
                kind: 'tier'
            }
        );
    } else {
        options.push(
            {
                id: 'freeStandard',
                tone: 'standard',
                title: 'AI Standard',
                kind: 'tier'
            },
            {
                id: 'freeAdvanced',
                tone: 'pro',
                title: 'AI Pro',
                kind: 'tier'
            }
        );
    }

    if (isStaffUser(extUser) && Array.isArray(extUser?.staffModels) && extUser.staffModels.length > 0) {
        for (const m of extUser.staffModels) {
            if (!m?.id) continue;
            const label = `${m.name || m.id} (${m.providerLabel || m.provider || 'AI'})`;
            options.push({
                id: `direct:${m.id}`,
                tone: 'brand',
                title: label,
                kind: 'direct',
                directModel: {
                    id: m.id,
                    provider: m.provider || 'gemini',
                    name: m.name || m.id,
                    providerLabel: m.providerLabel || m.provider || 'AI',
                    brand: m.brand || inferBrandFromModelId(m.id)
                }
            });
        }
    }
    return options;
}

function resolveSelectedAiOptionId(isPro, showAutoRouter, extUser = null, options = []) {
    if (isStaffUser(extUser) && louisagaDirectModel?.id) {
        const directId = `direct:${louisagaDirectModel.id}`;
        if (options.some(o => o.id === directId)) return directId;
    }
    if (showAutoRouter && louisagaAutoRouterMode) return 'auto';
    if (isPro) {
        if (louisagaReasoningAdvance) return 'proReasoning';
        return louisagaAdvancedMode ? 'proAdvanced' : 'proStandard';
    }
    return louisagaAdvancedMode ? 'freeAdvanced' : 'freeStandard';
}

let aiModelOutsideClickBound = false;

export function updateModelDropdown(extUser = null, _isRunning = false, _isVoteRunning = false, _isDailyQuizRunning = false) {
    const isPro = Boolean(extUser && extUser.isPro);
    const modelEl = document.getElementById('aiModel');
    const modelFormCol = modelEl ? modelEl.closest('.form-col') : null;
    if (modelFormCol) modelFormCol.style.display = 'none';

    let container = document.getElementById('louisagaAdvancedToggle');
    if (!container) {
        container = document.createElement('div');
        container.id = 'louisagaAdvancedToggle';
        container.className = 'form-col';
        container.style.marginBottom = '10px';
        const promptCol = document.getElementById('customPrompt')?.closest('.form-col');
        if (promptCol && promptCol.parentNode) {
            promptCol.parentNode.insertBefore(container, promptCol);
        } else {
            const configCard = document.getElementById('configCard');
            if (configCard) configCard.appendChild(container);
        }
    }
    container.style.display = 'block';

    const showAutoRouter = isAutoRouterAvailableForUser(extUser);
    const options = getAiModelOptions(isPro, showAutoRouter, extUser);
    let activeId = resolveSelectedAiOptionId(isPro, showAutoRouter, extUser, options);
    const activeOpt = options.find(opt => opt.id === activeId) || options[0];
    activeId = activeOpt.id;

    const getOptIconHtml = (opt) => {
        if (opt?.kind === 'direct' && opt?.directModel) {
            return getModelBrandLogoSvg(opt.directModel.brand || opt.directModel.id);
        }
        return AI_TONE_SVGS[opt?.tone] || AI_TONE_SVGS.standard;
    };

    const getOptTitleHtml = (opt) => {
        if (opt?.kind === 'direct' && opt?.directModel) {
            return `${escapeHtml(opt.directModel.name)} <span class="ai-model-provider-tag ai-model-option-provider">(${escapeHtml(opt.directModel.providerLabel)})</span>`;
        }
        return escapeHtml(opt.title);
    };

    const tierOptions = options.filter(o => o.kind !== 'direct');
    const directOptions = options.filter(o => o.kind === 'direct');
    const renderOptionBtn = (opt) => `
        <button type="button"
            class="ai-model-option ${opt.id === activeId ? 'is-selected' : ''}"
            data-ai-option="${escapeHtml(opt.id)}"
            data-tone="${escapeHtml(opt.tone)}"
            role="option"
            aria-selected="${opt.id === activeId ? 'true' : 'false'}">
            <span class="ai-model-option-main">
                <span class="ai-model-option-icon" aria-hidden="true">${getOptIconHtml(opt)}</span>
                <span class="ai-model-option-title">${getOptTitleHtml(opt)}</span>
            </span>
            ${AI_CHECK_SVG}
        </button>`;

    const menuHtml = [
        tierOptions.map(renderOptionBtn).join(''),
        directOptions.length
            ? `<div class="ai-model-menu-divider">Chọn thẳng Model (Admin &amp; CTV)</div>${directOptions.map(renderOptionBtn).join('')}`
            : ''
    ].join('');

    container.innerHTML = `
        <label>🤖 Mô Hình AI</label>
        <div class="ai-model-picker" id="aiModelPicker">
            <button type="button" class="ai-model-trigger" id="aiModelTrigger" data-tone="${escapeHtml(activeOpt.tone)}" aria-haspopup="listbox" aria-expanded="false">
                <span class="ai-model-trigger-left">
                    <span class="ai-model-badge-icon" id="aiModelTriggerIcon" aria-hidden="true">${getOptIconHtml(activeOpt)}</span>
                    <span class="ai-model-trigger-name" id="aiModelTriggerName">${escapeHtml(activeOpt.title)}</span>
                </span>
                <svg class="ai-model-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
            </button>
            <div class="ai-model-menu" id="aiModelMenu" role="listbox" aria-label="Chọn mô hình AI">
                ${menuHtml}
            </div>
        </div>
    `;

    const picker = container.querySelector('#aiModelPicker');
    const trigger = container.querySelector('#aiModelTrigger');
    const triggerIcon = container.querySelector('#aiModelTriggerIcon');
    const triggerName = container.querySelector('#aiModelTriggerName');

    const closePicker = () => {
        if (!picker || !trigger) return;
        picker.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
    };

    const updateStatusText = (opt) => {
        if (trigger && opt) trigger.setAttribute('data-tone', opt.tone);
        if (triggerIcon && opt) triggerIcon.innerHTML = getOptIconHtml(opt);
        if (triggerName && opt) triggerName.textContent = opt.title;
        const statusModel = document.getElementById('statusModel');
        if (statusModel && opt) statusModel.textContent = opt.title;
    };

    const applyOptionSelection = (selectedId) => {
        const selectedOpt = options.find(opt => opt.id === selectedId) || options[0];
        if (selectedOpt?.kind === 'direct' && selectedOpt?.directModel) {
            setLouisagaDirectModel(selectedOpt.directModel);
            setLouisagaAutoRouterMode(false);
            setLouisagaAdvancedMode(false);
            setLouisagaReasoningAdvance(false);
            chrome.storage.local.set({
                louisagaDirectModel: selectedOpt.directModel,
                louisagaAutoRouterMode: false,
                louisagaAdvancedMode: false,
                louisagaReasoningAdvance: false
            });
        } else {
            setLouisagaDirectModel(null);
            setLouisagaAutoRouterMode(selectedOpt.id === 'auto');
            setLouisagaAdvancedMode(selectedOpt.id === 'proAdvanced' || selectedOpt.id === 'freeAdvanced');
            setLouisagaReasoningAdvance(Boolean(isPro && selectedOpt.id === 'proReasoning'));
            chrome.storage.local.set({
                louisagaDirectModel: null,
                louisagaAutoRouterMode,
                louisagaAdvancedMode,
                louisagaReasoningAdvance
            });
        }

        container.querySelectorAll('.ai-model-option').forEach(row => {
            const isMatch = row.getAttribute('data-ai-option') === selectedOpt.id;
            row.classList.toggle('is-selected', isMatch);
            row.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        });
        updateStatusText(selectedOpt);
        closePicker();
    };

    if (trigger && picker) {
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const willOpen = !picker.classList.contains('is-open');
            picker.classList.toggle('is-open', willOpen);
            trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        });
    }

    container.querySelectorAll('.ai-model-option').forEach(row => {
        row.addEventListener('click', (e) => {
            e.stopPropagation();
            const chosenId = row.getAttribute('data-ai-option');
            if (chosenId) applyOptionSelection(chosenId);
        });
    });

    if (!aiModelOutsideClickBound) {
        aiModelOutsideClickBound = true;
        document.addEventListener('click', (e) => {
            const currentPicker = document.getElementById('aiModelPicker');
            const currentTrigger = document.getElementById('aiModelTrigger');
            if (currentPicker && !currentPicker.contains(e.target)) {
                currentPicker.classList.remove('is-open');
                if (currentTrigger) currentTrigger.setAttribute('aria-expanded', 'false');
            }
        });
    }

    updateStatusText(activeOpt);
    if (modelEl) {
        modelEl.innerHTML = '<option value="' + LOUISAGA_DEFAULT_MODEL + '" selected>AI</option>';
    }

    const apiStatus = document.getElementById('apiKeyStatus');
    if (apiStatus) {
        apiStatus.textContent = extUser ? 'API: ✅ Server' : 'API: ⏳ Chưa đăng nhập';
        apiStatus.style.color = extUser ? 'var(--neon-green)' : 'var(--neon-yellow)';
    }
}

// === INTRO ANIMATION ===
export function runIntroAnimation() {
    const overlay = document.getElementById('introOverlay');
    const terminal = document.getElementById('introTerminal');
    const progressBar = document.getElementById('introProgressBar');
    const statusEl = document.getElementById('introStatus');
    const appContainer = document.getElementById('appContainer');

    if (!overlay) return;

    const dismissIntro = () => {
        if (!overlay || overlay.classList.contains('fade-out')) return;
        overlay.classList.add('fade-out');
        if (appContainer) appContainer.classList.remove('hidden-during-intro');
        document.body.classList.remove('intro-active');
        setTimeout(() => { if (overlay.parentNode) overlay.remove(); }, 300);
    };
    overlay.style.cursor = 'pointer';
    overlay.addEventListener('click', dismissIntro);

    for (let i = 0; i < 20; i++) {
        const p = document.createElement('div');
        const isLine = Math.random() > 0.6;
        p.className = 'intro-particle ' + (isLine ? 'line' : 'dot');
        p.style.left = Math.random() * 100 + '%';
        p.style.animationDuration = (2 + Math.random() * 4) + 's';
        p.style.animationDelay = (Math.random() * 4) + 's';
        if (!isLine) {
            const size = (1 + Math.random() * 3) + 'px';
            p.style.width = size;
            p.style.height = size;
        }
        const colors = ['var(--neon-blue)', 'var(--neon-purple)', 'var(--accent-light)', 'var(--neon-green)'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        if (!isLine) {
            p.style.background = color;
            p.style.boxShadow = `0 0 6px ${color}`;
        }
        overlay.appendChild(p);
    }

    const lines = [
        { text: '$ boot --agent hoidap247', cls: 'info', delay: 600 },
        { text: '[OK] Core modules loaded', cls: 'success', delay: 1300 },
        { text: '[OK] Cloud config synced', cls: 'success', delay: 2000 },
        { text: '[..] Initializing AI engine...', cls: 'loading', delay: 2700 },
        { text: '[OK] Neural network connected', cls: 'success', delay: 3400 },
        { text: '[OK] All systems operational', cls: 'success', delay: 4200 },
    ];

    lines.forEach(line => {
        setTimeout(() => {
            if (!terminal) return;
            const div = document.createElement('div');
            div.className = 'line ' + line.cls;
            div.textContent = line.text;
            terminal.appendChild(div);
        }, line.delay);
    });

    let progress = 0;
    const totalDuration = 4800;
    const startTime = performance.now();
    const animateProgress = (now) => {
        const elapsed = now - startTime;
        const t = Math.min(elapsed / totalDuration, 1);
        progress = 1 - Math.pow(1 - t, 3);
        if (progressBar) progressBar.style.width = (progress * 100) + '%';
        if (t < 1) requestAnimationFrame(animateProgress);
    };
    requestAnimationFrame(animateProgress);

    setTimeout(() => { if (statusEl) statusEl.textContent = 'LOADING MODULES...'; }, 800);
    setTimeout(() => { if (statusEl) statusEl.textContent = 'CONNECTING AI ENGINE...'; }, 2000);
    setTimeout(() => { if (statusEl) statusEl.textContent = 'VERIFYING API KEY...'; }, 3200);
    setTimeout(() => { if (statusEl) statusEl.textContent = 'SYSTEM READY'; statusEl.style.color = 'var(--neon-green)'; }, 4200);

    setTimeout(() => {
        overlay.classList.add('fade-out');
        if (appContainer) appContainer.classList.remove('hidden-during-intro');
        document.body.classList.remove('intro-active');
        setTimeout(() => { if (overlay.parentNode) overlay.remove(); }, 1000);
    }, 5000);

    setTimeout(() => {
        if (overlay.parentNode) {
            overlay.remove();
            if (appContainer) appContainer.classList.remove('hidden-during-intro');
            document.body.classList.remove('intro-active');
        }
    }, 6500);
}
