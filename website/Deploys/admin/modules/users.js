// ============ ADMIN MODULE: USERS MANAGEMENT ============

let adminUserMap = new Map();
let _cachedSubmissionsHdMap = new Map(); // uid -> Set of hd247 users
let _currentEditingUid = null;

function getInitialsAvatarSvg(name, email) {
    const text = (name || email || 'U').trim();
    const char = (text.charAt(0) || 'U').toUpperCase();
    const gradients = [
        ['#8b5cf6', '#6366f1'],
        ['#ec4899', '#f43f5e'],
        ['#3b82f6', '#06b6d4'],
        ['#10b981', '#059669'],
        ['#f59e0b', '#d97706'],
        ['#a855f7', '#7c3aed']
    ];
    const idx = Math.abs((text.charCodeAt(0) + (text.charCodeAt(1) || 0))) % gradients.length;
    const [c1, c2] = gradients[idx];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
<defs>
<linearGradient id="g_${char.charCodeAt(0)}" x1="0%" y1="0%" x2="100%" y2="100%">
<stop offset="0%" stop-color="${c1}"/>
<stop offset="100%" stop-color="${c2}"/>
</linearGradient>
</defs>
<rect width="96" height="96" rx="48" fill="url(#g_${char.charCodeAt(0)})"/>
<text x="50%" y="54%" font-family="system-ui, -apple-system, sans-serif" font-size="42" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="middle">${char}</text>
</svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

window.getInitialsAvatarSvg = getInitialsAvatarSvg;

window.adminUserMap = adminUserMap;

async function refreshAdminUserMap(forceRefresh = false) {
    if (adminUserMap.size > 0 && !forceRefresh) return adminUserMap;
    try {
        const data = await adminV2('/api/v2/admin/users');
        const items = data.items || [];
        adminUserMap.clear();
        items.forEach(u => {
            if (u && u.id) adminUserMap.set(u.id, u);
        });
    } catch (e) {
        console.warn('refreshAdminUserMap error:', e);
    }
    return adminUserMap;
}

async function fetchHd247AccountsFromSubmissions() {
    try {
        const data = await adminV2('/api/v2/admin/submissions?limit=100');
        _cachedSubmissionsHdMap = new Map();
        (data.items || []).forEach(item => {
            const uid = item.uid;
            const hdUser = item.hoidap247User;
            if (uid && hdUser && typeof hdUser === 'string' && hdUser.trim()) {
                if (!_cachedSubmissionsHdMap.has(uid)) {
                    _cachedSubmissionsHdMap.set(uid, new Set());
                }
                _cachedSubmissionsHdMap.get(uid).add(hdUser.trim());
            }
        });
    } catch (e) {
        console.warn('fetchHd247AccountsFromSubmissions error:', e);
    }
}

function isUserChatBannedClient(user) {
    if (!user?.blogChatBanned) return false;
    if (!user.blogChatBanUntil) return true;
    const d = new Date(user.blogChatBanUntil);
    if (Number.isNaN(d.getTime())) return true;
    return d > new Date();
}

function formatDateVN(val) {
    if (!val) return '-';
    try {
        let d = null;
        if (typeof val === 'string' || typeof val === 'number') {
            d = new Date(val);
        } else if (val.toDate && typeof val.toDate === 'function') {
            d = val.toDate();
        } else if (val.timestampValue) {
            d = new Date(val.timestampValue);
        } else if (val._seconds !== undefined) {
            d = new Date(val._seconds * 1000);
        } else if (val.seconds !== undefined) {
            d = new Date(val.seconds * 1000);
        } else {
            d = new Date(val);
        }
        if (!d || isNaN(d.getTime())) return '-';
        return d.toLocaleString('vi-VN', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    } catch (e) { return '-'; }
}

function parseHd247Account(raw) {
    if (!raw) return null;
    let s = String(raw).trim();
    if (!s) return null;

    const urlMatch = s.match(/thong-tin-ca-nhan\/([^\/?#\s]+)/i);
    let identifier = '';
    if (urlMatch) {
        identifier = urlMatch[1];
    } else {
        identifier = s.replace(/^https?:\/\/[^\/]+\/?/i, '').replace(/^thong-tin-ca-nhan\/?/i, '').replace(/^[@/]+/, '').trim();
    }
    identifier = identifier.replace(/\/+$/, '');
    if (!identifier) return null;

    return {
        identifier: identifier,
        url: `https://hoidap247.com/thong-tin-ca-nhan/${encodeURIComponent(identifier)}`
    };
}

async function promptAddHdAccount(uid) {
    const input = prompt('Nhập tên người dùng hoặc link trang cá nhân Hoidap247:');
    if (!input || !input.trim()) return;
    const parsed = parseHd247Account(input);
    if (!parsed) { alert('Tên hoặc liên kết không hợp lệ!'); return; }

    try {
        const u = adminUserMap.get(uid) || {};
        const accounts = Array.isArray(u.hoidap247Accounts) ? [...u.hoidap247Accounts] : [];
        if (!accounts.includes(parsed.identifier)) {
            accounts.push(parsed.identifier);
            await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: JSON.stringify({ hoidap247Accounts: accounts }) });
            u.hoidap247Accounts = accounts;
            u.hoidap247User = accounts.join(', ');
            adminUserMap.set(uid, u);
            renderUsersRows();
            showAdminToast(`✅ Đã thêm tài khoản HD247: ${parsed.identifier}`, 'success');
        } else {
            showAdminToast('Tài khoản này đã tồn tại trong danh sách!', 'warning');
        }
    } catch (e) {
        showAdminToast('Lỗi thêm tài khoản: ' + e.message, 'error');
    }
}

async function promptEditUserCredits(uid, currentCredits) {
    const input = prompt(`Nhập hạn mức Credits riêng mỗi ngày cho tài khoản này:\n(Nhập 0 để dùng hạn mức mặc định theo gói)`, currentCredits || 0);
    if (input === null) return;
    const num = Math.max(0, parseInt(input.trim(), 10) || 0);
    try {
        await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, {
            method: 'PATCH',
            body: JSON.stringify({ customDailyCredits: num })
        });
        const u = adminUserMap.get(uid) || {};
        u.customDailyCredits = num;
        adminUserMap.set(uid, u);
        renderUsersRows();
        showAdminToast(num > 0 ? `✅ Đã cấp riêng ${num} Credits/ngày cho tài khoản!` : `✅ Đã hoàn tác về hạn mức Credits mặc định của gói!`, 'success');
    } catch (e) {
        showAdminToast('Lỗi cập nhật Credits: ' + e.message, 'error');
    }
}

function copyReferralCode(code) {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
        showAdminToast(`📋 Đã sao chép mã giới thiệu: ${code}`, 'info');
    }).catch(() => {
        prompt('Sao chép mã giới thiệu:', code);
    });
}

async function loadUsersAdmin() {
    const tbody = document.getElementById('usersTableBody');
    if (!tbody) return;
    try {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:var(--text-muted);"><div class="ext-spinner" style="display:inline-block; margin-right:8px;"></div> Đang tải danh sách người dùng...</td></tr>';
        
        await Promise.all([
            refreshAdminUserMap(true),
            fetchHd247AccountsFromSubmissions()
        ]);

        const statUsers = document.getElementById('statTotalUsers');
        if (statUsers) statUsers.textContent = adminUserMap.size;
        renderUsersRows();
    } catch (e) {
        console.error('loadUsersAdmin error:', e);
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:var(--neon-red); padding:30px;">Lỗi tải danh sách người dùng: ${escapeHtml(e.message)}</td></tr>`;
    }
}

function renderUsersRows() {
    const tbody = document.getElementById('usersTableBody');
    if (!tbody) return;

    const query = document.getElementById('userSearchInput')?.value.trim().toLowerCase() || '';
    const roleFilter = document.getElementById('userRoleFilter')?.value || 'all';
    const planFilter = document.getElementById('userPlanFilter')?.value || 'all';
    const statusFilter = document.getElementById('userStatusFilter')?.value || 'all';

    tbody.innerHTML = '';
    let displayedCount = 0;

    adminUserMap.forEach((f, uid) => {
        const email = (f.email || '').toLowerCase();
        const name = f.displayName || 'Chưa đặt tên';
        const isPro = (f.isPro || false) && !window.isExpired?.(f.proExpiresAt);
        const isBanned = f.isBanned || false;
        let role = (f.role || (f.email === window.ADMIN_EMAIL ? 'admin' : 'user')).toLowerCase();
        if (f.email === window.ADMIN_EMAIL) role = 'superadmin';

        const hdAccountsSet = new Set();
        if (Array.isArray(f.hoidap247Accounts)) {
            f.hoidap247Accounts.forEach(acc => { if (acc && typeof acc === 'string') hdAccountsSet.add(acc.trim()); });
        }
        if (f.hoidap247User && typeof f.hoidap247User === 'string') {
            f.hoidap247User.split(/[,;\s]+/).forEach(acc => { if (acc) hdAccountsSet.add(acc.trim()); });
        }
        if (f.hd247Accounts && Array.isArray(f.hd247Accounts)) {
            f.hd247Accounts.forEach(acc => { if (acc && typeof acc === 'string') hdAccountsSet.add(acc.trim()); });
        }
        if (_cachedSubmissionsHdMap.has(uid)) {
            _cachedSubmissionsHdMap.get(uid).forEach(acc => hdAccountsSet.add(acc));
        }

        const hdAccounts = Array.from(hdAccountsSet);
        const hdAccountsText = hdAccounts.join(' ').toLowerCase();

        // Filters
        if (roleFilter !== 'all') {
            if (roleFilter === 'admin' && role !== 'admin' && role !== 'superadmin') return;
            if (roleFilter === 'superadmin' && role !== 'superadmin') return;
            if (roleFilter === 'contributor' && role !== 'contributor' && role !== 'ctv') return;
            if (roleFilter === 'user' && role !== 'user') return;
        }

        if (planFilter !== 'all') {
            if (planFilter === 'pro' && !isPro) return;
            if (planFilter === 'free' && isPro) return;
        }

        if (statusFilter !== 'all') {
            if (statusFilter === 'active' && isBanned) return;
            if (statusFilter === 'banned' && !isBanned) return;
            if (statusFilter === 'chat_banned' && !isUserChatBannedClient(f)) return;
        }

        if (query) {
            const matchName = name.toLowerCase().includes(query);
            const matchEmail = email.includes(query);
            const matchUid = uid.toLowerCase().includes(query);
            const matchHd = hdAccountsText.includes(query);
            const matchRef = (f.referralCode || '').toLowerCase().includes(query);
            if (!matchName && !matchEmail && !matchUid && !matchHd && !matchRef) return;
        }

        displayedCount++;

        // Cột 1: Người dùng
        const fallbackAvatar = getInitialsAvatarSvg(name, f.email);
        const avatarSrc = (f.photoURL && typeof f.photoURL === 'string' && f.photoURL.trim()) ? f.photoURL.trim() : fallbackAvatar;

        const userHtml = `
            <div style="display:flex; align-items:center; gap:10px;">
                <img src="${avatarSrc}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.onerror=null; this.src='${fallbackAvatar}';" style="width:34px; height:34px; border-radius:50%; border:1px solid rgba(168,85,247,0.35); object-fit:cover; flex-shrink:0; background:rgba(255,255,255,0.05);">
                <div style="min-width:0;">
                    <div style="font-weight:700; color:var(--text-primary); font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(name)}</div>
                    <div style="font-size:11px; color:var(--text-secondary); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(f.email || 'Không có email')}</div>
                    <div style="font-size:10px; color:var(--text-muted); font-family:'JetBrains Mono',monospace; margin-top:2px;" title="${uid}">UID: ${escapeHtml(uid.substring(0, 10))}...</div>
                </div>
            </div>
        `;

        // Cột 2: Users HD247
        let hdHtml = '';
        if (hdAccounts.length > 0) {
            hdHtml = `<div style="display:flex; flex-wrap:wrap; gap:5px; max-width:240px; align-items:center;">` +
                hdAccounts.map(acc => {
                    const parsed = parseHd247Account(acc);
                    if (!parsed) return '';
                    return `<a href="${parsed.url}" target="_blank" rel="noopener noreferrer" class="hd247-account-tag" title="Nhấn để mở trang cá nhân Hoidap247 của '${escapeHtml(parsed.identifier)}'">
                        <span>🔗</span>
                        <span style="font-weight:700; color:#60a5fa;">${escapeHtml(parsed.identifier)}</span>
                    </a>`;
                }).filter(Boolean).join('') +
                `<button class="btn-admin" style="padding:2px 6px; font-size:10px; border-radius:4px; opacity:0.75;" onclick="promptAddHdAccount('${uid}')" title="Thêm tài khoản HD247">+ Thêm</button>` +
            `</div>`;
        } else {
            hdHtml = `<div style="display:flex; align-items:center; gap:6px;">
                <span style="color:var(--text-muted); font-size:11px; font-style:italic;">Chưa liên kết</span>
                <button class="btn-admin" style="padding:2px 6px; font-size:10px; border-radius:4px;" onclick="promptAddHdAccount('${uid}')" title="Gán nick HD247">+ Thêm</button>
            </div>`;
        }

        // Cột 3: Role
        let roleBadgeClass = 'role-user';
        let roleBadgeText = 'User';
        if (role === 'superadmin') { roleBadgeClass = 'role-superadmin'; roleBadgeText = 'Super Admin'; }
        else if (role === 'admin') { roleBadgeClass = 'role-admin'; roleBadgeText = 'Admin'; }
        else if (role === 'contributor' || role === 'ctv') { roleBadgeClass = 'role-contributor'; roleBadgeText = 'Contributor'; }
        const roleHtml = `<div style="text-align:center;"><span class="role-badge ${roleBadgeClass}">${roleBadgeText}</span></div>`;

        // Cột 4: Gói Dịch Vụ
        let proExpiresHtml = '';
        if (isPro && f.proExpiresAt) {
            proExpiresHtml = `<div style="font-size:10px; color:var(--text-muted); margin-top:3px;">HSD: ${formatDateVN(f.proExpiresAt)}</div>`;
        }
        let customCreditsHtml = '';
        if (f.customDailyCredits && Number(f.customDailyCredits) > 0) {
            customCreditsHtml = `<div style="font-size:10px; color:var(--neon-cyan); margin-top:2px; font-weight:600;">⚡ ${Number(f.customDailyCredits).toLocaleString('vi-VN')} Cr/ngày</div>`;
        }
        const planHtml = `
            <div style="text-align:center;">
                <span class="badge ${isPro ? 'badge-pro' : 'badge-free'}">${isPro ? '💎 PRO' : 'FREE'}</span>
                ${proExpiresHtml}
                ${customCreditsHtml}
            </div>
        `;

        // Cột 5: Trạng Thái
        const isChatBanned = isUserChatBannedClient(f);
        const chatBanTitle = f.blogChatBanReason
            ? `Cấm chat Blog: ${f.blogChatBanReason}${f.blogChatBanUntil ? ' (đến ' + formatDateVN(f.blogChatBanUntil) + ')' : ' (Vĩnh viễn)'}`
            : (f.blogChatBanUntil ? `Cấm chat Blog đến ${formatDateVN(f.blogChatBanUntil)}` : 'Cấm chat Blog vĩnh viễn');
        const statusHtml = `
            <div style="text-align:center; display:flex; flex-direction:column; gap:4px; align-items:center;">
                ${isBanned ? '<span class="status-banned" style="color:#ef4444; font-weight:700;">🚫 BANNED</span>' : '<span style="color:var(--neon-green); font-weight:700;">Active</span>'}
                ${isChatBanned ? `<span title="${escapeHtml(chatBanTitle)}" style="font-size:10.5px; padding:2px 7px; border-radius:6px; background:rgba(249,115,22,0.16); border:1px solid rgba(249,115,22,0.4); color:#fdba74; font-weight:700;">🔇 Cấm chat</span>` : ''}
            </div>
        `;

        // Cột 6: Mã Giới Thiệu
        const referralCode = f.referralCode || ('REF-' + uid.substring(0, 6).toUpperCase());
        const refCount = f.referralCount || 0;
        const refHtml = `
            <div style="display:flex; flex-direction:column; gap:4px; white-space:nowrap;">
                <div class="referral-tag" style="cursor:pointer; display:inline-flex; align-items:center; gap:6px; padding:3px 8px; border-radius:6px; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.3); width:fit-content;" onclick="copyReferralCode('${referralCode}')" title="Click để sao chép mã">
                    <span style="font-family:'JetBrains Mono',monospace; font-weight:700; color:#c084fc; font-size:11px;">${escapeHtml(referralCode)}</span>
                    <span style="font-size:10px; opacity:0.8;">📋</span>
                </div>
                <div style="font-size:11px; color:var(--text-secondary); display:flex; align-items:center; gap:4px;">
                    <span>Đã mời:</span>
                    <b style="color:var(--neon-yellow); background:rgba(234,179,8,0.12); padding:1px 5px; border-radius:4px; font-size:11px;">${refCount}</b>
                </div>
                ${f.referredBy ? `<div style="font-size:10px; color:var(--text-muted);">Mời bởi: <b style="color:var(--text-secondary); font-family:'JetBrains Mono',monospace;">${escapeHtml(f.referredBy)}</b></div>` : ''}
            </div>
        `;

        // Cột 7: Ngày Tham Gia
        const joinDate = f.createdAt || f.joinedAt || f.created_at || f.timestamp;
        const createdHtml = `<div style="font-size:12px; color:var(--text-secondary); white-space:nowrap;">${formatDateVN(joinDate)}</div>`;

        // Cột 8: Hành Động (Gộp tất cả chức năng vào nút Sửa duy nhất)
        const actionsHtml = `
            <div style="text-align:center;">
                <button class="btn-admin" style="padding:5px 14px; font-size:12px; font-weight:600; background:rgba(168,85,247,0.15); border:1px solid rgba(168,85,247,0.35); color:#c084fc; border-radius:8px; display:inline-flex; align-items:center; gap:6px; cursor:pointer; transition:all 0.2s;" onclick="openUserEditModal('${uid}')" title="Chỉnh sửa toàn diện người dùng này">
                    <span>✏️</span> Sửa
                </button>
            </div>
        `;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td style="min-width:180px;">${userHtml}</td>
            <td style="min-width:200px;">${hdHtml}</td>
            <td style="text-align:center; white-space:nowrap;">${roleHtml}</td>
            <td style="text-align:center; white-space:nowrap;">${planHtml}</td>
            <td style="text-align:center; white-space:nowrap;">${statusHtml}</td>
            <td style="white-space:nowrap;">${refHtml}</td>
            <td style="white-space:nowrap;">${createdHtml}</td>
            <td style="text-align:center; white-space:nowrap;">${actionsHtml}</td>
        `;
        tbody.appendChild(tr);
    });

    const badgeEl = document.getElementById('usersCountBadge');
    if (badgeEl) {
        badgeEl.textContent = `${displayedCount} / ${adminUserMap.size} users`;
    }

    if (displayedCount === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:30px; color:var(--text-muted);">Không tìm thấy người dùng nào phù hợp với bộ lọc.</td></tr>';
    }
}

function filterUsersTable() {
    renderUsersRows();
}

async function changeUserRole(uid, newRole) {
    if (newRole === 'admin' && window.panelRole !== 'superadmin') {
        alert('Chỉ Super Admin được cấp quyền Admin.');
        loadUsersAdmin();
        return;
    }
    if (!confirm(`Bạn có chắc muốn đổi role của người dùng này thành '${newRole}'?`)) {
        loadUsersAdmin();
        return;
    }
    try {
        await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: JSON.stringify({ role: newRole }) });
        showAdminToast(`✅ Đã cập nhật role thành công: ${newRole}`, 'success');
        loadUsersAdmin();
    } catch (e) {
        showAdminToast('❌ Lỗi cập nhật role: ' + e.message, 'error');
    }
}

async function togglePro(uid, setPro) {
    if (!setPro) {
        try {
            await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: JSON.stringify({ isPro: false, proExpiresAt: null }) });
            loadUsersAdmin();
            window.loadDashboard?.();
            showAdminToast('Đã hạ tài khoản về FREE', 'info');
        } catch (e) {
            showAdminToast('Lỗi: ' + e.message, 'error');
        }
    } else {
        openProUpgradeModal(uid);
    }
}

function openProUpgradeModal(uid) {
    const modal = document.getElementById('proUpgradeModal');
    const uidInput = document.getElementById('proUpgradeUid');
    const infoEl = document.getElementById('proUpgradeUserInfo');
    const statusEl = document.getElementById('proUpgradeStatus');
    if (!modal || !uidInput) return;
    uidInput.value = uid;
    if (statusEl) statusEl.textContent = '';

    const userInfo = adminUserMap.get(uid);
    if (infoEl) {
        infoEl.innerHTML = userInfo
            ? `Nâng PRO cho: <b style="color:var(--text-primary);">${escapeHtml(userInfo.displayName || userInfo.email || uid)}</b> (${escapeHtml(userInfo.email || '')})`
            : `Nâng PRO cho UID: <b style="color:var(--text-primary);">${uid}</b>`;
    }
    modal.style.display = 'flex';
}

function closeProUpgradeModal() {
    const modal = document.getElementById('proUpgradeModal');
    if (modal) modal.style.display = 'none';
}

async function applyProUpgrade(durationType) {
    const uid = document.getElementById('proUpgradeUid')?.value;
    const statusEl = document.getElementById('proUpgradeStatus');
    if (!uid) return;

    let proExpiresAt = null;
    let durationLabel = '';
    const now = new Date();

    switch (durationType) {
        case 'forever':
            proExpiresAt = null;
            durationLabel = 'Vĩnh viễn';
            break;
        case '1d':
            proExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
            durationLabel = '1 ngày';
            break;
        case '1w':
            proExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
            durationLabel = '1 tuần';
            break;
        case '1m':
            proExpiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
            durationLabel = '1 tháng';
            break;
        case 'custom': {
            const customDays = parseInt(document.getElementById('proUpgradeCustomDays')?.value) || 0;
            if (customDays < 1 || customDays > 3650) {
                if (statusEl) { statusEl.textContent = '❌ Số ngày phải từ 1 đến 3650.'; statusEl.style.color = 'var(--neon-red)'; }
                return;
            }
            proExpiresAt = new Date(now.getTime() + customDays * 24 * 60 * 60 * 1000);
            durationLabel = `${customDays} ngày`;
            break;
        }
        default:
            return;
    }

    try {
        if (statusEl) { statusEl.textContent = '⏳ Đang nâng cấp...'; statusEl.style.color = 'var(--text-muted)'; }
        await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, {
            method: 'PATCH',
            body: JSON.stringify({ isPro: true, proExpiresAt: proExpiresAt ? proExpiresAt.toISOString() : null })
        });
        if (statusEl) {
            statusEl.textContent = `✅ Đã nâng PRO thành công! Thời hạn: ${durationLabel}${proExpiresAt ? ` (đến ${proExpiresAt.toLocaleDateString('vi-VN')})` : ''}`;
            statusEl.style.color = 'var(--neon-green)';
        }
        showAdminToast(`✅ Đã nâng PRO thành công cho tài khoản!`, 'success');
        loadUsersAdmin();
        window.loadDashboard?.();
        setTimeout(() => closeProUpgradeModal(), 1500);
    } catch (e) {
        if (statusEl) { statusEl.textContent = '❌ Lỗi: ' + e.message; statusEl.style.color = 'var(--neon-red)'; }
    }
}

async function toggleBan(uid, setBan) {
    if (setBan && !confirm('Bạn có chắc chắn muốn KHÓA (BAN) người dùng này?')) return;
    try {
        await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: JSON.stringify({ isBanned: setBan }) });
        showAdminToast(setBan ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản', 'info');
        loadUsersAdmin();
    } catch (e) {
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

// ============ USER EDIT MODAL HANDLERS ============

function setModalAccountStatus(isBanned) {
    const valInput = document.getElementById('modalUserBannedValue');
    const btnActive = document.getElementById('btnModalStatusActive');
    const btnBanned = document.getElementById('btnModalStatusBanned');
    const warnBox = document.getElementById('modalBanWarningBox');

    const banned = Boolean(isBanned);
    if (valInput) valInput.value = banned ? 'true' : 'false';

    if (btnActive) {
        if (!banned) {
            btnActive.style.background = 'rgba(34,197,94,0.2)';
            btnActive.style.borderColor = '#22c55e';
            btnActive.style.color = '#22c55e';
            btnActive.style.boxShadow = '0 0 12px rgba(34,197,94,0.3)';
        } else {
            btnActive.style.background = 'rgba(100,116,139,0.1)';
            btnActive.style.borderColor = 'var(--border)';
            btnActive.style.color = 'var(--text-muted)';
            btnActive.style.boxShadow = 'none';
        }
    }

    if (btnBanned) {
        if (banned) {
            btnBanned.style.background = 'rgba(239,68,68,0.25)';
            btnBanned.style.borderColor = '#ef4444';
            btnBanned.style.color = '#ef4444';
            btnBanned.style.boxShadow = '0 0 12px rgba(239,68,68,0.4)';
        } else {
            btnBanned.style.background = 'rgba(100,116,139,0.1)';
            btnBanned.style.borderColor = 'var(--border)';
            btnBanned.style.color = 'var(--text-muted)';
            btnBanned.style.boxShadow = 'none';
        }
    }

    if (warnBox) {
        warnBox.style.display = banned ? 'block' : 'none';
    }
}

function setModalChatBanStatus(isChatBanned) {
    const valInput = document.getElementById('modalUserChatBannedValue');
    const btnAllow = document.getElementById('btnModalChatAllowed');
    const btnBan = document.getElementById('btnModalChatBanned');
    const cfgBox = document.getElementById('modalChatBanConfigBox');

    const muted = Boolean(isChatBanned);
    if (valInput) valInput.value = muted ? 'true' : 'false';

    if (btnAllow) {
        if (!muted) {
            btnAllow.style.background = 'rgba(34,197,94,0.2)';
            btnAllow.style.borderColor = '#22c55e';
            btnAllow.style.color = '#22c55e';
            btnAllow.style.boxShadow = '0 0 12px rgba(34,197,94,0.3)';
        } else {
            btnAllow.style.background = 'rgba(100,116,139,0.1)';
            btnAllow.style.borderColor = 'var(--border)';
            btnAllow.style.color = 'var(--text-muted)';
            btnAllow.style.boxShadow = 'none';
        }
    }

    if (btnBan) {
        if (muted) {
            btnBan.style.background = 'rgba(249,115,22,0.24)';
            btnBan.style.borderColor = '#f97316';
            btnBan.style.color = '#fdba74';
            btnBan.style.boxShadow = '0 0 12px rgba(249,115,22,0.35)';
        } else {
            btnBan.style.background = 'rgba(100,116,139,0.1)';
            btnBan.style.borderColor = 'var(--border)';
            btnBan.style.color = 'var(--text-muted)';
            btnBan.style.boxShadow = 'none';
        }
    }

    if (cfgBox) {
        cfgBox.style.display = muted ? 'block' : 'none';
    }
}

function openUserEditModal(uid) {
    const modal = document.getElementById('userEditModal');
    if (!modal) return;
    const user = adminUserMap.get(uid);
    if (!user) return;

    _currentEditingUid = uid;

    const avatarEl = document.getElementById('modalUserAvatar');
    const nameEl = document.getElementById('modalUserName');
    const emailEl = document.getElementById('modalUserEmail');
    const uidEl = document.getElementById('modalUserUid');
    const roleSel = document.getElementById('modalUserRoleSelect');
    const proActSel = document.getElementById('modalProActionSelect');
    const proDurSel = document.getElementById('modalProDurationSelect');
    const customDaysBox = document.getElementById('modalProCustomDaysBox');
    const proStatusEl = document.getElementById('modalCurrentProStatus');
    const creditsInput = document.getElementById('modalUserCreditsInput');
    const hdInput = document.getElementById('modalUserHd247Input');
    const saveStatus = document.getElementById('modalSaveStatus');
    const roleNotice = document.getElementById('modalRoleNotice');

    const fallbackAvatar = getInitialsAvatarSvg(user.displayName, user.email);
    if (avatarEl) {
        avatarEl.referrerPolicy = 'no-referrer';
        avatarEl.src = fallbackAvatar;
        avatarEl.onerror = () => { avatarEl.src = fallbackAvatar; };

        if (user.photoURL && typeof user.photoURL === 'string' && user.photoURL.trim()) {
            const cleanUrl = user.photoURL.trim();
            const preloadImg = new Image();
            preloadImg.referrerPolicy = 'no-referrer';
            preloadImg.onload = () => {
                if (_currentEditingUid === uid && avatarEl) {
                    avatarEl.src = cleanUrl;
                }
            };
            preloadImg.onerror = () => {
                if (_currentEditingUid === uid && avatarEl) {
                    avatarEl.src = fallbackAvatar;
                }
            };
            preloadImg.src = cleanUrl;
        }
    }
    if (nameEl) nameEl.textContent = user.displayName || 'Chưa đặt tên';
    if (emailEl) emailEl.textContent = user.email || 'Không có email';
    if (uidEl) uidEl.textContent = 'UID: ' + uid;

    if (roleSel) {
        roleSel.value = (user.role || (user.email === window.ADMIN_EMAIL ? 'admin' : 'user')).toLowerCase();
        const optAdmin = document.getElementById('optRoleAdmin');
        if (optAdmin) optAdmin.disabled = window.panelRole !== 'superadmin';
    }
    if (roleNotice) {
        roleNotice.textContent = window.panelRole !== 'superadmin' ? 'Chỉ Super Admin mới được phân quyền Admin.' : '';
    }

    if (proActSel) proActSel.value = 'keep';
    if (proDurSel) { proDurSel.value = '1m'; proDurSel.style.display = 'none'; }
    if (customDaysBox) customDaysBox.style.display = 'none';

    const isPro = (user.isPro || false) && !window.isExpired?.(user.proExpiresAt);
    if (proStatusEl) {
        if (isPro) {
            proStatusEl.textContent = `Trạng thái hiện tại: Đang có PRO (HSD: ${formatDateVN(user.proExpiresAt) || 'Vĩnh viễn'})`;
            proStatusEl.style.color = '#fbbf24';
        } else {
            proStatusEl.textContent = 'Trạng thái hiện tại: FREE (Chưa kích hoạt PRO)';
            proStatusEl.style.color = 'var(--text-muted)';
        }
    }

    if (creditsInput) {
        creditsInput.value = user.customDailyCredits || 0;
    }

    const accounts = Array.isArray(user.hoidap247Accounts) ? user.hoidap247Accounts.join(', ') : (user.hoidap247User || '');
    if (hdInput) hdInput.value = accounts;

    setModalAccountStatus(Boolean(user.isBanned));

    const chatBannedNow = isUserChatBannedClient(user);
    setModalChatBanStatus(chatBannedNow);
    const chatDurSel = document.getElementById('modalChatBanDurationSelect');
    const chatReasonIn = document.getElementById('modalChatBanReasonInput');
    const chatStatusEl = document.getElementById('modalCurrentChatBanStatus');
    if (chatDurSel) chatDurSel.value = chatBannedNow ? 'keep' : '7d';
    if (chatReasonIn) chatReasonIn.value = user.blogChatBanReason || '';
    if (chatStatusEl) {
        chatStatusEl.textContent = chatBannedNow
            ? `Đang cấm chat${user.blogChatBanUntil ? ` đến ${formatDateVN(user.blogChatBanUntil)}` : ' (Vĩnh viễn)'}`
            : 'Chưa bị cấm chat.';
    }

    if (saveStatus) saveStatus.textContent = '';

    modal.style.display = 'flex';
}

function closeUserEditModal() {
    const modal = document.getElementById('userEditModal');
    if (modal) modal.style.display = 'none';
    _currentEditingUid = null;
}

function onModalProActionChange() {
    const action = document.getElementById('modalProActionSelect')?.value;
    const durSelect = document.getElementById('modalProDurationSelect');
    const customBox = document.getElementById('modalProCustomDaysBox');
    if (durSelect) {
        durSelect.style.display = action === 'grant' ? 'block' : 'none';
    }
    if (customBox) {
        customBox.style.display = (action === 'grant' && durSelect?.value === 'custom') ? 'block' : 'none';
    }
}

function onModalProDurationChange() {
    const durSelect = document.getElementById('modalProDurationSelect');
    const customBox = document.getElementById('modalProCustomDaysBox');
    if (customBox && durSelect) {
        customBox.style.display = durSelect.value === 'custom' ? 'block' : 'none';
    }
}

async function saveUserFromModal() {
    if (!_currentEditingUid) return;
    const uid = _currentEditingUid;
    const statusEl = document.getElementById('modalSaveStatus');
    const btnSave = document.getElementById('btnSaveUserModal');

    const role = document.getElementById('modalUserRoleSelect')?.value || 'user';
    const proAction = document.getElementById('modalProActionSelect')?.value || 'keep';
    const proDuration = document.getElementById('modalProDurationSelect')?.value || '1m';
    const creditsVal = Math.max(0, parseInt(document.getElementById('modalUserCreditsInput')?.value, 10) || 0);
    const isBanned = document.getElementById('modalUserBannedValue')?.value === 'true';
    const rawHd = document.getElementById('modalUserHd247Input')?.value.trim() || '';

    if (role === 'admin' && window.panelRole !== 'superadmin') {
        alert('Chỉ Super Admin mới được phân quyền Admin.');
        return;
    }

    const patchPayload = {
        role,
        isBanned,
        customDailyCredits: creditsVal
    };

    const existingUser = adminUserMap.get(uid) || {};
    const nextChatBanned = document.getElementById('modalUserChatBannedValue')?.value === 'true';
    patchPayload.blogChatBanned = nextChatBanned;
    if (nextChatBanned) {
        const dur = document.getElementById('modalChatBanDurationSelect')?.value || '7d';
        const reason = document.getElementById('modalChatBanReasonInput')?.value.trim() || '';
        patchPayload.blogChatBanReason = reason;
        if (dur === 'keep') {
            patchPayload.blogChatBanUntil = existingUser.blogChatBanUntil || null;
        } else if (dur === 'forever') {
            patchPayload.blogChatBanUntil = null;
        } else {
            const hoursMap = { '24h': 24, '3d': 72, '7d': 168, '30d': 720 };
            patchPayload.blogChatBanUntil = new Date(Date.now() + (hoursMap[dur] || 168) * 3600_000).toISOString();
        }
    } else {
        patchPayload.blogChatBanReason = '';
        patchPayload.blogChatBanUntil = null;
    }

    // Parse accounts
    const accounts = rawHd.split(/[,;\s]+/).map(s => parseHd247Account(s)?.identifier || s.trim()).filter(Boolean);
    patchPayload.hoidap247Accounts = Array.from(new Set(accounts));
    patchPayload.hoidap247User = patchPayload.hoidap247Accounts.join(', ');

    // Handle Pro Package
    if (proAction === 'revoke') {
        patchPayload.isPro = false;
        patchPayload.proExpiresAt = null;
    } else if (proAction === 'grant') {
        patchPayload.isPro = true;
        const now = new Date();
        if (proDuration === 'forever') {
            patchPayload.proExpiresAt = null;
        } else if (proDuration === '1d') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === '1w') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === '1m') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === '3m') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === '6m') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === '1y') {
            patchPayload.proExpiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
        } else if (proDuration === 'custom') {
            const days = Math.max(1, parseInt(document.getElementById('modalProCustomDays')?.value, 10) || 7);
            patchPayload.proExpiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
        }
    }

    try {
        if (statusEl) { statusEl.textContent = '⏳ Đang lưu thay đổi...'; statusEl.style.color = '#38bdf8'; }
        if (btnSave) btnSave.disabled = true;

        await adminV2(`/api/v2/admin/users/${encodeURIComponent(uid)}`, {
            method: 'PATCH',
            body: JSON.stringify(patchPayload)
        });

        const cached = adminUserMap.get(uid) || {};
        Object.assign(cached, patchPayload);
        adminUserMap.set(uid, cached);

        if (statusEl) { statusEl.textContent = '✅ Đã lưu thành công!'; statusEl.style.color = 'var(--neon-green)'; }
        showAdminToast('✅ Cập nhật thông tin người dùng thành công!', 'success');
        renderUsersRows();
        window.loadDashboard?.();

        setTimeout(() => closeUserEditModal(), 800);
    } catch (e) {
        if (statusEl) { statusEl.textContent = '❌ Lỗi: ' + e.message; statusEl.style.color = 'var(--neon-red)'; }
        showAdminToast('Lỗi lưu: ' + e.message, 'error');
    } finally {
        if (btnSave) btnSave.disabled = false;
    }
}

window.refreshAdminUserMap = refreshAdminUserMap;
window.fetchHd247AccountsFromSubmissions = fetchHd247AccountsFromSubmissions;
window.formatDateVN = formatDateVN;
window.parseHd247Account = parseHd247Account;
window.promptAddHdAccount = promptAddHdAccount;
window.promptEditUserCredits = promptEditUserCredits;
window.copyReferralCode = copyReferralCode;
window.loadUsersAdmin = loadUsersAdmin;
window.renderUsersRows = renderUsersRows;
window.filterUsersTable = filterUsersTable;
window.changeUserRole = changeUserRole;
window.togglePro = togglePro;
window.openProUpgradeModal = openProUpgradeModal;
window.closeProUpgradeModal = closeProUpgradeModal;
window.applyProUpgrade = applyProUpgrade;
window.toggleBan = toggleBan;
window.setModalAccountStatus = setModalAccountStatus;
window.setModalChatBanStatus = setModalChatBanStatus;
window.openUserEditModal = openUserEditModal;
window.closeUserEditModal = closeUserEditModal;
window.onModalProActionChange = onModalProActionChange;
window.onModalProDurationChange = onModalProDurationChange;
window.saveUserFromModal = saveUserFromModal;

