/**
 * Router: BẢNG route duy nhất. Mức xác thực nằm trong bảng; handler không tự kiểm tra quyền.
 *
 *   auth: 'public' | 'optional' (đăng nhập tuỳ chọn) | 'user' | 'contributor' | 'admin' | 'superadmin' | 'hmac' (handler tự xác minh chữ ký)
 *
 * Handler nhận { request, env, ctx, url, params, user } và trả về:
 *   - Response            → trả nguyên;
 *   - reply(body, status) → JSON với mã trạng thái;
 *   - object thường       → JSON 200.
 * Route cụ thể (ít tham số `:x` hơn) luôn được khớp trước route `:id`.
 */
import { HttpError, configureHttp, jsonResponse, preflight, Reply } from './lib/http.js';
import { authenticate, requireLevel } from './auth-service.js';
import { flushMetrics } from './metrics-coordinator.js';
import { validateManualGeometry } from './lib/geolab-manual.js';
import { manualPath, protectManualRequest, reserveManualValidation } from './lib/geolab-policy.js';
import { handleAiLabRun, handleDrawGeometry, handleSolve } from './ai-gateway.js';
import { downloadRelease, latestReleaseInfo } from './lib/release-service.js';
import * as user from './user-service.js';
import * as admin from './admin-service.js';
import * as blog from './blog-service.js';

const routes = [];

/** Đăng ký route. `methods`: chuỗi hoặc mảng. `deprecated`: alias tương thích cho client đã phát hành. */
function route(methods, pattern, auth, handler, { deprecated = false } = {}) {
    const segments = pattern.split('/').filter(Boolean);
    routes.push({
        methods: [].concat(methods), pattern, auth, handler, deprecated, segments,
        paramCount: segments.filter(segment => segment.startsWith(':')).length
    });
}

// --------------------------------------------------------------------------- Hệ thống & phát hành (công khai)
route('GET', '/api/v2/health', 'public', user.health);
route('GET', '/api/v2/releases/latest', 'public', ({ env, url }) => latestReleaseInfo(env, url.origin));
route(['GET', 'HEAD'], '/api/v2/releases/download', 'public', ({ request, env, url }) =>
    downloadRelease(request, env, { version: url.searchParams.get('version'), file: url.searchParams.get('file') }));
route('GET', '/api/v2/feedback/recent', 'public', user.recentFeedback);
route('GET', '/api/v2/config/extension', 'optional', user.configExtension);
route('GET', '/api/v2/events', 'public', admin.streamEvents); // xác thực bằng vé (ticket) ngắn hạn
route('GET', '/api/v2/ai/models', 'contributor', user.listStaffModels);
route('POST', manualPath, 'contributor', async ({ request, user }) => {
    const budget = reserveManualValidation(user?.identity?.uid);
    if (budget.status === 403) throw new HttpError(403, 'Thiếu định danh tài khoản.');
    if (budget.status === 429) return new Reply({
        ok: false, code: 'RATE_LIMIT', error: 'Đã đạt giới hạn kiểm tra. Vui lòng thử lại sau.'
    }, 429, { 'Retry-After': String(budget.retry) });
    const { status, body } = await validateManualGeometry(request);
    return new Reply(body, status, { 'Cache-Control': 'no-store' });
});
route('POST', '/api/v2/internal/firestore-event', 'hmac', admin.firestoreEvent);

// --------------------------------------------------------------------------- Người dùng
route('GET', '/api/v2/me', 'user', user.getMe);
route('POST', '/api/v2/me/bootstrap', 'user', user.bootstrap);
route('GET', '/api/v2/me/usage', 'user', user.getUsageRoute);
route('POST', '/api/v2/ai/solve', 'user', ({ request, env, ctx, user: current }) => handleSolve(request, env, ctx, current));
route('POST', '/api/v2/ai/draw-geometry', 'user', ({ request, env, ctx, user: current }) => handleDrawGeometry(request, env, ctx, current));
route('POST', '/api/v2/pro/redeem', 'user', user.redeemProCode);
route('POST', '/api/v2/referral/claim', 'user', user.claimReferral);
route('POST', '/api/v2/feedback', 'user', user.postFeedback);
route('POST', '/api/v2/bug-reports', 'user', user.createBugReport);
route('GET', '/api/v2/bug-reports/mine', 'user', user.listMyBugReports);
route('GET', '/api/v2/bug-reports/:id', 'user', user.getBugReportDetail);
route('POST', '/api/v2/hoidap-bugs', 'user', user.createHoidapBugReport);
route('GET', '/api/v2/hoidap-bugs/mine', 'user', user.listMyHoidapBugReports);
route('GET', '/api/v2/hoidap-bugs/:id', 'user', user.getHoidapBugReportDetail);
route('POST', '/api/v2/submissions', 'user', user.postSubmission);
route('GET', '/api/v2/votes/blacklist/:id', 'user', user.getBlacklist);
route('PUT', '/api/v2/votes/blacklist/:id', 'user', user.putBlacklist);
route('POST', '/api/v2/votes/record-usage', 'user', user.recordVoteUsage);
route('GET', '/api/v2/daily-questions/:id', 'user', user.getDailyQuestion);
route('POST', '/api/v2/daily-questions/candidates', 'user', user.submitDailyCandidate);

// --------------------------------------------------------------------------- Blog (Bài viết, Ảnh KV, Bình luận, AI Studio)
route('GET', '/api/v2/blog/media/:id', 'public', blog.serveBlogMedia);
route('POST', '/api/v2/blog/media', 'contributor', blog.uploadBlogMedia);
route('GET', '/api/v2/blog/ai/models', 'contributor', blog.getBlogAiModels);
route('POST', '/api/v2/blog/ai/assist', 'contributor', blog.assistBlogWithAi);
route('GET', '/api/v2/blog/posts', 'optional', blog.listBlogPosts);
route('GET', '/api/v2/blog/posts/:id', 'optional', blog.getBlogPost);
route('POST', '/api/v2/blog/posts', 'contributor', blog.createBlogPost);
route('PATCH', '/api/v2/blog/posts/:id', 'contributor', blog.updateBlogPost);
route('DELETE', '/api/v2/blog/posts/:id', 'contributor', blog.deleteBlogPost);
route('POST', '/api/v2/blog/posts/:id/view', 'public', blog.incrementBlogView);
route('POST', '/api/v2/blog/posts/:id/like', 'user', blog.toggleBlogLike);
route('GET', '/api/v2/blog/posts/:id/comments', 'optional', blog.listBlogComments);
route('POST', '/api/v2/blog/posts/:id/comments', 'user', blog.createBlogComment);
route('DELETE', '/api/v2/blog/comments/:id', 'user', blog.deleteBlogComment);
route('POST', '/api/v2/blog/comments/:id/like', 'user', blog.toggleCommentLike);

// --------------------------------------------------------------------------- Cộng tác viên
route('POST', '/api/v2/contributor/requests', 'contributor', user.createContributorRequest);
route('GET', '/api/v2/contributor/requests', 'contributor', user.listContributorRequests);
route('POST', '/api/v2/events/ticket', 'contributor', admin.createEventTicket);
route('POST', '/api/v2/admin/terms/rewrite', 'contributor', admin.rewriteTerms);
route('POST', '/api/v2/admin/router/test', 'contributor', admin.testAutoRouter);
route('POST', '/api/v2/admin/ai/labs/run', 'contributor', ({ request, env, ctx, user: current }) => handleAiLabRun(request, env, ctx, current));
route('GET', '/api/v2/admin/bug-reports', 'contributor', admin.listBugReports);
route('POST', '/api/v2/admin/bug-reports/:id/review', 'contributor', admin.reviewBugReport);

// --------------------------------------------------------------------------- Quản trị: đọc (CTV trở lên)
route('GET', '/api/v2/admin/summary', 'contributor', admin.summary);
route('GET', '/api/v2/admin/metrics', 'contributor', admin.metrics);
route('GET', '/api/v2/admin/config', 'contributor', admin.getAdminConfig);
route('GET', '/api/v2/admin/keys', 'contributor', admin.listKeys);
route('GET', '/api/v2/admin/users', 'contributor', admin.listCollection('users', 'createdAt'));
route('GET', '/api/v2/admin/pro-codes', 'contributor', admin.listCollection('proCodes', 'createdAt'));
route(['GET'], '/api/v2/admin/feedback', 'contributor', admin.listCollection('feedbacks', 'timestamp'));
route(['GET'], '/api/v2/admin/feedbacks', 'contributor', admin.listCollection('feedbacks', 'timestamp'));
route('GET', '/api/v2/admin/submissions', 'contributor', admin.listCollection('submissions', 'submittedAt'));
route('GET', '/api/v2/admin/blacklist', 'contributor', admin.listCollection('voteBlacklist', 'lastVotedAt'));
route('GET', '/api/v2/admin/daily-questions', 'contributor', admin.listDailyQuestions);
route('GET', '/api/v2/admin/daily-question-candidates', 'contributor', admin.listCandidates);
route('GET', '/api/v2/admin/ai-calls', 'contributor', admin.listAiCalls);
route('GET', '/api/v2/admin/ai-calls/:id', 'contributor', admin.getAiCallDetail);
route('GET', '/api/v2/admin/token-history', 'contributor', admin.listTokenHistory);

// --------------------------------------------------------------------------- Quản trị: ghi (Admin)
route('PATCH', '/api/v2/admin/config', 'admin', admin.patchConfig);
route('DELETE', '/api/v2/admin/ai-calls', 'admin', admin.clearAiCalls);
route('POST', '/api/v2/admin/cache/flush', 'admin', admin.flushCache);
route('POST', '/api/v2/admin/keys', 'admin', admin.addKey);
route('POST', '/api/v2/admin/keys/test-all', 'admin', admin.testAllKeys);
route('POST', '/api/v2/admin/keys/deduplicate', 'admin', admin.deduplicateKeys);
route('GET', '/api/v2/admin/keys/export', 'superadmin', admin.exportKeys);
route('GET', '/api/v2/admin/keys/:id/reveal', 'superadmin', admin.revealKey);
route('POST', '/api/v2/admin/keys/:id/test', 'admin', admin.testKey);
route('DELETE', '/api/v2/admin/keys/all', 'admin', admin.clearAllKeys);
route('DELETE', '/api/v2/admin/keys', 'admin', admin.removeKey); // ?id= (tương thích)
route('DELETE', '/api/v2/admin/keys/:id', 'admin', admin.removeKey);
route('PATCH', '/api/v2/admin/keys/:id', 'admin', admin.setKeyStatus);
route('POST', '/api/v2/admin/keys/:id/cooldown-reset', 'admin', admin.resetKeyCooldown);
route('POST', '/api/v2/admin/metrics/reset', 'admin', admin.resetMetrics);
route('POST', '/api/v2/admin/pro-codes', 'admin', admin.createProCode);
route('DELETE', '/api/v2/admin/pro-codes/:id', 'admin', admin.deleteDocument('proCodes', 'admin.pro-code.delete'));
route('PATCH', '/api/v2/admin/users/:id', 'admin', admin.patchUser);
route('DELETE', '/api/v2/admin/feedback/:id', 'admin', admin.deleteDocument('feedbacks', 'admin.feedback.delete'));
route('DELETE', '/api/v2/admin/bug-reports/:id', 'admin', admin.deleteBugReport);
route('GET', '/api/v2/admin/hoidap-bugs', 'admin', admin.listHoidapBugReports);
route('POST', '/api/v2/admin/hoidap-bugs/:id/review', 'admin', admin.reviewHoidapBugReport);
route('DELETE', '/api/v2/admin/hoidap-bugs/:id', 'admin', admin.deleteHoidapBugReport);
route('DELETE', '/api/v2/admin/submissions/purge', 'admin', admin.purgeSubmissions);
route('DELETE', '/api/v2/admin/submissions/:id', 'admin', admin.deleteDocument('submissions', 'admin.submission.delete'));
route('DELETE', '/api/v2/admin/blacklist/:id', 'admin', admin.deleteDocument('voteBlacklist', 'admin.blacklist.delete'));
route('PUT', '/api/v2/admin/daily-questions/:id', 'admin', admin.putDailyQuestion);
route('DELETE', '/api/v2/admin/daily-questions/:id', 'admin', admin.deleteDocument('daily_questions', 'admin.question.delete'));
route('POST', '/api/v2/admin/daily-question-candidates/:id/approve', 'admin', admin.approveCandidate);
route('POST', '/api/v2/admin/daily-question-candidates/:id/reject', 'admin', admin.rejectCandidate);
route('POST', '/api/v2/admin/daily-question-candidates/:id', 'admin', admin.approveCandidate); // tương thích: POST = duyệt
route('PATCH', '/api/v2/admin/change-requests/:id', 'admin', admin.reviewChangeRequest);
route('POST', '/api/v2/admin/release', 'admin', admin.publishRelease);
route(['PUT', 'POST'], '/api/v2/admin/releases/upload', 'admin', admin.uploadReleaseFile);

// --------------------------------------------------------------------------- Alias tương thích (extension/web đã phát hành)
// Gỡ khi `minimumExtensionVersion` được nâng và log `[deprecated]` về ~0.
route('GET', '/', 'public', user.health, { deprecated: true });
route('GET', '/api/health', 'public', user.health, { deprecated: true });
route('POST', '/api/solve', 'user', ({ request, env, ctx, user: current }) => handleSolve(request, env, ctx, current), { deprecated: true });
route('POST', '/api/draw-geometry', 'user', ({ request, env, ctx, user: current }) => handleDrawGeometry(request, env, ctx, current), { deprecated: true });
route('GET', '/api/user-status', 'user', user.getMe, { deprecated: true });
route('POST', '/api/pro/redeem', 'user', user.redeemProCode, { deprecated: true });
route('POST', '/api/referral/claim', 'user', user.claimReferral, { deprecated: true });
const legacyDownload = ({ request, env, url, params }) =>
    downloadRelease(request, env, { version: url.searchParams.get('version'), file: params.name || url.searchParams.get('file') });
route(['GET', 'HEAD'], '/api/extension/download', 'public', legacyDownload, { deprecated: true });
route(['GET', 'HEAD'], '/api/extension/latest.zip', 'public', legacyDownload, { deprecated: true });
route(['GET', 'HEAD'], '/extension.zip', 'public', legacyDownload, { deprecated: true });
route(['GET', 'HEAD'], '/api/extension/file/:name', 'public', legacyDownload, { deprecated: true });
route(['GET', 'POST'], '/api/admin/metrics', 'contributor', admin.metrics, { deprecated: true });
route('POST', '/api/admin/reset-key-cooldown', 'admin', admin.resetMetrics, { deprecated: true });
route('POST', '/api/admin/rewrite-terms', 'contributor', admin.rewriteTerms, { deprecated: true });
route('POST', '/api/extension/upload', 'admin', admin.uploadReleaseFile, { deprecated: true });
route('POST', '/api/admin/sync-secrets', 'admin', () => {
    throw new HttpError(410, 'Đã ngừng hỗ trợ đồng bộ API key dạng văn bản thuần. Hãy dùng /api/v2/admin/keys.');
}, { deprecated: true });
route('POST', '/api/internal/firestore-event', 'hmac', admin.firestoreEvent, { deprecated: true });

// Route cụ thể (ít tham số) khớp trước; sort ổn định giữ nguyên thứ tự khai báo khi bằng nhau.
routes.sort((a, b) => a.paramCount - b.paramCount);

// ---------------------------------------------------------------------------
// Khớp route
// ---------------------------------------------------------------------------

function safeDecode(value) {
    try { return decodeURIComponent(value); } catch { throw new HttpError(400, 'Đường dẫn không hợp lệ.'); }
}

/** Trả về { route, params } hoặc { allowed: [...] } nếu đúng đường dẫn nhưng sai method, hoặc null. */
export function matchRoute(method, pathname) {
    const parts = pathname.split('/').filter(Boolean);
    const allowed = new Set();
    for (const candidate of routes) {
        if (candidate.segments.length !== parts.length) continue;
        const params = {};
        let ok = true;
        for (let i = 0; i < parts.length; i++) {
            const expected = candidate.segments[i];
            if (expected.startsWith(':')) params[expected.slice(1)] = safeDecode(parts[i]);
            else if (expected !== parts[i]) { ok = false; break; }
        }
        if (!ok) continue;
        if (candidate.methods.includes(method)) return { route: candidate, params };
        candidate.methods.forEach(item => allowed.add(item));
    }
    return allowed.size ? { allowed: [...allowed] } : null;
}

// ---------------------------------------------------------------------------
// Xử lý request
// ---------------------------------------------------------------------------

function unavailable(request, error) {
    console.error('Privileged data API unavailable:', error);
    const message = String(error?.message || '');
    const code = /PERMISSION_DENIED|permission denied|insufficient permissions/i.test(message) ? 'SERVER_DATA_PERMISSION_DENIED'
        : /token exchange|invalid_grant|invalid JSON|missing required fields|Invalid key|private key/i.test(message) ? 'SERVER_DATA_CREDENTIAL_INVALID'
            : 'SERVER_DATA_UNAVAILABLE';
    return jsonResponse(request, { error: 'Dịch vụ dữ liệu bảo mật chưa sẵn sàng. Quản trị viên cần cấu hình service account Worker.', code }, 503);
}

function toResponse(request, result, matched) {
    let response;
    if (result instanceof Response) response = result;
    else if (result instanceof Reply) response = jsonResponse(request, result.body, result.status, result.headers);
    else response = jsonResponse(request, result ?? { ok: true });
    if (matched.route.deprecated) {
        response = new Response(response.body, response);
        response.headers.set('Deprecation', 'true');
    }
    return response;
}

export async function handle(request, env, ctx) {
    configureHttp(env);
    const url = new URL(request.url);
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    // Match the same empty path segments as matchRoute, including preflight.
    if (pathname.replace(/\/+/g, '/') === manualPath) {
        return protectManualRequest(request, url, env, () => dispatch(request, env, ctx, url, pathname));
    }
    return dispatch(request, env, ctx, url, pathname);
}

async function dispatch(request, env, ctx, url, pathname) {
    if (request.method === 'OPTIONS') return preflight(request);
    try {
        const matched = matchRoute(request.method, pathname);
        if (!matched) throw new HttpError(404, 'Endpoint không tồn tại.');
        if (matched.allowed) throw new HttpError(405, 'Phương thức không được hỗ trợ.', { allowed: matched.allowed });

        const { route: current, params } = matched;
        if (current.deprecated) console.log(`[deprecated] ${request.method} ${pathname}`);

        let identity = null;
        if (['user', 'contributor', 'admin', 'superadmin'].includes(current.auth)) identity = await requireLevel(request, env, current.auth);
        else if (current.auth === 'optional' && request.headers.get('Authorization')) identity = await authenticate(request, env).catch(() => null);

        const result = await current.handler({ request, env, ctx, url, params, user: identity });
        return toResponse(request, result, matched);
    } catch (error) {
        if (error instanceof HttpError || (error && typeof error.status === 'number' && error.message)) {
            return jsonResponse(request, { error: error.message, ...(error.extra || {}) }, error.status);
        }
        if (/FIREBASE_SERVICE_ACCOUNT_JSON|Service account|Firestore request failed|token exchange/i.test(String(error?.message || ''))) return unavailable(request, error);
        console.error('Unhandled router error:', error);
        // Không trả message/stack ra ngoài.
        return jsonResponse(request, { error: 'Không thể xử lý yêu cầu an toàn lúc này.' }, 500);
    }
}

/** Cron mỗi phút: ghi gộp metrics lên Firestore (chỉ khi có thay đổi). Lỗi được thử lại ở phút sau. */
export function scheduled(_controller, env, ctx) {
    configureHttp(env);
    ctx.waitUntil(flushMetrics(env).catch(error => console.error('Metrics aggregate flush failed', error)));
}

export const routeTable = routes.map(({ methods, pattern, auth, deprecated }) => ({ methods, pattern, auth, deprecated }));
