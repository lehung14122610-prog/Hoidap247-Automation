// ============ ADMIN MODULE: SUBMISSIONS ============

function setupRealtimeSubmissions() {
    const tbody = document.getElementById('subsTableBody');
    loadSubmissionsList(tbody);
}

async function loadSubmissionsList(tbody) {
    if (!tbody) tbody = document.getElementById('subsTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/submissions');
        const items = data.items || [];
        if (!items.length) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có bài giải nào được nộp.</td></tr>';
            return;
        }
        if (!window.adminUserMap?.size && window.refreshAdminUserMap) {
            await window.refreshAdminUserMap();
        }
        tbody.innerHTML = '';
        items.forEach(f => {
            const ts = f.submittedAt ? asDate(f.submittedAt)?.toLocaleString('vi-VN') : '';
            const hd247User = f.hoidap247User || window.adminUserMap?.get(f.uid || '')?.hoidap247User || '';
            const aiModel = f.aiModel || '-';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="white-space:nowrap;font-size:11px;">${escapeHtml(ts || '-')}</td>
                <td>${escapeHtml(f.googleName || '-')}<br><span style="font-size:10px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">${escapeHtml(f.email || '')}</span></td>
                <td>${escapeHtml(hd247User) || '-'}</td>
                <td>${escapeHtml(f.grade || '-')}</td>
                <td>${escapeHtml(f.subject || '-')}</td>
                <td style="font-size:11px;color:var(--neon-purple);font-weight:600;">${escapeHtml(aiModel)}</td>
                <td class="sub-detail" style="cursor:pointer; color:var(--text-secondary);" data-full="${escapeHtml(f.questionText || '')}">${escapeHtml((f.questionText || '-').substring(0, 50))}...</td>
                <td class="sub-detail" style="cursor:pointer; color:var(--text-secondary);" data-full="${escapeHtml(f.answer || '')}">${escapeHtml((f.answer || '-').substring(0, 50))}...</td>
                <td style="white-space:nowrap;">
                    ${f.questionLink ? `<a href="${escapeHtml(f.questionLink)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none; margin-right:8px; font-size:15px;" title="Mở câu hỏi trên Hoidap247">🔗</a>` : ''}
                    <button class="btn-admin btn-admin-danger" style="padding:4px 10px;font-size:11px;" onclick="deleteSubmission('${escapeHtml(f.id)}')">🗑️ Xóa</button>
                </td>
            `;
            tr.querySelectorAll('.sub-detail').forEach(td => {
                td.addEventListener('click', () => showDetailModal(td));
            });
            tbody.appendChild(tr);
        });
        const el = document.getElementById('statTotalSubs');
        if (el) el.textContent = items.length;
    } catch (err) {
        console.error('Submissions load error:', err);
        tbody.innerHTML = '<tr><td colspan="9" style="color:var(--neon-red);padding:20px;text-align:center;">Lỗi tải submissions: ' + escapeHtml(err.message) + '</td></tr>';
    }
}

function showDetailModal(el) {
    const fullText = el.getAttribute('data-full');
    const modal = document.getElementById('detailModal');
    const content = document.getElementById('detailModalContent');
    if (modal && content && fullText) {
        content.textContent = fullText;
        modal.style.display = 'flex';
    }
}

async function deleteSubmission(docId) {
    if (!confirm('Xóa submission này?')) return;
    try {
        await adminV2(`/api/v2/admin/submissions/${encodeURIComponent(docId)}`, { method: 'DELETE' });
        showAdminToast('Đã xóa submission', 'info');
        loadSubmissionsList();
        window.loadDashboard?.();
    } catch (e) {
        showAdminToast('Lỗi xóa: ' + e.message, 'error');
    }
}

async function purgeOldSubmissions() {
    const days = parseInt(document.getElementById('purgeDaysInput')?.value || '30', 10);
    if (!confirm(`Xóa tất cả submissions cũ hơn ${days} ngày?`)) return;
    try {
        const data = await adminV2(`/api/v2/admin/submissions/purge?days=${days}`, { method: 'DELETE' });
        showAdminToast(`✅ Đã xóa ${data.deletedCount || 0} submissions cũ!`, 'success');
        loadSubmissionsList();
        window.loadDashboard?.();
    } catch (e) {
        showAdminToast('Lỗi purge: ' + e.message, 'error');
    }
}

window.setupRealtimeSubmissions = setupRealtimeSubmissions;
window.loadSubmissionsList = loadSubmissionsList;
window.showDetailModal = showDetailModal;
window.deleteSubmission = deleteSubmission;
window.purgeOldSubmissions = purgeOldSubmissions;

