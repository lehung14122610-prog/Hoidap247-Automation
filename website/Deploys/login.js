/**
 * DEDICATED LOGIN & ANTIGRAVITY AUTH-SUCCESS CONTROLLER — Hoidap247 Automation
 * Hỗ trợ đăng nhập Web thường (/login), Web-First SSO cho Extension (/login?source=extension),
 * Nạp Code PRO & Trang Cá Nhân (Referral) hoạt động trực tiếp trên trang.
 */
(() => {
    const EXT_DEFAULT_ID = window.HD247ExtBridge?.EXT_DEFAULT_ID || 'jgljbhknailihdkogggcakbagbnbhhfg';
    const BACKEND_URL = window.HD247ExtBridge?.EXT_BACKEND_URL || 'https://hoidap-backend.lehung14122610.workers.dev';

    const params = new URLSearchParams(window.location.search);
    const pathname = window.location.pathname || '';
    const isAuthSuccessPath = pathname.includes('auth-success');
    const rawExtId = (params.get('extId') || '').trim();
    const isExtensionFlow = Boolean(
        params.get('source') === 'extension' ||
        params.get('connect_ext') === '1' ||
        (isAuthSuccessPath && params.get('app') === 'extension')
    );

    const _loginCtx = {
        isExtensionFlow,
        isAuthSuccessPath,
        state: (params.get('state') || '').trim().slice(0, 128),
        extId: /^[a-p]{32}$/.test(rawExtId) ? rawExtId : EXT_DEFAULT_ID,
        switchRequested: params.get('switch') === '1',
        syncInFlight: false,
        synced: false,
        countdownTimer: null
    };

    // Làm gọn thanh địa chỉ ngay khi đã đọc context vào bộ nhớ
    if (window.history && window.history.replaceState && !isAuthSuccessPath) {
        try {
            const cleanUrl = isExtensionFlow ? '/login?source=extension' : '/login';
            window.history.replaceState({}, document.title, cleanUrl);
        } catch (_) {}
    }

    let _currentUser = null;
    let _idToken = null;
    let _userProfile = {};
    let _userStatus = null; // { role, isPro, isSuperAdmin }
    let _haloStop = null;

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
        const t = document.createElement('div');
        t.className = `toast ${type}`;
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 4000);
    }
    window.showToast = showToast;

    function clearAutoReturnTimer() {
        if (_loginCtx.countdownTimer) {
            clearInterval(_loginCtx.countdownTimer);
            _loginCtx.countdownTimer = null;
        }
    }

    function getBadgeMeta() {
        if (!_userStatus) return { text: 'FREE', cls: 'badge badge-free' };
        if (_userStatus.isSuperAdmin || _userStatus.role === 'admin') {
            return {
                text: 'ADMIN',
                cls: _userStatus.isSuperAdmin ? 'badge badge-superadmin' : 'badge badge-admin'
            };
        }
        if (_userStatus.role === 'contributor' || _userStatus.role === 'ctv') {
            return { text: 'CONTRIBUTOR', cls: 'badge badge-contributor' };
        }
        if (_userStatus.isPro) {
            return { text: 'PRO', cls: 'badge badge-pro' };
        }
        return { text: 'FREE', cls: 'badge badge-free' };
    }

    function updateHeaderMeta() {
        const pill = document.getElementById('loginScopePill');
        const title = document.getElementById('loginTitle');
        const subtitle = document.getElementById('loginSubtitle');

        if (_loginCtx.isExtensionFlow) {
            if (pill) {
                pill.textContent = '🔐 Xác thực & Đồng bộ Extension';
                pill.classList.remove('is-web');
            }
            if (title) title.innerHTML = 'Kết nối <span class="gradient-text">Extension Chrome</span>';
            if (subtitle) {
                subtitle.textContent = 'Đăng nhập tài khoản Google trên Website để đồng bộ phiên làm việc trực tiếp xuống Extension Hoidap247.';
            }
        } else {
            if (pill) {
                pill.textContent = '✨ Tài khoản Hoidap247 Automation';
                pill.classList.add('is-web');
            }
            if (title) title.innerHTML = 'Đăng nhập <span class="gradient-text">Hệ thống</span>';
            if (subtitle) {
                subtitle.textContent = 'Đăng nhập để quản lý gói PRO, theo dõi lịch sử giải bài và tự động đồng bộ với Extension Chrome.';
            }
        }
    }

    function updateNavbarAuth(user) {
        const loggedOut = document.getElementById('authLoggedOut');
        const loggedIn = document.getElementById('authLoggedIn');
        const avatar = document.getElementById('userAvatar');
        const nameEl = document.getElementById('userName');
        const badgeEl = document.getElementById('userBadge');
        const adminLink = document.getElementById('adminLink');

        if (user) {
            if (loggedOut) loggedOut.style.display = 'none';
            if (loggedIn) loggedIn.style.display = 'flex';
            if (avatar) avatar.src = user.photoURL || 'icon/icon48.png';
            if (nameEl) nameEl.textContent = user.displayName || user.email || '';
            const badgeMeta = getBadgeMeta();
            if (badgeEl) {
                badgeEl.textContent = badgeMeta.text;
                badgeEl.className = badgeMeta.cls;
            }
            const confirmBadge = document.getElementById('loginAccountBadge');
            if (confirmBadge) {
                confirmBadge.textContent = badgeMeta.text;
                confirmBadge.className = badgeMeta.cls;
            }
            const successBadge = document.getElementById('authSuccessBadge');
            if (successBadge) {
                successBadge.textContent = badgeMeta.text;
                successBadge.className = badgeMeta.cls;
            }
            if (adminLink) {
                const isStaff = _userStatus && (_userStatus.isSuperAdmin || _userStatus.role === 'admin' || _userStatus.role === 'contributor' || _userStatus.role === 'ctv');
                if (isStaff) {
                    adminLink.textContent = (_userStatus.role === 'contributor' || _userStatus.role === 'ctv') ? '🤝 Panel' : '⚙️ Admin';
                    adminLink.style.display = 'inline-flex';
                } else if (typeof ADMIN_EMAIL === 'string' && user.email === ADMIN_EMAIL) {
                    adminLink.textContent = '⚙️ Admin';
                    adminLink.style.display = 'inline-flex';
                } else {
                    adminLink.style.display = 'none';
                }
            }
        } else {
            if (loggedOut) loggedOut.style.display = 'block';
            if (loggedIn) loggedIn.style.display = 'none';
            if (adminLink) adminLink.style.display = 'none';
        }
        updateProModalUserInfo();
    }

    function updateProModalUserInfo() {
        const avatar = document.getElementById('proModalAvatar');
        const name = document.getElementById('proModalUserName');
        const expiry = document.getElementById('proModalUserExpiry');
        const badge = document.getElementById('proModalBadge');

        const badgeMeta = getBadgeMeta();
        if (badge) {
            badge.textContent = _currentUser ? badgeMeta.text : 'FREE';
            badge.className = _currentUser ? badgeMeta.cls : 'badge badge-free';
        }

        if (_currentUser) {
            const rawPhoto = _currentUser.photoURL || '';
            if (avatar) {
                avatar.src = (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://')) ? rawPhoto : 'icon/icon48.png';
            }
            if (name) name.textContent = _currentUser.displayName || _currentUser.email || '';
            if (expiry) {
                const st = _userStatus || { role: 'user', isPro: false, isSuperAdmin: false };
                if (st.isSuperAdmin || st.role === 'admin' || st.role === 'contributor' || st.role === 'ctv') {
                    expiry.textContent = 'Quyền hạn vĩnh viễn (Không giới hạn)';
                    expiry.style.color = '#38bdf8';
                } else if (st.isPro) {
                    if (_userProfile?.proExpiresAt) {
                        const expDate = new Date(_userProfile.proExpiresAt);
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

    async function refreshUserProfile(user, { forceRefreshToken = false } = {}) {
        if (!user) return;
        try {
            _idToken = await user.getIdToken(forceRefreshToken);
            await fetch(`${BACKEND_URL}/api/v2/me/bootstrap`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${_idToken}`
                },
                body: JSON.stringify({
                    displayName: user.displayName || '',
                    photoURL: user.photoURL || ''
                })
            }).catch(() => {});

            const res = await fetch(`${BACKEND_URL}/api/v2/me`, {
                headers: { Authorization: `Bearer ${_idToken}` }
            });
            if (!res.ok) return;
            const data = await res.json();
            const profile = data.profile || {};
            _userProfile = profile;
            const isSuperAdmin = typeof ADMIN_EMAIL === 'string' && user.email === ADMIN_EMAIL;
            const role = data.role || profile.role || 'user';
            let isPro = Boolean(profile.isPro);
            if (isPro && profile.proExpiresAt && new Date(profile.proExpiresAt) <= new Date()) {
                isPro = false;
            }
            if (isSuperAdmin || role === 'admin' || role === 'contributor' || role === 'ctv') {
                isPro = true;
            }
            _userStatus = { role, isPro, isSuperAdmin };
            updateNavbarAuth(user);
        } catch (err) {
            console.warn('[Login] refreshUserProfile warn:', err);
        }
    }

    function showAuthWorkspaceView() {
        clearAutoReturnTimer();
        stopAntigravityHalo();
        const authView = document.getElementById('loginAuthView');
        const successView = document.getElementById('authSuccessView');
        if (successView) successView.style.display = 'none';
        if (authView) authView.style.display = 'flex';
    }

    function renderLoginCardState(state, extra = {}) {
        showAuthWorkspaceView();
        const body = document.getElementById('loginCardBody');
        if (!body) return;

        const googleSvg = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
        </svg>`;

        if (state === 'loading') {
            body.innerHTML = `
                <div class="login-loading-box">
                    <span class="login-spinner"></span>
                    <span>Đang kiểm tra phiên đăng nhập...</span>
                </div>
            `;
            return;
        }

        if (state === 'logged_out') {
            const errBox = extra.errorMessage
                ? `<div class="login-hint-box error">${escapeHtml(extra.errorMessage)}</div>`
                : '';
            body.innerHTML = `
                ${errBox}
                <button type="button" class="login-btn-google" id="loginGoogleBtn" onclick="handleLoginGoogleSignIn()">
                    ${googleSvg}
                    <span>Tiếp tục với Google</span>
                </button>
            `;
            return;
        }

        if (state === 'logged_in_confirm' && _currentUser) {
            const rawPhoto = _currentUser.photoURL || '';
            const safePhoto = (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://'))
                ? escapeHtml(rawPhoto)
                : 'icon/icon48.png';
            const displayName = escapeHtml(_currentUser.displayName || (_currentUser.email ? _currentUser.email.split('@')[0] : 'Người dùng'));
            const email = escapeHtml(_currentUser.email || '');
            const badgeMeta = getBadgeMeta();
            const switchHint = _loginCtx.switchRequested
                ? `<div class="login-hint-box warning">🔄 Bạn vừa đăng xuất khỏi Extension. Chọn <b>Tiếp tục với tài khoản này</b> hoặc bấm <b>Đổi tài khoản Google khác</b> bên dưới.</div>`
                : '';
            const errBox = extra.errorMessage
                ? `<div class="login-hint-box error">${escapeHtml(extra.errorMessage)}</div>`
                : '';

            const primaryLabel = _loginCtx.isExtensionFlow
                ? '✅ Tiếp tục với tài khoản này'
                : '✅ Tiếp tục & Đồng bộ Extension';

            body.innerHTML = `
                ${switchHint}
                ${errBox}
                <div class="login-account-card">
                    <div class="login-account-left">
                        <img class="login-account-avatar" src="${safePhoto}" alt="Avatar" onerror="this.src='icon/icon48.png'">
                        <div class="login-account-meta">
                            <div class="login-account-name">${displayName}</div>
                            <div class="login-account-email">${email}</div>
                        </div>
                    </div>
                    <span id="loginAccountBadge" class="${badgeMeta.cls}">${escapeHtml(badgeMeta.text)}</span>
                </div>
                <button type="button" class="login-btn-primary" onclick="confirmContinueWithCurrentUser()">
                    <span>${primaryLabel}</span>
                </button>
                <button type="button" class="login-btn-secondary" onclick="switchLoginGoogleAccount()">
                    <span>🔄 Đổi tài khoản Google khác</span>
                </button>
                ${!_loginCtx.isExtensionFlow ? `<a href="index.html" class="login-btn-secondary"><span>🏠 Về trang chủ</span></a>` : ''}
            `;
            return;
        }

        if (state === 'syncing') {
            const label = _loginCtx.isExtensionFlow
                ? 'Đang xác thực & đồng bộ phiên xuống Extension...'
                : 'Đang hoàn tất đăng nhập...';
            body.innerHTML = `
                <div class="login-loading-box">
                    <span class="login-spinner"></span>
                    <span>${escapeHtml(label)}</span>
                </div>
            `;
            return;
        }

        if (state === 'error') {
            const errMsg = extra.errorMessage || 'Không thể kết nối với Extension.';
            const isNotInstalled = Boolean(extra.notInstalled);
            const isBanned = Boolean(extra.isBanned);
            body.innerHTML = `
                <div class="login-hint-box error">${escapeHtml(errMsg)}</div>
                ${isBanned
                    ? `<button type="button" class="login-btn-secondary" onclick="switchLoginGoogleAccount()"><span>🔄 Chọn tài khoản Google khác</span></button>`
                    : `<button type="button" class="login-btn-primary" onclick="retryExtensionSync()"><span>🔄 Thử kết nối lại</span></button>`
                }
                ${isNotInstalled
                    ? `<a href="index.html#hero" class="login-btn-secondary"><span>📥 Xem hướng dẫn / Tải Extension</span></a>`
                    : ''
                }
            `;
        }
    }

    // ===== GOOGLE ANTIGRAVITY INSPIRED RADIAL PARTICLE HALO (GPU-SAVER) =====
    function stopAntigravityHalo() {
        if (typeof _haloStop === 'function') {
            _haloStop();
            _haloStop = null;
        }
    }

    function startAntigravityHalo() {
        stopAntigravityHalo();
        const stage = document.getElementById('authSuccessView');
        const canvas = document.getElementById('antigravityHaloCanvas');
        if (!stage || !canvas) return;
        const ctx = canvas.getContext('2d', { alpha: true });
        if (!ctx) return;

        const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let width = 0;
        let height = 0;
        let dpr = 1;
        let particles = [];
        let rafId = 0;
        let lastTime = 0;

        function spectralColor(angleRad) {
            const norm = ((angleRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const t = norm / (Math.PI * 2);
            const stops = [
                [249, 115, 22],
                [245, 158, 11],
                [56, 189, 248],
                [59, 130, 246],
                [99, 102, 241],
                [168, 85, 247],
                [236, 72, 153]
            ];
            const scaled = t * stops.length;
            const i0 = Math.floor(scaled) % stops.length;
            const i1 = (i0 + 1) % stops.length;
            const frac = scaled - Math.floor(scaled);
            const r = Math.round(stops[i0][0] + (stops[i1][0] - stops[i0][0]) * frac);
            const g = Math.round(stops[i0][1] + (stops[i1][1] - stops[i0][1]) * frac);
            const b = Math.round(stops[i0][2] + (stops[i1][2] - stops[i0][2]) * frac);
            return `${r}, ${g}, ${b}`;
        }

        function rebuildParticles() {
            dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            width = stage.clientWidth || window.innerWidth;
            height = stage.clientHeight || window.innerHeight;
            canvas.width = Math.max(1, Math.floor(width * dpr));
            canvas.height = Math.max(1, Math.floor(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const minDim = Math.min(width, height);
            const innerR = Math.max(170, minDim * 0.25);
            const outerR = Math.max(330, minDim * 0.62);
            const rings = 9;
            particles = [];

            for (let ring = 0; ring < rings; ring++) {
                const ratio = ring / (rings - 1);
                const baseRadius = innerR + ratio * (outerR - innerR);
                const count = Math.round(28 + ring * 10);
                const speed = (ring % 2 === 0 ? 1 : -1) * (0.014 + (1 - ratio) * 0.012);
                const dashLen = 4 + ratio * 7.5;
                const lineWidth = 1.6 + ratio * 1.4;
                const alpha = 0.26 + (1 - Math.abs(ratio - 0.35)) * 0.46;

                for (let i = 0; i < count; i++) {
                    const jitter = ((i * 73 + ring * 31) % 100) / 100 - 0.5;
                    const angle = (i / count) * Math.PI * 2 + ring * 0.17 + jitter * 0.05;
                    const radius = baseRadius + jitter * 18;
                    const isDot = (i + ring) % 5 === 0;
                    particles.push({
                        angle,
                        radius,
                        speed,
                        dashLen,
                        lineWidth,
                        alpha: Math.min(0.84, Math.max(0.18, alpha + jitter * 0.12)),
                        isDot
                    });
                }
            }
        }

        function drawFrame(dt) {
            ctx.clearRect(0, 0, width, height);
            const cx = width * 0.5;
            const cy = height * 0.52;

            ctx.lineCap = 'round';
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i];
                if (!reducedMotion && dt > 0) {
                    p.angle += p.speed * dt;
                }
                const cos = Math.cos(p.angle);
                const sin = Math.sin(p.angle);
                const rgb = spectralColor(p.angle + 0.85);
                ctx.strokeStyle = `rgba(${rgb}, ${p.alpha.toFixed(2)})`;
                ctx.fillStyle = `rgba(${rgb}, ${p.alpha.toFixed(2)})`;

                if (p.isDot) {
                    ctx.beginPath();
                    ctx.arc(cx + cos * p.radius, cy + sin * p.radius, p.lineWidth * 0.8, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    const r1 = p.radius;
                    const r2 = p.radius + p.dashLen;
                    ctx.lineWidth = p.lineWidth;
                    ctx.beginPath();
                    ctx.moveTo(cx + cos * r1, cy + sin * r1);
                    ctx.lineTo(cx + cos * r2, cy + sin * r2);
                    ctx.stroke();
                }
            }
        }

        function tick(ts) {
            if (document.hidden || stage.style.display === 'none') {
                rafId = 0;
                return;
            }
            if (!lastTime) lastTime = ts;
            const dt = Math.min(0.05, (ts - lastTime) / 1000);
            lastTime = ts;
            drawFrame(dt);
            if (!reducedMotion) {
                rafId = window.requestAnimationFrame(tick);
            }
        }

        function onVisibilityChange() {
            if (!document.hidden && !reducedMotion && !rafId && stage.style.display !== 'none') {
                lastTime = 0;
                rafId = window.requestAnimationFrame(tick);
            }
        }

        function onResize() {
            rebuildParticles();
            drawFrame(0);
        }

        rebuildParticles();
        drawFrame(0);
        if (!reducedMotion) {
            rafId = window.requestAnimationFrame(tick);
        }

        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', onVisibilityChange);

        _haloStop = () => {
            if (rafId) window.cancelAnimationFrame(rafId);
            rafId = 0;
            window.removeEventListener('resize', onResize);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }

    function showAuthSuccessStage({ user, extSyncResult, autoRedirect = false }) {
        clearAutoReturnTimer();
        const authView = document.getElementById('loginAuthView');
        const successView = document.getElementById('authSuccessView');
        const subtitleEl = document.getElementById('authSuccessSubtitle');
        const secondaryEl = document.getElementById('authSuccessSecondary');
        const accountPill = document.getElementById('authSuccessAccountPill');
        const pillAvatar = document.getElementById('authSuccessAvatar');
        const pillEmail = document.getElementById('authSuccessEmail');
        const pillBadge = document.getElementById('authSuccessBadge');

        if (authView) authView.style.display = 'none';
        if (successView) successView.style.display = 'flex';

        if (user && accountPill) {
            const rawPhoto = user.photoURL || '';
            if (pillAvatar) {
                pillAvatar.src = (rawPhoto.startsWith('https://') || rawPhoto.startsWith('http://')) ? rawPhoto : 'icon/icon48.png';
            }
            if (pillEmail) {
                pillEmail.textContent = user.email || user.displayName || '';
            }
            if (pillBadge) {
                const badgeMeta = getBadgeMeta();
                pillBadge.textContent = badgeMeta.text;
                pillBadge.className = badgeMeta.cls;
            }
            accountPill.style.display = 'inline-flex';
        }

        if (_loginCtx.isExtensionFlow) {
            try {
                window.history.replaceState({}, document.title, '/auth-success?app=extension');
            } catch (_) {}

            if (autoRedirect) {
                let secondsLeft = 3;
                if (subtitleEl) {
                    subtitleEl.innerHTML = `Bạn sẽ tự động được chuyển về Hoidap247 sau <span id="authSuccessCountdown">${secondsLeft}</span>s. <a href="javascript:void(0)" class="auth-success-link" onclick="returnToHoidapFromLogin()">Nhấn vào đây</a> nếu chưa tự chuyển.`;
                }
                if (secondaryEl) {
                    secondaryEl.innerHTML = `<button type="button" class="auth-success-stay-btn" onclick="stayOnWebsiteAfterAuth()">Ở lại trang web</button>`;
                }
                _loginCtx.countdownTimer = setInterval(() => {
                    secondsLeft -= 1;
                    const countEl = document.getElementById('authSuccessCountdown');
                    if (secondsLeft <= 0) {
                        clearAutoReturnTimer();
                        returnToHoidapFromLogin();
                    } else if (countEl) {
                        countEl.textContent = String(secondsLeft);
                    }
                }, 1000);
            } else {
                if (subtitleEl) {
                    subtitleEl.innerHTML = `Tài khoản đã được đồng bộ với Extension. <a href="javascript:void(0)" class="auth-success-link" onclick="returnToHoidapFromLogin()">Nhấn vào đây</a> để quay lại Hoidap247.`;
                }
                if (secondaryEl) secondaryEl.innerHTML = '';
            }
        } else {
            try {
                window.history.replaceState({}, document.title, '/auth-success');
            } catch (_) {}

            const extNote = extSyncResult?.success && extSyncResult?.applied
                ? 'Phiên làm việc đã tự động đồng bộ xuống Extension Chrome.'
                : 'Tài khoản của bạn đã sẵn sàng trên hệ thống.';
            if (subtitleEl) {
                subtitleEl.innerHTML = `${escapeHtml(extNote)} <a href="index.html" class="auth-success-link">Về trang chủ</a>`;
            }
            if (secondaryEl) secondaryEl.innerHTML = '';
        }

        startAntigravityHalo();
    }

    async function completeAuthFlow(user, { autoRedirect = true } = {}) {
        if (!user) {
            renderLoginCardState('logged_out');
            return;
        }
        _loginCtx.syncInFlight = true;
        renderLoginCardState('syncing');

        const bridge = window.HD247ExtBridge;
        const syncRes = bridge
            ? await bridge.syncAuth(user, {
                mode: _loginCtx.isExtensionFlow ? 'connect_ext' : 'interactive',
                reason: _loginCtx.isExtensionFlow ? 'login_page_extension' : 'login_page_web',
                state: _loginCtx.state,
                userInitiated: true,
                extId: _loginCtx.extId
            })
            : { success: false, notInstalled: true, error: 'Thiếu bridge đồng bộ Extension.' };

        _loginCtx.syncInFlight = false;

        if (_loginCtx.isExtensionFlow) {
            if (syncRes && syncRes.success) {
                _loginCtx.synced = true;
                _loginCtx.switchRequested = false;
                showToast('✅ Đã xác thực & đồng bộ xuống Extension!');
                showAuthSuccessStage({
                    user,
                    extSyncResult: syncRes,
                    autoRedirect: Boolean(autoRedirect)
                });
            } else {
                renderLoginCardState('error', {
                    errorMessage: syncRes?.notInstalled
                        ? 'Chưa tìm thấy Extension Hoidap247 Automation đang bật. Hãy kiểm tra chrome://extensions rồi bấm Thử kết nối lại.'
                        : (syncRes?.error || 'Đồng bộ đăng nhập thất bại.'),
                    notInstalled: Boolean(syncRes?.notInstalled),
                    isBanned: Boolean(syncRes?.isBanned)
                });
            }
            return;
        }

        if (syncRes?.isBanned) {
            renderLoginCardState('error', {
                errorMessage: syncRes.error,
                isBanned: true
            });
            return;
        }

        _loginCtx.synced = true;
        showToast(syncRes?.success ? '✅ Đăng nhập & đồng bộ Extension thành công!' : '✅ Đăng nhập thành công!');
        showAuthSuccessStage({ user, extSyncResult: syncRes, autoRedirect: false });
    }

    async function runGooglePopup({ forceSelectAccount = false } = {}) {
        if (typeof firebase === 'undefined' || !firebase.auth) {
            showToast('Đang tải hệ thống đăng nhập, vui lòng thử lại sau giây lát...', 'error');
            return;
        }
        _loginCtx.syncInFlight = true;
        renderLoginCardState('syncing');
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            provider.addScope('profile');
            provider.addScope('email');
            if (forceSelectAccount || _loginCtx.switchRequested) {
                provider.setCustomParameters({ prompt: 'select_account' });
            }
            const result = await firebase.auth().signInWithPopup(provider);
            if (!result || !result.user) {
                throw new Error('Không nhận được thông tin tài khoản Google.');
            }
            _currentUser = result.user;
            _idToken = await result.user.getIdToken(true);
            updateNavbarAuth(result.user);
            await refreshUserProfile(result.user);
            await completeAuthFlow(result.user, { autoRedirect: true });
        } catch (error) {
            _loginCtx.syncInFlight = false;
            const code = error?.code || '';
            const friendlyMsg = (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request')
                ? 'Bạn đã đóng cửa sổ đăng nhập Google. Bấm lại để tiếp tục.'
                : ('Đăng nhập thất bại: ' + (error?.message || error));
            if (_currentUser) {
                renderLoginCardState('logged_in_confirm', { errorMessage: friendlyMsg });
            } else {
                renderLoginCardState('logged_out', { errorMessage: friendlyMsg });
            }
        }
    }

    // ===== MODALS: NẠP CODE PRO & TRANG CÁ NHÂN (HOẠT ĐỘNG THẬT) =====
    function openProRedeemModal() {
        // Ngăn auto-redirect đóng tab trong khi người dùng đang thao tác Nạp Code PRO
        clearAutoReturnTimer();
        const modal = document.getElementById('proRedeemModalOverlay');
        if (modal) modal.classList.add('active');
        const msgEl = document.getElementById('modalProRedeemMsg');
        if (msgEl) {
            msgEl.style.display = 'none';
            msgEl.textContent = '';
        }
        if (_currentUser) {
            refreshUserProfile(_currentUser);
        } else {
            updateProModalUserInfo();
        }
        setTimeout(() => {
            const input = document.getElementById('modalProCodeInput');
            if (input) input.focus();
        }, 180);
    }

    function closeProRedeemModal() {
        const modal = document.getElementById('proRedeemModalOverlay');
        if (modal) modal.classList.remove('active');
    }

    async function redeemProCodeFromModal() {
        const inputEl = document.getElementById('modalProCodeInput');
        const submitBtn = document.getElementById('modalRedeemBtn');
        const statusEl = document.getElementById('modalProRedeemMsg');
        const code = (inputEl?.value || '').trim().toUpperCase();

        if (!_currentUser) {
            showToast('Vui lòng đăng nhập Google trước để kích hoạt!', 'info');
            closeProRedeemModal();
            runGooglePopup({ forceSelectAccount: _loginCtx.switchRequested });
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

        const origBtnText = submitBtn ? submitBtn.textContent : '';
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
            const token = await _currentUser.getIdToken(true);
            _idToken = token;
            const res = await fetch(`${BACKEND_URL}/api/v2/pro/redeem`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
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

            await refreshUserProfile(_currentUser, { forceRefreshToken: true });
            if (window.HD247ExtBridge) {
                window.HD247ExtBridge.syncAuth(_currentUser, {
                    mode: 'passive',
                    reason: 'pro_update',
                    userInitiated: false,
                    extId: _loginCtx.extId
                }).catch(() => {});
            }

            setTimeout(() => {
                closeProRedeemModal();
            }, 1600);
        } catch (err) {
            const errMsg = '❌ Lỗi: ' + err.message;
            showToast(errMsg, 'error');
            if (statusEl) {
                statusEl.textContent = errMsg;
                statusEl.style.color = 'var(--neon-red)';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) {
                submitBtn.textContent = origBtnText || 'Xác Nhận Kích Hoạt';
                submitBtn.disabled = false;
            }
        }
    }

    async function checkReferralEnabled() {
        try {
            const cfgRes = await fetch(`${BACKEND_URL}/api/v2/config/extension`);
            if (!cfgRes.ok) return;
            const json = await cfgRes.json();
            const cfg = json.config || {};
            const enabled = cfg.referralEnabled !== false;
            const formEl = document.getElementById('referralInputSection');
            const noticeEl = document.getElementById('referralDisabledNotice');
            const badgeEl = document.getElementById('referralStatusBadge');
            if (formEl) formEl.style.display = enabled ? '' : 'none';
            if (noticeEl) noticeEl.style.display = enabled ? 'none' : 'block';
            if (badgeEl) badgeEl.style.display = enabled ? 'none' : 'inline-block';
        } catch (_) {}
    }

    function openDashboardModal() {
        clearAutoReturnTimer();
        if (!_currentUser) {
            showToast('Vui lòng đăng nhập để mở Trang Cá Nhân!', 'info');
            runGooglePopup({ forceSelectAccount: _loginCtx.switchRequested });
            return;
        }
        const modal = document.getElementById('dashboardModalOverlay');
        if (modal) modal.classList.add('active');
        const myCodeInput = document.getElementById('myReferralCode');
        if (myCodeInput) {
            myCodeInput.value = 'REF-' + _currentUser.uid.substring(0, 6).toUpperCase();
        }
        checkReferralEnabled();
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
        if (!_currentUser) {
            showToast('Vui lòng đăng nhập trước!', 'error');
            return;
        }
        const friendInput = document.getElementById('friendReferralCode');
        const code = (friendInput?.value || '').trim().toUpperCase();
        if (!code) { showToast('Vui lòng nhập mã giới thiệu!', 'error'); return; }
        if (!code.startsWith('REF-')) { showToast('Mã giới thiệu không hợp lệ!', 'error'); return; }

        const myCode = 'REF-' + _currentUser.uid.substring(0, 6).toUpperCase();
        if (code === myCode) { showToast('Không thể tự nhập mã của chính mình!', 'error'); return; }

        const btn = document.getElementById('submitReferralBtn');
        if (btn) { btn.textContent = 'Đang xử lý...'; btn.disabled = true; }

        try {
            try {
                const cfgRes = await fetch(`${BACKEND_URL}/api/v2/config/extension`);
                if (cfgRes.ok) {
                    const json = await cfgRes.json();
                    if (json.config?.referralEnabled === false) {
                        showToast('Tính năng nhập mã giới thiệu hiện đang tạm đóng bởi Quản trị viên.', 'error');
                        return;
                    }
                }
            } catch (_) {}

            const token = await _currentUser.getIdToken(true);
            _idToken = token;
            const res = await fetch(`${BACKEND_URL}/api/v2/referral/claim`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({ code })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || `HTTP ${res.status}`);
            }

            showToast(data.message || '🎉 Nhập mã thành công! Bạn đã được cộng thêm 3 ngày PRO.');
            if (friendInput) friendInput.value = '';
            await refreshUserProfile(_currentUser, { forceRefreshToken: true });
            if (window.HD247ExtBridge) {
                window.HD247ExtBridge.syncAuth(_currentUser, {
                    mode: 'passive',
                    reason: 'pro_update',
                    userInitiated: false,
                    extId: _loginCtx.extId
                }).catch(() => {});
            }
            closeDashboardModal();
        } catch (err) {
            showToast('Lỗi: ' + err.message, 'error');
        } finally {
            if (btn) { btn.textContent = 'Xác Nhận'; btn.disabled = false; }
        }
    }

    // ===== GLOBAL HANDLERS FOR BUTTONS =====
    window.openProRedeemModal = openProRedeemModal;
    window.closeProRedeemModal = closeProRedeemModal;
    window.redeemProCodeFromModal = redeemProCodeFromModal;
    window.openDashboardModal = openDashboardModal;
    window.closeDashboardModal = closeDashboardModal;
    window.copyReferralCode = copyReferralCode;
    window.submitReferralCode = submitReferralCode;

    window.handleLoginGoogleSignIn = () => runGooglePopup({ forceSelectAccount: _loginCtx.switchRequested });
    window.switchLoginGoogleAccount = () => runGooglePopup({ forceSelectAccount: true });
    window.confirmContinueWithCurrentUser = async () => {
        if (!_currentUser) {
            await runGooglePopup({ forceSelectAccount: _loginCtx.switchRequested });
            return;
        }
        await completeAuthFlow(_currentUser, { autoRedirect: true });
    };
    window.retryExtensionSync = async () => {
        if (_currentUser) {
            await completeAuthFlow(_currentUser, { autoRedirect: true });
        } else {
            renderLoginCardState('logged_out');
        }
    };
    window.returnToHoidapFromLogin = async () => {
        clearAutoReturnTimer();
        const bridge = window.HD247ExtBridge;
        const res = bridge ? await bridge.focusHoidapTab(_loginCtx.extId, true) : null;
        if (!res || res.timeout || res.unavailable || !res.success) {
            window.location.href = 'https://hoidap247.com';
        } else if (!res.closedAuthTab) {
            const subtitleEl = document.getElementById('authSuccessSubtitle');
            if (subtitleEl) {
                subtitleEl.innerHTML = 'Đã đưa bạn về Hoidap247. <a href="index.html" class="auth-success-link">Về trang chủ</a>';
            }
        }
    };
    window.stayOnWebsiteAfterAuth = () => {
        clearAutoReturnTimer();
        const subtitleEl = document.getElementById('authSuccessSubtitle');
        const secondaryEl = document.getElementById('authSuccessSecondary');
        if (subtitleEl) {
            subtitleEl.innerHTML = 'Bạn đang ở lại Website. <a href="index.html" class="auth-success-link">Về trang chủ</a>';
        }
        if (secondaryEl) secondaryEl.innerHTML = '';
    };
    window.handleLoginSignOut = async () => {
        clearAutoReturnTimer();
        closeProRedeemModal();
        closeDashboardModal();
        try {
            if (typeof firebase !== 'undefined' && firebase.auth) {
                await firebase.auth().signOut();
            }
        } catch (_) {}
        _currentUser = null;
        _idToken = null;
        _userProfile = {};
        _userStatus = null;
        _loginCtx.synced = false;
        _loginCtx.isAuthSuccessPath = false;
        if (window.HD247ExtBridge) {
            window.HD247ExtBridge.logoutExtension(_loginCtx.extId, 'login_page_logout').catch(() => {});
        }
        try {
            window.history.replaceState({}, document.title, _loginCtx.isExtensionFlow ? '/login?source=extension' : '/login');
        } catch (_) {}
        updateNavbarAuth(null);
        renderLoginCardState('logged_out');
        showToast('Đã đăng xuất tài khoản.', 'success');
    };
    window.toggleMobileNav = () => {
        const links = document.getElementById('navLinks');
        if (links) links.classList.toggle('open');
    };

    // ===== BOOTSTRAP FIREBASE, KEYBOARD & AUTH LISTENER =====
    function initLoginPage() {
        updateHeaderMeta();

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeProRedeemModal();
                closeDashboardModal();
            }
        });

        const modalProInput = document.getElementById('modalProCodeInput');
        if (modalProInput) {
            modalProInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    redeemProCodeFromModal();
                }
            });
        }

        const friendRefInput = document.getElementById('friendReferralCode');
        if (friendRefInput) {
            friendRefInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submitReferralCode();
                }
            });
        }

        if (typeof firebase === 'undefined' || typeof FIREBASE_CONFIG === 'undefined') {
            renderLoginCardState('error', {
                errorMessage: 'Không thể tải cấu hình đăng nhập Firebase. Vui lòng tải lại trang.'
            });
            return;
        }

        if (!firebase.apps.length) {
            firebase.initializeApp(FIREBASE_CONFIG);
        }

        firebase.auth().onAuthStateChanged(async (user) => {
            if (user) {
                _currentUser = user;
                _idToken = await user.getIdToken();
                updateNavbarAuth(user);
                refreshUserProfile(user);

                if (_loginCtx.syncInFlight || _loginCtx.synced) return;

                if (_loginCtx.isAuthSuccessPath) {
                    showAuthSuccessStage({ user, extSyncResult: { success: true }, autoRedirect: false });
                    return;
                }
                renderLoginCardState('logged_in_confirm');
            } else {
                _currentUser = null;
                _idToken = null;
                _userProfile = {};
                _userStatus = null;
                updateNavbarAuth(null);

                if (_loginCtx.syncInFlight) return;

                if (_loginCtx.isAuthSuccessPath) {
                    _loginCtx.isAuthSuccessPath = false;
                    try {
                        window.history.replaceState({}, document.title, _loginCtx.isExtensionFlow ? '/login?source=extension' : '/login');
                    } catch (_) {}
                }
                renderLoginCardState('logged_out');
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initLoginPage);
    } else {
        initLoginPage();
    }
})();
