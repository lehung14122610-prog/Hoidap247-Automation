// ============ ADMIN MODULE: BLACKLIST VOTE ============

let _blacklistUnsub = null;

function setupRealtimeBlacklist() {
    if (_blacklistUnsub) { try { _blacklistUnsub(); } catch(e) {} }
    const tbody = document.getElementById('blacklistTableBody');
    if (!tbody) return;

    loadBlacklistData(tbody);
}

async function loadBlacklistData(tbody) {
    if (!tbody) tbody = document.getElementById('blacklistTableBody');
    if (!tbody) return;
    try {
        const data = await adminV2('/api/v2/admin/blacklist');
        const docs = data.items || [];
        if (!docs.length) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có blacklist vote nào.</td></tr>';
            return;
        }
        docs.sort((a, b) => {
            const da = a.lastVotedAt ? (asDate(a.lastVotedAt)?.getTime() || 0) : 0;
            const dbTime = b.lastVotedAt ? (asDate(b.lastVotedAt)?.getTime() || 0) : 0;
            return dbTime - da;
        });

        tbody.innerHTML = '';
        docs.forEach(f => {
            const ts = f.lastVotedAt ? (asDate(f.lastVotedAt)?.toLocaleString('vi-VN') || '') : '';
            const voterId = f.voterId || f.user_ngvote || '';
            const targetId = f.targetId || f.user_dcvote || '';
            const totalCount = f.totalCount || (f.votedQuestions ? f.votedQuestions.length : 0);
            const tr = document.createElement('tr');
            
            let bothCount = 0, starOnlyCount = 0, thankOnlyCount = 0, parsedQuestions = [];
            if (Array.isArray(f.votedQuestions)) {
                parsedQuestions = f.votedQuestions.map(q => {
                    const qStr = String(q);
                    if (qStr.includes(':')) {
                        const [ansId, status] = qStr.split(':');
                        if (status === 'both') { bothCount++; return `- ID #${ansId} (Vote + Tim)`; }
                        else if (status === 'star') { starOnlyCount++; return `- ID #${ansId} (Chỉ Vote)`; }
                        else if (status === 'thank') { thankOnlyCount++; return `- ID #${ansId} (Chỉ Tim)`; }
                        return `- ID #${ansId}`;
                    } else { bothCount++; return `- ID #${qStr} (Vote + Tim)`; }
                });
            }

            const detailText = `Voter ID: ${voterId}\nRecipient ID: ${targetId}\nSố câu: ${totalCount}\nCập nhật cuối: ${ts}\n\nChi tiết:\n${parsedQuestions.join('\n')}`;

            tr.innerHTML = `
                <td class="code-text select-voter"><a href="https://hoidap247.com/thong-tin-ca-nhan/${encodeURIComponent(voterId)}" target="_blank" rel="noopener noreferrer" style="color: var(--neon-blue); text-decoration: none; font-weight: bold;">${escapeHtml(voterId)}</a></td>
                <td class="code-text select-recipient"><a href="https://hoidap247.com/thong-tin-ca-nhan/${encodeURIComponent(targetId)}" target="_blank" rel="noopener noreferrer" style="color: var(--neon-blue); text-decoration: none; font-weight: bold;">${escapeHtml(targetId)}</a></td>
                <td>
                    <span class="badge" style="background:#f97316;color:white;padding:2px 6px;border-radius:4px;font-size:11px;margin-right:4px;font-weight:bold;">⭐ ${bothCount + starOnlyCount}</span>
                    <span class="badge" style="background:#ec4899;color:white;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:bold;">❤️ ${bothCount + thankOnlyCount}</span>
                    <div style="font-size:10px;color:var(--text-muted);margin-top:2px;">Tổng: ${totalCount} câu</div>
                </td>
                <td style="white-space:nowrap;font-size:11px;">${escapeHtml(ts || '-')}</td>
                <td><div style="display:flex;gap:6px;">
                    <button class="btn-admin btn-admin-primary bl-detail-btn" style="padding:4px 10px;font-size:11px;">Chi tiết</button>
                    <button class="btn-admin btn-admin-danger bl-delete-btn" style="padding:4px 10px;font-size:11px;">Xóa</button>
                </div></td>
            `;
            
            tbody.appendChild(tr);
            const detailBtn = tr.querySelector('.bl-detail-btn');
            const deleteBtn = tr.querySelector('.bl-delete-btn');
            if (detailBtn) {
                detailBtn.addEventListener('click', () => {
                    const m = document.getElementById('detailModal');
                    const c = document.getElementById('detailModalContent');
                    if (m && c) { c.textContent = detailText; m.style.display = 'flex'; }
                });
            }
            if (deleteBtn) {
                deleteBtn.addEventListener('click', () => deleteBlacklistEntry(f.id));
            }
        });
        filterBlacklistTable();
    } catch (err) {
        console.error('Blacklist load error:', err);
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--neon-red);padding:20px;">Lỗi: ${escapeHtml(err.message)}</td></tr>`;
    }
}

async function deleteBlacklistEntry(docId) {
    if (!confirm('Xóa bản ghi blacklist này?')) return;
    try {
        await adminV2(`/api/v2/admin/blacklist/${encodeURIComponent(docId)}`, { method: 'DELETE' });
        showAdminToast('Đã xóa bản ghi blacklist', 'info');
        loadBlacklistData();
    } catch (e) {
        showAdminToast('Lỗi: ' + e.message, 'error');
    }
}

function filterBlacklistTable() {
    const input = document.getElementById('blacklistSearchInput');
    if (!input) return;
    const filter = input.value.trim().toLowerCase();
    const tbody = document.getElementById('blacklistTableBody');
    if (!tbody) return;
    for (const row of Array.from(tbody.querySelectorAll('tr'))) {
        const v = row.querySelector('.select-voter');
        const r = row.querySelector('.select-recipient');
        if (!v || !r) continue;
        row.style.display = (!filter || v.textContent.toLowerCase().includes(filter) || r.textContent.toLowerCase().includes(filter)) ? '' : 'none';
    }
}

window.setupRealtimeBlacklist = setupRealtimeBlacklist;
window.loadBlacklistData = loadBlacklistData;
window.deleteBlacklistEntry = deleteBlacklistEntry;
window.filterBlacklistTable = filterBlacklistTable;

