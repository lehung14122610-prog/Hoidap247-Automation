/**
 * HOIDAP247 AUTOMATION — CONTENT SCRIPT
 *
 * Chức năng:
 * 1. Đồng bộ trạng thái Bypass Bộ Lọc Từ Cấm từ Chrome Storage.
 * 2. Targeted Selective Masking: Bảo vệ 100% công thức Toán LaTeX, code block, HTML tags.
 *    Chỉ lách trúng đích các từ cấm / nhạy cảm khi gửi:
 *    - Bình luận & Hỏi chi tiết (Comments)
 *    - Đặt câu hỏi mới (Ask Questions)
 *    - Bài trả lời chính (Answers in TinyMCE / Form)
 * 3. Chèn duy nhất 1 nút "Giải AI" (chuẩn .btn-answer Hoidap247) bên trái mỗi nút "Trả lời"
 *    CHỈ KHI Side Panel extension đang mở; đóng extension là gỡ bỏ sạch toàn bộ nút.
 */
(function () {
    'use strict';

    // Dọn sạch hoàn toàn instance cũ (nếu reload / nạp lại script) trước khi khởi tạo mới
    if (typeof window.__HD247_TEARDOWN__ === 'function') {
        try { window.__HD247_TEARDOWN__(); } catch (_) {}
    }

    // ============ 1. TARGETED SELECTIVE MASKING ============

    const _textMask = (typeof window !== 'undefined' && window.__HD247_TEXT_MASK__) || (typeof globalThis !== 'undefined' && globalThis.__HD247_TEXT_MASK__) || {};
    const processBypassText = _textMask.processBypassText || ((s) => s);

    // ============ 2. STORAGE & STATE MANAGEMENT ============

    let isBypassCommentEnabled = true;

    function isBypassActiveNow() {
        try {
            const domAttr = document.documentElement.getAttribute('data-hd247-bypass-comment');
            if (domAttr !== null) {
                return domAttr === 'true';
            }
            const saved = localStorage.getItem('__HD247_BYPASS_COMMENT__');
            if (saved !== null) {
                return saved === 'true' || saved === '1';
            }
        } catch (e) {}
        return isBypassCommentEnabled === true;
    }

    function syncBypassState(enabled) {
        isBypassCommentEnabled = enabled === true;
        try {
            document.documentElement.setAttribute('data-hd247-bypass-comment', isBypassCommentEnabled ? 'true' : 'false');
        } catch (e) {}
        window.postMessage({ type: 'HD247_BYPASS_COMMENT_SYNC', enabled: isBypassCommentEnabled }, '*');
        try {
            localStorage.setItem('__HD247_BYPASS_COMMENT__', isBypassCommentEnabled ? 'true' : 'false');
        } catch (e) {}
    }

    if (!window.__HD247_BYPASS_BOUND__) {
        window.__HD247_BYPASS_BOUND__ = true;

        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.get(['bypassComment'], (data) => {
                if (data.bypassComment !== undefined) {
                    syncBypassState(data.bypassComment);
                } else {
                    syncBypassState(true);
                }
            });

            chrome.storage.onChanged.addListener((changes, area) => {
                if (area === 'local' && changes.bypassComment !== undefined) {
                    syncBypassState(changes.bypassComment.newValue);
                }
            });
        }

        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
            chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
                if (msg && msg.type === 'HD247_BYPASS_COMMENT_SET') {
                    syncBypassState(msg.enabled);
                    sendResponse && sendResponse({ success: true, enabled: msg.enabled });
                } else if (msg && msg.type === 'HD247_SIDEPANEL_STATE') {
                    if (typeof window.__HD247_ON_PANEL_STATE__ === 'function') {
                        window.__HD247_ON_PANEL_STATE__(Boolean(msg.open));
                    }
                    sendResponse && sendResponse({ ok: true });
                }
            });
        }

        // ============ 3. DOM ELEMENT BYPASS HELPERS ============

        const bypassElementText = (input) => {
            if (!input) return;
            if (input.classList?.contains('mce-content-body') || input.tagName === 'BODY' || input.isContentEditable) {
                return;
            }

            if (input.tagName === 'TEXTAREA' || input.tagName === 'INPUT') {
                const raw = input.value || '';
                if (typeof raw === 'string' && raw.trim()) {
                    const bypassed = processBypassText(raw);
                    if (raw !== bypassed) {
                        const isTextArea = (typeof window.HTMLTextAreaElement !== 'undefined' && input instanceof window.HTMLTextAreaElement) || input.tagName === 'TEXTAREA';
                        const proto = isTextArea ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
                        const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                        try {
                            if (nativeSetter) {
                                nativeSetter.call(input, bypassed);
                            } else {
                                input.value = bypassed;
                            }
                            input.dispatchEvent(new Event('input', { bubbles: true }));
                            input.dispatchEvent(new Event('change', { bubbles: true }));
                            console.log('[Hoidap247 Auto] ⚡ Bypass applied to input/textarea:', bypassed);
                        } catch (err) {
                            console.warn('[Hoidap247 Auto] bypassElementText setter warning:', err);
                        }
                    }
                }
            }
        };

        const bypassTinyMCE = () => {
            try {
                const iframe = document.getElementById('answer_content_ifr') || document.querySelector('iframe.tox-edit-area__iframe');
                if (iframe) {
                    const innerDoc = iframe.contentDocument || iframe.contentWindow?.document;
                    const tinymceBody = innerDoc?.getElementById('tinymce') || innerDoc?.body;
                    if (tinymceBody && tinymceBody.innerHTML) {
                        const rawHtml = tinymceBody.innerHTML;
                        const bypassed = processBypassText(rawHtml);
                        if (rawHtml !== bypassed) {
                            tinymceBody.innerHTML = bypassed;
                            tinymceBody.dispatchEvent(new Event('input', { bubbles: true }));
                            console.log('[Hoidap247 Auto] ⚡ Bypass applied to TinyMCE answer editor');
                        }
                    }
                }
            } catch (e) {}
        };

        const getActiveOrFocusedInputs = () => {
            const list = [];
            const active = document.activeElement;
            if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT') && !active.isContentEditable) {
                list.push(active);
            }
            document.querySelectorAll('textarea, input[type="text"]').forEach(i => {
                if (!i.isContentEditable && i.value && i.value.trim() && !list.includes(i)) {
                    list.push(i);
                }
            });
            return list;
        };

        const findAssociatedInputs = (el) => {
            const inputs = [];
            if (!el) return inputs;

            const commentParent = el.closest('.comment-ques, .bg-comment, .box-comment, .form-comment, .comment-box, .box-reply, .item-comment, .sub-comment, div[id^="cmt_"]');
            if (commentParent) {
                commentParent.querySelectorAll('textarea, input[type="text"]').forEach(i => {
                    if (!i.isContentEditable) inputs.push(i);
                });
                if (inputs.length > 0) return inputs;
            }

            const questionParent = el.closest('#form_question, .form-ask-ques, .box-ask-ques, .modal-ask-ques, .form-create-question, .form-add-question, .form-question');
            if (questionParent) {
                questionParent.querySelectorAll('textarea, input[type="text"]').forEach(i => {
                    if (!i.isContentEditable) inputs.push(i);
                });
                if (inputs.length > 0) return inputs;
            }

            const answerParent = el.closest('#form_answer, .answer-form, .form-answer, .box-answer, .box-answering');
            if (answerParent) {
                answerParent.querySelectorAll('textarea, input[type="text"]').forEach(i => {
                    if (!i.isContentEditable) inputs.push(i);
                });
                if (inputs.length > 0) return inputs;
            }

            return getActiveOrFocusedInputs();
        };

        // ============ 4. CAPTURE-PHASE EVENT INTERCEPTORS ============

        document.addEventListener('click', (e) => {
            if (!isBypassActiveNow()) return;

            const commentBtn = e.target.closest('.submit-commt, [class*="submit-comm"], .box-comment .send-comment, .form-comment .btn-comment, .comment-box [class*="send"], .box-comment button[type="submit"], .box-comment a.btn-send, .box-comment i.fa-paper-plane, .box-reply .send-comment, img[src*="icon-send-cmt"], .comment-ques [class*="send"]');
            if (commentBtn) {
                findAssociatedInputs(commentBtn).forEach(input => bypassElementText(input));
                return;
            }

            const questionBtn = e.target.closest('.btn-add-ques, .btn-question, #btn_question, .btn-create-ques, [class*="btn-ask"], .form-ask-ques button[type="submit"], #form_question button[type="submit"], .float-btn-question');
            if (questionBtn) {
                findAssociatedInputs(questionBtn).forEach(input => bypassElementText(input));
                return;
            }

            const answerBtn = e.target.closest('.btn-answer, #btn_answer, .btn-send-answer, .btn-submit-answer, [class*="submit-answer"], #form_answer button[type="submit"]');
            if (answerBtn && !answerBtn.classList.contains('hd247-ai-solve-btn')) {
                bypassTinyMCE();
                findAssociatedInputs(answerBtn).forEach(input => bypassElementText(input));
                return;
            }
        }, true);

        document.addEventListener('keydown', (e) => {
            if (!isBypassActiveNow()) return;
            if (e.key === 'Enter' && !e.shiftKey) {
                const input = e.target;
                if (input && (input.tagName === 'TEXTAREA' || input.tagName === 'INPUT')) {
                    if (!input.isContentEditable && input.id !== 'answer_content') {
                        bypassElementText(input);
                    }
                }
            }
        }, true);

        document.addEventListener('submit', (e) => {
            if (!isBypassActiveNow()) return;
            bypassTinyMCE();
            const form = e.target;
            if (form && typeof form.querySelectorAll === 'function') {
                form.querySelectorAll('textarea, input[type="text"]').forEach(i => {
                    if (!i.isContentEditable && i.id !== 'answer_content') {
                        bypassElementText(i);
                    }
                });
            }
        }, true);

        document.addEventListener('paste', (e) => {
            if (!isBypassActiveNow()) return;
            const target = e.target;
            if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') && !target.isContentEditable) {
                setTimeout(() => {
                    bypassElementText(target);
                }, 60);
            }
        }, true);
    }

    // ============ 5. NÚT "GIẢI AI" CẠNH NÚT "TRẢ LỜI" (CHỈ HIỆN KHI EXTENSION ĐANG MỞ) ============

    const INSTANCE_GEN = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let _sidePanelOpen = false;
    let _isInjecting = false;
    let _disposed = false;
    let _aiBtnInjectTimer = null;
    let _observer = null;
    let _healthInterval = null;
    const _initTimers = [];

    function ensureAiSolveBtnStyles() {
        let style = document.getElementById('hd247-ai-btn-styles');
        if (!style) {
            style = document.createElement('style');
            style.id = 'hd247-ai-btn-styles';
            (document.head || document.documentElement).appendChild(style);
        }
        style.textContent = `
            .hd247-ai-solve-btn {
                display: inline-block !important;
                float: right !important;
                margin-right: 8px !important;
                cursor: pointer;
                user-select: none;
            }
            .hd247-ai-solve-btn.is-loading {
                opacity: 0.65;
                pointer-events: none;
            }
        `;
    }

    function removeAllAiSolveButtons() {
        _isInjecting = true;
        try {
            document.querySelectorAll('.hd247-ai-solve-btn').forEach(btn => btn.remove());
        } finally {
            _isInjecting = false;
        }
    }

    function extractQuestionIdFromCard(anchor, cardEl) {
        const directHref = anchor.getAttribute('href') || anchor.href || '';
        const directMatch = directHref.match(/\/(?:cau-hoi|answer_question)\/(\d+)/i);
        if (directMatch) return directMatch[1];

        if (cardEl && typeof cardEl.querySelector === 'function') {
            const qLink = cardEl.querySelector('a[href*="/cau-hoi/"], a[href*="/answer_question/"]');
            const linkHref = qLink ? (qLink.getAttribute('href') || qLink.href || '') : '';
            const linkMatch = linkHref.match(/\/(?:cau-hoi|answer_question)\/(\d+)/i);
            if (linkMatch) return linkMatch[1];
        }
        return '';
    }

    function isCardLockedOrFull(cardEl, answerAnchor) {
        if (!answerAnchor) return true;
        if (answerAnchor.matches('.btn-disabled, .lock-answer, .btn-full-answer, [disabled]')) return true;
        if (!cardEl) return false;
        const text = (cardEl.textContent || '').toLowerCase();
        if (text.includes('đã có đủ') || text.includes('đã trả lời đầy đủ') || text.includes('hết lượt trả lời')) return true;
        const ansMatch = text.match(/(\d+)\s*câu trả lời/);
        if (ansMatch && parseInt(ansMatch[1], 10) >= 2) return true;
        return false;
    }

    function isRuntimeAlive() {
        try {
            return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
        } catch (_) {
            return false;
        }
    }

    function injectAiSolveButtons() {
        if (_disposed || !document.body) return;
        if (!isRuntimeAlive() || !_sidePanelOpen) {
            removeAllAiSolveButtons();
            return;
        }

        _isInjecting = true;
        try {
            ensureAiSolveBtnStyles();

            // Dọn mọi nút Giải AI mồ côi từ phiên bản script trước (nếu có) trên toàn DOM
            document.querySelectorAll('.hd247-ai-solve-btn').forEach(btn => {
                if (btn.dataset.gen !== INSTANCE_GEN) btn.remove();
            });

            const answerBtns = document.querySelectorAll('a.btn-answer, button.btn-answer');
            for (const anchor of answerBtns) {
                if (anchor.classList.contains('hd247-ai-solve-btn')) continue;
                if (anchor.closest('#form_answer, .answer-form, .form-answer, .box-answering, header, nav, footer')) continue;

                const labelText = (anchor.textContent || '').trim().toLowerCase();
                if (!labelText.includes('trả lời')) continue;

                const parent = anchor.parentElement;
                if (!parent) continue;

                const cardEl = anchor.closest('.h-question, .item-question, .box-question, .question-item, .item-quesion, li, article') || parent;
                const qId = extractQuestionIdFromCard(anchor, cardEl);
                const existingBtns = Array.from(parent.querySelectorAll(':scope > .hd247-ai-solve-btn'));

                if (!qId || isCardLockedOrFull(cardEl, anchor)) {
                    existingBtns.forEach(b => b.remove());
                    continue;
                }

                // Đảm bảo chỉ có ĐÚNG 1 nút Giải AI nằm ngay sau anchor (bên trái Trả lời nhờ float: right)
                if (
                    existingBtns.length === 1 &&
                    anchor.nextElementSibling === existingBtns[0] &&
                    existingBtns[0].dataset.gen === INSTANCE_GEN &&
                    existingBtns[0].dataset.qid === qId
                ) {
                    continue;
                }

                existingBtns.forEach(b => b.remove());

                const aiBtn = document.createElement('a');
                aiBtn.href = 'javascript:void(0)';
                aiBtn.className = 'btn-answer fr hd247-ai-solve-btn';
                aiBtn.setAttribute('role', 'button');
                aiBtn.dataset.qid = qId;
                aiBtn.dataset.gen = INSTANCE_GEN;
                aiBtn.textContent = 'Giải AI';
                aiBtn.title = `Dùng AI giải ngay câu hỏi #${qId}`;

                aiBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isRuntimeAlive()) {
                        removeAllAiSolveButtons();
                        return;
                    }
                    if (aiBtn.classList.contains('is-loading')) return;
                    aiBtn.classList.add('is-loading');
                    aiBtn.textContent = 'Đang mở...';
                    setTimeout(() => {
                        aiBtn.classList.remove('is-loading');
                        aiBtn.textContent = 'Giải AI';
                    }, 3000);

                    try {
                        const p = chrome.runtime.sendMessage({
                            action: 'HD247_SOLVE_SINGLE_QUESTION',
                            questionId: qId
                        });
                        if (p && typeof p.catch === 'function') p.catch(() => {});
                    } catch (_) {}
                });

                anchor.insertAdjacentElement('afterend', aiBtn);
            }
        } finally {
            _isInjecting = false;
        }
    }

    function scheduleInjectAiSolveButtons() {
        if (_disposed || _isInjecting) return;
        if (_aiBtnInjectTimer) return;
        _aiBtnInjectTimer = setTimeout(() => {
            _aiBtnInjectTimer = null;
            injectAiSolveButtons();
        }, 120);
    }

    function handlePanelStateChange(isOpen) {
        if (_disposed) return;
        _sidePanelOpen = Boolean(isOpen);
        if (_sidePanelOpen) {
            injectAiSolveButtons();
        } else {
            removeAllAiSolveButtons();
        }
    }

    window.__HD247_ON_PANEL_STATE__ = handlePanelStateChange;

    function syncInitialPanelState() {
        if (_disposed) return;
        if (!isRuntimeAlive()) {
            handlePanelStateChange(false);
            return;
        }
        try {
            chrome.runtime.sendMessage({ action: 'HD247_GET_PANEL_STATE' }, (res) => {
                if (_disposed) return;
                if (chrome.runtime && chrome.runtime.lastError) {
                    handlePanelStateChange(false);
                    return;
                }
                handlePanelStateChange(Boolean(res && res.open));
            });
        } catch (_) {
            handlePanelStateChange(false);
        }
    }

    function teardown() {
        _disposed = true;
        if (_aiBtnInjectTimer) {
            clearTimeout(_aiBtnInjectTimer);
            _aiBtnInjectTimer = null;
        }
        while (_initTimers.length) {
            clearTimeout(_initTimers.pop());
        }
        if (_healthInterval) {
            clearInterval(_healthInterval);
            _healthInterval = null;
        }
        if (_observer) {
            try { _observer.disconnect(); } catch (_) {}
            _observer = null;
        }
        removeAllAiSolveButtons();
    }

    window.__HD247_TEARDOWN__ = teardown;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncInitialPanelState, { once: true });
    } else {
        syncInitialPanelState();
    }

    _initTimers.push(
        setTimeout(() => { if (_sidePanelOpen) injectAiSolveButtons(); }, 400),
        setTimeout(() => { if (_sidePanelOpen) injectAiSolveButtons(); }, 1200),
        setTimeout(() => { if (_sidePanelOpen) injectAiSolveButtons(); }, 2500)
    );

    if (typeof MutationObserver !== 'undefined') {
        const startObserver = () => {
            if (_disposed || !document.body) return;
            const obs = new MutationObserver((mutations) => {
                if (_disposed || _isInjecting) return;
                if (!isRuntimeAlive()) {
                    teardown();
                    return;
                }
                if (!_sidePanelOpen) return;
                for (const m of mutations) {
                    if ((m.addedNodes && m.addedNodes.length > 0) || (m.removedNodes && m.removedNodes.length > 0)) {
                        scheduleInjectAiSolveButtons();
                        break;
                    }
                }
            });
            obs.observe(document.body, { childList: true, subtree: true });
            _observer = obs;
        };
        if (document.body) startObserver();
        else document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    }

    // Nếu extension bị tắt/gỡ bỏ giữa chừng, lập tức gỡ bỏ nút khỏi trang web
    _healthInterval = setInterval(() => {
        if (!isRuntimeAlive()) {
            teardown();
        }
    }, 2500);

    console.log('[Hoidap247 Auto] 🚀 Content Script active (Selective Masking + Lifecycle-Synced Giải AI Button)!');
})();
