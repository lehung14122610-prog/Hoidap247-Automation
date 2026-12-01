/**
 * Bridge capability accessor for Admin AI modules.
 * Resolves window.AdminLegacy dynamically to prevent load-order crashes.
 */

export function getLegacy() {
    if (typeof window !== 'undefined' && window.AdminLegacy) {
        return window.AdminLegacy;
    }
    // Fallback safe stubs before AdminLegacy is ready
    return {
        request: async () => { throw new Error('AdminLegacy bridge chưa sẵn sàng. Hãy đợi phiên quản trị đăng nhập xong.'); },
        requestRaw: async () => { throw new Error('AdminLegacy bridge chưa sẵn sàng. Hãy đợi phiên quản trị đăng nhập xong.'); },
        getBackendUrl: () => 'https://hoidap-backend.lehung14122610.workers.dev',
        isAdmin: () => false,
        isSuperAdmin: () => false,
        isContributor: () => false,
        toast: (msg, type) => console.log(`[Toast ${type || 'info'}]: ${msg}`),
        escapeHtml: (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'),
        submitChangeRequest: async () => { throw new Error('Yêu cầu Contributor chưa thể gửi khi chưa đăng nhập.'); },
        isAuthenticated: false
    };
}

export const adminV2 = (path, options) => getLegacy().request(path, options);
export const adminV2Raw = (path, options) => getLegacy().requestRaw(path, options);
export const getAdminBackendUrl = () => getLegacy().getBackendUrl();
export const isPanelAdmin = () => getLegacy().isAdmin();
export const isPanelSuperAdmin = () => Boolean(getLegacy().isSuperAdmin?.());
export const isPanelContributor = () => getLegacy().isContributor();
export const showAdminToast = (message, type, duration) => getLegacy().toast(message, type, duration);
export const escapeHtml = (str) => getLegacy().escapeHtml(str);
export const submitContributorRequest = (actionInfo, sourceLabel) => getLegacy().submitChangeRequest(actionInfo, sourceLabel);

