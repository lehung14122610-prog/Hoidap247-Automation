import test from 'node:test';
import assert from 'node:assert/strict';

import { matchRoute } from '../src/router.js';
import { isBlogChatBanned, normalizeProfile } from '../src/auth-service.js';
import { buildFailoverChain, resolveThinkingLevel } from '../src/lib/models.js';
import { buildGeminiBody } from '../src/ai-gateway.js';
import {
    canDeleteComment,
    canEditPost,
    estimateReadingTime,
    sanitizeBlogHtml,
    slugifyBlogTitle
} from '../src/blog-service.js';

test('slugifyBlogTitle xử lý đúng tiếng Việt có dấu và ký tự đặc biệt', () => {
    assert.equal(slugifyBlogTitle('Hướng dẫn dùng AI Studio v2.0 — Cực đỉnh!'), 'huong-dan-dung-ai-studio-v2-0-cuc-dinh');
    assert.equal(slugifyBlogTitle('Đánh giá điểm danh tự động & đổi mới'), 'danh-gia-diem-danh-tu-dong-doi-moi');
    assert.equal(slugifyBlogTitle('   ***   '), 'bai-viet');
});

test('estimateReadingTime tính tối thiểu 1 phút và tăng theo số từ', () => {
    assert.equal(estimateReadingTime('<p>Xin chào</p>'), 1);
    const words500 = Array.from({ length: 500 }, (_, i) => `từ${i}`).join(' ');
    assert.equal(estimateReadingTime(`<p>${words500}</p>`), 3);
});

test('sanitizeBlogHtml chặn XSS nhưng giữ ảnh, callout, code block và checklist', () => {
    const dirty = `
        <h2>Tiêu đề</h2>
        <script>alert(1)</script>
        <iframe src="https://evil.example"></iframe>
        <p onclick="steal()">Nội dung <a href="javascript:alert(2)">link xấu</a> <a href="https://example.com">link tốt</a></p>
        <figure class="blog-figure"><img src="/api/v2/blog/media/bm_123456" onerror="alert(3)" style="width: 50%; background-image: url(evil)"><figcaption>Ảnh</figcaption></figure>
        <div class="blog-callout is-tip"><b>Mẹo:</b> OK</div>
        <ul class="blog-checklist"><li data-checked="true">Xong</li></ul>
    `;
    const clean = sanitizeBlogHtml(dirty);
    assert.equal(clean.includes('<script'), false);
    assert.equal(clean.includes('<iframe'), false);
    assert.equal(clean.includes('onclick'), false);
    assert.equal(clean.includes('onerror'), false);
    assert.equal(clean.includes('javascript:'), false);
    assert.equal(clean.includes('url(evil)'), false);
    assert.equal(clean.includes('/api/v2/blog/media/bm_123456'), true);
    assert.equal(clean.includes('class="blog-callout is-tip"'), true);
    assert.equal(clean.includes('data-checked="true"'), true);
    assert.equal(clean.includes('rel="noopener noreferrer"'), true);
});

test('isBlogChatBanned kiểm tra chính xác cấm vĩnh viễn và có thời hạn', () => {
    const now = new Date('2026-11-24T12:00:00Z');
    assert.equal(isBlogChatBanned(normalizeProfile({}), now), false);
    assert.equal(isBlogChatBanned(normalizeProfile({ blogChatBanned: true }), now), true);
    assert.equal(isBlogChatBanned(normalizeProfile({ blogChatBanned: true, blogChatBanUntil: '2026-11-25T12:00:00Z' }), now), true);
    assert.equal(isBlogChatBanned(normalizeProfile({ blogChatBanned: true, blogChatBanUntil: '2026-11-23T12:00:00Z' }), now), false);
});

test('canDeleteComment & canEditPost áp dụng đúng RBAC cho Admin, CTV và User', () => {
    const superAdmin = { identity: { uid: 'sa1' }, roles: { isSuperAdmin: true, isAdmin: true, isContributor: false } };
    const admin = { identity: { uid: 'ad1' }, roles: { isSuperAdmin: false, isAdmin: true, isContributor: false } };
    const ctv = { identity: { uid: 'ctv1' }, roles: { isSuperAdmin: false, isAdmin: false, isContributor: true } };
    const user1 = { identity: { uid: 'u1' }, roles: { isSuperAdmin: false, isAdmin: false, isContributor: false } };
    const user2 = { identity: { uid: 'u2' }, roles: { isSuperAdmin: false, isAdmin: false, isContributor: false } };

    const cmtByUser1 = { id: 'c1', uid: 'u1' };
    assert.equal(canDeleteComment(superAdmin, cmtByUser1), true);
    assert.equal(canDeleteComment(admin, cmtByUser1), true);
    assert.equal(canDeleteComment(user1, cmtByUser1), true);
    assert.equal(canDeleteComment(user2, cmtByUser1), false);
    assert.equal(canDeleteComment(ctv, cmtByUser1), false);

    const postByCtv = { id: 'p1', authorUid: 'ctv1' };
    assert.equal(canEditPost(admin, postByCtv), true);
    assert.equal(canEditPost(ctv, postByCtv), true);
    assert.equal(canEditPost(ctv, { id: 'p2', authorUid: 'ad1' }), false);
    assert.equal(canEditPost(user1, postByCtv), false);
});

test('router khớp đầy đủ các endpoints /api/v2/blog/*', () => {
    assert.equal(matchRoute('GET', '/api/v2/blog/media/bm_123').route.auth, 'public');
    assert.equal(matchRoute('POST', '/api/v2/blog/media').route.auth, 'contributor');
    assert.equal(matchRoute('GET', '/api/v2/blog/ai/models').route.auth, 'contributor');
    assert.equal(matchRoute('POST', '/api/v2/blog/ai/assist').route.auth, 'contributor');
    assert.equal(matchRoute('GET', '/api/v2/blog/posts').route.auth, 'optional');
    assert.equal(matchRoute('GET', '/api/v2/blog/posts/my-slug').route.auth, 'optional');
    assert.equal(matchRoute('POST', '/api/v2/blog/posts').route.auth, 'contributor');
    assert.equal(matchRoute('PATCH', '/api/v2/blog/posts/p1').route.auth, 'contributor');
    assert.equal(matchRoute('DELETE', '/api/v2/blog/posts/p1').route.auth, 'contributor');
    assert.equal(matchRoute('POST', '/api/v2/blog/posts/p1/view').route.auth, 'public');
    assert.equal(matchRoute('POST', '/api/v2/blog/posts/p1/like').route.auth, 'user');
    assert.equal(matchRoute('GET', '/api/v2/blog/posts/p1/comments').route.auth, 'optional');
    assert.equal(matchRoute('POST', '/api/v2/blog/posts/p1/comments').route.auth, 'user');
    assert.equal(matchRoute('DELETE', '/api/v2/blog/comments/c1').route.auth, 'user');
    assert.equal(matchRoute('POST', '/api/v2/blog/comments/c1/like').route.auth, 'user');
});

test('Gemma 4 fallback và buildGeminiBody tự chuẩn hóa thinkingLevel (không truyền low)', () => {
    assert.equal(resolveThinkingLevel('low', 'gemma-4-31b-it'), 'minimal');
    const chain = buildFailoverChain('gemini-3.8-flash', 'gemma-4-31b-it', {
        fallback: 'gemma-4-31b-it',
        fallbackThinking: 'low',
        fallbackSecondary: 'gemini-3.5-flash-lite'
    }, 'medium', 'low');
    const gemmaStep = chain.find(c => c.model === 'gemma-4-31b-it');
    assert.ok(gemmaStep);
    assert.equal(gemmaStep.thinkingLevel, 'minimal');

    const body = buildGeminiBody({
        model: 'gemma-4-31b-it',
        thinkingLevel: 'low',
        userPrompt: 'test'
    });
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
});
