import { adminV2 } from './bridge.mjs';

const editor = 'http://127.0.0.1:4173/';
const endpoint = '/api/v2/admin/geometry/validate';
const sample = { version: 1, mode: 'measured', template: { kind: 'square', side: 4 } };

function summaryText(result) {
    const families = { geometry: 'Hình phẳng', graph: 'Đồ thị', space: 'Không gian' };
    const modes = { measured: 'theo số đo', illustration: 'minh họa' };
    const fields = ['points', 'checks', 'marks', 'warnings', 'assumptions'];
    // Accept exactly the non-executable summary produced by the manual route.
    // Object.hasOwn alone would coerce ["geometry"] to a valid property key.
    if (result?.ok !== true || result.version !== 1 ||
        typeof result.family !== 'string' || !Object.hasOwn(families, result.family) ||
        typeof result.mode !== 'string' || !Object.hasOwn(modes, result.mode) ||
        !Array.isArray(result.frame) || result.frame.length !== 2 ||
        result.frame[0] !== 900 || result.frame[1] !== 600 ||
        Object.keys(result).length !== fields.length + 5 ||
        !fields.every(k => Number.isSafeInteger(result[k]) && result[k] >= 0)) {
        throw Error('Bản kiểm tra không hợp lệ.');
    }
    return families[result.family] + ' · ' + modes[result.mode] + ' · ' + result.points +
        ' điểm · ' + result.checks + ' điều kiện · ' + result.marks + ' ký hiệu · ' +
        result.assumptions + ' giả định · ' + result.warnings + ' cảnh báo. Kiểm tra lại hình trong GeoLab trước khi xuất.';
}

function issue(error) {
    if (error?.status === 401 || error?.status === 403) return 'Phiên làm việc hoặc quyền kiểm tra không hợp lệ.';
    if (error?.status === 408) return 'Hết thời gian nhận dữ liệu. Hãy thử lại.';
    if (error?.status === 413) return 'JSON dài quá 40.000 ký tự.';
    if (error?.status === 400) return 'JSON sai cấu trúc, trùng khóa hoặc chứa trường ngoài schema GeoLab.';
    if (error?.status === 429) return 'Đã đạt giới hạn kiểm tra. Vui lòng chờ một phút hoặc dùng trình biên tập cục bộ.';
    if (error?.status === 422) return 'Hãy kiểm tra dữ kiện, giả định và phép dựng trong GeoLab.';
    return 'Không kiểm tra được trên máy chủ. Bạn vẫn có thể dùng trình biên tập cục bộ.';
}

// Only replace the previous manual sandbox. If the surrounding settings page
// changes, leave it intact. No session, diagram or URL parameter goes to localhost.
export function mountManualGeoLab() {
    const box = document.getElementById('geoConfigSaveStatus')?.previousElementSibling;
    const signedIn = () => window.AdminLegacy?.isAuthenticated === true;
    if (!box || box.dataset.geolabMounted || !signedIn()) return false;
    const legacy = ['geoSandboxRunBtn', 'geoSandboxLocalBtn', 'geoSandboxQuestionInput', 'geoSandboxPreviewImg'];
    if (!legacy.every(id => box.contains(document.getElementById(id)))) return false;

    function element(tag, text, attrs = {}) {
        const node = document.createElement(tag);
        node.textContent = text;
        for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
        return node;
    }
    const panel = element('section', '', { 'aria-labelledby': 'geoManualTitle' });
    Object.assign(panel.style, { display: 'grid', gap: '12px', color: '#e2e8f0', minWidth: '0' });
    const title = element('h3', 'GeoLab v2 · Dựng hình thủ công', { id: 'geoManualTitle' });
    const open = element('a', 'Mở GeoLab cục bộ ↗', {
        id: 'geoManualOpen', class: 'btn-admin btn-admin-primary', href: editor,
        target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer',
    });
    open.style.justifySelf = 'start';
    const instruction = element('p', 'Gói thử nội bộ mở bằng Start-GeoLab.cmd. Bản nháp chạy ngoại tuyến. Chỉ bật GeoGebra nếu đã có quyền. Xem trước và duyệt hình trước khi tải PNG hoặc GGB.');
    const label = element('label', 'Kiểm tra JSON với máy chủ quản trị (tùy chọn)', { for: 'geoManualSource' });
    const source = element('textarea', '', {
        id: 'geoManualSource', rows: '8', autocomplete: 'off', spellcheck: 'false',
        'aria-describedby': 'geoManualNotice geoManualResult',
    });
    source.value = JSON.stringify(sample, null, 2);
    Object.assign(source.style, {
        width: '100%', boxSizing: 'border-box', padding: '12px', resize: 'vertical',
        font: '14px/1.5 monospace', background: '#0b1424', border: '1px solid #64748b',
        color: '#f1f5f9', borderRadius: '8px',
    });
    const notice = element('p', 'Chỉ nút Kiểm tra mới gửi JSON này đến máy chủ. Sau khi hợp lệ, tải JSON và dùng Mở JSON trong GeoLab. Không đưa thông tin cá nhân hoặc khóa vào đây. Lưu bản riêng trước khi đổi phiên. Xác thực lại hoặc mất quyền sẽ xóa bản nhập ở đây.', { id: 'geoManualNotice' });
    const actions = element('div', '');
    Object.assign(actions.style, { display: 'flex', flexWrap: 'wrap', gap: '10px' });
    const check = element('button', 'Kiểm tra JSON', { id: 'geoManualCheck', type: 'button', class: 'btn-admin btn-admin-primary' });
    const download = element('button', 'Tải JSON đã kiểm tra', { id: 'geoManualDownload', type: 'button', class: 'btn-admin' });
    const result = element('p', 'Mẫu hình vuông cạnh 4. Bạn có thể thay bằng JSON của mình.', {
        id: 'geoManualResult', role: 'status', 'aria-live': 'polite',
    });
    actions.append(check, download);
    panel.append(title, instruction, open, label, source, notice, actions, result);

    let active = null, verified = null;
    download.disabled = true;
    function invalidate() {
        active?.abort();
        active = verified = null;
        check.disabled = false;
        download.disabled = true;
        result.textContent = 'Dữ liệu mới chưa được kiểm tra.';
    }
    // A true authentication flag before and after an asynchronous call does
    // not establish continuity. Even a bridge that ignores AbortSignal must
    // not restore a previous session's approval after the next login event.
    let bridge = window.AdminLegacy;
    function forget(message = 'Vui lòng đăng nhập lại.') {
        invalidate();
        source.value = JSON.stringify(sample, null, 2);
        result.textContent = message;
    }
    function currentSession() {
        if (signedIn() && window.AdminLegacy === bridge && panel.isConnected) return true;
        forget();
        return false;
    }
    window.addEventListener('admin:authenticated', () => {
        // Even an identical bridge object can now represent a different user.
        // No stable session ID is exposed. Rearm the existing controls with
        // public sample data on every auth boundary, without sending a request.
        bridge = window.AdminLegacy;
        forget('Đã xác thực lại. Hãy nhập và kiểm tra lại JSON.');
    });
    window.addEventListener('admin:logout', () => forget());
    window.addEventListener('pagehide', () => forget('Hãy kiểm tra lại JSON sau khi trở về trang.'));
    window.addEventListener('focus', currentSession);
    source.addEventListener('input', invalidate);
    check.addEventListener('click', async () => {
        invalidate();
        const raw = source.value;
        if (!currentSession()) return;
        if (raw.length > 40000 || !raw.trimStart().startsWith('{')) {
            result.textContent = 'Cần một đối tượng JSON dài tối đa 40.000 ký tự.';
            return;
        }
        const job = active = new AbortController();
        const timeout = setTimeout(() => {
            if (active !== job) return;
            invalidate();
            result.textContent = 'Hết thời gian kiểm tra. Hãy thử lại.';
        }, 15000);
        check.disabled = true;
        result.textContent = 'Đang kiểm tra…';
        try {
            // Preserve the original text so duplicate fields cannot disappear.
            const summary = await adminV2(endpoint, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw, signal: job.signal,
            });
            if (job !== active || source.value !== raw) return;
            if (!currentSession()) return;
            result.textContent = summaryText(summary);
            verified = raw;
            download.disabled = false;
        } catch (error) {
            if (job !== active || !currentSession()) return;
            if (error?.status === 401 || error?.status === 403 || error?.code === 'PROFILE_CHANGED') {
                forget(issue(error) + ' Đã đặt lại bản nhập để bảo vệ dữ liệu phiên cũ.');
            } else result.textContent = issue(error);
        } finally {
            clearTimeout(timeout);
            if (active === job) {
                active = null;
                check.disabled = false;
            }
        }
    });
    download.addEventListener('click', () => {
        if (!currentSession()) return;
        if (verified === null || source.value !== verified) return invalidate();
        const url = URL.createObjectURL(new Blob([verified], { type: 'application/json' }));
        const link = element('a', '', { href: url, download: 'geolab.json' });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    box.replaceChildren(panel);
    box.dataset.geolabMounted = 'v2';
    return true;
}
