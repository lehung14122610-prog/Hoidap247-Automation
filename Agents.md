# Hoidap247 Automation — Kiến Trúc Hệ Thống

> **Cập nhật 2026-10 — Unified API v2 & Modular Server:** Hệ thống chuyển đổi toàn diện sang kiến trúc modular ESM cho Cloudflare Worker (`src/worker.js`, `src/router.js`, `src/user-service.js`, `src/admin-service.js`, `src/ai-gateway.js`, `src/key-store.js`, `src/metrics-coordinator.js`), Durable Object quản lý chỉ số RPM/RPD đơn nguồn chân lý (Single Source of Truth), mã hoá khoá bí mật phong bì AES-GCM (`secrets:gemini-keys:v1`), bộ lọc từ cấm thống nhất `shared/text-mask.js` bảo vệ công thức LaTeX, code block, đơn vị đo lường và công thức hóa học. Loại bỏ cơ chế fake IP giả lập phía client.

## Tổng Quan

Hoidap247 Automation là nền tảng tự động giải bài tập trên hoidap247.com:
- **Chrome Extension** (side panel) — Auto-Loop, Smart Filter, Inject TinyMCE, Vote automation
- **Cloudflare Worker Backend** — Zero-Trust AI Gateway, Token Verification, Key Rotation, Quota Enforcement
- **Website** (Netlify) — Landing page, admin panel, lịch sử
- **Firebase Backend** — Firestore, Auth, Cloud Config
- **AI Providers miễn phí tích hợp: Google Gemini (Google AI Studio — RPM/RPD theo ngày PT) + Deploy Models (`portal.deploy.com` — $1.00 USD miễn phí/key) + Intellavus (`intellavus.com` — $1.00 USD miễn phí/key, 10 mô hình Chat DashScope OpenAI-compatible)**

> [!IMPORTANT]
> **Quy tắc bắt buộc:** Mỗi khi thay đổi kiến trúc/luồng hoạt động, BẮT BUỘC cập nhật [Rules.md](file:///d:/Hoidap%20Automation/Rules.md) và [Agents.md](file:///d:/Hoidap%20Automation/Agents.md).

> [!IMPORTANT]
> **Quy tắc Cloudflare Worker Deploy:** Mỗi khi có chỉnh sửa code liên quan đến thư mục `server/`, AI **BẮT BUỘC chạy ngay** lệnh `npx wrangler deploy` tại `server/` để đẩy code lên Cloudflare Worker lập tức.

> [!WARNING]
> **Khu vực cấm cho AI:**
> - **KHÔNG đọc/quét** thư mục `Package/` khi làm các tác vụ code thông thường.
> - **KHÔNG tự ý chạy** `node build.js` hay `npm run build`. Chỉ chạy khi người dùng ra lệnh tường minh ở bước cuối.
> - **KHÔNG tự ý chạy** `npm install` khi chưa có sự đồng ý.

---

## Extension Chrome

### Cấu trúc module

| Thư mục/File | Chức năng |
|--------------|-----------|
| `popup.html` + `popup.css` | Giao diện Dark theme, glassmorphism, terminal log, modals, terms overlay 30s, **nút Đăng xuất (`.ext-logout-btn`) rõ nét**, **Ký tên tự động gọn gàng (`.sig-box` với `.smooth-switch`, B/I/U, 8 bảng màu + color picker, live preview nền giấy)**, **Staff Developer Console thu gọn 2 phiên bản riêng cho Admin & CTV (`.dev-console-card`)**, chân trang liên kết `🐛 Báo lỗi` → `/report` & **`📰 Blog` → `/blog`**, **Màn hình An toàn `#extSafetyOverlay`** tạm dừng khi ở website khác, khung lọc `#questionFilterRows` tự ẩn trên trang trả lời |
| `popup.js` | Entrypoint: điều phối core & features modules, khởi tạo sự kiện, kiểm soát an toàn tab, **tự đổi `KHỞI ĐỘNG AUTO` → `GIẢI NGAY` & ẩn Khối lớp/Môn học/Điểm khi ở trang câu hỏi/trả lời**, quản lý chữ ký LaTeX & **Staff Console 2 bản Admin/CTV (AbortController dừng tức thì, Stop All toàn diện, Soi trang, Test AI, API Health, hàng đợi Báo lỗi)**, nhận lệnh giải đơn từ nút `Giải AI` |
| `shared/text-mask.js` | Engine lọc từ cấm thống nhất: homoglyph Cyrillic + ZWS, tokenizer bảo vệ LaTeX/code/đơn vị đo lường/hóa học, lách an toàn từ tiếng Việt trong toán học (`$U_{đm}$` → `đ\text{}m`) |
| `content.js` | Inject vào hoidap247.com (IIFE + teardown `__HD247_TEARDOWN__` chống trùng nút/observer): Bypass bộ lọc bình luận qua `shared/text-mask.js` & **chèn duy nhất 1 nút `Giải AI` (`.btn-answer.fr`) ngay bên trái nút `Trả lời` khi Side Panel đang mở**; đóng extension là gỡ toàn bộ nút |
| `web-auth-bridge.js` | Content script (ISOLATED world, `run_at: document_start`) chạy trên `https://hoidap247automation.netlify.app/*` (kèm teardown `__HD247_WEB_BRIDGE_TEARDOWN__`): cầu nối SSO an toàn giữa Website chính và `background.js` qua `window.postMessage` khóa chặt origin (báo `noResponse: true` nếu SW không phản hồi để fallback sang kênh 2 `externally_connectable`) |
| `interceptor.js` | MAIN world: Hook `fetch`/`XMLHttpRequest` bypass comment & answer filter (`answer`, `answer_text`, nested `data`) qua `shared/text-mask.js` và vô hiệu `list_banned_word` |
| `background.js` | Service worker: Side panel lifecycle & Domain Isolation (tab-scoped `sidePanel.open({ tabId })`), **điều phối Web-First SSO (`HD247_START_WEB_AUTH` mở `/login?source=extension...`, `HD247_WEB_AUTH_SYNC`, `HD247_WEB_AUTH_LOGOUT`, `HD247_WEB_FOCUS_HOIDAP`, kiểm tra chặt `sender.origin`, cấp `state` nonce, đồng bộ 2 store `local`/`sync` & tự đưa người dùng quay về tab Hoidap247)**, theo dõi port `hd247-sidepanel` phát sóng `HD247_SIDEPANEL_STATE` ẩn/hiện nút `Giải AI`, tự nạp lại `content.js` & `web-auth-bridge.js` trên tab đang mở & nhận `HD247_SOLVE_SINGLE_QUESTION` |
| `core/config.js` | Cloud config Firestore, constants, grade-subject map, AI profiles, Auto-Router gate (`betaAutoRouter`), auto-update check |
| `core/auth.js` | **Web-First SSO Auth & Logged-Out Free Preview** (bỏ hoàn toàn `chrome.identity.launchWebAuthFlow` và quyền `"identity"` — khung đăng nhập gọn `Đăng nhập tài khoản Google để sử dụng được các tính năng.` + nút `Đăng nhập`, mở `/login?source=extension...` đồng bộ phiên; listener `chrome.runtime.onMessage` đồng bộ không `async`; hiển thị đầy đủ giao diện gói Free khi chưa đăng nhập & chặn chạy bằng `requireExtAuth()`; tự động hiển thị thông báo mã thưởng PRO báo cáo lỗi `unclaimedBugReward`; đồng bộ **2 bản Staff Console Admin/CTV** theo `syncDevConsolePresentation`), Firebase token refresh, role/pro checks, hiển thị **Thanh Usage Hôm Nay dạng % duy nhất** |
| `core/ui.js` | Toast, modal (`showModal`), **Modal Cảnh Báo Hạn Mức (`showSharedQuotaModal`) ẩn chi tiết kỹ thuật (chỉ báo hành vi bất thường/gian lận hạn mức + % còn lại)**, **Compact AI Model Dropdown (`aiModelPicker`)** hợp nhất `Auto` (gọi Auto-Router trên toàn bộ gói) + các tier theo gói (`Free`: `AI Standard`, `AI Pro`; `Pro`: `AI Reasoning Standard`, `AI Reasoning Pro`, `AI Reasoning Ultra`), terminal log rút gọn thông minh (`condenseTerminalText`, `createUpdatableTerminalLine`) kèm **Smart Sticky Auto-Scroll tức thì** (`scrollTerminalIfPinned`, tự tắt ngay khi cuộn lên & chỉ bật lại khi chạm đáy hoặc bấm `#terminalJumpBottomBtn`), **Gemini App-Style Live Progress Widget** (`startGeometryProgressWidget`), model name sanitizer (Zero-Leak) |
| `features/autopilot.js` | Auto-loop engine: quét câu hỏi → gửi `profile: 'auto'` (khi chọn `Auto`) hoặc profile tĩnh tới AI Server → bắt lỗi sharedQuota/switchedAccount hiển thị modal dùng chung và dừng loop → tự động kích hoạt AI Vẽ Hình Toán 2 chế độ (`🎯 Khi đề yêu cầu` vs `📐 Luôn luôn vẽ`) (`T-P-R-A-D-T-B-D` stripped 100%) → **Native Hoidap247 In-Memory Image Upload (MAIN World)** (`Gửi ảnh: 📎` → `<input type="file">` qua `DataTransfer` → tự động bấm **`DÙNG ẢNH GỐC`** trong modal cropper, không lưu file về máy) → TinyMCE human typing → **overlay đếm ngược `[AUTO] Tự nộp sau Xs` chỉ giữ `🛑 HỦY AUTO` (đã bỏ nút `⚡ NỘP NGAY`) & tùy chọn Tốc độ nộp bài (`🚀 Nộp luôn - instant`)** → **Ký tên tự động dạng `$...$` chuẩn MathJax Hoidap247** → nộp bài kèm `solveToken` → lặp |
| `features/solveEngine.js` | Zero-Trust AI client: gọi `/api/v2/ai/solve` (SSE/JSON, hỗ trợ `router` SSE events) kèm định danh nick HD247, bắt cờ sharedQuota/switchedAccount, strip `T-P-R-A-D-T-B-D`, gọi `/api/v2/ai/draw-geometry` |
| `features/geometryRenderer.js` | GeoAI Engine v25.5 Client Renderer: Runtime GeoGebra 2D Kernel Healer & 3D Spatial Geometry (chiếu song song Cavalier, nét đứt `dashed_seg` cho cạnh khuất), hỗ trợ lệnh độc lập không `=` & `Polygon`, Auto-Segment Synthesizer chống hình cô lập, render nền trắng đục 100% (#ffffff) chống lỗi nền đen HD247, chống đè nhãn 360° (`compute360CollisionFreeOffsets`), Vector Serif Times New Roman Compositor xuất PNG chuẩn SGK |
| `features/autovote.js` | **Unified Zero-Loss Auto Vote & Tim Engine**: quét trực tiếp qua API `answer/listA` & hiển thị **Thẻ Hồ Sơ Mục Tiêu chống tràn (`user/wInfo`)**, thu gọn thông minh `.is-running-compact` mở rộng tối đa Terminal, điều phối nhịp bắn đồng thời Vote + xen kẽ Tim kèm **Single-Canary Unlock** chống kẹt `"thao tác quá nhanh"`, kiểm tra nghiêm ngặt `Number(json.status) === 1`, dừng ngay bảo toàn hàng đợi khi tài khoản khóa/hết phiên (hỗ trợ đổi tài khoản gửi tiếp đọc lại token tươi), **đối soát thực nhận 2 tầng (`user/wInfo` + `answer/listA`) tự bắn bù đạt `0% hụt`**, chế độ treo máy AFK (`WakeLock` + Worker Timer + ETA sống + `KEEPALIVE_PING`), Modal chọn câu theo hạn mức (`#voteQuotaSelectModal`), bảo mật log Terminal không lộ kiến trúc |
| `features/dailyQuiz.js` | Auto điểm danh daily quiz **Free All (0 Usage — hoàn toàn miễn phí cho mọi gói, không trừ Credits và không tính vào bể dùng chung)** với cơ chế dừng/thoát terminal tức thì (`#stopBtn`, `#exitTerminalHeaderBtn`, `AbortController`), đồng bộ UI mượt mà, chạy ngầm tiến trình lưu Question Storage (chỉ hiển thị log với CTV/Admin) |
| `features/smartFilter.js` | **Smart Filter v3.0** PRO (lọc bài Hình học phẳng & Không gian 3D `#geo`, Trắc nghiệm A/B/C/D `#mc`, khoảng số từ tùy chỉnh, regex, OR groups, Live Filter Tester) |

### popup.js — Module chính
| Module | Chức năng |
|--------|-----------|
| Auto-Loop Engine | Quét → AI Server trả lời → Nộp → Lặp |
| Zero-Trust Client | Gọi Cloudflare Worker Gateway, không lưu API key ở client |
| Smart Filter v2.0 | Lọc câu hỏi: regex, word count, presets (PRO) |
| Grade-Subject Detection | 7-method cascade, longest-match slug matching |
| TinyMCE Code Sample | Tự động định dạng code Tin học sang `<pre class="language-*">` chuẩn codesample TinyMCE |
| Auth + Security | Google Sign-In REST API, ID Token verification, XSS protection |
| Terms & Privacy Modal | Modal chặn toàn màn hình bắt buộc đếm ngược 30s |
| Dynamic Quotas | Áp dụng hạn mức Free/Pro động từ Firestore config/main |
| Auto Vote + Tim | Quét API `answer/listA` & `user/wInfo`, Unified Zero-Loss Wave Engine, mở khóa Canary, đối soát bù 0% hụt, treo máy AFK + ETA, `#voteQuotaSelectModal` |
| Custom Modal System | Toast + Modal thay thế alert()/confirm() gốc |

---

## Cloudflare Worker Backend (`server/`)

| File | Mô tả |
|------|--------|
| `src/worker.js` | Entrypoint Wrangler mỏng, uỷ quyền router.js và xuất MetricsCoordinator Durable Object |
| `src/router.js` | Table-driven routing với khai báo RBAC đa cấp (`public`, `optional`, `user`, `contributor`, `admin`, `superadmin`), deterministic pattern matching, alias tương thích v1 |
| `src/user-service.js` | Hồ sơ người dùng `/api/v2/me` (kèm `unclaimedBugReward` và trạng thái cấm chat Blog `blogChatBanned`/`blogChatBanReason`/`blogChatBanUntil`), bootstrap (ghi nhận `createdIp`/`lastIp` và `ownerIp`), usage, submissions kèm token solveToken, blacklist, auto-learning & consensus daily quiz, `recordVoteUsage`, `computeProExpiry` (hỗ trợ `Nd` linh hoạt 1–3650 ngày), `claimReferral` tích hợp chống gian lận (thông báo tổng quát không tiết lộ cơ chế IP/HD247), **hệ thống Báo cáo lỗi `/api/v2/bug-reports` (`createBugReport` tối đa 5 ảnh lưu KV `bug-img:*`, `listMyBugReports`, `getBugReportDetail`)** |
| `src/blog-service.js` | **Hệ thống Blog (`/api/v2/blog/*`)**: Admin/CTV đăng & chỉnh sửa bài viết (`blogPosts`, `sanitizeBlogHtml` chống XSS, slug tiếng Việt, ghim nổi bật), **tải ảnh không giới hạn lưu KV `blog-media:*` (`uploadBlogMedia`, `serveBlogMedia`)**, **AI Studio chi tiết (`getBlogAiModels`, `assistBlogWithAi` chọn Model, Thinking Level, Temperature, Top-P, Max Tokens, Tone, Scope & SEO)**, đếm lượt xem mỗi lần mở cho mọi người (`viewsCount`), tim bài viết (`blogPostLikes`), bình luận + trả lời 2 tầng + thích bình luận (`blogComments`, `canDeleteComment`: Admin xóa tất cả, User xóa của mình, chặn bình luận khi `isBlogChatBanned`) |
| `src/admin-service.js` | Quản trị ma trận metrics RPM/RPD live (Gemini) **& Bảng Quota USD tích lũy (Deploy Models + Intellavus)**, cấu hình, quản lý khoá API đa nhà cung cấp (`gemini` + `deploy` + `intellavus`, kiểm tra sống/số dư `pingDeployKey`/`pingIntellavusKey`, sửa ngân sách $/key chính xác 14 số thập phân, reset số dư), `listDailyQuestions` auto-sync, `getAiCallDetail`, `listTokenHistory`, `testAutoRouter`, **cập nhật user hỗ trợ cấm chat Blog (`blogChatBanned`, `blogChatBanReason`, `blogChatBanUntil`)**, **quản lý & duyệt Báo cáo lỗi cho cả Admin & CTV (`listBugReports`, `reviewBugReport` sinh mã `BUG-{N}D-*` thưởng 7–30 ngày PRO & gắn `latestBugReward` cho user, `deleteBugReport`)**, registry duyệt yêu cầu thay đổi (change requests), SSE streams |
| `src/ai-gateway.js` | Xử lý gọi **Google Gemini** (SSE stream + JSON, `maxOutputTokens: 65536`), **Deploy Models OpenAI-compatible (`callDeploy`, `buildDeployBody`, `reasoning_effort`) và Intellavus OpenAI-compatible (`callIntellavus`, `buildIntellavusBody`, `https://intellavus.com/api/v1/gateway/chat/completions`, DashScope `enable_thinking`/`thinking_budget`, SSE `reasoning_content` + inline `<think>` stream splitter, failover chéo giữa 3 nhà cung cấp)**, `/api/v2/ai/solve` (tích hợp Policy-Constrained Auto-Router `gemini-decision-1` và ghi audit cả lỗi pre-run), `/api/v2/ai/draw-geometry` (AI Vẽ Hình Toán Beta), `/api/v2/admin/ai/labs/run` (Labs AI thử nghiệm trực tiếp), **xoay tối đa 5 API key khác nhau trên cùng model khi lỗi HTTP/hết tiền (`405/402`) trước khi chuyển fallback (`MAX_KEYS_PER_MODEL = 5`, trần 15 lượt cho mọi lệnh gọi trừ Điểm danh giữ `MAX_UPSTREAM_CALLS = 3`)**, ghi đầy đủ từng chặng model thất bại/timeout và model dự phòng kèm `provider` & `costUsd` vào Mục 5 (`recordAiRunLogs`), bảo toàn lỗi gốc, zero-trust model masking, **Reasoning Timeout 200s tuần tự** |
| `src/key-store.js` | Quản lý khoá mã hoá AES-GCM phong bì đa nhà cung cấp trong KV (`secrets:gemini-keys:v1` cho Google AI Studio, `secrets:deploy-keys:v1` cho Deploy Models và `secrets:intellavus-keys:v1` cho Intellavus kèm `initialBudgetUsd` mặc định `$1.00`/key lưu chính xác 14 chữ số thập phân & `label`), chống trùng 409, migration tự động |
| `src/metrics-coordinator.js` | Durable Object nguồn chân lý đơn nhất cho RPM/RPD reservations (Gemini) **và Sổ cái Ngân sách/Chi tiêu USD trọn đời theo từng key (`deployLedger` cho Deploy Models & `intellavusLedger` cho Intellavus, cộng dồn `$1.00`/key, trừ chính xác 14 chữ số thập phân theo Input/Output/Cache tokens, tự khóa `exhausted` khi hết tiền hoặc gặp `405/402`, KHÔNG reset theo ngày và đồng bộ xuống Firestore `ai_metrics/deploy_ledger` & `ai_metrics/intellavus_ledger`)**, tách `routerTotal` khỏi `snapshot.total`, đếm & lưu shard **Token In/Out/Thoughts/Cache theo ngày** (`token-day:{date}` + Firestore `ai_metrics/{date}` v6, giữ nguyên khi reset RPM), lưu trữ 500 nhật ký cuộc gọi AI + 150 chi tiết full (`call-detail:{id}:meta\|in\|out\|thought`, đồng bộ xóa khi `clearCalls()`), reset theo giờ Thái Bình Dương (`00:00 PT`), fanout SSE |
| `src/lib/decision-router.js` | Policy-Constrained Auto-Router Engine (`gemini-decision-1` — `POST /v1beta/decisions`): **bật mặc định cho toàn bộ gói Free + Pro (`enabled: true`, `allowedScope: 'all'`, `mode: 'opt_in_auto'`)**, lọc ứng viên `(model, thinkingLevel)` hợp lệ theo quyền/Credits/lượt ngày (Pro thay `freeStandard` bằng `freeAdvanced`), ánh xạ semantic key chống lệch nhãn, đánh giá đa trục (`choice` MECE + `score` rubric 0-3 + 4 `noul` checks + `extractStructuralFeatures` + `fusedDifficulty` làm telemetry), giữ đúng lựa chọn #1 của Decision 1 (`direct_choice` hoặc `keep_profile`, bỏ hẳn cơ chế tự nâng/nhảy bậc), fallback Proxy/Direct/Text-only/Minimal và Fail-Open an toàn |
| `src/lib/geometry-draw-service.js` | GeoAI Universal Geometry Engine v25.5: `MASTER_ZERO_INTERPOLATION_PROMPT`, `COMPACT_SGK_PROMPT`, hỗ trợ Hình học không gian 3D (Cavalier projection, `dashed_seg` nét đứt cạnh khuất, tọa độ khối chóp/lăng trụ/hộp), `buildCleanPayloadForModel`, AST Sanitizer & DAG Topological Sort (`sanitizeAndHealBlueprint`), 15 lệnh `@symbols`, quy tắc sư phạm SGK tự động nối đoạn thẳng mệnh đề chứng minh trong System Prompt, xuất PNG nền trắng 100% (#ffffff) chuẩn SGK và Local 3D/2D Fallback (`compileVietnameseGeometryLocally`) |
| `src/lib/prompts.js` | 12 bộ System Prompt sư phạm chuyên biệt theo từng môn học (`subjectPrompts`), giải quyết dứt điểm 100% tất cả câu/ý phụ (a, b, c, d...) trước khi kích hoạt cờ vẽ hình `T-P-R-A-D-T-B-D`, giữ nguyên 100% văn bản đề bài gốc (không cắt cụm từ qua `cleanQuestionText`) và bỏ dòng nhắc thừa ở nhánh ảnh (`hasImages`) |
| `src/lib/` | Các dịch vụ bổ trợ: release-service (chống tuỳ ý đọc KV), config-service, quota-service, crypto-service, firestore-service... |
| `test/` | Unit test suite độc lập qua native `node --test` (core.test.js, deploy-models.test.js, text-mask.test.js, geometry-draw.test.js, decision-router.test.js, blog.test.js) |
| `wrangler.toml` | Cấu hình Cloudflare Workers, KV binding, Durable Objects, biến môi trường |
| `DEPLOY_GUIDE.md` | Hướng dẫn triển khai chi tiết từng bước |
| `.env.example` | Template biến bí mật |

> [!NOTE]
> Khi sửa bất kỳ file nào trong `server/`, luôn chạy `npx wrangler deploy` để đẩy code lên ngay.

---

## Website

> **Admin Modular Architecture:** Giao diện Admin Panel (`website/Deploys`) được chuẩn hóa và phân rã hoàn toàn để tối ưu token và chống lỗi runtime:
> - `admin.html`: Markup tinh gọn (~2,712 dòng) sau khi bóc tách 630 dòng CSS sang `admin.css`.
> - `admin.css`: 630 dòng CSS độc lập, tải nhanh, dễ bảo trì.
> - `admin.js`: Orchestrator mỏng (~286 dòng) xử lý Auth, Token, `adminV2`, Toast, Tab navigation và xuất `AdminLegacy` capability bridge.
> - `admin/modules/`: 9 domain sub-modules chuyên biệt (`codes.js`, `feedback.js`, **`bugReports.js` (duyệt báo cáo lỗi + xem tối đa 5 ảnh + chọn 7–30 ngày PRO sinh mã tặng cho cả Admin & CTV)**, `users.js` kèm modal `#userEditModal`, `questions.js`, `submissions.js`, `blacklist.js`, `system.js`, `approvals.js`).
> - `admin/ai/`: Phân hệ quản trị AI modular ESM (`bridge.mjs` dynamic bridge kèm `adminV2Raw` streaming, `bootstrap.mjs` facade, `defaults.mjs`, `prompts.mjs`, `gateway.mjs` kèm bản đồ ứng viên Auto-Router sống & bộ test giả lập Credits/Preset, `api-keys.mjs`, `custom-models.mjs`, `geometry.mjs`, `geo-labs.mjs`, `metrics.mjs`, `telemetry.mjs` kèm thống kê & lịch sử Token In/Out theo ngày từ server, **`ai-labs.mjs` Mục 6 Labs AI thử nghiệm mô hình/prompt/hyperparameters/multimodal ảnh & so sánh song song A vs B qua `/api/v2/admin/ai/labs/run`**). Toàn bộ gọi `/api/v2/admin/*` với Zero-Trust RBAC.

| File / Thư mục | Mô tả |
|----------------|-------|
| `index.html` | Landing page Liquid Glass × Hydro Edition (Apple VisionOS × Google Gemini Aurora): Hero với nút tải Extension kính trong suốt VisionOS + viền ánh sáng chạy quanh mép duy nhất, Bento Tính năng + Terminal demo, Hướng dẫn 3 bước, Bảng giá Free/Pro động, FAQ, Feedback, nút Đăng nhập Navbar dẫn sang `/login` |
| `water-engine.js` | **HydroGL WebGL Water Surface Engine** (`<body data-water="on">`): mô phỏng sóng 2D half-float `60Hz` với nét di chuột capsule liên tục + chống chồng chéo, vòng đứng yên nhỏ gọn (`1.45s`), tan hết về 0 không cụt lủn rồi tự ngủ 0% GPU |
| `login.html` + `login.css` + `login.js` | **Trang Đăng nhập & Xác thực thành công riêng (`/login` & `/auth-success`)** đồng bộ Liquid Glass / Gemini Aurora: đầy đủ Navbar, 2 quả bóng tím 3D + bong bóng ambient (`interactive-ui.js`), Footer 3 cột, modal **Nạp Code PRO (`#proRedeemModalOverlay`)** & **Trang Cá Nhân (`#dashboardModalOverlay`)** hoạt động trực tiếp (tự động đồng bộ PRO sang Extension và tạm dừng auto-redirect khi mở modal), màn hình thành công toàn khung lấy cảm hứng Google Antigravity (`#authSuccessView` + `#antigravityHaloCanvas` GPU-Saver không `shadowBlur`), tự đếm ngược 3s quay lại tab Hoidap247 |
| `ext-sso-client.js` | Module cầu nối SSO dùng chung (`window.HD247ExtBridge`) cho toàn website (`app.js`, `login.js`, `history.html`, `terms.html`) với 2 kênh `web-auth-bridge.js` `postMessage` + fallback `externally_connectable` |
| `style.css` | Hệ thống thiết kế Liquid Glass (VisionOS), quầng sáng Gemini Aurora Mesh, **Navbar responsive chống tràn cho cả Admin (`1280px`/`1120px`/`960px`)**, nút tải Prism CTA, Bento/Steps/Pricing/FAQ, **Feedback Carousel tự lướt vô tận mượt (`padding-right: 22px`, `--carousel-duration`)**, Liquid Chrome & Footer ngang mỏng |
| `interactive-ui.js` | Engine tương tác 60/30fps thích ứng GPU: **Bong bóng nước màng mỏng tán mềm Fresnel (không viền dày)** + bọt khí li ti + vỡ bóng tạo sóng, **Màng đàn hồi WebGL (lõm & rung rinh jelly) cho 2 quả bóng tím (`#globalBlobContainer`)**, **Idle Governor (0% GPU khi nghỉ)**, **Carousel Observer theo `.feedback-carousel` (`threshold: 0.01`)**, nghiêng 3D thẻ, từ tính nút, gợn sóng M3 |
| `terms.html` | Trang Điều khoản & Bảo mật, nạp nội dung động từ Firestore REST + Realtime listener |
| `ext-auth.html` | Trang cầu nối OAuth cũ (giữ tương thích ngược cho các bản Extension cũ chưa cập nhật) |
| `app.js` | Auth Firebase, đồng bộ thụ động sang Extension qua `window.HD247ExtBridge` (đăng nhập, nạp Code Pro, Referral, đăng xuất), chuyển hướng link `?connect_ext=1` cũ sang `/login`, **đồng bộ hạn mức gói động (`applyPlanQuotasToPricing`) & Terminal demo (`initAiTerminalDemo`)**, **Feedback Carousel tự nhân đôi thẻ chạy vô tận (`.auto-scroll`, tự chạy lại sau 7s bấm mũi tên)**, Referral, User status & Quản lý tải Extension an toàn |
| `admin.html` + `admin.css` | Giao diện Super Admin / Admin / Contributor Panel (Dark Liquid Glass, đã tách CSS, tích hợp 232 action handlers) |
| `admin.js` | Admin Orchestrator: Auth Firebase, ID Token refresh, AdminLegacy capability bridge, Tab routing |
| `admin/` | Thư mục duy nhất chứa toàn bộ sub-modules quản trị: `modules/` (9 domain modules) và `ai/` (12 AI management ESM modules, gồm Mục 6 `ai-labs.mjs`) |
| `report.html` + `report.css` + `report.js` | **Trang Báo cáo lỗi & Thưởng PRO (`/report`, `/bug-report`)** liên kết từ Footer Web & chân Extension: thông báo rõ chính sách tặng 1 tuần – 1 tháng PRO nếu báo cáo hữu ích, hỗ trợ đính kèm tối đa 5 ảnh (kéo thả, chọn file, dán Ctrl+V, nén Canvas), theo dõi trạng thái xử lý và nhận/sao chép/kích hoạt 1 chạm mã Code PRO thưởng |
| `hoidap-bug.html` + `hoidap-bug.css` + `hoidap-bug.js` | **Trang Báo Bug Hoidap247 & Khai thác PoC (`/hoidap-bug`, `/bug-hoidap247`)** liên kết từ Footer Web & chân Extension (`🛡️ Báo Bug HD247`): môi trường tái hiện (tự điền thiết bị, nền tảng, endpoint), trình bày cách khai thác chi tiết (PoC), tối đa 5 ảnh KV (`hdbug-img:*`), chỉ Admin xem & duyệt trao **Gói Unlimited (`isUnlimited`), quyền CTV, hoặc Tiền mặt** (`/api/v2/hoidap-bugs*`, `/api/v2/admin/hoidap-bugs*`) |
| `blog.html` + `blog.css` + `blog.js` | **Trang Blog (`/blog`, `/blog/*`)** xuất hiện trên Navbar chính (thay vị trí nút Nạp Code trên menu, vì Nạp Code đã có ở Gói dịch vụ) và chân Extension: hiển thị bài viết kèm lượt xem & tim cho mọi người; bình luận, trả lời bình luận, thích bình luận, Admin xóa mọi bình luận / User xóa bình luận mình, Admin cấm chat từng user ngay tại bình luận hoặc Admin Panel; **Blog Studio Editor** (formatting toolbar đầy đủ, callout, code block, bảng, checklist, floating image popover, **tải ảnh không giới hạn** kéo-thả/Ctrl+V/kho ảnh) tích hợp **Google AI Studio chi tiết** (chọn model, thinking level, temperature, top-p, max tokens, tone, scope, SEO) cho Admin & CTV |
| `history.html` | Đồng bộ thanh Navbar Liquid Glass, hiển thị **Thanh Usage Hôm Nay** (định dạng `X %`, dấu cách trước `%`), Calendar view lịch sử theo tháng & đồng bộ đăng nhập/đăng xuất qua `HD247ExtBridge` |
| `_redirects` | Netlify rewrites (`/terms` → `terms.html`, `/login` → `login.html`, `/auth-success` → `login.html`, `/report` & `/bug-report` → `report.html`, `/hoidap-bug` & `/bug-hoidap247` → `hoidap-bug.html`, `/blog` & `/blog/*` → `blog.html`) |

> [!NOTE]
> **GPU-Saver Website (2026-11):** `backdrop-filter` chỉ còn ở thanh điều hướng (`.nav-container`); card/modal/footer/admin dùng nền đặc thay thế (token `--glass-blur*: none`). Canvas ambient (`interactive-ui.js`) dùng sprite cache offscreen (`drawImage`) thay cho `shadowBlur`/`createRadialGradient` mỗi khung; tilt/magnetic gộp qua `requestAnimationFrame`; `.reveal-on-scroll` giải phóng `will-change` sau khi hiện và có nhánh `prefers-reduced-motion`. Không thêm lại `backdrop-filter` hoặc `shadowBlur` trên phần tử/hạt chuyển động liên tục. **Idle Governor (`initIdleGovernor`):** không thao tác 20s (hoặc mất focus 4s) → dừng vòng lặp canvas (giữ nguyên khung cuối) và pause animation trang trí qua class `perf-idle`/`perf-hero-hidden` trên `<html>`; di chuột/cuộn/phím là chạy lại ngay. Ảnh blob không còn `filter: drop-shadow` (filter chạy lại trên GPU mỗi khung khi blob animate); bỏ `translateZ(0)` thừa trên card/hero-glow.

---

## Firebase Collections

```
├── config/main          — Public cloud config (backendUrl, models, quotas)
├── config/secrets       — API keys (Admin ONLY read/write — chỉ Gemini)
├── users/{uid}          — User profiles (role, isPro, isUnlimited, blogChatBanned...)
├── proCodes/{code}      — Pro activation codes
├── feedbacks/{id}       — User feedback
├── bugReports/{id}      — User bug reports (metadata; tối đa 5 ảnh lưu KV `bug-img:{id}:{i}`, duyệt tặng mã PRO `BUG-{N}D-*`)
├── hoidapBugReports/{id} — Hoidap247 Bug Bounty & PoC reports (Admin ONLY review; tối đa 5 ảnh lưu KV `hdbug-img:{id}:{i}`, thưởng Unlimited/CTV/Tiền)
├── submissions/{id}     — Answer submissions log
├── usage/{uid}/daily/{date} — Daily usage counter (enforced by server)
├── usage/hd_{canonical_hd}/daily/{date} — Shared usage pool theo nick Hoidap247
├── usage/ip_{canonical_ip}/daily/{date} — Shared usage pool theo địa chỉ IP (chống lách quota)
├── referralLocks/ip_{canonical_ip} & hd_{canonical_hd} — Khóa chống đổi tài khoản Google khi nhập mã giới thiệu (atomic `exists: false`)
└── voteBlacklist/{voterId_targetId} — Vote blacklist entries
```

---

## AI Models & Routing (Server-Side — Google Gemini + Deploy Models + Intellavus)

| Provider | Models | Hạn Mức / Key | Dùng cho | Thinking Levels Hỗ Trợ |
|----------|--------|---------------|----------|------------------------|
| **Google Gemini** | `gemini-3.1-flash-lite` | 15 RPM • 500 RPD | Free / Điểm danh / Fallback | `minimal`, `low`, `medium`, `high` |
| **Google Gemini** | `gemini-3.5-flash-lite` | 15 RPM • 500 RPD | Free Standard / Điểm danh | `minimal`, `low`, `medium`, `high` |
| **Google Gemini** | `gemini-3.6-flash` | 5 RPM • 20 RPD | Free Adv / Pro Standard / Pro Adv | `minimal`, `low`, `medium`, `high` |
| **Google Gemini** | `gemini-3.8-flash` | 5 RPM • 20 RPD | Pro Reasoning / Pro Adv | `low`, `medium`, `high` |
| **Google Gemini** | `gemini-4-hydrogen` | 5 RPM • 20 RPD | Flash Next-Gen / Pro Reasoning | `low`, `medium`, `high`, `xhigh` |
| **Google Gemini** | `gemini-decision-1` | 200 RPM • 10.000 RPD | Policy-Constrained Auto-Router (`POST /v1beta/decisions`) | `N/A` (0 output tokens) |
| **Google Gemini** | `gemma-4` (nếu thêm) | Tùy chỉnh | Custom / Thử nghiệm | `minimal`, `high` |
| **Google Gemini** | Custom Models (Google AI Studio) | Tùy chỉnh RPM & RPD | Cấu hình động qua Admin Dashboard | Chọn mảng: `minimal`, `low`, `medium`, `high` |
| **Deploy Models (`portal.deploy.com`)** | `deepseek-ai/deepseek-v4.1-flash-1017` | **$1.00 Free/key** • 60 RPM (`$0.10` In / `$0.35` Out / `$0.003` Cache per 1M) | Giải bài / GeoAI / Blog / Fallback (Multimodal) | `minimal` (`none`), `low`, `high`, `xhigh` (`max`) |
| **Deploy Models (`portal.deploy.com`)** | `zai-org/glm-5.3-flash` | **$1.00 Free/key** • 60 RPM (`$0.05` In / `$0.17` Out / `$0.01` Cache per 1M) | Giải bài / GeoAI / Blog / Fallback (Multimodal) | `low`, `high`, `xhigh` (`max`) |
| **Intellavus (`intellavus.com`)** | `qwen3.5-flash` | **$1.00 Free/key** • 300 RPM (`$0.03` In / `$0.32` Out per 1M) | Giải bài / GeoAI / Labs (Vision • 1M ctx) | `minimal` (Off), `low` (2K), `medium` (8K), `high` (16K), `xhigh` (32K `thinking_budget`) |
| **Intellavus (`intellavus.com`)** | `qwen3.8-flash`, `qwen3.8-max` | **$1.00 Free/key** • 300 RPM (`$0.15/$0.51`, `$2.01/$6.03` per 1M) | Giải bài / GeoAI / Labs (Vision • 1M ctx) | `minimal` (Off), `low`, `medium`, `xhigh` (`reasoning_effort`, không kèm `thinking_budget`) |
| **Intellavus (`intellavus.com`)** | `qwen3.7-plus` | **$1.00 Free/key** • 300 RPM (`$0.32` In / `$1.29` Out per 1M) | Giải bài / GeoAI / Labs (Vision • 1M ctx) | `minimal` (Off), `low`, `medium`, `high`, `xhigh` (`reasoning_effort`) |
| **Intellavus (`intellavus.com`)** | `qwen3-coder-flash` | **$1.00 Free/key** • 300 RPM (`$0.25` In / `$0.98` Out per 1M) | Lập trình / Tin học (Text • 1M ctx) | `minimal` (Non-thinking only — không gửi cờ suy luận) |
| **Intellavus (`intellavus.com`)** | `deepseek-v4.1-flash`, `deepseek-v4-pro-0813` | **$1.00 Free/key** • 300 RPM (`$0.38/$1.51` Vision, `$1.32/$3.96` Text) | Giải bài / Reasoning (1M ctx) | `minimal` (Off), `low`, `high`, `xhigh` (`max` via `reasoning_effort`) |
| **Intellavus (`intellavus.com`)** | `glm-5.3`, `kimi-k3` | **$1.00 Free/key** • 300 RPM (`$1.41/$4.93` Text, `$3.59/$17.94` Vision) | Reasoning chuyên sâu (Thinking-only • 1M ctx) | `low`, `high`, `xhigh` (`max` via `reasoning_effort`, KHÔNG gửi `enable_thinking: false`) |
| **Intellavus (`intellavus.com`)** | `kimi-k2.7-code` | **$1.00 Free/key** • 300 RPM (`$0.97` In / `$4.02` Out per 1M) | Code / Agentic (Vision • Thinking-only cố định) | `high` (Cố định — không nhận `reasoning_effort`/`thinking_budget`) |

> [!NOTE]
> **Cơ chế Thinking Level & Model Routing:**
> - Hệ thống chuyển đổi toàn diện sang **thinking level** (`minimal`, `low`, `medium`, `high`), gửi trực tiếp `thinkingConfig: { thinkingLevel }` lên Google AI Studio, không còn gửi thinkingBudget và không có mức tắt (off).
> - **Thời gian suy luận mở rộng (Max 200s) & Cứu hộ Timeout (`gemini-3.5-flash-lite` High)**: Mọi model đều có trần timeout lên tới 200s và chạy tuần tự (1 câu = 1 lần gọi AI, không kích hoạt song song model thứ 2 lúc 50s). Chỉ khi model chính vượt quá timeout `200s` ("gọi lâu quá"), hệ thống ngắt sạch và chuyển thẳng sang `gemini-3.5-flash-lite` (`high`), ghi nhận RPD/RPM và trừ Credits/Usage đúng theo model thực tế mang lại đáp án.
> - **Ma Trận Định Giá Credits Chi Tiết (Model & Thinking Level Pricing Matrix)**: Định giá chi tiết theo từng mô hình và thinking level, Admin tùy chỉnh trên Dashboard; hệ số Vẽ Hình SGK x2. Tự động hỗ trợ Card cấu hình Credits riêng cho các Custom Models tự thêm và hiển thị trong Bảng Tổng Hợp Quota Pool. Hạn mức ngày quản lý 100% bằng Tổng Credits Cấp Ngày (bỏ hẳn ô giới hạn số câu cũ để tránh mâu thuẫn).
> - **Lưu System Prompt Độc Lập ("Chỉnh Cái Gì Lưu Cái Đó")**: Cho phép lưu riêng từng môn học / từng prompt đang sửa (Toán, Lý, Hóa, Điểm danh, Vẽ hình, Điều khoản) mà không bắt buộc lưu đè 12 môn còn lại.
> - Cấu hình thinking level hỗ trợ đồng bộ cho cả **Mô hình chính** lẫn **Mô hình dự phòng (Fallback)** của từng profile và system fallback.
> - Quản lý API Keys: Tích hợp nút kiểm tra hoạt động (đơn lẻ & kiểm tra toàn bộ qua Google AI Studio API), công tắc bật/tắt (active/disabled) không cần xóa khóa, chặn thêm key trùng lặp (`HTTP 409` trên `POST /api/v2/admin/keys`), lọc xóa key trùng (`POST /api/v2/admin/keys/deduplicate`), xóa tất cả (`DELETE /api/v2/admin/keys/all`), và quyền xem key gốc / xuất file Excel `.xlsx` toàn bộ key giới hạn nghiêm ngặt cho `superadmin` (`GET /api/v2/admin/keys/:id/reveal` và `GET /api/v2/admin/keys/export`, có audit log & `no-store`, tạo file `.xlsx` thuần browser qua `admin/ai/xlsx-export.mjs`).
> - Toàn bộ tên model AI được giấu kín 100% đối với user thường (chỉ Admin mới thấy tên model).
> - Toàn bộ tài khoản đã đăng nhập (Free, Pro, Contributor, Admin) khi gọi AI đều bắt buộc ghi nhận RPM/RPD vào Firestore metrics (`ai_metrics/{today}`). Chỉ Admin và Contributor mới có quyền truy cập Dashboard xem biểu đồ metrics.
> - Tiến trình lưu câu hỏi máy chủ (submissions) chạy ngầm, không hiển thị log cho user thường.

---

## Data Flow (Zero-Trust)

### 1. Luồng Giải Bài Tự Động
```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant E as Chrome Extension
    participant H as hoidap247.com
    participant CF as Cloudflare Worker
    participant F as Firebase
    participant AI as Google Gemini

    U->>E: KHỞI ĐỘNG AUTO
    E->>H: Quét câu hỏi & Lọc (Blacklist, Smart Filter)
    E->>H: Navigate → Live-check slot
    E->>CF: POST /api/solve (idToken, question, images, subject, profile)
    CF->>CF: 1. Verify idToken & Check Pro/Quota
    CF->>AI: 2. Gọi Google Gemini với Server Secret Key (Auto-rotate pool)
    AI-->>CF: 3. Trả về kết quả
    CF->>CF: 4. Format LaTeX & strip asterisks
    CF->>F: 5. Ghi nhận lượt sử dụng (usage)
    CF-->>E: 6. Trả về đáp án hoàn chỉnh { success: true, answer: "..." }
    E->>H: Inject TinyMCE + Nộp bài
    E->>E: Lặp lại chu kỳ tiếp theo
```

### 2. Luồng Nạp Mã Pro & Giới Thiệu (Atomic & Zero-Trust)
```mermaid
sequenceDiagram
    autonumber
    participant U as User (Web/Extension)
    participant CF as Cloudflare Worker
    participant F as Firestore (proCodes, users)

    U->>CF: POST /api/pro/redeem { code } (Bearer idToken)
    CF->>CF: 1. Verify idToken
    CF->>F: 2. Đọc proCodes/{code} & users/{uid}
    CF->>CF: 3. Kiểm tra used, expiry, tính ngày hết hạn mới
    CF->>F: 4. Conditional update proCodes (used=true, usedBy=uid)
    CF->>F: 5. Update users/{uid} (isPro=true, proExpiresAt, redeemedCode=code)
    CF-->>U: 6. Trả về { success: true, message, proExpiresAt }
```

---

## Build & Đóng Gói

- **Script:** `extension/build.js` (chạy `npm run build` hoặc `node build.js`)
- **Output:** Tất cả sản phẩm xuất thẳng vào thư mục `Package/` ở gốc dự án.
- **Quy trình:** Obfuscate JS → Copy HTML/CSS/icons → Đóng một zip → Dọn temp → Xuất duy nhất `Package/Hoidap247Automation-V{version}.zip`
- **Lưu ý:** AI không được tự ý chạy build. Chỉ chạy khi người dùng yêu cầu bước cuối.
# Zero-Trust migration: new privileged APIs belong in `server/src/modules/router.js` and domain services, not client Firestore calls. Service-account Firestore access bypasses Rules, so Worker RBAC is mandatory. Do not expose raw Gemini keys: `key-store-service.js` stores AES-GCM envelopes in KV. Durable Object metrics are flushed once per minute; never reinstate metrics-per-AI-call Firestore writes. `firestore-rules.lockdown.txt` is final deny-by-default rules and is only published after client cutover plus Emulator tests.
# Admin API scope: use named `/api/v2/admin/*` routes for config, users, API keys, Pro codes, feedback, submissions, blacklist, daily-question candidates and change-request review. Never create a browser-controlled generic Firestore patch endpoint.
