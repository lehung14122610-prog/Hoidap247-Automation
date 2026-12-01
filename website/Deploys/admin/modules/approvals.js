// ============ ADMIN MODULE: CONTRIBUTOR APPROVAL WORKFLOW ============

let _approvalUnsub = null;
let _contributorGuardInstalled = false;

function capturePanelState() {
    const values = {};
    document.querySelectorAll('#adminContent input, #adminContent select, #adminContent textarea').forEach(el => {
        if (!el.id || el.type === 'file' || /api.?key/i.test(el.id)) return;
        values[el.id] = el.type === 'checkbox' ? !!el.checked : el.value;
    });
    return values;
}

function restorePanelState(values) {
    Object.entries(values || {}).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === 'checkbox') el.checked = !!value;
        else el.value = value;
    });
}

function actionFromElement(el) {
    const inline = el.getAttribute('onclick') || el.getAttribute('onchange') || '';
    const match = inline.match(/^\s*([A-Za-z_$][\w$]*)\s*\((.*?)\)/s);
    if (!match) return { action: '', args: [] };
    const action = match[1];
    const rawArgs = match[2].trim();
    const args = [];
    if (rawArgs.length > 0) {
        const regex = /(?:'([^']*)'|"([^"]*)"|([^,\s]+))/g;
        let m;
        while ((m = regex.exec(rawArgs)) !== null) {
            if (m[1] !== undefined) args.push(m[1]);
            else if (m[2] !== undefined) args.push(m[2]);
            else {
                const val = m[3];
                if (val === 'true') args.push(true);
                else if (val === 'false') args.push(false);
                else if (!isNaN(Number(val))) args.push(Number(val));
                else args.push(val);
            }
        }
    }
    return { action, args };
}

async function submitContributorRequest(actionInfo, sourceLabel) {
    const action = typeof actionInfo === 'object' ? actionInfo.action : actionInfo;
    const args = typeof actionInfo === 'object' ? (actionInfo.args || []) : [];
    const targetId = args[0] !== undefined ? String(args[0]) : '';
    const targetValue = args[1] !== undefined ? args[1] : undefined;

    let friendlyLabel = sourceLabel || action || 'thay đổi';
    if (targetId && !friendlyLabel.includes(targetId)) {
        friendlyLabel += ` (${targetId})`;
    }

    const reason = window.prompt(`Gửi yêu cầu cho Admin duyệt: ${friendlyLabel}\nMô tả ngắn / Ghi chú (không bắt buộc):`, '') ?? null;
    if (reason === null) return;
    const note = reason.trim();
    try {
        await adminV2('/api/v2/contributor/requests', {
            method: 'POST',
            body: JSON.stringify({
                action: action || 'manual_review',
                sourceLabel: friendlyLabel,
                note,
                payload: {
                    sourceLabel: friendlyLabel,
                    targetId,
                    docId: targetId,
                    uid: targetId,
                    targetValue,
                    args,
                    formState: capturePanelState(),
                    note
                }
            })
        });
        showAdminToast(
            `<b>📤 Yêu cầu đã gửi thành công</b><br><span style="font-size:12px;">Thao tác: <b>${escapeHtml(friendlyLabel)}</b></span>${note ? `<br><span style="font-size:11px;opacity:0.85;">📝 ${escapeHtml(note)}</span>` : ''}<br><span style="font-size:11px;opacity:0.7;">Đang chờ Admin duyệt. Bạn sẽ nhận thông báo khi có kết quả.</span>`,
            'success', 8000
        );
        loadApprovalRequests();
    } catch (error) {
        showAdminToast(
            `<b>Không gửi được yêu cầu</b><br><span style="font-size:12px;">${escapeHtml(error.message)}</span>`,
            'error', 8000
        );
    }
}

function installContributorApprovalGuard() {
    if (_contributorGuardInstalled) return;
    _contributorGuardInstalled = true;
    document.addEventListener('click', event => {
        if (!isPanelContributor()) return;
        const button = event.target.closest('button, a.btn-admin');
        if (!button || button.classList.contains('admin-tab') || button.dataset.allowContributor === 'true') return;

        if (button.id === 'btnTermsAiRewrite' || /rewriteTerms/i.test(button.getAttribute('onclick') || '')) return;
        if (/testApiKey|testAiKey|testGeminiKey|refresh|reload|search|filter|export|copy|switchTab|openModal|closeModal/i.test(button.getAttribute('onclick') || '')) return;

        const label = (button.textContent || '').trim();
        if (/^(chi tiết|đóng|hủy|quay về|xem|sao chép|tìm|làm mới|chạy thử|test)/i.test(label)) return;

        const actionInfo = actionFromElement(button);
        const action = actionInfo.action || '';
        const isMutationAction = /^(save|delete|toggle|create|add|remove|update|ban|unban)/i.test(action);
        const isMutationLabel = /(lưu|xóa|khóa|mở khóa|cấp pro|hủy pro|tạo code|ban hành|save|delete)/i.test(label);

        if (!isMutationAction && !isMutationLabel) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        submitContributorRequest(actionInfo, label);
    }, true);
}

async function loadApprovalRequests() {
    if (!window.panelUser) return;
    try {
        const data = await adminV2('/api/v2/contributor/requests?limit=100');
        renderApprovalRequests(data.requests || []);
        return;
    } catch (error) {
        console.warn('Worker approval request list failed:', error);
    }
    if (_approvalUnsub) { try { _approvalUnsub(); } catch (e) {} }
    const title = document.getElementById('approvalPanelTitle');
    const hint = document.getElementById('approvalPanelHint');
    if (title) title.textContent = isPanelContributor() ? 'YÊU CẦU CỦA TÔI' : 'YÊU CẦU CTV CHỜ DUYỆT';
    if (hint) hint.textContent = isPanelContributor()
        ? 'Mọi thay đổi chỉ có hiệu lực khi Admin hoặc Super Admin duyệt.'
        : 'Duyệt sẽ áp dụng lại thao tác với dữ liệu CTV đã gửi và lưu audit log.';

    loadApprovalRequestsFromApi();
}

async function loadApprovalRequestsFromApi() {
    try {
        const data = await adminV2('/api/v2/contributor/requests');
        renderApprovalRequests(data.items || data.requests || []);
    } catch (error) {
        const list = document.getElementById('approvalRequestsList');
        if (list) list.textContent = 'Không thể tải yêu cầu: ' + error.message;
    }
}

function renderApprovalRequests(items) {
    const list = document.getElementById('approvalRequestsList');
    const badge = document.getElementById('approvalCountBadge');
    if (!list) return;
    const pending = items.filter(item => item.status === 'pending').length;
    if (badge) badge.textContent = pending ? `(${pending})` : '';
    if (!items.length) {
        list.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);">Chưa có yêu cầu nào.</div>';
        return;
    }
    list.innerHTML = items.map(item => {
        const status = escapeHtml(item.status || 'pending').toUpperCase();
        let created = 'Đang đồng bộ...';
        if (item.createdAt) {
            try {
                const d = asDate(item.createdAt);
                if (d && !isNaN(d.getTime())) created = d.toLocaleString('vi-VN');
            } catch (_) {}
        }
        const note = item.note || item.payload?.note || '';
        const sourceLabel = item.sourceLabel || item.payload?.sourceLabel || item.action || 'Thay đổi';
        const adminControls = isPanelAdmin() && item.status === 'pending'
            ? `<div style="display:flex;gap:8px;margin-top:10px;"><button class="btn-admin btn-admin-primary" onclick="approveContributorRequest('${item.id}')">✓ Duyệt & áp dụng</button><button class="btn-admin btn-admin-danger" onclick="rejectContributorRequest('${item.id}')">✕ Từ chối</button></div>`
            : '';
        return `<div data-request-id="${escapeHtml(item.id)}" style="padding:14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-primary);margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;gap:12px;"><b>${escapeHtml(sourceLabel)}</b><span class="role-badge role-${item.status === 'executed' ? 'contributor' : (item.status === 'approved' ? 'admin' : 'user')}">${status}</span></div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">${escapeHtml(item.requesterEmail || '')} · ${created}</div>
            ${note ? `<div style="font-size:12px;margin-top:8px;background:rgba(255,255,255,0.04);padding:6px 10px;border-radius:6px;border-left:3px solid var(--neon-blue);white-space:pre-wrap;"><b>Ghi chú:</b> ${escapeHtml(note)}</div>` : ''}
            ${item.reviewNote ? `<div style="font-size:12px;color:var(--text-muted);margin-top:8px;">Admin: ${escapeHtml(item.reviewNote)}</div>` : ''}
            ${adminControls}
        </div>`;
    }).join('');
}

async function approveContributorRequest(id) {
    if (!isPanelAdmin()) return;
    const listEl = document.getElementById('approvalRequestsList');
    const allItems = listEl ? listEl.querySelectorAll('[data-request-id]') : [];
    let requestInfo = '';
    allItems.forEach(item => { if (item.dataset.requestId === id) requestInfo = item.querySelector('b')?.textContent || ''; });
    const note = window.prompt(`Duyệt yêu cầu: ${requestInfo || id}\n\nGhi chú duyệt (không bắt buộc):`, '') ?? '';
    try {
        const result = await adminV2(`/api/v2/admin/change-requests/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'approved', reviewNote: note })
        });
        if (result.executionResult?.executed) {
            const msg = result.executionResult.message || 'Thao tác đã được áp dụng';
            showAdminToast(
                `<b>✅ Đã duyệt và thực thi</b><br><span style="font-size:12px;">${escapeHtml(msg)}</span>${result.executionResult.targetId ? `<br><span style="font-size:11px;opacity:0.7;">ID: ${escapeHtml(result.executionResult.targetId)}</span>` : ''}`,
                'success', 8000
            );
        } else if (result.executionResult?.reason) {
            showAdminToast(
                `<b>⚠️ Đã duyệt nhưng chưa tự động áp dụng</b><br><span style="font-size:12px;">${escapeHtml(result.executionResult.reason)}</span>`,
                'warning', 10000
            );
        } else {
            showAdminToast('<b>✅ Đã duyệt yêu cầu!</b><br><span style="font-size:12px;">CTV sẽ nhận thông báo kết quả.</span>', 'success', 6000);
        }
        loadApprovalRequestsFromApi();
        window.loadDashboard?.();
    } catch (error) {
        showAdminToast(`<b>Lỗi khi duyệt yêu cầu</b><br><span style="font-size:12px;">${escapeHtml(error.message)}</span>`, 'error', 8000);
    }
}

async function rejectContributorRequest(id) {
    const note = window.prompt('Lý do từ chối (CTV sẽ nhận thông báo):', '') ?? null;
    if (note === null) return;
    try {
        await adminV2(`/api/v2/admin/change-requests/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'rejected', reviewNote: note.trim() })
        });
        showAdminToast(
            `<b>Đã từ chối yêu cầu</b>${note.trim() ? `<br><span style="font-size:12px;">Lý do: ${escapeHtml(note.trim())}</span>` : ''}<br><span style="font-size:11px;opacity:0.7;">CTV sẽ nhận thông báo từ chối.</span>`,
            'warning', 6000
        );
        loadApprovalRequestsFromApi();
    } catch (e) {
        showAdminToast(`<b>Lỗi từ chối</b><br><span style="font-size:12px;">${escapeHtml(e.message)}</span>`, 'error', 6000);
    }
}

window.capturePanelState = capturePanelState;
window.restorePanelState = restorePanelState;
window.actionFromElement = actionFromElement;
window.submitContributorRequest = submitContributorRequest;
window.installContributorApprovalGuard = installContributorApprovalGuard;
window.loadApprovalRequests = loadApprovalRequests;
window.loadApprovalRequestsFromApi = loadApprovalRequestsFromApi;
window.renderApprovalRequests = renderApprovalRequests;
window.approveContributorRequest = approveContributorRequest;
window.rejectContributorRequest = rejectContributorRequest;

