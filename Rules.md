# Hoidap247 Automation — Quy Tắc Phát Triển & Vận Hành

> Cập nhật kiến trúc 2026-10: Hệ thống chuẩn hoá toàn diện Unified API v2 (/api/v2/), kiến trúc modular ESM cho Cloudflare Worker (src/worker.js, src/router.js, src/user-service.js, src/admin-service.js, src/ai-gateway.js, src/key-store.js, src/metrics-coordinator.js), Durable Object quản lý chỉ số RPM/RPD đơn nguồn chân lý (Single Source of Truth), mã hoá khoá bí mật phong bì AES-GCM (secrets:gemini-keys:v1), bộ lọc từ cấm thống nhất shared/text-mask.js bảo vệ công thức LaTeX, code block, đơn vị đo lường và công thức hóa học. Loại bỏ cơ chế fake IP giả lập phía client.

## 1. Quy Tắc Code

### JavaScript
- **ES6+** syntax (arrow functions, async/await, template literals)
- Extension: **vanilla JS + Cloudflare Worker AI Gateway + Firebase REST API** (không SDK)
- Website: **Firebase SDK compat v9.23.0**
- Backend: **Cloudflare Workers (Zero-Trust Edge Gateway & Unified API v2)**
- **AI Providers tích hợp (7 nguồn): Google Gemini (Google AI Studio), Deploy Models (`portal.deploy.com` — $1.00/key), Intellavus (`intellavus.com` — $1.00/key, 10 mô hình Chat), Groq Cloud (`console.groq.com` — `Qwen 3.8 27B` Free Tier), OpenRouter Free (`openrouter.ai` — `GLM 5.3` & `Nvidia Nemotron 3.5 Super VL` `:free`), Beeknoee (`beeknoee.com` — 2.000₫/key, 10 mô hình với `DeepSeek V4.1 Flash 1214` miễn phí 0₫) & IFM (`api.ifm.ai` — `K2 Horizon`, chỉ xử lý text không ảnh, giới hạn 30M tokens/ngày/key)** — toàn bộ tên model và nhà cung cấp được ẩn kín 100% đối với user thường (Zero-Trust / Zero-Leak); riêng **Admin và CTV** được phép chọn thẳng model từ dropdown Extension (`[Logo SVG] Tên Model (Nhà cung cấp)`, không hiện ID) và xem `Đã giải xong trong xx · [Logo SVG] Tên Model` sau khi giải.
- AI responses qua `stripAsterisks()` (bảo vệ khối LaTeX và khối Code), user content qua `escapeHtml()` (XSS)
- **Môn Tin học / Lập trình (TinyMCE Code Sample)**: Tự động phát hiện và chuyển đổi khối code markdown sang định dạng `<pre class="language-{lang}"><code>{escapedCode}</code></pre>` tương thích 100% với plugin `codesample` của TinyMCE trên Hoidap247 (Pascal, C++, Python, Java, C#, C, JavaScript, HTML/XML, CSS, PHP, Ruby). Không dùng khối code cho câu hỏi lý thuyết thuần túy.
- Extension dùng `showToast()`/`showModal()` thay vì `alert()`/`confirm()`
- **Auto Vote + Tim**: Quét trực tiếp qua API `answer/listA` & `user/wInfo` (hiển thị Thẻ Hồ Sơ Mục Tiêu chống tràn), điều phối gửi bằng **Unified Zero-Loss Wave Engine** (bắn đồng thời Vote + xen kẽ Tim kèm mở khóa Canary đơn lẻ chống kẹt `"thao tác quá nhanh"`, kiểm tra nghiêm ngặt `Number(json.status) === 1`, dừng khẩn cấp giữ nguyên hàng đợi khi tài khoản bị khóa/hết phiên, tự đối soát 2 tầng `user/wInfo` + `answer/listA` và tự bù đạt `0% hụt`), hỗ trợ treo máy AFK (`WakeLock` + Worker Timer + ETA thời gian thực), chọn câu ưu tiên qua `#voteQuotaSelectModal` khi vượt hạn mức Credits, chặn chạy khi chưa đăng nhập qua `requireExtAuth()`.
- **Bắt buộc cập nhật Rules.md và Agents.md** khi thay đổi kiến trúc/chức năng.

### Naming Conventions
- Biến: `camelCase` — Hằng số: `UPPER_SNAKE_CASE` — DOM IDs: `camelCase`

### File Structure
```
Hoidap247 Automation/
├── Rules.md, Agents.md
│
├── extension/                     # Chrome Extension (Manifest V3 — Side Panel)
│   ├── popup.html                 # Giao diện HTML chính (dark theme, glassmorphism)
│   ├── popup.css                  # Toàn bộ CSS tách riêng từ popup.html
│   ├── popup.js                   # Entrypoint: điều phối modules, khởi tạo UI, ngữ cảnh trang trả lời (GIẢI NGAY + ẩn lọc Lớp/Môn/Điểm) & kích hoạt giải đơn
│   ├── content.js                 # Inject vào hoidap247.com: Bypass bộ lọc từ cấm & đồng bộ vòng đời Side Panel để chèn/gỡ 1 nút "Giải AI" (`.btn-answer.fr`) bên trái "Trả lời"
│   ├── web-auth-bridge.js         # Inject vào hoidap247automation.netlify.app: Cầu nối Web-First SSO an toàn (ISOLATED world, postMessage khóa origin → background.js, trả noResponse:true nếu SW im lặng)
│   ├── interceptor.js             # MAIN world: Hook fetch/XHR để bypass comment filter
│   ├── background.js              # Service worker: Web-First SSO (`HD247_START_WEB_AUTH` mở `/login?source=extension...`, `SYNC`/`LOGOUT`/`FOCUS_HOIDAP`), theo dõi mở/đóng Side Panel (`hd247-sidepanel`), tự nạp lại content.js & web-auth-bridge.js & định tuyến giải 1 câu (`HD247_SOLVE_SINGLE_QUESTION`)
│   ├── manifest.json              # Manifest V3 config (đã bỏ quyền `identity`, thêm content script `web-auth-bridge.js` cho Netlify)
│   ├── build.js                   # Script obfuscate & đóng gói → Package/
│   ├── package.json               # Dependencies (javascript-obfuscator, archiver)
│   ├── icon/                      # Extension icons (16, 48, 128px)
│   ├── shared/                    # Module dùng chung (Content scripts, Interceptor, Autopilot)
│   │   └── text-mask.js           # Engine lọc từ cấm thống nhất, tokenizer bảo vệ LaTeX/code/đơn vị, lách an toàn từ tiếng Việt có dấu bên trong toán học (`$U_{đm}$` → `đ\text{}m`)
│   ├── interceptor.js             # Hook fetch/XHR tầng MAIN world bypass bộ lọc từ cấm trên cả text thường, HTML câu trả lời (`answer`/`answer_text`/nested `data`) và vô hiệu `list_banned_word`
│   ├── core/                      # Module lõi
│   │   ├── config.js              # Cloud config, constants, grade-subject map, profiles, Auto-Router gate (`betaAutoRouter`, mặc định `all`)
│   │   ├── auth.js                # Web-First SSO (khung đăng nhập gọn "Đăng nhập", nút Đăng xuất rõ nét, thông báo mã thưởng báo cáo lỗi `unclaimedBugReward`, đồng bộ 2 bản Staff Console Admin/CTV), Firebase Token Refresh, Thanh Usage Hôm Nay
│   │   └── ui.js                  # Toast, modal (`showSharedQuotaModal` ẩn chi tiết kỹ thuật IP/HD247, chỉ báo hành vi gian lận hạn mức + %), compact AI model dropdown, compact terminal log + Smart Sticky Auto-Scroll tức thì (`createUpdatableTerminalLine`, `#terminalJumpBottomBtn`), Gemini Progress Widget
│   └── features/                  # Module tính năng
│       ├── autopilot.js           # Auto-loop: quét → AI giải (`profile: 'auto'` hoặc tĩnh) → Auto Vẽ Hình (chỉ vẽ khi đề yêu cầu/luôn vẽ) → Native HD247 Upload → TinyMCE (thêm Nộp luôn) → Ký tên LaTeX $...$ → nộp
│       ├── solveEngine.js         # Zero-Trust AI client (/api/v2/ai/solve & /api/v2/ai/draw-geometry, SSE `router` progress)
│       ├── geometryRenderer.js    # GeoAI v25.5 Client Renderer (2D GeoGebra Kernel + 360° Anti-Overlap + Vector Serif PNG)
│       ├── autovote.js            # Unified Zero-Loss Auto Vote & Tim: quét API `answer/listA`, Thẻ Hồ Sơ `user/wInfo`, mở khóa Canary, đối soát bù 0% hụt, treo máy AFK + ETA, `#voteQuotaSelectModal`, bảo vệ `requireExtAuth`
│       ├── dailyQuiz.js           # Auto điểm danh Free All (0 Usage — miễn phí mọi gói, không trừ Credits/shared pool), dừng/thoát tức thì, lưu Question Storage ngầm (chỉ log với CTV/Admin)
│       └── smartFilter.js         # Smart Filter v3.0 (lọc Hình học #geo, Trắc nghiệm #mc, khoảng số từ, regex, OR groups, Live Tester)
│
├── server/                        # Cloudflare Worker Backend (Zero-Trust AI Gateway & Unified API v2)
│   ├── src/worker.js              # Entrypoint mỏng: uỷ quyền router, xuất MetricsCoordinator
│   ├── src/router.js              # Table-driven routing, RBAC phân quyền nhiều cấp, alias v1 deprecated
│   ├── src/user-service.js        # /api/v2/me (trả staffModels riêng cho Admin/CTV), bootstrap, usage, submissions, blacklist, Anti-Switch Referral (`referralLocks`), auto-learning & consensus daily quiz
│   ├── src/admin-service.js       # Admin metrics matrix (7 providers, gồm TPD/key IFM), config (`tierPools`), key management 7 nguồn (`gemini`/`deploy`/`intellavus`/`groq`/`openrouter`/`beeknoee`/`ifm`), listDailyQuestions auto-sync, user blogChatBanned mute, change requests registry
│   ├── src/blog-service.js        # Hệ thống Blog: bài viết Admin/CTV, tải ảnh không giới hạn KV (`blog-media:*`), AI Studio chi tiết, views, likes, bình luận/trả lời/tim & kiểm tra cấm chat
│   ├── src/ai-gateway.js          # Multi-provider Gateway (Gemini, Deploy, Intellavus, Groq, OpenRouter, Beeknoee, IFM), /api/v2/ai/solve (Weighted Tier Pools + Decision 2 + directModel RBAC 403 + tự đẩy model text-only xuống sau khi có ảnh), /api/v2/ai/models, /api/v2/ai/draw-geometry, SSE streaming, model masking
│   ├── src/key-store.js           # Mã hoá AES-GCM phong bì 7 khoá KV (`secrets:{gemini,deploy,intellavus,groq,openrouter,beeknoee,ifm}-keys:v1`), Beeknoee mặc định 2.000₫/key, migration tự động
│   ├── src/metrics-coordinator.js # Durable Object: RPM/RPD/TPD reservations (30M TPD/key cho IFM) + deployLedger/intellavusLedger (USD) + beeknoeeLedger (VND 2.000₫/key, allowZeroBalance), tách `routerTotal`, Pacific Time reset, SSE fanout
│   ├── src/lib/decision-router.js # Upgraded Policy-Constrained Auto-Router dùng Gemini Decision 2 (`POST /v1beta/decisions`): Entropy + RubricConfidence + Code/Precision signals, 4 chế độ calibrationMode, Fail-Open
│   ├── src/lib/geometry-draw-service.js # GeoAI Engine v25.5: Zero-Interpolation Prompt, AST Sanitizer, DAG Topological Sort, @symbols
│   ├── src/lib/                   # config-service, quota-service, release-service, crypto-service, firestore-service...
│   ├── test/                      # Unit tests độc lập (core.test.js, deploy-models.test.js, providers-and-pools.test.js, text-mask.test.js, geometry-draw.test.js, decision-router.test.js, blog.test.js) qua node --test
│   ├── wrangler.toml              # Cấu hình Cloudflare Workers & Durable Objects
│   ├── package.json               # ESM ("type": "module"), test runner native
│   ├── .env.example               # Template biến môi trường & secrets
│   └── DEPLOY_GUIDE.md            # Hướng dẫn deploy từng bước
│
├── website/                       # Website công khai (Netlify)
│   ├── Deploys/                   # Thư mục deploy lên Netlify (Publish directory)
│   │   ├── index.html, style.css, water-engine.js, interactive-ui.js, app.js
│   │   ├── admin.html             # Admin Panel markup (~2,712 dòng, dark theme)
│   │   ├── admin.css              # Toàn bộ CSS giao diện Admin tách riêng từ admin.html (~630 dòng)
│   │   ├── admin.js               # Entrypoint điều phối: Auth, Token, adminV2, Toast, Tab nav, AdminLegacy bridge (~286 dòng)
│   │   ├── admin/                 # Thư mục duy nhất chứa toàn bộ sub-modules quản trị
│   │   │   ├── modules/           # 9 domain sub-modules phân rã từ admin.js
│   │   │   │   ├── codes.js       # Quản lý mã Pro & QR modal
│   │   │   │   ├── feedback.js    # Phản hồi người dùng & xóa/lọc
│   │   │   │   ├── bugReports.js  # Quản lý & duyệt Báo cáo lỗi (Admin & CTV) và Báo Bug Hoidap247 (Admin only: Unlimited, CTV, Tiền)
│   │   │   │   ├── users.js       # Quản lý người dùng, role, ban/unban, custom credits, modal #userEditModal
│   │   │   │   ├── questions.js   # Ngân hàng câu hỏi điểm danh CRUD & sync
│   │   │   │   ├── submissions.js # Lịch sử bài giải (submissions), modal chi tiết, purge
│   │   │   │   ├── blacklist.js   # Blacklist vote realtime table & xóa
│   │   │   │   ├── system.js      # Release zip upload, Features lock, Broadcast notification, Referral toggle, Quotas preview
│   │   │   │   └── approvals.js   # Contributor guard & Change requests registry
│   │   │   └── ai/                # Phân hệ quản trị AI modular ESM
│   │   │       ├── bridge.mjs     # Cầu nối dynamic an toàn sang window.AdminLegacy
│   │   │       ├── bootstrap.mjs  # Facade khởi tạo, export an toàn window.AdminAI
│   │   │       ├── defaults.mjs   # Cấu hình mặc định & fallback
│   │   │       ├── prompts.mjs    # Quản trị System Prompts 12 môn, AI vẽ hình v25.5, soạn điều khoản
│   │   │       ├── gateway.mjs    # Weighted Random Tier Pools (% động cho mọi tier), Decision 2 preview/test & profiles
│   │   │       ├── api-keys.mjs   # Quản lý API keys 7 nhà cung cấp (Gemini/Deploy/Intellavus/Groq/OpenRouter/Beeknoee/IFM), test, xuất Excel, envelope KV
│   │   │       ├── xlsx-export.mjs # Bộ tạo file Excel (.xlsx OOXML) thuần client không cần thư viện ngoài
│   │   │       ├── custom-models.mjs # Quản lý Custom Gemini models & thẻ định giá Credits (bao gồm Groq, OpenRouter, Beeknoee, IFM)
│   │   │       ├── geometry.mjs   # Cấu hình GeoAI v25.5 SGK vẽ hình
│   │   │       ├── geo-labs.mjs   # Phòng thử nghiệm GeoAI Studio Labs v25.5
│   │   │       ├── metrics.mjs    # Biểu đồ RPM/RPD/TPD (Gemini, Groq, OpenRouter, IFM 30M TPD/key), USD (Deploy + Intellavus) & VND 2.000₫/key (Beeknoee)
│   │   │       ├── telemetry.mjs  # Lịch sử gọi AI chi tiết (Live Audit & Telemetry) realtime SSE (hỗ trợ costUsd & costVnd)
│   │   │       └── ai-labs.mjs    # Mục 6 Labs AI: Thử nghiệm 6 nhà cung cấp + So sánh A/B (/api/v2/admin/ai/labs/run)
│   │   ├── firebase-config.js
│   │   ├── ext-sso-client.js      # Module cầu nối SSO dùng chung (window.HD247ExtBridge: postMessage + externally_connectable fallback)
│   │   ├── login.html, login.css, login.js # Trang đăng nhập riêng (/login) có Navbar, Footer 3 cột, 2 quả bóng tím, Modal Nạp Code & Trang Cá Nhân thật, và màn hình thành công (/auth-success) lấy cảm hứng Google Antigravity
│   │   ├── report.html, report.css, report.js # Trang Báo cáo lỗi (/report, /bug-report): đính kèm tối đa 5 ảnh, chính sách thưởng 1 tuần–1 tháng PRO, xem & kích hoạt 1 chạm mã PRO được tặng
│   │   ├── hoidap-bug.html, hoidap-bug.css, hoidap-bug.js # Trang Báo Bug Hoidap247 (/hoidap-bug, /bug-hoidap247): môi trường tái hiện + PoC khai thác chi tiết, đính kèm tối đa 5 ảnh, phần thưởng Unlimited / CTV / Tiền mặt (Admin only duyệt)
│   │   ├── blog.html, blog.css, blog.js       # Trang Blog (/blog, /blog/*): hiển thị trên menu Web (thay Nạp code) & chân Extension; Admin/CTV đăng bài với tải ảnh KV không giới hạn, bộ tool chỉnh sửa nâng cao & AI Studio chi tiết; mọi người xem lượt xem/tim, bình luận, trả lời, thích bình luận; Admin xóa all bình luận & cấm chat từng user
│   │   ├── ext-auth.html          # Trang cầu nối OAuth cũ (giữ tương thích ngược bản Extension cũ)
│   │   ├── history.html           # Calendar view lịch sử
│   │   ├── terms.html             # Điều khoản & Bảo mật
│   │   ├── _redirects             # Netlify rewrites (/terms → terms.html, /login → login.html, /auth-success → login.html, /report & /bug-report → report.html, /hoidap-bug & /bug-hoidap247 → hoidap-bug.html, /blog & /blog/* → blog.html)
│   │   ├── icon/, images/, logo/
│   │   └── (KHÔNG chứa .zip)
│   └── Manage/                    # Kho quản trị nội bộ (KHÔNG deploy lên Netlify)
│       ├── firestore-rules.txt    # Quy tắc bảo mật Firestore
│       ├── storage-rules.txt      # Quy tắc bảo mật Storage
│       └── README.md
│
└── Package/                       # Kho sản phẩm đóng gói (CÁCH LY HOÀN TOÀN)
    └── Hoidap247Automation-V{x.y.z}.zip  # Một gói phát hành duy nhất theo phiên bản
```

---

## 2. Quy Tắc Quản Trị Hệ Thống & Chỉ Thị Cho AI

> **Các quy tắc sau đây TUYỆT ĐỐI BẮT BUỘC với bất kỳ AI/Agent nào tham gia phát triển dự án này.**

### Khu Vực Build & Package
- Toàn bộ tệp `.zip` phát hành chỉ được lưu duy nhất tại thư mục `Package/`.
- **NGHIÊM CẤM** đặt file `.zip`, thư mục `dist/`, hoặc sản phẩm build bên trong `extension/`, `server/`, hay `website/`.

### Quy Tắc AI Reading
- Khi thực hiện các tác vụ lập trình, sửa lỗi, thêm tính năng, AI **TUYỆT ĐỐI KHÔNG ĐƯỢC đọc/quét** nội dung thư mục `Package/`.

### Quy Tắc Thực Thi Build
- AI **KHÔNG ĐƯỢC tự ý chạy `node build.js`** (hoặc `npm run build`) trong lúc lập trình.
- Chỉ được phép chạy build khi người dùng ra lệnh tường minh ở bước cuối cùng ("build", "đóng gói", "package").

### Quy Tắc Dependencies
- **TUYỆT ĐỐI KHÔNG tự ý chạy `npm install`** để tải `node_modules`. Chỉ chạy khi người dùng yêu cầu.

### Quy Tắc Cloudflare Worker Deploy
- **BẮT BUỘC**: Mỗi khi có bất kỳ chỉnh sửa code nào liên quan đến thư mục `server/` (Cloudflare Worker), AI phải **tự động chạy lệnh sau ngay lập tức** để đẩy code lên Cloudflare:
  ```bash
  cd "d:\Hoidap Automation\server"
  npx wrangler deploy
  ```

---

## 3. Firestore Document Schemas

### `config/main` (Public)
```json
{
  "backendUrl": "string (URL Cloudflare Worker)",
  "models": "{ [modelId]: { enabled, freeAccess, label, provider } }",
  "customGeminiModels": "[ { id, rpm, rpd } ] (Mô hình Gemini AI Studio tùy chỉnh kèm hạn mức)",
  "planQuotas": "{ freeDailyCredits, proDailyCredits, creditCostStandard, creditCostAdvanced, creditCostReasoning, creditCostGeometry, geometryUsageMultiplier, freeDailyLimit, proDailyLimit }",
  "termsConfig": "{ version, title, content, updatedAt }",
  "uselessTextPatterns": "string (comma-separated)",
  "prompts": "{ withImage, noImage } (Legacy fallback)",
  "subjectPrompts": "{ [subjectKey]: { withImage, noImage } } (12 bộ system prompt chuyên sâu theo môn học)",
  "promptRewriteTerms": "string (Quy tắc viết lại điều khoản)",
  "selectors": "{ qText, imgList, imgBox }",
  "updateNotification": "{ enabled, message, link }",
  "gradeSubjectMap": "JSON string { [grade]: [subjects] }"
}
```

### `config/secrets` (Admin Only)
```json
{
  "serverApiKey": "string (Google AI Studio key chính)"
}
```

### `users/{uid}`
```json
{
  "email": "string", "displayName": "string", "photoURL": "string",
  "isPro": "boolean", "isBanned": "boolean", "role": "superadmin | admin | contributor | user",
  "blogChatBanned": "boolean", "blogChatBanReason": "string", "blogChatBanUntil": "timestamp|null",
  "hoidap247User": "string", "referralCode": "REF-{uid6}",
  "proActivatedAt": "timestamp", "proExpiresAt": "timestamp"
}
```

### Blog Collections (`blogPosts`, `blogPostLikes`, `blogComments`)
- `blogPosts/{postId}`: `slug`, `title`, `excerpt`, `contentHtml`, `coverImage`, `category`, `tags`, `status` (`published|draft`), `pinned`, `readingTimeMin`, `mediaIds` (KV `blog-media:*`), `viewsCount`, `likesCount`, `commentsCount`, `authorUid`, `authorName`, `authorAvatar`, `authorRole`, `createdAt`, `updatedAt`, `publishedAt`.
- `blogPostLikes/{postId}__{uid}`: `postId`, `uid`, `createdAt`.
- `blogComments/{commentId}`: `postId`, `parentId`, `replyToName`, `uid`, `authorName`, `authorAvatar`, `authorRole`, `authorIsPro`, `content`, `likesCount`, `likedBy`, `createdAt`.

### Phân Quyền Hệ Thống (Multi-Tier RBAC)
- **Super Admin (`lehung14122610@gmail.com`)**: Toàn quyền tối cao. Quản lý toàn bộ secrets, config, gán role `Admin`, `Contributor`, `User`, mở/khóa tài khoản, gọi AI không giới hạn.
- **Admin**: Quản lý chung hệ thống, xem chỉ số realtime, quản lý Code PRO, gán role `Contributor` hoặc `User` (KHÔNG được gán quyền `Admin` và KHÔNG được can thiệp tài khoản Admin khác), gọi AI không giới hạn.
- **Contributor (Cộng tác viên)**: Giao diện Panel riêng biệt (xem Submissions, Feedbacks, Blacklist Vote; ẩn hoàn toàn Secrets, AI Config, User Management), gọi AI không giới hạn (Uncapped).
- **Pro User**: Sử dụng đầy đủ các tính năng PRO của Extension và Web.
- **Free User**: Hạn mức 10 câu giải cơ bản/ngày.

### `referralCodes/{code}`
```json
{ "uid": "string", "code": "REF-{uid6}", "createdAt": "timestamp" }
```

### `proCodes/{code}`
```json
{ "duration": "1d|1w|1m|1y", "used": "boolean", "usedBy": "string", "usedAt": "timestamp" }
```

### `usage/{uid}/daily/{date}`
```json
{
  "count": "int",
  "reasoningCount": "int"
}
```

### `voteBlacklist/{voterId_targetId}`
```json
{ "voterId": "string", "targetId": "string", "totalCount": "int", "votedQuestions": ["answerId:status"], "lastVotedAt": "timestamp" }
```

---

## 4. Backend & API Key Management (Zero-Trust)

### Cloudflare Worker AI Gateway
- **Zero-Trust**: 100% API Keys được lưu trữ trong Worker Secrets, không bao giờ gửi về client.
- **Token Verification**: Verify Firebase ID Token trực tiếp trên Edge server.
- **Server Quota Check**: Kiểm tra và tăng lượt giải trên Firestore từ Server, chống bypass.
- **Key Pools**: Tự động xoay vòng API key và tự phục hồi khi gặp 429.
- **Google Gemini (Google AI Studio — Hạn mức RPM/RPD theo ngày PT)**:
  1. `gemini-3.1-flash-lite` (Gemini 3.1 Flash Lite — 15 RPM • 500 RPD/key — Thinking: minimal, low, medium, high)
  2. `gemini-3.5-flash-lite` (Gemini 3.5 Flash Lite — 15 RPM • 500 RPD/key — Thinking: minimal, low, medium, high)
  3. `gemini-3.6-flash` (Gemini 3.6 Flash — 5 RPM • 20 RPD/key — Thinking: minimal, low, medium, high)
  4. `gemini-3.8-flash` (Gemini 3.8 Flash — 5 RPM • 20 RPD/key — Thinking: low, medium, high)
  5. `gemini-4-hydrogen` (Gemini 4 Hydrogen — 5 RPM • 20 RPD/key — Thinking: low, medium, high, xhigh)
  6. `gemma-4` (nếu thêm — Thinking: minimal, high)
  7. `gemini-decision-2` (Gemini Decision 2 — 200 RPM • 10.000 RPD/key — 0 output tokens, `POST /v1beta/decisions` làm Policy-Constrained Auto-Router nâng cấp)
  8. Custom Models (Google AI Studio) — Tùy chỉnh RPM & RPD và chọn mảng thinking level hỗ trợ qua Admin Dashboard
- **Groq Cloud (`console.groq.com` — Free Tier)**:
  1. `qwen/qwen3.8-27b` (`Qwen 3.8 27B` — Free Tier — 30 RPM • 1.000 RPD/key — `https://api.groq.com/openai/v1/chat/completions`, kho KV `secrets:groq-keys:v1`).
- **OpenRouter Free (`openrouter.ai` — Miễn phí $0)**:
  1. `z-ai/glm-5.3:free` (`GLM 5.3` — Text-only, tự lọc bỏ ảnh đính kèm để tránh lỗi 400).
  2. `nvidia/nemotron-3.5-super-vl:free` (`Nvidia Nemotron 3.5 Super VL` — Vision Multimodal).
  + Endpoint `https://openrouter.ai/api/v1/chat/completions` (kèm `HTTP-Referer`, `X-Title`), kho KV `secrets:openrouter-keys:v1`.
- **Beeknoee (`beeknoee.com` / `platform.beeknoee.com` — 2.000₫ VND Free/key, cộng dồn ngân sách theo số key/tài khoản, 10 mô hình)**:
  1. `bee-tok/deepseek-v4.1-flash-1214` (`DeepSeek V4.1 Flash 1214` — **Miễn phí 0₫ In/Out**, Cache Read `165₫/1M` — Vision, 1.0M context, 393.2K Max Output, 30 RPM • 250 RPD; hỗ trợ `allowZeroBalance` khi key đã hết 2.000₫ nhưng vẫn còn RPM).
  2. `bee-tok/claude-haiku-5-5` (`Claude Haiku 5.5` — `825₫` In / `4.125₫` Out per 1M — Vision).
  3. `bee-tok/claude-sonnet-5-5` (`Claude Sonnet 5.5` — `16.500₫` In / `82.500₫` Out per 1M — Vision).
  4. `bee-tok/claude-opus-5-5` (`Claude Opus 5.5` — `38.500₫` In / `192.500₫` Out per 1M — Vision).
  5. `bee/gpt-6-luna` (`GPT-6 Luna` — `825₫` In / `4.125₫` Out per 1M — Vision).
  6. `openai/gpt-6.1-terra` (`GPT-6.1 Terra` — `20.625₫` In / `103.125₫` Out per 1M — Vision, 1M context).
  7. `cx/gpt-6.2-sol` (`GPT-6.2 Sol` — `44.688₫` In / `223.438₫` Out per 1M — Vision, 1M context).
  8. `bee-tok/gemini-4-neon` (`Gemini 4 Neon` — `33.000₫` In / `165.000₫` Out per 1M — Vision, 1M context).
  9. `bee-tok/gemini-4-carbon` (`Gemini 4 Carbon` — `44.000₫` In / `220.000₫` Out per 1M — Vision, 1M context).
  10. `google/gemini-4-hydrogen` (`Gemini 4 Hydrogen` — `30.938₫` In / `154.688₫` Out per 1M — Vision, 1M context).
  + Kho khóa mã hóa riêng AES-GCM trong KV (`secrets:beeknoee-keys:v1`), sổ cái VND trọn đời riêng `beeknoeeLedger` trong Durable Object (đồng bộ `ai_metrics/beeknoee_ledger`, KHÔNG reset theo ngày), xoay key khi gặp `402/405` hoặc hết tiền và failover chéo sang 5 nguồn còn lại.
- **Deploy Models (`portal.deploy.com` — $1.00 USD Free/key, cộng dồn ngân sách theo số key)**:
  1. `deepseek-ai/deepseek-v4.1-flash-1017` (DeepSeek-V4.1-Flash-1017 — Multimodal Open Source — Giá: **$0.10/1M Input**, **$0.35/1M Output**, **$0.003/1M Cache** — `reasoning_effort`: `minimal`/`none`, `low`, `high`, `xhigh`/`max`)
  2. `zai-org/glm-5.3-flash` (Z.AI GLM-5.3-Flash — Multimodal Open Source — Giá: **$0.05/1M Input**, **$0.17/1M Output**, **$0.01/1M Cache** — `reasoning_effort`: `low`, `high`, `xhigh`/`max`)
  + Kho khóa mã hóa riêng AES-GCM trong KV (`secrets:deploy-keys:v1`), nhập 1 hoặc nhiều key tự động cộng dồn `+$1.00/key` vào tổng ngân sách Pool (hỗ trợ điều chỉnh ngân sách & nhãn riêng từng key).
  + Sổ cái chi tiêu USD (`deployLedger` trong Durable Object, đồng bộ định kỳ xuống Firestore `ai_metrics/deploy_ledger`) trừ tiền chính xác từng microdollar theo `prompt_tokens` (tách riêng `cached_tokens` không tính đúp) và `completion_tokens` thực tế từ server; KHÔNG bị reset lúc 00:00 PT; tự đánh dấu hết tiền (`exhausted`) khi chạm ngưỡng ngân sách hoặc khi Deploy trả HTTP `405`/`402` và lập tức xoay sang Deploy key kế tiếp (hoặc fallback chéo sang Gemini).
  + Giám sát realtime đầy đủ trên Admin Panel Mục 2 (bộ lọc nhà cung cấp, 6 thẻ chỉ số `$` + thanh số dư, bảng giá & tiêu thụ theo model, ma trận số dư từng key có tìm kiếm/lọc/mở khóa/reset `$`), định giá Credits riêng trên Tab Hạn Mức và ghi nhận `costUsd` + badge `🚀 Deploy` trong Mục 5 Telemetry.
- **Intellavus (`intellavus.com/app/api-keys` — $1.00 USD Free/key, cộng dồn ngân sách theo số key, đúng 10 mô hình Chat)**:
  1. `qwen3.5-flash` (Qwen 3.5 Flash — Vision — **$0.03/1M Input**, **$0.32/1M Output**)
  2. `qwen3.8-flash` (Qwen 3.8 Flash — Vision — **$0.15/1M Input**, **$0.51/1M Output**)
  3. `qwen3-coder-flash` (Qwen 3 Coder Flash — Text — **$0.25/1M Input**, **$0.98/1M Output**)
  4. `qwen3.7-plus` (Qwen 3.7 Plus — Vision — **$0.32/1M Input**, **$1.29/1M Output**)
  5. `deepseek-v4.1-flash` (DeepSeek V4.1 Flash — Vision — **$0.38/1M Input**, **$1.51/1M Output**)
  6. `kimi-k2.7-code` (Kimi K2.7 Code — Vision — **$0.97/1M Input**, **$4.02/1M Output**)
  7. `deepseek-v4-pro-0813` (DeepSeek V4 Pro — Text — **$1.32/1M Input**, **$3.96/1M Output**)
  8. `glm-5.3` (GLM 5.3 — Text — **$1.41/1M Input**, **$4.93/1M Output**)
  9. `qwen3.8-max` (Qwen 3.8 Max — Vision — **$2.01/1M Input**, **$6.03/1M Output**)
  10. `kimi-k3` (Kimi K3 — Vision — **$3.59/1M Input**, **$17.94/1M Output**)
  + Endpoint chính thức: `POST https://intellavus.com/api/v1/gateway/chat/completions` (OpenAI-compatible, DashScope, 300 RPM/key, 1M context). **Ánh xạ tham số suy luận riêng theo từng model**: `qwen3.5-flash` dùng `enable_thinking` + `thinking_budget` (2K/8K/16K/32K); `qwen3.8-flash` & `qwen3.8-max` dùng `enable_thinking` + `reasoning_effort` (`low`/`medium`/`xhigh`); `qwen3.7-plus` dùng `enable_thinking` + `reasoning_effort` (`low`/`medium`/`high`/`xhigh`); `qwen3-coder-flash` non-thinking only (`{}`); `deepseek-v4.1-flash` & `deepseek-v4-pro-0813` dùng `enable_thinking` + `reasoning_effort` (`low`/`high`/`max`); `glm-5.3` & `kimi-k3` là thinking-only (không bao giờ gửi `enable_thinking: false`, chỉ dùng `reasoning_effort`: `low`/`high`/`max`); `kimi-k2.7-code` thinking-only cố định (`{}`). Tự nâng cấp sang SSE stream nội bộ nếu DashScope báo lỗi non-streaming với `enable_thinking: true`. Kho khóa mã hóa riêng AES-GCM trong KV (`secrets:intellavus-keys:v1`), sổ cái trọn đời riêng `intellavusLedger` trong Durable Object (đồng bộ `ai_metrics/intellavus_ledger`), độ chính xác 14 chữ số thập phân ngầm và hiển thị 5 chữ số (`$0.00000`), tự xoay vòng khi hết tiền (`402/405`/`余额不足`) và failover chéo sang Gemini/Deploy.
  + Quản lý đầy đủ trên Admin Panel Mục 1 (Card 2C nhập 1 hoặc hàng loạt key `+$1/key`, sửa `$`, reset `$`, kiểm tra sống/hết tiền), Mục 2 (`🌌 Intellavus` 6 thẻ chỉ số + bảng 10 model + ma trận từng key), Mục 5 Telemetry (badge `🌌 Intellavus` + `costUsd`), Mục 6 Labs AI (stream cả thinking realtime) và Zero-Leak 100% trên Extension.
- **Weighted Random Model Pools (`aiModelConfig.tierPools`) & Upgraded Auto-Router (`gemini-decision-2`)**:
  + **Dàn Models không cố định theo % trên Admin Panel**: Mỗi mức tier (`freeStandard`, `freeAdvanced`, `proStandard`, `proAdvanced`, `proReasoning`, `attendance`, `fallback`) cho phép thêm bao nhiêu model tùy ý (từ bất kỳ nhà cung cấp nào trong 6 nguồn) cùng trọng số `%` cơ hội được chọn. Khi chạy thật, hệ thống rút thăm ngẫu nhiên có trọng số (`pickWeightedPoolOrder`), phần còn lại tự động làm chuỗi failover nội bộ trước khi tới `tierPools.fallback`.
  + **Quyền chọn thẳng Model & hiển thị tên cho Admin/CTV (`directModel`)**: Chỉ tài khoản `Admin`, `SuperAdmin`, và `Contributor` (CTV) mới nhìn thấy mục chọn thẳng model trong dropdown Extension (`[Logo SVG] Tên Model (Nhà cung cấp)`, không lộ ID) và xem dòng `Đã giải xong trong xx · [Logo SVG] Tên Model` sau khi giải. User thường (kể cả `isUnlimited`) bị từ chối `HTTP 403` nếu gửi `directModel` và bị ẩn 100% tên/logo model.
  + **Upgraded Auto-Router `gemini-decision-2`**: Bật mặc định cho **toàn bộ gói Free + Pro + Staff** (`enabled: true`, `allowedScope: 'all'`, `mode: 'opt_in_auto'`), đánh giá đa trục (`route_tier`, `difficulty_rubric` + `rubricConfidence`, `is_trivial_or_direct`, `is_multi_part_or_long`, `deep_reasoning_needed`, `code_complexity_needed`, `multi_step_precision_needed`, `visual_complexity`), tính **Shannon `decisionEntropy`**, hỗ trợ 4 chế độ **`calibrationMode`** (`balanced`, `strict_choice`, `accuracy_first`, `cost_saver`) để hiệu chỉnh khi phân vân, tính Credits bình quân trọng số theo `tierPools`, Fallback đa nấc và luôn **Fail-Open**.
  + Tách khỏi ngân sách `MAX_UPSTREAM_CALLS = 3` của `runAi`, timeout nhanh (mặc định 1.800ms), không đếm kép vào `snapshot.total` (`routerTotal` riêng).
  + Kiểm thử trực tiếp trên Admin Dashboard qua `POST /api/v2/admin/router/test` (`contributor` auth, truyền đồng bộ `aiModelConfig.tierPools`, `customGeminiModels`, ma trận `modelCredits` và `calibrationMode`).
- **Xoay Tối Đa 5 Key Trước Khi Chuyển Fallback Model (Trừ Điểm Danh), Bảo Toàn Lỗi Gốc & Cứu Hộ Timeout (`gemini-3.5-flash-lite` High)**:
  + **Đổi đủ 5 key mới fallback (mọi tác vụ trừ Điểm danh)**: Trên `runAi()` với `isAttendance === false` (Giải bài Autopilot, Vẽ hình GeoAI, Soạn điều khoản), mỗi mô hình thử tối đa **5 API key khác nhau** (`MAX_KEYS_PER_MODEL = 5`, hoặc toàn bộ pool nếu `< 5` key, trần tổng toàn request `MAX_NON_ATTENDANCE_CALLS = 15`). Lỗi `400/401/403/404/429/500/503` trên key nào sẽ ghi `settle`, loại trừ `keyHash` đó và lập tức đổi sang key tiếp theo trên **cùng mô hình hiện tại**; chỉ khi đổi hết 5 key mà tất cả đều lỗi mới chuyển sang mô hình dự phòng (`models[1]` → `models[2]`). Riêng **Điểm danh (`isAttendance = true`)** giữ nguyên trần tiết kiệm `MAX_UPSTREAM_CALLS = 3`.
  + **Bảo Toàn Lỗi Gốc & Telemetry**: Kiểm tra ngân sách ngay sau `reserve()` trước khi vào `callGemini()`, chỉ strip `thinkingConfig`/`responseSchema` khi HTTP `400` thực sự báo lỗi cấu hình thinking/schema, ghi `failoverHistory` vào telemetry Mục 5, và bảo toàn lỗi upstream thật (`preservePriorError`) thay vì ghi đè bằng `'Đã dùng hết số lần gọi AI cho phép.'`. Ở client (`autopilot.js`), đồng hồ live timer tham chiếu trực tiếp DOM từng dòng log và dọn sạch timer cũ qua `_activeAiTimerCleanup` để không kẹt `00:00.0` qua các vòng auto-retry; overlay `[AUTO] Tự nộp sau Xs` chỉ giữ nút `🛑 HỦY AUTO` (đã bỏ nút `⚡ NỘP NGAY`).
  + **Thời gian suy luận mở rộng (Max 200s) — 1 câu = 1 lần gọi AI & Cứu Hộ Timeout `gemini-3.5-flash-lite` (`high`)**: Không chạy song song model thứ 2 khi model chính chưa hết hạn (bỏ cơ chế speculative race 50s để tránh gọi AI 2 lần cho 1 câu). Model chính được chờ trọn vẹn tối đa `200s` (timeout phủ cả bước nhận headers lẫn đọc SSE stream); nếu thực sự quá hạn (`isTimeout` / `504`), hệ thống ngắt sạch (không xoay 5 key hay thử tiếp endpoint cho model bị treo) và chuyển thẳng sang **`gemini-3.5-flash-lite` (`thinkingLevel: 'high'`)** để trả kết quả nhanh.
  + **Giữ Nguyên Toàn Bộ Văn Bản Đề Bài Gốc**: `buildSolvePrompts` giữ nguyên 100% nội dung `question` gốc từ client gửi lên AI, không xóa từ/cụm từ qua `cleanQuestionText`.
  + **Luồng SSE Streaming Thống Nhất**: Toàn bộ các tác vụ gọi AI (Autopilot, Điểm danh Daily Quiz) đều dùng chuẩn HTTP Streaming (SSE) với gói nhịp tim `: keep-alive\n\n` định kỳ 2.5s, triệt tiêu hoàn toàn lỗi Cloudflare 524 Timeout và cho phép hiển thị tiến trình suy luận realtime.
  + **Quy chuẩn ghi nhận Rate Limit & Credits**: Dù model chính hay model dự phòng thành công, hệ thống đều ghi nhận chuẩn xác chỉ số RPM/RPD và trừ Usage/Credits theo đúng model và thinking level thực tế mang lại đáp án.
- **Vượt Chặn Vị Trí (Location Error Bypass)**: Tất cả request AI bắt buộc ưu tiên định tuyến qua Cloudflare AI Gateway để Google nhận diện IP từ US, triệt tiêu lỗi `User location is not supported for the API use` tại Việt Nam.

---

## 5. Rate Limiting, Ma Trận Credits Chi Tiết & Lịch Sử Gọi AI Chi Tiết

| Pool | Cooldown | RPM |
|------|----------|-----|
| Default | 20s/key | 3 |
| Advanced | 60s/key | 1 |
| Gemini/Reasoning | 4s/key | 15 |

### Ma Trận Định Giá Credits Chi Tiết (Model & Thinking Level Pricing Matrix)
Hệ thống chuyển đổi toàn diện sang cơ chế tính Credits theo Mô hình và Thinking Level cụ thể (do Admin tùy chỉnh linh hoạt trên Admin Panel):
- **Gemini 4 Hydrogen**: XHigh = 40 Credits, High = 30 Credits, Medium = 20 Credits, Low = 15 Credits.
- **Gemini 3.8 Flash**: High = 30 Credits, Medium = 20 Credits, Low = 15 Credits.
- **Gemini 3.6 Flash**: High = 25 Credits, Medium = 15 Credits, Low = 10 Credits, Minimal = 8 Credits.
- **Gemini 3.5 Flash Lite**: High = 15 Credits, Medium = 10 Credits, Low = 6 Credits, Minimal = 5 Credits.
- **Gemini 3.1 Flash Lite**: High = 12 Credits, Medium = 8 Credits, Low = 5 Credits, Minimal = 3 Credits.
- **DeepSeek-V4.1-Flash-1017 (Deploy Models)**: XHigh = 20 Credits, High = 15 Credits, Low = 8 Credits, Minimal = 5 Credits.
- **Z.AI GLM-5.3-Flash (Deploy Models)**: XHigh = 15 Credits, High = 10 Credits, Low = 5 Credits.
- **10 mô hình Intellavus (`intellavus.com`), Groq Cloud (`qwen/qwen3.8-27b`), OpenRouter Free & 10 mô hình Beeknoee (`beeknoee.com`)**: Định giá Credits riêng theo từng model và thinking level, tùy chỉnh trực tiếp trong các mục gập gọn trên Tab Hạn Mức.
- **Quản Trị Custom Models (Google AI Studio)**: Tự động sinh Card định giá Credits riêng cho từng model tự thêm theo đúng các Thinking Level mà model đó hỗ trợ. Đồng thời hiển thị đầy đủ trong Bảng Tổng Hợp Quota Pool (Mục 2).
- **Hệ số Vẽ Hình Toán Học**: Áp dụng hệ số nhân tùy chỉnh ($x2$ mặc định) cho các câu hỏi kích hoạt AI Vẽ Hình Toán SGK.
- **Đơn vị Hạn Mức Duy Nhất**: Bỏ hoàn toàn ô "Số câu giải tối đa hàng ngày" (Daily Limit) để tránh xung đột; hệ thống quản lý 100% bằng **Tổng Credits Cấp Ngày** (Free: 100cr; Pro: 0 hoặc tùy chỉnh), tự động hiển thị số câu ước tính tương đương trực quan.
- **Thanh Usage trực quan**: Bên ngoài người dùng chỉ nhìn thấy thanh tiến trình dạng phần trăm duy nhất (`X %`, dấu cách trước `%`), hệ thống tự động quy đổi và trừ số Credits ngầm theo model thực tế.

### Mục 5: Lịch Sử Gọi AI Chi Tiết & Thống Kê Token Server Theo Ngày (Live Audit & Telemetry)
- Toàn bộ các cuộc gọi AI (Autopilot, Điểm danh, Vẽ hình Toán, Soạn điều khoản — bao gồm cả lỗi `400/403/429/503` phát sinh trước khi gọi upstream) được lưu trữ 500 bản ghi gần nhất trong SQLite Durable Object (`MetricsCoordinator`), kèm đếm **Token In / Token Out / Thinking / Total** lấy nguyên bản 100% từ `usageMetadata` của Gemini API (`extractUsageMetadata`, tuyệt đối không tự ước lượng phía client/server). Giới hạn đầu ra mặc định của `buildGeminiBody` là **64K (`maxOutputTokens: 65536`)**; nhánh giải ảnh `prompts.js` đã bỏ dòng thừa `"Hãy đọc kỹ hình ảnh và giải chi tiết, trọn vẹn..."`. Lượt gọi Auto-Router `gemini-decision-2` nếu trả về `usage` cũng được ghi nhận qua `recordTokens`.
- Tích lũy token theo ngày (múi giờ Thái Bình Dương PT — reset `00:00 PT`, tức `15:00` giờ VN vào mùa đông PST), phân bổ theo từng mô hình & từng tác vụ, **lưu bền vững theo shard từng ngày `token-day:{date}`** (`token-day:index`) trong Durable Object (tự đồng bộ rollover sang ngày mới) và đồng bộ xuống Firestore `ai_metrics/{date}` (`schemaVersion: 4`); thao tác reset RPM/RPD trong ngày vẫn bảo toàn trọn vẹn bộ đếm token đã dùng.
- Lưu trữ shard chi tiết đầu vào/đầu ra (`call-detail:{id}:meta|in|out|thought`, tối đa 150 cuộc gọi gần nhất qua `call-detail:index`, xóa đồng bộ khi `clearCalls()`) cho phép Admin/CTV bấm vào cột `Nội Dung / Tóm Tắt` để mở modal `#aiCallDetailModal` xem trọn vẹn **System Prompt, Input, Thoughts và Full Output** từ server.
- Ghi nhận chi tiết mỗi cuộc gọi (`recordAiRunLogs`): ghi riêng từng chặng model thực tế chạy (nếu model chính lỗi/timeout chuyển sang dự phòng, Mục 5 lưu đầy đủ cả bản ghi thất bại/timeout của model chính lẫn bản ghi dự phòng/cứu hộ thành công với badge `⏱️ Dự phòng Quá Giờ (Timeout)` hoặc `↩️ Mô hình Dự phòng`), Thời gian, Tác vụ, Người gọi (UID/Email/Cấp bậc), Mô hình & Thinking Level, Token (In/Out), Thời gian xử lý từng chặng (Elapsed ms), Trạng thái, Chi phí Credits và Tóm tắt câu hỏi.
- Hỗ trợ endpoint `/api/v2/admin/ai-calls` (GET, DELETE), `GET /api/v2/admin/ai-calls/:id` (GET chi tiết full In/Out/Thinking), `/api/v2/admin/token-history` (GET, gộp DO + Firestore) và phát sóng realtime qua SSE stream `/api/v2/events` (sự kiện `ai_call` và `metrics`).
- Giao diện Admin Panel hiển thị thêm 3 thẻ thống kê Token hôm nay (`Token In`, `Token Out`, `Tổng Token`), cột `Token (In / Out)` trong nhật ký cuộc gọi, bảng lịch sử token đa ngày (`#aiTokenHistoryCard`, lọc 30/90/180/365 ngày & tổng tích lũy), thanh lọc/cột `Tác Vụ` chống xuống dòng (`white-space: nowrap`) và đã sửa tiêu đề trùng Mục 2 Matrix.

### Rate Limiting & Metrics Tracking
- **Ghi Nhận RPM & RPD Toàn Hệ Thống (Mọi User)**: TẤT CẢ các tài khoản khi gọi AI đều **BẮT BUỘC lưu và cập nhật chỉ số RPM & RPD** vào Firestore metrics (`ai_metrics/{today}`).
- **Cơ Chế Mô Hình Cho Từng Profile (Chính & Dự Phòng Đều Chọn Thinking Level)**:
  + **Mô hình chính (Ưu tiên 1)**: Lựa chọn model kèm dropdown **Thinking Level** (`minimal`, `low`, `medium`, `high`) theo đúng danh sách mà model đó hỗ trợ.
  + **Mô hình dự phòng (Fallback)**: Tự động kích hoạt khi mô hình chính hết hạn mức quota hoặc lỗi rate limit, cũng được cấu hình dropdown **Thinking Level** độc lập.
  + Mọi cấu hình thinking level và model được lưu vào Firestore `config/main.aiModelConfig` và đồng bộ tức thì sang Cloudflare Worker.
- **Thinking Level Matrix**:
  + Thay thế toàn bộ thinking budget sang thinking level (`thinkingConfig: { thinkingLevel }`), không còn gửi thinkingBudget và không có mức tắt (off).
  + `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-3.6-flash`: hỗ trợ 4 mức (`minimal`, `low`, `medium`, `high`).
  + `gemma-4` (nếu thêm): hỗ trợ 2 mức (`minimal`, `high`).
  + `gemini-3.8-flash`: hỗ trợ 3 mức (`low`, `medium`, `high`).
  + `gemini-4-hydrogen`: hỗ trợ 4 mức (`low`, `medium`, `high`, `xhigh`).
  + `gemini-helium`: hỗ trợ 5 mức (`minimal`, `low`, `medium`, `high`, `xhigh`, mặc định `high`).
  + Groq `qwen/qwen3.8-27b`: 4 mức (`minimal`→`none`, `low`, `medium`, `high` tương ứng native `xhigh`).
  + OpenRouter `z-ai/glm-5.3:free`: 3 mức (`low`, `high`, `xhigh`, luôn bật suy luận); `nvidia/nemotron-3.5-super-vl:free`: 5 mức (`minimal`–`xhigh`).
  + Beeknoee (map `reasoningEffortMap` riêng qua `resolveDeployReasoningEffort`): `deepseek-v4.1-flash-1214` (`minimal`/`low`/`high`/`xhigh`→`max`), Claude 5.5 (`low`–`xhigh`, adaptive luôn bật), `gpt-6-luna` & `gpt-6.1-terra` (`minimal`–`xhigh`), `gpt-6.2-sol` (`low`–`xhigh`, không hỗ trợ `none`), `gemini-4-neon` & `gemini-4-hydrogen` (`low`–`xhigh`), `gemini-4-carbon` (`low`–`high`).
  + IFM `IFM/K2-Horizon-375B-A23B`: 4 mức (`low`, `medium`, `high`, `xhigh`, luôn suy luận).
  + Custom Gemini Models: Hỗ trợ gắn thẻ mảng các mức thinking được phép khi khai báo model trong Admin.
- **Quản Trị API Keys (Kiểm Tra & Bật/Tắt)**:
  + Nút kiểm tra trạng thái hoạt động: Cho phép kiểm tra từng key (`POST /api/v2/admin/keys/:id/test`) hoặc kiểm tra hàng loạt (`POST /api/v2/admin/keys/test-all`) thông qua ping Google AI Studio API (`v1beta/models`).
  + Công tắc bật/tắt (active/disabled): Cho phép tạm ngừng sử dụng key mà không cần xóa khỏi hệ thống.
  + Toàn bộ key lưu trữ mã hóa envelope AES-GCM trong Worker KV `secrets:gemini-keys:v1`.
- **GeoAI Studio Labs v25.5 & Sư Phạm Nối Đoạn Thẳng Mệnh Đề Chứng Minh**:
  + Tích hợp trực tiếp quy tắc sư phạm hình học vào System Prompt v25.5 (`MASTER_ZERO_INTERPOLATION_PROMPT` và `COMPACT_SGK_PROMPT`): Bắt buộc AI phân tích toàn bộ câu hỏi và các mệnh đề chứng minh ở từng ý $a, b, c, d$ để sinh lệnh vẽ đầy đủ các đoạn thẳng (như `Segment(M,N)`), không sử dụng thuật toán regex chắp vá bên ngoài nhằm đảm bảo tính chính xác hình học tuyệt đối.
  + Xuất ảnh PNG trong Labs và Extension bắt buộc phủ nền trắng đục 100% (`#FFFFFF`), loại bỏ hoàn toàn hiện tượng nền trong suốt gây lỗi hiển thị trên nền tối hoặc nền đen của Hoidap247.
- **Cơ Chế Bypass Bộ Lọc Từ Cấm & Link/URL Trúng Đích (Targeted Selective Masking)**:
  + Áp dụng đồng bộ cho **cả 3 khu vực**: Bình luận & Hỏi chi tiết (Comments), Đặt câu hỏi mới (Questions), và Bài trả lời chính (Answers in TinyMCE / Form).
  + **Bypass Toàn Diện Link & URL Ngoại Tuyến**:
    - Tự động lách giao thức (`https://`, `http://`, `ftp://`) và tiền tố `www.` bằng cách chèn `\u200B` và thay thế ký tự đồng hình Cyrillic (`h\u200Bttрs:\u200B//`), vô hiệu hóa hoàn toàn regex phía client React của Hoidap247: `/(https?:\/\/[^\s]+)/g`.
    - Tự động lách các đuôi tên miền quốc tế và Việt Nam (`.com`, `.vn`, `.net`, `.org`, `.edu.vn`, `.com.vn`, `.xyz`, v.v.) bằng `.\u200B` và ký tự Cyrillic, ngăn chặn bộ lọc tên miền của máy chủ.
    - Tự động vô hiệu hóa các thẻ và lệnh LaTeX chứa link như `$href`, `$\href`, `\href`.
  + **Nguyên tắc An Toàn Tuyệt Đối**: KHÔNG ĐƯỢC chèn `\u200B` hay thay thế ký tự hàng loạt trên toàn bộ chuỗi văn bản. Chỉ thay thế **trúng đích** các từ nằm trong danh bạ từ cấm / nhạy cảm và các mẫu đường dẫn URL.
  + **Bảo Vệ 100% Công Thức Toán & Mã Nguồn**: Tuyệt đối bảo toàn nguyên vẹn 100% các khối công thức LaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`, `[tex]...[/tex]`), các thẻ HTML (`<pre>`, `<code>`, `<p>`, `<span>`, `<img>`, v.v.), HTML entities (`&...;`), và code block (```...```). Toàn bộ văn bản bình thường không chứa từ cấm phải là ký tự tiếng Việt Latin chuẩn, không lẫn ký tự lạ.
  + **Kiến Trúc Đa Lớp Phòng Thủ (Multi-Tier Defense)**:
    - **Lớp 1 (DOM Proactive Paste & Capture Interceptor)**: Tự động lách ngay khi người dùng dán (paste) link/từ cấm vào ô nhập, bắt sự kiện Click nút gửi, phím Enter và Submit form trên `content.js`, đồng thời xử lý văn bản AI trước khi setContent vào TinyMCE trong `autopilot.js`.
    - **Lớp 2 (Main World Network Interceptor)**: Hook `window.fetch` và `XMLHttpRequest` trong `interceptor.js` để biến đổi payload (JSON, FormData, URLSearchParams) của các endpoint `action/comment`, `action/question`, `question/add`, `answer/add`, `action/answer`. Đồng thời nạp động từ cấm từ `action/system_config` và trả về `list_banned_word: []` để vô hiệu hóa hoàn toàn popup chặn của React frontend.

### Hệ Thống Credits & Thanh Usage Phân Cấp (Zero-Exposure)
- **Cơ chế tính điểm Credits ngầm**: Hệ thống quản lý toàn bộ định mức sử dụng theo Credits tại server (`config/main` -> `planQuotas`):
  + `freeDailyCredits`: Hạn mức mặc định hàng ngày của gói FREE (mặc định 100 Credits).
  + `proDailyCredits`: Hạn mức mặc định của gói PRO (0 = không giới hạn).
  + Chi phí Credits từng tác vụ: `creditCostStandard` (mặc định 10), `creditCostAdvanced` (mặc định 15), `creditCostReasoning` (mặc định 25), `creditCostGeometry` (mặc định 10).
  + **Credits Điểm Danh (Daily Quiz)**: Tính Credits chuẩn xác theo Model và Thinking Level đã cấu hình cho profile `attendance` (`config.aiModelConfig.attendance` / `dailyQuiz`) dựa trên ma trận pricing credits thực tế (ví dụ: Gemini 3.1 Flash Lite medium = 8 credits). Kiểm tra hạn mức trước khi giải và trừ Credits khi có kết quả.
  + **Credits Auto Vote + Tim**: Cấu hình linh hoạt qua `creditCostVoteTim` (mặc định 1 Credit / câu hỏi nộp Vote + Tim) từ Admin Dashboard. **Một lần nộp vote + tim ở đây được tính theo từng CÂU HỎI** (mỗi câu hỏi được nộp vote/tim tốn `xyz` Credits, bất kể câu đó nộp cả vote lẫn tim hay chỉ vote/chỉ tim, hoàn toàn **không tính theo lần ấn nút** nộp nhiều câu). Client thực hiện pre-flight dry-run check qua `POST /api/v2/votes/record-usage` trước khi nộp hàng loạt; nếu số câu quét lớn hơn hạn mức hiện có (`0 < maxAffordableQuestions < total`), hệ thống hiển thị Modal `#voteQuotaSelectModal` cho người dùng chọn đúng số câu muốn ưu tiên gửi; sau khi hoàn tất nộp sẽ gửi số lượng câu hỏi thành công thực tế để trừ Credits nguyên tử và cập nhật thanh % Usage.
  + Hệ số câu có vẽ hình: `geometryUsageMultiplier` (mặc định x2). Khi giải câu hỏi có vẽ hình, câu hỏi tiêu tốn gấp đôi Credits.
  + Cấp hạn mức Credits riêng cho từng người dùng: Admin có thể thiết lập `customDailyCredits` trực tiếp trên từng tài khoản người dùng (`users/{uid}`), ghi đè hạn mức mặc định của gói mà không cần nâng Pro.
- **Bảo Mật Giao Diện Đối Với User Thường (Percent-Only UI & Trừ Credits Động)**:
  + Người dùng thông thường trên Extension và Website CHỈ ĐƯỢC nhìn thấy thanh tiến trình phần trăm `%` hạn mức CÒN LẠI (`Usage hôm nay: X %`, `100 %`, `0 % (Hết lượt)`, hoặc `Không giới hạn`). Ký tự số luôn cách một dấu cách trước ký tự `%` (ví dụ: `100 %`, `90 %`). Đầu ngày bắt đầu ở 100 %, mỗi tác vụ trừ dần Credits tương ứng (câu có vẽ hình trừ x2).
  + Tuyệt đối không để lộ số điểm thô (raw credits e.g. `45 / 100`) ra ngoài giao diện người dùng thường để tránh lộ cơ chế định giá và làm rối giao diện.
- **Đăng Nhập Thống Nhất Web-First SSO (Trang `/login` Riêng → Extension) & Hiển Thị Giao Diện Free Khi Chưa Đăng Nhập**:
  + **Hiển thị đầy đủ gói Free nhưng chặn thực thi (`requireExtAuth`)**: Khi chưa đăng nhập, Extension vẫn hiển thị đầy đủ các thẻ & điều khiển gói Free (`#configCard`, `#autoVoteCard`, `#bypassCommentCard`, `#startBtn`, `#dailyQuizBtn`, `#startVoteBtn`, model `Auto`/`AI Standard`/`AI Pro`, khóa `#smartFilterLock`). Khi người dùng thao tác nút chạy nhiệm vụ (`startAutoPilot`, `runDailyQuizFlow`, `runManualGeometryDrawFlow`, `startVoteBtn`, `submitVoteBtn`, `bypassCommentToggle`), hệ thống chặn ngay qua `requireExtAuth()`, hiện thông báo toast và nháy sáng khung đăng nhập `#authSection`.
  + **Web-First SSO qua trang riêng `/login`**: Loại bỏ hoàn toàn `chrome.identity.launchWebAuthFlow` và quyền `"identity"` trên Extension. Khi bấm `Đăng nhập qua Website`, `background.js` cấp mã `state` nonce, ghi nhớ tab Hoidap247 đang mở và mở `https://hoidap247automation.netlify.app/login?source=extension&state=...&extId=...` (kèm `&switch=1` nếu vừa đăng xuất). Listener `chrome.runtime.onMessage` trong `core/auth.js` bắt buộc là hàm đồng bộ (không `async`) để không chiếm kênh `sendResponse` của `background.js`.
  + **Trang Đăng nhập `/login` & Auth-Success `/auth-success` (`login.html`, `login.css`, `login.js`, `ext-sso-client.js`)**: Đồng bộ đầy đủ bản sắc Liquid Glass × Gemini Aurora của trang chủ với Navbar chuẩn, 2 quả bóng tím 3D tương tác (`#globalBlobContainer` + `interactive-ui.js`), Footer 3 cột và hoạt động trực tiếp **Modal Nạp Code PRO (`#proRedeemModalOverlay`)** & **Trang Cá Nhân / Mã Giới Thiệu (`#dashboardModalOverlay`)** (tự hủy auto-redirect khi mở modal, nạp xong tự đồng bộ trạng thái PRO sang Extension ngay). Hỗ trợ đăng nhập Google hoặc xác nhận 1 chạm / đổi tài khoản Google (`prompt: 'select_account'`), bắn phiên xuống Extension qua `window.HD247ExtBridge` (2 kênh: `web-auth-bridge.js` `postMessage` khóa origin + fallback `externally_connectable`, chỉ dừng ở kênh 1 khi nhận được `success: true` hoặc `error` hợp lệ). Khi thành công chuyển sang màn hình `#authSuccessView` (`/auth-success?app=extension` hoặc `/auth-success`) với Canvas vòng hạt quang phổ lấy cảm hứng Google Antigravity (`#antigravityHaloCanvas`, GPU-Saver không `backdrop-filter`, không `shadowBlur`) và tự đếm ngược 3 giây quay lại tab `hoidap247.com` (hoặc bấm `Ở lại trang web`).
  + **Trang Chủ Flagship Hydro Edition (`index.html`, `water-engine.js`, `interactive-ui.js`, `style.css`, `app.js`)**:
    - **Mặt nước WebGL (`water-engine.js`, bật qua `<body data-water="on">`)**: mô phỏng sóng 2D ping-pong half-float `60Hz` với độ nhớt bề mặt (`mix(s.r+s.g, avg, 0.06)`), nét rê chuột dạng đoạn liên tục (capsule) gộp 1 lần/khung + giới hạn bão hòa biên độ chống chồng chéo, vòng nước đứng yên nhỏ gọn nhịp `1.45s`, và chỉ ngủ khi biên độ `< 0.00002` (tan hết vô hình, không mất cụt lủn; đứng yên = 0% GPU).
    - **Bong bóng nước & Màng đàn hồi 2 quả bóng tím (`interactive-ui.js`)**: bong bóng bay lên dùng mặt nạ Fresnel tán mềm (`destination-in`) óng ánh màng mỏng không viền dày, kèm bọt khí li ti và vỡ bóng gợn sóng. 2 quả bóng tím góc màn hình (`#globalBlobContainer`) chạy màng đàn hồi WebGL theo alpha ảnh, ấn lõm và nảy jelly chân thực khi lướt/chạm chuột (nghỉ = 0% GPU).
    - **Nội dung & CTA mới**: Hero kèm nút tải Extension duy nhất thiết kế **Kính trong suốt VisionOS + viền ánh sáng xanh-tím chạy quanh mép 1.5px** (`@property --beam-angle` + `mask-composite: exclude` giữ lõi kính trong suốt, siêu gọn chỉ gồm icon tải mảnh + `Tải Extension`), lưới Bento Tính năng với Terminal mô phỏng AI chạy thật (`initAiTerminalDemo`), hướng dẫn 3 bước có ảnh, bảng giá Free/Pro đồng bộ hạn mức động từ `/api/v2/config/extension` (`applyPlanQuotasToPricing`) + chính sách thưởng PRO, và mục Hỏi đáp (FAQ). Thanh Navbar & Admin Tabs (`style.css`, `admin.css`) tối ưu co giãn đa ngưỡng (`1280px`/`1120px`/`960px`) tránh tràn khi đăng nhập Admin.
  + **Feedback Carousel Trang Chủ (`app.js`, `style.css`, `interactive-ui.js`)**: `renderFeedbackCarousel` tự động lặp và nhân đôi danh sách thẻ (`halfHtml + halfHtml`, tối thiểu 4 thẻ/nửa khi có `>= 2` đánh giá), gắn class `.auto-scroll` + `--carousel-duration` cùng `padding-right: 22px` để chạy vòng lặp `translateX(-50%)` mượt vô tận; `initCarouselObserver` theo dõi khung nhìn `.feedback-carousel` (`threshold: 0.01`) bật/tắt `.is-in-view`; bấm mũi tên thủ công tạm dừng và tự nối lại auto-scroll sau 7 giây.
  + Đồng bộ thụ động từ Website chính (`app.js`, `history.html`): đăng nhập mới, nạp Code PRO / Referral hay bấm Đăng xuất trên Website đều tự bắn tín hiệu cập nhật/đăng xuất sang Extension qua `HD247ExtBridge`; `background.js` kiểm tra chặt `sender.origin` và tôn trọng cờ `ext_just_logged_out`/`ext_logged_out_at` để không hồi sinh phiên đã đăng xuất.
  + Phiên đăng nhập `ext_auth_user` và phiên bản điều khoản `ext_terms_accepted_version` vẫn được đồng bộ lưu trữ đa tầng trên `chrome.storage.local`, `chrome.storage.sync`, `localStorage` và Firestore user profile để phục hồi khi cập nhật tiện ích (chỉ phục hồi khi không có cờ đăng xuất chủ động `ext_logged_out_at`).

### Cơ Chế Phòng Thủ Chống Khai Thác Quota Tam Giác Khép Kín (Triangular Shared Quota Pool: Hoidap247 • IP • Google)
- **Kiến trúc phòng thủ 3 chiều (Triangular Binding)**:
  + **Tài khoản Google (`uid`)**: Danh tính đã xác thực qua Firebase Auth ID Token trên Edge Worker.
  + **Tài khoản Hoidap247 (`canonical_hd`)**: Nick Hoidap247 trích xuất tự động từ trang đang giải bài (`last_hd247_user`), chuẩn hoá loại bỏ domain và ký tự lạ: `raw.split('/').filter(Boolean).pop().replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()`.
  + **Địa chỉ IP (`canonical_ip`)**: Trích xuất trực tiếp từ header đáng tin cậy của Cloudflare (`CF-Connecting-IP`), chuẩn hóa document key `ip_{ip.replace(/[^a-zA-Z0-9]/g, '_')}`.
- **Bể Usage Dùng Chung (Shared Quota Pool)**:
  + Đối với tài khoản **FREE**: Hệ thống kiểm tra đồng thời cả 3 bản ghi (`usage/{uid}`, `usage/hd_{canonical_hd}`, `usage/ip_{canonical_ip}`) theo ngày hiện tại:
    $$\text{effectiveUsagePoints} = \max(\text{usage}_{\text{uid}}, \text{usage}_{\text{hd}}, \text{usage}_{\text{ip}})$$
    $$\text{effectiveCount} = \max(\text{count}_{\text{uid}}, \text{count}_{\text{hd}}, \text{count}_{\text{ip}})$$
  + Bất kỳ tài khoản Free nào cùng địa chỉ IP hoặc cùng nick Hoidap247 đều dùng chung một hạn mức Usage/Credits trong ngày.
- **Phát hiện đổi tài khoản Google (Account Switch Detection) & Modal Thông Báo**:
  + Khi hệ thống ghi nhận `lastUid` trên bản ghi IP hoặc HD247 khác với `uid` đang gọi và đã phát sinh usage (`count > 0` hoặc `usagePoints > 0`), server gắn cờ `switchedAccount: true` và `sharedQuota: true`.
  + Khi bể dùng chung hết hạn mức (hoặc khi người dùng đổi tài khoản Google), Extension hiển thị modal cảnh báo (giao diện chuẩn như thông báo hết Credits, icon ⚠️, kính mờ VisionOS):
    > *"Hệ thống phát hiện bạn đã đổi tài khoản. Các tài khoản có chung địa chỉ IP hoặc chung tài khoản Hoidap247 sẽ dùng chung hạn mức Credits hôm nay..."*
    Kèm hai nút hành động: `💎 Nâng cấp PRO` (mở nhanh card nạp mã PRO) và `Đã hiểu` (đóng modal và dừng autopilot).
- **Ghi nhận đồng bộ nguyên tử (Single-Batch Atomic Commit)**:
  + Khi câu hỏi giải thành công (hoặc vẽ hình), `incrementUsage` đóng gói tất cả các writes (`uid`, `hd_{canonical_hd}`, `ip_{canonical_ip}`) trong **duy nhất 1 lệnh `firestore.commit`**, đảm bảo 0 độ trễ cộng thêm và tính toàn vẹn 100%.
- **Miễn trừ tài khoản trả phí (PRO & Uncapped Exemption)**:
  + Người dùng PRO (`isPro === true`) và Admin/Contributor (`isUncapped === true`) được miễn trừ hoàn toàn khỏi giới hạn dùng chung Free để đảm bảo quyền lợi tài khoản trả phí.

### Đảm Bảo Kết Xuất Hình Vẽ Hình Học Phẳng & Hình Học Không Gian 3D (GeoAI Universal Engine)
- **Nền Trắng Tuyệt Đối (Opaque Pure White `#ffffff`)**: Canvas renderer kết xuất hình ảnh luôn tô nền trắng đục 100% (`ctx.fillStyle = '#ffffff'; ctx.fillRect(...)`) trước và sau khi scale DPR. Tuyệt đối không để ảnh PNG có kênh alpha trong suốt (transparent) khi upload lên Hoidap247, vì hệ thống xử lý ảnh của Hoidap247 sẽ tự động biến vùng trong suốt thành nền đen thui (`#000000`) che mất các nét vẽ màu tối.
- **Hỗ Trợ Lệnh Độc Lập & Khâu Đoạn Thẳng (Auto-Segment Synthesizer)**:
  + Parser hỗ trợ cả các lệnh độc lập không có dấu `=` (như `Polygon(A, B, C)`, `Segment(A, B)`, `Circle(O, R)`).
  + Khi AI chỉ trả về tập hợp các điểm rời rạc hoặc lệnh `Polygon` mà không khai báo đoạn thẳng `Segment`, Auto-Segment Synthesizer tự động nhận diện và khâu các đoạn thẳng nối kín các đỉnh, đảm bảo hình vẽ luôn hoàn chỉnh, không bao giờ xuất hiện tình trạng hình ảnh chỉ có vài chấm trắng cô lập.
- **Hình Học Không Gian 3D (SGK 11 & 12)**:
  + Dựng hình theo phép chiếu song song / xiên góc chuẩn SGK (Cavalier projection).
  + Đường nét chuẩn mực: Cạnh thấy vẽ nét liền (`Segment(A, B)`), cạnh khuất / đường che khuất bắt buộc vẽ nét đứt (`dashed_seg(A, B)`). AST Healer tự động bổ sung đoạn thẳng cho các cặp điểm khai báo trong `dashed_seg` nếu chưa có `Segment`.
  + Tọa độ cơ sở chuẩn hóa (Coordinate Baselines) cho các khối chóp đáy tam giác/tứ giác ($S.ABC, S.ABCD, S.ABCDE$), khối lăng trụ đứng/xiên ($ABC.A'B'C', ABCD.A'B'C'D'$), hình hộp và hình lập phương.
  + Hỗ trợ đầy đủ ký hiệu đỉnh có dấu phẩy trên (`A', B', C', D', M'`) và chỉ số dưới (`A_1, B_1`) qua tokenizer mở rộng và font Serif chuẩn Toán học.
  + Bộ lọc Smart Filter `#geo` hỗ trợ toàn diện các từ khóa không gian: `hình chóp`, `tứ diện`, `lăng trụ`, `hình hộp`, `lập phương`, `mặt phẳng`, `mặt cầu`, `đường sinh`, `thiết diện`, v.v.

### Bộ 12 System Prompt Sư Phạm Chuyên Biệt Theo Môn & Thanh Quản Trị Tab Ngang
- **12 Bộ System Prompt Riêng Biệt (`subjectPrompts`)**:
  + Mỗi môn học sở hữu một bộ system prompt chuyên sâu theo chuẩn sư phạm chương trình GDPT mới:
    1. **Toán học (`math`)**: Chuẩn LaTeX chặt chẽ, lập luận logic từng bước. **BẮT BUỘC giải đầy đủ 100% tất cả các câu/ý phụ (a, b, c, d...)**, tuyệt đối không dừng giữa chừng. Chỉ được xuất tín hiệu `T-P-R-A-D-T-B-D` ở dòng cuối cùng sau khi đã giải xong toàn bộ các câu hỏi.
    2. **Vật lí (`physics`)**: Tóm tắt đề bài, liệt kê đại lượng, công thức gốc, đổi đơn vị SI, kết luận kèm đơn vị.
    3. **Hóa học (`chemistry`)**: Bắt buộc danh pháp quốc tế IUPAC mới nhất (Sulfur, Sulfate, Hydrochloric acid...), viết phương trình ion thu gọn khi cần, giải thích bản chất phản ứng.
    4. **Sinh học (`biology`)**: Chuẩn thuật ngữ di truyền, sinh thái, tế bào, sơ đồ lai chuẩn quy ước.
    5. **Ngữ văn (`literature`)**: Nghị luận văn học/xã hội có mở - thân - kết, dẫn chứng tiêu biểu, giàu cảm xúc và tính nhân văn, tránh sáo rỗng.
    6. **Tiếng Anh (`english`)**: Đưa ra đáp án chuẩn ngữ pháp, dịch nghĩa tiếng Việt, phân tích ngữ pháp / cấu trúc câu, giải thích rõ vì sao chọn đáp án đó.
    7. **Tin học (`informatics`)**: Định dạng code chuẩn qua thẻ `<pre class="language-*"><code>` tương thích TinyMCE codesample, chú thích thuật toán và độ phức tạp.
    8. **Lịch sử (`history`)**: Trình bày bối cảnh, diễn biến, kết quả, ý nghĩa lịch sử và bài học kinh nghiệm khách quan, chính xác theo mốc thời gian.
    9. **Địa lí (`geography`)**: Phân tích biểu đồ, bảng số liệu, liên hệ mối quan hệ tự nhiên - kinh tế - xã hội theo vùng miền.
    10. **GDCD / KTPL (`gdcd`)**: Trích dẫn quy định pháp luật hiện hành, phân tích tình huống khách quan, tư vấn phương án giải quyết hợp hiến hợp pháp.
    11. **Công nghệ (`technology`)**: Bám sát tiêu chuẩn kỹ thuật, quy trình công nghệ, an toàn lao động và ứng dụng thực tiễn.
    12. **Môn khác / Chung (`general`)**: Bộ giải đa năng, sư phạm, chuẩn mực cho mọi môn học còn lại.
- **Thanh Chuyển Tab Ngang Gọn Gàng & Mục 4 Riêng Biệt Trong Admin Panel**:
  + Tách riêng **Mục 4: 📝 Cấu Hình System Prompts (Cloud Config)** thành phân hệ độc lập trong Panel Quản trị AI.
  + Các ô nhập System Prompt được mở rộng chiều cao tối đa (`min-height: 340px - 380px`), trang bị thanh cuộn mượt và cho phép kéo dãn linh hoạt để biên tập thoải mái.
  + Giao diện quản trị prompt sử dụng thanh chuyển tab ngang (`[📐 Toán]` `[⚡ Vật lí]` `[🧪 Hóa học]` ... `[📐 AI Vẽ hình]` `[🎯 Điểm danh]` `[📜 Điều khoản]`), giúp tiết kiệm diện tích tối đa, chuyển đổi tức thì giữa các môn và lưu trữ đồng bộ vào `config/main.subjectPrompts`.
  + **Tự Động Nạp Bản Chuẩn v25.5 SGK Cho Prompt Vẽ Hình**: Ô System Prompt AI Server Vẽ Hình luôn được nạp sẵn nội dung chi tiết của `MASTER_ZERO_INTERPOLATION_PROMPT` v25.5 của Server, tuyệt đối không bị trống/blank trên giao diện, đồng thời cung cấp các nút "Nạp bản chuẩn v25.5" và "Xóa trắng để dùng Server default".
  + **Cơ Chế Lưu Độc Lập ("Chỉnh Cái Gì Lưu Cái Đó")**: Hỗ trợ nút lưu riêng cho môn/prompt đang active (ví dụ: "💾 Lưu Prompt Môn Toán học", "💾 Lưu Prompt Điểm Danh"), gửi PATCH độc lập từng mục lên Cloudflare Worker/Firestore mà không bắt buộc phải lưu đè hay đồng bộ lại 12 môn còn lại.

### Chế Độ An Toàn Ngoại Tuyến (Domain Isolation & Gray Logo When Inactive)
- **Tự Động Tạm Dừng Khi Không Ở Hoidap247.com**:
  + Extension tuyệt đối không chạy bất kỳ background task, hook hay can thiệp DOM nào trên các website khác ngoài `hoidap247.com`.
  + **Logo Chuyển Màu Xám (Grayscale Icon)**: Khi người dùng chuyển sang tab không phải `hoidap247.com`, Service Worker lập tức đổi icon thanh công cụ sang màu xám (`icon16_gray.png`, `icon48_gray.png`, `icon128_gray.png`) và cập nhật tooltip báo hiệu tạm dừng an toàn.
  + **Tự Động Mở Hoidap247.com & Side Panel Tab-Scoped Khi Click**: Service Worker luôn tắt Side Panel mặc định toàn cục (`enabled: false`), chỉ bật theo từng `tabId` thuộc `hoidap247.com` để tự động **ẩn hoàn toàn** khi chuyển sang trang khác và **tự hiện lại** khi quay về `hoidap247.com`. Khi bấm icon xám ở trang khác, `action.onClicked` dùng cache đồng bộ `knownHoidapTabs` chuyển sang tab Hoidap247 đang có và mở `chrome.sidePanel.open({ tabId })` ngay trong user gesture (hoặc mở tab mới / tìm tab qua callback nếu cold-start, đọc `tab.pendingUrl` trong `onCreated`/`onUpdated` và `checkTabSafety`). Nút `#openHoidapBtn` trên màn hình bảo vệ cũng ưu tiên chuyển về tab Hoidap247 có sẵn trước khi mở tab mới.
  + **Màn Hình Bảo Vệ `#extSafetyOverlay`**: Khi Side Panel mở ở tab khác, màn hình hiển thị thông báo an toàn khẳng định dữ liệu duyệt web của người dùng được bảo vệ 100% kèm nút "🚀 Mở Hoidap247.com Để Bắt Đầu". Khi chuyển lại về tab Hoidap247, tiện ích tự động mở lại giao diện điều khiển ngay lập tức.

### Bảo Mật AI & Dữ Liệu Đối Với User Thường (TUYỆT ĐỐI KHÔNG ĐỂ LỘ AI/GEMINI)
- **Tuyệt Đối Không Để Lộ Bất Kì Thông Tin Gì Về AI Cho User**: Tuyệt đối CẤM hiển thị bất kỳ từ khóa nào như "Gemini", "Google AI", "Flash", "Lite" hay tên mã mô hình kỹ thuật đối với người dùng thường (Free, Pro) trên toàn bộ Extension và Website công khai.
  + Đối với User thường, CHỈ ĐƯỢC sử dụng các nhãn chức năng trung tính: `"AI"`, `"AI Tiêu chuẩn"`, `"AI Nâng cao"`, `"AI Reasoning Advance"`, `"Hệ thống AI"`.
  + Toàn bộ tên model thật CHỈ DUY NHẤT Admin và Super Admin được phép nhìn thấy trong Admin Dashboard.
- **Giấu Bộ Quét Câu Hỏi Trên Máy Chủ**: Toàn bộ thông tin liên quan đến bộ quét câu hỏi phải được ẩn hoàn toàn đối với user thường.
- **Giấu Tiến Trình Lưu Câu Hỏi Lên Máy Chủ**: Tiến trình lưu trữ bài giải lên Firestore (`submissions`) phải chạy hoàn toàn ngầm.
- **Đồng Bộ Quyền Khi Giáng Cấp (Contributor -> User)**: Khi một tài khoản bị thu hồi quyền Contributor, Extension bắt buộc phải ghi đè ngay lập tức và cập nhật giao diện tương ứng.
- **Điều Khoản & Bảo Mật Toàn Màn Hình (Đếm Ngược 30s)**: Người dùng mới hoặc khi Admin ban hành phiên bản Điều khoản mới bắt buộc phải trải qua màn hình đếm ngược đủ 30 giây trước khi được phép sử dụng tiện ích.
- **Cơ Chế Xác Thực Google Extension Chuẩn Zero-Trust**: Extension sử dụng Web Auth Bridge (`/ext-auth.html` trên Netlify) kết hợp `chrome.identity.launchWebAuthFlow` và `externally_connectable`.

---

## 6. Security

### Admin: `lehung14122610@gmail.com` (hardcoded Firestore rules + code)

### Firestore Rules (Zero-Trust & Atomic Redemption)
- `config/main`: Public read, admin write
- `config/secrets`: **Admin ONLY read/write**
- `users/{uid}`: Self read, self create (chỉ được tạo role=user, isPro=false, isBanned=false). Update kiểm tra quyền.
- `proCodes`: Conditional update với `currentDocument.updateTime` (TOCTOU protection).
- `usage/{uid}`: Self read, server/owner update

### Backend Endpoints (Unified API v2 & Deprecated Aliases)
- `POST /api/v2/ai/solve` (alias: `POST /api/solve`): Giải bài Zero-Trust với kiểm tra quota atomic, failover chain, cấp `solveToken`, và tự động quét + xóa sạch 100% tín hiệu `T-P-R-A-D-T-B-D` khỏi lời giải trả về kèm cờ `hasGeometryTrigger`.
- `POST /api/v2/ai/draw-geometry` (alias: `POST /api/draw-geometry`): AI Server Vẽ Hình Tự Động (Beta) dựa trên GeoAI Engine v25.5. Định tuyến đa tầng (`Free`, `Pro`, `ProReasoning`, `Admin/CTV`) kèm Thinking Level, ghi nhận RPM/RPD qua `MetricsCoordinator`, biên dịch AST + DAG Topological Sort và trả về Blueprint dựng hình chuẩn SGK.
- `GET /api/v2/me`: Thông tin người dùng, hạn mức sử dụng hôm nay, quyền hạn.
- `POST /api/v2/pro/redeem` (alias: `POST /api/pro/redeem`): Kích hoạt mã Pro nguyên tử trên server (TOCTOU-free).
- `POST /api/v2/referral/claim` (alias: `POST /api/referral/claim`): Nhập mã giới thiệu nguyên tử (áp dụng Anti chuyển tài khoản: chặn theo `switchedAccount` của bể dùng chung ngày, khóa vĩnh viễn `referralLocks/ip_{canonical_ip}` & `referralLocks/hd_{canonical_hd}` với precondition `exists: false`, và chặn tự giới thiệu giữa hai tài khoản chung IP / nick Hoidap247).
- `POST /api/v2/submissions`: Ghi nhận bài giải bảo mật kèm xác thực `solveToken`.
- `POST /api/v2/votes/record-usage`: Ghi nhận / kiểm tra trước (dryRun) trừ Credits cho Auto Vote & Tim theo đơn giá cấu hình (`creditCostVoteTim`), hỗ trợ kiểm tra bể dùng chung 3 chiều.
- `GET /api/v2/admin/metrics`: Xem ma trận hạn mức RPM/RPD live từ Durable Object Coordinator (kèm `tokensToday`).
- `GET /api/v2/admin/ai-calls/:id`: Lấy chi tiết đầy đủ `System Instruction`, `Input`, `Thoughts` và `Output` của 1 lượt gọi AI trong Durable Object (`contributor`+).
- `GET /api/v2/admin/token-history`: Xem lịch sử Token In / Token Out / Thinking theo ngày (`contributor`+, gộp Durable Object `token-day:*` và Firestore `ai_metrics`).
- `POST /api/v2/admin/keys`: Thêm/xóa/xoay vòng API key (mã hoá AES-GCM trong KV, từ chối trùng lặp với HTTP `409`).
- `POST /api/v2/admin/keys/deduplicate`: Rà soát và lọc bỏ API key trùng lặp (`admin`+).
- `DELETE /api/v2/admin/keys/all`: Xóa toàn bộ API keys trong kho KV (`admin`+).
- `GET /api/v2/admin/keys/:id/reveal`: Giải mã xem key gốc (**chỉ `superadmin`**, có audit log và `Cache-Control: no-store`).
- `GET /api/v2/admin/keys/export`: Giải mã và xuất toàn bộ API key theo provider (`gemini`, `deploy`, `intellavus`) để Admin Panel tạo file `.xlsx` (**chỉ `superadmin`**, có audit log `admin.key.export` và `Cache-Control: no-store`).
- `GET /api/v2/admin/events`: Server-Sent Events realtime matrix qua vé uỷ quyền ngắn hạn `/api/v2/events/ticket`.
- `GET /api/v2/releases/download` (alias: `GET /api/extension/download`): Tải extension zip an toàn theo regex phiên bản, cấm đọc KV tuỳ ý.
- **Blog API (`/api/v2/blog/*`)**:
  + `GET /api/v2/blog/media/:id` (`public`) & `POST /api/v2/blog/media` (`contributor`+): Tải lên & phục vụ ảnh không giới hạn lưu KV `blog-media:*`.
  + `GET /api/v2/blog/ai/models` & `POST /api/v2/blog/ai/assist` (`contributor`+): Trợ lý AI Studio chi tiết cho soạn/chỉnh sửa bài Blog.
  + `GET /api/v2/blog/posts`, `GET /api/v2/blog/posts/:id` (`optional`), `POST/PATCH/DELETE /api/v2/blog/posts` (`contributor`+ — CTV chỉ sửa/xóa bài của mình, Admin sửa/xóa mọi bài).
  + `POST /api/v2/blog/posts/:id/view` (`public`, mỗi lần mở bài tính +1 lượt xem cho cả khách lẫn thành viên) & `POST /api/v2/blog/posts/:id/like` (`user`).
  + `GET /api/v2/blog/posts/:id/comments` (`optional`), `POST /api/v2/blog/posts/:id/comments` (`user`, chặn nếu `isBlogChatBanned`), `DELETE /api/v2/blog/comments/:id` (`user` — Admin xóa mọi bình luận, User xóa bình luận của mình), `POST /api/v2/blog/comments/:id/like` (`user`).

---

## 7. Deployment Checklist

### Server
- [ ] `cd server` → `npx wrangler deploy` → Cấu hình Secret: `GEMINI_API_KEYS`

### Extension
- [ ] Check manifest.json version → `cd extension && npm run build` → Upload zip từ `Package/`

### Admin Modular Architecture (Web Panel)
- **CSS Tách Biệt**: Toàn bộ ~630 dòng CSS giao diện Admin được trích xuất ra `website/Deploys/admin.css`, giúp `admin.html` giảm tải mạnh và tập trung vào cấu trúc HTML markup.
- **Admin Orchestrator (`admin.js`)**: Entrypoint mỏng (~286 dòng) quản lý Auth, ID Token, wrapper `adminV2`, Toast, Tab navigation và cung cấp bridge capability `AdminLegacy`: request đã xác thực, RBAC, toast, HTML escaping và change request. Không đưa ID token, Firebase user hoặc API key vào bridge.
- **Admin Domain Modules (`website/Deploys/admin/modules/`)**: 8 domain sub-modules phân rã từ file cũ (codes, feedback, users, questions, submissions, blacklist, system, approvals), tự đăng ký các hàm toàn cục lên `window` để tương thích 100% với các inline event handlers trong HTML markup. Đầy đủ modal `#userEditModal` và xử lý cấp custom credits, Pro activation.
- **Admin AI Modular Subsystem (`website/Deploys/admin/ai/`)**:
  - `bridge.mjs`: Bridge dynamic an toàn gọi `AdminLegacy` mà không bị race-condition lúc import.
  - `bootstrap.mjs`: Khởi tạo sau `admin:authenticated`, xuất duy nhất facade `window.AdminAI` chứa toàn bộ action handlers cho UI AI.
  - Tách nhỏ module gateway khổng lồ thành: `gateway.mjs` (routing & thinking levels), `api-keys.mjs` (quản trị khóa API, test đơn/hàng loạt, envelope KV), và `custom-models.mjs` (quản trị custom models Google AI Studio & thẻ định giá Credits).
  - Mọi thao tác đều định tuyến qua Worker `/api/v2/admin/*` với Zero-Trust RBAC; tuyệt đối không gọi trực tiếp Firestore client.

### Website
- [ ] Paste `website/Manage/firestore-rules.txt` vào Firebase Console Firestore Rules → Publish
- [ ] Paste `website/Manage/storage-rules.txt` vào Firebase Console Storage Rules → Publish
- [ ] Deploy thư mục `website/Deploys` lên Netlify (Publish directory: `website/Deploys`)
- [ ] Phát hành Extension: Tệp `.zip` từ `Package/` upload lên Worker KV. Link tải: `/api/v2/releases/download?version={version}` hoặc `/api/extension/download?file=Hoidap247Automation-V{version}.zip`.
# Zero-Trust Unified Architecture (2026-10): `server/src/worker.js` là entrypoint uỷ quyền router.js; API chuẩn hoá `/api/v2/*` với RBAC xác thực nhiều cấp. Toàn bộ khoá Gemini được mã hoá AES-GCM envelope trong KV `secrets:gemini-keys:v1`. MetricsCoordinator Durable Object đóng vai trò nguồn chân lý duy nhất quản lý quota RPM/RPD và reset theo giờ Thái Bình Dương. Token solveToken kín bảo vệ tính toàn vẹn bài nộp.
# Admin Operations: Endpoint `/api/v2/admin/*` kiểm soát toàn bộ cấu hình, người dùng, khoá API, mã PRO, duyệt yêu cầu thay đổi (change requests registry) và stream SSE an toàn.
