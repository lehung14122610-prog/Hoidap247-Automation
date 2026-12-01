// ============ ADMIN MODULE: FEEDBACK ============

function setupRealtimeFeedbackAdmin() {
    const tbody = document.getElementById('feedbackTableBody');
    loadFeedbackList(tbody);
}

async function loadFeedbackList(tbody) {
    if (!tbody) tbody = document.getElementById('feedbackTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/feedback');
        const items = data.items || [];
        const statFb = document.getElementById('statTotalFeedback');
        if (statFb) statFb.textContent = items.length;
        if (!items.length) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có phản hồi nào.</td></tr>';
            return;
        }
        if (!window.adminUserMap?.size && window.refreshAdminUserMap) {
            await window.refreshAdminUserMap();
        }
        tbody.innerHTML = '';
        items.forEach(f => {
            const rating = f.rating || 0;
            const text = f.text || f.content || '';
            const name = f.displayName || 'Ẩn danh';
            const uid = f.uid || '';
            const hd247User = f.hoidap247User || window.adminUserMap?.get(uid)?.hoidap247User || '';
            const ts = f.createdAt ? asDate(f.createdAt)?.toLocaleDateString('vi-VN') : (f.timestamp ? asDate(f.timestamp)?.toLocaleDateString('vi-VN') : '');
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapeHtml(name)}<br><span style="font-size:10px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">${escapeHtml(uid.substring(0,8))}...</span></td>
                <td>${escapeHtml(hd247User) || '-'}</td>
                <td style="color:#fbbf24; font-size:13px;">${'★'.repeat(rating)}${'☆'.repeat(Math.max(0, 5 - rating))}</td>
                <td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(text)}">${escapeHtml(text) || '-'}</td>
                <td>${escapeHtml(ts || '-')}</td>
                <td><button class="btn-admin btn-admin-danger" style="padding:4px 10px;font-size:11px;" onclick="deleteFeedback('${escapeHtml(f.id)}')">🗑️ Xóa</button></td>
            `;
            tbody.appendChild(tr);
        });
    } catch (e) {
        console.error('loadFeedbackList error:', e);
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--neon-red);padding:20px;">Lỗi tải feedback: ' + escapeHtml(e.message) + '</td></tr>';
    }
}

async function deleteFeedback(docId) {
    if (!confirm('Xóa feedback này?')) return;
    try {
        await adminV2(`/api/v2/admin/feedback/${encodeURIComponent(docId)}`, { method: 'DELETE' });
        showAdminToast('Đã xóa feedback', 'info');
        loadFeedbackList();
        window.loadDashboard?.();
    } catch (e) {
        showAdminToast('Lỗi xóa feedback: ' + e.message, 'error');
    }
}

window.setupRealtimeFeedbackAdmin = setupRealtimeFeedbackAdmin;
window.loadFeedbackList = loadFeedbackList;
window.deleteFeedback = deleteFeedback;

