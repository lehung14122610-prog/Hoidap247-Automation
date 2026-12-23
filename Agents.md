# Hoidap247 Automation — Kiến Trúc Hệ Thống

> **Cập nhật 2026-10 — Unified API v2 & Modular Server:** Hệ thống chuyển đổi toàn diện sang kiến trúc modular ESM cho Cloudflare Worker (`src/worker.js`, `src/router.js`, `src/user-service.js`, `src/admin-service.js`, `src/ai-gateway.js`, `src/key-store.js`, `src/metrics-coordinator.js`), Durable Object quản lý chỉ số RPM/RPD đơn nguồn chân lý (Single Source of Truth), mã hoá khoá bí mật phong bì AES-GCM (`secrets:gemini-keys:v1`), bộ lọc từ cấm thống nhất `shared/text-mask.js` bảo vệ công thức LaTeX, code block, đơn vị đo lường và công thức hóa học. Loại bỏ cơ chế fake IP giả lập phía client.

## Tổng Quan

Hoidap247 Automation là nền tảng tự động giải bài tập trên hoidap247.com:
- **Chrome Extension** (side panel) — Auto-Loop, Smart Filter, Inject TinyMCE, Vote automation
- **Cloudflare Worker Backend** — Zero-Trust AI Gateway, Token Verification, Key Rotation, Quota Enforcement
- **Website** (Netlify) — Landing page, admin panel, lịch sử
- **Firebase Backend** — Firestore, Auth, Cloud Config
- **AI Providers tích hợp (7 nguồn): Google Gemini (`Google AI Studio`), Deploy Models (`portal.deploy.com` — $1.00 USD/key), Intellavus (`intellavus.com` — $1.00 USD/key), Groq Cloud (`console.groq.com` — Qwen 3.8 27B Free Tier), OpenRouter Free (`openrouter.ai` — GLM 5.3 & Nvidia Nemotron 3.5 Super VL `:free`), Beeknoee (`beeknoee.com` — 2.000₫/key, 10 mô hình với DeepSeek V4.1 Flash 1214 miễn phí 0₫) và IFM (`api.ifm.ai` — `K2 Horizon`, chỉ xử lý text không ảnh, giới hạn 30M tokens/ngày/key)**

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
| `core/config.js` | Cloud config Firestore, constants, grade-subject map, AI profiles, **`louisagaDirectModel` & `isStaffUser()` (Admin/CTV chọn thẳng model)**, Auto-Router gate (`betaAutoRouter`), auto-update check |
| `core/auth.js` | **Web-First SSO Auth & Logged-Out Free Preview** (bỏ hoàn toàn `chrome.identity.launchWebAuthFlow` và quyền `"identity"` — khung đăng nhập gọn `Đăng nhập tài khoản Google để sử dụng được các tính năng.` + nút `Đăng nhập`, mở `/login?source=extension...` đồng bộ phiên; listener `chrome.runtime.onMessage` đồng bộ không `async`; hiển thị đầy đủ giao diện gói Free khi chưa đăng nhập & chặn chạy bằng `requireExtAuth()`; tự động hiển thị thông báo mã thưởng PRO báo cáo lỗi `unclaimedBugReward`; **nạp `staffModels` & `__extUserStaff` riêng cho Admin/CTV**, đồng bộ **2 bản Staff Console Admin/CTV** theo `syncDevConsolePresentation`), Firebase token refresh, role/pro checks, hiển thị **Thanh Usage Hôm Nay dạng % duy nhất** |
| `core/ui.js` | Toast, modal (`showModal`), **Modal Cảnh Báo Hạn Mức (`showSharedQuotaModal`) ẩn chi tiết kỹ thuật (chỉ báo hành vi bất thường/gian lận hạn mức + % còn lại)**, **Compact AI Model Dropdown (`aiModelPicker`)** hợp nhất `Auto` (Gemini Decision 2) + các tier theo gói (`Free`: `AI Standard`, `AI Pro`; `Pro`: `AI Reasoning Standard`, `AI Reasoning Pro`, `AI Reasoning Ultra`) **+ mục Chọn thẳng Model dành riêng cho Admin & CTV (`[Logo Brand SVG] Tên Model (Nhà cung cấp)`, không hiện ID)**, terminal log rút gọn thông minh (`condenseTerminalText`, `createUpdatableTerminalLine`) kèm **Smart Sticky Auto-Scroll tức thì** (`scrollTerminalIfPinned`, tự tắt ngay khi cuộn lên & chỉ bật lại khi chạm đáy hoặc bấm `#terminalJumpBottomBtn`), **Gemini App-Style Live Progress Widget** (`startGeometryProgressWidget`), model/provider sanitizer (Zero-Leak) |
| `features/autopilot.js` | Auto-loop engine: quét câu hỏi → gửi `profile: 'auto'`, tier preset hoặc `directModel` (chỉ Admin/CTV) tới AI Server → **sau khi giải xong, Admin & CTV thấy `Đã giải xong trong xx · [Logo SVG] Tên Model`, còn User thường chỉ thấy thời gian** → bắt lỗi sharedQuota/switchedAccount → tự động kích hoạt AI Vẽ Hình Toán (`T-P-R-A-D-T-B-D` stripped 100%) → **Native Hoidap247 In-Memory Image Upload (MAIN World)** → TinyMCE human typing → `[AUTO] Tự nộp sau Xs` → **Ký tên tự động `$...$`** → nộp bài → lặp |
| `features/solveEngine.js` | Zero-Trust AI client: gọi `/api/v2/ai/solve` (SSE/JSON, hỗ trợ `directModel` cho Admin/CTV & `router` SSE events) kèm định danh nick HD247, bắt cờ sharedQuota/switchedAccount, strip `T-P-R-A-D-T-B-D`, gọi `/api/v2/ai/draw-geometry` |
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
| `src/admin-service.js` | Quản trị ma trận metrics RPM/RPD live (**Gemini, Groq, OpenRouter**), **Bảng Quota USD (Deploy + Intellavus) & Bảng Quota VND (Beeknoee 2.000₫/key)**, cấu hình **`tierPools`**, quản lý khoá API 6 nhà cung cấp (`gemini`, `deploy`, `intellavus`, `groq`, `openrouter`, `beeknoee`), `listDailyQuestions`, `getAiCallDetail`, `listTokenHistory`, `testAutoRouter` (Decision 2), **cấm chat Blog**, **Báo cáo lỗi**, change requests, SSE streams |
| `src/ai-gateway.js` | Xử lý gọi **Google Gemini**, **Deploy Models**, **Intellavus**, **Groq Cloud**, **OpenRouter Free**, và **Beeknoee (`platform.beeknoee.com`, 10 models & miễn phí DeepSeek V4.1 Flash 1214)** (`OPENAI_PROVIDER_CONFIG`, `callDeploy`, failover chéo toàn bộ 6 nhà cung cấp), `/api/v2/ai/solve` (**Weighted Random Tier Pools + Auto-Router `gemini-decision-2` + `directModel` RBAC 403 cho non-staff & trả `modelName`/`modelBrand` cho Admin/CTV**), `/api/v2/ai/models` (danh sách chọn model của Staff), `/api/v2/ai/draw-geometry`, `/api/v2/admin/ai/labs/run`, **xoay tối đa 5 API key/model (trần 15 lượt trừ Điểm danh 3 lượt)**, ghi `costUsd`/`costVnd` & `failoverHistory`, **Reasoning Timeout 200s tuần tự** |
| `src/key-store.js` | Quản lý khoá mã hoá AES-GCM phong bì 6 nhà cung cấp trong KV (`secrets:gemini-keys:v1`, `secrets:deploy-keys:v1`, `secrets:intellavus-keys:v1`, `secrets:groq-keys:v1`, `secrets:openrouter-keys:v1`, `secrets:beeknoee-keys:v1` kèm `initialBudgetVnd` mặc định `2.000₫`/key), chuẩn hoá alias (`bee`/`or`/`groq-cloud`), chống trùng 409 |
| `src/metrics-coordinator.js` | Durable Object nguồn chân lý đơn nhất cho RPM/RPD reservations (Gemini, Groq, OpenRouter), **Sổ cái USD (`deployLedger`, `intellavusLedger`)** và **Sổ cái VND trọn đời (`beeknoeeLedger` — 2.000₫/key, hỗ trợ `allowZeroBalance` cho DeepSeek V4.1 Flash 1214 Free 0₫, đồng bộ `ai_metrics/beeknoee_ledger`)**, tách `routerTotal` khỏi `snapshot.total`, **Token theo ngày** (`token-day:{date}` schema v7 kèm `costVnd`), 500 log + 150 chi tiết full, reset `00:00 PT`, SSE |
| `src/lib/decision-router.js` | Upgraded Policy-Constrained Auto-Router Engine (`gemini-decision-2` — `POST /v1beta/decisions`): **bật mặc định cho toàn bộ gói Free + Pro**, lọc ứng viên theo `tierPools` & tính **Credits trung bình trọng số**, đánh giá đa trục (`route_tier`, `difficulty_rubric` kèm `rubricConfidence`, `deep_reasoning_needed`, `code_complexity_needed`, `multi_step_precision_needed`, `visual_complexity`), tính **Shannon `decisionEntropy`**, hỗ trợ 4 chế độ **`calibrationMode`** (`balanced`, `strict_choice`, `accuracy_first`, `cost_saver`), hỗ trợ nâng/hạ 1 bậc khi phân vân & Fail-Open an toàn |
| `src/lib/geometry-draw-service.js` | GeoAI Universal Geometry Engine v25.5: `MASTER_ZERO_INTERPOLATION_PROMPT`, `COMPACT_SGK_PROMPT`, hỗ trợ Hình học không gian 3D (Cavalier projection, `dashed_seg` nét đứt cạnh khuất, tọa độ khối chóp/lăng trụ/hộp), `buildCleanPayloadForModel`, AST Sanitizer & DAG Topological Sort (`sanitizeAndHealBlueprint`), 15 lệnh `@symbols`, quy tắc sư phạm SGK tự động nối đoạn thẳng mệnh đề chứng minh trong System Prompt, xuất PNG nền trắng 100% (#ffffff) chuẩn SGK và Local 3D/2D Fallback (`compileVietnameseGeometryLocally`) |
| `src/lib/prompts.js` | 12 bộ System Prompt sư phạm chuyên biệt theo từng môn học (`subjectPrompts`), giải quyết dứt điểm 100% tất cả câu/ý phụ (a, b, c, d...) trước khi kích hoạt cờ vẽ hình `T-P-R-A-D-T-B-D`, giữ nguyên 100% văn bản đề bài gốc (không cắt cụm từ qua `cleanQuestionText`) và bỏ dòng nhắc thừa ở nhánh ảnh (`hasImages`) |
| `src/lib/` | Các dịch vụ bổ trợ: release-service (chống tuỳ ý đọc KV), config-service, quota-service, crypto-service, firestore-service... |
| `test/` | Unit test suite độc lập qua native `node --test` (`core.test.js`, `deploy-models.test.js`, `providers-and-pools.test.js`, `text-mask.test.js`, `geometry-draw.test.js`, `decision-router.test.js`, `blog.test.js`) |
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

## AI Models & Routing (Server-Side — 6 Nhà Cung Cấp + Weighted Tier Pools + Decision 2)

| Provider | Models | Hạn Mức / Key | Dùng cho | Thinking Levels Hỗ Trợ |
|----------|--------|---------------|----------|------------------------|
| **Google Gemini** | `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite` | 15 RPM • 500 RPD | Free Standard / Điểm danh / Fallback | `minimal`, `low`, `medium`, `high` |
| **Google Gemini** | `gemini-3.6-flash` | 5 RPM • 20 RPD | Free Adv / Pro Standard / Pro Adv | `minimal`, `low`, `medium`, `high` |
| **Google Gemini** | `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-helium` | 5 RPM • 20 RPD | Pro Reasoning / Pro Adv | `low`–`high` / `low`–`xhigh` / `minimal`–`xhigh` |
| **Google Gemini** | `gemini-decision-2` | 200 RPM • 10.000 RPD | Policy-Constrained Auto-Router v2 (`POST /v1beta/decisions`) | `N/A` (0 output tokens) |
| **Google Gemini** | `gemma-4` / Custom Models | Tùy chỉnh RPM & RPD | Cấu hình động qua Admin Dashboard | `minimal`, `high` / tùy chọn |
| **Groq Cloud** | `qwen/qwen3.8-27b` (`Qwen 3.8 27B`) | Free Tier • 30 RPM • 1K RPD | Chat tốc độ cao trong Weighted Pools / Direct | `minimal` (`none`), `low`, `medium`, `high` (native `xhigh`) |
| **OpenRouter Free** | `z-ai/glm-5.3:free` (`GLM 5.3`) | Free ($0) • Text-only | Weighted Pools / Direct (auto strip ảnh) | `low`, `high`, `xhigh` |
| **OpenRouter Free** | `nvidia/nemotron-3.5-super-vl:free` (`Nvidia Nemotron 3.5 Super VL`) | Free ($0) • Vision Multimodal | Weighted Pools / Giải bài kèm ảnh / Direct | `minimal`, `low`, `medium`, `high`, `xhigh` |
| **Beeknoee (`beeknoee.com`)** | `bee-tok/deepseek-v4.1-flash-1214` (`DeepSeek V4.1 Flash 1214`) | **Free 0₫ In/Out** (Cache `165₫/1M`) • 30 RPM • 250 RPD | Vision (1M ctx) — miễn phí In/Out | `minimal` (`none`), `low`, `high`, `xhigh` (`max`) |
| **Beeknoee (`beeknoee.com`)** | `bee-tok/claude-{haiku,sonnet,opus}-5-5` | **2.000₫/key** (`825₫/4.125₫` Haiku; `16.500₫/82.500₫` Sonnet; `38.500₫/192.500₫` Opus) | Suy luận & Giải bài Vision (1M ctx) | `low`, `medium`, `high`, `xhigh` (Adaptive luôn bật) |
| **Beeknoee (`beeknoee.com`)** | `bee/gpt-6-luna`, `openai/gpt-6.1-terra`, `cx/gpt-6.2-sol` | **2.000₫/key** (`825₫/4.125₫` Luna; `20.625₫/103.125₫` Terra; `44.688₫/223.438₫` Sol) | Reasoning / Vision (1M ctx) | Luna & Terra: `minimal`–`xhigh`; Sol: `low`–`xhigh` |
| **Beeknoee (`beeknoee.com`)** | `bee-tok/gemini-4-neon`, `bee-tok/gemini-4-carbon`, `google/gemini-4-hydrogen` | **2.000₫/key** (`33K/165K` Neon; `44K/220K` Carbon; `30.938₫/154.688₫` Hydrogen) | Multimodal Pro / Ultra (1M ctx) | Neon & Hydrogen: `low`–`xhigh`; Carbon: `low`–`high` |
| **IFM (`api.ifm.ai`)** | `IFM/K2-Horizon-375B-A23B` (`K2 Horizon`) | Free • **Text-only** • 30M TPD/key • 60 RPM | Weighted Pools / Direct (512K ctx, auto deprioritize khi có ảnh) | `low`, `medium`, `high`, `xhigh` |
| **Deploy Models (`portal.deploy.com`)** | `deepseek-ai/deepseek-v4.1-flash-1017`, `zai-org/glm-5.3-flash` | **$1.00 Free/key** • 60 RPM (`$0.10/$0.35`, `$0.05/$0.17` per 1M) | Giải bài / GeoAI / Blog / Fallback (Vision) | DeepSeek: `minimal`/`low`/`high`/`xhigh`; GLM: `low`/`high`/`xhigh` |
| **Intellavus (`intellavus.com`)** | 10 models (`qwen3.5-flash` .. `kimi-k3`) | **$1.00 Free/key** • 300 RPM | Giải bài / Reasoning / Code / Labs | `minimal`–`xhigh` theo từng model |

> [!NOTE]
> **Weighted Tier Pools, Decision 2 & Admin/CTV Model Picker:**
> - **Dàn Models Theo % Động (`aiModelConfig.tierPools`)**: Mỗi tier (`freeStandard`, `freeAdvanced`, `proStandard`, `proAdvanced`, `proReasoning`, `attendance`, `fallback`) chứa số lượng model không giới hạn với trọng số `%` tùy chỉnh; runtime dùng roulette-wheel (`pickWeightedPoolOrder`) bốc ngẫu nhiên theo `%` và failover phần còn lại.
> - **Chọn Thẳng Model Cho Admin & CTV (`directModel`)**: Chỉ Admin, SuperAdmin và CTV mới thấy danh sách model trong dropdown Extension dạng `[Logo SVG] Tên Model (Nhà cung cấp)` (ẩn ID) và nhìn thấy `Đã giải xong trong xx · [Logo SVG] Tên Model` sau khi giải. User thường (kể cả `isUnlimited`) bị từ chối `403` nếu gửi `directModel` và vẫn Zero-Leak 100%.
> - Toàn bộ các ghi chú vận hành trước đó (Thinking Level 200s, Timeout Fallback `gemini-3.5-flash-lite` High, Credits Matrix, Lưu Prompt độc lập, Keys Reveal/Export Super Admin, Usage & Telemetry) tiếp tục áp dụng thống nhất trên cả 7 nhà cung cấp.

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
