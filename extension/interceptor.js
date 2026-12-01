/**
 * HOIDAP247 AUTOMATION — NETWORK INTERCEPTOR (MAIN JAVASCRIPT WORLD)
 * 
 * Runs at document_start in the MAIN world of Hoidap247.
 * Hooks window.fetch and XMLHttpRequest to transparently replace forbidden words
 * with Cyrillic homoglyphs and zero-width spaces (\u200B) whenever comments are posted.
 */

(function() {
    'use strict';

    let _bypassEnabled = true; // Default enabled

    // Try reading saved setting
    try {
        const saved = localStorage.getItem('__HD247_BYPASS_COMMENT__');
        if (saved !== null) {
            _bypassEnabled = (saved === 'true' || saved === '1');
        }
    } catch(e) {}

    // Use unified text masking engine from shared/text-mask.js
    const _textMask = (typeof window !== 'undefined' && window.__HD247_TEXT_MASK__) || (typeof globalThis !== 'undefined' && globalThis.__HD247_TEXT_MASK__) || {};
    const _map = _textMask.HOMOGLYPH_MAP || {};
    const maskBannedWord = _textMask.maskBannedWord || ((w) => w);
    const bypassLinksAndUrls = _textMask.bypassLinksAndUrls || ((s) => s);
    const processBypassText = _textMask.processBypassText || ((s) => s);
    const registerBannedWords = _textMask.registerBannedWords || (() => {});

    function isBypassActive() {
        try {
            const domAttr = document.documentElement.getAttribute('data-hd247-bypass-comment');
            if (domAttr !== null) {
                return domAttr === 'true';
            }
            const saved = localStorage.getItem('__HD247_BYPASS_COMMENT__');
            if (saved !== null) {
                return saved === 'true' || saved === '1';
            }
        } catch(e) {}
        return _bypassEnabled === true;
    }

    // Expose utility globally in window for debugging or manual console execution
    window.processBypassComment = processBypassText;
    window.__HD247_BYPASS_COMMENT__ = _bypassEnabled;
    window.__HD247_REGISTER_BANNED_WORDS__ = registerBannedWords;

    // Listen for sync messages from extension content script
    window.addEventListener('message', function(e) {
        if (e.data && e.data.type === 'HD247_BYPASS_COMMENT_SYNC') {
            _bypassEnabled = e.data.enabled === true;
            window.__HD247_BYPASS_COMMENT__ = _bypassEnabled;
            try {
                document.documentElement.setAttribute('data-hd247-bypass-comment', _bypassEnabled ? 'true' : 'false');
                localStorage.setItem('__HD247_BYPASS_COMMENT__', _bypassEnabled ? 'true' : 'false');
            } catch(err) {}
            console.log('[Hoidap247 Auto Interceptor] 💬 Bypass Comment state:', _bypassEnabled);
        }
    });

    // Helper to capture Auth Token
    function captureTokenFromHeaders(headers) {
        if (!headers) return;
        let tok = '';
        if (typeof headers.get === 'function') {
            tok = headers.get('token') || headers.get('Token') || headers.get('Authorization') || '';
        } else if (typeof headers === 'object') {
            tok = headers.token || headers.Token || headers.authorization || headers.Authorization || '';
        }
        if (tok) {
            tok = String(tok).replace(/^Bearer\s+/i, '').trim();
            window.__HD247_AUTH_TOKEN__ = tok;
            try { sessionStorage.setItem('__HD247_AUTH_TOKEN__', tok); } catch(e) {}
        }
    }

    const TARGET_PAYLOAD_KEYS = [
        'content', 'answer_content', 'answer', 'answer_text',
        'question_content', 'comment', 'text', 'message',
        'body', 'comment_content', 'description', 'title',
        'addition_content', 'detail'
    ];

    function sanitizePayloadObject(obj, depth = 0) {
        if (!obj || typeof obj !== 'object' || depth > 2) return obj;
        for (const k of TARGET_PAYLOAD_KEYS) {
            if (typeof obj[k] === 'string' && obj[k].trim()) {
                if (/^data:image\//i.test(obj[k].trim())) continue;
                obj[k] = processBypassText(obj[k]);
            }
        }
        if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
            sanitizePayloadObject(obj.data, depth + 1);
        }
        return obj;
    }

    function isPostingEndpoint(url) {
        if (!url) return false;
        const u = String(url).toLowerCase();
        // Không can thiệp vào các request tải/cắt ảnh đính kèm của Hoidap247
        if (u.includes('upload') || u.includes('crop') || u.includes('media')) return false;
        // 1. Comment endpoints
        if (u.includes('action/comment') || u.includes('/comment') || u.includes('add_comment')) return true;
        // 2. Question endpoints (Đặt câu hỏi mới & chỉnh sửa câu hỏi)
        if (u.includes('action/question') || u.includes('question/create') || u.includes('question/add') || u.includes('question/edit') || u.includes('editingquestion') || u.includes('question/save')) return true;
        // 3. Answer endpoints (Bài trả lời chính & chỉnh sửa câu trả lời)
        if (u.includes('action/answer') || u.includes('answer_question') || u.includes('answer/create') || u.includes('answer/add') || u.includes('answer/edit') || u.includes('editinganswer') || u.includes('answer/save')) return true;
        return false;
    }

    function transformPayload(body, url) {
        if (!isBypassActive() || !body || !isPostingEndpoint(url)) return body;
        try {
            if (typeof body === 'string') {
                try {
                    const parsed = JSON.parse(body);
                    const sanitized = sanitizePayloadObject(parsed);
                    return JSON.stringify(sanitized);
                } catch(e) {
                    const params = new URLSearchParams(body);
                    let changed = false;
                    TARGET_PAYLOAD_KEYS.forEach(k => {
                        if (params.has(k)) {
                            const rawVal = params.get(k);
                            if (typeof rawVal === 'string' && !/^data:image\//i.test(rawVal.trim())) {
                                params.set(k, processBypassText(rawVal));
                                changed = true;
                            }
                        }
                    });
                    return changed ? params.toString() : body;
                }
            } else if (body instanceof FormData) {
                TARGET_PAYLOAD_KEYS.forEach(k => {
                    if (body.has(k)) {
                        const raw = body.get(k);
                        if (typeof raw === 'string' && !/^data:image\//i.test(raw.trim())) {
                            body.set(k, processBypassText(raw));
                        }
                    }
                });
                return body;
            }
        } catch(err) {
            console.warn('[Hoidap247 Auto Interceptor] transformPayload error:', err);
        }
        return body;
    }

    // 1. Hook window.fetch
    const _origFetch = window.fetch;
    window.fetch = async function(resource, init) {
        const url = typeof resource === 'string' ? resource : (resource && resource.url ? resource.url : '');
        try {
            if (init && init.headers) {
                captureTokenFromHeaders(init.headers);
            }

            if (isBypassActive() && init && init.body) {
                init.body = transformPayload(init.body, url);
            }
        } catch(err) {
            console.warn('[Hoidap247 Auto Interceptor] Fetch pre-hook error:', err);
        }

        const res = await _origFetch.apply(this, arguments);

        // Passive Intercept system_config from Fetch to learn banned words and neutralize frontend banned words check
        try {
            const urlStr = String(url);
            if (isBypassActive() && urlStr.includes('system_config')) {
                const origJson = res.json;
                res.json = async function() {
                    const data = await origJson.apply(this, arguments);
                    if (data && data.data && Array.isArray(data.data.list_banned_word)) {
                        registerBannedWords(data.data.list_banned_word);
                        data.data.list_banned_word = [];
                    }
                    return data;
                };
            }
        } catch(e) {}

        // Passive Capture Daily Quiz Responses
        try {
            const urlStr = String(url);
            if (urlStr.includes('DailyQuestion') || urlStr.includes('checkDailyQuestionStatus') || urlStr.includes('startDailyQuestion') || urlStr.includes('answerDailyQuestion')) {
                const clone = res.clone();
                clone.json().then(json => {
                    if (json && json.data) {
                        console.log('[Hoidap247 Auto Interceptor] 🎯 Intercepted Daily Quiz response from Fetch:', urlStr, json);
                        if (urlStr.includes('startDailyQuestion')) {
                            window.__HD247_START_QUESTION__ = json.data;
                            try { sessionStorage.setItem('__HD247_START_QUESTION__', JSON.stringify(json.data)); } catch(e) {}
                        }
                        if (urlStr.includes('answerDailyQuestion')) {
                            window.__HD247_ANSWER_RESULT__ = json.data;
                            try { sessionStorage.setItem('__HD247_ANSWER_RESULT__', JSON.stringify(json.data)); } catch(e) {}
                        }
                        if (urlStr.includes('checkDailyQuestionStatus')) {
                            window.__HD247_TODAY_QUESTION__ = json.data.today_question || json.data;
                            try { sessionStorage.setItem('__HD247_TODAY_QUESTION__', JSON.stringify(json.data.today_question || json.data)); } catch(e) {}
                        }
                    }
                }).catch(() => {});
            }
        } catch(e) {}

        // Passive Capture Answer Submission Success from Fetch
        try {
            const urlStr = String(url);
            if (urlStr.includes('action/answer') || urlStr.includes('answer_question') || urlStr.includes('answer/create') || urlStr.includes('answer/add') || urlStr.includes('answer/save')) {
                if (res.ok) {
                    window.postMessage({
                        type: '__HD247_ANSWER_SUBMITTED__',
                        url: urlStr,
                        timestamp: Date.now()
                    }, '*');
                }
            }
        } catch(e) {}

        return res;
    };

    // 2. Hook XMLHttpRequest
    const _origXhrOpen = XMLHttpRequest.prototype.open;
    const _origXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    const _origXhrSend = XMLHttpRequest.prototype.send;
    const _origResponseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    const _origResponseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');

    if (_origResponseTextDesc && _origResponseTextDesc.get) {
        Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
            get: function() {
                try {
                    if (this.responseType && this.responseType !== 'text') {
                        return _origResponseTextDesc.get.call(this);
                    }
                    const raw = _origResponseTextDesc.get.call(this);
                    if (isBypassActive() && this._hdUrl && String(this._hdUrl).includes('system_config') && typeof raw === 'string') {
                        try {
                            const json = JSON.parse(raw);
                            if (json && json.data && Array.isArray(json.data.list_banned_word)) {
                                registerBannedWords(json.data.list_banned_word);
                                json.data.list_banned_word = [];
                                return JSON.stringify(json);
                            }
                        } catch(e) {}
                    }
                    return raw;
                } catch(e) {
                    return '';
                }
            },
            configurable: true
        });
    }

    if (_origResponseDesc && _origResponseDesc.get) {
        Object.defineProperty(XMLHttpRequest.prototype, 'response', {
            get: function() {
                try {
                    const raw = _origResponseDesc.get.call(this);
                    if (isBypassActive() && this._hdUrl && String(this._hdUrl).includes('system_config')) {
                        if (typeof raw === 'string') {
                            try {
                                const json = JSON.parse(raw);
                                if (json && json.data && Array.isArray(json.data.list_banned_word)) {
                                    registerBannedWords(json.data.list_banned_word);
                                    json.data.list_banned_word = [];
                                    return JSON.stringify(json);
                                }
                            } catch(e) {}
                        } else if (raw && typeof raw === 'object' && raw.data && Array.isArray(raw.data.list_banned_word)) {
                            registerBannedWords(raw.data.list_banned_word);
                            raw.data.list_banned_word = [];
                            return raw;
                        }
                    }
                    return raw;
                } catch(e) {
                    return null;
                }
            },
            configurable: true
        });
    }

    XMLHttpRequest.prototype.open = function(method, url) {
        this._hdUrl = url;
        this._hdMethod = method;
        return _origXhrOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
        try {
            if (header && (header.toLowerCase() === 'token' || header.toLowerCase() === 'authorization')) {
                const tok = String(value).replace(/^Bearer\s+/i, '').trim();
                window.__HD247_AUTH_TOKEN__ = tok;
                try { sessionStorage.setItem('__HD247_AUTH_TOKEN__', tok); } catch(e) {}
            }
        } catch(e) {}
        return _origXhrSetRequestHeader.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function(body) {
        try {
            if (isBypassActive() && body) {
                body = transformPayload(body, this._hdUrl);
            }

            // Passive Capture Daily Quiz Responses from XHR
            const urlStr = String(this._hdUrl || '');
            if (urlStr.includes('DailyQuestion') || urlStr.includes('checkDailyQuestionStatus') || urlStr.includes('startDailyQuestion') || urlStr.includes('answerDailyQuestion')) {
                this.addEventListener('load', function() {
                    try {
                        const json = JSON.parse(this.responseText);
                        if (json && json.data) {
                            console.log('[Hoidap247 Auto Interceptor] 🎯 Intercepted Daily Quiz response from XHR:', urlStr, json);
                            if (urlStr.includes('startDailyQuestion')) {
                                window.__HD247_START_QUESTION__ = json.data;
                                try { sessionStorage.setItem('__HD247_START_QUESTION__', JSON.stringify(json.data)); } catch(e) {}
                            }
                            if (urlStr.includes('answerDailyQuestion')) {
                                window.__HD247_ANSWER_RESULT__ = json.data;
                                try { sessionStorage.setItem('__HD247_ANSWER_RESULT__', JSON.stringify(json.data)); } catch(e) {}
                            }
                            if (urlStr.includes('checkDailyQuestionStatus')) {
                                window.__HD247_TODAY_QUESTION__ = json.data.today_question || json.data;
                                try { sessionStorage.setItem('__HD247_TODAY_QUESTION__', JSON.stringify(json.data.today_question || json.data)); } catch(e) {}
                            }
                        }
                    } catch(e) {}
                });
            }

            // Passive Capture Answer Submission Success from XHR
            if (urlStr.includes('action/answer') || urlStr.includes('answer_question') || urlStr.includes('answer/create') || urlStr.includes('answer/add') || urlStr.includes('answer/save')) {
                this.addEventListener('load', function() {
                    try {
                        if (this.status >= 200 && this.status < 300) {
                            window.postMessage({
                                type: '__HD247_ANSWER_SUBMITTED__',
                                url: urlStr,
                                timestamp: Date.now()
                            }, '*');
                        }
                    } catch(e) {}
                });
            }
        } catch(err) {
            console.warn('[Hoidap247 Auto Interceptor] XHR hook error:', err);
        }
        return _origXhrSend.call(this, body);
    };

    console.log('[Hoidap247 Auto] 🚀 MAIN world network interceptor successfully active!');
})();
