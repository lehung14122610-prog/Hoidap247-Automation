// ==========================================================================
// BUG REPORT & PRO BOUNTY CLIENT — Hoidap247 Automation
// ==========================================================================

const REPORT_BACKEND_URL = 'https://hoidap-backend.lehung14122610.workers.dev';
const MAX_BUG_IMAGES = 5;

let reportUser = null;
let reportIdToken = null;
let attachedImages = []; // [{ id, dataUrl, name, sizeKb }]

const CATEGORY_LABELS = {
    extension: '🧩 Extension Chrome',
    ai: '🤖 AI Giải Bài',
    geometry: '📐 AI Vẽ Hình',
    autovote: '⭐ Auto Vote & Tim',
    dailyquiz: '🎁 Điểm Danh',
    website: '🌐 Website / Đăng nhập',
    other: '📌 Khác'
};

const SEVERITY_LABELS = {
    low: 'Nhẹ',
    medium: 'Trung bình',
    high: 'Nặng',
    critical: 'Khẩn cấp'
};

const STATUS_LABELS = {
    pending: '⏳ Chờ xem xét',
    in_progress: '🔧 Đang xử lý',
    approved: '✅ Đã duyệt & Tặng PRO',
    rejected: '❌ Từ chối'
};

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function toggleMobileNavReport() {
    document.getElementById('navLinks')?.classList.toggle('active');
    document.getElementById('navToggle')?.classList.toggle('active');
}
window.toggleMobileNavReport = toggleMobileNavReport;

async function getFreshReportToken() {
    if (firebase.auth().currentUser) {
        reportIdToken = await firebase.auth().currentUser.getIdToken();
    }
    return reportIdToken;
}

async function reportSignInGoogle() {
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await firebase.auth().signInWithPopup(provider);
    } catch (e) {
        showReportFeedback('Đăng nhập thất bại: ' + (e.message || e), 'error');
    }
}
window.reportSignInGoogle = reportSignInGoogle;

async function reportSignOut() {
    try {
        await firebase.auth().signOut();
        if (window.HD247ExtBridge?.notifyLogout) {
            window.HD247ExtBridge.notifyLogout().catch(() => {});
        }
    } catch (e) {
        console.error(e);
    }
}
window.reportSignOut = reportSignOut;

function showReportFeedback(msg, type = 'info') {
    const el = document.getElementById('bugFormFeedback');
    if (!el) return;
    if (!msg) {
        el.style.display = 'none';
        return;
    }
    el.textContent = msg;
    el.className = `rf-feedback ${type === 'error' ? 'is-error' : 'is-success'}`;
    el.style.display = 'block';
}

// ==========================================================================
// IMAGE COMPRESSION & UPLOAD MANAGER (MAX 5 IMAGES + PASTE + DRAG/DROP)
// ==========================================================================

function compressImageFile(file) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            return reject(new Error('Chỉ chấp nhận tệp hình ảnh (PNG, JPG, WebP, GIF).'));
        }
        if (file.size > 12 * 1024 * 1024) {
            return reject(new Error('Ảnh gốc quá lớn (tối đa 12MB).'));
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Tệp hình ảnh bị lỗi.'));
            img.onload = () => {
                const maxDim = 1400;
                let { width, height } = img;
                if (width > maxDim || height > maxDim) {
                    const ratio = Math.min(maxDim / width, maxDim / height);
                    width = Math.max(1, Math.round(width * ratio));
                    height = Math.max(1, Math.round(height * ratio));
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                let dataUrl = canvas.toDataURL('image/webp', 0.82);
                if (!dataUrl.startsWith('data:image/webp')) {
                    dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                }
                if (dataUrl.length > 2_200_000) {
                    dataUrl = canvas.toDataURL('image/jpeg', 0.65);
                }
                resolve({
                    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    dataUrl,
                    name: file.name || 'screenshot.jpg',
                    sizeKb: Math.round((dataUrl.length * 0.75) / 1024)
                });
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

async function handleImageFiles(fileList) {
    showReportFeedback('');
    const files = Array.from(fileList || []).filter(f => f && f.type && f.type.startsWith('image/'));
    if (!files.length) return;

    const remaining = MAX_BUG_IMAGES - attachedImages.length;
    if (remaining <= 0) {
        showReportFeedback(`Bạn đã đính kèm đủ tối đa ${MAX_BUG_IMAGES} ảnh.`, 'error');
        return;
    }

    const toProcess = files.slice(0, remaining);
    if (files.length > remaining) {
        showReportFeedback(`Chỉ nhận thêm tối đa ${remaining} ảnh (giới hạn ${MAX_BUG_IMAGES} ảnh).`, 'error');
    }

    for (const file of toProcess) {
        try {
            const compressed = await compressImageFile(file);
            attachedImages.push(compressed);
        } catch (err) {
            showReportFeedback(err.message || 'Không xử lý được ảnh.', 'error');
        }
    }
    renderImagePreviews();
}

function renderImagePreviews() {
    const grid = document.getElementById('bugImagePreviewGrid');
    const badge = document.getElementById('bugImageCountBadge');
    if (badge) badge.textContent = `${attachedImages.length} / ${MAX_BUG_IMAGES} ảnh`;
    if (!grid) return;

    if (!attachedImages.length) {
        grid.style.display = 'none';
        grid.innerHTML = '';
        return;
    }
    grid.style.display = 'grid';
    grid.innerHTML = attachedImages.map((img, idx) => `
        <div class="rf-preview-item">
            <img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" onclick="openReportLightbox('${img.id}')" title="${escapeHtml(img.name)} (${img.sizeKb} KB)">
            <button type="button" class="rf-preview-remove" onclick="removeAttachedImage(${idx})" title="Xóa ảnh">✕</button>
        </div>
    `).join('');
}

function removeAttachedImage(index) {
    attachedImages.splice(index, 1);
    renderImagePreviews();
}
window.removeAttachedImage = removeAttachedImage;

function openReportLightbox(idOrUrl) {
    const overlay = document.getElementById('imgLightboxOverlay');
    const imgEl = document.getElementById('lightboxImg');
    if (!overlay || !imgEl) return;
    const found = attachedImages.find(i => i.id === idOrUrl);
    imgEl.src = found ? found.dataUrl : idOrUrl;
    overlay.classList.add('active');
}
window.openReportLightbox = openReportLightbox;

function closeReportLightbox() {
    document.getElementById('imgLightboxOverlay')?.classList.remove('active');
}
window.closeReportLightbox = closeReportLightbox;

// ==========================================================================
// SUBMIT & MY REPORTS LIST
// ==========================================================================

async function submitBugReport(e) {
    e.preventDefault();
    if (!reportUser) {
        showReportFeedback('Vui lòng đăng nhập tài khoản Google trước khi gửi báo cáo.', 'error');
        return;
    }
    const title = (document.getElementById('bugTitle')?.value || '').trim();
    const category = document.getElementById('bugCategory')?.value || 'extension';
    const severity = document.getElementById('bugSeverity')?.value || 'medium';
    const description = (document.getElementById('bugDescription')?.value || '').trim();
    const steps = (document.getElementById('bugSteps')?.value || '').trim();
    const pageUrl = (document.getElementById('bugPageUrl')?.value || '').trim();
    const extVersion = (document.getElementById('bugExtVersion')?.value || '').trim();

    if (title.length < 4) {
        showReportFeedback('Tiêu đề lỗi cần tối thiểu 4 ký tự.', 'error');
        return;
    }
    if (description.length < 10) {
        showReportFeedback('Vui lòng mô tả chi tiết lỗi (tối thiểu 10 ký tự).', 'error');
        return;
    }

    const btn = document.getElementById('bugSubmitBtn');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳</span><span>Đang gửi báo cáo...</span>';
    }
    showReportFeedback('');

    try {
        const token = await getFreshReportToken();
        const res = await fetch(`${REPORT_BACKEND_URL}/api/v2/bug-reports`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                title,
                category,
                severity,
                description,
                steps,
                pageUrl,
                extVersion,
                images: attachedImages.map(i => i.dataUrl)
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        document.getElementById('bugReportForm')?.reset();
        document.getElementById('bugSeverity').value = 'medium';
        document.querySelectorAll('#bugSeverityGroup .rf-sev-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.sev === 'medium');
        });
        attachedImages = [];
        renderImagePreviews();
        showReportFeedback('✅ Đã gửi báo cáo lỗi thành công! Admin & CTV sẽ kiểm tra và tặng mã PRO (1 tuần – 1 tháng) nếu báo cáo hữu ích.', 'success');
        await loadMyBugReports();
    } catch (err) {
        showReportFeedback('❌ Gửi thất bại: ' + (err.message || err), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

async function loadMyBugReports() {
    const container = document.getElementById('myBugReportsContainer');
    if (!container) return;
    if (!reportUser) {
        container.innerHTML = '<div class="my-reports-empty">Đăng nhập để xem lịch sử báo cáo lỗi và nhận mã thưởng PRO của bạn.</div>';
        return;
    }
    container.innerHTML = '<div class="my-reports-empty">⏳ Đang tải báo cáo của bạn...</div>';
    try {
        const token = await getFreshReportToken();
        const res = await fetch(`${REPORT_BACKEND_URL}/api/v2/bug-reports/mine`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const items = data.items || [];
        if (!items.length) {
            container.innerHTML = '<div class="my-reports-empty">Bạn chưa gửi báo cáo lỗi nào.<br>Hãy gửi báo cáo đầu tiên để có cơ hội nhận <b>1 tuần – 1 tháng PRO</b>!</div>';
            return;
        }

        container.innerHTML = items.map(item => {
            const st = item.status || 'pending';
            const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : '';
            const rewardHtml = (st === 'approved' && item.rewardCode) ? `
                <div class="bug-reward-box">
                    <div class="bug-reward-head">
                        <span>🎁 Quà tặng báo cáo lỗi (+${Number(item.rewardDays || 7)} ngày PRO)</span>
                        <span>${item.rewardUsed ? '✓ Đã kích hoạt' : '✨ Chưa dùng'}</span>
                    </div>
                    <div class="bug-reward-code-row">
                        <span class="bug-reward-code">${escapeHtml(item.rewardCode)}</span>
                        <button type="button" class="btn-reward-copy" onclick="copyBugRewardCode('${escapeHtml(item.rewardCode)}', this)">📋 Copy</button>
                        <button type="button" class="btn-reward-redeem" ${item.rewardUsed ? 'disabled' : ''} onclick="redeemBugRewardCode('${escapeHtml(item.rewardCode)}', this)">
                            ${item.rewardUsed ? 'Đã dùng' : '⚡ Kích hoạt ngay'}
                        </button>
                    </div>
                </div>
            ` : '';
            return `
                <div class="my-report-item ${st === 'approved' ? 'is-approved' : ''}">
                    <div class="my-report-top">
                        <div class="my-report-title">${escapeHtml(item.title)}</div>
                        <span class="bug-status-badge ${escapeHtml(st)}">${STATUS_LABELS[st] || st}</span>
                    </div>
                    <div class="my-report-meta">
                        <span>${CATEGORY_LABELS[item.category] || item.category || 'Khác'}</span>
                        <span>•</span>
                        <span>Mức: ${SEVERITY_LABELS[item.severity] || 'Trung bình'}</span>
                        <span>•</span>
                        <span>🖼️ ${Number(item.imageCount || 0)} ảnh</span>
                        ${dateStr ? `<span>•</span><span>${escapeHtml(dateStr)}</span>` : ''}
                    </div>
                    ${item.reviewNote ? `<div class="my-report-note"><b>Phản hồi từ Admin/CTV:</b> ${escapeHtml(item.reviewNote)}</div>` : ''}
                    ${rewardHtml}
                    <div class="my-report-actions">
                        <button type="button" class="btn-view-detail" onclick="openMyBugDetail('${escapeHtml(item.id)}')">Xem chi tiết →</button>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        container.innerHTML = `<div class="my-reports-empty" style="color:#fca5a5;">Lỗi tải danh sách: ${escapeHtml(err.message)}</div>`;
    }
}
window.loadMyBugReports = loadMyBugReports;

async function copyBugRewardCode(code, btn) {
    try {
        await navigator.clipboard.writeText(code);
        if (btn) {
            const orig = btn.textContent;
            btn.textContent = '✅ Đã chép';
            setTimeout(() => { btn.textContent = orig; }, 1800);
        }
    } catch (_) {}
}
window.copyBugRewardCode = copyBugRewardCode;

async function redeemBugRewardCode(code, btn) {
    if (!reportUser || !code) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Đang nạp...';
    }
    try {
        const token = await getFreshReportToken();
        const res = await fetch(`${REPORT_BACKEND_URL}/api/v2/pro/redeem`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ code })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        showReportFeedback(data.message || `🎉 Kích hoạt mã ${code} thành công!`, 'success');
        if (window.HD247ExtBridge?.pushAuth && reportUser) {
            const freshToken = await reportUser.getIdToken(true);
            window.HD247ExtBridge.pushAuth({
                uid: reportUser.uid,
                email: reportUser.email,
                displayName: reportUser.displayName || '',
                photoURL: reportUser.photoURL || '',
                idToken: freshToken,
                refreshToken: reportUser.refreshToken || '',
                isPro: true,
                proExpiresAt: data.proExpiresAt || null
            }, { mode: 'passive', reason: 'pro_update', userInitiated: false }).catch(() => {});
        }
        await loadReportUserBadge();
        await loadMyBugReports();
    } catch (err) {
        showReportFeedback('❌ Không kích hoạt được mã: ' + (err.message || err), 'error');
        if (btn) {
            btn.disabled = false;
            btn.textContent = '⚡ Kích hoạt ngay';
        }
    }
}
window.redeemBugRewardCode = redeemBugRewardCode;

async function openMyBugDetail(id) {
    const overlay = document.getElementById('bugDetailOverlay');
    const body = document.getElementById('bugDetailContent');
    if (!overlay || !body) return;
    overlay.classList.add('active');
    body.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);">⏳ Đang tải chi tiết báo cáo...</div>';
    try {
        const token = await getFreshReportToken();
        const res = await fetch(`${REPORT_BACKEND_URL}/api/v2/bug-reports/${encodeURIComponent(id)}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const r = data.report || {};
        const imgs = data.images || [];
        const st = r.status || 'pending';
        body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding-right:26px;">
                <h3 style="margin:0;font-size:18px;color:#fff;">${escapeHtml(r.title)}</h3>
                <span class="bug-status-badge ${escapeHtml(st)}">${STATUS_LABELS[st] || st}</span>
            </div>
            <div class="my-report-meta">
                <span>${CATEGORY_LABELS[r.category] || r.category}</span>
                <span>•</span>
                <span>Mức độ: ${SEVERITY_LABELS[r.severity] || 'Trung bình'}</span>
                ${r.extVersion ? `<span>•</span><span>Phiên bản: ${escapeHtml(r.extVersion)}</span>` : ''}
            </div>
            <div style="background:rgba(10,15,29,0.75);border:1px solid rgba(148,163,184,0.18);border-radius:10px;padding:12px;">
                <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:5px;font-weight:700;">MÔ TẢ CHI TIẾT</div>
                <div style="white-space:pre-wrap;font-size:13.5px;line-height:1.6;color:var(--text-primary);">${escapeHtml(r.description)}</div>
            </div>
            ${r.steps ? `
                <div style="background:rgba(10,15,29,0.75);border:1px solid rgba(148,163,184,0.18);border-radius:10px;padding:12px;">
                    <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:5px;font-weight:700;">CÁC BƯỚC TÁI HIỆN</div>
                    <div style="white-space:pre-wrap;font-size:13px;line-height:1.55;color:var(--text-secondary);">${escapeHtml(r.steps)}</div>
                </div>
            ` : ''}
            ${r.pageUrl ? `<div style="font-size:12.5px;color:var(--text-secondary);">🔗 Link trang: <a href="${escapeHtml(r.pageUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--neon-blue);word-break:break-all;">${escapeHtml(r.pageUrl)}</a></div>` : ''}
            ${imgs.length ? `
                <div>
                    <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;font-weight:700;">ẢNH ĐÍNH KÈM (${imgs.length}) — bấm để phóng to</div>
                    <div class="bug-detail-imgs">
                        ${imgs.map(src => `<img src="${src}" alt="Ảnh lỗi" onclick="openReportLightbox(this.src)">`).join('')}
                    </div>
                </div>
            ` : ''}
            ${r.reviewNote ? `<div class="my-report-note"><b>Phản hồi từ ${escapeHtml(r.reviewedBy || 'Admin/CTV')}:</b> ${escapeHtml(r.reviewNote)}</div>` : ''}
            ${r.rewardCode ? `
                <div class="bug-reward-box">
                    <div class="bug-reward-head">
                        <span>🎁 Mã thưởng PRO (+${Number(r.rewardDays || 7)} ngày)</span>
                        <span>${r.rewardUsed ? '✓ Đã dùng' : '✨ Chưa dùng'}</span>
                    </div>
                    <div class="bug-reward-code-row">
                        <span class="bug-reward-code">${escapeHtml(r.rewardCode)}</span>
                        <button type="button" class="btn-reward-copy" onclick="copyBugRewardCode('${escapeHtml(r.rewardCode)}', this)">📋 Copy</button>
                    </div>
                </div>
            ` : ''}
        `;
    } catch (err) {
        body.innerHTML = `<div style="text-align:center;padding:30px;color:#fca5a5;">Lỗi tải chi tiết: ${escapeHtml(err.message)}</div>`;
    }
}
window.openMyBugDetail = openMyBugDetail;

function closeBugDetailModal() {
    document.getElementById('bugDetailOverlay')?.classList.remove('active');
}
window.closeBugDetailModal = closeBugDetailModal;

// ==========================================================================
// AUTH & INIT
// ==========================================================================

async function loadReportUserBadge() {
    if (!reportUser) return;
    try {
        const token = await getFreshReportToken();
        const res = await fetch(`${REPORT_BACKEND_URL}/api/v2/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) return;
        const me = await res.json();
        const badge = document.getElementById('userBadge');
        const adminLink = document.getElementById('adminLink');
        const role = (me.role || 'user').toLowerCase();
        const isAdmin = Boolean(me.isSuperAdmin || me.isAdmin || role === 'admin' || role === 'superadmin');
        const isCtv = Boolean(me.isContributor || role === 'contributor' || role === 'ctv');
        if (adminLink) {
            if (isAdmin) {
                adminLink.textContent = '⚙️ Admin';
                adminLink.style.display = 'inline-flex';
            } else if (isCtv) {
                adminLink.textContent = '🤝 Panel';
                adminLink.style.display = 'inline-flex';
            } else {
                adminLink.style.display = 'none';
            }
        }
        if (badge) {
            if (me.isSuperAdmin || role === 'superadmin') { badge.textContent = 'SUPER ADMIN'; badge.className = 'badge badge-superadmin'; }
            else if (isAdmin) { badge.textContent = 'ADMIN'; badge.className = 'badge badge-admin'; }
            else if (isCtv) { badge.textContent = 'CONTRIBUTOR'; badge.className = 'badge badge-contributor'; }
            else if (me.isPro) { badge.textContent = 'PRO'; badge.className = 'badge badge-pro'; }
            else { badge.textContent = 'FREE'; badge.className = 'badge badge-free'; }
        }
    } catch (_) {}
}

document.addEventListener('DOMContentLoaded', () => {
    // Severity selector
    document.querySelectorAll('#bugSeverityGroup .rf-sev-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#bugSeverityGroup .rf-sev-pill').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const hidden = document.getElementById('bugSeverity');
            if (hidden) hidden.value = btn.dataset.sev || 'medium';
        });
    });

    // Image uploader bindings
    const dropzone = document.getElementById('bugDropzone');
    const fileInput = document.getElementById('bugImageInput');
    if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
            handleImageFiles(e.target.files);
            fileInput.value = '';
        });
        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropzone.classList.add('is-dragover');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropzone.classList.remove('is-dragover');
            handleImageFiles(e.dataTransfer?.files);
        });
    }

    // Paste image anywhere on page
    document.addEventListener('paste', (e) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        const pastedImages = [];
        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) pastedImages.push(file);
            }
        }
        if (pastedImages.length > 0) {
            handleImageFiles(pastedImages);
        }
    });

    const form = document.getElementById('bugReportForm');
    if (form) form.addEventListener('submit', submitBugReport);

    // Firebase init
    if (typeof firebase !== 'undefined' && typeof FIREBASE_CONFIG !== 'undefined') {
        if (!firebase.apps || !firebase.apps.length) {
            firebase.initializeApp(FIREBASE_CONFIG);
        }
        firebase.auth().onAuthStateChanged(async (user) => {
            const loggedOutEl = document.getElementById('authLoggedOut');
            const loggedInEl = document.getElementById('authLoggedIn');
            const gate = document.getElementById('reportLoginGate');
            const formEl = document.getElementById('bugReportForm');

            if (user) {
                reportUser = user;
                reportIdToken = await user.getIdToken();
                if (loggedOutEl) loggedOutEl.style.display = 'none';
                if (loggedInEl) loggedInEl.style.display = 'flex';
                const av = document.getElementById('userAvatar');
                if (av) av.src = user.photoURL || 'icon/icon48.png';
                const nm = document.getElementById('userName');
                if (nm) nm.textContent = user.displayName || user.email.split('@')[0];
                if (gate) gate.style.display = 'none';
                if (formEl) formEl.style.display = 'flex';
                loadReportUserBadge();
                loadMyBugReports();
            } else {
                reportUser = null;
                reportIdToken = null;
                if (loggedOutEl) loggedOutEl.style.display = 'block';
                if (loggedInEl) loggedInEl.style.display = 'none';
                const adminLink = document.getElementById('adminLink');
                if (adminLink) adminLink.style.display = 'none';
                if (gate) gate.style.display = 'flex';
                if (formEl) formEl.style.display = 'none';
                loadMyBugReports();
            }
        });
    }
});
