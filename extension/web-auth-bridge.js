/**
 * WEB AUTH BRIDGE CONTENT SCRIPT (ISOLATED WORLD) — Hoidap247 Automation
 * Cầu nối xác thực an toàn giữa Website chính (https://hoidap247automation.netlify.app)
 * và Extension Background Service Worker. Không phụ thuộc cứng vào externally_connectable hay Extension ID.
 */
(() => {
    const WEB_ORIGIN = 'https://hoidap247automation.netlify.app';
    if (window.location.origin !== WEB_ORIGIN) return;

    // Teardown instance cũ nếu extension vừa reload / re-inject vào tab đang mở
    if (typeof window.__HD247_WEB_BRIDGE_TEARDOWN__ === 'function') {
        try { window.__HD247_WEB_BRIDGE_TEARDOWN__(); } catch (_) {}
    }

    const SOURCE_WEB = 'HD247_WEB_APP';
    const SOURCE_BRIDGE = 'HD247_EXT_BRIDGE';
    let destroyed = false;

    function getExtMeta() {
        try {
            const manifest = chrome.runtime?.getManifest ? chrome.runtime.getManifest() : null;
            return {
                extId: chrome.runtime?.id || '',
                version: manifest?.version || ''
            };
        } catch (_) {
            return { extId: '', version: '' };
        }
    }

    function postToWeb(payload) {
        if (destroyed) return;
        try {
            window.postMessage({ source: SOURCE_BRIDGE, ...payload }, WEB_ORIGIN);
        } catch (_) {}
    }

    function forwardToBackground(message, replyType, requestId) {
        try {
            if (!chrome?.runtime?.id || !chrome.runtime.sendMessage) {
                postToWeb({
                    type: replyType,
                    requestId,
                    success: false,
                    error: 'Extension chưa sẵn sàng hoặc đã tải lại.'
                });
                return;
            }
            chrome.runtime.sendMessage(message, (response) => {
                if (chrome.runtime.lastError) {
                    postToWeb({
                        type: replyType,
                        requestId,
                        success: false,
                        error: chrome.runtime.lastError.message || 'Mất kết nối với Extension.'
                    });
                    return;
                }
                const meta = getExtMeta();
                if (response === undefined || response === null) {
                    postToWeb({
                        type: replyType,
                        requestId,
                        success: false,
                        noResponse: true,
                        extId: meta.extId,
                        version: meta.version
                    });
                    return;
                }
                postToWeb({
                    type: replyType,
                    requestId,
                    ...(typeof response === 'object' ? response : { success: Boolean(response) }),
                    extId: meta.extId,
                    version: meta.version
                });
            });
        } catch (err) {
            postToWeb({
                type: replyType,
                requestId,
                success: false,
                error: err?.message || 'Lỗi cầu nối Extension.'
            });
        }
    }

    function onWindowMessage(event) {
        if (destroyed) return;
        if (event.source !== window || event.origin !== WEB_ORIGIN) return;
        const msg = event.data;
        if (!msg || typeof msg !== 'object' || msg.source !== SOURCE_WEB) return;

        const requestId = typeof msg.requestId === 'string' ? msg.requestId.slice(0, 64) : '';

        switch (msg.type) {
            case 'HD247_EXT_PING': {
                const meta = getExtMeta();
                if (!meta.extId) return;
                postToWeb({
                    type: 'HD247_EXT_PONG',
                    requestId,
                    installed: true,
                    extId: meta.extId,
                    version: meta.version
                });
                break;
            }
            case 'HD247_EXT_AUTH_SYNC': {
                forwardToBackground(
                    {
                        action: 'HD247_WEB_AUTH_SYNC',
                        data: msg.data || null,
                        state: typeof msg.state === 'string' ? msg.state : '',
                        mode: typeof msg.mode === 'string' ? msg.mode : 'interactive',
                        reason: typeof msg.reason === 'string' ? msg.reason : 'web_login',
                        userInitiated: Boolean(msg.userInitiated)
                    },
                    'HD247_EXT_AUTH_ACK',
                    requestId
                );
                break;
            }
            case 'HD247_EXT_AUTH_LOGOUT': {
                forwardToBackground(
                    {
                        action: 'HD247_WEB_AUTH_LOGOUT',
                        reason: typeof msg.reason === 'string' ? msg.reason : 'web_logout'
                    },
                    'HD247_EXT_AUTH_ACK',
                    requestId
                );
                break;
            }
            case 'HD247_EXT_FOCUS_HOIDAP': {
                forwardToBackground(
                    {
                        action: 'HD247_WEB_FOCUS_HOIDAP',
                        closeAuthTab: msg.closeAuthTab !== false
                    },
                    'HD247_EXT_FOCUS_ACK',
                    requestId
                );
                break;
            }
            default:
                break;
        }
    }

    window.addEventListener('message', onWindowMessage);

    window.__HD247_WEB_BRIDGE_TEARDOWN__ = () => {
        destroyed = true;
        window.removeEventListener('message', onWindowMessage);
    };

    // Chủ động báo hiệu Extension đã sẵn sàng cho app.js
    const initialMeta = getExtMeta();
    if (initialMeta.extId) {
        postToWeb({
            type: 'HD247_EXT_BRIDGE_READY',
            installed: true,
            extId: initialMeta.extId,
            version: initialMeta.version
        });
    }
})();
