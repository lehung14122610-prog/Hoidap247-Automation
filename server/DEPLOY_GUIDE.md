# Hướng Dẫn Triển Khai Cloudflare Worker Backend (Zero-Trust AI Gateway)

Tài liệu này hướng dẫn bạn đưa toàn bộ hệ thống xử lý AI và API Keys lên **Cloudflare Workers** (hoàn toàn miễn phí 100.000 req/ngày, không cần thẻ tín dụng).

> **Kiến trúc AI duy nhất: Google Gemini qua Google AI Studio.**

---

## CÁCH 1: Triển Khai Tự Động Bằng Lệnh (Khuyên Dùng — 2 Phút)

### Bước 1: Đăng nhập Cloudflare trên máy tính
Mở PowerShell / Terminal tại thư mục `server/`:
```bash
cd "d:\Hoidap Automation\server"
npx wrangler login
```
*Trình duyệt sẽ tự mở ra trang xác nhận của Cloudflare. Bấm **Allow** để hoàn tất.*

### Bước 2: Deploy mã nguồn lên Cloudflare
Chạy lệnh:
```bash
npx wrangler deploy
```
*Sau khi hoàn tất, terminal sẽ in ra đường dẫn Worker của bạn, ví dụ: `https://hoidap-backend.<tên-user>.workers.dev`.*

### Bước 3: Cấu hình API Keys (Bảo mật 100%)
Chạy lệnh sau để lưu API Key vào hệ thống bảo mật của Cloudflare (hệ thống sẽ hỏi bạn nhập key):

```bash
# Thêm danh sách Google Gemini / AI Studio Keys (phân cách bằng dấu phẩy)
npx wrangler secret put GEMINI_API_KEYS
```

---

## CÁCH 2: Triển Khai Thủ Công Qua Giao Diện Web Cloudflare

Nếu không muốn dùng dòng lệnh, bạn có thể tạo trực tiếp trên web:

1. Truy cập [dash.cloudflare.com](https://dash.cloudflare.com/) và đăng nhập.
2. Tại menu bên trái, chọn **Compute (Workers & Pages)** -> Bấm **Create application** -> Chọn tab **Workers** -> Bấm **Create Worker**.
3. Đặt tên Worker: `hoidap-backend` -> Bấm **Deploy**.
4. Bấm vào nút **Edit code** ở góc trên bên phải:
   - Xóa toàn bộ code mặc định trong trình soạn thảo.
   - Mở file [`server/src/worker.js`](file:///d:/Hoidap%20Automation/server/src/worker.js), copy toàn bộ nội dung và dán vào.
   - Bấm **Deploy** (hoặc Save and deploy).
5. Thêm API Keys bảo mật:
   - Quay lại trang quản lý Worker -> Chọn tab **Settings** -> Mục **Variables and Secrets**.
   - Bấm **Add** tại mục *Secrets*:
     - Tên: `GEMINI_API_KEYS` -> Giá trị: Dán các key Google AI Studio (cách nhau dấu phẩy).
   - Bấm **Save and deploy**.

---

## Bước Cuối: Kết Nối Extension Với Worker Của Bạn

1. Copy đường link Worker của bạn (ví dụ: `https://hoidap-backend.your-subdomain.workers.dev`).
2. Có 2 cách để Extension tự nhận URL mới:
   - **Cách A (Tự động realtime qua Firebase - Không cần build lại Extension)**:
     - Mở Firestore Console -> Collection `config` -> Document `main`.
     - Thêm field: `backendUrl` (kiểu `string`), giá trị là URL Worker vừa tạo.
   - **Cách B (Hardcode trực tiếp)**:
     - Mở file [`extension/core/config.js`](file:///d:/Hoidap%20Automation/extension/core/config.js), dòng 13:
       ```javascript
       export let BACKEND_SERVER_URL = "https://hoidap-backend.your-subdomain.workers.dev";
       ```
3. Mở Extension trên Chrome -> Đăng nhập và bắt đầu giải bài! Toàn bộ quá trình giải bài giờ đây chạy qua Server Cloudflare an toàn tuyệt đối.
