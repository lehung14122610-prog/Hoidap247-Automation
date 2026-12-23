/**
 * CORE AUTHENTICATION & QUOTA — Hoidap247 Automation
 * Quản lý Google OAuth2, Firebase Identity Toolkit, Token Refresh và Pro Code Redemption.
 */

import {
    EXT_FIREBASE_API_KEY,
    EXT_ADMIN_EMAIL,
    FREE_DAILY_LIMIT,
    BACKEND_SERVER_URL,
    loadSecretKeys,
    setLouisagaAdvancedMode,
    setLouisagaReasoningAdvance,
    planQuotas
} from './config.js';

import {
    showToast,
    showAlert,
    showSharedQuotaModal,
    updateModelDropdown
} from './ui.js';

export let extUser = null; // { uid, email, displayName, photoURL, idToken, refreshToken, isPro, role, isUncapped }

export function getExtUser() {
    return extUser;
}

export function setExtUser(user) {
    extUser = user;
}

// Token expiry cache — Firebase tokens last 1 hour, refresh only when < 5 min remaining
let _tokenRefreshedAt = 0;
const TOKEN_REFRESH_INTERVAL_MS = 55 * 60 * 1000;

export async function refreshFirebaseToken(refreshToken) {
    try {
        const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${EXT_FIREBASE_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `grant_type=refresh_token&refresh_token=${refreshToken}`
        });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) { return null; }
}

export async function ensureFreshExtToken() {
    if (!extUser?.refreshToken) return !!extUser?.idToken;
    const now = Date.now();
    if (_tokenRefreshedAt && (now - _tokenRefreshedAt) < TOKEN_REFRESH_INTERVAL_MS) {
        return true;
    }
    const refreshed = await refreshFirebaseToken(extUser.refreshToken);
    if (!refreshed) return !!extUser.idToken;
    extUser.idToken = refreshed.id_token;
    extUser.refreshToken = refreshed.refresh_token || extUser.refreshToken;
    _tokenRefreshedAt = now;
    saveExtAuthUser(extUser);
    return true;
}

export function saveExtAuthUser(user) {
    if (!user) {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            chrome.storage.local.remove(['ext_auth_user']);
            chrome.storage.local.set({ ext_logged_out_at: Date.now(), ext_just_logged_out: true });
        }
        if (typeof chrome !== 'undefined' && chrome.storage?.sync) chrome.storage.sync.remove(['ext_auth_user']).catch?.(() => { });
        try { localStorage.removeItem('ext_auth_user_backup'); } catch (e) { }
        return;
    }
    const userToSave = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        idToken: user.idToken,
        refreshToken: user.refreshToken,
        isPro: Boolean(user.isPro),
        proExpiresAt: user.proExpiresAt || null,
        role: user.role || 'user',
        realRole: user.realRole || user.role || 'user',
        acceptedTermsVersion: user.acceptedTermsVersion || null,
        ...(Array.isArray(user.staffModels) ? { staffModels: user.staffModels } : {})
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ ext_auth_user: userToSave });
        chrome.storage.local.remove(['ext_logged_out_at', 'ext_just_logged_out']);
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.set({ ext_auth_user: userToSave }).catch?.(() => { });
    }
    try {
        localStorage.setItem('ext_auth_user_backup', JSON.stringify(userToSave));
    } catch (e) { }
}

export async function ensureExtUserDoc() {
    if (!extUser) return;
    try {
        await ensureFreshExtToken();
        await fetch(`${BACKEND_SERVER_URL}/api/v2/me/bootstrap`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${extUser.idToken}` },
            body: JSON.stringify({ displayName: extUser.displayName || '', photoURL: extUser.photoURL || '' })
        });
    } catch (e) { console.error('ensureExtUserDoc:', e); }
}

export async function loadExtUserProfile() {
    if (!extUser) return;
    try {
        await ensureFreshExtToken();
        let hdUser = '';
        try {
            const stored = await chrome.storage.local.get(['last_hd247_user']);
            hdUser = stored?.last_hd247_user || '';
        } catch (_) { }
        const queryParam = hdUser ? `?hoidap247User=${encodeURIComponent(hdUser)}` : '';
        const serverRes = await fetch(`${BACKEND_SERVER_URL}/api/v2/me${queryParam}`, {
            headers: {
                Authorization: `Bearer ${extUser.idToken}`,
                ...(hdUser ? { 'x-hd247-user': hdUser } : {})
            }
        });
        if (!serverRes.ok) throw new Error(`Worker HTTP ${serverRes.status}`);
        const data = await serverRes.json();
        const profile = data.profile || {};
        const role = data.role || 'user';
        const isUnlimitedUser = Boolean(data.isUnlimited || profile.isUnlimited);
        const isUncapped = Boolean(data.isUncapped || isUnlimitedUser || role === 'superadmin' || role === 'admin' || role === 'contributor' || role === 'ctv');
        extUser.role = role;
        extUser.realRole = role;
        extUser.isUnlimited = isUnlimitedUser;
        extUser.realIsPro = isUncapped || profile.isPro === true;
        extUser.isPro = extUser.realIsPro;
        extUser.isUncapped = isUncapped;
        if (Array.isArray(data.staffModels)) {
            extUser.staffModels = data.staffModels;
        } else if (role !== 'admin' && role !== 'superadmin' && role !== 'contributor' && role !== 'ctv') {
            delete extUser.staffModels;
        }

        if (data.usageBar) {
            applyUsageBarFromServer(data.usageBar, data.usage);
        }

        // Thông báo khi người dùng vừa được tặng mã Code PRO từ báo cáo lỗi
        if (data.unclaimedBugReward?.code && window.__bugRewardNotifiedCode !== data.unclaimedBugReward.code) {
            window.__bugRewardNotifiedCode = data.unclaimedBugReward.code;
            const rw = data.unclaimedBugReward;
            const rewardKey = `bug_reward_seen_${rw.code}`;
            chrome.storage.local.get([rewardKey], async (seenData) => {
                if (seenData?.[rewardKey]) return;
                chrome.storage.local.set({ [rewardKey]: true });
                const proInput = document.getElementById('extProCodeInput');
                if (proInput) proInput.value = rw.code;
                showToast(`🎁 Báo cáo lỗi được duyệt! Bạn nhận mã PRO ${rw.code} (+${rw.days || 7} ngày).`, 'success', 7000);
                const proCard = document.getElementById('proCodeCard');
                if (proCard && !isUncapped) {
                    proCard.style.display = 'flex';
                }
            });
        }

        // Cảnh báo khi hệ thống phát hiện dấu hiệu gian lận hạn mức
        if (data.sharedQuotaNotice && !window.__sharedNoticeDismissedForUid) {
            window.__sharedNoticeDismissedForUid = extUser.uid;
            showSharedQuotaModal({
                remainingPoints: data.usageBar?.remainingPoints || 0,
                percent: data.usageBar?.percent || 0,
                isExceeded: (data.usageBar?.percent || 0) <= 0
            });
        }

        // Nếu không phải admin, hủy chế độ test role
        const isSuperAdmin = extUser.email === EXT_ADMIN_EMAIL;
        if (!isSuperAdmin && role !== 'admin') {
            activeRoleTest = null;
            chrome.storage.local.remove(['ext_role_test']);
        }

        if (profile.isBanned) {
            showAlert('Tài khoản của bạn đã bị cấm sử dụng. Liên hệ admin.', 'error');
            extUser = null;
            saveExtAuthUser(null);
            updateExtAuthUI(false);
            return;
        }
        if (profile.acceptedTermsVersion) {
            extUser.acceptedTermsVersion = profile.acceptedTermsVersion;
        }
        if (!isUncapped && extUser.isPro && profile.proExpiresAt && new Date() > new Date(profile.proExpiresAt)) {
            extUser.isPro = false;
            const storageKey = `expiry_alerted_${extUser.uid}_${profile.proExpiresAt}`;
            chrome.storage.local.get([storageKey], (resStorage) => {
                if (!resStorage[storageKey]) {
                    showAlert('Gói Pro của bạn đã hết hạn. Bạn đã chuyển về Free.', 'warning');
                    chrome.storage.local.set({ [storageKey]: true });
                }
            });
        }
        saveExtAuthUser(extUser);
        if (!extUser.isPro) {
            setLouisagaReasoningAdvance(false);
        }
        updateModelDropdown(extUser);
    } catch (e) { console.error('loadExtUserProfile:', e); }
}

const WEB_AUTH_LOGIN_URL = 'https://hoidap247automation.netlify.app/login';

export function requireExtAuth(featureLabel = 'tính năng này') {
    if (extUser && extUser.idToken) return true;
    const authSec = document.getElementById('authSection');
    if (authSec) {
        authSec.style.display = 'flex';
        authSec.classList.remove('auth-pulse-highlight');
        void authSec.offsetWidth;
        authSec.classList.add('auth-pulse-highlight');
        setTimeout(() => authSec.classList.remove('auth-pulse-highlight'), 1100);
    }
    try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (_) { }
    showToast(`Vui lòng đăng nhập để sử dụng ${featureLabel}!`, 'warning');
    return false;
}

export async function extSignInWithGoogle() {
    const loginBtn = document.getElementById('extLoginBtn');
    const originalText = loginBtn ? loginBtn.innerHTML : '';
    if (loginBtn) {
        if (!document.getElementById('spinStyle')) {
            const style = document.createElement('style');
            style.id = 'spinStyle';
            style.textContent = '@keyframes spin { 100% { transform: rotate(360deg); } }';
            document.head.appendChild(style);
        }
        loginBtn.innerHTML = '<span style="width:16px;height:16px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:spin 1s linear infinite;display:inline-block;margin-right:8px;"></span> Đang mở trang đăng nhập...';
        loginBtn.style.pointerEvents = 'none';
        loginBtn.style.opacity = '0.8';
    }

    const restoreBtn = () => {
        if (loginBtn) {
            loginBtn.innerHTML = originalText;
            loginBtn.style.pointerEvents = 'auto';
            loginBtn.style.opacity = '1';
        }
    };

    const extId = (typeof chrome !== 'undefined' && chrome.runtime?.id) ? chrome.runtime.id : 'jgljbhknailihdkogggcakbagbnbhhfg';

    // Web-First SSO: Mở trang đăng nhập riêng /login trên Website chính để đăng nhập và bắn phiên xuống Extension
    try {
        let openedViaBackground = false;
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            openedViaBackground = await new Promise((resolve) => {
                try {
                    chrome.runtime.sendMessage({ action: 'HD247_START_WEB_AUTH' }, (resp) => {
                        if (chrome.runtime.lastError || !resp?.success) {
                            resolve(false);
                            return;
                        }
                        resolve(true);
                    });
                } catch (_) {
                    resolve(false);
                }
            });
        }

        if (!openedViaBackground) {
            const fallbackUrl = `${WEB_AUTH_LOGIN_URL}?source=extension&extId=${encodeURIComponent(extId)}`;
            if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
                chrome.tabs.create({ url: fallbackUrl, active: true });
            } else {
                window.open(fallbackUrl, '_blank');
            }
        }

        showToast('Đã mở trang đăng nhập Website — hãy đăng nhập trên Web để tự động đồng bộ!', 'info');
    } catch (e) {
        showToast('Lỗi mở trang đăng nhập Website: ' + e.message, 'error');
    } finally {
        setTimeout(restoreBtn, 1200);
    }
}

let _latestUsageCache = null;

export async function getTodayUsage() {
    if (!extUser || !extUser.idToken) return 0;
    const usage = await getUsageFromBackend();
    return usage.count;
}

export async function getTodayUsagePoints() {
    if (!extUser || !extUser.idToken) return 0;
    const usage = await getUsageFromBackend();
    return Number(usage.usageBar?.usedPoints ?? usage.usagePoints ?? 0);
}

export async function getTodayReasoningUsage() {
    if (!extUser || !extUser.idToken) return 0;
    const usage = await getUsageFromBackend();
    return usage.reasoningCount;
}

export async function getTodayAdvancedUsage() {
    if (!extUser || !extUser.idToken) return 0;
    const usage = await getUsageFromBackend();
    return usage.advancedCount;
}

export async function incrementUsage(isReasoning = false, isAdvanced = false) {
    if (!extUser || !extUser.idToken) return;
    // `/api/solve` is the authoritative quota mutation. Client-side increments
    // were removed so a browser can neither race nor forge its own usage count.
    await getUsageFromBackend();
    updateExtQuotaDisplay();
}

export function applyUsageBarFromServer(usageBar, usageDetails = null) {
    if (!usageBar && !usageDetails) return;
    _latestUsageCache = {
        ...(_latestUsageCache || { count: 0, advancedCount: 0, reasoningCount: 0, geometryCount: 0, usagePoints: 0 }),
        ...(usageDetails || {}),
        usageBar: usageBar || _latestUsageCache?.usageBar || null
    };
    if (usageBar && typeof usageBar.usedPoints === 'number') {
        _latestUsageCache.usagePoints = usageBar.usedPoints;
    }
    renderExtUsageBarFromCache();
}

async function getUsageFromBackend() {
    try {
        await ensureFreshExtToken();
        let hdUser = '';
        try {
            const stored = await chrome.storage.local.get(['last_hd247_user']);
            hdUser = stored?.last_hd247_user || '';
        } catch (_) { }
        const queryParam = hdUser ? `?hoidap247User=${encodeURIComponent(hdUser)}` : '';
        const response = await fetch(`${BACKEND_SERVER_URL}/api/v2/me/usage${queryParam}`, {
            headers: {
                ...(extUser?.idToken ? { Authorization: `Bearer ${extUser.idToken}` } : {}),
                ...(hdUser ? { 'x-hd247-user': hdUser } : {})
            }
        });
        if (response.ok) {
            const data = await response.json();
            _latestUsageCache = data;
            return data;
        }
        const legacyResponse = await fetch(`${BACKEND_SERVER_URL}/api/user-status`, {
            headers: extUser?.idToken ? { Authorization: `Bearer ${extUser.idToken}` } : {}
        });
        const legacy = legacyResponse.ok ? await legacyResponse.json() : {};
        const fallback = {
            count: Number(legacy.usage?.todayCount || 0),
            advancedCount: Number(legacy.usage?.advancedCount || 0),
            reasoningCount: Number(legacy.usage?.reasoningCount || 0),
            geometryCount: Number(legacy.usage?.geometryCount || 0),
            usagePoints: Number(legacy.usage?.usagePoints || 0),
            usageBar: legacy.usageBar || null
        };
        _latestUsageCache = fallback;
        return fallback;
    } catch (error) {
        console.warn('Server usage lookup failed:', error);
        return _latestUsageCache || { count: 0, advancedCount: 0, reasoningCount: 0, geometryCount: 0, usagePoints: 0, usageBar: null };
    }
}

export let activeRoleTest = null; // null | 'admin' | 'contributor' | 'user'

export function setRoleTest(testRole) {
    activeRoleTest = testRole;
    chrome.storage.local.set({ ext_role_test: testRole });
    updateExtAuthUI(!!extUser);
    updateModelDropdown(extUser);
}

function renderExtUsageBarUI(usage, isAdmin, isContributor, isPro) {
    const quotaText = document.getElementById('extQuotaText');
    const usagePill = document.getElementById('extUsagePill');
    const barContainer = document.getElementById('extUsageBarContainer');
    const barFill = document.getElementById('extUsageBarFill');
    const metaText = document.getElementById('extUsageMetaText');
    const toggleBtn = document.getElementById('toggleProCardBtn');
    const proCard = document.getElementById('proCodeCard');

    const costStd = Number(usage?.usageBar?.costStandard ?? planQuotas?.usageCostStandard ?? 10);
    const geoMult = Number(usage?.usageBar?.geometryMultiplier ?? planQuotas?.geometryUsageMultiplier ?? 2);
    const count = Number(usage?.count || 0);
    const geoCount = Number(usage?.geometryCount || 0);
    const usedPoints = Number(usage?.usageBar?.usedPoints ?? usage?.usagePoints ?? (count * costStd));
    const configuredMax = isPro
        ? Number(usage?.usageBar?.maxPoints ?? planQuotas?.proDailyUsage ?? 0)
        : Number(usage?.usageBar?.maxPoints ?? planQuotas?.freeDailyUsage ?? ((planQuotas?.freeDailyLimit || FREE_DAILY_LIMIT) * costStd));

    if (barContainer) barContainer.style.display = 'block';

    if (isAdmin || isContributor || extUser?.isUnlimited || usage?.usageBar?.isUnlimited || (isPro && configuredMax <= 0)) {
        const badgeColor = isAdmin ? '#c084fc' : (isContributor ? '#22d3ee' : '#34d399');
        const grad = isAdmin
            ? 'linear-gradient(90deg, #8b5cf6, #c084fc, #38bdf8)'
            : (isContributor ? 'linear-gradient(90deg, #06b6d4, #22d3ee, #34d399)' : 'linear-gradient(90deg, #10b981, #34d399, #06b6d4)');
        const tooltip = `Không giới hạn Usage • Hôm nay đã giải ${count} câu${geoCount > 0 ? ` (📐 ${geoCount} hình Toán)` : ''}`;
        if (quotaText) {
            quotaText.textContent = 'Không giới hạn';
            quotaText.style.color = badgeColor;
        }
        if (usagePill) usagePill.title = tooltip;
        if (barFill) {
            barFill.style.width = '100%';
            barFill.style.background = grad;
        }
        if (metaText) metaText.textContent = tooltip;
        if (toggleBtn) toggleBtn.style.display = 'none';
        if (proCard) proCard.style.display = 'none';
    } else {
        const maxPoints = Math.max(1, configuredMax || 100);
        const remainingPoints = Math.max(0, maxPoints - usedPoints);
        // Thanh % đại diện cho % hạn mức CÒN LẠI sau khi hệ thống trừ credits từng tác vụ
        const remainingPct = Math.max(0, Math.min(100, Math.round((remainingPoints / maxPoints) * 100)));
        const color = remainingPct <= 10 ? '#f87171' : (remainingPct <= 35 ? '#fbbf24' : '#34d399');
        const grad = remainingPct <= 10
            ? 'linear-gradient(90deg, #f59e0b, #ef4444)'
            : (remainingPct <= 35 ? 'linear-gradient(90deg, #10b981, #f59e0b)' : 'linear-gradient(90deg, #10b981, #06b6d4, #6366f1)');

        // Bên ngoài người dùng chỉ thấy đúng mỗi thanh %
        const isPrivileged = extUser?.role === 'admin' || extUser?.role === 'superadmin' || extUser?.role === 'contributor' || extUser?.email === EXT_ADMIN_EMAIL;
        const tooltip = isPrivileged
            ? `Admin Debug: Còn ${remainingPoints}/${maxPoints} Credits (${remainingPct} %) • Đã giải ${count} câu${geoCount > 0 ? ` (📐 ${geoCount} hình)` : ''}`
            : `Hạn mức hôm nay còn ${remainingPct} % • Đã giải ${count} câu${geoCount > 0 ? ` (📐 ${geoCount} hình)` : ''}`;

        if (quotaText) {
            quotaText.textContent = remainingPoints <= 0 ? '0 % (Hết lượt)' : `${remainingPct} %`;
            quotaText.style.color = color;
        }
        if (usagePill) usagePill.title = tooltip;
        if (barFill) {
            barFill.style.width = `${remainingPct}%`;
            barFill.style.background = grad;
        }
        if (metaText) metaText.textContent = tooltip;
        if (!isPro) {
            if (toggleBtn) toggleBtn.style.display = 'inline-flex';
            if (remainingPoints <= 0 && proCard) {
                proCard.style.display = 'flex';
            }
        } else {
            if (toggleBtn) toggleBtn.style.display = 'none';
        }
    }
}

function renderExtUsageBarFromCache(forcedRole, forcedIsPro) {
    if (!extUser) return;
    const isSuperAdmin = extUser.email === EXT_ADMIN_EMAIL;
    const isRealAdmin = isSuperAdmin || extUser.role === 'admin';
    const effectiveRole = forcedRole || (isRealAdmin && activeRoleTest ? activeRoleTest : (extUser.role || 'user'));
    const isAdmin = (isSuperAdmin && !activeRoleTest) || effectiveRole === 'admin';
    const isContributor = effectiveRole === 'contributor' || effectiveRole === 'ctv';
    const isPro = forcedIsPro !== undefined ? forcedIsPro : (isAdmin || isContributor || extUser.isPro);
    renderExtUsageBarUI(_latestUsageCache || {}, isAdmin, isContributor, isPro);
}

export async function updateExtQuotaDisplay(forcedRole, forcedIsPro) {
    const quotaText = document.getElementById('extQuotaText');
    if (!quotaText || !extUser) return;

    const isSuperAdmin = extUser.email === EXT_ADMIN_EMAIL;
    const isRealAdmin = isSuperAdmin || extUser.role === 'admin';
    const effectiveRole = forcedRole || (isRealAdmin && activeRoleTest ? activeRoleTest : (extUser.role || 'user'));
    const isAdmin = (isSuperAdmin && !activeRoleTest) || effectiveRole === 'admin';
    const isContributor = effectiveRole === 'contributor' || effectiveRole === 'ctv';
    const isPro = forcedIsPro !== undefined ? forcedIsPro : (isAdmin || isContributor || extUser.isPro);

    if (_latestUsageCache) {
        renderExtUsageBarUI(_latestUsageCache, isAdmin, isContributor, isPro);
    }
    const usage = await getUsageFromBackend();
    renderExtUsageBarUI(usage, isAdmin, isContributor, isPro);
}

function syncLoggedOutActionHints(isLoggedIn) {
    const actionIds = ['startBtn', 'dailyQuizBtn', 'manualGeometryDrawBtn', 'startVoteBtn', 'submitVoteBtn'];
    for (const id of actionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (!isLoggedIn) {
            if (el.dataset.authOrigTitle === undefined) {
                el.dataset.authOrigTitle = el.getAttribute('title') || '';
            }
            el.classList.add('ext-logged-out-action');
            el.setAttribute('title', 'Vui lòng đăng nhập để sử dụng tính năng này');
        } else {
            el.classList.remove('ext-logged-out-action');
            if (el.dataset.authOrigTitle !== undefined) {
                if (el.dataset.authOrigTitle) {
                    el.setAttribute('title', el.dataset.authOrigTitle);
                } else {
                    el.removeAttribute('title');
                }
            }
        }
    }
}

export function updateExtAuthUI(loggedIn) {
    const authSection = document.getElementById('authSection');
    const userInfoBar = document.getElementById('userInfoBar');
    const proCodeCard = document.getElementById('proCodeCard');
    const smartFilterLock = document.getElementById('smartFilterLock');

    if (loggedIn && extUser) {
        syncLoggedOutActionHints(true);
        if (authSection) authSection.style.display = 'none';
        if (userInfoBar) userInfoBar.style.display = 'flex';
        const avatar = document.getElementById('extUserAvatar');
        const name = document.getElementById('extUserName');
        const badge = document.getElementById('extUserBadge');
        if (avatar) avatar.src = extUser.photoURL || '';
        if (name) name.textContent = extUser.displayName || extUser.email;

        const isRealSuperAdmin = extUser.email === EXT_ADMIN_EMAIL;
        const realRole = isRealSuperAdmin ? 'admin' : (extUser.role || 'user');
        extUser.realRole = realRole;
        if (!isRealSuperAdmin && realRole !== 'admin') {
            activeRoleTest = null;
        }
        if (extUser.realIsPro === undefined) {
            extUser.realIsPro = (realRole === 'admin' || realRole === 'superadmin' || realRole === 'contributor' || realRole === 'ctv') ? true : (extUser.isPro || false);
        }

        // Role test switcher visibility: only shown if real user is admin!
        const roleTestSwitcher = document.getElementById('extRoleTestSwitcher');
        if (roleTestSwitcher) {
            roleTestSwitcher.style.display = (isRealSuperAdmin || realRole === 'admin') ? 'flex' : 'none';
        }

        // Effective role under testing
        const isRealAdmin = isRealSuperAdmin || realRole === 'admin';
        const effectiveRole = (isRealAdmin && activeRoleTest) ? activeRoleTest : realRole;
        const isAdmin = (isRealSuperAdmin && !activeRoleTest) || effectiveRole === 'admin';
        const isContributor = effectiveRole === 'contributor' || effectiveRole === 'ctv';
        const isUser = effectiveRole === 'user';
        const isSimulatingUser = isRealAdmin && activeRoleTest === 'user';
        const effectiveIsPro = isAdmin || isContributor || (!isSimulatingUser && (extUser.realIsPro || extUser.isPro || false));
        extUser.isPro = effectiveIsPro;

        window.__extUserPrivileged = (isAdmin || isContributor);
        window.__extUserStaff = (isAdmin || isContributor);
        window.__extIsPro = effectiveIsPro;

        // Quản lý ẩn/hiện nút và thẻ nhập Code PRO theo trạng thái Pro
        const toggleBtn = document.getElementById('toggleProCardBtn');
        if (effectiveIsPro) {
            if (proCodeCard) proCodeCard.style.display = 'none';
            if (toggleBtn) toggleBtn.style.display = 'none';
        } else {
            if (toggleBtn) toggleBtn.style.display = 'inline-flex';
        }

        // Update active class on the 3 role test buttons
        const btnAdmin = document.getElementById('btnRoleTestAdmin');
        const btnContributor = document.getElementById('btnRoleTestContributor');
        const btnUser = document.getElementById('btnRoleTestUser');
        if (btnAdmin) btnAdmin.classList.toggle('active', effectiveRole === 'admin');
        if (btnContributor) btnContributor.classList.toggle('active', effectiveRole === 'contributor' || effectiveRole === 'ctv');
        if (btnUser) btnUser.classList.toggle('active', effectiveRole === 'user');

        if (badge) {
            if (isAdmin) {
                badge.textContent = 'ADMIN';
                badge.style.background = 'rgba(139,92,246,0.2)';
                badge.style.color = '#c084fc';
                badge.style.border = '1px solid rgba(139,92,246,0.4)';
            } else if (isContributor) {
                badge.textContent = 'CONTRIBUTOR';
                badge.style.background = 'rgba(6,182,212,0.2)';
                badge.style.color = '#22d3ee';
                badge.style.border = '1px solid rgba(6,182,212,0.4)';
            } else if (extUser?.isUnlimited && !isSimulatingUser) {
                badge.textContent = 'UNLIMITED';
                badge.style.background = 'rgba(16,185,129,0.18)';
                badge.style.color = '#34d399';
                badge.style.border = '1px solid rgba(16,185,129,0.4)';
            } else if (effectiveIsPro) {
                badge.textContent = 'PRO';
                badge.style.background = 'rgba(251,191,36,0.15)';
                badge.style.color = '#fbbf24';
                badge.style.border = '1px solid rgba(251,191,36,0.3)';
            } else {
                badge.textContent = 'FREE';
                badge.style.background = 'rgba(100,116,139,0.2)';
                badge.style.color = 'var(--text-muted)';
                badge.style.border = '1px solid rgba(100,116,139,0.3)';
            }
        }

        if (smartFilterLock) {
            smartFilterLock.style.display = (isAdmin || isContributor || effectiveIsPro) ? 'none' : 'flex';
        }

        // Phát hiện đổi tài khoản Google client-side để hiển thị thông báo dùng chung quota
        chrome.storage.local.get(['last_seen_google_uid'], (res) => {
            const prevUid = res?.last_seen_google_uid;
            if (prevUid && prevUid !== extUser.uid) {
                chrome.storage.local.set({ last_seen_google_uid: extUser.uid });
                const isExceeded = (_latestUsageCache?.usageBar?.percent || 0) <= 0;
                showSharedQuotaModal({
                    remainingPoints: _latestUsageCache?.usageBar?.remainingPoints || 0,
                    percent: _latestUsageCache?.usageBar?.percent || 0,
                    isExceeded
                });
            } else if (!prevUid) {
                chrome.storage.local.set({ last_seen_google_uid: extUser.uid });
            }
        });

        const startBtn = document.getElementById('startBtn');
        const dailyQuizBtn = document.getElementById('dailyQuizBtn');
        const manualGeoBtn = document.getElementById('manualGeometryDrawBtn');
        const termSec = document.getElementById('terminalSection');
        const isTermOpen = termSec && termSec.style.display === 'flex';
        const devModeCard = document.getElementById('devModeCard');

        // Active tab check: do not force show both autoVoteCard and configCard!
        chrome.storage.local.get(['activeExtTab', 'showDevConsole'], (data) => {
            const isVoteTab = data.activeExtTab === 'vote';
            const isVoteTermActive = isTermOpen && Boolean(document.getElementById('loopCounterUi')?.textContent?.includes('VOTE'));
            const cfg = document.getElementById('configCard');
            const avc = document.getElementById('autoVoteCard');
            const bypassCommentCard = document.getElementById('bypassCommentCard');
            if (cfg) cfg.style.display = (!isVoteTab && !isTermOpen) ? 'block' : 'none';
            if (avc) avc.style.display = (isVoteTab && (!isTermOpen || isVoteTermActive)) ? 'block' : 'none';
            if (bypassCommentCard) bypassCommentCard.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';

            if (startBtn) startBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
            if (dailyQuizBtn) dailyQuizBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
            if (manualGeoBtn) manualGeoBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';

            if (devModeCard) {
                const consoleMode = isAdmin ? 'admin' : (isContributor ? 'ctv' : 'none');
                syncDevConsolePresentation(consoleMode, !isTermOpen && data.showDevConsole !== false);
            }
        });

        const isVoteAdmin = isAdmin;
        const voteAdminSec = document.getElementById('voteAdminSection');
        if (voteAdminSec) voteAdminSec.style.display = isVoteAdmin ? 'flex' : 'none';
        const voteDebugPanel = document.getElementById('voteDebugPanel');
        if (voteDebugPanel) voteDebugPanel.style.display = isVoteAdmin ? 'block' : 'none';

        // Ẩn/Hiện Status Model & API Key theo quyền Admin (User thường giấu 100% tên Model)
        const modelDisp = document.getElementById('statusModel');
        const modelSep = document.getElementById('statusModelSep');
        const apiKeyDisp = document.getElementById('apiKeyStatus');
        const apiKeySep = document.getElementById('apiKeyStatusSep');
        if (isAdmin) {
            if (modelDisp) {
                modelDisp.textContent = effectiveIsPro ? 'Gemini 3.5 Flash' : 'Gemini 3.5 Flash Lite';
                modelDisp.style.display = 'inline-block';
            }
            if (modelSep) modelSep.style.display = 'inline-block';
            if (apiKeyDisp) {
                apiKeyDisp.style.display = 'inline-block';
                apiKeyDisp.textContent = '🛡️ CF Active';
                apiKeyDisp.title = 'API Key: Cloudflare Zero-Trust Active';
            }
            if (apiKeySep) apiKeySep.style.display = 'inline-block';
        } else {
            if (modelDisp) modelDisp.style.display = 'none';
            if (modelSep) modelSep.style.display = 'none';
            if (apiKeyDisp) apiKeyDisp.style.display = 'none';
            if (apiKeySep) apiKeySep.style.display = 'none';
        }

        updateExtQuotaDisplay(effectiveRole, effectiveIsPro);
    } else {
        window.__extUserPrivileged = false;
        window.__extIsPro = false;
        syncLoggedOutActionHints(false);
        if (authSection) authSection.style.display = 'flex';
        if (userInfoBar) userInfoBar.style.display = 'none';
        if (proCodeCard) proCodeCard.style.display = 'none';
        const toggleBtn = document.getElementById('toggleProCardBtn');
        if (toggleBtn) toggleBtn.style.display = 'none';
        const roleTestSwitcher = document.getElementById('extRoleTestSwitcher');
        if (roleTestSwitcher) roleTestSwitcher.style.display = 'none';
        const devModeCard = document.getElementById('devModeCard');
        if (devModeCard) devModeCard.style.display = 'none';

        const startBtn = document.getElementById('startBtn');
        const dailyQuizBtn = document.getElementById('dailyQuizBtn');
        const manualGeoBtn = document.getElementById('manualGeometryDrawBtn');
        const termSec = document.getElementById('terminalSection');
        const isTermOpen = termSec && termSec.style.display === 'flex';

        // Hiển thị đầy đủ giao diện gói Free theo tab đang chọn (chỉ chặn khi bấm thực thi)
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            chrome.storage.local.get(['activeExtTab'], (data) => {
                if (extUser) return;
                const isVoteTab = data?.activeExtTab === 'vote';
                const isVoteTermActive = isTermOpen && Boolean(document.getElementById('loopCounterUi')?.textContent?.includes('VOTE'));
                const cfg = document.getElementById('configCard');
                const avc = document.getElementById('autoVoteCard');
                const bypassCommentCard = document.getElementById('bypassCommentCard');
                if (cfg) cfg.style.display = (!isVoteTab && !isTermOpen) ? 'block' : 'none';
                if (avc) avc.style.display = (isVoteTab && (!isTermOpen || isVoteTermActive)) ? 'block' : 'none';
                if (bypassCommentCard) bypassCommentCard.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
                if (startBtn) startBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
                if (dailyQuizBtn) dailyQuizBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
                if (manualGeoBtn) manualGeoBtn.style.display = (!isVoteTab && !isTermOpen) ? 'flex' : 'none';
            });
        }

        const voteAdminSec = document.getElementById('voteAdminSection');
        if (voteAdminSec) voteAdminSec.style.display = 'none';
        const voteDebugPanel = document.getElementById('voteDebugPanel');
        if (voteDebugPanel) voteDebugPanel.style.display = 'none';

        if (smartFilterLock) smartFilterLock.style.display = 'flex';

        const modelDisp = document.getElementById('statusModel');
        const modelSep = document.getElementById('statusModelSep');
        const apiKeyDisp = document.getElementById('apiKeyStatus');
        const apiKeySep = document.getElementById('apiKeyStatusSep');
        if (modelDisp) modelDisp.style.display = 'none';
        if (modelSep) modelSep.style.display = 'none';
        if (apiKeyDisp) apiKeyDisp.style.display = 'none';
        if (apiKeySep) apiKeySep.style.display = 'none';
    }
    updateModelDropdown(extUser);
}

export async function extRedeemProCode() {
    const input = document.getElementById('extProCodeInput');
    const statusEl = document.getElementById('extProStatus');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) { if (statusEl) statusEl.textContent = '⚠️ Nhập mã code!'; return; }
    if (!extUser) { if (statusEl) statusEl.textContent = '⚠️ Đăng nhập trước!'; return; }

    if (statusEl) { statusEl.textContent = 'Đang kích hoạt...'; statusEl.style.color = 'var(--text-muted)'; }
    try {
        await ensureFreshExtToken();
        const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/pro/redeem`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${extUser.idToken}`
            },
            body: JSON.stringify({ code })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }

        extUser.isPro = true;
        extUser.realIsPro = true;
        if (data.proExpiresAt) {
            extUser.proExpiresAt = data.proExpiresAt;
        }
        saveExtAuthUser(extUser);
        if (statusEl) {
            statusEl.textContent = data.message || '🎉 Nâng cấp Pro thành công!';
            statusEl.style.color = 'var(--neon-green)';
        }
        input.value = '';

        // Cập nhật UI ngay lập tức và tự động ẩn form nạp sau 1.5s
        updateExtAuthUI(true);
        updateModelDropdown(extUser);
        setTimeout(() => {
            const proCard = document.getElementById('proCodeCard');
            if (proCard) proCard.style.display = 'none';
        }, 1500);
    } catch (e) {
        if (statusEl) {
            statusEl.textContent = '❌ Lỗi: ' + e.message;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}

export function syncDevConsolePresentation(mode, visible) {
    const devCard = document.getElementById('devModeCard');
    if (!devCard) return;
    if (mode !== 'admin' && mode !== 'ctv') {
        devCard.style.display = 'none';
        devCard.dataset.consoleRole = 'none';
        return;
    }
    devCard.dataset.consoleRole = mode;
    const titleEl = document.getElementById('devConsoleTitleText');
    const rolePill = document.getElementById('devConsoleRolePill');
    const adminBody = document.getElementById('devConsoleAdminBody');
    const ctvBody = document.getElementById('devConsoleCtvBody');
    const panelLink = document.getElementById('devOpenAdminPanelBtn');

    if (mode === 'admin') {
        if (titleEl) titleEl.textContent = 'Admin Console';
        if (rolePill) rolePill.textContent = 'ADMIN';
        if (adminBody) adminBody.style.display = 'flex';
        if (ctvBody) ctvBody.style.display = 'none';
        if (panelLink) panelLink.textContent = '⚙️ Admin Panel ↗';
    } else {
        if (titleEl) titleEl.textContent = 'CTV Console';
        if (rolePill) rolePill.textContent = 'CTV';
        if (adminBody) adminBody.style.display = 'none';
        if (ctvBody) ctvBody.style.display = 'flex';
        if (panelLink) panelLink.textContent = '🤝 CTV Panel ↗';
    }
    devCard.style.display = visible ? 'flex' : 'none';
}

export function getEffectiveExtRole() {
    if (!extUser) return 'guest';
    const isRealSuperAdmin = extUser.email === EXT_ADMIN_EMAIL;
    const realRole = isRealSuperAdmin ? 'admin' : (extUser.role || 'user');
    const isRealAdmin = isRealSuperAdmin || realRole === 'admin';
    return (isRealAdmin && activeRoleTest) ? activeRoleTest : realRole;
}

export async function initExtAuth() {
    let _lastSyncedAuthSig = '';
    const applySyncedUser = async (incomingUser, { notify = false } = {}) => {
        if (!incomingUser || !incomingUser.uid || !incomingUser.idToken) return;
        const sig = `${incomingUser.uid}|${incomingUser.idToken}|${Boolean(incomingUser.isPro)}|${incomingUser.role || ''}`;
        if (sig === _lastSyncedAuthSig && extUser && extUser.uid === incomingUser.uid) return;
        const wasLoggedOutOrSwitched = !extUser || extUser.uid !== incomingUser.uid;
        _lastSyncedAuthSig = sig;
        if (wasLoggedOutOrSwitched) {
            setLouisagaAdvancedMode(false);
            window.__sharedNoticeDismissedForUid = null;
        }
        extUser = incomingUser;
        _tokenRefreshedAt = Date.now();
        try {
            localStorage.setItem('ext_auth_user_backup', JSON.stringify(incomingUser));
        } catch (_) { }
        await loadExtUserProfile();
        updateExtAuthUI(true);
        if (notify && wasLoggedOutOrSwitched) {
            showToast('Đăng nhập đồng bộ từ Website thành công!', 'success');
        }
    };

    const applySyncedLogout = ({ notify = false } = {}) => {
        const wasLoggedIn = Boolean(extUser);
        _lastSyncedAuthSig = '';
        extUser = null;
        activeRoleTest = null;
        setLouisagaAdvancedMode(false);
        setLouisagaReasoningAdvance(false);
        try { localStorage.removeItem('ext_auth_user_backup'); } catch (_) { }
        updateExtAuthUI(false);
        updateModelDropdown(null);
        if (notify && wasLoggedIn) {
            showToast('Đã đăng xuất đồng bộ từ Website.', 'info');
        }
    };

    await new Promise((resolve) => {
        chrome.storage.local.get(['ext_auth_user', 'ext_role_test', 'ext_logged_out_at'], async (data) => {
            if (data.ext_role_test) {
                activeRoleTest = data.ext_role_test;
            }
            let userToInit = data.ext_auth_user;
            const explicitlyLoggedOut = Boolean(!userToInit && data.ext_logged_out_at);
            if (explicitlyLoggedOut) {
                try { localStorage.removeItem('ext_auth_user_backup'); } catch (_) { }
            }
            // Phục hồi từ chrome.storage.sync nếu cài lại hoặc nạp lại bản mới (trừ khi vừa chủ động đăng xuất)
            if (!userToInit && !explicitlyLoggedOut && typeof chrome !== 'undefined' && chrome.storage?.sync) {
                try {
                    const syncData = await new Promise(r => chrome.storage.sync.get(['ext_auth_user'], r));
                    if (syncData && syncData.ext_auth_user) {
                        userToInit = syncData.ext_auth_user;
                        chrome.storage.local.set({ ext_auth_user: userToInit });
                    }
                } catch (syncErr) {
                    console.warn('[Auth] sync read:', syncErr);
                }
            }
            // Phục hồi từ localStorage backup (chỉ khi không có cờ đăng xuất chủ động)
            if (!userToInit && !explicitlyLoggedOut) {
                try {
                    const localBackup = localStorage.getItem('ext_auth_user_backup');
                    if (localBackup) {
                        userToInit = JSON.parse(localBackup);
                        saveExtAuthUser(userToInit);
                    }
                } catch (e) { }
            }

            if (userToInit) {
                extUser = userToInit;
                _lastSyncedAuthSig = `${extUser.uid}|${extUser.idToken}|${Boolean(extUser.isPro)}|${extUser.role || ''}`;
                try {
                    const refreshed = await refreshFirebaseToken(extUser.refreshToken);
                    if (refreshed && refreshed.id_token) {
                        extUser.idToken = refreshed.id_token;
                        extUser.refreshToken = refreshed.refresh_token || extUser.refreshToken;
                        _tokenRefreshedAt = Date.now();
                        saveExtAuthUser(extUser);
                    }
                    await loadExtUserProfile();
                    updateExtAuthUI(true);
                } catch (e) {
                    console.warn('initExtAuth token refresh fallback:', e);
                    await loadExtUserProfile();
                    updateExtAuthUI(true);
                }
            } else {
                updateExtAuthUI(false);
            }
            resolve(extUser);
        });
    });

    // Lắng nghe cập nhật auth tự động từ background / Website chính
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(async (changes, area) => {
            if (area === 'local' && changes.ext_auth_user) {
                const newUser = changes.ext_auth_user.newValue;
                if (newUser) {
                    await applySyncedUser(newUser, { notify: true });
                } else if (extUser) {
                    applySyncedLogout({ notify: false });
                }
            }
        });
    }

    // QUAN TRỌNG: Listener phải đồng bộ (KHÔNG async) để không trả Promise chiếm kênh sendResponse của background.js
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((msg) => {
            if (!msg) return;
            if (msg.type === 'EXT_AUTH_UPDATED' && msg.user) {
                applySyncedUser(msg.user, { notify: true }).catch(() => { });
            } else if (msg.type === 'EXT_AUTH_LOGGED_OUT') {
                applySyncedLogout({ notify: true });
            }
        });
    }

    const loginBtn = document.getElementById('extLoginBtn');
    if (loginBtn) loginBtn.addEventListener('click', extSignInWithGoogle);

    const logoutBtn = document.getElementById('extLogoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', (e) => {
        e.preventDefault();
        extUser = null;
        activeRoleTest = null;
        setLouisagaAdvancedMode(false);
        setLouisagaReasoningAdvance(false);
        saveExtAuthUser(null);
        chrome.storage.local.remove(['ext_role_test']);
        updateExtAuthUI(false);
        updateModelDropdown(null);
    });

    const btnAdmin = document.getElementById('btnRoleTestAdmin');
    const btnContributor = document.getElementById('btnRoleTestContributor');
    const btnUser = document.getElementById('btnRoleTestUser');
    if (btnAdmin) btnAdmin.addEventListener('click', () => setRoleTest('admin'));
    if (btnContributor) btnContributor.addEventListener('click', () => setRoleTest('contributor'));
    if (btnUser) btnUser.addEventListener('click', () => setRoleTest('user'));

    const toggleConsoleBtn = document.getElementById('extDevConsoleToggleBtn');
    const hideConsoleBtn = document.getElementById('devConsoleHideBtn');

        function animateDevConsole(show, mode) {
            const devCard = document.getElementById('devModeCard');
            if (!devCard) return;

                if ((mode === 'admin' || mode === 'ctv') && show) {
                    syncDevConsolePresentation(mode, true);
                    devCard.style.opacity = '0';
                    devCard.style.transform = 'translateY(-6px)';
                    void devCard.offsetHeight;
                    devCard.style.opacity = '1';
                    devCard.style.transform = 'translateY(0)';
                    devCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                } else {
                    devCard.style.opacity = '0';
                    devCard.style.transform = 'translateY(-6px)';
                    setTimeout(() => {
                            if (!show || (mode !== 'admin' && mode !== 'ctv')) {
                                devCard.style.display = 'none';
                            }
                }, 220);
            }
        }

        if (toggleConsoleBtn) {
            toggleConsoleBtn.addEventListener('click', () => {
                chrome.storage.local.get(['showDevConsole'], (data) => {
                    const next = !(data.showDevConsole !== false);
                    chrome.storage.local.set({ showDevConsole: next }, () => {
                        const eff = getEffectiveExtRole();
                        const mode = eff === 'admin' ? 'admin' : ((eff === 'contributor' || eff === 'ctv') ? 'ctv' : 'none');
                        animateDevConsole(next, mode);
                    });
                });
            });
        }

        if (hideConsoleBtn) {
            hideConsoleBtn.addEventListener('click', () => {
                chrome.storage.local.set({ showDevConsole: false }, () => {
                    animateDevConsole(false, 'none');
                });
            });
        }
    }
