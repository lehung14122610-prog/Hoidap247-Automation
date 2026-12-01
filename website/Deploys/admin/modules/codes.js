// ============ ADMIN MODULE: PRO CODES & QR ============

const DURATION_LABELS = {
    '1d': '1 Ngày',
    '1w': '1 Tuần',
    '1m': '1 Tháng',
    '3m': '3 Tháng',
    '6m': '6 Tháng',
    '1y': '1 Năm',
    'lifetime': 'Vĩnh Viễn'
};

function asDate(value) {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate();
    if (value instanceof Date) return value;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
}

function isExpired(value) {
    const d = asDate(value);
    return !d || d.getTime() < Date.now();
}

function addDuration(date, duration) {
    const d = new Date(date);
    if (duration === '1d') d.setDate(d.getDate() + 1);
    else if (duration === '1w') d.setDate(d.getDate() + 7);
    else if (duration === '1m') d.setMonth(d.getMonth() + 1);
    else if (duration === '3m') d.setMonth(d.getMonth() + 3);
    else if (duration === '6m') d.setMonth(d.getMonth() + 6);
    else if (duration === '1y') d.setFullYear(d.getFullYear() + 1);
    else if (duration === 'lifetime') d.setFullYear(d.getFullYear() + 10);
    else return null;
    return d;
}

function isCodeExpired(codeData) {
    if (!codeData.expiresAt) return false;
    return isExpired(codeData.expiresAt);
}

async function loadCodes() {
    const tbody = document.getElementById('codesTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/pro-codes');
        const items = data.items || [];
        const statCodes = document.getElementById('statTotalCodes');
        if (statCodes) statCodes.textContent = items.length;
        if (!items.length) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có code nào.</td></tr>';
            return;
        }
        tbody.innerHTML = '';
        items.forEach(f => {
            const code = f.id;
            const used = f.used || false;
            const expired = isCodeExpired(f);
            const duration = DURATION_LABELS[f.duration] || f.duration || '-';
            const usedBy = f.usedBy || '';
            const usedAt = f.usedAt ? asDate(f.usedAt).toLocaleDateString('vi-VN') : '';
            const expiresAtDate = f.expiresAt ? asDate(f.expiresAt) : null;
            const expiresAtStr = expiresAtDate ? expiresAtDate.toLocaleDateString('vi-VN') : '-';
            const statusClass = used ? 'status-used' : (expired ? 'status-used' : 'status-available');
            const statusText = used ? '✖ Đã dùng' : (expired ? '⏰ Hết hạn' : '✓ Còn hiệu lực');
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="code-text" style="font-family:'JetBrains Mono',monospace; font-weight:700;">${escapeHtml(code)}</td>
                <td>${escapeHtml(duration)}</td>
                <td>${escapeHtml(expiresAtStr)}</td>
                <td><span class="${statusClass}">${statusText}</span></td>
                <td style="font-family:'JetBrains Mono',monospace; font-size:11px;">${escapeHtml(usedBy || '-')}</td>
                <td>${escapeHtml(usedAt || '-')}</td>
            `;
            tbody.appendChild(tr);
        });
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--neon-red);padding:20px;">Lỗi tải dữ liệu: ' + escapeHtml(e.message) + '</td></tr>';
    }
}

async function createCode() {
    let code = document.getElementById('newCodeInput')?.value.trim().toUpperCase() || '';
    if (!code) code = 'PRO-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    const duration = document.getElementById('codeDuration')?.value || '1m';
    const now = new Date();
    const expiresAt = addDuration(now, duration);
    if (!expiresAt) { alert('Thời hạn không hợp lệ!'); return; }
    try {
        await adminV2('/api/v2/admin/pro-codes', {
            method: 'POST',
            body: JSON.stringify({ code, duration, expiresAt: expiresAt.toISOString() })
        });
        showAdminToast(`✅ Đã tạo code: ${code} (${DURATION_LABELS[duration] || duration})`, 'success');
        const input = document.getElementById('newCodeInput');
        if (input) input.value = '';
        loadCodes();
        window.loadDashboard?.();
    } catch (e) {
        showAdminToast('Lỗi tạo code: ' + e.message, 'error');
    }
}

async function deleteCode(codeId) {
    if (!confirm(`Xóa code ${codeId}?`)) return;
    try {
        await adminV2(`/api/v2/admin/pro-codes/${encodeURIComponent(codeId)}`, { method: 'DELETE' });
        showAdminToast(`Đã xóa code ${codeId}`, 'info');
        loadCodes();
        window.loadDashboard?.();
    } catch(e) {
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

window.DURATION_LABELS = DURATION_LABELS;
window.asDate = asDate;
window.isExpired = isExpired;
window.addDuration = addDuration;
window.isCodeExpired = isCodeExpired;
window.loadCodes = loadCodes;
window.createCode = createCode;
window.deleteCode = deleteCode;

