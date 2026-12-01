// ==========================================================================
// ADMIN PANEL CORE — HOIDAP247 AUTOMATION
// Orchestrator: Auth, RBAC, Core API Bridge & Navigation
// ==========================================================================

const PANEL_ADMIN_EMAIL = typeof ADMIN_EMAIL !== 'undefined' ? ADMIN_EMAIL : 'lehung14122610@gmail.com';
window.ADMIN_EMAIL = PANEL_ADMIN_EMAIL;

let adminToken = null;
let panelRole = 'user';
let panelUser = null;

window.adminToken = adminToken;
window.panelRole = panelRole;
window.panelUser = panelUser;

function isPanelAdmin() {
    return panelRole === 'superadmin' || panelRole === 'admin';
}

function isPanelContributor() {
    return panelRole === 'contributor' || panelRole === 'ctv';
}

window.isPanelAdmin = isPanelAdmin;
window.isPanelContributor = isPanelContributor;

function getAdminBackendUrl() {
    const input = document.getElementById('backendUrlInput');
    return (input?.value || '').trim().replace(/\/+$/, '') || 'https://hoidap-backend.lehung14122610.workers.dev';
}

async function getFreshAdminToken(forceRefresh = false) {
    if (typeof firebase !== 'undefined' && firebase.auth?.()?.currentUser) {
        adminToken = await firebase.auth().currentUser.getIdToken(forceRefresh);
        window.adminToken = adminToken;
    }
    return adminToken;
}

async function adminV2Raw(path, options = {}) {
    const token = await getFreshAdminToken();
    if (!token) throw new Error('Phiên Admin đã hết hạn hoặc chưa đăng nhập.');
    return fetch(`${getAdminBackendUrl()}${path}`, {
        ...options,
        headers: {
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${token}`,
            ...(options.headers || {})
        }
    });
}

async function adminV2(path, options = {}) {
    const response = await adminV2Raw(path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const err = new Error(data.error || `Worker trả về HTTP ${response.status}`);
        err.status = response.status;
        err.data = data;
        throw err;
    }
    return data;
}

window.adminV2 = adminV2;
window.adminV2Raw = adminV2Raw;

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

window.escapeHtml = escapeHtml;

// ============ ADMIN TOAST NOTIFICATION SYSTEM ============
let _toastContainer = null;
function showAdminToast(message, type = 'info', duration = 6000) {
    if (!_toastContainer) {
        _toastContainer = document.createElement('div');
        _toastContainer.id = 'adminToastContainer';
        Object.assign(_toastContainer.style, {
            position: 'fixed', top: '20px', right: '20px', zIndex: '99999',
            display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '420px', pointerEvents: 'none'
        });
        document.body.appendChild(_toastContainer);
    }
    const colors = {
        success: { bg: 'linear-gradient(135deg, rgba(16,185,129,0.95), rgba(5,150,105,0.95))', icon: '✅', border: '#10b981' },
        error: { bg: 'linear-gradient(135deg, rgba(239,68,68,0.95), rgba(185,28,28,0.95))', icon: '❌', border: '#ef4444' },
        warning: { bg: 'linear-gradient(135deg, rgba(245,158,11,0.95), rgba(217,119,6,0.95))', icon: '⚠️', border: '#f59e0b' },
        info: { bg: 'linear-gradient(135deg, rgba(59,130,246,0.95), rgba(37,99,235,0.95))', icon: 'ℹ️', border: '#3b82f6' }
    };
    const c = colors[type] || colors.info;
    const toast = document.createElement('div');
    Object.assign(toast.style, {
        background: c.bg, color: '#fff', padding: '14px 18px', borderRadius: '12px',
        boxShadow: '0 8px 32px rgba(0,0,0,0.3), 0 0 0 1px ' + c.border + '40',
        fontSize: '13px', lineHeight: '1.5', pointerEvents: 'auto', cursor: 'pointer',
        opacity: '0', transform: 'translateX(100%) scale(0.8)', transition: 'all 0.4s cubic-bezier(0.34,1.56,0.64,1)',
        backdropFilter: 'blur(12px)', fontFamily: "'Inter', 'Segoe UI', sans-serif",
        borderLeft: '4px solid ' + c.border, maxWidth: '400px', wordBreak: 'break-word'
    });
    toast.innerHTML = `<div style="display:flex;align-items:flex-start;gap:10px;"><span style="font-size:18px;flex-shrink:0;margin-top:1px;">${c.icon}</span><div style="flex:1;">${message}</div></div>`;
    toast.onclick = () => { toast.style.opacity = '0'; toast.style.transform = 'translateX(100%) scale(0.8)'; setTimeout(() => toast.remove(), 400); };
    _toastContainer.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; toast.style.transform = 'translateX(0) scale(1)'; });
    setTimeout(() => { if (toast.parentNode) { toast.style.opacity = '0'; toast.style.transform = 'translateX(100%) scale(0.8)'; setTimeout(() => toast.remove(), 400); } }, duration);
}

window.showAdminToast = showAdminToast;

function loadScriptsSeq(urls, idx, done) {
    if (idx >= urls.length) { done(); return; }
    const s = document.createElement('script');
    s.src = urls[idx];
    s.onload = () => loadScriptsSeq(urls, idx + 1, done);
    s.onerror = (e) => {
        console.warn('Lỗi nạp script:', urls[idx], e);
        loadScriptsSeq(urls, idx + 1, done);
    };
    document.head.appendChild(s);
}

async function adminSignInGoogle() {
    if (typeof firebase === 'undefined' || !firebase.auth) {
        alert('Đang tải Firebase SDK, vui lòng thử lại sau vài giây.');
        return;
    }
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        await firebase.auth().signInWithPopup(provider);
    } catch (e) {
        alert('Đăng nhập thất bại: ' + e.message);
    }
}
window.adminSignInGoogle = adminSignInGoogle;

async function adminSignOut() {
    if (typeof firebase !== 'undefined' && firebase.auth) {
        try {
            await firebase.auth().signOut();
        } catch (e) {
            console.error('Sign out error:', e);
        }
    }
    window.location.href = 'index.html';
}
window.adminSignOut = adminSignOut;

function toggleMobileNavAdmin() {
    const navLinks = document.getElementById('navLinks');
    const navToggle = document.getElementById('navToggle');
    if (navLinks) navLinks.classList.toggle('active');
    if (navToggle) navToggle.classList.toggle('active');
}
window.toggleMobileNavAdmin = toggleMobileNavAdmin;

// ============ AUTHENTICATION & INITIALIZATION ============
let _adminInitStarted = false;

function initAdmin() {
    if (_adminInitStarted) return;
    _adminInitStarted = true;

    setTimeout(() => {
        const loading = document.getElementById('adminLoading');
        if (loading && loading.style.display !== 'none') {
            loading.style.display = 'none';
            const denied = document.getElementById('adminDenied');
            const content = document.getElementById('adminContent');
            if (denied && (!content || content.style.display === 'none')) {
                denied.style.display = 'block';
                const msg = document.getElementById('adminDeniedMsg');
                if (msg) msg.textContent = 'Thời gian xác thực hết hạn. Vui lòng nhấn nút đăng nhập để thử lại.';
            }
        }
    }, 6000);

    if (typeof firebase !== 'undefined' && firebase.auth) {
        startAdminAuth();
    } else {
        const scripts = [
            'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
            'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js'
        ];
        loadScriptsSeq(scripts, 0, startAdminAuth);
    }
}

function startAdminAuth() {
    try {
        if (typeof firebase !== 'undefined' && typeof FIREBASE_CONFIG !== 'undefined') {
            if (!firebase.apps || !firebase.apps.length) {
                firebase.initializeApp(FIREBASE_CONFIG);
            }
        }
    } catch (eInit) {
        console.warn('Firebase init:', eInit);
    }

    if (typeof firebase === 'undefined' || !firebase.auth) {
        console.error('Firebase Auth chưa sẵn sàng');
        const loading = document.getElementById('adminLoading');
        if (loading) loading.style.display = 'none';
        const denied = document.getElementById('adminDenied');
        if (denied) denied.style.display = 'block';
        return;
    }

    firebase.auth().onAuthStateChanged(async (user) => {
        const loading = document.getElementById('adminLoading');
        if (loading) loading.style.display = 'none';
        if (!user) {
            const navLoggedOut = document.getElementById('authLoggedOut');
            if (navLoggedOut) navLoggedOut.style.display = 'flex';
            const navLoggedIn = document.getElementById('authLoggedIn');
            if (navLoggedIn) navLoggedIn.style.display = 'none';
            const denied = document.getElementById('adminDenied');
            if (denied) denied.style.display = 'block';
            const msg = document.getElementById('adminDeniedMsg');
            if (msg) msg.textContent = 'Vui lòng đăng nhập tài khoản Google có quyền Admin để tiếp tục.';
            return;
        }

        adminToken = await user.getIdToken(true);
        panelUser = user;
        window.adminToken = adminToken;
        window.panelUser = panelUser;

        let profile = null;
        try {
            const response = await fetch(`${getAdminBackendUrl()}/api/v2/me`, { headers: { Authorization: `Bearer ${adminToken}` } });
            if (response.ok) {
                profile = (await response.json()).profile || null;
            }
        } catch (error) {
            console.error('Không đọc được profile quyền:', error);
        }

        panelRole = user.email === PANEL_ADMIN_EMAIL ? 'superadmin' : (profile?.role || 'user').toLowerCase();
        window.panelRole = panelRole;

        if (!isPanelAdmin() && !isPanelContributor()) {
            const denied = document.getElementById('adminDenied');
            if (denied) denied.style.display = 'block';
            const msg = document.getElementById('adminDeniedMsg');
            if (msg) msg.textContent = `Tài khoản ${user.email} không có quyền truy cập trang quản trị.`;
            return;
        }

        const denied = document.getElementById('adminDenied');
        if (denied) denied.style.display = 'none';
        const content = document.getElementById('adminContent');
        if (content) content.style.display = 'block';
        const emailEl = document.getElementById('adminEmail');
        if (emailEl) emailEl.textContent = user.email;
        const title = document.getElementById('adminPanelTitle');
        const badge = document.getElementById('adminRoleBadge');
        if (isPanelContributor()) {
            if (title) title.textContent = '🤝 Contributor Panel';
            if (badge) { badge.textContent = 'CONTRIBUTOR · CHỜ DUYỆT'; badge.className = 'badge badge-contributor'; }
            window.installContributorApprovalGuard?.();
        } else if (badge) {
            badge.textContent = panelRole === 'superadmin' ? 'SUPER ADMIN' : 'ADMIN';
            badge.className = panelRole === 'superadmin' ? 'badge badge-superadmin' : 'badge badge-admin';
        }

        // Đồng bộ Navbar
        const navLoggedOut = document.getElementById('authLoggedOut');
        if (navLoggedOut) navLoggedOut.style.display = 'none';
        const navLoggedIn = document.getElementById('authLoggedIn');
        if (navLoggedIn) navLoggedIn.style.display = 'flex';
        const navName = document.getElementById('userName');
        if (navName) navName.textContent = user.displayName || user.email.split('@')[0];
        const navAvatar = document.getElementById('userAvatar');
        if (navAvatar) {
            navAvatar.referrerPolicy = 'no-referrer';
            const navFallback = typeof getInitialsAvatarSvg === 'function'
                ? getInitialsAvatarSvg(user.displayName, user.email)
                : 'icon/icon48.png';
            if (user.photoURL) {
                navAvatar.src = user.photoURL;
                navAvatar.onerror = () => { navAvatar.src = navFallback; };
                navAvatar.style.display = 'inline-block';
            } else {
                navAvatar.src = navFallback;
                navAvatar.style.display = 'inline-block';
            }
        }
        const navBadge = document.getElementById('userBadge');
        if (navBadge) {
            navBadge.textContent = panelRole === 'superadmin' ? 'SUPER ADMIN' : (panelRole === 'admin' ? 'ADMIN' : 'CONTRIBUTOR');
            navBadge.className = 'badge ' + (panelRole === 'superadmin' ? 'badge-superadmin' : (panelRole === 'admin' ? 'badge-admin' : 'badge-contributor'));
        }

        // Tải dữ liệu ban đầu
        loadDashboard();
        window.loadCodes?.();
        window.AdminAI?.start?.();
        window.setupRealtimeFeedbackAdmin?.();
        window.loadBugReportsAdmin?.();
        window.loadUsersAdmin?.();
        window.setupRealtimeSubmissions?.();
        window.setupRealtimeBlacklist?.();
        window.loadDailyQuestionsRealtime?.();
        window.loadReferralState?.();
        if (isPanelAdmin()) window.AdminAI?.autoSyncKeys?.();
        window.loadApprovalRequests?.();

        // Hỗ trợ mở trực tiếp tab theo URL hash (vd: admin.html#bug-reports hoặc #hoidap-bugs)
        const hashTab = (window.location.hash || '').replace(/^#/, '').trim();
        if (hashTab === 'hoidap-bugs' && isPanelAdmin()) {
            switchTab('bug-reports');
            window.switchBugSubTab?.('hoidap');
        } else if (hashTab && document.getElementById(`panel-${hashTab}`)) {
            switchTab(hashTab);
        }

        // Bắn tín hiệu xác thực thành công cho các module AI
        window.dispatchEvent(new Event('admin:authenticated'));
    });
}

// ============ DASHBOARD SUMMARY ============
async function loadDashboard() {
    try {
        const data = await adminV2('/api/v2/admin/summary?refresh=1');
        const counts = data.metrics?.collectionCounts || {};
        const el = (id) => document.getElementById(id);
        if (el('statTotalUsers') && counts.totalUsers !== undefined) el('statTotalUsers').textContent = counts.totalUsers;
        if (el('statProUsers') && counts.proUsers !== undefined) el('statProUsers').textContent = counts.proUsers;
        if (el('statTotalFeedback') && counts.totalFeedback !== undefined) el('statTotalFeedback').textContent = counts.totalFeedback;
        if (el('statTotalCodes') && counts.totalCodes !== undefined) el('statTotalCodes').textContent = counts.totalCodes;
        if (el('statTotalSubs') && counts.totalSubmissions !== undefined) el('statTotalSubs').textContent = counts.totalSubmissions;
        if (el('statTotalQuestions') && counts.totalQuestions !== undefined) el('statTotalQuestions').textContent = counts.totalQuestions;
    } catch (e) {
        console.error('Dashboard error:', e);
    }
}
window.loadDashboard = loadDashboard;

// ============ TAB NAVIGATION ============
function switchTab(name) {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
    const tabBtn = document.getElementById(`tabBtn-${name}`) || Array.from(document.querySelectorAll('.admin-tab')).find(t => t.getAttribute('onclick')?.includes(`'${name}'`));
    if (tabBtn) tabBtn.classList.add('active');
    const panel = document.getElementById(`panel-${name}`);
    if (panel) panel.classList.add('active');

    if (name === 'codes') {
        window.loadCodes?.();
    } else if (name === 'users') {
        window.loadUsersAdmin?.();
    } else if (name === 'feedback') {
        window.setupRealtimeFeedbackAdmin?.();
    } else if (name === 'bug-reports') {
        window.loadBugReportsAdmin?.();
    } else if (name === 'submissions') {
        window.setupRealtimeSubmissions?.();
    } else if (name === 'blacklist') {
        window.setupRealtimeBlacklist?.();
    } else if (name === 'questions') {
        window.loadDailyQuestionsRealtime?.();
    } else if (name === 'approvals') {
        window.loadApprovalRequests?.();
    }

    if (name !== 'ai') {
        window.AdminAI?.stopMetrics?.();
    } else {
        const metricsSec = document.getElementById('aiSection-metrics');
        if (metricsSec && metricsSec.style.display !== 'none') {
            window.AdminAI?.startMetrics?.();
        }
    }
}
window.switchTab = switchTab;

// ============ ADMIN LEGACY CAPABILITY BRIDGE ============
// Cung cấp các quyền đã xác thực cho module AI, không bao giờ lộ raw ID token.
window.AdminLegacy = Object.freeze({
    request: (path, options) => adminV2(path, options),
    requestRaw: (path, options) => adminV2Raw(path, options),
    getBackendUrl: () => getAdminBackendUrl(),
    isAdmin: () => isPanelAdmin(),
    isSuperAdmin: () => panelRole === 'superadmin',
    isContributor: () => isPanelContributor(),
    toast: (message, type, duration) => showAdminToast(message, type, duration),
    escapeHtml,
    submitChangeRequest: (actionInfo, sourceLabel) => window.submitContributorRequest?.(actionInfo, sourceLabel),
    get isAuthenticated() {
        return Boolean(panelUser && (isPanelAdmin() || isPanelContributor()));
    }
});

window.dispatchEvent(new Event('admin:legacy-ready'));

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdmin);
} else {
    initAdmin();
}
