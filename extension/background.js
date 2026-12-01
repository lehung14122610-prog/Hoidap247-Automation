// --- HOIDAP247 AUTOMATION: BACKGROUND SERVICE WORKER (MV3) ---

const TARGET_HOST = 'hoidap247.com';
const HOIDAP_HOME_URL = 'https://hoidap247.com';
const HOIDAP_TAB_PATTERNS = ['*://*.hoidap247.com/*', '*://hoidap247.com/*'];
const WEB_APP_ORIGIN = 'https://hoidap247automation.netlify.app';
const WEB_APP_HOME_URL = 'https://hoidap247automation.netlify.app/';
const WEB_APP_LOGIN_URL = 'https://hoidap247automation.netlify.app/login';
const WEB_APP_TAB_PATTERNS = ['https://hoidap247automation.netlify.app/*'];
const PENDING_WEB_AUTH_KEY = 'ext_pending_web_auth';
const PENDING_WEB_AUTH_TTL_MS = 15 * 60 * 1000;

const COLOR_ICONS = {
    16: 'icon/icon16.png',
    48: 'icon/icon48.png',
    128: 'icon/icon128.png'
};

const GRAY_ICONS = {
    16: 'icon/icon16_gray.png',
    48: 'icon/icon48_gray.png',
    128: 'icon/icon128_gray.png'
};

// Cache đồng bộ các tab Hoidap247 đang mở & trạng thái sidePanel từng tab (tuyệt đối tab-scoped, không bật global panel)
const knownHoidapTabs = new Map();
const configuredSidePanelState = new Map();
let tabsCacheReady = false;

function isHoidapUrl(urlStr) {
    if (!urlStr || typeof urlStr !== 'string') return false;
    try {
        const u = new URL(urlStr);
        return u.hostname === TARGET_HOST || u.hostname.endsWith('.' + TARGET_HOST);
    } catch (e) {
        return false;
    }
}

function getTabEffectiveUrl(tab) {
    if (!tab) return '';
    return tab.pendingUrl || tab.url || '';
}

function safeCall(promise) {
    if (promise && typeof promise.catch === 'function') {
        return promise.catch(() => { });
    }
    return Promise.resolve();
}

function updateHoidapCache(tabId, url, windowId, activated = false) {
    if (typeof tabId !== 'number' || tabId < 0) return;
    if (isHoidapUrl(url)) {
        const prev = knownHoidapTabs.get(tabId);
        knownHoidapTabs.set(tabId, {
            id: tabId,
            windowId: typeof windowId === 'number' ? windowId : (prev ? prev.windowId : undefined),
            url,
            lastActivatedAt: activated ? Date.now() : (prev ? prev.lastActivatedAt : Date.now())
        });
    } else if (url) {
        knownHoidapTabs.delete(tabId);
    }
}

function pickBestHoidapTab(tabsList, preferredWindowId) {
    if (!Array.isArray(tabsList) || tabsList.length === 0) return null;
    let best = null;
    let bestScore = -1;
    for (const candidate of tabsList) {
        if (!candidate || typeof candidate.id !== 'number') continue;
        let score = 0;
        if (typeof preferredWindowId === 'number' && candidate.windowId === preferredWindowId) {
            score += 1000000;
        }
        if (candidate.active) score += 10000;
        const recency = typeof candidate.lastActivatedAt === 'number' ? candidate.lastActivatedAt : 0;
        if (best === null || score > bestScore || (score === bestScore && recency > (best.lastActivatedAt || 0))) {
            best = candidate;
            bestScore = score;
        }
    }
    return best;
}

function configureTab(tabId, url, tabObj = null) {
    if (typeof tabId !== 'number' || tabId < 0) return Promise.resolve();
    try {
        updateHoidapCache(tabId, url, tabObj ? tabObj.windowId : undefined, Boolean(tabObj && tabObj.active));
        const isTarget = isHoidapUrl(url);

        if (isTarget) {
            const tasks = [
                safeCall(chrome.action.enable(tabId)),
                safeCall(chrome.action.setIcon({ tabId, path: COLOR_ICONS })),
                safeCall(chrome.action.setTitle({ tabId, title: 'Mở Auto Agent Pro (Hoidap247)' }))
            ];
            if (configuredSidePanelState.get(tabId) !== true) {
                configuredSidePanelState.set(tabId, true);
                tasks.unshift(safeCall(chrome.sidePanel.setOptions({ tabId, path: 'popup.html', enabled: true })));
            }
            return Promise.allSettled(tasks);
        }

        const tasks = [
            safeCall(chrome.action.enable(tabId)),
            safeCall(chrome.action.setIcon({ tabId, path: GRAY_ICONS })),
            safeCall(chrome.action.setTitle({ tabId, title: 'Hoidap247 Automation (Tạm dừng — Bấm để mở Hoidap247.com)' }))
        ];
        if (url && configuredSidePanelState.get(tabId) !== false) {
            configuredSidePanelState.set(tabId, false);
            tasks.unshift(safeCall(chrome.sidePanel.setOptions({ tabId, enabled: false })));
        }
        return Promise.allSettled(tasks);
    } catch (e) {
        return Promise.resolve();
    }
}

// Chỉ mở Side Panel gắn chặt vào tabId (tuyệt đối KHÔNG mở theo windowId để tab khác tự động ẩn panel)
function openSidePanelOnTabSync(tabId) {
    if (!chrome.sidePanel || !chrome.sidePanel.open || typeof tabId !== 'number' || tabId < 0) return;
    if (configuredSidePanelState.get(tabId) !== true) {
        configuredSidePanelState.set(tabId, true);
        safeCall(chrome.sidePanel.setOptions({ tabId, path: 'popup.html', enabled: true }));
    }
    safeCall(chrome.sidePanel.open({ tabId }));
}

function createHoidapTabAndOpen(sourceTab) {
    const createOpts = { url: HOIDAP_HOME_URL, active: true };
    if (sourceTab && typeof sourceTab.windowId === 'number' && sourceTab.windowId >= 0) {
        createOpts.windowId = sourceTab.windowId;
    }
    chrome.tabs.create(createOpts, (newTab) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        if (newTab && typeof newTab.id === 'number') {
            updateHoidapCache(newTab.id, HOIDAP_HOME_URL, newTab.windowId, true);
            configureTab(newTab.id, HOIDAP_HOME_URL, newTab);
            openSidePanelOnTabSync(newTab.id);
        }
    });
}

function activateExistingHoidapTabAndOpen(targetTab, sourceTab) {
    if (!targetTab || typeof targetTab.id !== 'number') {
        createHoidapTabAndOpen(sourceTab);
        return;
    }
    const targetUrl = getTabEffectiveUrl(targetTab) || HOIDAP_HOME_URL;
    updateHoidapCache(targetTab.id, targetUrl, targetTab.windowId, true);
    configureTab(targetTab.id, targetUrl, targetTab);

    if (targetTab.windowId && (!sourceTab || targetTab.windowId !== sourceTab.windowId)) {
        safeCall(chrome.windows.update(targetTab.windowId, { focused: true }));
    }
    chrome.tabs.update(targetTab.id, { active: true }, () => {
        if (chrome.runtime && chrome.runtime.lastError) {
            knownHoidapTabs.delete(targetTab.id);
            configuredSidePanelState.delete(targetTab.id);
            createHoidapTabAndOpen(sourceTab);
        }
    });
    openSidePanelOnTabSync(targetTab.id);
}

function initializeDefaults() {
    safeCall(chrome.action.setIcon({ path: GRAY_ICONS }));
    if (chrome.sidePanel) {
        safeCall(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }));
        // Tắt Side Panel mặc định toàn cục -> chỉ hiển thị trên các tab hoidap247.com, tự ẩn khi sang trang khác
        safeCall(chrome.sidePanel.setOptions({ enabled: false }));
    }
}

initializeDefaults();

// QUAN TRỌNG: Dùng đồng bộ cache / callback trực tiếp, không await trước sidePanel.open({ tabId })
chrome.action.onClicked.addListener((tab) => {
    if (!tab) return;
    const effectiveUrl = getTabEffectiveUrl(tab);

    if (isHoidapUrl(effectiveUrl)) {
        updateHoidapCache(tab.id, effectiveUrl, tab.windowId, true);
        openSidePanelOnTabSync(tab.id);
        return;
    }

    const cachedTarget = tabsCacheReady
        ? pickBestHoidapTab(Array.from(knownHoidapTabs.values()), tab.windowId)
        : null;

    if (cachedTarget) {
        activateExistingHoidapTabAndOpen(cachedTarget, tab);
        return;
    }

    if (tabsCacheReady) {
        createHoidapTabAndOpen(tab);
        return;
    }

    // Cold-start fallback: tìm tab Hoidap247 đang mở hoặc tạo mới rồi mở tab-scoped Side Panel
    chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (existingTabs) => {
        if (chrome.runtime && chrome.runtime.lastError) {
            createHoidapTabAndOpen(tab);
            return;
        }
        const bestExisting = pickBestHoidapTab(existingTabs, tab.windowId);
        if (bestExisting) {
            activateExistingHoidapTabAndOpen(bestExisting, tab);
        } else {
            createHoidapTabAndOpen(tab);
        }
    });
});

function scanAllTabs() {
    chrome.tabs.query({}, (tabs) => {
        if (!tabs) {
            tabsCacheReady = true;
            return;
        }
        knownHoidapTabs.clear();
        for (const t of tabs) {
            if (t && typeof t.id === 'number') {
                configureTab(t.id, getTabEffectiveUrl(t), t);
            }
        }
        tabsCacheReady = true;
    });
}

// Khởi chạy khi Service Worker nạp
scanAllTabs();

function injectContentScriptIntoOpenHoidapTabs() {
    if (!chrome.scripting || !chrome.tabs) return;
    chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (tabs) => {
        if (!Array.isArray(tabs)) return;
        for (const t of tabs) {
            if (!t || typeof t.id !== 'number') continue;
            safeCall(chrome.scripting.executeScript({
                target: { tabId: t.id },
                files: ['shared/text-mask.js', 'content.js']
            }));
        }
    });
}

function injectWebBridgeIntoOpenWebTabs() {
    if (!chrome.scripting || !chrome.tabs) return;
    chrome.tabs.query({ url: WEB_APP_TAB_PATTERNS }, (tabs) => {
        if (!Array.isArray(tabs)) return;
        for (const t of tabs) {
            if (!t || typeof t.id !== 'number') continue;
            safeCall(chrome.scripting.executeScript({
                target: { tabId: t.id },
                files: ['web-auth-bridge.js']
            }));
        }
    });
}

chrome.runtime.onInstalled.addListener(() => {
    configuredSidePanelState.clear();
    initializeDefaults();
    scanAllTabs();
    injectContentScriptIntoOpenHoidapTabs();
    injectWebBridgeIntoOpenWebTabs();
});

chrome.runtime.onStartup.addListener(() => {
    configuredSidePanelState.clear();
    initializeDefaults();
    scanAllTabs();
    injectContentScriptIntoOpenHoidapTabs();
    injectWebBridgeIntoOpenWebTabs();
});

// Cập nhật trạng thái khi tab thay đổi URL (kể cả pendingUrl lúc mới tạo)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const effectiveUrl = (changeInfo && changeInfo.url) || getTabEffectiveUrl(tab);
    if (effectiveUrl) {
        configureTab(tabId, effectiveUrl, tab);
    }
});

// Kiểm tra khi tab mới được mở — dùng pendingUrl để không tắt nhầm tab hoidap247.com vừa tạo
chrome.tabs.onCreated.addListener((tab) => {
    if (tab && typeof tab.id === 'number') {
        configureTab(tab.id, getTabEffectiveUrl(tab), tab);
    }
});

chrome.tabs.onRemoved.addListener((tabId) => {
    knownHoidapTabs.delete(tabId);
    configuredSidePanelState.delete(tabId);
});

if (chrome.tabs.onReplaced) {
    chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
        knownHoidapTabs.delete(removedTabId);
        configuredSidePanelState.delete(removedTabId);
        chrome.tabs.get(addedTabId, (tab) => {
            if (chrome.runtime && chrome.runtime.lastError) return;
            if (tab && typeof tab.id === 'number') {
                configureTab(tab.id, getTabEffectiveUrl(tab), tab);
            }
        });
    });
}

// Đảm bảo trạng thái chính xác khi người dùng chuyển qua lại giữa các tab
chrome.tabs.onActivated.addListener((activeInfo) => {
    chrome.tabs.get(activeInfo.tabId, (tab) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        if (tab && typeof tab.id === 'number') {
            configureTab(tab.id, getTabEffectiveUrl(tab), { ...tab, active: true });
        }
    });
});

// Theo dõi trạng thái Side Panel đang mở hay đóng để hiện/ẩn nút Giải AI trên trang web
const activePanelPorts = new Set();
let _panelCloseBroadcastTimer = null;

function broadcastPanelStateToHoidapTabs(isOpen) {
    if (!chrome.tabs || !chrome.tabs.query) return;
    chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (tabs) => {
        if (!Array.isArray(tabs)) return;
        for (const t of tabs) {
            if (!t || typeof t.id !== 'number') continue;
            safeCall(chrome.tabs.sendMessage(t.id, {
                type: 'HD247_SIDEPANEL_STATE',
                open: Boolean(isOpen)
            }));
        }
    });
}

function schedulePanelClosedCheck() {
    if (_panelCloseBroadcastTimer) clearTimeout(_panelCloseBroadcastTimer);
    _panelCloseBroadcastTimer = setTimeout(() => {
        _panelCloseBroadcastTimer = null;
        if (activePanelPorts.size === 0) {
            broadcastPanelStateToHoidapTabs(false);
        }
    }, 120);
}

chrome.runtime.onConnect.addListener((port) => {
    if (!port || port.name !== 'hd247-sidepanel') return;
    if (_panelCloseBroadcastTimer) {
        clearTimeout(_panelCloseBroadcastTimer);
        _panelCloseBroadcastTimer = null;
    }
    const wasEmpty = activePanelPorts.size === 0;
    activePanelPorts.add(port);
    if (wasEmpty) {
        broadcastPanelStateToHoidapTabs(true);
    }

    const handleClose = () => {
        if (!activePanelPorts.delete(port)) return;
        if (activePanelPorts.size === 0) {
            schedulePanelClosedCheck();
        }
    };
    port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === 'PANEL_CLOSING') {
            handleClose();
            return;
        }
        if (msg.type === 'KEEPALIVE_PING') {
            try {
                port.postMessage({ type: 'KEEPALIVE_PONG', ts: Date.now() });
            } catch (_) { }
        }
    });
    port.onDisconnect.addListener(handleClose);
});

// === WEB-FIRST SSO AUTH BRIDGE (WEBSITE CHÍNH → EXTENSION) ===
function generateAuthNonce() {
    try {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
        return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
}

function isTrustedWebSender(sender) {
    if (!sender) return false;
    if (sender.origin === WEB_APP_ORIGIN) return true;
    const candidates = [sender.url, sender.tab?.url];
    for (const rawUrl of candidates) {
        if (typeof rawUrl !== 'string' || !rawUrl) continue;
        try {
            if (new URL(rawUrl).origin === WEB_APP_ORIGIN) return true;
        } catch (_) { }
    }
    return false;
}

function sanitizeWebAuthUser(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const uid = typeof raw.uid === 'string' ? raw.uid.trim() : '';
    const email = typeof raw.email === 'string' ? raw.email.trim() : '';
    const idToken = typeof raw.idToken === 'string' ? raw.idToken.trim() : '';
    if (!uid || uid.length > 128 || !email || !email.includes('@') || !idToken || idToken.length < 20) {
        return null;
    }
    const rawPhoto = typeof raw.photoURL === 'string' ? raw.photoURL.trim() : '';
    const photoURL = (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://')) ? rawPhoto.slice(0, 2048) : '';
    const role = typeof raw.role === 'string' && raw.role.trim() ? raw.role.trim().slice(0, 32) : 'user';
    const realRole = typeof raw.realRole === 'string' && raw.realRole.trim() ? raw.realRole.trim().slice(0, 32) : role;
    return {
        uid,
        email: email.slice(0, 256),
        displayName: (typeof raw.displayName === 'string' && raw.displayName.trim() ? raw.displayName.trim() : email.split('@')[0]).slice(0, 160),
        photoURL,
        idToken,
        refreshToken: typeof raw.refreshToken === 'string' ? raw.refreshToken.trim() : '',
        isPro: Boolean(raw.isPro),
        proExpiresAt: raw.proExpiresAt || null,
        role,
        realRole,
        acceptedTermsVersion: raw.acceptedTermsVersion || null
    };
}

function startWebAuthFlow(sender, sendResponse) {
    const openAuthTab = (returnTabId, returnWindowId) => {
        chrome.storage.local.get(['ext_just_logged_out'], (stored) => {
            const state = generateAuthNonce();
            const extId = chrome.runtime?.id || '';
            const params = new URLSearchParams({
                source: 'extension',
                state,
                extId
            });
            if (stored?.ext_just_logged_out) {
                params.set('switch', '1');
            }
            const connectUrl = `${WEB_APP_LOGIN_URL}?${params.toString()}`;
            const createOpts = { url: connectUrl, active: true };
            if (typeof returnWindowId === 'number' && returnWindowId >= 0) {
                createOpts.windowId = returnWindowId;
            }
            chrome.tabs.create(createOpts, (newTab) => {
                if (chrome.runtime.lastError || !newTab) {
                    sendResponse && sendResponse({
                        success: false,
                        error: chrome.runtime.lastError?.message || 'Không thể mở tab Website.'
                    });
                    return;
                }
                const pendingRecord = {
                    state,
                    createdAt: Date.now(),
                    returnTabId: typeof returnTabId === 'number' ? returnTabId : null,
                    returnWindowId: typeof returnWindowId === 'number' ? returnWindowId : (newTab.windowId ?? null),
                    authTabId: newTab.id
                };
                chrome.storage.local.set({ [PENDING_WEB_AUTH_KEY]: pendingRecord }, () => {
                    sendResponse && sendResponse({
                        success: true,
                        authTabId: newTab.id,
                        state
                    });
                });
            });
        });
    };

    chrome.tabs.query({ active: true, lastFocusedWindow: true }, (activeTabs) => {
        const activeTab = Array.isArray(activeTabs) ? activeTabs[0] : null;
        if (activeTab && typeof activeTab.id === 'number' && isHoidapUrl(getTabEffectiveUrl(activeTab))) {
            openAuthTab(activeTab.id, activeTab.windowId);
            return;
        }
        const preferredWinId = activeTab?.windowId;
        const cachedHoidap = pickBestHoidapTab(Array.from(knownHoidapTabs.values()), preferredWinId);
        if (cachedHoidap) {
            openAuthTab(cachedHoidap.id, cachedHoidap.windowId ?? preferredWinId);
            return;
        }
        chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (hoidapTabs) => {
            const best = pickBestHoidapTab(hoidapTabs || [], preferredWinId);
            openAuthTab(best ? best.id : null, best?.windowId ?? preferredWinId);
        });
    });
}

function handleWebAuthSync(payload, sender, sendResponse) {
    if (!isTrustedWebSender(sender)) {
        sendResponse && sendResponse({ success: false, error: 'Nguồn gửi không được phép.' });
        return;
    }

    const sanitizedUser = sanitizeWebAuthUser(payload?.data);
    if (!sanitizedUser) {
        sendResponse && sendResponse({ success: false, error: 'Dữ liệu xác thực không hợp lệ.' });
        return;
    }

    const mode = typeof payload?.mode === 'string' ? payload.mode : 'interactive';
    const reason = typeof payload?.reason === 'string' ? payload.reason : 'web_login';
    const userInitiated = Boolean(payload?.userInitiated);
    const incomingState = typeof payload?.state === 'string' ? payload.state : '';

    chrome.storage.local.get(['ext_auth_user', 'ext_just_logged_out', PENDING_WEB_AUTH_KEY], (stored) => {
        const existingUser = stored?.ext_auth_user || null;
        const justLoggedOut = Boolean(stored?.ext_just_logged_out);
        const pending = stored?.[PENDING_WEB_AUTH_KEY] || null;
        const pendingValid = Boolean(pending && (Date.now() - Number(pending.createdAt || 0)) <= PENDING_WEB_AUTH_TTL_MS);
        const stateMatched = Boolean(pendingValid && incomingState && pending.state === incomingState);
        const senderTabId = typeof sender?.tab?.id === 'number' ? sender.tab.id : null;
        const isAuthTabOwned = Boolean(pendingValid && senderTabId !== null && pending.authTabId === senderTabId);

        // Nếu chỉ đồng bộ ngầm từ trang web (load trang / cập nhật Pro) thì tuyệt đối tôn trọng trạng thái đăng xuất / tài khoản hiện tại
        if (mode === 'passive') {
            if (reason === 'pro_update') {
                if (!existingUser || existingUser.uid !== sanitizedUser.uid) {
                    sendResponse && sendResponse({ success: true, applied: false, skipped: true, reason: 'uid_mismatch' });
                    return;
                }
            } else {
                if (existingUser && existingUser.uid !== sanitizedUser.uid) {
                    sendResponse && sendResponse({ success: true, applied: false, skipped: true, reason: 'different_active_user' });
                    return;
                }
                if (!existingUser && justLoggedOut) {
                    sendResponse && sendResponse({ success: true, applied: false, skipped: true, reason: 'user_logged_out' });
                    return;
                }
            }
        } else if (mode === 'connect_ext' && !userInitiated && !stateMatched) {
            sendResponse && sendResponse({ success: false, error: 'Phiên kết nối Extension không hợp lệ hoặc đã hết hạn.' });
            return;
        }

        // Bảo lưu acceptedTermsVersion đã có nếu payload từ web chưa kịp mang theo
        if (!sanitizedUser.acceptedTermsVersion && existingUser && existingUser.uid === sanitizedUser.uid && existingUser.acceptedTermsVersion) {
            sanitizedUser.acceptedTermsVersion = existingUser.acceptedTermsVersion;
        }

        chrome.storage.local.set({ ext_auth_user: sanitizedUser }, () => {
            chrome.storage.local.remove(['ext_logged_out_at', 'ext_just_logged_out']);
            if (chrome.storage?.sync) {
                safeCall(chrome.storage.sync.set({ ext_auth_user: sanitizedUser }));
            }
            try {
                chrome.runtime.sendMessage({
                    type: 'EXT_AUTH_UPDATED',
                    user: sanitizedUser,
                    reason,
                    mode
                }).catch(() => { });
            } catch (_) { }

            sendResponse && sendResponse({
                success: true,
                applied: true,
                stateMatched,
                isAuthTabOwned,
                canReturnToHoidap: Boolean((pendingValid && pending.returnTabId) || knownHoidapTabs.size > 0)
            });
        });
    });
}

function handleWebAuthLogout(sender, sendResponse) {
    if (!isTrustedWebSender(sender)) {
        sendResponse && sendResponse({ success: false, error: 'Nguồn gửi không được phép.' });
        return;
    }

    chrome.storage.local.remove(['ext_auth_user', 'ext_role_test', PENDING_WEB_AUTH_KEY], () => {
        chrome.storage.local.set({
            ext_logged_out_at: Date.now(),
            ext_just_logged_out: true
        }, () => {
            if (chrome.storage?.sync) {
                safeCall(chrome.storage.sync.remove(['ext_auth_user']));
            }
            try {
                chrome.runtime.sendMessage({ type: 'EXT_AUTH_LOGGED_OUT', source: 'website' }).catch(() => { });
            } catch (_) { }
            sendResponse && sendResponse({ success: true });
        });
    });
}

function handleWebFocusHoidap(sender, closeAuthTab, sendResponse) {
    if (!isTrustedWebSender(sender)) {
        sendResponse && sendResponse({ success: false, error: 'Nguồn gửi không được phép.' });
        return;
    }

    const senderTabId = typeof sender?.tab?.id === 'number' ? sender.tab.id : null;

    chrome.storage.local.get([PENDING_WEB_AUTH_KEY], (stored) => {
        const pending = stored?.[PENDING_WEB_AUTH_KEY] || null;
        const pendingValid = Boolean(pending && (Date.now() - Number(pending.createdAt || 0)) <= PENDING_WEB_AUTH_TTL_MS);
        const shouldCloseSender = Boolean(closeAuthTab && pendingValid && senderTabId !== null && pending.authTabId === senderTabId);
        chrome.storage.local.remove([PENDING_WEB_AUTH_KEY]);

        const finalizeClose = () => {
            sendResponse && sendResponse({ success: true, closedAuthTab: shouldCloseSender });
            if (shouldCloseSender && senderTabId !== null) {
                setTimeout(() => {
                    safeCall(chrome.tabs.remove(senderTabId));
                }, 80);
            }
        };

        const focusTargetTab = (targetTab) => {
            if (targetTab && typeof targetTab.id === 'number') {
                activateExistingHoidapTabAndOpen(targetTab, sender?.tab || null);
                finalizeClose();
                return;
            }
            createHoidapTabAndOpen(sender?.tab || null);
            finalizeClose();
        };

        const findFallbackHoidap = () => {
            const preferredWinId = (pendingValid && pending.returnWindowId) || sender?.tab?.windowId;
            const cached = pickBestHoidapTab(Array.from(knownHoidapTabs.values()), preferredWinId);
            if (cached) {
                chrome.tabs.get(cached.id, (tabObj) => {
                    if (!chrome.runtime.lastError && tabObj && isHoidapUrl(getTabEffectiveUrl(tabObj))) {
                        focusTargetTab(tabObj);
                    } else {
                        chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (tabs) => {
                            focusTargetTab(pickBestHoidapTab(tabs || [], preferredWinId));
                        });
                    }
                });
                return;
            }
            chrome.tabs.query({ url: HOIDAP_TAB_PATTERNS }, (tabs) => {
                focusTargetTab(pickBestHoidapTab(tabs || [], preferredWinId));
            });
        };

        if (pendingValid && typeof pending.returnTabId === 'number') {
            chrome.tabs.get(pending.returnTabId, (tabObj) => {
                if (!chrome.runtime.lastError && tabObj && isHoidapUrl(getTabEffectiveUrl(tabObj))) {
                    focusTargetTab(tabObj);
                } else {
                    findFallbackHoidap();
                }
            });
            return;
        }

        findFallbackHoidap();
    });
}

// Lắng nghe query trạng thái Side Panel, luồng Web SSO & yêu cầu giải đúng 1 câu hỏi từ nút "Giải AI" trên trang Hoidap247
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message) return;
    if (message.action === 'HD247_GET_PANEL_STATE') {
        sendResponse && sendResponse({ open: activePanelPorts.size > 0 });
        return;
    }
    if (message.action === 'HD247_START_WEB_AUTH') {
        startWebAuthFlow(sender, sendResponse);
        return true;
    }
    if (message.action === 'HD247_WEB_AUTH_SYNC') {
        handleWebAuthSync(message, sender, sendResponse);
        return true;
    }
    if (message.action === 'HD247_WEB_AUTH_LOGOUT') {
        handleWebAuthLogout(sender, sendResponse);
        return true;
    }
    if (message.action === 'HD247_WEB_FOCUS_HOIDAP') {
        handleWebFocusHoidap(sender, message.closeAuthTab !== false, sendResponse);
        return true;
    }
    if (message.action !== 'HD247_SOLVE_SINGLE_QUESTION') return;
    const tabId = sender?.tab?.id;
    const cleanQId = String(message.questionId || '').match(/^\d+$/)?.[0] || '';
    if (typeof tabId !== 'number' || tabId < 0 || !cleanQId) {
        sendResponse && sendResponse({ ok: false });
        return;
    }

    const targetUrl = `https://hoidap247.com/answer_question/${cleanQId}`;
    const job = {
        tabId,
        questionId: cleanQId,
        targetUrl,
        nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now()
    };

    // Mở Side Panel đồng bộ trước khi async storage/navigation
    openSidePanelOnTabSync(tabId);
    updateHoidapCache(tabId, targetUrl, sender?.tab?.windowId, true);

    chrome.storage.local.set({ pendingSingleSolve: job }, () => {
        chrome.tabs.update(tabId, { url: targetUrl }, () => {
            try {
                chrome.runtime.sendMessage({ action: 'HD247_EXECUTE_SINGLE_SOLVE', ...job }).catch?.(() => { });
            } catch (_) { }
            sendResponse && sendResponse({ ok: true, ...job });
        });
    });
    return true;
});

// Lắng nghe đăng nhập/đồng bộ Google từ Website chính qua externally_connectable (fallback & tương thích ngược)
if (chrome.runtime.onMessageExternal) {
    chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
        if (!message || !isTrustedWebSender(sender)) {
            sendResponse && sendResponse({ success: false, error: 'Unauthorized origin' });
            return;
        }
        if (message.type === 'EXT_AUTH_PING') {
            const manifest = chrome.runtime?.getManifest ? chrome.runtime.getManifest() : null;
            sendResponse && sendResponse({
                installed: true,
                extId: chrome.runtime?.id || '',
                version: manifest?.version || ''
            });
            return;
        }
        if (message.type === 'EXT_AUTH_SUCCESS' && message.data) {
            handleWebAuthSync(
                {
                    data: message.data,
                    state: message.state || '',
                    mode: message.mode || 'interactive',
                    reason: message.reason || 'web_login',
                    userInitiated: message.userInitiated !== false
                },
                sender,
                sendResponse
            );
            return true;
        }
        if (message.type === 'EXT_AUTH_LOGOUT') {
            handleWebAuthLogout(sender, sendResponse);
            return true;
        }
        if (message.type === 'EXT_FOCUS_HOIDAP') {
            handleWebFocusHoidap(sender, message.closeAuthTab !== false, sendResponse);
            return true;
        }
    });
}
