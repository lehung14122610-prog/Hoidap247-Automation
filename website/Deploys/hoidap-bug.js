// ==========================================================================
// HOIDAP247 BUG BOUNTY & EXPLOIT DISCLOSURE CLIENT
// ==========================================================================

const HDBUG_BACKEND_URL = 'https://hoidap-backend.lehung14122610.workers.dev';
const MAX_HDBUG_IMAGES = 5;

let hdBugUser = null;
let hdBugIdToken = null;
let hdAttachedImages = []; // [{ id, dataUrl, name, sizeKb }]

const HDBUG_CATEGORY_LABELS = {
    logic: '⚙️ Logic / Nghiệp vụ',
    api: '🔌 API / IDOR / Bypass',
    security: '🔐 Bảo mật (XSS/CSRF...)',
    rate_limit: '⚡ Giới hạn / Race Condition',
    client: '🖥️ Giao diện / Script',
    other: '📌 Khác'
};

const HDBUG_PLATFORM_LABELS = {
    web_desktop: '💻 Web Desktop',
    api_direct: '🔌 API Trực tiếp',
    mobile_web: '📱 Mobile Web / App',
    extension_hd: '🧩 Extension + HD247',
    other: '📌 Khác'
};

const HDBUG_SEVERITY_LABELS = {
    low: 'Thấp',
    medium: 'Trung bình',
    high: 'Cao',
    critical: 'Nghiêm trọng'
};

const HDBUG_STATUS_LABELS = {
    pending: '⏳ Chờ xác minh',
    in_progress: '🔧 Đang kiểm tra',
    approved: '✅ Đã xác nhận & Trao thưởng',
    rejected: '❌ Từ chối'
};

const HDBUG_REWARD_LABELS = {
    any: '🏆 Tùy Admin đánh giá',
    unlimited: '♾️ Gói Unlimited',
    ctv: '🤝 Làm Cộng tác viên (CTV)',
    cash: '💵 Tiền thưởng (VNĐ)'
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

function toggleMobileNavHdBug() {
    document.getElementById('navLinks')?.classList.toggle('active');
    document.getElementById('navToggle')?.classList.toggle('active');
}
window.toggleMobileNavHdBug = toggleMobileNavHdBug;

async function getFreshHdBugToken() {
    if (firebase.auth().currentUser) {
        hdBugIdToken = await firebase.auth().currentUser.getIdToken();
    }
    return hdBugIdToken;
}

async function hdBugSignInGoogle() {
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await firebase.auth().signInWithPopup(provider);
    } catch (e) {
        showHdBugFeedback('Đăng nhập thất bại: ' + (e.message || e), 'error');
    }
}
window.hdBugSignInGoogle = hdBugSignInGoogle;

async function hdBugSignOut() {
    try {
        await firebase.auth().signOut();
        if (window.HD247ExtBridge?.notifyLogout) {
            window.HD247ExtBridge.notifyLogout().catch(() => {});
        }
    } catch (e) {
        console.error(e);
    }
}
window.hdBugSignOut = hdBugSignOut;

function showHdBugFeedback(msg, type = 'info') {
    const el = document.getElementById('hdBugFormFeedback');
    if (!el) return;
    if (!msg) {
        el.style.display = 'none';
        return;
    }
    el.textContent = msg;
    el.className = `rf-feedback ${type === 'error' ? 'is-error' : 'is-success'}`;
    el.style.display = 'block';
}

function autoFillHdBugEnv() {
    const ua = navigator.userAgent || '';
    const platform = navigator.platform || 'Unknown OS';
    const chromeMatch = ua.match(/(Edg|Chrome|Firefox|Safari)\/([\d.]+)/);
    const browserStr = chromeMatch ? `${chromeMatch[1]} ${chromeMatch[2]}` : 'Browser';
    const envInput = document.getElementById('hdBugEnvironment');
    if (envInput) {
        envInput.value = `${browserStr} | ${platform} | Viewport ${window.innerWidth}x${window.innerHeight} | Tài khoản đã đăng nhập hoidap247.com`;
    }
}
window.autoFillHdBugEnv = autoFillHdBugEnv;

// ==========================================================================
// IMAGE COMPRESSION & UPLOAD (MAX 5 IMAGES)
// ==========================================================================

function compressHdBugImage(file) {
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
                    name: file.name || 'poc.jpg',
                    sizeKb: Math.round((dataUrl.length * 0.75) / 1024)
                });
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

async function handleHdBugImageFiles(fileList) {
    showHdBugFeedback('');
    const files = Array.from(fileList || []).filter(f => f && f.type && f.type.startsWith('image/'));
    if (!files.length) return;

    const remaining = MAX_HDBUG_IMAGES - hdAttachedImages.length;
    if (remaining <= 0) {
        showHdBugFeedback(`Bạn đã đính kèm đủ tối đa ${MAX_HDBUG_IMAGES} ảnh.`, 'error');
        return;
    }

    const toProcess = files.slice(0, remaining);
    if (files.length > remaining) {
        showHdBugFeedback(`Chỉ nhận thêm tối đa ${remaining} ảnh (giới hạn ${MAX_HDBUG_IMAGES} ảnh).`, 'error');
    }

    for (const file of toProcess) {
        try {
            const compressed = await compressHdBugImage(file);
            hdAttachedImages.push(compressed);
        } catch (err) {
            showHdBugFeedback(err.message || 'Không xử lý được ảnh.', 'error');
        }
    }
    renderHdBugImagePreviews();
}

function renderHdBugImagePreviews() {
    const grid = document.getElementById('hdBugImagePreviewGrid');
    const badge = document.getElementById('hdBugImageCountBadge');
    if (badge) badge.textContent = `${hdAttachedImages.length} / ${MAX_HDBUG_IMAGES} ảnh`;
    if (!grid) return;

    if (!hdAttachedImages.length) {
        grid.style.display = 'none';
        grid.innerHTML = '';
        return;
    }
    grid.style.display = 'grid';
    grid.innerHTML = hdAttachedImages.map((img, idx) => `
        <div class="rf-preview-item">
            <img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" onclick="openHdBugLightbox('${img.id}')" title="${escapeHtml(img.name)} (${img.sizeKb} KB)">
            <button type="button" class="rf-preview-remove" onclick="removeHdAttachedImage(${idx})" title="Xóa ảnh">✕</button>
        </div>
    `).join('');
}

function removeHdAttachedImage(index) {
    hdAttachedImages.splice(index, 1);
    renderHdBugImagePreviews();
}
window.removeHdAttachedImage = removeHdAttachedImage;

function openHdBugLightbox(idOrUrl) {
    const overlay = document.getElementById('imgLightboxOverlay');
    const imgEl = document.getElementById('lightboxImg');
    if (!overlay || !imgEl) return;
    const found = hdAttachedImages.find(i => i.id === idOrUrl);
    imgEl.src = found ? found.dataUrl : idOrUrl;
    overlay.classList.add('active');
}
window.openHdBugLightbox = openHdBugLightbox;

function closeHdBugLightbox() {
    document.getElementById('imgLightboxOverlay')?.classList.remove('active');
}
window.closeHdBugLightbox = closeHdBugLightbox;

// ==========================================================================
// SUBMIT & LIST MY HOIDAP247 BUG REPORTS
// ==========================================================================

async function submitHoidapBug(e) {
    e.preventDefault();
    if (!hdBugUser) {
        showHdBugFeedback('Vui lòng đăng nhập tài khoản Google trước khi gửi báo cáo.', 'error');
        return;
    }
    const title = (document.getElementById('hdBugTitle')?.value || '').trim();
    const category = document.getElementById('hdBugCategory')?.value || 'logic';
    const severity = document.getElementById('hdBugSeverity')?.value || 'high';
    const platform = document.getElementById('hdBugPlatform')?.value || 'web_desktop';
    const endpoint = (document.getElementById('hdBugEndpoint')?.value || '').trim();
    const environment = (document.getElementById('hdBugEnvironment')?.value || '').trim();
    const description = (document.getElementById('hdBugDescription')?.value || '').trim();
    const exploitSteps = (document.getElementById('hdBugExploit')?.value || '').trim();
    const desiredReward = document.getElementById('hdBugDesiredReward')?.value || 'any';
    const contactInfo = (document.getElementById('hdBugContact')?.value || '').trim();

    if (title.length < 4) {
        showHdBugFeedback('Tiêu đề bug cần tối thiểu 4 ký tự.', 'error');
        return;
    }
    if (environment.length < 3) {
        showHdBugFeedback('Vui lòng ghi rõ chi tiết môi trường tái hiện.', 'error');
        return;
    }
    if (description.length < 10) {
        showHdBugFeedback('Vui lòng mô tả chi tiết lỗ hổng (tối thiểu 10 ký tự).', 'error');
        return;
    }
    if (exploitSteps.length < 10) {
        showHdBugFeedback('Vui lòng trình bày cách khai thác / tái hiện chi tiết (tối thiểu 10 ký tự).', 'error');
        return;
    }

    const btn = document.getElementById('hdBugSubmitBtn');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳</span><span>Đang gửi báo cáo bảo mật...</span>';
    }
    showHdBugFeedback('');

    try {
        const token = await getFreshHdBugToken();
        const res = await fetch(`${HDBUG_BACKEND_URL}/api/v2/hoidap-bugs`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                title,
                category,
                severity,
                platform,
                endpoint,
                environment,
                description,
                exploitSteps,
                desiredReward,
                contactInfo,
                images: hdAttachedImages.map(i => i.dataUrl)
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        document.getElementById('hoidapBugForm')?.reset();
        document.getElementById('hdBugSeverity').value = 'high';
        document.querySelectorAll('#hdBugSeverityGroup .rf-sev-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.sev === 'high');
        });
        hdAttachedImages = [];
        renderHdBugImagePreviews();
        showHdBugFeedback('✅ Đã gửi báo cáo Bug Hoidap247 thành công! Admin sẽ trực tiếp kiểm tra và trao thưởng (Unlimited / CTV / Tiền thưởng...) nếu hợp lệ.', 'success');
        await loadMyHoidapBugs();
    } catch (err) {
        showHdBugFeedback('❌ Gửi thất bại: ' + (err.message || err), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

function renderRewardTagsHtml(rewardGranted) {
    if (!rewardGranted) return '';
    const labels = Array.isArray(rewardGranted.labels) ? rewardGranted.labels : [];
    if (!labels.length) return '';
    return `
        <div class="hd-reward-granted-box">
            <div class="hd-reward-granted-title">🏆 Phần thưởng đã được Admin trao:</div>
            <div class="hd-reward-tags">
                ${labels.map(lbl => `<span class="hd-reward-tag">${escapeHtml(lbl)}</span>`).join('')}
            </div>
        </div>
    `;
}

async function loadMyHoidapBugs() {
    const container = document.getElementById('myHoidapBugsContainer');
    if (!container) return;
    if (!hdBugUser) {
        container.innerHTML = '<div class="my-reports-empty">Đăng nhập để xem tiến độ xác minh và phần thưởng (Unlimited, CTV, tiền thưởng) của bạn.</div>';
        return;
    }
    container.innerHTML = '<div class="my-reports-empty">⏳ Đang tải danh sách báo cáo...</div>';
    try {
        const token = await getFreshHdBugToken();
        const res = await fetch(`${HDBUG_BACKEND_URL}/api/v2/hoidap-bugs/mine`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const items = data.items || [];
        if (!items.length) {
            container.innerHTML = '<div class="my-reports-empty">Bạn chưa gửi báo cáo Bug Hoidap247 nào.<br>Tìm bug &amp; gửi PoC chi tiết để săn <b>Unlimited, quyền CTV, Tiền mặt...</b>!</div>';
            return;
        }

        container.innerHTML = items.map(item => {
            const st = item.status || 'pending';
            const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : '';
            return `
                <div class="my-report-item ${st === 'approved' ? 'is-approved' : ''}">
                    <div class="my-report-top">
                        <div class="my-report-title">${escapeHtml(item.title)}</div>
                        <span class="bug-status-badge ${escapeHtml(st)}">${HDBUG_STATUS_LABELS[st] || st}</span>
                    </div>
                    <div class="my-report-meta">
                        <span>${HDBUG_CATEGORY_LABELS[item.category] || item.category || 'Khác'}</span>
                        <span>•</span>
                        <span>Mức: ${HDBUG_SEVERITY_LABELS[item.severity] || 'Cao'}</span>
                        <span>•</span>
                        <span>🖼️ ${Number(item.imageCount || 0)} ảnh</span>
                        ${dateStr ? `<span>•</span><span>${escapeHtml(dateStr)}</span>` : ''}
                    </div>
                    ${item.reviewNote ? `<div class="my-report-note"><b>Phản hồi từ Admin:</b> ${escapeHtml(item.reviewNote)}</div>` : ''}
                    ${st === 'approved' ? renderRewardTagsHtml(item.rewardGranted) : ''}
                    <div class="my-report-actions">
                        <button type="button" class="btn-view-detail" onclick="openMyHdBugDetail('${escapeHtml(item.id)}')">Xem chi tiết →</button>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        container.innerHTML = `<div class="my-reports-empty" style="color:#fca5a5;">Lỗi tải danh sách: ${escapeHtml(err.message)}</div>`;
    }
}
window.loadMyHoidapBugs = loadMyHoidapBugs;

async function openMyHdBugDetail(id) {
    const overlay = document.getElementById('hdBugDetailOverlay');
    const body = document.getElementById('hdBugDetailContent');
    if (!overlay || !body) return;
    overlay.classList.add('active');
    body.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted);">⏳ Đang tải chi tiết bug Hoidap247...</div>';
    try {
        const token = await getFreshHdBugToken();
        const res = await fetch(`${HDBUG_BACKEND_URL}/api/v2/hoidap-bugs/${encodeURIComponent(id)}`, {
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
                <span class="bug-status-badge ${escapeHtml(st)}">${HDBUG_STATUS_LABELS[st] || st}</span>
            </div>
            <div class="my-report-meta">
                <span>${HDBUG_CATEGORY_LABELS[r.category] || r.category}</span>
                <span>•</span>
                <span>Mức độ: ${HDBUG_SEVERITY_LABELS[r.severity] || 'Cao'}</span>
                <span>•</span>
                <span>${HDBUG_PLATFORM_LABELS[r.platform] || r.platform || 'Web'}</span>
            </div>
            <div style="background:rgba(10,15,29,0.75);border:1px solid rgba(56,189,248,0.28);border-radius:10px;padding:12px;">
                <div style="font-size:11.5px;color:#7dd3fc;margin-bottom:5px;font-weight:700;">MÔI TRƯỜNG &amp; PHẠM VI</div>
                <div style="font-size:13px;color:var(--text-primary);">${escapeHtml(r.environment || '-')}</div>
                ${r.endpoint ? `<div style="font-size:12px;color:#cbd5e1;font-family:'JetBrains Mono',monospace;margin-top:6px;word-break:break-all;">Endpoint: ${escapeHtml(r.endpoint)}</div>` : ''}
            </div>
            <div style="background:rgba(10,15,29,0.75);border:1px solid rgba(148,163,184,0.18);border-radius:10px;padding:12px;">
                <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:5px;font-weight:700;">MÔ TẢ LỖ HỔNG &amp; TÁC ĐỘNG</div>
                <div style="white-space:pre-wrap;font-size:13.5px;line-height:1.6;color:var(--text-primary);">${escapeHtml(r.description)}</div>
            </div>
            <div style="background:rgba(10,15,29,0.85);border:1px solid rgba(192,132,252,0.28);border-radius:10px;padding:12px;">
                <div style="font-size:11.5px;color:#e9d5ff;margin-bottom:5px;font-weight:700;">CÁCH KHAI THÁC CHI TIẾT (PoC)</div>
                <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:'JetBrains Mono',monospace;font-size:12.5px;line-height:1.55;color:#e2e8f0;">${escapeHtml(r.exploitSteps || '')}</pre>
            </div>
            <div style="font-size:12.5px;color:var(--text-secondary);">
                Thưởng đề xuất: <b>${escapeHtml(HDBUG_REWARD_LABELS[r.desiredReward] || 'Tùy Admin đánh giá')}</b>
                ${r.contactInfo ? ` • Liên hệ: <b>${escapeHtml(r.contactInfo)}</b>` : ''}
            </div>
            ${imgs.length ? `
                <div>
                    <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;font-weight:700;">ẢNH BẰNG CHỨNG PoC (${imgs.length}) — bấm để phóng to</div>
                    <div class="bug-detail-imgs">
                        ${imgs.map(src => `<img src="${src}" alt="Ảnh PoC" onclick="openHdBugLightbox(this.src)">`).join('')}
                    </div>
                </div>
            ` : ''}
            ${r.reviewNote ? `<div class="my-report-note"><b>Phản hồi từ Admin:</b> ${escapeHtml(r.reviewNote)}</div>` : ''}
            ${st === 'approved' ? renderRewardTagsHtml(r.rewardGranted) : ''}
        `;
    } catch (err) {
        body.innerHTML = `<div style="text-align:center;padding:30px;color:#fca5a5;">Lỗi tải chi tiết: ${escapeHtml(err.message)}</div>`;
    }
}
window.openMyHdBugDetail = openMyHdBugDetail;

function closeHdBugDetailModal() {
    document.getElementById('hdBugDetailOverlay')?.classList.remove('active');
}
window.closeHdBugDetailModal = closeHdBugDetailModal;

// ==========================================================================
// AUTH & INIT
// ==========================================================================

async function loadHdBugUserBadge() {
    if (!hdBugUser) return;
    try {
        const token = await getFreshHdBugToken();
        const res = await fetch(`${HDBUG_BACKEND_URL}/api/v2/me`, {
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
            else if (me.isUnlimited || me.isUncapped) { badge.textContent = 'UNLIMITED'; badge.className = 'badge badge-pro'; }
            else if (me.isPro) { badge.textContent = 'PRO'; badge.className = 'badge badge-pro'; }
            else { badge.textContent = 'FREE'; badge.className = 'badge badge-free'; }
        }
    } catch (_) {}
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('#hdBugSeverityGroup .rf-sev-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#hdBugSeverityGroup .rf-sev-pill').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const hidden = document.getElementById('hdBugSeverity');
            if (hidden) hidden.value = btn.dataset.sev || 'high';
        });
    });

    const dropzone = document.getElementById('hdBugDropzone');
    const fileInput = document.getElementById('hdBugImageInput');
    if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
            handleHdBugImageFiles(e.target.files);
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
            handleHdBugImageFiles(e.dataTransfer?.files);
        });
    }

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
            handleHdBugImageFiles(pastedImages);
        }
    });

    const form = document.getElementById('hoidapBugForm');
    if (form) form.addEventListener('submit', submitHoidapBug);

    if (typeof firebase !== 'undefined' && typeof FIREBASE_CONFIG !== 'undefined') {
        if (!firebase.apps || !firebase.apps.length) {
            firebase.initializeApp(FIREBASE_CONFIG);
        }
        firebase.auth().onAuthStateChanged(async (user) => {
            const loggedOutEl = document.getElementById('authLoggedOut');
            const loggedInEl = document.getElementById('authLoggedIn');
            const gate = document.getElementById('hdBugLoginGate');
            const formEl = document.getElementById('hoidapBugForm');

            if (user) {
                hdBugUser = user;
                hdBugIdToken = await user.getIdToken();
                if (loggedOutEl) loggedOutEl.style.display = 'none';
                if (loggedInEl) loggedInEl.style.display = 'flex';
                const av = document.getElementById('userAvatar');
                if (av) av.src = user.photoURL || 'icon/icon48.png';
                const nm = document.getElementById('userName');
                if (nm) nm.textContent = user.displayName || user.email.split('@')[0];
                if (gate) gate.style.display = 'none';
                if (formEl) formEl.style.display = 'flex';
                loadHdBugUserBadge();
                loadMyHoidapBugs();
            } else {
                hdBugUser = null;
                hdBugIdToken = null;
                if (loggedOutEl) loggedOutEl.style.display = 'block';
                if (loggedInEl) loggedInEl.style.display = 'none';
                const adminLink = document.getElementById('adminLink');
                if (adminLink) adminLink.style.display = 'none';
                if (gate) gate.style.display = 'flex';
                if (formEl) formEl.style.display = 'none';
                loadMyHoidapBugs();
            }
        });
    }
});
