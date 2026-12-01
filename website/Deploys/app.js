// ============ FIREBASE AUTH & WEB-TO-EXTENSION PASSIVE SYNC ============
let currentUser = null;
let idToken = null;
let _firebaseLoadPromise = null;
let _authListenerAttached = false;
let _pendingWebInteractiveSync = false;

// Tương thích ngược: nếu link/cache cũ mở trang chủ kèm ?connect_ext=1 -> chuyển sang trang đăng nhập riêng /login
(() => {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('connect_ext') === '1' || params.get('source') === 'extension') {
            window.location.replace('/login' + window.location.search);
        }
    } catch (_) { }
})();

async function pushAuthToExtension(user, opts = {}) {
    if (!window.HD247ExtBridge) {
        return { success: false, notInstalled: true };
    }
    return window.HD247ExtBridge.syncAuth(user, opts);
}

async function notifyExtensionLogout() {
    if (!window.HD247ExtBridge) return null;
    return window.HD247ExtBridge.logoutExtension('', 'web_logout');
}

// SECURITY: HTML escape utility to prevent XSS
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function showToast(msg, type = 'success') {
    let t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4000);
}

async function signInWithGoogle() {
    const allBtns = document.querySelectorAll('[onclick*="signInWithGoogle"]');
    allBtns.forEach(btn => {
        if (!btn.dataset.originalText) btn.dataset.originalText = btn.innerHTML;
        btn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 1s linear infinite;display:inline-block;margin-right:8px;vertical-align:middle;"></span> Đang xử lý...';
        btn.style.opacity = '0.7';
        btn.style.pointerEvents = 'none';
    });

    if (!window._firebaseLoaded) {
        await loadFirebaseSDK();
    }
    try {
        _pendingWebInteractiveSync = true;
        const provider = new firebase.auth.GoogleAuthProvider();
        const result = await firebase.auth().signInWithPopup(provider);
        if (result && result.user) {
            const syncRes = await pushAuthToExtension(result.user, {
                mode: 'interactive',
                reason: 'web_login',
                userInitiated: true
            });
            if (syncRes?.success && syncRes?.applied) {
                showToast('✅ Đã đăng nhập & tự động đồng bộ xuống Extension!');
            }
        }
    } catch (error) {
        _pendingWebInteractiveSync = false;
        console.error('Login error:', error);
        showToast('Đăng nhập thất bại: ' + error.message, 'error');
        allBtns.forEach(btn => {
            if (btn.dataset.originalText) {
                btn.innerHTML = btn.dataset.originalText;
                btn.style.opacity = '1';
                btn.style.pointerEvents = 'auto';
            }
        });
    }
}

function signOut() {
    if (typeof firebase !== 'undefined' && firebase.auth) {
        firebase.auth().signOut();
    }
    currentUser = null;
    idToken = null;
    updateAuthUI(null);
    // Đồng bộ đăng xuất sang Extension ngay lập tức
    notifyExtensionLogout().catch(() => { });
}

function loadFirebaseSDK() {
    if (window._firebaseLoaded) return Promise.resolve();
    if (_firebaseLoadPromise) return _firebaseLoadPromise;

    _firebaseLoadPromise = new Promise((resolve, reject) => {
        // Trường hợp trang đã nạp sẵn Firebase SDK tĩnh (ví dụ: terms.html)
        if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
            try {
                if (!firebase.apps.length) {
                    firebase.initializeApp(FIREBASE_CONFIG);
                }
                window._firebaseLoaded = true;
                setupAuthListener();
                resolve();
            } catch (err) {
                _firebaseLoadPromise = null;
                reject(err);
            }
            return;
        }
        const scripts = [
            'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
            'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js'
        ];
        loadScriptsSequential(scripts, 0, resolve, (err) => {
            _firebaseLoadPromise = null;
            reject(err);
        });
    });

    return _firebaseLoadPromise;
}

function loadScriptsSequential(urls, idx, done, onError) {
    if (idx >= urls.length) {
        try {
            if (!firebase.apps.length) {
                firebase.initializeApp(FIREBASE_CONFIG);
            }
            window._firebaseLoaded = true;
            setupAuthListener();
            done();
        } catch (err) {
            if (onError) onError(err);
        }
        return;
    }
    const s = document.createElement('script');
    s.src = urls[idx];
    s.onload = () => loadScriptsSequential(urls, idx + 1, done, onError);
    s.onerror = () => {
        if (onError) onError(new Error('Không thể tải Firebase SDK: ' + urls[idx]));
    };
    document.head.appendChild(s);
}

function setupAuthListener() {
    if (_authListenerAttached) return;
    _authListenerAttached = true;

    firebase.auth().onAuthStateChanged(async (user) => {
        if (user) {
            currentUser = user;
            idToken = await user.getIdToken();
            await ensureUserDoc(user);
            updateAuthUI(user);
            loadUserStatus(user.uid);

            if (!_pendingWebInteractiveSync) {
                // Đồng bộ thụ động an toàn (background.js chỉ cập nhật nếu khớp user hiện tại hoặc chưa chủ động đăng xuất)
                pushAuthToExtension(user, {
                    mode: 'passive',
                    reason: 'session_refresh',
                    userInitiated: false
                }).catch(() => { });
            }
            _pendingWebInteractiveSync = false;
        } else {
            currentUser = null;
            idToken = null;
            _pendingWebInteractiveSync = false;
            updateAuthUI(null);
        }
    });
    // Periodic token refresh to prevent expiration (every 30 min)
    setInterval(async () => {
        if (currentUser) {
            try {
                idToken = await currentUser.getIdToken(true);
            } catch (e) { console.warn('Token refresh failed:', e); }
        }
    }, 30 * 60 * 1000);
}

function firestoreTimestampToDate(value) {
    if (!value) return null;
    if (value.toDate) return value.toDate();
    if (value.timestampValue) return new Date(value.timestampValue);
    return new Date(value);
}

function addDuration(date, duration) {
    const expires = new Date(date);
    if (duration === '1d') expires.setDate(expires.getDate() + 1);
    else if (duration === '1w') expires.setDate(expires.getDate() + 7);
    else if (duration === '1m') expires.setMonth(expires.getMonth() + 1);
    else if (duration === '1y') expires.setFullYear(expires.getFullYear() + 1);
    else return null;
    return expires;
}

async function ensureUserDoc(user) {
    try {
        await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/me/bootstrap', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ displayName: user.displayName || '', photoURL: user.photoURL || '' })
        });
    } catch (e) { console.error('ensureUserDoc error:', e); }
}

function updateAuthUI(user) {
    // Restore buttons first
    document.querySelectorAll('[onclick*="signInWithGoogle"]').forEach(btn => {
        if (btn.dataset.originalText) {
            btn.innerHTML = btn.dataset.originalText;
            btn.style.opacity = '1';
            btn.style.pointerEvents = 'auto';
        }
    });

    const loggedOut = document.getElementById('authLoggedOut');
    const loggedIn = document.getElementById('authLoggedIn');
    const adminLink = document.getElementById('adminLink');
    const fbLogin = document.getElementById('feedbackLoginPrompt');
    const fbForm = document.getElementById('feedbackFormContent');

    if (user) {
        if (loggedOut) loggedOut.style.display = 'none';
        if (loggedIn) loggedIn.style.display = 'flex';
        const avatar = document.getElementById('userAvatar');
        const name = document.getElementById('userName');
        if (avatar) avatar.src = user.photoURL || '';
        if (name) name.textContent = user.displayName || user.email;
        if (adminLink && user.email === ADMIN_EMAIL) adminLink.style.display = 'inline-flex';
        // Show feedback form
        if (fbLogin) fbLogin.style.display = 'none';
        if (fbForm) fbForm.style.display = 'block';
        // Show Google account info in feedback form
        const fbAvatar = document.getElementById('fbUserAvatar');
        const fbDisplayName = document.getElementById('fbUserDisplayName');
        if (fbAvatar && user.photoURL) { fbAvatar.src = user.photoURL; }
        if (fbDisplayName) fbDisplayName.textContent = user.displayName || user.email;
        const freeBtn = document.getElementById('freeActionBtn');
        if (freeBtn) freeBtn.textContent = '🚀 Dùng Ngay';
    } else {
        if (loggedOut) loggedOut.style.display = 'block';
        if (loggedIn) loggedIn.style.display = 'none';
        if (adminLink) adminLink.style.display = 'none';
        if (fbLogin) fbLogin.style.display = 'block';
        if (fbForm) fbForm.style.display = 'none';
        const freeBtn = document.getElementById('freeActionBtn');
        if (freeBtn) freeBtn.textContent = 'Bắt đầu miễn phí';
    }
}

async function loadUserStatus(uid) {
    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/me', {
            headers: { Authorization: `Bearer ${idToken}` }
        });
        if (res.ok) {
            const data = await res.json();
            const profile = data.profile || {};
            const isSuperAdmin = currentUser && currentUser.email === ADMIN_EMAIL;
            let role = data.role || 'user';
            let isPro = profile.isPro || false;
            const proExpiresAt = profile.proExpiresAt;
            if (isPro && proExpiresAt && new Date(proExpiresAt) <= new Date()) {
                isPro = false;
            }
            if (isSuperAdmin || role === 'admin' || role === 'contributor' || role === 'ctv') {
                isPro = true;
            }

            const badge = document.getElementById('userBadge');
            if (badge) {
                if (isSuperAdmin || role === 'admin') {
                    badge.textContent = 'ADMIN';
                    badge.className = isSuperAdmin ? 'badge badge-superadmin' : 'badge badge-admin';
                } else if (role === 'contributor' || role === 'ctv') {
                    badge.textContent = 'CONTRIBUTOR';
                    badge.className = 'badge badge-contributor';
                } else if (isPro) {
                    badge.textContent = 'PRO';
                    badge.className = 'badge badge-pro';
                } else {
                    badge.textContent = 'FREE';
                    badge.className = 'badge badge-free';
                }
            }

            updateProModalUserInfo(profile, role, isPro, isSuperAdmin);

            // Show Panel Link on navbar if Admin or Contributor
            const adminLink = document.getElementById('adminLink');
            if (adminLink) {
                if (isSuperAdmin || role === 'admin') {
                    adminLink.textContent = '⚙️ Admin';
                    adminLink.style.display = 'inline-flex';
                } else if (role === 'contributor' || role === 'ctv') {
                    adminLink.textContent = '🤝 Panel';
                    adminLink.style.display = 'inline-flex';
                } else {
                    adminLink.style.display = 'none';
                }
            }

            if (isPro) {
                const proBtn = document.getElementById('proActionBtn');
                if (proBtn) {
                    if (isSuperAdmin || role === 'admin' || role === 'contributor') {
                        proBtn.textContent = '⚡ Không Giới Hạn AI';
                    } else {
                        proBtn.textContent = '✅ Đã kích hoạt Pro';
                    }
                    proBtn.disabled = true;
                    proBtn.style.opacity = '0.7';
                }
            }

            const freeBtn = document.getElementById('freeActionBtn');
            if (freeBtn) {
                freeBtn.textContent = '🚀 Dùng Ngay (Xem Cài Đặt)';
            }
        }
    } catch (e) { console.error('loadUserStatus error:', e); }
}

function updateProModalUserInfo(profile = {}, role = 'user', isPro = false, isSuperAdmin = false) {
    const avatar = document.getElementById('proModalAvatar');
    const name = document.getElementById('proModalUserName');
    const expiry = document.getElementById('proModalUserExpiry');
    const badge = document.getElementById('proModalBadge');
    const dashBadge = document.getElementById('dashboardProStatusBadge');

    const badgeText = (isSuperAdmin || role === 'admin') ? 'ADMIN' : (role === 'contributor' || role === 'ctv') ? 'CONTRIBUTOR' : isPro ? 'PRO' : 'FREE';
    const badgeClass = (isSuperAdmin || role === 'admin') ? 'badge badge-admin' : (role === 'contributor' || role === 'ctv') ? 'badge badge-contributor' : isPro ? 'badge badge-pro' : 'badge badge-free';

    if (dashBadge) {
        dashBadge.textContent = badgeText;
        dashBadge.className = badgeClass;
    }
    if (badge) {
        badge.textContent = badgeText;
        badge.className = badgeClass;
    }

    if (currentUser) {
        if (avatar) avatar.src = currentUser.photoURL || 'icon/icon48.png';
        if (name) name.textContent = currentUser.displayName || currentUser.email;
        if (expiry) {
            if (isSuperAdmin || role === 'admin' || role === 'contributor') {
                expiry.textContent = 'Quyền hạn vĩnh viễn (Không giới hạn)';
                expiry.style.color = '#38bdf8';
            } else if (isPro) {
                if (profile.proExpiresAt) {
                    const expDate = new Date(profile.proExpiresAt);
                    expiry.textContent = `Hạn dùng Pro: ${expDate.toLocaleDateString('vi-VN')} ${expDate.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
                } else {
                    expiry.textContent = 'Gói Pro đang kích hoạt';
                }
                expiry.style.color = 'var(--neon-green)';
            } else {
                expiry.textContent = 'Đang dùng gói Free (10 câu/ngày)';
                expiry.style.color = 'var(--text-muted)';
            }
        }
    } else {
        if (avatar) avatar.src = 'icon/icon48.png';
        if (name) name.textContent = 'Chưa đăng nhập';
        if (expiry) {
            expiry.textContent = 'Vui lòng đăng nhập để nạp code';
            expiry.style.color = 'var(--text-muted)';
        }
    }
}

// ============ FREE & PRO ACTIONS ============
let _currentInstalledVersion = localStorage.getItem('installed_extension_version') || '2.0.0';
let _latestConfiguredVersion = '2.0.0';
let _latestExtensionZipUrl = ''; // Không để mặc định extension.zip tránh tải nhầm index.html khi chưa load kịp
let _isExtensionDownloadReady = false;

function isInvalidWebLink(url) {
    if (!url || typeof url !== 'string') return true;
    const trimmed = url.trim();
    if (!trimmed || trimmed === '#' || trimmed === 'about:blank' || trimmed === 'extension.zip') return true;

    // Nếu trỏ tới trang web Netlify mà không phải file zip hoặc API tải thực sự
    try {
        const parsed = new URL(trimmed, window.location.href);
        if (parsed.hostname.includes('netlify.app')) {
            if (!parsed.pathname.endsWith('.zip') && !parsed.pathname.includes('/download')) {
                return true;
            }
        }
        // Link trỏ đến chính trang chủ web hiện tại
        if (parsed.origin === window.location.origin && (parsed.pathname === '/' || parsed.pathname === '/index.html' || parsed.pathname === '')) {
            return true;
        }
    } catch (e) {
        return true;
    }
    return false;
}

function setDownloadButtonLoading(message = 'Đang kết nối...') {
    _isExtensionDownloadReady = false;
    const btn = document.getElementById('downloadBtn');
    if (!btn) return;
    btn.classList.add('btn-download-loading');
    btn.setAttribute('title', 'Đang kết nối máy chủ để lấy link tải mới nhất...');
    btn.innerHTML = `
        <svg class="spin-icon dl-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke-dasharray="30" stroke-dashoffset="12"/>
        </svg>
        <span class="dl-text" id="downloadBtnText">${escapeHtml(message)}</span>
    `;
}

function setDownloadButtonReady(version = _latestConfiguredVersion) {
    _isExtensionDownloadReady = true;
    const btn = document.getElementById('downloadBtn');
    if (!btn) return;
    btn.classList.remove('btn-download-loading');
    btn.setAttribute('title', `Nhấn để tải Extension v${version}`);
    btn.innerHTML = `
        <svg class="dl-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path class="dl-arrow-head" d="M12 4v11m0 0l-4-4m4 4l4-4"/>
            <path d="M5 19h14"/>
        </svg>
        <span class="dl-text" id="downloadBtnText">Tải Extension</span>
    `;
    if (_latestExtensionZipUrl && !isInvalidWebLink(_latestExtensionZipUrl)) {
        btn.setAttribute('href', _latestExtensionZipUrl);
        btn.setAttribute('download', `Hoidap247Automation-V${version}.zip`);
    }
}

function handleDownloadBtnClick(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    if (!_isExtensionDownloadReady || !_latestExtensionZipUrl || isInvalidWebLink(_latestExtensionZipUrl)) {
        showToast('⏳ Đang kết nối máy chủ để lấy bản tải mới nhất, vui lòng chờ trong giây lát...');
        fetchExtensionConfigOnce();
        return false;
    }
    performExtensionDownload();
    return false;
}
window.handleDownloadBtnClick = handleDownloadBtnClick;

function compareSemVer(v1, v2) {
    if (!v1 || !v2) return 0;
    const clean1 = String(v1).replace(/^v/i, '').trim();
    const clean2 = String(v2).replace(/^v/i, '').trim();
    const p1 = clean1.split('.').map(n => parseInt(n, 10) || 0);
    const p2 = clean2.split('.').map(n => parseInt(n, 10) || 0);
    const maxLen = Math.max(p1.length, p2.length);
    for (let i = 0; i < maxLen; i++) {
        const num1 = p1[i] || 0;
        const num2 = p2[i] || 0;
        if (num1 > num2) return 1;
        if (num1 < num2) return -1;
    }
    return 0;
}

function updateWebExtensionButtonUI() {
    const btn = document.getElementById('webExtUpdateBtn');
    const badge = document.getElementById('webExtUpdateBadge');
    const curVerEl = document.getElementById('webCurrentVer');
    const latVerEl = document.getElementById('webLatestVer');
    const descEl = document.getElementById('webTooltipDesc');
    const dotEl = document.getElementById('webTooltipDot');
    const titleEl = document.getElementById('webTooltipTitle');

    if (curVerEl) curVerEl.textContent = 'v' + _currentInstalledVersion;
    if (latVerEl) latVerEl.textContent = 'v' + _latestConfiguredVersion;

    const hasNewVersion = compareSemVer(_latestConfiguredVersion, _currentInstalledVersion) > 0;

    if (hasNewVersion) {
        if (btn) {
            btn.classList.remove('is-dimmed');
            btn.classList.add('is-pulsing');
            btn.setAttribute('title', `Có bản mới v${_latestConfiguredVersion}! Nhấp để tải về`);
        }
        if (badge) badge.style.display = 'inline-block';
        if (dotEl) dotEl.style.background = '#10b981';
        if (titleEl) {
            titleEl.textContent = 'CÓ BẢN MỚI CẦN CẬP NHẬT';
            titleEl.style.color = '#34d399';
        }
        if (descEl) descEl.innerHTML = `Đã có bản <b style="color:#34d399;">v${_latestConfiguredVersion}</b>. Nhấn vào nút để tự động tải về file zip mới nhất!`;
    } else {
        if (btn) {
            btn.classList.remove('is-pulsing');
            btn.classList.add('is-dimmed');
            btn.setAttribute('title', `Bạn đang ở bản mới nhất (v${_latestConfiguredVersion})`);
        }
        if (badge) badge.style.display = 'none';
        if (dotEl) dotEl.style.background = '#64748b';
        if (titleEl) {
            titleEl.textContent = 'HỆ THỐNG ĐÃ CẬP NHẬT';
            titleEl.style.color = 'var(--text-secondary)';
        }
        if (descEl) descEl.textContent = 'Bạn đang sử dụng phiên bản mới nhất.';
    }
}

function downloadLatestExtensionZip() {
    if (!_latestExtensionZipUrl || isInvalidWebLink(_latestExtensionZipUrl)) {
        showToast('⏳ Đang lấy link tải Extension mới nhất từ Cloud Server...');
        fetchExtensionConfigOnce().then(() => {
            performExtensionDownload();
        }).catch(e => {
            showToast('❌ Lỗi kết nối Cloud Server: ' + e.message);
        });
        return;
    }
    performExtensionDownload();
}
window.downloadLatestExtensionZip = downloadLatestExtensionZip;

function performExtensionDownload() {
    if (!_latestExtensionZipUrl || isInvalidWebLink(_latestExtensionZipUrl)) {
        showToast('⏳ Đang chuẩn bị link tải từ Cloudflare Server, vui lòng bấm lại sau 2 giây...');
        _latestExtensionZipUrl = `https://hoidap-backend.lehung14122610.workers.dev/api/v2/releases/download?version=${encodeURIComponent(_latestConfiguredVersion)}`;
        setDownloadButtonReady(_latestConfiguredVersion);
        return;
    }
    showToast(`📦 Đang tải file zip Extension v${_latestConfiguredVersion}...`);
    const a = document.createElement('a');
    a.href = _latestExtensionZipUrl;
    a.download = `Hoidap247Automation-V${_latestConfiguredVersion}.zip`;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    _currentInstalledVersion = _latestConfiguredVersion;
    localStorage.setItem('installed_extension_version', _currentInstalledVersion);
    updateWebExtensionButtonUI();
    showToast('✅ Đã tải file zip thành công! Giải nén và nạp lại vào chrome://extensions để hoàn tất.');
}

async function fetchExtensionConfigOnce() {
    try {
        const resp = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/config/extension');
        if (resp.ok) {
            const json = await resp.json();
            applyPlanQuotasToPricing(json.config?.planQuotas);
            const unConfig = json.config?.updateNotification;
            if (unConfig && typeof unConfig === 'object') {
                const ver = unConfig.version || '1.0.1';
                const lnk = unConfig.link || '';
                _latestConfiguredVersion = ver;
                if (lnk && !isInvalidWebLink(lnk)) {
                    _latestExtensionZipUrl = lnk;
                } else {
                    _latestExtensionZipUrl = `https://hoidap-backend.lehung14122610.workers.dev/api/v2/releases/download?version=${encodeURIComponent(_latestConfiguredVersion)}`;
                }
                setDownloadButtonReady(_latestConfiguredVersion);
                updateWebExtensionButtonUI();
                const heroBadge = document.querySelector('.hero-badge');
                if (heroBadge) heroBadge.textContent = '🚀 Phiên bản v' + _latestConfiguredVersion + ' — AI Powered';
                return;
            }
        }
    } catch (e) {
        console.warn('fetchExtensionConfigOnce Worker error:', e);
    }
    // Fallback an toàn: Dùng Cloudflare Worker Download
    if (!_latestExtensionZipUrl || isInvalidWebLink(_latestExtensionZipUrl)) {
        _latestExtensionZipUrl = `https://hoidap-backend.lehung14122610.workers.dev/api/v2/releases/download?version=${encodeURIComponent(_latestConfiguredVersion)}`;
    }
    setDownloadButtonReady(_latestConfiguredVersion);
    updateWebExtensionButtonUI();
}

function setupRealtimeExtensionConfigListener() {
    // Config is loaded securely and efficiently via fetchExtensionConfigOnce()
}

function handleFreeAction() {
    const user = currentUser || (firebase.auth && firebase.auth().currentUser);
    if (user) {
        showToast('📍 Chuyển đến mục Tải Extension...');
        const dlBtn = document.getElementById('downloadBtn');
        const target = dlBtn || document.getElementById('hero');
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (dlBtn) {
                dlBtn.style.transition = 'all 0.3s ease';
                dlBtn.style.boxShadow = '0 0 35px #38bdf8, 0 0 60px #818cf8';
                dlBtn.style.transform = 'scale(1.08)';
                setTimeout(() => {
                    dlBtn.style.boxShadow = '';
                    dlBtn.style.transform = '';
                }, 2200);
            }
        }
    } else {
        signInWithGoogle();
    }
}
window.handleFreeAction = handleFreeAction;

function handleProAction() {
    openProRedeemModal();
}
window.handleProAction = handleProAction;

function openProRedeemModal() {
    const modal = document.getElementById('proRedeemModalOverlay');
    if (modal) modal.classList.add('active');
    if (currentUser) {
        loadUserStatus(currentUser.uid);
    } else {
        updateProModalUserInfo();
    }
    setTimeout(() => {
        const input = document.getElementById('modalProCodeInput');
        if (input) input.focus();
    }, 200);
}
window.openProRedeemModal = openProRedeemModal;

function closeProRedeemModal() {
    const modal = document.getElementById('proRedeemModalOverlay');
    if (modal) modal.classList.remove('active');
}
window.closeProRedeemModal = closeProRedeemModal;

async function executeProRedeem(code, statusEl, submitBtn, inputEl) {
    if (!currentUser || !idToken) {
        showToast('Vui lòng đăng nhập Google trước để kích hoạt!', 'info');
        signInWithGoogle();
        return;
    }
    if (!code) {
        if (statusEl) {
            statusEl.textContent = '⚠️ Vui lòng nhập mã code Pro!';
            statusEl.style.color = '#fbbf24';
            statusEl.style.display = 'block';
        }
        showToast('Vui lòng nhập mã code Pro!', 'error');
        return;
    }

    const originalBtnText = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) {
        submitBtn.textContent = '⏳ Đang kích hoạt...';
        submitBtn.disabled = true;
    }
    if (statusEl) {
        statusEl.textContent = 'Đang kiểm tra và kích hoạt mã...';
        statusEl.style.color = 'var(--text-muted)';
        statusEl.style.display = 'block';
    }

    try {
        const backendUrl = 'https://hoidap-backend.lehung14122610.workers.dev';
        const res = await fetch(`${backendUrl}/api/v2/pro/redeem`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`
            },
            body: JSON.stringify({ code })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `Lỗi kích hoạt (${res.status})`);
        }

        const successMsg = data.message || '🎉 Nâng cấp Pro thành công!';
        showToast(successMsg);
        if (statusEl) {
            statusEl.textContent = '✅ ' + successMsg;
            statusEl.style.color = 'var(--neon-green)';
            statusEl.style.display = 'block';
        }
        if (inputEl) inputEl.value = '';

        await loadUserStatus(currentUser.uid);
        // Đồng bộ trạng thái PRO mới nhất xuống Extension ngay lập tức
        pushAuthToExtension(currentUser, {
            mode: 'passive',
            reason: 'pro_update',
            userInitiated: false
        }).catch(() => { });

        setTimeout(() => {
            closeProRedeemModal();
        }, 1800);
    } catch (e) {
        const errorMsg = '❌ Lỗi: ' + e.message;
        showToast(errorMsg, 'error');
        if (statusEl) {
            statusEl.textContent = errorMsg;
            statusEl.style.color = 'var(--neon-red)';
            statusEl.style.display = 'block';
        }
    } finally {
        if (submitBtn) {
            submitBtn.textContent = originalBtnText || 'Kích Hoạt';
            submitBtn.disabled = false;
        }
    }
}

async function redeemProCode() {
    const input = document.getElementById('proCodeInput');
    const code = (input?.value || '').trim().toUpperCase();
    const submitBtn = document.querySelector('#proCodeSection button');
    await executeProRedeem(code, null, submitBtn, input);
}
window.redeemProCode = redeemProCode;

async function redeemProCodeFromModal() {
    const input = document.getElementById('modalProCodeInput');
    const code = (input?.value || '').trim().toUpperCase();
    const submitBtn = document.getElementById('modalRedeemBtn');
    const statusEl = document.getElementById('modalProRedeemMsg');
    await executeProRedeem(code, statusEl, submitBtn, input);
}
window.redeemProCodeFromModal = redeemProCodeFromModal;

async function redeemProCodeFromDashboard() {
    const input = document.getElementById('dashboardProCodeInput');
    const code = (input?.value || '').trim().toUpperCase();
    const submitBtn = document.getElementById('dashboardRedeemBtn');
    const statusEl = document.getElementById('dashboardProStatusMsg');
    await executeProRedeem(code, statusEl, submitBtn, input);
}
window.redeemProCodeFromDashboard = redeemProCodeFromDashboard;

// ============ REFERRAL DASHBOARD ============
function openDashboardModal() {
    const modal = document.getElementById('dashboardModalOverlay');
    if (modal) modal.classList.add('active');

    if (currentUser) {
        const myCode = 'REF-' + currentUser.uid.substring(0, 6).toUpperCase();
        document.getElementById('myReferralCode').value = myCode;
    }

    // Kiểm tra referralEnabled từ config/main → ẩn form nhập mã nếu admin tắt
    checkReferralEnabled();
    loadDashboardBugRewards();
}

async function loadDashboardBugRewards() {
    const box = document.getElementById('dashboardBugRewardsBox');
    const list = document.getElementById('dashboardBugRewardsList');
    if (!box || !list || !currentUser || !idToken) return;
    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/bug-reports/mine', {
            headers: { Authorization: `Bearer ${idToken}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        const rewards = (data.items || []).filter(r => r.status === 'approved' && r.rewardCode && !r.rewardUsed);
        if (!rewards.length) {
            box.style.display = 'none';
            return;
        }
        box.style.display = 'block';
        list.innerHTML = rewards.map(r => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:8px;background:rgba(15,23,42,0.72);border:1px solid rgba(251,191,36,0.3);">
                <div style="min-width:0;">
                    <div style="font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:800;color:#fbbf24;">${escapeHtml(r.rewardCode)}</div>
                    <div style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">+${Number(r.rewardDays || 7)} ngày PRO • ${escapeHtml(r.title || 'Báo cáo lỗi')}</div>
                </div>
                <button type="button" onclick="quickRedeemBugReward('${escapeHtml(r.rewardCode)}')" style="padding:5px 10px;border-radius:7px;border:none;background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#0f172a;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;">⚡ Kích hoạt</button>
            </div>
        `).join('');
    } catch (_) { }
}

async function quickRedeemBugReward(code) {
    if (!currentUser || !idToken || !code) return;
    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/pro/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ code })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        showToast(data.message || '🎉 Kích hoạt mã thưởng PRO thành công!');
        loadUserStatus(currentUser.uid);
        loadDashboardBugRewards();
        pushAuthToExtension(currentUser, { mode: 'passive', reason: 'pro_update', userInitiated: false }).catch(() => { });
    } catch (e) {
        showToast('Lỗi kích hoạt: ' + e.message, 'error');
    }
}
window.quickRedeemBugReward = quickRedeemBugReward;

async function checkReferralEnabled() {
    try {
        const cfgRes = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/config/extension');
        if (cfgRes.ok) {
            const json = await cfgRes.json();
            const cfg = json.config || {};
            const enabled = cfg.referralEnabled !== false;
            const formEl = document.getElementById('referralInputSection');
            const noticeEl = document.getElementById('referralDisabledNotice');
            const badgeEl = document.getElementById('referralStatusBadge');
            if (formEl) formEl.style.display = enabled ? '' : 'none';
            if (noticeEl) noticeEl.style.display = enabled ? 'none' : 'block';
            if (badgeEl) badgeEl.style.display = enabled ? 'none' : 'inline-block';
        }
    } catch (e) { }
}

function closeDashboardModal() {
    const modal = document.getElementById('dashboardModalOverlay');
    if (modal) modal.classList.remove('active');
}

function copyReferralCode() {
    const input = document.getElementById('myReferralCode');
    const code = input ? input.value : '';
    if (!code || code === 'ĐANG TẢI...') return;
    navigator.clipboard.writeText(code);
    const btn = document.getElementById('copyReferralBtn');
    if (btn) {
        btn.classList.add('copied');
        btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> <span>Đã chép</span>`;
        setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> <span>Sao chép</span>`;
        }, 2000);
    }
    showToast('Đã sao chép mã giới thiệu!');
}

async function submitReferralCode() {
    if (!currentUser || !idToken) {
        showToast('Vui lòng đăng nhập trước!', 'error');
        return;
    }
    const code = document.getElementById('friendReferralCode').value.trim().toUpperCase();
    if (!code) { showToast('Vui lòng nhập mã giới thiệu!', 'error'); return; }
    if (!code.startsWith('REF-')) { showToast('Mã giới thiệu không hợp lệ!', 'error'); return; }

    const myCode = 'REF-' + currentUser.uid.substring(0, 6).toUpperCase();
    if (code === myCode) { showToast('Không thể tự nhập mã của chính mình!', 'error'); return; }

    const btn = document.getElementById('submitReferralBtn');
    if (btn) { btn.textContent = 'Đang xử lý...'; btn.disabled = true; }

    try {
        // backendUrl cố định
        let backendUrl = 'https://hoidap-backend.lehung14122610.workers.dev';
        try {
            const cfgRes = await fetch(`${backendUrl}/api/v2/config/extension`);
            if (cfgRes.ok) {
                const json = await cfgRes.json();
                const cfg = json.config || {};
                // Kiểm tra referralEnabled
                if (cfg.referralEnabled === false) {
                    showToast('Tính năng nhập mã giới thiệu hiện đang tạm đóng bởi Quản trị viên.', 'error');
                    return;
                }
            }
        } catch (e) { }

        const res = await fetch(`${backendUrl}/api/v2/referral/claim`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`
            },
            body: JSON.stringify({ code })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }

        showToast(data.message || '🎉 Nhập mã thành công! Bạn đã được cộng thêm 3 ngày PRO.');
        loadUserStatus(currentUser.uid);
        pushAuthToExtension(currentUser, {
            mode: 'passive',
            reason: 'pro_update',
            userInitiated: false
        }).catch(() => { });
        closeDashboardModal();
    } catch (e) {
        showToast('Lỗi: ' + e.message, 'error');
    } finally {
        if (btn) { btn.textContent = 'Xác Nhận'; btn.disabled = false; }
    }
}

// ============ FEEDBACK — WORKER API ============
function setupRealtimeFeedbacks() {
    loadFeedbacksREST();
}

async function loadFeedbacksREST() {
    const track = document.getElementById('feedbackTrack');
    if (!track) return;
    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/feedback/recent');
        if (res.ok) {
            const data = await res.json();
            renderFeedbackCarousel(data.feedbacks || []);
        }
    } catch (e) {
        track.innerHTML = '<p style="text-align:center;color:var(--text-muted);">Không thể tải đánh giá.</p>';
    }
}

let fbScrollIndex = 0;
let fbCardWidth = 342; // 320 + 22 gap
let _fbUniqueCount = 0;
let _fbAutoResumeTimer = null;

function renderFeedbackCarousel(docs) {
    const track = document.getElementById('feedbackTrack');
    if (!track) return;
    if (_fbAutoResumeTimer) {
        clearTimeout(_fbAutoResumeTimer);
        _fbAutoResumeTimer = null;
    }
    track.classList.remove('auto-scroll', 'is-in-view');
    track.style.transform = '';

    if (!docs.length) {
        _fbUniqueCount = 0;
        track.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:40px;">Chưa có đánh giá nào. Hãy là người đầu tiên!</p>';
        return;
    }

    _fbUniqueCount = docs.length;

    const renderCard = (d) => {
        const rating = Math.max(0, Math.min(5, parseInt(d.rating) || 0)); // SECURITY: Clamp rating
        const text = escapeHtml(d.text || '');
        const name = escapeHtml(d.displayName || 'Ẩn danh');
        const photo = escapeHtml(d.photoURL || '');
        const ts = d.timestamp ? new Date(d.timestamp instanceof Object ? d.timestamp.toDate?.() || d.timestamp : d.timestamp).toLocaleDateString('vi-VN') : '';
        const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
        // SECURITY: Validate photo URL scheme (chỉ cho phép https)
        const safePhoto = photo && (photo.startsWith('https://') || photo.startsWith('http://')) ? photo : '';
        const avatarHtml = safePhoto ? `<img src="${safePhoto}" alt="${name}" class="feedback-avatar">` : `<div class="feedback-avatar" style="display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;color:var(--accent-light);">${name.charAt(0).toUpperCase()}</div>`;

        return `<div class="feedback-card">
            <div class="feedback-card-header">
                ${avatarHtml}
                <div class="feedback-user-info">
                    <div class="feedback-user-name">${name}</div>
                    <div class="feedback-date">${ts}</div>
                </div>
            </div>
            <div class="feedback-stars">${stars}</div>
            ${text ? `<p class="feedback-text">"${text}"</p>` : ''}
        </div>`;
    };

    const singleSetHtml = docs.map(renderCard).join('');
    fbScrollIndex = 0;

    if (docs.length >= 2) {
        const repeatCount = Math.max(1, Math.ceil(4 / docs.length));
        const halfHtml = singleSetHtml.repeat(repeatCount);
        const halfCardCount = docs.length * repeatCount;
        track.innerHTML = halfHtml + halfHtml;
        track.style.setProperty('--carousel-duration', `${Math.max(24, Math.round(halfCardCount * 5.5))}s`);
        track.classList.add('auto-scroll');

        const viewport = document.getElementById('feedbackCarousel') || track;
        const rect = viewport.getBoundingClientRect();
        if (rect.width > 0 && rect.bottom > 0 && rect.top < (window.innerHeight || document.documentElement.clientHeight)) {
            track.classList.add('is-in-view');
        }
    } else {
        track.innerHTML = singleSetHtml;
    }

    // Calculate card width after render (320px + 22px gap)
    const firstCard = track.querySelector('.feedback-card');
    if (firstCard) fbCardWidth = firstCard.offsetWidth + 22;
}

function scrollFeedback(direction) {
    const track = document.getElementById('feedbackTrack');
    if (!track) return;
    const cards = track.querySelectorAll('.feedback-card');
    if (!cards.length) return;
    const totalCount = _fbUniqueCount > 0 ? _fbUniqueCount : cards.length;
    if (totalCount <= 1) return;

    if (_fbAutoResumeTimer) {
        clearTimeout(_fbAutoResumeTimer);
        _fbAutoResumeTimer = null;
    }

    // Tạm dừng auto-scroll khi người dùng bấm mũi tên điều hướng
    track.classList.remove('auto-scroll');

    const firstCard = cards[0];
    if (firstCard && firstCard.offsetWidth > 0) {
        fbCardWidth = firstCard.offsetWidth + 22;
    }

    const carousel = document.getElementById('feedbackCarousel');
    const visibleCount = carousel ? Math.max(1, Math.floor(carousel.offsetWidth / fbCardWidth)) : 1;
    const maxIndex = totalCount > visibleCount ? (totalCount - visibleCount) : Math.max(0, totalCount - 1);

    fbScrollIndex += direction;
    if (fbScrollIndex < 0) fbScrollIndex = maxIndex;
    if (fbScrollIndex > maxIndex) fbScrollIndex = 0;

    track.style.transform = `translateX(-${fbScrollIndex * fbCardWidth}px)`;

    if (_fbUniqueCount >= 2) {
        _fbAutoResumeTimer = setTimeout(() => {
            _fbAutoResumeTimer = null;
            fbScrollIndex = 0;
            track.style.transform = '';
            void track.offsetWidth;
            track.classList.add('auto-scroll');
        }, 7000);
    }
}

// ============ FEEDBACK FORM ============
let fbSelectedRating = 0;

function initFeedbackForm() {
    const stars = document.querySelectorAll('#fbStars .fb-star');
    stars.forEach(star => {
        star.addEventListener('click', () => {
            fbSelectedRating = parseInt(star.getAttribute('data-val'));
            stars.forEach(s => {
                const val = parseInt(s.getAttribute('data-val'));
                s.textContent = val <= fbSelectedRating ? '★' : '☆';
                s.classList.toggle('active', val <= fbSelectedRating);
            });
        });
        star.addEventListener('mouseenter', () => {
            const hoverVal = parseInt(star.getAttribute('data-val'));
            stars.forEach(s => {
                const val = parseInt(s.getAttribute('data-val'));
                s.textContent = val <= hoverVal ? '★' : '☆';
            });
        });
    });
    const starsContainer = document.getElementById('fbStars');
    if (starsContainer) {
        starsContainer.addEventListener('mouseleave', () => {
            stars.forEach(s => {
                const val = parseInt(s.getAttribute('data-val'));
                s.textContent = val <= fbSelectedRating ? '★' : '☆';
                s.classList.toggle('active', val <= fbSelectedRating);
            });
        });
    }
}

async function submitWebFeedback() {
    if (!currentUser) { showToast('Vui lòng đăng nhập!', 'error'); return; }
    const name = currentUser.displayName || currentUser.email;
    const text = (document.getElementById('fbText')?.value || '').trim();
    if (!text && fbSelectedRating === 0) { showToast('Vui lòng đánh giá hoặc nhập nội dung!', 'error'); return; }

    const btn = document.getElementById('fbSubmitBtn');
    if (btn) { btn.textContent = 'Đang gửi...'; btn.disabled = true; }

    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/feedback', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({
                rating: fbSelectedRating,
                text: text
            })
        });
        if (!res.ok) {
            const errData = await res.json().catch(() => null);
            throw new Error(errData?.error || `HTTP ${res.status}`);
        }
        showToast('🎉 Cảm ơn bạn đã gửi đánh giá!');
        document.getElementById('fbText').value = '';
        fbSelectedRating = 0;
        document.querySelectorAll('#fbStars .fb-star').forEach(s => { s.textContent = '☆'; s.classList.remove('active'); });
    } catch (e) {
        showToast('Lỗi: ' + e.message, 'error');
    }
    if (btn) { btn.textContent = 'Gửi đánh giá'; btn.disabled = false; }
}

// ============ GUIDE MODALS ============
const guideData = {
    step1: {
        title: '📥 Cài đặt Extension',
        steps: [
            { text: 'Tải file extension từ nút "Tải Extension" trên trang chủ. File sẽ là một file .zip.', img: 'images/guide-step1-download.png', imgAlt: 'Ảnh: Nút tải extension trên trang chủ' },
            { text: 'Giải nén file .zip ra một thư mục trên máy tính. Nhớ vị trí thư mục này.', img: 'images/guide-step1-extract.png', imgAlt: 'Ảnh: Giải nén file zip' },
            { text: 'Mở Chrome, nhập <code>chrome://extensions</code> vào thanh địa chỉ rồi nhấn Enter.', img: 'images/guide-step1-extensions-page.png', imgAlt: 'Ảnh: Trang chrome://extensions' },
            { text: 'Bật <b>Developer Mode</b> (Chế độ nhà phát triển) ở góc trên bên phải.', img: 'images/guide-step1-dev-mode.png', imgAlt: 'Ảnh: Bật Developer Mode' },
            { text: 'Click <b>"Load unpacked"</b> (Tải tiện ích đã giải nén), chọn thư mục extension vừa giải nén.', img: 'images/guide-step1-load-unpacked.png', imgAlt: 'Ảnh: Load unpacked extension' },
            { text: 'Extension đã được cài đặt! Icon sẽ xuất hiện trên thanh công cụ Chrome.', img: 'images/guide-step1-installed.png', imgAlt: 'Ảnh: Extension đã cài thành công' }
        ]
    },
    step2: {
        title: '🔑 Đăng nhập Google 1 chạm',
        steps: [
            { text: 'Mở <a href="https://hoidap247.com" target="_blank">hoidap247.com</a> rồi click icon extension để mở Side Panel.', img: 'images/guide-step3-open-panel.png', imgAlt: 'Ảnh: Mở side panel extension' },
            { text: 'Bấm nút <b>"Đăng nhập"</b> — trình duyệt tự mở trang đăng nhập của Hoidap247 Automation để xác thực bằng tài khoản Google.', img: 'images/guide-step2-save-login.png', imgAlt: 'Ảnh: Đăng nhập Google qua Website' },
            { text: 'Đăng nhập xong, phiên tài khoản tự đồng bộ xuống Extension và bạn được đưa quay lại tab Hoidap247 sau vài giây.', img: 'images/guide-step2-create-key.png', imgAlt: 'Ảnh: Kết nối thành công' }
        ]
    },
    step3: {
        title: '🚀 Chọn AI & Khởi động',
        steps: [
            { text: 'Mở <a href="https://hoidap247.com" target="_blank">hoidap247.com</a> trên Chrome.', img: 'images/guide-step3-open-site.png', imgAlt: 'Ảnh: Mở trang Hoidap247' },
            { text: 'Click icon extension trên thanh công cụ để mở Side Panel.', img: 'images/guide-step3-open-panel.png', imgAlt: 'Ảnh: Mở side panel extension' },
            { text: 'Chọn AI (khuyên dùng <b>Auto</b> — tự chọn mô hình theo độ khó), khối lớp, môn học, số lượt và chữ ký.', img: 'images/guide-step3-config.png', imgAlt: 'Ảnh: Cấu hình extension' },
            { text: 'Nhấn <b>"KHỞI ĐỘNG AUTO"</b> để hệ thống tự tìm câu hỏi, giải và nộp — hoặc bấm nút <b>"Giải AI"</b> cạnh nút Trả lời để giải riêng từng câu.', img: 'images/guide-step3-start.png', imgAlt: 'Ảnh: Nhấn nút khởi động' },
            { text: 'Theo dõi tiến trình trên Terminal. Bấm <b>"🛑 HỦY AUTO"</b> bất kỳ lúc nào để dừng.', img: 'images/guide-step3-terminal.png', imgAlt: 'Ảnh: Terminal đang chạy' }
        ]
    }
};

function openGuideModal(stepId) {
    const overlay = document.getElementById('guideModalOverlay');
    const content = document.getElementById('guideModalContent');
    if (!overlay || !content) return;
    const guide = guideData[stepId];
    if (!guide) return;

    let html = `<h2>${guide.title}</h2>`;
    guide.steps.forEach((s, i) => {
        html += `<div class="guide-step">
            <span class="guide-step-num">${i + 1}</span>
            <p>${s.text}</p>
            <div class="guide-img-placeholder">
                <img src="${s.img}" alt="${s.imgAlt}" onclick="openLightbox('${s.img}', '${s.imgAlt.replace(/'/g, "\\'")}')" title="Click để phóng to ảnh" onerror="this.style.display='none';this.parentNode.innerHTML='📷 ${s.imgAlt}<br><small style=color:var(--text-muted)>File: ${s.img}</small>'">
            </div>
        </div>`;
    });
    content.innerHTML = html;
    overlay.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeGuideModal() {
    const overlay = document.getElementById('guideModalOverlay');
    if (overlay) overlay.classList.remove('active');
    document.body.style.overflow = '';
}

// ============ IMAGE LIGHTBOX ============
function openLightbox(imgSrc, imgAlt) {
    const overlay = document.getElementById('imgLightboxOverlay');
    const img = document.getElementById('lightboxImg');
    const caption = document.getElementById('lightboxCaption');
    if (!overlay || !img) return;
    img.src = imgSrc;
    img.alt = imgAlt || '';
    if (caption) caption.textContent = imgAlt || '';
    overlay.classList.add('active');
    // Prevent guide modal from closing
    event && event.stopPropagation();
}

function closeLightbox() {
    const overlay = document.getElementById('imgLightboxOverlay');
    if (overlay) overlay.classList.remove('active');
}

// ============ MOBILE NAV ============
function toggleMobileNav() {
    const links = document.getElementById('navLinks');
    if (links) links.classList.toggle('open');
}

// ============ NAVBAR SCROLL ============
window.addEventListener('scroll', () => {
    const nav = document.getElementById('navbar');
    if (nav) nav.style.background = window.scrollY > 50 ? 'rgba(10,14,26,0.95)' : 'rgba(10,14,26,0.8)';
});

// ============ INIT ============
document.addEventListener('DOMContentLoaded', () => {
    // Initial loading state for login buttons
    if (!document.getElementById('spinStyleWeb')) {
        const style = document.createElement('style');
        style.id = 'spinStyleWeb';
        style.textContent = '@keyframes spin { 100% { transform: rotate(360deg); } }';
        document.head.appendChild(style);
    }
    document.querySelectorAll('[onclick*="signInWithGoogle"]').forEach(btn => {
        btn.dataset.originalText = btn.innerHTML;
        btn.style.opacity = '0.85';
        btn.style.pointerEvents = 'none';
    });

    loadFirebaseSDK().then(() => {
        setupRealtimeFeedbacks();
        // Load Louisaga Mode for website UI updates
        loadLouisagaModeForWeb();
    }).catch((e) => {
        console.error('Firebase SDK load error:', e);
        // Re-enable login buttons on error
        document.querySelectorAll('[onclick*="signInWithGoogle"]').forEach(btn => {
            if (btn.dataset.originalText) {
                btn.innerHTML = btn.dataset.originalText;
                btn.style.opacity = '1';
                btn.style.pointerEvents = 'auto';
            }
        });
    });

    // TIMEOUT PROTECTION: Re-enable buttons after 10s if SDK still loading
    setTimeout(() => {
        document.querySelectorAll('[onclick*="signInWithGoogle"]').forEach(btn => {
            if (btn.style.pointerEvents === 'none') {
                if (btn.dataset.originalText) btn.innerHTML = btn.dataset.originalText;
                btn.style.opacity = '1';
                btn.style.pointerEvents = 'auto';
            }
        });
    }, 10000);
    initFeedbackForm();

    // Smooth scroll for nav links
    document.querySelectorAll('a[href^="#"]').forEach(a => {
        a.addEventListener('click', (e) => {
            const href = a.getAttribute('href');
            if (!href || href === '#') return;
            e.preventDefault();
            const target = document.querySelector(href);
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const links = document.getElementById('navLinks');
            if (links) links.classList.remove('open');
        });
    });

    // Close lightbox/modal on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const lightbox = document.getElementById('imgLightboxOverlay');
            if (lightbox && lightbox.classList.contains('active')) {
                closeLightbox();
            } else {
                closeGuideModal();
            }
        }
    });
});

// ============ LOUISAGA MODE (WEBSITE) ============
async function loadLouisagaModeForWeb() {
    try {
        const res = await fetch('https://hoidap-backend.lehung14122610.workers.dev/api/v2/config/extension');
        if (!res.ok) return;
        const data = await res.json();
        if (!data.config?.louisagaMode) return;

        applyLouisagaWebUI();
    } catch (e) {
        console.warn('loadLouisagaModeForWeb:', e);
    }
}

function applyLouisagaWebUI() {
    // 1. Update hero stats: hide "4+ AI Models" → generic
    const heroStats = document.querySelectorAll('.hero-stat');
    heroStats.forEach(stat => {
        const label = stat.querySelector('.hero-stat-label');
        const value = stat.querySelector('.hero-stat-value');
        if (label && label.textContent.includes('AI Models')) {
            value.textContent = '⚡';
            label.textContent = 'AI Siêu Tốc';
        }
    });

    // 2. Update hero subtitle — generic, no model names
    const heroSub = document.querySelector('.hero-subtitle');
    if (heroSub) {
        heroSub.textContent = 'Bấm một nút — AI tự chọn mô hình hợp độ khó, giải chi tiết từng ý, vẽ hình học chuẩn SGK, gõ đáp án như người thật và tự nộp bài. Toán, Lý, Hóa, Văn, Anh, Tin… đủ mọi môn.';
    }

    // 3. Update feature cards — generic AI text
    const featureCards = document.querySelectorAll('.feature-card');
    featureCards.forEach(card => {
        const h3 = card.querySelector('h3');
        const p = card.querySelector('p');
        if (h3 && (h3.textContent.includes('Gemini') || h3.textContent.includes('AI Thông Minh'))) {
            h3.textContent = 'AI Thông Minh';
            if (p) p.textContent = 'Sử dụng công nghệ AI tiên tiến nhất — tự động xử lý mọi dạng bài tập nhanh chóng và chính xác.';
        }
    });

    // 4. Update pricing — hide model names
    const pricingFeatures = document.querySelectorAll('.pricing-features li');
    pricingFeatures.forEach(li => {
        if (li.textContent.includes('Llama 4 Scout')) li.textContent = '✅ AI Tiêu chuẩn';
        if (li.textContent.includes('Llama 3.3')) li.textContent = '✅ Suy luận nâng cao Mức 1';
        if (li.textContent.includes('AI Cao cấp')) li.textContent = '✅ AI Cao cấp';
        if (li.textContent.includes('Mô hình cao cấp')) li.textContent = '✅ Suy luận nâng cao Mức 2';
    });

    // 5. Update hero badge — version
    const heroBadge = document.querySelector('.hero-badge');
    if (heroBadge) heroBadge.textContent = '🚀 Phiên bản v' + _latestConfiguredVersion + ' — AI Powered';
}

// ============ BẢNG GIÁ: HẠN MỨC ĐỘNG TỪ CONFIG MÁY CHỦ ============
// Lấy planQuotas (Firestore config/main) để mô tả gói luôn khớp hạn mức thật.
function applyPlanQuotasToPricing(raw) {
    if (!raw || typeof raw !== 'object') return;
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const costStd = Math.max(1, num(raw.creditCostStandard ?? raw.usageCostStandard, 10));
    const freeLimit = num(raw.freeDailyLimit, 10) || 10;
    const freeCredits = num(raw.freeDailyCredits ?? raw.freeDailyUsage, freeLimit * costStd);
    const proCredits = num(raw.proDailyCredits ?? raw.proDailyUsage, 0);
    const values = {
        freeQuestions: String(Math.max(1, Math.floor(freeCredits / costStd))),
        freeLoops: String(num(raw.freeMaxLoops, 10) || 10),
        proLoops: String(num(raw.proMaxLoops, 100) || 100),
        proUsage: proCredits > 0 ? `Gấp ${Math.max(2, Math.round(proCredits / Math.max(1, freeCredits)))} lần` : 'Không giới hạn'
    };
    document.querySelectorAll('[data-quota]').forEach((el) => {
        const v = values[el.getAttribute('data-quota')];
        if (v) el.textContent = v;
    });
}

// ============ TERMINAL DEMO: "XEM AI LÀM VIỆC" ============
// Chỉ chạy khi thẻ nằm trong màn hình & trang không ở trạng thái nghỉ (perf-idle).
function initAiTerminalDemo() {
    const body = document.getElementById('aiTerminalBody');
    const bar = document.getElementById('aiTerminalProgress');
    const box = document.getElementById('aiTerminalDemo');
    if (!body || !bar || !box) return;

    const scripts = [
        [
            ['t-dim', '› ', 't-blue', 'Quét trang… tìm thấy câu mới · Toán 9'],
            ['t-dim', '› ', 't-purple', 'Auto-Router → AI Pro · suy luận vừa'],
            ['t-dim', '› ', '', 'Đang giải ý a), b), c)…'],
            ['t-dim', '› ', 't-green', '📐 Vẽ hình: tam giác ABC nội tiếp (O)'],
            ['t-dim', '› ', '', '⌨️ Gõ đáp án như người thật…'],
            ['t-dim', '› ', 't-amber', '[AUTO] Tự nộp sau 3s · ký tên ✓'],
            ['t-dim', '✓ ', 't-green', 'Đã nộp! Chuyển sang câu tiếp theo']
        ],
        [
            ['t-dim', '› ', 't-blue', 'Quét trang… câu mới · Hóa học 11'],
            ['t-dim', '› ', 't-purple', 'Auto-Router → AI Standard · nhanh'],
            ['t-dim', '› ', '', 'Cân bằng phương trình, tính số mol…'],
            ['t-dim', '› ', '', 'Định dạng công thức chuẩn MathJax'],
            ['t-dim', '› ', '', '⌨️ Gõ đáp án như người thật…'],
            ['t-dim', '› ', 't-amber', '[AUTO] Tự nộp sau 3s · ký tên ✓'],
            ['t-dim', '✓ ', 't-green', 'Đã nộp! Chuyển sang câu tiếp theo']
        ],
        [
            ['t-dim', '› ', 't-blue', 'Quét trang… câu mới · Tin học 10'],
            ['t-dim', '› ', 't-purple', 'Auto-Router → AI Reasoning Pro · sâu'],
            ['t-dim', '› ', '', 'Phân tích thuật toán, viết code Python…'],
            ['t-dim', '› ', '', 'Đóng gói khối code chuẩn TinyMCE'],
            ['t-dim', '› ', '', '⌨️ Gõ đáp án như người thật…'],
            ['t-dim', '› ', 't-amber', '[AUTO] Tự nộp sau 3s · ký tên ✓'],
            ['t-dim', '✓ ', 't-green', 'Đã nộp! Chuyển sang câu tiếp theo']
        ]
    ];

    let scriptIdx = 0;
    let lineIdx = 0;
    let timer = 0;
    let visible = false;

    function makeLine(parts) {
        const div = document.createElement('div');
        div.className = 'ai-term-line';
        for (let i = 0; i < parts.length; i += 2) {
            const span = document.createElement('span');
            if (parts[i]) span.className = parts[i];
            span.textContent = parts[i + 1];
            div.appendChild(span);
        }
        return div;
    }

    function tick() {
        timer = 0;
        if (!visible) return;
        if (document.documentElement.classList.contains('perf-idle') || document.hidden) {
            timer = setTimeout(tick, 1200);
            return;
        }
        const script = scripts[scriptIdx];
        const old = body.querySelector('.ai-term-caret');
        if (old) old.remove();
        if (lineIdx < script.length) {
            const line = makeLine(script[lineIdx]);
            const caret = document.createElement('span');
            caret.className = 'ai-term-caret';
            line.appendChild(caret);
            body.appendChild(line);
            lineIdx++;
            bar.style.width = `${Math.round((lineIdx / script.length) * 100)}%`;
            timer = setTimeout(tick, lineIdx === script.length ? 2200 : 820);
        } else {
            body.textContent = '';
            bar.style.width = '0%';
            lineIdx = 0;
            scriptIdx = (scriptIdx + 1) % scripts.length;
            timer = setTimeout(tick, 380);
        }
    }

    if ('IntersectionObserver' in window) {
        new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                visible = e.isIntersecting;
                if (visible && !timer) tick();
            });
        }, { threshold: 0.2 }).observe(box);
    } else {
        visible = true;
        tick();
    }
}

window.addEventListener('DOMContentLoaded', () => {
    updateWebExtensionButtonUI();
    fetchExtensionConfigOnce();
    loadFirebaseSDK();
    initAiTerminalDemo();
});


