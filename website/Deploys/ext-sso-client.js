/**
 * SHARED EXTENSION SSO CLIENT BRIDGE — Hoidap247 Automation
 * Kênh giao tiếp 2 lớp giữa Website chính (https://hoidap247automation.netlify.app) và Extension:
 *   1. Content Script Bridge (web-auth-bridge.js) qua window.postMessage khóa origin
 *   2. Fallback chrome.runtime.sendMessage (externally_connectable)
 */
(() => {
    const EXT_DEFAULT_ID = 'jgljbhknailihdkogggcakbagbnbhhfg';
    const EXT_BACKEND_URL = 'https://hoidap-backend.lehung14122610.workers.dev';
    const SOURCE_WEB = 'HD247_WEB_APP';
    const SOURCE_BRIDGE = 'HD247_EXT_BRIDGE';

    const _bridgePending = new Map();
    let _extBridgeDetected = false;
    let _extBridgeMeta = { extId: EXT_DEFAULT_ID, version: '' };

    function isValidExtId(id) {
        return typeof id === 'string' && /^[a-p]{32}$/.test(id.trim());
    }

    window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        const msg = event.data;
        if (!msg || typeof msg !== 'object' || msg.source !== SOURCE_BRIDGE) return;

        if (msg.type === 'HD247_EXT_BRIDGE_READY' || msg.type === 'HD247_EXT_PONG') {
            _extBridgeDetected = true;
            if (isValidExtId(msg.extId)) _extBridgeMeta.extId = msg.extId.trim();
            if (msg.version) _extBridgeMeta.version = String(msg.version);
        }

        if (msg.requestId && _bridgePending.has(msg.requestId)) {
            const pending = _bridgePending.get(msg.requestId);
            _bridgePending.delete(msg.requestId);
            clearTimeout(pending.timer);
            pending.resolve(msg);
        }
    });

    function sendBridgeMessage(type, payload = {}, timeoutMs = 2000) {
        return new Promise((resolve) => {
            const requestId = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
            const timer = setTimeout(() => {
                _bridgePending.delete(requestId);
                resolve({ timeout: true });
            }, timeoutMs);
            _bridgePending.set(requestId, { resolve, timer });
            try {
                window.postMessage(
                    { source: SOURCE_WEB, type, requestId, ...payload },
                    window.location.origin
                );
            } catch (err) {
                clearTimeout(timer);
                _bridgePending.delete(requestId);
                resolve({ timeout: true, error: err?.message || 'postMessage failed' });
            }
        });
    }

    function sendExternalExtMessage(extIdOverride, message, timeoutMs = 2000) {
        return new Promise((resolve) => {
            if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
                resolve({ unavailable: true });
                return;
            }
            const targetExtId = isValidExtId(extIdOverride)
                ? extIdOverride.trim()
                : (isValidExtId(_extBridgeMeta.extId) ? _extBridgeMeta.extId : EXT_DEFAULT_ID);

            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                resolve({ timeout: true });
            }, timeoutMs);
            try {
                chrome.runtime.sendMessage(targetExtId, message, (resp) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (chrome.runtime.lastError) {
                        resolve({ unavailable: true, error: chrome.runtime.lastError.message });
                        return;
                    }
                    if (resp === undefined || resp === null) {
                        resolve({ unavailable: true, noResponse: true });
                        return;
                    }
                    resolve(typeof resp === 'object' ? resp : { success: Boolean(resp) });
                });
            } catch (err) {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve({ unavailable: true, error: err?.message });
                }
            }
        });
    }

    function isUsableBridgeReply(resp) {
        return Boolean(
            resp &&
            !resp.timeout &&
            !resp.noResponse &&
            (resp.success === true || Boolean(resp.error))
        );
    }

    async function buildAuthPayload(user) {
        const freshToken = await user.getIdToken(true);
        const authData = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'User'),
            photoURL: user.photoURL || '',
            idToken: freshToken,
            refreshToken: user.refreshToken || '',
            isPro: false,
            proExpiresAt: null,
            role: 'user',
            realRole: 'user',
            acceptedTermsVersion: null
        };

        try {
            const bRes = await fetch(`${EXT_BACKEND_URL}/api/v2/me/bootstrap`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${freshToken}`
                },
                body: JSON.stringify({
                    displayName: authData.displayName,
                    photoURL: authData.photoURL
                })
            });
            if (bRes.ok) {
                const bData = await bRes.json();
                const profile = bData.profile || {};
                if (profile.isBanned) {
                    const bannedErr = new Error('Tài khoản của bạn đã bị khóa sử dụng. Vui lòng liên hệ Quản trị viên.');
                    bannedErr.isBanned = true;
                    throw bannedErr;
                }
                const role = bData.role || profile.role || 'user';
                const isUncapped = role === 'superadmin' || role === 'admin' || role === 'contributor' || role === 'ctv';
                let isPro = isUncapped || profile.isPro === true;
                if (!isUncapped && isPro && profile.proExpiresAt && new Date(profile.proExpiresAt) <= new Date()) {
                    isPro = false;
                }
                authData.isPro = isPro;
                authData.proExpiresAt = profile.proExpiresAt || null;
                authData.role = role;
                authData.realRole = role;
                authData.acceptedTermsVersion = profile.acceptedTermsVersion || null;
            }
        } catch (err) {
            if (err?.isBanned) throw err;
            console.warn('[HD247ExtBridge] bootstrap warn:', err);
        }

        return authData;
    }

    async function syncAuth(user, { mode = 'interactive', reason = 'web_login', state = '', userInitiated = false, extId = '' } = {}) {
        if (!user) return { success: false, error: 'Chưa đăng nhập tài khoản.' };

        let authData;
        try {
            authData = await buildAuthPayload(user);
        } catch (err) {
            return {
                success: false,
                error: err?.message || 'Không thể tạo phiên xác thực.',
                isBanned: Boolean(err?.isBanned)
            };
        }

        // Kênh 1: Content Script Bridge
        const bridgeResp = await sendBridgeMessage(
            'HD247_EXT_AUTH_SYNC',
            { data: authData, state, mode, reason, userInitiated },
            2200
        );
        if (isUsableBridgeReply(bridgeResp)) {
            return { ...bridgeResp, authData };
        }

        // Kênh 2: Fallback externally_connectable
        const extResp = await sendExternalExtMessage(
            extId,
            {
                type: 'EXT_AUTH_SUCCESS',
                data: authData,
                state,
                mode,
                reason,
                userInitiated
            },
            2200
        );
        if (extResp && !extResp.timeout && !extResp.unavailable && (extResp.success === true || Boolean(extResp.error))) {
            return { ...extResp, authData };
        }

        return {
            success: false,
            notInstalled: true,
            authData,
            error: 'Chưa phát hiện Extension Hoidap247 Automation trên trình duyệt này.'
        };
    }

    async function logoutExtension(extId = '', reason = 'web_logout') {
        const bridgeResp = await sendBridgeMessage('HD247_EXT_AUTH_LOGOUT', { reason }, 1000);
        if (isUsableBridgeReply(bridgeResp)) return bridgeResp;
        return sendExternalExtMessage(extId, { type: 'EXT_AUTH_LOGOUT', reason }, 1000);
    }

    async function focusHoidapTab(extId = '', closeAuthTab = true) {
        const bridgeResp = await sendBridgeMessage('HD247_EXT_FOCUS_HOIDAP', { closeAuthTab }, 1500);
        if (isUsableBridgeReply(bridgeResp)) return bridgeResp;
        return sendExternalExtMessage(extId, { type: 'EXT_FOCUS_HOIDAP', closeAuthTab }, 1500);
    }

    async function pingExtension(extId = '') {
        if (_extBridgeDetected) {
            return { installed: true, ..._extBridgeMeta };
        }
        const bridgeResp = await sendBridgeMessage('HD247_EXT_PING', {}, 600);
        if (bridgeResp && bridgeResp.installed) {
            return bridgeResp;
        }
        const extResp = await sendExternalExtMessage(extId, { type: 'EXT_AUTH_PING' }, 600);
        if (extResp && extResp.installed) {
            return extResp;
        }
        return { installed: false };
    }

    window.HD247ExtBridge = {
        EXT_DEFAULT_ID,
        EXT_BACKEND_URL,
        buildAuthPayload,
        syncAuth,
        logoutExtension,
        focusHoidapTab,
        pingExtension
    };
})();
