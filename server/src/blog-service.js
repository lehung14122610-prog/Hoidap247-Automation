/**
 * Nghiệp vụ Blog: bài viết (Admin/CTV đăng, ảnh không giới hạn qua KV),
 * AI Studio hỗ trợ biên tập bài viết, lượt xem, tim bài viết, bình luận, trả lời, thích & cấm chat.
 */
import { firestore, listPage } from './lib/db.js';
import { firestoreDocumentToObject, toFirestoreFields } from './lib/firestore-codec.js';
import { fieldFilter, isConflict } from './lib/firestore-service.js';
import { HttpError, docPath, getCorsHeaders, readJson, reply, safeText } from './lib/http.js';
import { getConfig, getModelLimits } from './lib/config-service.js';
import { DEPLOY_MODELS, INTELLAVUS_MODELS, getAnyModelSpec, getModelDisplayMeta, getSupportedThinkingLevels, isSafeModelName, resolveThinkingLevel } from './lib/models.js';
import { isBlogChatBanned } from './auth-service.js';
import { generateText } from './ai-gateway.js';

const MAX_MEDIA_BYTES = 8 * 1024 * 1024; // 8MB mỗi ảnh đơn (không giới hạn số lượng ảnh)
const ALLOWED_IMAGE_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/avif'
]);
const MEDIA_ID_RE = /^bm_[A-Za-z0-9_-]{6,80}$/;
const POST_ID_RE = /^[A-Za-z0-9_-]{3,120}$/;
const COMMENT_ID_RE = /^[A-Za-z0-9_-]{3,120}$/;
const BLOG_CATEGORIES = new Set(['general', 'guide', 'update', 'tips', 'ai', 'showcase']);

// ---------------------------------------------------------------------------
// Hàm thuần (export cho unit tests)
// ---------------------------------------------------------------------------

/** Chuyển tiêu đề tiếng Việt sang slug ASCII an toàn. */
export function slugifyBlogTitle(title) {
    const raw = String(title || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80)
        .replace(/-+$/g, '');
    return raw || 'bai-viet';
}

/** Ước tính thời gian đọc (phút) từ HTML. */
export function estimateReadingTime(html) {
    const text = String(html || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return 1;
    const words = text.split(' ').filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 220));
}

const ALLOWED_CSS_PROPS = new Set([
    'color', 'background-color', 'background', 'text-align', 'font-size', 'font-weight',
    'font-style', 'text-decoration', 'width', 'max-width', 'height', 'margin', 'padding',
    'border', 'border-radius'
]);

function sanitizeStyleValue(styleText) {
    if (!styleText) return '';
    const kept = [];
    for (const part of String(styleText).split(';')) {
        const idx = part.indexOf(':');
        if (idx <= 0) continue;
        const prop = part.slice(0, idx).trim().toLowerCase();
        const val = part.slice(idx + 1).trim();
        if (!ALLOWED_CSS_PROPS.has(prop)) continue;
        if (!val || /expression|javascript:|vbscript:|url\s*\(/i.test(val)) continue;
        kept.push(`${prop}: ${val.slice(0, 120)}`);
    }
    return kept.join('; ');
}

function isSafeMediaOrLinkUrl(url, isImage = false) {
    const u = String(url || '').trim();
    if (!u) return false;
    if (/^(?:javascript|vbscript|file):/i.test(u)) return false;
    if (/^data:/i.test(u)) {
        return isImage && /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(u);
    }
    if (u.startsWith('/api/v2/blog/media/') || (!isImage && u.startsWith('#'))) return true;
    return /^https?:\/\//i.test(u);
}

/** Làm sạch HTML bài viết Blog chống XSS, giữ nguyên bố cục, ảnh, code block, bảng và callout. */
export function sanitizeBlogHtml(rawHtml) {
    let html = String(rawHtml || '');
    if (!html) return '';

    // 1. Gỡ bỏ hoàn toàn các thẻ nguy hiểm kèm nội dung bên trong
    html = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
        .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
        .replace(/<embed\b[^>]*\/?>/gi, '')
        .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
        .replace(/<\/?(?:form|input|textarea|button|select|option|meta|link|base|noscript|template)\b[^>]*>/gi, '');

    // 2. Xử lý các thẻ còn lại: gỡ event handler on*, kiểm tra href/src và lọc style
    html = html.replace(/<([a-zA-Z0-9-]+)([^>]*)>/g, (full, tagName, rawAttrs) => {
        const tag = tagName.toLowerCase();
        if (!rawAttrs || !rawAttrs.trim()) return `<${tag}>`;

        const isSelfClosing = /\/\s*$/.test(rawAttrs);
        const attrSource = isSelfClosing ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs;
        const attrs = [];
        const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let match;
        while ((match = attrRe.exec(attrSource)) !== null) {
            const name = match[1].toLowerCase();
            const val = match[2] ?? match[3] ?? match[4] ?? '';

            if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xmlns') continue;

            if (name === 'href') {
                if (!isSafeMediaOrLinkUrl(val, false)) continue;
                attrs.push(`href="${val.replace(/"/g, '&quot;')}"`);
                if (/^https?:\/\//i.test(val)) {
                    attrs.push('target="_blank"', 'rel="noopener noreferrer"');
                }
                continue;
            }
            if (name === 'src') {
                if (!isSafeMediaOrLinkUrl(val, true)) continue;
                attrs.push(`src="${val.replace(/"/g, '&quot;')}"`);
                continue;
            }
            if (name === 'target' || name === 'rel') continue;
            if (name === 'style') {
                const safeStyle = sanitizeStyleValue(val);
                if (safeStyle) attrs.push(`style="${safeStyle.replace(/"/g, '&quot;')}"`);
                continue;
            }
            if (['class', 'id', 'alt', 'title', 'colspan', 'rowspan', 'align', 'loading', 'open', 'type', 'checked', 'disabled', 'data-lang', 'data-align', 'data-size', 'data-checked'].includes(name)) {
                if (val === '' && ['open', 'checked', 'disabled'].includes(name)) attrs.push(name);
                else attrs.push(`${name}="${String(val).replace(/"/g, '&quot;')}"`);
            }
        }
        const uniqueAttrs = [...new Set(attrs)];
        return `<${tag}${uniqueAttrs.length ? ' ' + uniqueAttrs.join(' ') : ''}${isSelfClosing ? ' /' : ''}>`;
    });

    return html.trim();
}

/** Admin / SuperAdmin xóa được bình luận của tất cả mọi người; User chỉ xóa được bình luận của chính mình. */
export function canDeleteComment(user, comment) {
    if (!user || !comment) return false;
    if (user.roles?.isAdmin || user.roles?.isSuperAdmin) return true;
    return Boolean(user.identity?.uid && comment.uid === user.identity.uid);
}

/** Admin / SuperAdmin sửa & xóa mọi bài viết; CTV chỉ sửa & xóa bài viết do chính mình đăng. */
export function canEditPost(user, post) {
    if (!user || !post) return false;
    if (user.roles?.isAdmin || user.roles?.isSuperAdmin) return true;
    if (user.roles?.isContributor) {
        return Boolean(user.identity?.uid && post.authorUid === user.identity.uid);
    }
    return false;
}

// ---------------------------------------------------------------------------
// Helpers nội bộ
// ---------------------------------------------------------------------------

function extractPlainExcerpt(html, maxLen = 220) {
    const plain = String(html || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!plain) return '';
    return plain.length > maxLen ? `${plain.slice(0, maxLen - 1).trim()}…` : plain;
}

function normalizeTags(rawTags) {
    const arr = Array.isArray(rawTags)
        ? rawTags
        : String(rawTags || '').split(/[,#]+/);
    const seen = new Set();
    const out = [];
    for (const item of arr) {
        const clean = safeText(String(item || '').trim(), 32);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
        if (out.length >= 10) break;
    }
    return out;
}

function isStaffUser(user) {
    return Boolean(user?.roles?.isAdmin || user?.roles?.isSuperAdmin || user?.roles?.isContributor);
}

async function resolvePostDoc(env, idOrSlug) {
    const key = safeText(String(idOrSlug || ''), 140);
    if (!key) throw new HttpError(400, 'ID hoặc slug bài viết không hợp lệ.');

    if (POST_ID_RE.test(key)) {
        const directDoc = await firestore.tryGet(env, docPath('blogPosts', key));
        const direct = firestoreDocumentToObject(directDoc);
        if (direct) return { doc: directDoc, post: direct };
    }

    const bySlug = await firestore.runQuery(env, {
        from: [{ collectionId: 'blogPosts' }],
        where: fieldFilter('slug', 'EQUAL', { stringValue: key.toLowerCase() }),
        limit: 1
    });
    if (bySlug[0]) {
        return { doc: bySlug[0], post: firestoreDocumentToObject(bySlug[0]) };
    }
    return { doc: null, post: null };
}

function formatPostSummary(post, { user = null, likedByMe = false } = {}) {
    return {
        id: post.id,
        slug: post.slug || post.id,
        title: post.title || '',
        excerpt: post.excerpt || '',
        coverImage: post.coverImage || '',
        category: post.category || 'general',
        tags: Array.isArray(post.tags) ? post.tags : [],
        status: post.status || 'published',
        pinned: Boolean(post.pinned),
        readingTimeMin: Number(post.readingTimeMin || 1),
        viewsCount: Math.max(0, Number(post.viewsCount || 0)),
        likesCount: Math.max(0, Number(post.likesCount || 0)),
        commentsCount: Math.max(0, Number(post.commentsCount || 0)),
        authorUid: post.authorUid || '',
        authorName: post.authorName || 'Ban Quản Trị',
        authorAvatar: post.authorAvatar || '',
        authorRole: post.authorRole || 'contributor',
        mediaIds: Array.isArray(post.mediaIds) ? post.mediaIds : [],
        likedByMe: Boolean(likedByMe),
        canEdit: Boolean(user && canEditPost(user, post)),
        canDelete: Boolean(user && canEditPost(user, post)),
        createdAt: post.createdAt || null,
        updatedAt: post.updatedAt || null,
        publishedAt: post.publishedAt || post.createdAt || null
    };
}

// ---------------------------------------------------------------------------
// Media Upload không giới hạn (EXTENSION_KV)
// ---------------------------------------------------------------------------

function parseDataUrlImage(rawDataUrl, fallbackMime = 'image/jpeg') {
    const str = String(rawDataUrl || '').trim();
    let mime = String(fallbackMime || 'image/jpeg').toLowerCase();
    let b64 = str;
    const match = str.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
    if (match) {
        mime = match[1].toLowerCase();
        b64 = match[2];
    }
    if (!ALLOWED_IMAGE_TYPES.has(mime)) {
        throw new HttpError(400, 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ PNG, JPG, WebP, GIF, AVIF).');
    }
    let binary;
    try {
        binary = atob(b64);
    } catch {
        throw new HttpError(400, 'Dữ liệu ảnh Base64 không hợp lệ.');
    }
    if (binary.length === 0 || binary.length > MAX_MEDIA_BYTES) {
        throw new HttpError(400, 'Kích thước ảnh vượt quá 8MB mỗi tệp.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { bytes: bytes.buffer, contentType: mime, size: bytes.length };
}

export async function uploadBlogMedia({ request, env, user, url }) {
    if (!env.EXTENSION_KV) throw new HttpError(503, 'Kho lưu trữ ảnh KV chưa được cấu hình.');

    let bytes;
    let contentType = 'image/jpeg';
    let fileName = 'image.jpg';

    const reqType = (request.headers.get('Content-Type') || '').toLowerCase();
    if (reqType.includes('multipart/form-data')) {
        const form = await request.formData().catch(() => { throw new HttpError(400, 'Form upload không hợp lệ.'); });
        const file = form.get('file') || form.get('image');
        if (!file || typeof file.arrayBuffer !== 'function') {
            throw new HttpError(400, 'Thiếu tệp hình ảnh.');
        }
        contentType = String(file.type || 'image/jpeg').toLowerCase();
        if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
            throw new HttpError(400, 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ PNG, JPG, WebP, GIF, AVIF).');
        }
        fileName = safeText(file.name || 'image', 120) || 'image';
        bytes = await file.arrayBuffer();
        if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) {
            throw new HttpError(400, 'Kích thước ảnh phải lớn hơn 0 và tối đa 8MB mỗi tệp.');
        }
    } else {
        const body = await readJson(request);
        const parsed = parseDataUrlImage(body.dataUrl || body.data, body.mimeType);
        bytes = parsed.bytes;
        contentType = parsed.contentType;
        fileName = safeText(body.fileName || 'image', 120) || 'image';
    }

    const id = `bm_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const kvKey = `blog-media:${id}`;
    await env.EXTENSION_KV.put(kvKey, bytes, {
        metadata: {
            contentType,
            fileName,
            size: bytes.byteLength,
            uploadedBy: user.identity.uid,
            createdAt: new Date().toISOString()
        }
    });

    const publicUrl = `${url.origin}/api/v2/blog/media/${id}`;
    return reply({ ok: true, id, url: publicUrl, contentType, size: bytes.byteLength, fileName }, 201);
}

export async function serveBlogMedia({ request, env, params }) {
    const id = safeText(params?.id || '', 90);
    if (!MEDIA_ID_RE.test(id)) throw new HttpError(400, 'ID ảnh không hợp lệ.');
    if (!env.EXTENSION_KV) throw new HttpError(503, 'Kho lưu trữ ảnh chưa sẵn sàng.');

    const { value, metadata } = await env.EXTENSION_KV.getWithMetadata(`blog-media:${id}`, { type: 'arrayBuffer' });
    if (!value) throw new HttpError(404, 'Không tìm thấy ảnh.');

    return new Response(value, {
        status: 200,
        headers: {
            'Content-Type': metadata?.contentType || 'image/jpeg',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            ...getCorsHeaders(request)
        }
    });
}

// ---------------------------------------------------------------------------
// Bài viết Blog (CRUD + View + Like)
// ---------------------------------------------------------------------------

export async function listBlogPosts({ env, url, user }) {
    const staff = isStaffUser(user);
    const reqStatus = safeText(url.searchParams.get('status') || 'published', 20).toLowerCase();
    const category = safeText(url.searchParams.get('category') || 'all', 32).toLowerCase();
    const tag = safeText(url.searchParams.get('tag') || '', 40).toLowerCase();
    const query = safeText(url.searchParams.get('q') || '', 120).toLowerCase();
    const sort = safeText(url.searchParams.get('sort') || 'newest', 20).toLowerCase();
    const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 30, 50));

    const { items } = await listPage(env, 'blogPosts', { orderField: 'createdAt', url: null, defaultLimit: 100 });
    let filtered = items.filter(Boolean);

    if (!staff) {
        filtered = filtered.filter(p => (p.status || 'published') === 'published');
    } else if (reqStatus === 'published' || reqStatus === 'draft') {
        filtered = filtered.filter(p => (p.status || 'published') === reqStatus);
    }

    if (category && category !== 'all') {
        filtered = filtered.filter(p => String(p.category || 'general').toLowerCase() === category);
    }
    if (tag) {
        filtered = filtered.filter(p => Array.isArray(p.tags) && p.tags.some(t => String(t).toLowerCase() === tag));
    }
    if (query) {
        filtered = filtered.filter(p => {
            const hay = `${p.title || ''} ${p.excerpt || ''} ${(Array.isArray(p.tags) ? p.tags.join(' ') : '')} ${p.authorName || ''}`.toLowerCase();
            return hay.includes(query);
        });
    }

    filtered.sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        if (sort === 'views') return Number(b.viewsCount || 0) - Number(a.viewsCount || 0);
        if (sort === 'likes') return Number(b.likesCount || 0) - Number(a.likesCount || 0);
        return new Date(b.publishedAt || b.createdAt || 0) - new Date(a.publishedAt || a.createdAt || 0);
    });

    const pageItems = filtered.slice(0, limit);
    let likedSet = new Set();
    if (user?.identity?.uid && pageItems.length > 0) {
        const checks = await Promise.all(
            pageItems.map(p => firestore.tryGet(env, docPath('blogPostLikes', `${p.id}__${user.identity.uid}`)).catch(() => null))
        );
        checks.forEach((doc, idx) => {
            if (doc) likedSet.add(pageItems[idx].id);
        });
    }

    return {
        items: pageItems.map(p => formatPostSummary(p, { user, likedByMe: likedSet.has(p.id) })),
        total: filtered.length
    };
}

export async function getBlogPost({ env, params, user }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post) throw new HttpError(404, 'Không tìm thấy bài viết.');
    if ((post.status || 'published') !== 'published' && !isStaffUser(user)) {
        throw new HttpError(404, 'Không tìm thấy bài viết.');
    }

    let likedByMe = false;
    if (user?.identity?.uid) {
        const likeDoc = await firestore.tryGet(env, docPath('blogPostLikes', `${post.id}__${user.identity.uid}`)).catch(() => null);
        likedByMe = Boolean(likeDoc);
    }

    return {
        post: {
            ...formatPostSummary(post, { user, likedByMe }),
            contentHtml: post.contentHtml || ''
        }
    };
}

async function ensureUniqueSlug(env, baseSlug, excludeId = '') {
    const existing = await firestore.runQuery(env, {
        from: [{ collectionId: 'blogPosts' }],
        where: fieldFilter('slug', 'EQUAL', { stringValue: baseSlug }),
        limit: 2
    });
    const conflict = existing.some(doc => {
        const id = doc.name.split('/').pop();
        return id && id !== excludeId;
    });
    if (!conflict) return baseSlug;
    return `${baseSlug}-${crypto.randomUUID().slice(0, 4)}`;
}

export async function createBlogPost({ request, env, user }) {
    const body = await readJson(request);
    const title = safeText(body.title, 200);
    if (title.length < 4) throw new HttpError(400, 'Tiêu đề bài viết cần tối thiểu 4 ký tự.');

    const rawHtml = typeof body.contentHtml === 'string' ? body.contentHtml : (typeof body.content === 'string' ? body.content : '');
    if (rawHtml.length > 450_000) throw new HttpError(413, 'Nội dung bài viết quá dài (tối đa 450.000 ký tự).');
    const contentHtml = sanitizeBlogHtml(rawHtml);
    if (!contentHtml) throw new HttpError(400, 'Nội dung bài viết không được để trống.');

    const rawCategory = safeText(body.category || 'general', 32).toLowerCase();
    const category = BLOG_CATEGORIES.has(rawCategory) ? rawCategory : 'general';
    const tags = normalizeTags(body.tags);
    const status = safeText(body.status || 'published', 20).toLowerCase() === 'draft' ? 'draft' : 'published';
    const pinned = Boolean(body.pinned) && Boolean(user.roles?.isAdmin || user.roles?.isSuperAdmin || user.roles?.isContributor);
    const coverImage = isSafeMediaOrLinkUrl(body.coverImage, true) ? String(body.coverImage).trim().slice(0, 2000) : '';
    const mediaIds = Array.isArray(body.mediaIds)
        ? body.mediaIds.filter(id => MEDIA_ID_RE.test(String(id || ''))).slice(0, 500)
        : [];

    const id = `post_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 6)}`;
    const requestedSlug = body.slug ? slugifyBlogTitle(body.slug) : slugifyBlogTitle(title);
    const slug = await ensureUniqueSlug(env, requestedSlug, id);
    const excerpt = safeText(body.excerpt, 500) || extractPlainExcerpt(contentHtml, 220);
    const readingTimeMin = estimateReadingTime(contentHtml);
    const now = new Date();

    const postData = {
        slug,
        title,
        excerpt,
        contentHtml,
        coverImage,
        category,
        tags,
        status,
        pinned,
        readingTimeMin,
        mediaIds,
        viewsCount: 0,
        likesCount: 0,
        commentsCount: 0,
        authorUid: user.identity.uid,
        authorName: safeText(user.profile?.displayName || user.identity.displayName || user.identity.email || 'Admin', 120),
        authorAvatar: safeText(user.identity.photoURL || '', 2000),
        authorRole: user.roles?.role || 'contributor',
        createdAt: now,
        updatedAt: now,
        publishedAt: status === 'published' ? now : null
    };

    await firestore.create(env, 'blogPosts', id, toFirestoreFields(postData));
    return reply({ ok: true, id, slug, post: { ...formatPostSummary({ id, ...postData }, { user }), contentHtml } }, 201);
}

export async function updateBlogPost({ request, env, params, user }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post) throw new HttpError(404, 'Không tìm thấy bài viết.');
    if (!canEditPost(user, post)) throw new HttpError(403, 'Bạn chỉ có thể chỉnh sửa bài viết do chính mình đăng.');

    const body = await readJson(request);
    const update = { updatedAt: new Date() };

    if (body.title !== undefined) {
        const title = safeText(body.title, 200);
        if (title.length < 4) throw new HttpError(400, 'Tiêu đề bài viết cần tối thiểu 4 ký tự.');
        update.title = title;
    }
    if (body.slug !== undefined && String(body.slug).trim()) {
        const nextSlug = slugifyBlogTitle(body.slug);
        if (nextSlug !== post.slug) {
            update.slug = await ensureUniqueSlug(env, nextSlug, post.id);
        }
    }
    if (body.contentHtml !== undefined || body.content !== undefined) {
        const rawHtml = typeof body.contentHtml === 'string' ? body.contentHtml : String(body.content || '');
        if (rawHtml.length > 450_000) throw new HttpError(413, 'Nội dung bài viết quá dài.');
        const cleanHtml = sanitizeBlogHtml(rawHtml);
        if (!cleanHtml) throw new HttpError(400, 'Nội dung bài viết không được để trống.');
        update.contentHtml = cleanHtml;
        update.readingTimeMin = estimateReadingTime(cleanHtml);
        if (body.excerpt === undefined && !post.excerpt) {
            update.excerpt = extractPlainExcerpt(cleanHtml, 220);
        }
    }
    if (body.excerpt !== undefined) {
        update.excerpt = safeText(body.excerpt, 500) || extractPlainExcerpt(update.contentHtml || post.contentHtml, 220);
    }
    if (body.category !== undefined) {
        const cat = safeText(body.category, 32).toLowerCase();
        update.category = BLOG_CATEGORIES.has(cat) ? cat : 'general';
    }
    if (body.tags !== undefined) update.tags = normalizeTags(body.tags);
    if (body.coverImage !== undefined) {
        update.coverImage = isSafeMediaOrLinkUrl(body.coverImage, true) ? String(body.coverImage).trim().slice(0, 2000) : '';
    }
    if (body.mediaIds !== undefined && Array.isArray(body.mediaIds)) {
        update.mediaIds = body.mediaIds.filter(id => MEDIA_ID_RE.test(String(id || ''))).slice(0, 500);
    }
    if (body.pinned !== undefined) update.pinned = Boolean(body.pinned);
    if (body.status !== undefined) {
        const nextStatus = safeText(body.status, 20).toLowerCase() === 'draft' ? 'draft' : 'published';
        update.status = nextStatus;
        if (nextStatus === 'published' && !post.publishedAt) update.publishedAt = new Date();
    }

    await firestore.patch(env, docPath('blogPosts', post.id), toFirestoreFields(update));
    const merged = { ...post, ...update };
    return { ok: true, id: post.id, slug: merged.slug, post: { ...formatPostSummary(merged, { user }), contentHtml: merged.contentHtml } };
}

export async function deleteBlogPost({ env, params, user }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post) throw new HttpError(404, 'Không tìm thấy bài viết.');
    if (!canEditPost(user, post)) throw new HttpError(403, 'Bạn chỉ có thể xóa bài viết do chính mình đăng.');

    // Xóa bình luận thuộc bài viết
    const comments = await firestore.runQuery(env, {
        from: [{ collectionId: 'blogComments' }],
        where: fieldFilter('postId', 'EQUAL', { stringValue: post.id }),
        select: { fields: [{ fieldPath: '__name__' }] },
        limit: 500
    }).catch(() => []);
    const commentPaths = comments.map(d => d.name.split('/documents/')[1]).filter(Boolean);
    if (commentPaths.length) await firestore.batchDelete(env, commentPaths).catch(() => { });

    // Xóa ảnh đính kèm của bài trong KV (best-effort)
    if (Array.isArray(post.mediaIds) && post.mediaIds.length && env.EXTENSION_KV) {
        await Promise.all(
            post.mediaIds.filter(id => MEDIA_ID_RE.test(id)).map(id => env.EXTENSION_KV.delete(`blog-media:${id}`).catch(() => { }))
        );
    }

    await firestore.delete(env, docPath('blogPosts', post.id));
    return { ok: true, id: post.id };
}

export async function incrementBlogView({ env, params }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post || (post.status || 'published') !== 'published') {
        throw new HttpError(404, 'Không tìm thấy bài viết.');
    }

    const currentViews = Math.max(0, Number(post.viewsCount || 0));
    await firestore.commit(env, [
        firestore.buildWrite(docPath('blogPosts', post.id), {
            fields: toFirestoreFields({ lastViewedAt: new Date() }),
            mask: ['lastViewedAt'],
            transforms: [{ fieldPath: 'viewsCount', increment: { integerValue: '1' } }]
        })
    ]);

    return { ok: true, counted: true, viewsCount: currentViews + 1 };
}

export async function toggleBlogLike({ env, params, user }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post || (post.status || 'published') !== 'published') {
        throw new HttpError(404, 'Không tìm thấy bài viết.');
    }

    const likeId = `${post.id}__${user.identity.uid}`;
    const likePath = docPath('blogPostLikes', likeId);

    for (let attempt = 0; attempt < 2; attempt++) {
        const [likeDoc, postDoc] = await Promise.all([
            firestore.tryGet(env, likePath),
            firestore.tryGet(env, docPath('blogPosts', post.id))
        ]);
        const latestPost = firestoreDocumentToObject(postDoc);
        if (!latestPost) throw new HttpError(404, 'Không tìm thấy bài viết.');
        const currentLikes = Math.max(0, Number(latestPost.likesCount || 0));

        if (likeDoc) {
            const nextLikes = Math.max(0, currentLikes - 1);
            try {
                await firestore.commit(env, [
                    { delete: firestore.docName(likePath), currentDocument: { updateTime: likeDoc.updateTime } },
                    firestore.buildWrite(docPath('blogPosts', post.id), {
                        fields: toFirestoreFields({ likesCount: nextLikes }),
                        updateTime: postDoc.updateTime
                    })
                ]);
                return { ok: true, liked: false, likesCount: nextLikes };
            } catch (err) {
                if (isConflict(err) && attempt === 0) continue;
                throw err;
            }
        } else {
            const nextLikes = currentLikes + 1;
            try {
                await firestore.commit(env, [
                    firestore.buildWrite(likePath, {
                        fields: toFirestoreFields({
                            postId: post.id,
                            uid: user.identity.uid,
                            createdAt: new Date()
                        }),
                        exists: false
                    }),
                    firestore.buildWrite(docPath('blogPosts', post.id), {
                        fields: toFirestoreFields({ likesCount: nextLikes }),
                        updateTime: postDoc.updateTime
                    })
                ]);
                return { ok: true, liked: true, likesCount: nextLikes };
            } catch (err) {
                if (isConflict(err) && attempt === 0) continue;
                throw err;
            }
        }
    }
    throw new HttpError(409, 'Không thể cập nhật lượt tim lúc này. Vui lòng thử lại.');
}

// ---------------------------------------------------------------------------
// Bình luận, Trả lời, Thích bình luận & Xóa bình luận
// ---------------------------------------------------------------------------

function formatCommentForClient(comment, user) {
    const likedBy = Array.isArray(comment.likedBy) ? comment.likedBy : [];
    const uid = user?.identity?.uid || '';
    return {
        id: comment.id,
        postId: comment.postId,
        parentId: comment.parentId || null,
        replyToName: comment.replyToName || '',
        uid: comment.uid || '',
        authorName: comment.authorName || 'Người dùng',
        authorAvatar: comment.authorAvatar || '',
        authorRole: comment.authorRole || 'user',
        authorIsPro: Boolean(comment.authorIsPro),
        content: comment.content || '',
        likesCount: Math.max(0, Number(comment.likesCount ?? likedBy.length)),
        likedByMe: Boolean(uid && likedBy.includes(uid)),
        canDelete: Boolean(user && canDeleteComment(user, comment)),
        createdAt: comment.createdAt || null
    };
}

export async function listBlogComments({ env, params, user }) {
    const { post } = await resolvePostDoc(env, params.id);
    if (!post) throw new HttpError(404, 'Không tìm thấy bài viết.');
    if ((post.status || 'published') !== 'published' && !isStaffUser(user)) {
        throw new HttpError(404, 'Không tìm thấy bài viết.');
    }

    const docs = await firestore.runQuery(env, {
        from: [{ collectionId: 'blogComments' }],
        where: fieldFilter('postId', 'EQUAL', { stringValue: post.id }),
        limit: 300
    });

    const items = docs
        .map(firestoreDocumentToObject)
        .filter(Boolean)
        .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
        .map(c => formatCommentForClient(c, user));

    return { items, total: items.length };
}

export async function createBlogComment({ request, env, params, user }) {
    if (isBlogChatBanned(user.profile)) {
        const untilStr = user.profile.blogChatBanUntil
            ? ` đến ${new Date(user.profile.blogChatBanUntil).toLocaleString('vi-VN')}`
            : ' vĩnh viễn';
        const reasonStr = user.profile.blogChatBanReason ? ` Lý do: ${user.profile.blogChatBanReason}` : '';
        throw new HttpError(403, `Bạn đã bị Quản trị viên cấm bình luận${untilStr}.${reasonStr}`, {
            chatBanned: true,
            reason: user.profile.blogChatBanReason || '',
            until: user.profile.blogChatBanUntil || null
        });
    }

    const { post } = await resolvePostDoc(env, params.id);
    if (!post || (post.status || 'published') !== 'published') {
        throw new HttpError(404, 'Không tìm thấy bài viết.');
    }

    const body = await readJson(request);
    const content = safeText(body.content, 2000);
    if (!content) throw new HttpError(400, 'Vui lòng nhập nội dung bình luận.');

    let parentId = safeText(body.parentId || '', 120);
    let replyToName = '';
    if (parentId) {
        if (!COMMENT_ID_RE.test(parentId)) throw new HttpError(400, 'ID bình luận cha không hợp lệ.');
        const parentDoc = await firestore.tryGet(env, docPath('blogComments', parentId));
        const parent = firestoreDocumentToObject(parentDoc);
        if (!parent || parent.postId !== post.id) {
            throw new HttpError(404, 'Bình luận cần trả lời không còn tồn tại.');
        }
        replyToName = safeText(parent.authorName || '', 120);
        if (parent.parentId) {
            parentId = parent.parentId;
        }
    }

    const commentId = `cmt_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 6)}`;
    const now = new Date();
    const commentData = {
        postId: post.id,
        parentId: parentId || '',
        replyToName,
        uid: user.identity.uid,
        authorName: safeText(user.profile?.displayName || user.identity.displayName || user.identity.email || 'Thành viên', 120),
        authorAvatar: safeText(user.identity.photoURL || '', 2000),
        authorRole: user.roles?.role || 'user',
        authorIsPro: Boolean(user.profile?.isPro && (!user.profile.proExpiresAt || new Date(user.profile.proExpiresAt) > now)),
        content,
        likesCount: 0,
        likedBy: [],
        createdAt: now
    };

    await firestore.commit(env, [
        firestore.buildWrite(docPath('blogComments', commentId), {
            fields: toFirestoreFields(commentData),
            exists: false
        }),
        firestore.buildWrite(docPath('blogPosts', post.id), {
            fields: toFirestoreFields({ updatedAt: post.updatedAt ? new Date(post.updatedAt) : now }),
            mask: ['updatedAt'],
            transforms: [{ fieldPath: 'commentsCount', increment: { integerValue: '1' } }]
        })
    ]);

    return reply({ ok: true, comment: formatCommentForClient({ id: commentId, ...commentData }, user) }, 201);
}

export async function deleteBlogComment({ env, params, user }) {
    const commentId = safeText(params?.id || '', 120);
    if (!COMMENT_ID_RE.test(commentId)) throw new HttpError(400, 'ID bình luận không hợp lệ.');

    const commentDoc = await firestore.tryGet(env, docPath('blogComments', commentId));
    const comment = firestoreDocumentToObject(commentDoc);
    if (!comment) throw new HttpError(404, 'Không tìm thấy bình luận.');

    if (!canDeleteComment(user, comment)) {
        throw new HttpError(403, 'Bạn chỉ có thể xóa bình luận của chính mình.');
    }

    const deletedIds = [comment.id];
    const pathsToDelete = [docPath('blogComments', comment.id)];

    // Nếu là bình luận gốc, xóa luôn các phản hồi con của nó để không còn reply mồ côi
    if (!comment.parentId) {
        const childDocs = await firestore.runQuery(env, {
            from: [{ collectionId: 'blogComments' }],
            where: fieldFilter('parentId', 'EQUAL', { stringValue: comment.id }),
            select: { fields: [{ fieldPath: '__name__' }] },
            limit: 200
        }).catch(() => []);
        for (const doc of childDocs) {
            const relPath = doc.name.split('/documents/')[1];
            const childId = doc.name.split('/').pop();
            if (relPath && childId && childId !== comment.id) {
                pathsToDelete.push(relPath);
                deletedIds.push(childId);
            }
        }
    }

    await firestore.batchDelete(env, pathsToDelete);

    let nextCommentsCount = 0;
    if (comment.postId) {
        const postDoc = await firestore.tryGet(env, docPath('blogPosts', comment.postId)).catch(() => null);
        const post = firestoreDocumentToObject(postDoc);
        if (post) {
            nextCommentsCount = Math.max(0, Number(post.commentsCount || 0) - deletedIds.length);
            await firestore.patch(env, docPath('blogPosts', post.id), toFirestoreFields({ commentsCount: nextCommentsCount })).catch(() => { });
        }
    }

    return { ok: true, deletedIds, commentsCount: nextCommentsCount };
}

export async function toggleCommentLike({ env, params, user }) {
    const commentId = safeText(params?.id || '', 120);
    if (!COMMENT_ID_RE.test(commentId)) throw new HttpError(400, 'ID bình luận không hợp lệ.');
    const uid = user.identity.uid;
    const path = docPath('blogComments', commentId);

    for (let attempt = 0; attempt < 2; attempt++) {
        const doc = await firestore.tryGet(env, path);
        const comment = firestoreDocumentToObject(doc);
        if (!comment) throw new HttpError(404, 'Không tìm thấy bình luận.');

        const likedBy = Array.isArray(comment.likedBy) ? [...comment.likedBy] : [];
        const existingIdx = likedBy.indexOf(uid);
        let liked = false;
        if (existingIdx >= 0) {
            likedBy.splice(existingIdx, 1);
            liked = false;
        } else {
            if (likedBy.length < 5000) likedBy.push(uid);
            liked = true;
        }
        const likesCount = likedBy.length;

        try {
            await firestore.commit(env, [
                firestore.buildWrite(path, {
                    fields: toFirestoreFields({ likedBy, likesCount }),
                    updateTime: doc.updateTime
                })
            ]);
            return { ok: true, id: commentId, liked, likesCount };
        } catch (err) {
            if (isConflict(err) && attempt === 0) continue;
            throw err;
        }
    }
    throw new HttpError(409, 'Không thể thả tim bình luận lúc này. Vui lòng thử lại.');
}

// ---------------------------------------------------------------------------
// AI Studio hỗ trợ viết & chỉnh sửa Blog (Admin & CTV)
// ---------------------------------------------------------------------------

export async function getBlogAiModels({ env }) {
    const config = await getConfig(env).catch(() => ({}));
    const limits = getModelLimits(config);
    const models = Object.entries(limits)
        .filter(([id]) => id !== 'gemini-decision-2' && id !== 'gemini-decision-1')
        .map(([id, limit]) => {
            const spec = getAnyModelSpec(id);
            const meta = getModelDisplayMeta(id, limit.provider, config.customGeminiModels);
            const pricing = DEPLOY_MODELS[id]?.pricing || INTELLAVUS_MODELS[id]?.pricing || spec?.pricingVnd || null;
            return {
                id,
                label: meta.name || DEPLOY_MODELS[id]?.label || INTELLAVUS_MODELS[id]?.label || id,
                provider: meta.provider || limit.provider || 'gemini',
                providerLabel: meta.providerLabel,
                brand: meta.brand,
                type: limit.type || 'flash',
                rpm: limit.rpm,
                rpd: limit.rpd,
                ...(pricing ? { pricing } : {}),
                supportedThinkingLevels: getSupportedThinkingLevels(id, config.customGeminiModels)
            };
        });

    const defaultModel = config.aiModelConfig?.proAdvanced
        || config.aiModelConfig?.fallback
        || models[0]?.id
        || 'gemini-3.6-flash';

    return { models, defaultModel };
}

const BLOG_AI_ACTIONS = {
    draft: 'Dựa trên tiêu đề, dàn ý hoặc mô tả bên dưới, hãy viết một bài Blog hoàn chỉnh, chuyên sâu, dễ đọc, có cấu trúc rõ ràng (H2, H3, danh sách, callout, ví dụ minh họa nếu cần).',
    polish: 'Chỉnh sửa và nâng cấp bài viết để câu từ mượt mà, sắc bén, trình bày khoa học bằng thẻ HTML chuẩn mực, giữ nguyên toàn bộ ý chính và toàn bộ thẻ <img>/<figure> hiện có.',
    grammar: 'Sửa toàn bộ lỗi chính tả, ngữ pháp tiếng Việt và tối ưu cách ngắt đoạn, giữ nguyên văn phong và mọi thẻ ảnh <img>/<figure> hiện có.',
    expand: 'Mở rộng nội dung sâu sắc hơn, bổ sung ví dụ thực tế, lưu ý quan trọng (<div class="blog-callout is-tip">...</div>) và giải thích chi tiết hơn, giữ nguyên các ảnh sẵn có.',
    summarize: 'Tóm tắt phần nội dung sau thành bản ngắn gọn, súc tích với các gạch đầu dòng nổi bật trọng tâm.',
    seo: 'Phân tích bài viết và trả về DUY NHẤT 1 JSON object hợp lệ dạng {"title":"...","excerpt":"...","tags":["..."]} để tối ưu tiêu đề thu hút, mô tả ngắn (120-200 ký tự) và 3-6 thẻ tag tiếng Việt không dấu #.',
    custom: 'Thực hiện chính xác theo yêu cầu tùy chỉnh của biên tập viên.'
};

export async function assistBlogWithAi({ request, env, user }) {
    const body = await readJson(request);
    const config = await getConfig(env).catch(() => ({}));
    const limits = getModelLimits(config);

    const model = safeText(body.model || config.aiModelConfig?.fallback || 'gemini-3.6-flash', 80);
    if (!isSafeModelName(model) || !limits[model]) {
        throw new HttpError(400, `Model "${model}" không hợp lệ hoặc không có trong cấu hình.`);
    }

    const thinkingLevel = resolveThinkingLevel(body.thinkingLevel || 'medium', model, config.customGeminiModels);
    const temperature = body.temperature !== undefined ? Math.max(0, Math.min(2, Number(body.temperature))) : 0.7;
    const topP = body.topP !== undefined ? Math.max(0.05, Math.min(1, Number(body.topP))) : 0.95;
    const maxOutputTokens = body.maxOutputTokens !== undefined
        ? Math.max(256, Math.min(65536, Math.round(Number(body.maxOutputTokens) || 8192)))
        : 8192;

    const action = safeText(body.action || 'polish', 32).toLowerCase();
    const tone = safeText(body.tone || 'professional', 40);
    const title = safeText(body.title || '', 240);
    const content = typeof body.content === 'string' ? body.content.slice(0, 120_000) : '';
    const selectedText = typeof body.selectedText === 'string' ? body.selectedText.slice(0, 40_000) : '';
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 8000) : '';
    const customSystem = typeof body.systemInstruction === 'string' ? body.systemInstruction.trim().slice(0, 15_000) : '';

    if (!content.trim() && !selectedText.trim() && !instruction && !title) {
        throw new HttpError(400, 'Vui lòng nhập tiêu đề, nội dung hoặc yêu cầu cho AI.');
    }

    const isSeo = action === 'seo';
    const baseSystem = customSystem || (isSeo
        ? 'Bạn là chuyên gia SEO & Biên tập viên Blog công nghệ. Luôn trả về DUY NHẤT JSON hợp lệ, không kèm markdown fence hay giải thích.'
        : `Bạn là Biên tập viên Blog cao cấp của Hoidap247 Automation.
QUY TẮC BẮT BUỘC:
1. Chỉ trả về HTML sạch hợp lệ để nhúng trực tiếp vào trình soạn thảo bài viết (dùng <h2>, <h3>, <p>, <ul>, <ol>, <blockquote>, <pre><code class="language-...">, <table>, <div class="blog-callout is-tip">...</div>, <div class="blog-callout is-warning">...</div>).
2. TUYỆT ĐỐI KHÔNG bao bọc kết quả bằng \`\`\`html hay viết lời chào/lời giải thích thừa.
3. TUYỆT ĐỐI GIỮ NGUYÊN toàn bộ thẻ <img> và <figure> sẵn có trong nội dung nguồn (nếu có), không xóa URL ảnh.
4. Văn phong yêu cầu: ${tone}.`);

    const taskDesc = BLOG_AI_ACTIONS[action] || BLOG_AI_ACTIONS.custom;
    const targetContent = selectedText.trim() ? selectedText : content;
    const userPrompt = `[TÁC VỤ]: ${taskDesc}
${instruction ? `[YÊU CẦU CHI TIẾT TỪ BIÊN TẬP VIÊN]:\n${instruction}\n` : ''}
${title ? `[TIÊU ĐỀ BÀI VIẾT]: ${title}\n` : ''}
${targetContent ? `[NỘI DUNG NGUỒN]:\n${targetContent}` : '[NỘI DUNG NGUỒN]: (Bài viết mới, hãy tạo dựa trên tiêu đề và yêu cầu trên.)'}`;

    const aiRes = await generateText(env, {
        model,
        thinkingLevel,
        temperature,
        topP,
        maxOutputTokens,
        systemInstruction: baseSystem,
        userPrompt,
        profile: 'blogAssist',
        task: 'blogAssist',
        user
    });

    if (isSeo) {
        const raw = aiRes.content.replace(/^```json\s*|\s*```$/gi, '').trim();
        let seo = null;
        try {
            const match = raw.match(/\{[\s\S]*\}/);
            if (match) {
                const parsed = JSON.parse(match[0]);
                seo = {
                    title: safeText(parsed.title || title, 200),
                    excerpt: safeText(parsed.excerpt || '', 500),
                    tags: normalizeTags(parsed.tags)
                };
            }
        } catch { /* fallback raw */ }
        return {
            ok: true,
            action,
            seo,
            content: raw,
            thoughts: aiRes.thoughts || '',
            model: aiRes.model,
            thinkingLevel: aiRes.thinkingLevel,
            usage: aiRes.usage
        };
    }

    const strippedHtml = aiRes.content.replace(/^```html\s*|\s*```$/gi, '').trim();
    const cleanHtml = sanitizeBlogHtml(strippedHtml);
    return {
        ok: true,
        action,
        content: cleanHtml,
        thoughts: aiRes.thoughts || '',
        model: aiRes.model,
        thinkingLevel: aiRes.thinkingLevel,
        usage: aiRes.usage
    };
}
