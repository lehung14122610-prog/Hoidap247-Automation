// ============ ADMIN & CTV MODULE: BUG REPORTS & PRO REWARD ============

const BUG_CAT_LABELS = {
    extension: '🧩 Extension',
    ai: '🤖 AI Giải Bài',
    geometry: '📐 Vẽ Hình',
    autovote: '⭐ Auto Vote',
    dailyquiz: '🎁 Điểm Danh',
    website: '🌐 Website',
    other: '📌 Khác'
};

const BUG_SEV_LABELS = {
    low: { text: 'Nhẹ', color: '#94a3b8' },
    medium: { text: 'Trung bình', color: '#38bdf8' },
    high: { text: 'Nặng', color: '#fb923c' },
    critical: { text: 'Khẩn cấp', color: '#f87171' }
};

const BUG_STATUS_META = {
    pending: { text: '⏳ Chờ duyệt', bg: 'rgba(251,191,36,0.16)', color: '#fde68a', border: 'rgba(251,191,36,0.35)' },
    in_progress: { text: '🔧 Đang fix', bg: 'rgba(56,189,248,0.16)', color: '#7dd3fc', border: 'rgba(56,189,248,0.35)' },
    approved: { text: '✅ Đã duyệt', bg: 'rgba(16,185,129,0.16)', color: '#6ee7b7', border: 'rgba(16,185,129,0.38)' },
    rejected: { text: '❌ Từ chối', bg: 'rgba(239,68,68,0.15)', color: '#fca5a5', border: 'rgba(239,68,68,0.35)' }
};

let _bugReportsCache = [];
let _bugStatusFilter = 'all';
let _activeBugReportId = null;

let _hoidapBugsCache = [];
let _hoidapBugStatusFilter = 'all';
let _activeHoidapBugId = null;

const HDBUG_CAT_LABELS = {
    logic: '⚙️ Logic / Nghiệp vụ',
    api: '🔌 API / IDOR / Bypass',
    security: '🔐 Bảo mật (XSS/CSRF...)',
    rate_limit: '⚡ Race / Giới hạn',
    client: '🖥️ Giao diện / Script',
    other: '📌 Khác'
};

const HDBUG_PLATFORM_LABELS = {
    web_desktop: '💻 Web Desktop',
    api_direct: '🔌 API Trực tiếp',
    mobile_web: '📱 Mobile Web',
    extension_hd: '🧩 Extension + HD247',
    other: '📌 Khác'
};

const HDBUG_REWARD_DESIRED = {
    any: '🏆 Tùy Admin đánh giá',
    unlimited: '♾️ Gói Unlimited',
    ctv: '🤝 Làm CTV',
    cash: '💵 Tiền thưởng (VNĐ)'
};

function switchBugSubTab(tab) {
    const extSec = document.getElementById('bugSubSection-ext');
    const hdSec = document.getElementById('bugSubSection-hoidap');
    const extBtn = document.getElementById('bugSubTab-ext');
    const hdBtn = document.getElementById('bugSubTab-hoidap');
    const showHoidap = tab === 'hoidap' && typeof isPanelAdmin === 'function' && isPanelAdmin();
    if (extSec) extSec.style.display = showHoidap ? 'none' : 'block';
    if (hdSec) hdSec.style.display = showHoidap ? 'block' : 'none';
    if (extBtn) extBtn.classList.toggle('btn-admin-primary', !showHoidap);
    if (hdBtn) hdBtn.classList.toggle('btn-admin-primary', showHoidap);
}
window.switchBugSubTab = switchBugSubTab;

function bugStatusBadgeHtml(status) {
    const m = BUG_STATUS_META[status] || BUG_STATUS_META.pending;
    return `<span style="display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;background:${m.bg};color:${m.color};border:1px solid ${m.border};white-space:nowrap;">${m.text}</span>`;
}

function setBugReportFilter(status) {
    _bugStatusFilter = status || 'all';
    document.querySelectorAll('#bugReportFilterBar [data-bug-filter]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.bugFilter === _bugStatusFilter);
    });
    renderBugReportsTable();
}
window.setBugReportFilter = setBugReportFilter;

async function loadBugReportsAdmin() {
    const subBtn = document.getElementById('bugSubTab-hoidap');
    const adminAllowed = typeof isPanelAdmin === 'function' && isPanelAdmin();
    if (subBtn) subBtn.style.display = adminAllowed ? 'inline-flex' : 'none';
    if (adminAllowed) loadHoidapBugsAdmin();

    const tbody = document.getElementById('bugReportsTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/bug-reports');
        _bugReportsCache = data.items || [];
        const pendingCount = Number(data.pendingCount ?? _bugReportsCache.filter(i => i.status === 'pending' || i.status === 'in_progress').length);
        const badge = document.getElementById('bugReportCountBadge');
        if (badge) badge.textContent = pendingCount > 0 ? `(${pendingCount})` : '';
        renderBugReportsTable();
    } catch (e) {
        console.error('loadBugReportsAdmin error:', e);
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--neon-red);padding:20px;">Lỗi tải báo cáo lỗi: ${escapeHtml(e.message)}</td></tr>`;
    }
}
window.loadBugReportsAdmin = loadBugReportsAdmin;

function renderBugReportsTable() {
    const tbody = document.getElementById('bugReportsTableBody');
    if (!tbody) return;
    const filtered = _bugStatusFilter === 'all'
        ? _bugReportsCache
        : _bugReportsCache.filter(item => (item.status || 'pending') === _bugStatusFilter);

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:26px;">Không có báo cáo lỗi nào trong mục này.</td></tr>';
        return;
    }

    tbody.innerHTML = '';
    filtered.forEach(item => {
        const sev = BUG_SEV_LABELS[item.severity] || BUG_SEV_LABELS.medium;
        const cat = BUG_CAT_LABELS[item.category] || item.category || 'Khác';
        const ts = item.createdAt ? (asDate(item.createdAt)?.toLocaleString('vi-VN') || '') : '';
        const rewardCell = item.rewardCode
            ? `<span style="font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:800;color:#fbbf24;">${escapeHtml(item.rewardCode)}</span><br><span style="font-size:10px;color:#34d399;">+${Number(item.rewardDays || 7)} ngày PRO</span>`
            : '<span style="color:var(--text-muted);">-</span>';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>
                <div style="font-weight:700;">${escapeHtml(item.displayName || 'Người dùng')}</div>
                <div style="font-size:10.5px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">${escapeHtml(item.email || item.uid || '')}</div>
            </td>
            <td style="max-width:280px;">
                <div style="font-weight:700;color:var(--text-primary);margin-bottom:3px;">${escapeHtml(item.title || '')}</div>
                <div style="font-size:11px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span style="color:var(--text-secondary);">${escapeHtml(cat)}</span>
                    <span style="color:${sev.color};font-weight:700;">• ${sev.text}</span>
                </div>
            </td>
            <td style="text-align:center;font-family:'JetBrains Mono',monospace;font-weight:700;color:var(--neon-blue);">
                🖼️ ${Number(item.imageCount || 0)}
            </td>
            <td>${bugStatusBadgeHtml(item.status || 'pending')}</td>
            <td>${rewardCell}</td>
            <td style="font-size:11.5px;color:var(--text-secondary);white-space:nowrap;">${escapeHtml(ts || '-')}</td>
            <td style="white-space:nowrap;">
                <button type="button" class="btn-admin btn-admin-primary" data-allow-contributor="true" style="padding:5px 10px;font-size:11.5px;" onclick="openBugReportReviewModal('${escapeHtml(item.id)}')">🔍 Xem &amp; Duyệt</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function setBugRewardDays(days) {
    const input = document.getElementById('bugRewardDaysInput');
    if (input) input.value = String(days);
    document.querySelectorAll('#bugRewardPresetRow [data-reward-days]').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.rewardDays) === Number(days));
    });
}
window.setBugRewardDays = setBugRewardDays;

async function openBugReportReviewModal(id) {
    const modal = document.getElementById('bugReportReviewModal');
    const body = document.getElementById('bugReportReviewBody');
    if (!modal || !body) return;
    _activeBugReportId = id;
    modal.style.display = 'flex';
    body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">⏳ Đang tải chi tiết báo cáo và ảnh đính kèm...</div>';

    try {
        const data = await adminV2(`/api/v2/bug-reports/${encodeURIComponent(id)}`);
        const r = data.report || {};
        const images = data.images || [];
        const sev = BUG_SEV_LABELS[r.severity] || BUG_SEV_LABELS.medium;
        const cat = BUG_CAT_LABELS[r.category] || r.category || 'Khác';
        const isApproved = r.status === 'approved' && Boolean(r.rewardCode);
        const canDelete = typeof isPanelAdmin === 'function' && isPanelAdmin();
        const maxDays = canDelete ? 365 : 30;
        const minDays = canDelete ? 1 : 7;

        body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                <div>
                    <h3 style="margin:0 0 6px;font-size:18px;color:#fff;">${escapeHtml(r.title)}</h3>
                    <div style="font-size:12px;color:var(--text-secondary);display:flex;gap:10px;flex-wrap:wrap;">
                        <span>👤 <b>${escapeHtml(r.displayName || 'User')}</b> (${escapeHtml(r.email || r.uid || '')})</span>
                        <span>• ${escapeHtml(cat)}</span>
                        <span style="color:${sev.color};font-weight:700;">• Mức: ${sev.text}</span>
                        ${r.extVersion ? `<span>• Ver: <b>${escapeHtml(r.extVersion)}</b></span>` : ''}
                    </div>
                </div>
                <div>${bugStatusBadgeHtml(r.status || 'pending')}</div>
            </div>

            <div style="background:rgba(10,15,29,0.75);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
                <div style="font-size:11px;font-weight:800;color:var(--neon-blue);letter-spacing:0.5px;margin-bottom:6px;">MÔ TẢ CHI TIẾT LỖI</div>
                <div style="white-space:pre-wrap;font-size:13px;line-height:1.6;color:var(--text-primary);">${escapeHtml(r.description || '')}</div>
            </div>

            ${r.steps ? `
                <div style="background:rgba(10,15,29,0.75);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
                    <div style="font-size:11px;font-weight:800;color:#c084fc;letter-spacing:0.5px;margin-bottom:6px;">CÁC BƯỚC TÁI HIỆN</div>
                    <div style="white-space:pre-wrap;font-size:12.5px;line-height:1.55;color:var(--text-secondary);">${escapeHtml(r.steps)}</div>
                </div>
            ` : ''}

            ${r.pageUrl ? `
                <div style="font-size:12px;color:var(--text-secondary);">
                    🔗 Link gặp lỗi: <a href="${escapeHtml(r.pageUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--neon-blue);word-break:break-all;">${escapeHtml(r.pageUrl)}</a>
                </div>
            ` : ''}

            <div>
                <div style="font-size:11px;font-weight:800;color:var(--text-muted);letter-spacing:0.5px;margin-bottom:8px;">ẢNH CHỤP MÀN HÌNH ĐÍNH KÈM (${images.length})</div>
                ${images.length ? `
                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;">
                        ${images.map((src, i) => `
                            <img src="${src}" alt="Ảnh lỗi ${i + 1}" onclick="openBugImgZoom(this.src)"
                                style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:9px;border:1px solid rgba(148,163,184,0.3);cursor:zoom-in;background:#020617;">
                        `).join('')}
                    </div>
                ` : '<div style="font-size:12px;color:var(--text-muted);font-style:italic;">Người dùng không đính kèm ảnh.</div>'}
            </div>

            ${isApproved ? `
                <div style="padding:14px;border-radius:12px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.38);">
                    <div style="font-size:13px;font-weight:800;color:#6ee7b7;margin-bottom:6px;">🎁 Đã duyệt &amp; Cấp Code PRO thưởng</div>
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;">
                        <span>Mã PRO: <b style="font-family:'JetBrains Mono',monospace;color:#fbbf24;font-size:15px;">${escapeHtml(r.rewardCode)}</b></span>
                        <span>• Thời hạn: <b>+${Number(r.rewardDays || 7)} ngày PRO</b></span>
                        <span>• Trạng thái mã: <b>${r.rewardUsed ? 'Đã kích hoạt' : 'Chưa kích hoạt'}</b></span>
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">Duyệt bởi: ${escapeHtml(r.reviewedBy || '-')} ${r.reviewNote ? `• Ghi chú: ${escapeHtml(r.reviewNote)}` : ''}</div>
                </div>
            ` : `
                <div style="padding:16px;border-radius:12px;background:rgba(251,191,36,0.06);border:1px solid rgba(251,191,36,0.3);display:flex;flex-direction:column;gap:12px;">
                    <div style="font-size:13px;font-weight:800;color:#fde68a;">🎁 Xét duyệt &amp; Tặng Code PRO cho người báo cáo</div>
                    <div>
                        <label style="display:block;font-size:11.5px;color:var(--text-secondary);margin-bottom:6px;font-weight:600;">Chọn số ngày PRO tặng thưởng (1 tuần = 7 ngày → 1 tháng = 30 ngày):</label>
                        <div id="bugRewardPresetRow" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                            <button type="button" class="btn-admin active" data-allow-contributor="true" data-reward-days="7" onclick="setBugRewardDays(7)" style="padding:6px 12px;font-size:12px;background:rgba(56,189,248,0.16);color:#7dd3fc;border:1px solid rgba(56,189,248,0.35);">🗓️ 7 ngày (1 tuần)</button>
                            <button type="button" class="btn-admin" data-allow-contributor="true" data-reward-days="14" onclick="setBugRewardDays(14)" style="padding:6px 12px;font-size:12px;background:rgba(129,140,248,0.16);color:#c7d2fe;border:1px solid rgba(129,140,248,0.35);">📅 14 ngày (2 tuần)</button>
                            <button type="button" class="btn-admin" data-allow-contributor="true" data-reward-days="21" onclick="setBugRewardDays(21)" style="padding:6px 12px;font-size:12px;background:rgba(168,85,247,0.16);color:#e9d5ff;border:1px solid rgba(168,85,247,0.35);">🌟 21 ngày (3 tuần)</button>
                            <button type="button" class="btn-admin" data-allow-contributor="true" data-reward-days="30" onclick="setBugRewardDays(30)" style="padding:6px 12px;font-size:12px;background:rgba(251,191,36,0.18);color:#fde68a;border:1px solid rgba(251,191,36,0.4);">💎 30 ngày (1 tháng)</button>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;">
                            <span style="font-size:12px;color:var(--text-muted);">Hoặc nhập số ngày (${minDays}–${maxDays}):</span>
                            <input type="number" id="bugRewardDaysInput" min="${minDays}" max="${maxDays}" value="7"
                                style="width:90px;padding:7px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:#fbbf24;font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:800;">
                            <span style="font-size:12px;color:var(--text-secondary);">ngày PRO</span>
                        </div>
                    </div>
                    <div>
                        <label for="bugReviewNoteInput" style="display:block;font-size:11.5px;color:var(--text-secondary);margin-bottom:5px;font-weight:600;">Ghi chú phản hồi gửi cho người dùng (tùy chọn):</label>
                        <textarea id="bugReviewNoteInput" rows="2" placeholder="Ví dụ: Cảm ơn bạn đã phát hiện lỗi! Đội ngũ đã fix xong và gửi tặng bạn mã PRO..."
                            style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font-size:12.5px;resize:vertical;">${escapeHtml(r.reviewNote || '')}</textarea>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="btn-admin btn-admin-primary" data-allow-contributor="true" onclick="submitBugReportReview('approved')"
                            style="background:linear-gradient(135deg,#10b981,#059669);padding:9px 16px;font-size:12.5px;">✅ Duyệt &amp; Tặng Code PRO</button>
                        <button type="button" class="btn-admin" data-allow-contributor="true" onclick="submitBugReportReview('in_progress')"
                            style="background:rgba(56,189,248,0.16);color:#7dd3fc;border:1px solid rgba(56,189,248,0.35);padding:9px 14px;font-size:12.5px;">🔧 Đang kiểm tra / Fix</button>
                        <button type="button" class="btn-admin btn-admin-danger" data-allow-contributor="true" onclick="submitBugReportReview('rejected')"
                            style="padding:9px 14px;font-size:12.5px;">❌ Từ chối</button>
                    </div>
                </div>
            `}

            ${canDelete ? `
                <div style="display:flex;justify-content:flex-end;padding-top:4px;">
                    <button type="button" class="btn-admin btn-admin-danger" style="padding:6px 12px;font-size:11.5px;" onclick="deleteBugReportAdmin('${escapeHtml(r.id)}')">🗑️ Xóa báo cáo này</button>
                </div>
            ` : ''}
        `;
    } catch (e) {
        body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--neon-red);">Lỗi tải chi tiết: ${escapeHtml(e.message)}</div>`;
    }
}
window.openBugReportReviewModal = openBugReportReviewModal;

function closeBugReportReviewModal() {
    const modal = document.getElementById('bugReportReviewModal');
    if (modal) modal.style.display = 'none';
    _activeBugReportId = null;
}
window.closeBugReportReviewModal = closeBugReportReviewModal;

async function submitBugReportReview(status) {
    if (!_activeBugReportId) return;
    const reviewNote = (document.getElementById('bugReviewNoteInput')?.value || '').trim();
    const rewardDays = parseInt(document.getElementById('bugRewardDaysInput')?.value || '7', 10) || 7;

    if (status === 'approved') {
        if (!confirm(`Xác nhận DUYỆT báo cáo lỗi này và tạo mã Code PRO +${rewardDays} ngày gửi cho người dùng?`)) return;
    } else if (status === 'rejected') {
        if (!confirm('Xác nhận từ chối báo cáo lỗi này?')) return;
    }

    try {
        const res = await adminV2(`/api/v2/admin/bug-reports/${encodeURIComponent(_activeBugReportId)}/review`, {
            method: 'POST',
            body: JSON.stringify({ status, rewardDays, reviewNote })
        });
        showAdminToast(res.message || 'Đã cập nhật trạng thái báo cáo lỗi!', 'success', 8000);
        await loadBugReportsAdmin();
        if (status === 'approved') {
            window.loadCodes?.();
        }
        await openBugReportReviewModal(_activeBugReportId);
    } catch (e) {
        showAdminToast('Lỗi duyệt báo cáo: ' + e.message, 'error', 7000);
    }
}
window.submitBugReportReview = submitBugReportReview;

async function deleteBugReportAdmin(id) {
    if (!confirm('Xóa vĩnh viễn báo cáo lỗi này và các ảnh đính kèm?')) return;
    try {
        await adminV2(`/api/v2/admin/bug-reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showAdminToast('Đã xóa báo cáo lỗi.', 'info');
        closeBugReportReviewModal();
        loadBugReportsAdmin();
    } catch (e) {
        showAdminToast('Lỗi xóa báo cáo: ' + e.message, 'error');
    }
}
window.deleteBugReportAdmin = deleteBugReportAdmin;

function openBugImgZoom(src) {
    const overlay = document.getElementById('bugImgZoomOverlay');
    const img = document.getElementById('bugImgZoomEl');
    if (!overlay || !img) return;
    img.src = src;
    overlay.style.display = 'flex';
}
window.openBugImgZoom = openBugImgZoom;

function closeBugImgZoom() {
    const overlay = document.getElementById('bugImgZoomOverlay');
    if (overlay) overlay.style.display = 'none';
}
window.closeBugImgZoom = closeBugImgZoom;

// ==========================================================================
// HOIDAP247 BUG BOUNTY & EXPLOIT REVIEW (ADMIN ONLY)
// ==========================================================================

function setHoidapBugFilter(status) {
    _hoidapBugStatusFilter = status || 'all';
    document.querySelectorAll('#hoidapBugFilterBar [data-hdbug-filter]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.hdbugFilter === _hoidapBugStatusFilter);
    });
    renderHoidapBugsTable();
}
window.setHoidapBugFilter = setHoidapBugFilter;

async function loadHoidapBugsAdmin() {
    if (typeof isPanelAdmin !== 'function' || !isPanelAdmin()) return;
    const tbody = document.getElementById('hoidapBugsTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/hoidap-bugs');
        _hoidapBugsCache = data.items || [];
        const pendingCount = Number(data.pendingCount ?? _hoidapBugsCache.filter(i => i.status === 'pending' || i.status === 'in_progress').length);
        const badge = document.getElementById('hoidapBugCountBadge');
        if (badge) badge.textContent = pendingCount > 0 ? `(${pendingCount})` : '';
        renderHoidapBugsTable();
    } catch (e) {
        console.error('loadHoidapBugsAdmin error:', e);
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--neon-red);padding:20px;">Lỗi tải Báo Bug Hoidap247: ${escapeHtml(e.message)}</td></tr>`;
    }
}
window.loadHoidapBugsAdmin = loadHoidapBugsAdmin;

function renderHoidapBugsTable() {
    const tbody = document.getElementById('hoidapBugsTableBody');
    if (!tbody) return;
    const filtered = _hoidapBugStatusFilter === 'all'
        ? _hoidapBugsCache
        : _hoidapBugsCache.filter(item => (item.status || 'pending') === _hoidapBugStatusFilter);

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:26px;">Không có báo cáo Bug Hoidap247 nào trong mục này.</td></tr>';
        return;
    }

    tbody.innerHTML = '';
    filtered.forEach(item => {
        const sev = BUG_SEV_LABELS[item.severity] || BUG_SEV_LABELS.high;
        const cat = HDBUG_CAT_LABELS[item.category] || item.category || 'Khác';
        const ts = item.createdAt ? (asDate(item.createdAt)?.toLocaleString('vi-VN') || '') : '';
        const labels = Array.isArray(item.rewardGranted?.labels) ? item.rewardGranted.labels : [];
        const rewardCell = labels.length
            ? labels.map(l => `<span style="display:inline-block;margin:1px 2px;padding:2px 6px;border-radius:6px;background:rgba(16,185,129,0.14);color:#6ee7b7;font-size:10.5px;font-weight:700;">${escapeHtml(l)}</span>`).join('')
            : `<span style="color:var(--text-muted);font-size:11px;">Đề xuất: ${escapeHtml(HDBUG_REWARD_DESIRED[item.desiredReward] || 'Tùy Admin')}</span>`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>
                <div style="font-weight:700;">${escapeHtml(item.displayName || 'Người dùng')}</div>
                <div style="font-size:10.5px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">${escapeHtml(item.email || item.uid || '')}</div>
            </td>
            <td style="max-width:290px;">
                <div style="font-weight:700;color:var(--text-primary);margin-bottom:3px;">${escapeHtml(item.title || '')}</div>
                <div style="font-size:11px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span style="color:#c084fc;">${escapeHtml(cat)}</span>
                    <span style="color:${sev.color};font-weight:700;">• ${sev.text}</span>
                    <span style="color:var(--text-muted);">• ${escapeHtml(HDBUG_PLATFORM_LABELS[item.platform] || 'Web')}</span>
                </div>
            </td>
            <td style="text-align:center;font-family:'JetBrains Mono',monospace;font-weight:700;color:var(--neon-blue);">
                🖼️ ${Number(item.imageCount || 0)}
            </td>
            <td>${bugStatusBadgeHtml(item.status || 'pending')}</td>
            <td style="max-width:200px;">${rewardCell}</td>
            <td style="font-size:11.5px;color:var(--text-secondary);white-space:nowrap;">${escapeHtml(ts || '-')}</td>
            <td style="white-space:nowrap;">
                <button type="button" class="btn-admin btn-admin-primary" style="padding:5px 10px;font-size:11.5px;" onclick="openHoidapBugReviewModal('${escapeHtml(item.id)}')">🔍 Xem &amp; Duyệt</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function openHoidapBugReviewModal(id) {
    if (typeof isPanelAdmin !== 'function' || !isPanelAdmin()) return;
    const modal = document.getElementById('bugReportReviewModal');
    const body = document.getElementById('bugReportReviewBody');
    if (!modal || !body) return;
    _activeHoidapBugId = id;
    _activeBugReportId = null;
    modal.style.display = 'flex';
    body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);">⏳ Đang tải chi tiết báo cáo Bug Hoidap247...</div>';

    try {
        const data = await adminV2(`/api/v2/hoidap-bugs/${encodeURIComponent(id)}`);
        const r = data.report || {};
        const images = data.images || [];
        const sev = BUG_SEV_LABELS[r.severity] || BUG_SEV_LABELS.high;
        const cat = HDBUG_CAT_LABELS[r.category] || r.category || 'Khác';
        const isApproved = r.status === 'approved' && Boolean(r.rewardGranted);
        const grantedLabels = Array.isArray(r.rewardGranted?.labels) ? r.rewardGranted.labels : [];

        body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                <div>
                    <h3 style="margin:0 0 6px;font-size:18px;color:#fff;">🛡️ ${escapeHtml(r.title)}</h3>
                    <div style="font-size:12px;color:var(--text-secondary);display:flex;gap:10px;flex-wrap:wrap;">
                        <span>👤 <b>${escapeHtml(r.displayName || 'User')}</b> (${escapeHtml(r.email || r.uid || '')})</span>
                        <span>• ${escapeHtml(cat)}</span>
                        <span style="color:${sev.color};font-weight:700;">• Mức: ${sev.text}</span>
                    </div>
                </div>
                <div>${bugStatusBadgeHtml(r.status || 'pending')}</div>
            </div>

            <div style="background:rgba(10,15,29,0.75);border:1px solid rgba(56,189,248,0.28);border-radius:10px;padding:12px 14px;">
                <div style="font-size:11px;font-weight:800;color:#7dd3fc;letter-spacing:0.5px;margin-bottom:6px;">MÔI TRƯỜNG &amp; PHẠM VI TÁI HIỆN</div>
                <div style="font-size:13px;color:var(--text-primary);"><b>Nền tảng:</b> ${escapeHtml(HDBUG_PLATFORM_LABELS[r.platform] || r.platform || 'Web')}</div>
                <div style="font-size:13px;color:var(--text-primary);margin-top:4px;"><b>Môi trường:</b> ${escapeHtml(r.environment || '-')}</div>
                ${r.endpoint ? `<div style="font-size:12px;color:#cbd5e1;font-family:'JetBrains Mono',monospace;margin-top:4px;word-break:break-all;"><b>Endpoint:</b> ${escapeHtml(r.endpoint)}</div>` : ''}
            </div>

            <div style="background:rgba(10,15,29,0.75);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
                <div style="font-size:11px;font-weight:800;color:var(--neon-blue);letter-spacing:0.5px;margin-bottom:6px;">MÔ TẢ LỖ HỔNG &amp; TÁC ĐỘNG</div>
                <div style="white-space:pre-wrap;font-size:13px;line-height:1.6;color:var(--text-primary);">${escapeHtml(r.description || '')}</div>
            </div>

            <div style="background:rgba(10,15,29,0.88);border:1px solid rgba(192,132,252,0.32);border-radius:10px;padding:12px 14px;">
                <div style="font-size:11px;font-weight:800;color:#e9d5ff;letter-spacing:0.5px;margin-bottom:6px;">CÁCH KHAI THÁC CHI TIẾT (PoC)</div>
                <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:'JetBrains Mono',monospace;font-size:12px;line-height:1.55;color:#e2e8f0;">${escapeHtml(r.exploitSteps || '')}</pre>
            </div>

            <div style="font-size:12.5px;color:var(--text-secondary);display:flex;gap:12px;flex-wrap:wrap;">
                <span>Đề xuất thưởng: <b style="color:#fde68a;">${escapeHtml(HDBUG_REWARD_DESIRED[r.desiredReward] || 'Tùy Admin')}</b></span>
                ${r.contactInfo ? `<span>• Liên hệ: <b style="color:#38bdf8;">${escapeHtml(r.contactInfo)}</b></span>` : ''}
            </div>

            <div>
                <div style="font-size:11px;font-weight:800;color:var(--text-muted);letter-spacing:0.5px;margin-bottom:8px;">ẢNH BẰNG CHỨNG PoC (${images.length})</div>
                ${images.length ? `
                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;">
                        ${images.map((src, i) => `
                            <img src="${src}" alt="PoC ${i + 1}" onclick="openBugImgZoom(this.src)"
                                style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:9px;border:1px solid rgba(148,163,184,0.3);cursor:zoom-in;background:#020617;">
                        `).join('')}
                    </div>
                ` : '<div style="font-size:12px;color:var(--text-muted);font-style:italic;">Không đính kèm ảnh PoC.</div>'}
            </div>

            ${isApproved ? `
                <div style="padding:14px;border-radius:12px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.38);">
                    <div style="font-size:13px;font-weight:800;color:#6ee7b7;margin-bottom:6px;">🏆 Đã duyệt &amp; Trao thưởng Bug Hoidap247</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        ${grantedLabels.map(lbl => `<span style="padding:4px 10px;border-radius:999px;background:rgba(15,23,42,0.8);border:1px solid rgba(192,132,252,0.4);font-size:12px;font-weight:700;color:#fff;">${escapeHtml(lbl)}</span>`).join('')}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:8px;">Duyệt bởi: ${escapeHtml(r.reviewedBy || '-')} ${r.reviewNote ? `• Ghi chú: ${escapeHtml(r.reviewNote)}` : ''}</div>
                </div>
            ` : `
                <div style="padding:16px;border-radius:12px;background:rgba(168,85,247,0.08);border:1px solid rgba(192,132,252,0.34);display:flex;flex-direction:column;gap:12px;">
                    <div style="font-size:13px;font-weight:800;color:#e9d5ff;">🏆 Xét duyệt &amp; Trao thưởng Bug Hoidap247</div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;">
                        <label style="display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;color:#f8fafc;cursor:pointer;padding:7px 11px;border-radius:8px;background:rgba(15,23,42,0.65);border:1px solid rgba(192,132,252,0.35);">
                            <input type="checkbox" id="hdBugGrantUnlimited"> ♾️ Cấp gói Unlimited
                        </label>
                        <label style="display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;color:#f8fafc;cursor:pointer;padding:7px 11px;border-radius:8px;background:rgba(15,23,42,0.65);border:1px solid rgba(56,189,248,0.35);">
                            <input type="checkbox" id="hdBugGrantCtv"> 🤝 Nâng lên CTV
                        </label>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div>
                            <label for="hdBugCashRewardInput" style="display:block;font-size:11.5px;color:var(--text-secondary);margin-bottom:4px;font-weight:600;">💵 Tiền thưởng (tùy chọn):</label>
                            <input type="text" id="hdBugCashRewardInput" placeholder="Ví dụ: 500.000đ (Đã CK)"
                                style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:#fde68a;font-size:12.5px;">
                        </div>
                        <div>
                            <label for="hdBugOtherRewardInput" style="display:block;font-size:11.5px;color:var(--text-secondary);margin-bottom:4px;font-weight:600;">🎁 Phần thưởng khác (tùy chọn):</label>
                            <input type="text" id="hdBugOtherRewardInput" placeholder="Ví dụ: Quyền lợi đặc biệt..."
                                style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font-size:12.5px;">
                        </div>
                    </div>
                    <div>
                        <label for="hdBugReviewNoteInput" style="display:block;font-size:11.5px;color:var(--text-secondary);margin-bottom:5px;font-weight:600;">Phản hồi gửi cho người báo cáo:</label>
                        <textarea id="hdBugReviewNoteInput" rows="2" placeholder="Ghi chú xác minh, thông tin trao thưởng hoặc lý do..."
                            style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font-size:12.5px;resize:vertical;">${escapeHtml(r.reviewNote || '')}</textarea>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="btn-admin btn-admin-primary" onclick="submitHoidapBugReview('approved')"
                            style="background:linear-gradient(135deg,#a855f7,#6366f1);padding:9px 16px;font-size:12.5px;">✅ Duyệt &amp; Trao Thưởng</button>
                        <button type="button" class="btn-admin" onclick="submitHoidapBugReview('in_progress')"
                            style="background:rgba(56,189,248,0.16);color:#7dd3fc;border:1px solid rgba(56,189,248,0.35);padding:9px 14px;font-size:12.5px;">🔧 Đang xác minh</button>
                        <button type="button" class="btn-admin btn-admin-danger" onclick="submitHoidapBugReview('rejected')"
                            style="padding:9px 14px;font-size:12.5px;">❌ Từ chối</button>
                    </div>
                </div>
            `}

            <div style="display:flex;justify-content:flex-end;padding-top:4px;">
                <button type="button" class="btn-admin btn-admin-danger" style="padding:6px 12px;font-size:11.5px;" onclick="deleteHoidapBugAdmin('${escapeHtml(r.id)}')">🗑️ Xóa báo cáo này</button>
            </div>
        `;
    } catch (e) {
        body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--neon-red);">Lỗi tải chi tiết: ${escapeHtml(e.message)}</div>`;
    }
}
window.openHoidapBugReviewModal = openHoidapBugReviewModal;

async function submitHoidapBugReview(status) {
    if (!_activeHoidapBugId) return;
    const grantUnlimited = Boolean(document.getElementById('hdBugGrantUnlimited')?.checked);
    const grantCtv = Boolean(document.getElementById('hdBugGrantCtv')?.checked);
    const cashReward = (document.getElementById('hdBugCashRewardInput')?.value || '').trim();
    const otherReward = (document.getElementById('hdBugOtherRewardInput')?.value || '').trim();
    const reviewNote = (document.getElementById('hdBugReviewNoteInput')?.value || '').trim();

    if (status === 'approved') {
        if (!grantUnlimited && !grantCtv && !cashReward && !otherReward) {
            showAdminToast('Vui lòng chọn ít nhất 1 phần thưởng (Unlimited, Nâng CTV, Tiền thưởng hoặc Khác).', 'warning');
            return;
        }
        if (!confirm('Xác nhận DUYỆT báo cáo Bug Hoidap247 và trao các phần thưởng đã chọn?')) return;
    } else if (status === 'rejected') {
        if (!confirm('Xác nhận từ chối báo cáo Bug Hoidap247 này?')) return;
    }

    try {
        const res = await adminV2(`/api/v2/admin/hoidap-bugs/${encodeURIComponent(_activeHoidapBugId)}/review`, {
            method: 'POST',
            body: JSON.stringify({ status, grantUnlimited, grantCtv, cashReward, otherReward, reviewNote })
        });
        showAdminToast(res.message || 'Đã cập nhật báo cáo Bug Hoidap247!', 'success', 8000);
        await loadHoidapBugsAdmin();
        await openHoidapBugReviewModal(_activeHoidapBugId);
    } catch (e) {
        showAdminToast('Lỗi duyệt Bug Hoidap247: ' + e.message, 'error', 7000);
    }
}
window.submitHoidapBugReview = submitHoidapBugReview;

async function deleteHoidapBugAdmin(id) {
    if (!confirm('Xóa vĩnh viễn báo cáo Bug Hoidap247 này và ảnh PoC đính kèm?')) return;
    try {
        await adminV2(`/api/v2/admin/hoidap-bugs/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showAdminToast('Đã xóa báo cáo Bug Hoidap247.', 'info');
        closeBugReportReviewModal();
        loadHoidapBugsAdmin();
    } catch (e) {
        showAdminToast('Lỗi xóa: ' + e.message, 'error');
    }
}
window.deleteHoidapBugAdmin = deleteHoidapBugAdmin;
