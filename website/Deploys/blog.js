// ==========================================================================
// HOIDAP247 AUTOMATION — BLOG, COMMENTS, STUDIO EDITOR & AI STUDIO CLIENT
// ==========================================================================

const BLOG_BACKEND_URL = 'https://hoidap-backend.lehung14122610.workers.dev';

const CATEGORY_META = {
    update: { label: '🚀 Cập nhật', icon: '🚀' },
    guide: { label: '📘 Hướng dẫn', icon: '📘' },
    tips: { label: '💡 Mẹo hay', icon: '💡' },
    ai: { label: '🧠 AI Studio', icon: '🧠' },
    showcase: { label: '🎨 Chia sẻ', icon: '🎨' },
    general: { label: '📰 Chung', icon: '📰' }
};

let blogUser = null;
let blogIdToken = null;
let blogMe = null; // { role, isAdmin, isSuperAdmin, isContributor, blogChatBanned, blogChatBanReason, blogChatBanUntil }
let blogCategory = 'all';
let blogFeedItems = [];
let currentPost = null;
let currentComments = [];
let searchDebounceTimer = null;

// Studio Editor state
let editingPostId = null;
let studioMediaItems = []; // [{ id, url, fileName }]
let studioIsSourceMode = false;
let studioIsSplitMode = false;
let studioSelectedImg = null;
let studioAiModels = [];
let studioLastAiResult = null;
let studioBeforeAiHtml = null;
let quickBanTargetUid = null;

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function showBlogToast(message) {
    const el = document.getElementById('blogToast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3200);
}

function formatDateVi(val, withTime = false) {
    if (!val) return '';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
    });
}

function roleLabelInfo(role, isPro = false) {
    const r = String(role || 'user').toLowerCase();
    if (r === 'superadmin') return { cls: 'is-superadmin', text: 'SUPER ADMIN' };
    if (r === 'admin') return { cls: 'is-admin', text: 'ADMIN' };
    if (r === 'contributor' || r === 'ctv') return { cls: 'is-contributor', text: 'CTV' };
    if (isPro) return { cls: 'is-pro', text: 'PRO' };
    return { cls: 'is-user', text: '' };
}

function isStaff() {
    return Boolean(blogMe && (blogMe.isSuperAdmin || blogMe.isAdmin || blogMe.isContributor));
}

function isAdminUser() {
    return Boolean(blogMe && (blogMe.isSuperAdmin || blogMe.isAdmin));
}

function ensureFirebaseApp() {
    if (typeof firebase === 'undefined' || typeof FIREBASE_CONFIG === 'undefined') return false;
    if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
    }
    return true;
}

async function getToken(forceRefresh = false) {
    try {
        if (ensureFirebaseApp() && firebase.auth?.().currentUser) {
            blogIdToken = await firebase.auth().currentUser.getIdToken(forceRefresh);
        }
    } catch {
        return blogIdToken || null;
    }
    return blogIdToken;
}

async function blogFetch(path, options = {}, requireAuth = false) {
    const headers = { ...(options.headers || {}) };
    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }
    const token = await getToken();
    if (requireAuth && !token) {
        throw new Error('Vui lòng đăng nhập tài khoản Google để thực hiện thao tác này.');
    }
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${BLOG_BACKEND_URL}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || `Lỗi máy chủ (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

// ==========================================================================
// AUTH & NAVIGATION
// ==========================================================================

function toggleMobileNavBlog() {
    document.getElementById('navLinks')?.classList.toggle('active');
    document.getElementById('navToggle')?.classList.toggle('active');
}
window.toggleMobileNavBlog = toggleMobileNavBlog;

async function blogSignIn() {
    try {
        if (!ensureFirebaseApp()) {
            showBlogToast('Hệ thống đăng nhập chưa sẵn sàng, vui lòng tải lại trang.');
            return;
        }
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await firebase.auth().signInWithPopup(provider);
        if (result?.user && window.HD247ExtBridge?.syncAuth) {
            window.HD247ExtBridge.syncAuth(result.user, {
                mode: 'interactive',
                reason: 'blog_login',
                userInitiated: true
            }).catch(() => {});
        }
    } catch (err) {
        showBlogToast('Đăng nhập thất bại: ' + (err.message || err));
    }
}
window.blogSignIn = blogSignIn;

async function blogSignOut() {
    try {
        await firebase.auth().signOut();
        if (window.HD247ExtBridge?.logoutExtension) {
            window.HD247ExtBridge.logoutExtension('', 'blog_logout').catch(() => {});
        }
    } catch (err) {
        console.error(err);
    }
}
window.blogSignOut = blogSignOut;

function updateAuthNavbar() {
    const outBox = document.getElementById('authLoggedOut');
    const inBox = document.getElementById('authLoggedIn');
    const avatarEl = document.getElementById('userAvatar');
    const nameEl = document.getElementById('userName');
    const badgeEl = document.getElementById('userBadge');
    const adminLink = document.getElementById('adminLink');
    const staffActions = document.getElementById('blogStaffActions');

    if (blogUser) {
        if (outBox) outBox.style.display = 'none';
        if (inBox) inBox.style.display = 'flex';
        if (avatarEl) avatarEl.src = blogUser.photoURL || '/icon/icon48.png';
        if (nameEl) nameEl.textContent = blogUser.displayName || blogUser.email?.split('@')[0] || 'Thành viên';

        const role = (blogMe?.role || 'user').toLowerCase();
        if (badgeEl) {
            if (blogMe?.isSuperAdmin || role === 'superadmin') {
                badgeEl.textContent = 'SUPER ADMIN';
                badgeEl.className = 'badge badge-superadmin';
            } else if (blogMe?.isAdmin || role === 'admin') {
                badgeEl.textContent = 'ADMIN';
                badgeEl.className = 'badge badge-admin';
            } else if (blogMe?.isContributor || role === 'contributor' || role === 'ctv') {
                badgeEl.textContent = 'CTV';
                badgeEl.className = 'badge badge-contributor';
            } else if (blogMe?.isPro) {
                badgeEl.textContent = 'PRO';
                badgeEl.className = 'badge badge-pro';
            } else {
                badgeEl.textContent = 'FREE';
                badgeEl.className = 'badge badge-free';
            }
        }
        if (adminLink) adminLink.style.display = isStaff() ? 'inline-flex' : 'none';
        if (staffActions) staffActions.style.display = isStaff() ? 'flex' : 'none';
    } else {
        if (outBox) outBox.style.display = 'block';
        if (inBox) inBox.style.display = 'none';
        if (adminLink) adminLink.style.display = 'none';
        if (staffActions) staffActions.style.display = 'none';
    }
}

async function syncUserProfileFromServer() {
    if (!blogUser) {
        blogMe = null;
        updateAuthNavbar();
        return;
    }
    try {
        await getToken();
        blogMe = await blogFetch('/api/v2/me', {}, true);
    } catch {
        blogMe = null;
    }
    updateAuthNavbar();
}

function getSlugFromLocation() {
    const url = new URL(window.location.href);
    const qPost = url.searchParams.get('post');
    if (qPost) return qPost;
    const match = url.pathname.match(/^\/blog\/([^/]+)\/?$/i);
    if (match && match[1] && match[1] !== 'blog.html') {
        return decodeURIComponent(match[1]);
    }
    return '';
}

function navigateToBlogFeed(push = true) {
    currentPost = null;
    document.getElementById('blogArticleView').style.display = 'none';
    document.getElementById('blogFeedView').style.display = 'block';
    document.title = 'Blog & Tin Tức — Hoidap247 Automation';
    if (push && window.location.pathname !== '/blog') {
        history.pushState({}, '', '/blog');
    }
    loadBlogFeed();
}
window.navigateToBlogFeed = navigateToBlogFeed;

async function openBlogPost(slugOrId, push = true, { countView = true } = {}) {
    const feedEl = document.getElementById('blogFeedView');
    const articleEl = document.getElementById('blogArticleView');
    feedEl.style.display = 'none';
    articleEl.style.display = 'block';
    document.getElementById('articleTitle').textContent = 'Đang tải bài viết...';
    document.getElementById('articleBody').innerHTML = '<div class="blog-loading-box"><div class="blog-spinner"></div><span>Đang tải nội dung...</span></div>';
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
        const res = await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(slugOrId)}`);
        currentPost = res.post;
        if (push) {
            const targetPath = `/blog/${encodeURIComponent(currentPost.slug || currentPost.id)}`;
            if (window.location.pathname !== targetPath) {
                history.pushState({ post: currentPost.slug || currentPost.id }, '', targetPath);
            }
        }
        renderCurrentArticle();
        loadPostComments(currentPost.id);

        if (countView && (currentPost.status || 'published') === 'published') {
            blogFetch(`/api/v2/blog/posts/${encodeURIComponent(currentPost.id)}/view`, { method: 'POST' })
                .then(v => {
                    if (v && typeof v.viewsCount === 'number' && currentPost) {
                        currentPost.viewsCount = v.viewsCount;
                        const vcEl = document.getElementById('articleViewsCount');
                        if (vcEl) vcEl.textContent = v.viewsCount;
                    }
                })
                .catch(() => {});
        }
    } catch (err) {
        document.getElementById('articleTitle').textContent = 'Không tìm thấy bài viết';
        document.getElementById('articleBody').innerHTML = `<p style="color:#fda4af;">${escapeHtml(err.message)}</p>`;
    }
}
window.openBlogPost = openBlogPost;

// ==========================================================================
// FEED RENDERING (1 POST PER ROW — CLEAN EDITORIAL LAYOUT)
// ==========================================================================

async function loadBlogFeed() {
    const loadingEl = document.getElementById('blogFeedLoading');
    const listEl = document.getElementById('blogList');
    const emptyEl = document.getElementById('blogEmptyState');

    loadingEl.style.display = 'flex';
    emptyEl.style.display = 'none';

    try {
        const params = new URLSearchParams();
        if (isStaff()) params.set('status', 'all');

        const data = await blogFetch(`/api/v2/blog/posts?${params.toString()}`);
        blogFeedItems = Array.isArray(data.items) ? data.items : [];
        loadingEl.style.display = 'none';

        if (!blogFeedItems.length) {
            listEl.innerHTML = '';
            emptyEl.style.display = 'block';
            return;
        }

        listEl.innerHTML = blogFeedItems.map(renderBlogPostRowHtml).join('');
    } catch (err) {
        loadingEl.style.display = 'none';
        listEl.innerHTML = `<div class="blog-empty-state"><p style="color:#fda4af;">Lỗi tải bài viết: ${escapeHtml(err.message)}</p></div>`;
    }
}
window.loadBlogFeed = loadBlogFeed;

function renderBlogPostRowHtml(post) {
    const cat = CATEGORY_META[post.category] || CATEGORY_META.general;
    const roleInfo = roleLabelInfo(post.authorRole);
    const thumbHtml = post.coverImage
        ? `<div class="blog-post-thumb"><img src="${escapeHtml(post.coverImage)}" alt="${escapeHtml(post.title)}" loading="lazy"></div>`
        : '';

    const staffHtml = (post.canEdit || post.canDelete)
        ? `<div class="blog-post-staff-btns" onclick="event.stopPropagation()">
                ${post.canEdit ? `<button type="button" class="blog-mini-btn" onclick="editPostById('${escapeHtml(post.id)}')">✏️ Sửa</button>` : ''}
                ${post.canDelete ? `<button type="button" class="blog-mini-btn is-danger" onclick="deletePostById('${escapeHtml(post.id)}')">🗑️ Xóa</button>` : ''}
           </div>`
        : '';

    return `
        <article class="blog-post-row ${post.pinned ? 'is-pinned' : ''}" onclick="openBlogPost('${escapeHtml(post.slug || post.id)}')">
            <div class="blog-post-main">
                <div class="blog-post-content">
                    <div class="blog-post-badges">
                        <span class="blog-cat-badge">${cat.label}</span>
                        ${post.pinned ? '<span class="blog-pin-badge">📌 Ghim</span>' : ''}
                        ${post.status === 'draft' ? '<span class="blog-draft-badge">📝 Nháp</span>' : ''}
                    </div>
                    <h2 class="blog-post-title">${escapeHtml(post.title)}</h2>
                    ${post.excerpt ? `<p class="blog-post-excerpt">${escapeHtml(post.excerpt)}</p>` : ''}
                </div>
                ${thumbHtml}
            </div>
            <div class="blog-post-footer">
                <div class="blog-post-author">
                    <img src="${escapeHtml(post.authorAvatar || '/icon/icon48.png')}" alt="" referrerpolicy="no-referrer">
                    <span class="blog-post-author-name">${escapeHtml(post.authorName)}</span>
                    ${roleInfo.text ? `<span class="blog-role-badge ${roleInfo.cls}">${roleInfo.text}</span>` : ''}
                    <span class="blog-post-date">· ${formatDateVi(post.publishedAt || post.createdAt)} · ${post.readingTimeMin || 1} phút đọc</span>
                </div>
                <div class="blog-post-footer-right">
                    <div class="blog-post-metrics">
                        <span title="Lượt xem">👁️ ${post.viewsCount || 0}</span>
                        <span title="Lượt tim">${post.likedByMe ? '❤️' : '🤍'} ${post.likesCount || 0}</span>
                        <span title="Bình luận">💬 ${post.commentsCount || 0}</span>
                    </div>
                    ${staffHtml}
                </div>
            </div>
        </article>`;
}

// ==========================================================================
// ARTICLE READER, LIKES, TOC & LIGHTBOX
// ==========================================================================

function renderCurrentArticle() {
    if (!currentPost) return;
    const p = currentPost;
    const cat = CATEGORY_META[p.category] || CATEGORY_META.general;
    const roleInfo = roleLabelInfo(p.authorRole);

    document.title = `${p.title} — Blog Hoidap247 Automation`;

    const coverWrap = document.getElementById('articleCoverWrap');
    const coverImg = document.getElementById('articleCoverImg');
    if (p.coverImage) {
        coverImg.src = p.coverImage;
        coverWrap.style.display = 'block';
    } else {
        coverWrap.style.display = 'none';
    }

    document.getElementById('articleBadgesRow').innerHTML = `
        <span class="blog-cat-badge">${cat.label}</span>
        ${p.pinned ? '<span class="blog-pin-badge">📌 Ghim</span>' : ''}
        ${p.status === 'draft' ? '<span class="blog-draft-badge">📝 Nháp</span>' : ''}
    `;

    document.getElementById('articleTitle').textContent = p.title;

    // Chỉ hiện excerpt nếu không bị trùng y nguyên phần mở đầu của nội dung bài viết
    const excerptEl = document.getElementById('articleExcerpt');
    const plainStart = String(p.contentHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const cleanExcerpt = String(p.excerpt || '').trim();
    const isDuplicateStart = cleanExcerpt && plainStart && cleanExcerpt.startsWith(plainStart.slice(0, 35));
    if (cleanExcerpt && !isDuplicateStart) {
        excerptEl.textContent = cleanExcerpt;
        excerptEl.style.display = 'block';
    } else {
        excerptEl.textContent = '';
        excerptEl.style.display = 'none';
    }

    document.getElementById('articleAuthorAvatar').src = p.authorAvatar || '/icon/icon48.png';
    document.getElementById('articleAuthorName').textContent = p.authorName || 'Admin';
    const roleEl = document.getElementById('articleAuthorRoleBadge');
    roleEl.textContent = roleInfo.text;
    roleEl.className = `blog-role-badge ${roleInfo.cls}`;

    document.getElementById('articleDateMeta').textContent = `${formatDateVi(p.publishedAt || p.createdAt, true)} · ${p.readingTimeMin || 1} phút đọc`;
    document.getElementById('articleViewsCount').textContent = p.viewsCount || 0;
    document.getElementById('articleLikesBtnCount').textContent = p.likesCount || 0;
    document.getElementById('articleCommentsStat').textContent = p.commentsCount || 0;
    document.getElementById('commentsHeaderCount').textContent = p.commentsCount || 0;

    const likeBtn = document.getElementById('articleLikeBtn');
    likeBtn.classList.toggle('is-liked', Boolean(p.likedByMe));
    likeBtn.querySelector('.heart-ico').textContent = p.likedByMe ? '❤️' : '🤍';

    const ownerActions = document.getElementById('articleOwnerActions');
    if (p.canEdit || p.canDelete) {
        ownerActions.style.display = 'flex';
        ownerActions.innerHTML = `
            ${p.canEdit ? `<button type="button" class="studio-btn" onclick="editPostById('${escapeHtml(p.id)}')">✏️ Chỉnh sửa</button>` : ''}
            ${p.canDelete ? `<button type="button" class="btn-blog-danger" onclick="deletePostById('${escapeHtml(p.id)}')">🗑️ Xóa bài</button>` : ''}
        `;
    } else {
        ownerActions.style.display = 'none';
        ownerActions.innerHTML = '';
    }

    const bodyEl = document.getElementById('articleBody');
    bodyEl.innerHTML = p.contentHtml || '';
    enhanceArticleBody(bodyEl);
    buildArticleToc(bodyEl);

    const tagsRow = document.getElementById('articleTagsRow');
    tagsRow.innerHTML = (Array.isArray(p.tags) ? p.tags : []).map(tag =>
        `<span class="article-tag-chip">#${escapeHtml(tag)}</span>`
    ).join('');
}

function enhanceArticleBody(container) {
    if (!container) return;
    container.querySelectorAll('img').forEach(img => {
        img.addEventListener('click', () => openArticleImageLightbox(img.src));
    });
    container.querySelectorAll('pre').forEach(pre => {
        if (pre.querySelector('.code-copy-btn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'code-copy-btn';
        btn.textContent = '📋 Copy';
        btn.onclick = () => {
            const code = pre.querySelector('code')?.textContent || pre.textContent || '';
            navigator.clipboard.writeText(code).then(() => {
                btn.textContent = '✅ Đã copy';
                setTimeout(() => { btn.textContent = '📋 Copy'; }, 1800);
            }).catch(() => {});
        };
        pre.appendChild(btn);
    });
}

function buildArticleToc(container) {
    const tocWrap = document.getElementById('articleTocWrap');
    const tocList = document.getElementById('articleTocList');
    const headings = Array.from(container.querySelectorAll('h1, h2, h3, h4'));
    if (headings.length < 2) {
        tocWrap.style.display = 'none';
        tocList.innerHTML = '';
        return;
    }
    tocWrap.style.display = 'block';
    tocList.innerHTML = headings.map((h, i) => {
        const id = h.id || `sec-${i + 1}`;
        h.id = id;
        const lvl = h.tagName.toLowerCase().replace('h', '');
        return `<a class="article-toc-link lvl-${lvl}" href="#${escapeHtml(id)}">${escapeHtml(h.textContent.trim())}</a>`;
    }).join('');
}

function openArticleImageLightbox(src) {
    if (!src) return;
    document.getElementById('blogLightboxImg').src = src;
    document.getElementById('blogLightboxOverlay').classList.add('open');
}
window.openArticleImageLightbox = openArticleImageLightbox;

function closeBlogLightbox() {
    document.getElementById('blogLightboxOverlay').classList.remove('open');
}
window.closeBlogLightbox = closeBlogLightbox;

async function toggleCurrentPostLike() {
    if (!currentPost) return;
    if (!blogUser) {
        showBlogToast('Đăng nhập để thả tim bài viết!');
        blogSignIn();
        return;
    }
    try {
        const res = await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(currentPost.id)}/like`, { method: 'POST' }, true);
        currentPost.likedByMe = res.liked;
        currentPost.likesCount = res.likesCount;
        document.getElementById('articleLikesBtnCount').textContent = res.likesCount;
        const likeBtn = document.getElementById('articleLikeBtn');
        likeBtn.classList.toggle('is-liked', Boolean(res.liked));
        likeBtn.querySelector('.heart-ico').textContent = res.liked ? '❤️' : '🤍';
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.toggleCurrentPostLike = toggleCurrentPostLike;

function copyCurrentPostLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
        showBlogToast('🔗 Đã sao chép liên kết bài viết!');
    }).catch(() => {});
}
window.copyCurrentPostLink = copyCurrentPostLink;

// ==========================================================================
// COMMENTS, REPLIES, LIKE COMMENT, DELETE & QUICK CHAT BAN
// ==========================================================================

function updateCommentComposerState() {
    const banBox = document.getElementById('commentBanNotice');
    const loginPrompt = document.getElementById('commentLoginPrompt');
    const composer = document.getElementById('commentComposerBox');
    const avatar = document.getElementById('commentUserAvatar');

    if (!blogUser) {
        if (banBox) banBox.style.display = 'none';
        if (composer) composer.style.display = 'none';
        if (loginPrompt) loginPrompt.style.display = 'flex';
        return;
    }

    if (loginPrompt) loginPrompt.style.display = 'none';
    if (blogMe?.blogChatBanned) {
        if (composer) composer.style.display = 'none';
        if (banBox) {
            const untilText = blogMe.blogChatBanUntil
                ? `đến ${formatDateVi(blogMe.blogChatBanUntil, true)}`
                : 'vĩnh viễn';
            const reasonText = blogMe.blogChatBanReason ? `<br>Lý do: <b>${escapeHtml(blogMe.blogChatBanReason)}</b>` : '';
            banBox.innerHTML = `🔇 <b>Bạn đang bị cấm bình luận (${untilText}).</b>${reasonText}`;
            banBox.style.display = 'block';
        }
        return;
    }

    if (banBox) banBox.style.display = 'none';
    if (composer) composer.style.display = 'flex';
    if (avatar) avatar.src = blogUser.photoURL || '/icon/icon48.png';
}

async function loadPostComments(postId) {
    updateCommentComposerState();
    const listEl = document.getElementById('commentsList');
    listEl.innerHTML = '<div style="color:var(--text-muted); font-size:13px;">Đang tải bình luận...</div>';
    try {
        const res = await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(postId)}/comments`);
        currentComments = Array.isArray(res.items) ? res.items : [];
        renderCommentsList();
    } catch (err) {
        listEl.innerHTML = `<div style="color:#fda4af; font-size:13px;">Không tải được bình luận: ${escapeHtml(err.message)}</div>`;
    }
}

function renderCommentsList() {
    const listEl = document.getElementById('commentsList');
    const total = currentComments.length;
    document.getElementById('articleCommentsStat').textContent = total;
    document.getElementById('commentsHeaderCount').textContent = total;

    if (!total) {
        listEl.innerHTML = '<div style="color:var(--text-muted); font-size:13.5px; padding:12px 0;">Chưa có bình luận nào. Hãy là người đầu tiên chia sẻ cảm nghĩ!</div>';
        return;
    }

    const roots = currentComments.filter(c => !c.parentId);
    const repliesByParent = new Map();
    for (const c of currentComments) {
        if (!c.parentId) continue;
        if (!repliesByParent.has(c.parentId)) repliesByParent.set(c.parentId, []);
        repliesByParent.get(c.parentId).push(c);
    }

    listEl.innerHTML = roots.map(root => {
        const replies = repliesByParent.get(root.id) || [];
        return `
            <div class="comment-thread" id="thread-${escapeHtml(root.id)}">
                ${renderSingleCommentHtml(root, false)}
                ${replies.map(r => renderSingleCommentHtml(r, true)).join('')}
            </div>`;
    }).join('');
}

function renderSingleCommentHtml(cmt, isReply) {
    const roleInfo = roleLabelInfo(cmt.authorRole, cmt.authorIsPro);
    const showReplyBtn = Boolean(!blogMe?.blogChatBanned);
    const showBanBtn = Boolean(isAdminUser() && cmt.uid && cmt.uid !== blogUser?.uid);

    return `
        <div class="comment-item ${isReply ? 'is-reply' : ''}" id="comment-${escapeHtml(cmt.id)}">
            <div class="comment-row">
                <img src="${escapeHtml(cmt.authorAvatar || '/icon/icon48.png')}" alt="" class="comment-avatar" referrerpolicy="no-referrer">
                <div class="comment-body-col">
                    <div class="comment-author-line">
                        <span class="comment-author-name">${escapeHtml(cmt.authorName)}</span>
                        ${roleInfo.text ? `<span class="blog-role-badge ${roleInfo.cls}">${roleInfo.text}</span>` : ''}
                        <span class="comment-time">${formatDateVi(cmt.createdAt, true)}</span>
                    </div>
                    <div class="comment-text">${isReply && cmt.replyToName ? `<span class="comment-reply-tag">@${escapeHtml(cmt.replyToName)}</span>` : ''}${escapeHtml(cmt.content)}</div>
                    <div class="comment-actions">
                        <button type="button" class="cmt-act-btn ${cmt.likedByMe ? 'is-liked' : ''}" onclick="toggleCommentLike('${escapeHtml(cmt.id)}')">
                            <span>${cmt.likedByMe ? '❤️' : '🤍'}</span>
                            <span>${cmt.likesCount || 0}</span>
                        </button>
                        ${showReplyBtn ? `<button type="button" class="cmt-act-btn" onclick="openReplyBox('${escapeHtml(cmt.id)}', '${escapeHtml(cmt.authorName)}')">💬 Trả lời</button>` : ''}
                        ${cmt.canDelete ? `<button type="button" class="cmt-act-btn is-danger" onclick="deleteBlogComment('${escapeHtml(cmt.id)}')">🗑️ Xóa</button>` : ''}
                        ${showBanBtn ? `<button type="button" class="cmt-act-btn is-danger" onclick="openBlogChatBanModal('${escapeHtml(cmt.uid)}', '${escapeHtml(cmt.authorName)}')">🔇 Cấm chat</button>` : ''}
                    </div>
                    <div id="replySlot-${escapeHtml(cmt.id)}"></div>
                </div>
            </div>
        </div>`;
}

function appendCommentEmoji(emoji) {
    const input = document.getElementById('commentInput');
    if (!input) return;
    input.value = `${input.value}${emoji}`;
    input.focus();
}
window.appendCommentEmoji = appendCommentEmoji;

async function submitBlogComment(parentId = '') {
    if (!currentPost) return;
    if (!blogUser) {
        showBlogToast('Vui lòng đăng nhập để bình luận!');
        blogSignIn();
        return;
    }

    const input = parentId
        ? document.getElementById(`replyInput-${parentId}`)
        : document.getElementById('commentInput');
    const content = input?.value.trim() || '';
    if (!content) {
        showBlogToast('Vui lòng nhập nội dung bình luận.');
        return;
    }

    try {
        const res = await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(currentPost.id)}/comments`, {
            method: 'POST',
            body: JSON.stringify({ content, ...(parentId ? { parentId } : {}) })
        }, true);

        if (input) input.value = '';
        if (parentId) {
            const slot = document.getElementById(`replySlot-${parentId}`);
            if (slot) slot.innerHTML = '';
        }
        currentComments.push(res.comment);
        currentPost.commentsCount = (currentPost.commentsCount || 0) + 1;
        renderCommentsList();
        showBlogToast('💬 Đã gửi bình luận!');
    } catch (err) {
        if (err.data?.chatBanned) {
            await syncUserProfileFromServer();
            updateCommentComposerState();
        }
        showBlogToast(err.message);
    }
}
window.submitBlogComment = submitBlogComment;

function openReplyBox(commentId, targetName) {
    if (!blogUser) {
        showBlogToast('Đăng nhập để trả lời bình luận!');
        blogSignIn();
        return;
    }
    const slot = document.getElementById(`replySlot-${commentId}`);
    if (!slot) return;
    if (slot.innerHTML.trim()) {
        slot.innerHTML = '';
        return;
    }
    slot.innerHTML = `
        <div class="reply-inline-box">
            <textarea id="replyInput-${escapeHtml(commentId)}" rows="2" maxlength="2000" placeholder="Trả lời @${escapeHtml(targetName)}..."></textarea>
            <button type="button" class="btn-blog-primary" onclick="submitBlogComment('${escapeHtml(commentId)}')">Gửi</button>
        </div>`;
    document.getElementById(`replyInput-${commentId}`)?.focus();
}
window.openReplyBox = openReplyBox;

async function toggleCommentLike(commentId) {
    if (!blogUser) {
        showBlogToast('Đăng nhập để thích bình luận!');
        blogSignIn();
        return;
    }
    try {
        const res = await blogFetch(`/api/v2/blog/comments/${encodeURIComponent(commentId)}/like`, { method: 'POST' }, true);
        const target = currentComments.find(c => c.id === commentId);
        if (target) {
            target.likedByMe = res.liked;
            target.likesCount = res.likesCount;
            renderCommentsList();
        }
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.toggleCommentLike = toggleCommentLike;

async function deleteBlogComment(commentId) {
    if (!confirm('Bạn có chắc muốn xóa bình luận này?')) return;
    try {
        const res = await blogFetch(`/api/v2/blog/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' }, true);
        const removed = new Set(res.deletedIds || [commentId]);
        currentComments = currentComments.filter(c => !removed.has(c.id));
        if (currentPost) currentPost.commentsCount = res.commentsCount ?? currentComments.length;
        renderCommentsList();
        showBlogToast('🗑️ Đã xóa bình luận.');
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.deleteBlogComment = deleteBlogComment;

function openBlogChatBanModal(uid, authorName) {
    quickBanTargetUid = uid;
    document.getElementById('banModalUserLabel').innerHTML = `Người dùng: <b>${escapeHtml(authorName)}</b> (UID: <code>${escapeHtml(uid)}</code>)`;
    document.getElementById('blogBanReasonInput').value = '';
    document.getElementById('blogChatBanModal').classList.add('active');
    document.getElementById('blogChatBanModal').style.display = 'flex';
}
window.openBlogChatBanModal = openBlogChatBanModal;

function closeBlogChatBanModal() {
    quickBanTargetUid = null;
    const m = document.getElementById('blogChatBanModal');
    if (m) m.style.display = 'none';
}
window.closeBlogChatBanModal = closeBlogChatBanModal;

async function confirmBlogChatBan() {
    if (!quickBanTargetUid) return;
    const dur = document.getElementById('blogBanDurationSelect').value;
    const reason = document.getElementById('blogBanReasonInput').value.trim();
    const now = Date.now();
    const hoursMap = { '24h': 24, '3d': 72, '7d': 168, '30d': 720 };
    const blogChatBanUntil = dur === 'forever' ? null : new Date(now + (hoursMap[dur] || 168) * 3600_000).toISOString();

    const btn = document.getElementById('confirmBlogChatBanBtn');
    btn.disabled = true;
    try {
        await blogFetch(`/api/v2/admin/users/${encodeURIComponent(quickBanTargetUid)}`, {
            method: 'PATCH',
            body: JSON.stringify({
                blogChatBanned: true,
                blogChatBanReason: reason,
                blogChatBanUntil
            })
        }, true);
        closeBlogChatBanModal();
        showBlogToast('🔇 Đã cấm chat người dùng thành công.');
    } catch (err) {
        showBlogToast(err.message);
    } finally {
        btn.disabled = false;
    }
}
window.confirmBlogChatBan = confirmBlogChatBan;

// ==========================================================================
// BLOG STUDIO EDITOR (RICH TOOLS, UNLIMITED IMAGES, MEDIA DRAWER)
// ==========================================================================

function slugifyClient(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);
}

function openBlogStudio(post = null) {
    if (!isStaff()) {
        showBlogToast('Chỉ Admin hoặc Cộng tác viên mới có quyền viết bài.');
        return;
    }
    editingPostId = post ? post.id : null;
    studioMediaItems = [];
    studioIsSourceMode = false;
    studioIsSplitMode = false;
    studioLastAiResult = null;
    studioBeforeAiHtml = null;

    document.getElementById('studioModeTitle').textContent = post ? '✏️ Chỉnh sửa bài viết' : '✍️ Soạn bài Blog mới';
    document.getElementById('postTitleInput').value = post?.title || '';
    document.getElementById('postSlugInput').value = post?.slug || '';
    document.getElementById('postSlugInput').dataset.manual = post?.slug ? '1' : '';
    document.getElementById('postCategoryInput').value = post?.category || 'update';
    document.getElementById('postTagsInput').value = Array.isArray(post?.tags) ? post.tags.join(', ') : '';
    document.getElementById('postExcerptInput').value = post?.excerpt || '';
    document.getElementById('postCoverInput').value = post?.coverImage || '';
    document.getElementById('postPinnedInput').checked = Boolean(post?.pinned);

    const editor = document.getElementById('postRichEditor');
    const source = document.getElementById('postHtmlSource');
    editor.innerHTML = post?.contentHtml || '<p></p>';
    source.value = editor.innerHTML;
    editor.style.display = 'block';
    source.style.display = 'none';
    document.getElementById('studioSplitPreview').style.display = 'none';
    document.getElementById('studioSettingsDrawer').style.display = 'none';
    document.getElementById('studioSettingsToggleBtn').classList.remove('active');
    document.getElementById('studioSourceBtn').classList.remove('active');
    document.getElementById('studioPreviewBtn').classList.remove('active');
    document.getElementById('aiStudioResultBox').style.display = 'none';
    document.getElementById('aiStudioStatus').style.display = 'none';
    document.getElementById('aiStudioUndoBtn').style.display = 'none';
    hideImagePopover();

    // Hydrate existing mediaIds + inline images into Media Drawer
    const seenUrls = new Set();
    const pushMedia = (url, id = '') => {
        if (!url || seenUrls.has(url)) return;
        seenUrls.add(url);
        const extractedId = id || (url.match(/\/api\/v2\/blog\/media\/(bm_[A-Za-z0-9_-]+)/)?.[1] || '');
        studioMediaItems.push({ id: extractedId, url, fileName: extractedId || 'image' });
    };
    if (post?.coverImage) pushMedia(post.coverImage);
    editor.querySelectorAll('img').forEach(img => pushMedia(img.src));
    renderMediaDrawer();
    updateStudioLiveStats();

    document.getElementById('blogStudioOverlay').style.display = 'flex';
    document.body.style.overflow = 'hidden';
    loadBlogAiModels();
}
window.openBlogStudio = openBlogStudio;

function closeBlogStudio() {
    document.getElementById('blogStudioOverlay').style.display = 'none';
    document.body.style.overflow = '';
    hideImagePopover();
}
window.closeBlogStudio = closeBlogStudio;

async function editPostById(id) {
    try {
        const res = await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(id)}`, {}, true);
        openBlogStudio(res.post);
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.editPostById = editPostById;

async function deletePostById(id) {
    if (!confirm('Bạn có chắc muốn xóa vĩnh viễn bài viết này cùng toàn bộ bình luận?')) return;
    try {
        await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(id)}`, { method: 'DELETE' }, true);
        showBlogToast('🗑️ Đã xóa bài viết.');
        if (currentPost && currentPost.id === id) {
            navigateToBlogFeed();
        } else {
            loadBlogFeed();
        }
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.deletePostById = deletePostById;

function onStudioTitleInput() {
    const slugEl = document.getElementById('postSlugInput');
    if (!slugEl.dataset.manual) {
        slugEl.value = slugifyClient(document.getElementById('postTitleInput').value);
    }
}
window.onStudioTitleInput = onStudioTitleInput;

function getEditorHtml() {
    if (studioIsSourceMode) {
        return document.getElementById('postHtmlSource').value;
    }
    return document.getElementById('postRichEditor').innerHTML;
}

function setEditorHtml(html) {
    const editor = document.getElementById('postRichEditor');
    const source = document.getElementById('postHtmlSource');
    editor.innerHTML = html;
    source.value = html;
    if (studioIsSplitMode) {
        document.getElementById('studioSplitPreview').innerHTML = html;
    }
    updateStudioLiveStats();
}

function updateStudioLiveStats() {
    const html = getEditorHtml();
    const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    const words = text ? text.split(' ').filter(Boolean).length : 0;
    const imgCount = (html.match(/<img\b/gi) || []).length;
    document.getElementById('studioLiveStats').textContent = `${words} từ · ${imgCount} ảnh`;
    if (studioIsSplitMode) {
        document.getElementById('studioSplitPreview').innerHTML = html;
    }
}

function execEditorCmd(cmd, value = null) {
    if (studioIsSourceMode) return;
    document.getElementById('postRichEditor').focus();
    document.execCommand(cmd, false, value);
    updateStudioLiveStats();
}
window.execEditorCmd = execEditorCmd;

function applyBlockFormat(tag) {
    execEditorCmd('formatBlock', `<${tag}>`);
}
window.applyBlockFormat = applyBlockFormat;

function insertHtmlAtCursor(html) {
    const editor = document.getElementById('postRichEditor');
    if (studioIsSourceMode) {
        const src = document.getElementById('postHtmlSource');
        const start = src.selectionStart || src.value.length;
        src.value = src.value.slice(0, start) + html + src.value.slice(src.selectionEnd || start);
        updateStudioLiveStats();
        return;
    }
    editor.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
        document.execCommand('insertHTML', false, html);
    } else {
        editor.insertAdjacentHTML('beforeend', html);
    }
    updateStudioLiveStats();
}

function insertInlineCode() {
    const sel = window.getSelection();
    const text = sel ? sel.toString() : '';
    insertHtmlAtCursor(`<code>${escapeHtml(text || 'code')}</code>`);
}
window.insertInlineCode = insertInlineCode;

function insertChecklist() {
    insertHtmlAtCursor(`<ul class="blog-checklist"><li data-checked="false">Mục cần làm 1</li><li data-checked="true">Mục đã hoàn thành</li></ul><p><br></p>`);
}
window.insertChecklist = insertChecklist;

function openCalloutPrompt() {
    const kind = prompt('Chọn loại Callout (note / tip / warning / danger):', 'tip');
    if (kind === null) return;
    const safeKind = ['note', 'tip', 'warning', 'danger'].includes(kind.trim().toLowerCase()) ? kind.trim().toLowerCase() : 'tip';
    const cls = safeKind === 'note' ? '' : ` is-${safeKind}`;
    const icon = safeKind === 'tip' ? '💡 Mẹo hay' : (safeKind === 'warning' ? '⚠️ Lưu ý' : (safeKind === 'danger' ? '🚨 Cảnh báo' : 'ℹ️ Ghi chú'));
    insertHtmlAtCursor(`<div class="blog-callout${cls}"><b>${icon}:</b> Nhập nội dung ghi chú tại đây...</div><p><br></p>`);
}
window.openCalloutPrompt = openCalloutPrompt;

function openCodeBlockPrompt() {
    const lang = prompt('Ngôn ngữ lập trình (js, python, cpp, html, css, bash, sql):', 'javascript');
    if (lang === null) return;
    const cleanLang = (lang.trim() || 'text').replace(/[^a-z0-9_-]/gi, '');
    insertHtmlAtCursor(`<pre><code class="language-${escapeHtml(cleanLang)}">// Nhập mã nguồn ${escapeHtml(cleanLang)} tại đây\n</code></pre><p><br></p>`);
}
window.openCodeBlockPrompt = openCodeBlockPrompt;

function openTablePrompt() {
    const raw = prompt('Nhập số dòng x cột (ví dụ 3x3):', '3x3');
    if (!raw) return;
    const m = raw.match(/(\d+)\s*[x×,]\s*(\d+)/i);
    const rows = Math.max(1, Math.min(12, parseInt(m?.[1], 10) || 3));
    const cols = Math.max(1, Math.min(8, parseInt(m?.[2], 10) || 3));
    let thead = '<thead><tr>' + Array.from({ length: cols }, (_, i) => `<th>Cột ${i + 1}</th>`).join('') + '</tr></thead>';
    let tbody = '<tbody>' + Array.from({ length: rows }, () => '<tr>' + Array.from({ length: cols }, () => '<td>Nội dung</td>').join('') + '</tr>').join('') + '</tbody>';
    insertHtmlAtCursor(`<table>${thead}${tbody}</table><p><br></p>`);
}
window.openTablePrompt = openTablePrompt;

function insertBlockquote() {
    const sel = window.getSelection()?.toString() || 'Trích dẫn nổi bật...';
    insertHtmlAtCursor(`<blockquote>${escapeHtml(sel)}</blockquote><p><br></p>`);
}
window.insertBlockquote = insertBlockquote;

function insertLinkPrompt() {
    const url = prompt('Nhập URL liên kết (https://...):', 'https://');
    if (!url || !/^https?:\/\//i.test(url.trim()) && !url.trim().startsWith('/')) return;
    const sel = window.getSelection()?.toString() || url.trim();
    insertHtmlAtCursor(`<a href="${escapeHtml(url.trim())}" target="_blank" rel="noopener noreferrer">${escapeHtml(sel)}</a>`);
}
window.insertLinkPrompt = insertLinkPrompt;

function insertDetailsBlock() {
    insertHtmlAtCursor(`<details class="blog-details" open><summary>📌 Bấm để xem chi tiết</summary><p>Nội dung bên trong khối thu gọn...</p></details><p><br></p>`);
}
window.insertDetailsBlock = insertDetailsBlock;

function insertHrDivider() {
    insertHtmlAtCursor('<hr><p><br></p>');
}
window.insertHrDivider = insertHrDivider;

function toggleFindReplaceBar() {
    const bar = document.getElementById('studioFindBar');
    bar.style.display = bar.style.display === 'none' ? 'flex' : 'none';
}
window.toggleFindReplaceBar = toggleFindReplaceBar;

function runEditorFindReplace(replaceAll) {
    const find = document.getElementById('findTextInput').value;
    const rep = document.getElementById('replaceTextInput').value;
    if (!find) return;
    const html = getEditorHtml();
    const next = replaceAll ? html.split(find).join(rep) : html.replace(find, rep);
    setEditorHtml(next);
    showBlogToast(replaceAll ? '🔍 Đã thay thế tất cả.' : '🔍 Đã thay thế 1 vị trí.');
}
window.runEditorFindReplace = runEditorFindReplace;

function toggleStudioHtmlSource() {
    const editor = document.getElementById('postRichEditor');
    const source = document.getElementById('postHtmlSource');
    const btn = document.getElementById('studioSourceBtn');
    studioIsSourceMode = !studioIsSourceMode;
    if (studioIsSourceMode) {
        source.value = editor.innerHTML;
        editor.style.display = 'none';
        source.style.display = 'block';
        hideImagePopover();
    } else {
        editor.innerHTML = source.value;
        source.style.display = 'none';
        editor.style.display = 'block';
    }
    btn.classList.toggle('active', studioIsSourceMode);
    updateStudioLiveStats();
}
window.toggleStudioHtmlSource = toggleStudioHtmlSource;

function toggleStudioSettings() {
    const drawer = document.getElementById('studioSettingsDrawer');
    const btn = document.getElementById('studioSettingsToggleBtn');
    const show = drawer.style.display === 'none';
    drawer.style.display = show ? 'flex' : 'none';
    btn.classList.toggle('active', show);
}
window.toggleStudioSettings = toggleStudioSettings;

function toggleStudioPreviewMode() {
    const preview = document.getElementById('studioSplitPreview');
    const btn = document.getElementById('studioPreviewBtn');
    studioIsSplitMode = !studioIsSplitMode;
    preview.style.display = studioIsSplitMode ? 'block' : 'none';
    btn.classList.toggle('active', studioIsSplitMode);
    if (studioIsSplitMode) preview.innerHTML = getEditorHtml();
}
window.toggleStudioPreviewMode = toggleStudioPreviewMode;

function toggleStudioAiPanel() {
    const ws = document.querySelector('.studio-workspace');
    const btn = document.getElementById('studioAiToggleBtn');
    const collapsed = ws.classList.toggle('ai-collapsed');
    btn.classList.toggle('active', !collapsed);
}
window.toggleStudioAiPanel = toggleStudioAiPanel;

// ==========================================================================
// UNLIMITED IMAGE UPLOAD (MULTI-SELECT, DRAG-DROP, CTRL+V PASTE, MEDIA DRAWER)
// ==========================================================================

function triggerUnlimitedMediaUpload() {
    document.getElementById('blogMediaMultiInput')?.click();
}
window.triggerUnlimitedMediaUpload = triggerUnlimitedMediaUpload;

function triggerCoverUpload() {
    document.getElementById('blogCoverFileInput')?.click();
}
window.triggerCoverUpload = triggerCoverUpload;

function toggleMediaDrawer() {
    const drawer = document.getElementById('studioMediaDrawer');
    drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
    renderMediaDrawer();
}
window.toggleMediaDrawer = toggleMediaDrawer;

function renderMediaDrawer() {
    const grid = document.getElementById('mediaDrawerGrid');
    const cnt = document.getElementById('mediaDrawerCount');
    if (cnt) cnt.textContent = studioMediaItems.length;
    if (!grid) return;
    if (!studioMediaItems.length) {
        grid.innerHTML = '<div style="grid-column:1/-1; color:#94a3b8; font-size:12px;">Chưa có ảnh nào. Bấm "+ Tải thêm nhiều ảnh" hoặc kéo thả / Ctrl+V trực tiếp vào trình soạn thảo (không giới hạn số lượng).</div>';
        return;
    }
    grid.innerHTML = studioMediaItems.map((m, idx) => `
        <div class="media-thumb-card">
            <img src="${escapeHtml(m.url)}" alt="${escapeHtml(m.fileName)}">
            <div class="media-thumb-actions">
                <button type="button" onclick="insertImageFromLibrary(${idx})">+ Chèn</button>
                <button type="button" onclick="setCoverFromLibrary(${idx})">🖼️ Bìa</button>
            </div>
        </div>`).join('');
}

function insertImageFromLibrary(idx) {
    const item = studioMediaItems[idx];
    if (!item) return;
    insertHtmlAtCursor(`<figure class="blog-figure"><img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.fileName)}" loading="lazy"><figcaption>Chú thích ảnh</figcaption></figure><p><br></p>`);
}
window.insertImageFromLibrary = insertImageFromLibrary;

function setCoverFromLibrary(idx) {
    const item = studioMediaItems[idx];
    if (!item) return;
    document.getElementById('postCoverInput').value = item.url;
    showBlogToast('🖼️ Đã đặt làm ảnh bìa bài viết!');
}
window.setCoverFromLibrary = setCoverFromLibrary;

function prepareImageFileForUpload(file) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type?.startsWith('image/')) {
            return reject(new Error('Tệp không phải hình ảnh.'));
        }
        // Giữ nguyên GIF động hoặc ảnh <= 2.5MB (không làm mất animation)
        if (file.type === 'image/gif' || file.size <= 2_500_000) {
            return resolve(file);
        }
        if (file.size > 25 * 1024 * 1024) {
            return reject(new Error(`Ảnh "${file.name}" vượt quá 25MB.`));
        }
        const reader = new FileReader();
        reader.onerror = () => resolve(file);
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => resolve(file);
            img.onload = () => {
                const maxDim = 1800;
                let { width, height } = img;
                if (width > maxDim || height > maxDim) {
                    const ratio = Math.min(maxDim / width, maxDim / height);
                    width = Math.max(1, Math.round(width * ratio));
                    height = Math.max(1, Math.round(height * ratio));
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                canvas.toBlob(blob => {
                    if (!blob) return resolve(file);
                    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
                    resolve(new File([blob], (file.name || 'image').replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type }));
                }, 'image/webp', 0.88);
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

async function uploadSingleBlogImage(file) {
    const prepared = await prepareImageFileForUpload(file);
    const form = new FormData();
    form.append('file', prepared, prepared.name || 'image.webp');
    const res = await blogFetch('/api/v2/blog/media', { method: 'POST', body: form }, true);
    studioMediaItems.push({ id: res.id, url: res.url, fileName: res.fileName || prepared.name });
    renderMediaDrawer();
    return res;
}

async function handleUnlimitedMediaFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f && f.type?.startsWith('image/'));
    if (!files.length) return;
    showBlogToast(`⏳ Đang tải lên ${files.length} ảnh...`);
    let uploaded = 0;
    for (const file of files) {
        try {
            const res = await uploadSingleBlogImage(file);
            insertHtmlAtCursor(`<figure class="blog-figure"><img src="${escapeHtml(res.url)}" alt="${escapeHtml(res.fileName || '')}" loading="lazy"><figcaption></figcaption></figure><p><br></p>`);
            uploaded++;
        } catch (err) {
            showBlogToast(`Lỗi tải ảnh ${file.name}: ${err.message}`);
        }
    }
    if (uploaded > 0) {
        showBlogToast(`✅ Đã tải và chèn ${uploaded} ảnh thành công!`);
    }
}
window.handleUnlimitedMediaFiles = handleUnlimitedMediaFiles;

async function handleCoverUploadFile(file) {
    if (!file) return;
    try {
        showBlogToast('⏳ Đang tải ảnh bìa...');
        const res = await uploadSingleBlogImage(file);
        document.getElementById('postCoverInput').value = res.url;
        showBlogToast('✅ Đã tải ảnh bìa thành công!');
    } catch (err) {
        showBlogToast(err.message);
    }
}
window.handleCoverUploadFile = handleCoverUploadFile;

// Floating Image Popover
function showImagePopoverFor(img) {
    studioSelectedImg = img;
    const pop = document.getElementById('imageFloatPopover');
    const rect = img.getBoundingClientRect();
    pop.style.display = 'flex';
    pop.style.top = `${Math.max(60, rect.top - 44)}px`;
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 420, rect.left))}px`;
}

function hideImagePopover() {
    studioSelectedImg = null;
    const pop = document.getElementById('imageFloatPopover');
    if (pop) pop.style.display = 'none';
}

function resizeSelectedImage(widthPct) {
    if (!studioSelectedImg) return;
    studioSelectedImg.style.width = widthPct;
    studioSelectedImg.style.maxWidth = '100%';
    updateStudioLiveStats();
}
window.resizeSelectedImage = resizeSelectedImage;

function alignSelectedImage(align) {
    if (!studioSelectedImg) return;
    const fig = studioSelectedImg.closest('figure.blog-figure') || studioSelectedImg.parentElement;
    if (fig) {
        fig.classList.remove('align-left', 'align-right');
        if (align === 'left') fig.classList.add('align-left');
        else if (align === 'right') fig.classList.add('align-right');
        fig.style.textAlign = align;
    }
    updateStudioLiveStats();
}
window.alignSelectedImage = alignSelectedImage;

function editSelectedImageCaption() {
    if (!studioSelectedImg) return;
    let fig = studioSelectedImg.closest('figure.blog-figure');
    let cap = fig?.querySelector('figcaption');
    const next = prompt('Nhập chú thích ảnh:', cap?.textContent || '');
    if (next === null) return;
    if (!fig) {
        fig = document.createElement('figure');
        fig.className = 'blog-figure';
        studioSelectedImg.replaceWith(fig);
        fig.appendChild(studioSelectedImg);
    }
    if (!cap) {
        cap = document.createElement('figcaption');
        fig.appendChild(cap);
    }
    cap.textContent = next.trim();
    updateStudioLiveStats();
}
window.editSelectedImageCaption = editSelectedImageCaption;

function setSelectedImageAsCover() {
    if (!studioSelectedImg) return;
    document.getElementById('postCoverInput').value = studioSelectedImg.src;
    showBlogToast('🖼️ Đã đặt ảnh này làm ảnh bìa!');
}
window.setSelectedImageAsCover = setSelectedImageAsCover;

function removeSelectedImage() {
    if (!studioSelectedImg) return;
    const fig = studioSelectedImg.closest('figure.blog-figure');
    if (fig) fig.remove();
    else studioSelectedImg.remove();
    hideImagePopover();
    updateStudioLiveStats();
}
window.removeSelectedImage = removeSelectedImage;

// ==========================================================================
// SAVE BLOG POST
// ==========================================================================

async function saveBlogPost(status = 'published') {
    const title = document.getElementById('postTitleInput').value.trim();
    const slug = document.getElementById('postSlugInput').value.trim();
    const category = document.getElementById('postCategoryInput').value;
    const tags = document.getElementById('postTagsInput').value.split(',').map(s => s.trim()).filter(Boolean);
    const excerpt = document.getElementById('postExcerptInput').value.trim();
    const coverImage = document.getElementById('postCoverInput').value.trim();
    const pinned = document.getElementById('postPinnedInput').checked;
    const contentHtml = getEditorHtml().trim();

    if (title.length < 4) {
        showBlogToast('Tiêu đề bài viết cần tối thiểu 4 ký tự.');
        return;
    }
    if (!contentHtml || contentHtml === '<p><br></p>') {
        showBlogToast('Nội dung bài viết không được để trống.');
        return;
    }

    const mediaIds = Array.from(new Set(
        studioMediaItems.map(m => m.id).filter(Boolean)
    ));

    const btn = document.getElementById('studioPublishBtn');
    btn.disabled = true;
    try {
        const payload = { title, slug, category, tags, excerpt, coverImage, pinned, status, contentHtml, mediaIds };
        const res = editingPostId
            ? await blogFetch(`/api/v2/blog/posts/${encodeURIComponent(editingPostId)}`, { method: 'PATCH', body: JSON.stringify(payload) }, true)
            : await blogFetch('/api/v2/blog/posts', { method: 'POST', body: JSON.stringify(payload) }, true);

        closeBlogStudio();
        showBlogToast(status === 'draft' ? '💾 Đã lưu bản nháp!' : '🚀 Đã xuất bản bài viết!');
        if (status === 'published') {
            openBlogPost(res.slug || res.id);
        } else {
            navigateToBlogFeed();
        }
    } catch (err) {
        showBlogToast('Lỗi lưu bài: ' + err.message);
    } finally {
        btn.disabled = false;
    }
}
window.saveBlogPost = saveBlogPost;

// ==========================================================================
// GOOGLE AI STUDIO PANEL (DETAILED MODEL + THINKING + PARAMS + APPLY)
// ==========================================================================

async function loadBlogAiModels(force = false) {
    const sel = document.getElementById('aiStudioModelSelect');
    if (!sel || (studioAiModels.length && !force)) return;
    try {
        const res = await blogFetch('/api/v2/blog/ai/models', {}, true);
        studioAiModels = Array.isArray(res.models) ? res.models : [];
        sel.innerHTML = studioAiModels.map(m =>
            `<option value="${escapeHtml(m.id)}" ${m.id === res.defaultModel ? 'selected' : ''}>${escapeHtml(m.id)}</option>`
        ).join('');
        onAiStudioModelChange();
    } catch (err) {
        document.getElementById('aiStudioModelLimits').textContent = 'Không tải được danh sách model: ' + err.message;
    }
}
window.loadBlogAiModels = loadBlogAiModels;

function onAiStudioModelChange() {
    const modelId = document.getElementById('aiStudioModelSelect')?.value;
    const modelObj = studioAiModels.find(m => m.id === modelId);
    const thinkSel = document.getElementById('aiStudioThinkingSelect');
    const metaEl = document.getElementById('aiStudioModelLimits');
    if (!modelObj) return;

    const levels = Array.isArray(modelObj.supportedThinkingLevels) && modelObj.supportedThinkingLevels.length
        ? modelObj.supportedThinkingLevels
        : ['low', 'medium', 'high'];
    const prev = thinkSel.value;
    thinkSel.innerHTML = levels.map(lvl => `<option value="${escapeHtml(lvl)}">${escapeHtml(lvl.toUpperCase())}</option>`).join('');
    thinkSel.value = levels.includes(prev) ? prev : (levels.includes('medium') ? 'medium' : levels[0]);
    metaEl.textContent = `RPM: ${modelObj.rpm}/p · RPD: ${modelObj.rpd}/ngày · Thinking: ${levels.join(', ')}`;
}
window.onAiStudioModelChange = onAiStudioModelChange;

async function runBlogAiAssist(action = 'custom') {
    const model = document.getElementById('aiStudioModelSelect').value;
    const thinkingLevel = document.getElementById('aiStudioThinkingSelect').value;
    const temperature = Number(document.getElementById('aiStudioTempRange').value);
    const topP = Number(document.getElementById('aiStudioTopPRange').value);
    const maxOutputTokens = Number(document.getElementById('aiStudioMaxTokens').value) || 8192;
    const tone = document.getElementById('aiStudioToneSelect').value;
    const scope = document.getElementById('aiStudioScopeSelect').value;
    const systemInstruction = document.getElementById('aiStudioSystemPrompt').value.trim();
    const instruction = document.getElementById('aiStudioPromptInput').value.trim();
    const title = document.getElementById('postTitleInput').value.trim();
    const content = getEditorHtml();

    let selectedText = '';
    if (scope === 'selection' && !studioIsSourceMode) {
        selectedText = window.getSelection()?.toString().trim() || '';
        if (!selectedText) {
            showBlogToast('Vui lòng bôi đen đoạn văn bản cần AI chỉnh sửa hoặc chuyển phạm vi sang "Toàn bộ bài viết".');
            return;
        }
    }

    const statusBox = document.getElementById('aiStudioStatus');
    const resultBox = document.getElementById('aiStudioResultBox');
    const runBtn = document.getElementById('aiStudioRunBtn');
    statusBox.className = 'ai-status-box';
    statusBox.textContent = `⏳ Đang chạy ${model} (thinking: ${thinkingLevel})...`;
    statusBox.style.display = 'block';
    runBtn.disabled = true;

    try {
        const res = await blogFetch('/api/v2/blog/ai/assist', {
            method: 'POST',
            body: JSON.stringify({
                model,
                thinkingLevel,
                temperature,
                topP,
                maxOutputTokens,
                action,
                tone,
                title,
                content,
                selectedText,
                instruction,
                systemInstruction
            })
        }, true);

        studioLastAiResult = res;
        statusBox.style.display = 'none';
        resultBox.style.display = 'block';

        const tok = res.usage ? ` · ${res.usage.inputTokens}↑/${res.usage.outputTokens}↓ tok` : '';
        document.getElementById('aiResultMetaBadge').textContent = `${res.model} (${res.thinkingLevel})${tok}`;

        const thoughtsDetails = document.getElementById('aiThoughtsDetails');
        if (res.thoughts) {
            thoughtsDetails.style.display = 'block';
            document.getElementById('aiThoughtsPre').textContent = res.thoughts;
        } else {
            thoughtsDetails.style.display = 'none';
        }

        const isSeo = action === 'seo' && res.seo;
        document.getElementById('aiApplyReplaceBtn').style.display = isSeo ? 'none' : 'inline-block';
        document.getElementById('aiApplyInsertBtn').style.display = isSeo ? 'none' : 'inline-block';
        document.getElementById('aiApplySeoBtn').style.display = isSeo ? 'inline-block' : 'none';

        const previewEl = document.getElementById('aiResultPreview');
        if (isSeo) {
            previewEl.innerHTML = `
                <div><b>Tiêu đề SEO:</b> ${escapeHtml(res.seo.title)}</div>
                <div style="margin-top:6px;"><b>Mô tả:</b> ${escapeHtml(res.seo.excerpt)}</div>
                <div style="margin-top:6px;"><b>Tags:</b> ${escapeHtml((res.seo.tags || []).join(', '))}</div>`;
        } else {
            previewEl.innerHTML = res.content || '<p>(Trống)</p>';
        }
        resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
        statusBox.className = 'ai-status-box is-error';
        statusBox.textContent = `❌ ${err.message}`;
        statusBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } finally {
        runBtn.disabled = false;
    }
}
window.runBlogAiAssist = runBlogAiAssist;

function applyAiResult(mode) {
    if (!studioLastAiResult?.content) return;
    studioBeforeAiHtml = getEditorHtml();
    document.getElementById('aiStudioUndoBtn').style.display = 'inline-block';

    if (mode === 'insert') {
        insertHtmlAtCursor(studioLastAiResult.content);
        showBlogToast('➕ Đã chèn nội dung AI vào bài viết.');
    } else {
        setEditorHtml(studioLastAiResult.content);
        showBlogToast('✅ Đã thay thế nội dung bài viết bằng kết quả AI.');
    }
}
window.applyAiResult = applyAiResult;

function applyAiSeoResult() {
    if (!studioLastAiResult?.seo) return;
    const { title, excerpt, tags } = studioLastAiResult.seo;
    if (title) document.getElementById('postTitleInput').value = title;
    if (excerpt) document.getElementById('postExcerptInput').value = excerpt;
    if (Array.isArray(tags) && tags.length) document.getElementById('postTagsInput').value = tags.join(', ');
    onStudioTitleInput();
    showBlogToast('🏷️ Đã áp dụng Tiêu đề, Mô tả & Tags SEO!');
}
window.applyAiSeoResult = applyAiSeoResult;

function undoLastAiApply() {
    if (studioBeforeAiHtml === null) return;
    setEditorHtml(studioBeforeAiHtml);
    studioBeforeAiHtml = null;
    document.getElementById('aiStudioUndoBtn').style.display = 'none';
    showBlogToast('↩️ Đã khôi phục nội dung trước khi AI sửa.');
}
window.undoLastAiApply = undoLastAiApply;

// ==========================================================================
// INIT & EVENT LISTENERS
// ==========================================================================

function wireEditorEvents() {
    const editor = document.getElementById('postRichEditor');
    const richPane = document.getElementById('studioRichPane');
    const source = document.getElementById('postHtmlSource');
    const slugEl = document.getElementById('postSlugInput');

    if (slugEl) {
        slugEl.addEventListener('input', () => {
            slugEl.dataset.manual = slugEl.value.trim() ? '1' : '';
        });
    }

    if (editor) {
        editor.addEventListener('input', updateStudioLiveStats);
        editor.addEventListener('click', e => {
            const img = e.target.closest('img');
            if (img && editor.contains(img)) {
                showImagePopoverFor(img);
                return;
            }
            const li = e.target.closest('ul.blog-checklist li');
            if (li && e.offsetX < 28) {
                li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true');
                updateStudioLiveStats();
                return;
            }
            hideImagePopover();
        });

        // Paste unlimited images via Ctrl+V
        editor.addEventListener('paste', e => {
            const items = Array.from(e.clipboardData?.items || []);
            const imgFiles = items.filter(it => it.type?.startsWith('image/')).map(it => it.getAsFile()).filter(Boolean);
            if (imgFiles.length > 0) {
                e.preventDefault();
                handleUnlimitedMediaFiles(imgFiles);
            }
        });
    }

    if (richPane) {
        richPane.addEventListener('dragover', e => {
            if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                richPane.classList.add('is-dragover');
            }
        });
        richPane.addEventListener('dragleave', () => richPane.classList.remove('is-dragover'));
        richPane.addEventListener('drop', e => {
            richPane.classList.remove('is-dragover');
            const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type?.startsWith('image/'));
            if (files.length > 0) {
                e.preventDefault();
                handleUnlimitedMediaFiles(files);
            }
        });
    }

    if (source) {
        source.addEventListener('input', updateStudioLiveStats);
    }

    document.getElementById('commentInput')?.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            submitBlogComment();
        }
    });
}

function initBlogApp() {
    ensureFirebaseApp();
    wireEditorEvents();

    window.addEventListener('popstate', () => {
        const slug = getSlugFromLocation();
        if (slug) openBlogPost(slug, false);
        else navigateToBlogFeed(false);
    });

    const initialSlug = getSlugFromLocation();
    if (initialSlug) openBlogPost(initialSlug, false);
    else loadBlogFeed();

    if (ensureFirebaseApp() && firebase.auth) {
        firebase.auth().onAuthStateChanged(async user => {
            blogUser = user || null;
            if (!user) blogIdToken = null;
            updateAuthNavbar();
            if (user) {
                await blogFetch('/api/v2/me/bootstrap', {
                    method: 'POST',
                    body: JSON.stringify({
                        displayName: user.displayName || '',
                        photoURL: user.photoURL || ''
                    })
                }, true).catch(() => {});
            }
            await syncUserProfileFromServer();
            if (currentPost) {
                openBlogPost(currentPost.slug || currentPost.id, false, { countView: false });
            } else {
                loadBlogFeed();
            }
        });
    }
}

document.addEventListener('DOMContentLoaded', initBlogApp);
