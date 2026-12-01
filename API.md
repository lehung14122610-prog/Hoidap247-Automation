# TÀI LIỆU CHI TIẾT API & ENDPOINTS — HOIDAP247.COM

> **Phiên bản tài liệu:** 1.0.0  
> **Cập nhật lần cuối:** 27/09/2026  
> **Phạm vi tài liệu:** Đặc tả kỹ thuật toàn diện các dịch vụ mạng, API REST, Web Form Actions, quy tắc xác thực (Authentication), dữ liệu Hydration (Next.js SSR) và danh mục hệ thống của nền tảng hỏi đáp học tập **Hoidap247.com**.

---

## MỤC LỤC
1. [Tổng quan Kiến trúc Hệ thống](#1-tổng-quan-kiến-trúc-hệ-thống)
2. [Cơ chế Xác thực & Request Headers](#2-cơ-chế-xác-thực--request-headers)
3. [REST API Backend (`api.hoidap247.com`)](#3-rest-api-backend-apihoidap247com)
   - [3.1. Nhóm API Tương tác & Đánh giá (Vote / Thank)](#31-nhóm-api-tương-tác--đánh-giá-vote--thank)
   - [3.2. Nhóm API Điểm danh & Câu hỏi hàng ngày (Daily Quiz)](#32-nhóm-api-điểm-danh--câu-hỏi-hàng-ngày-daily-quiz)
   - [3.3. Nhóm API Cấu hình Hệ thống (System Config)](#33-nhóm-api-cấu-hình-hệ-thống-system-config)
4. [Web Endpoints & Action Form (`hoidap247.com`)](#4-web-endpoints--action-form-hoidap247com)
   - [4.1. Đăng bình luận (Comments)](#41-đăng-bình-luận-comments)
   - [4.2. Đặt câu hỏi mới (Create Question)](#42-đặt-câu-hỏi-mới-create-question)
   - [4.3. Gửi bài trả lời chính (Submit Answer)](#43-gửi-bài-trả-lời-chính-submit-answer)
   - [4.4. Chỉnh sửa nội dung (Edit Question / Answer)](#44-chỉnh-sửa-nội-dung-edit-question--answer)
   - [4.5. Tải ảnh lên CDN (Upload Image)](#45-tải-ảnh-lên-cdn-upload-image)
5. [Frontend Web Routing & SSR Data Hydration (Next.js)](#5-frontend-web-routing--ssr-data-hydration-nextjs)
   - [5.1. Cấu trúc Hydration `__NEXT_DATA__`](#51-cấu-trúc-hydration-__next_data__)
   - [5.2. Danh mục URL 15 Môn học](#52-danh-mục-url-15-môn-học)
   - [5.3. Các Web Route chính](#53-các-web-route-chính)
6. [Bảng tra cứu Dữ liệu Hệ thống (Lookup Tables)](#6-bảng-tra-cứu-dữ-liệu-hệ-thống-lookup-tables)
   - [6.1. Bảng mã Lớp học (Grades)](#61-bảng-mã-lớp-học-grades)
   - [6.2. Bảng mã Môn học (Subjects)](#62-bảng-mã-môn-học-subjects)
7. [Các Quy tắc Kỹ thuật & Anti-Abuse](#7-các-quy-tắc-kỹ-thuật--anti-abuse)

---

## 1. Tổng quan Kiến trúc Hệ thống

Nền tảng Hoidap247 được thiết kế phân tầng với các dịch vụ chuyên biệt:

```mermaid
flowchart TD
    Client[Client / Web Browser / Extension / Mobile App]
    
    subgraph Frontend Layer
        WebSSR["https://hoidap247.com<br/>(Next.js SSR Application)"]
    end
    
    subgraph API Gateway
        ApiGateway["https://api.hoidap247.com<br/>(REST API Service)"]
    end
    
    subgraph Storage & CDN
        ImageCDN["https://img.hoidap247.com<br/>https://cdn.hoidap247.com"]
    end

    Client -->|Web Navigation & Form Actions| WebSSR
    Client -->|Vote, Thank, Quiz, Config| ApiGateway
    Client -->|Fetch Images & Media| ImageCDN
    WebSSR -->|SSR Data Query| ApiGateway
```

* **Frontend Web (SSR):** Host tại `https://hoidap247.com`, dựng bằng React / Next.js. Thực hiện render trước mã HTML chứa trạng thái dữ liệu trong `<script id="__NEXT_DATA__">`.
* **API Gateway Backend:** Host tại `https://api.hoidap247.com`, tiếp nhận các yêu cầu xử lý tác vụ tương tác, gamification (điểm danh, vote, thank, nộp đáp án nhanh) và phục vụ ứng dụng di động.
* **CDN & File Storage:** Host tại `https://img.hoidap247.com` và `https://cdn.hoidap247.com` để lưu trữ ảnh câu hỏi, ảnh bài giải và avatar người dùng.

---

## 2. Cơ chế Xác thực & Request Headers

### 2.1. Quản lý Phiên & Token
Hệ thống sử dụng token định danh (JWT hoặc chuỗi hash phiên làm việc):
* **Cookie:** `token=<JWT_TOKEN>` (Tự động gửi kèm trong các request cùng domain `hoidap247.com`).
* **Header:** `token: <JWT_TOKEN>` hoặc `Token: <JWT_TOKEN>` (Bắt buộc khi gọi sang `api.hoidap247.com`).
* **Storage Phía Trình duyệt:**
  * `localStorage.getItem('token')`: Chuỗi token xác thực.
  * `localStorage.getItem('user')`: Chuỗi JSON thông tin người dùng đang đăng nhập:
    ```json
    {
      "id": 1234567,
      "name": "Nguyễn Văn A",
      "avatar": "https://img.hoidap247.com/avatar/...",
      "point": 1500,
      "email": "user@example.com",
      "role": "user"
    }
    ```

### 2.2. Common Request Headers chuẩn
Khi gửi các request tới `https://api.hoidap247.com`:
```http
Accept: application/json, text/plain, */*
Accept-Language: vi,en-US;q=0.9,en;q=0.8
Content-Type: application/json
token: <USER_AUTH_TOKEN>
x-api-version: 0
Origin: https://hoidap247.com
Referer: https://hoidap247.com/
sec-fetch-dest: empty
sec-fetch-mode: cors
sec-fetch-site: same-site
```

---

## 3. REST API Backend (`api.hoidap247.com`)

### 3.1. Nhóm API Tương tác & Đánh giá (Vote / Thank)

#### 1. Đánh giá số sao câu trả lời (Vote Star)
* **Endpoint:** `POST https://api.hoidap247.com/action/vote`
* **Xác thực:** Bắt buộc (`token` header).
* **Content-Type:** `application/json`
* **Request Body:**
  ```json
  {
    "answer_id": 9876543,
    "user_id": 1234567,
    "star": 5,
    "answer_user_id": 7654321,
    "comment": ""
  }
  ```
  * `answer_id` *(int, bắt buộc)*: ID định danh của bài giải.
  * `user_id` *(int, bắt buộc)*: ID tài khoản đang thực hiện vote.
  * `star` *(int, bắt buộc)*: Số sao đánh giá (từ 1 đến 5).
  * `answer_user_id` *(int, bắt buộc)*: ID tài khoản tác giả bài giải.
  * `comment` *(string, tùy chọn)*: Lời nhận xét gửi kèm.
* **Response Body thành công (HTTP 200):**
  ```json
  {
    "status": 1,
    "message": "Bình chọn thành công",
    "data": {
      "total_vote": 15,
      "average_star": 4.9
    }
  }
  ```
* **Lỗi thường gặp:**
  * `HTTP 401`: Token hết hạn hoặc không hợp lệ.
  * `status: 0`: Đã vote bài này trước đó, hoặc tự vote cho chính mình.

---

#### 2. Cảm ơn bài trả lời (Thank / Thả tim)
* **Endpoint:** `POST https://api.hoidap247.com/action/thank`
* **Xác thực:** Bắt buộc (`token` header).
* **Content-Type:** `application/json`
* **Request Body:**
  ```json
  {
    "answer_id": 9876543,
    "user_id": 1234567
  }
  ```
* **Response Body thành công (HTTP 200):**
  ```json
  {
    "status": 1,
    "message": "Cảm ơn thành công",
    "data": {
      "total_thank": 28
    }
  }
  ```

---

### 3.2. Nhóm API Điểm danh & Câu hỏi hàng ngày (Daily Quiz)

#### 1. Kiểm tra trạng thái điểm danh trong ngày
* **Endpoint:** `GET https://api.hoidap247.com/question/checkDailyQuestionStatus` hoặc `POST`
* **Xác thực:** Bắt buộc (`token` header, credentials `include`).
* **Response Body (HTTP 200):**
  ```json
  {
    "status": 1,
    "data": {
      "question_id": 8412,
      "is_answered": false,
      "today_question": {
        "question_id": 8412,
        "question": "Thủ đô của Việt Nam là gì?",
        "options": [
          "Hà Nội",
          "TP. Hồ Chí Minh",
          "Đà Nẵng",
          "Hải Phòng"
        ],
        "sortAnswers": ["a", "b", "c", "d"],
        "correct_answer": "a"
      }
    }
  }
  ```
  * `is_answered` *(boolean)*: `true` nếu người dùng đã hoàn thành điểm danh hôm nay.
  * `sortAnswers` *(array)*: Mảng thứ tự hiển thị phương án để ánh xạ với các phím chọn.
  * `correct_answer` *(string)*: Khóa đáp án đúng (`"a"`, `"b"`, `"c"`, hoặc `"d"`).

---

#### 2. Bắt đầu phiên làm câu hỏi điểm danh
* **Endpoint:** `POST https://api.hoidap247.com/question/startDailyQuestion`
* **Xác thực:** Bắt buộc.
* **Response Body:** Khởi tạo bộ đếm thời gian và trả về dữ liệu câu hỏi trong ngày.

---

#### 3. Nộp đáp án câu hỏi điểm danh
* **Endpoint:** `POST https://api.hoidap247.com/question/answerDailyQuestion`
* **Xác thực:** Bắt buộc.
* **Content-Type:** `application/json`
* **Request Body:**
  ```json
  {
    "question_id": 8412,
    "answer": "a"
  }
  ```
* **Response Body thành công (HTTP 200):**
  ```json
  {
    "status": 1,
    "message": "Bạn đã trả lời đúng và nhận được 5 điểm thưởng!",
    "data": {
      "is_correct": true,
      "correct_answer": "a",
      "point_reward": 5,
      "current_streak": 7
    }
  }
  ```

---

### 3.3. Nhóm API Cấu hình Hệ thống (System Config)

#### 1. Lấy cấu hình Client & Danh sách từ khóa cấm
* **Endpoint:** `GET https://api.hoidap247.com/system_config`
* **Xác thực:** Public (Không yêu cầu token).
* **Response Body (HTTP 200):**
  ```json
  {
    "status": 1,
    "data": {
      "list_banned_word": [
        "lazi", "olm", "facebook", "fb", "zalo", "vuihoc", "hoc24", "vietjack",
        "loigiaihay", "tuyensinh247", "moon.vn", "đm", "đkm", "vl", "vcl", "chịch", "hack"
      ],
      "max_image_upload": 5,
      "max_filesize_mb": 10,
      "allow_file_types": ["image/jpeg", "image/png", "image/webp"]
    }
  }
  ```
* **Ý nghĩa:** Client (trình duyệt) dùng danh sách này để chạy biểu thức Regex kiểm duyệt trước khi người dùng nhấn gửi bài.

---

## 4. Web Endpoints & Action Form (`hoidap247.com`)

Các tác vụ đăng tải nội dung bài học chạy thông qua Web Form Actions hoặc XHR POST trực tiếp tới `https://hoidap247.com`. Dữ liệu chấp nhận `application/x-www-form-urlencoded`, `multipart/form-data`, hoặc `application/json`.

---

### 4.1. Đăng bình luận (Comments)

* **Endpoints:**
  * `POST https://hoidap247.com/action/comment`
  * *(Endpoint mở rộng/Dự phòng):* `/comment/create`, `/comment/add`, `/add_comment`
* **Xác thực:** Bắt buộc (`token` header hoặc Cookie).
* **Payload Fields:**
  | Tên trường | Kiểu | Mô tả |
  | :--- | :--- | :--- |
  | `content` hoặc `comment_content` | String | Nội dung văn bản bình luận |
  | `type` | Integer | `1`: Bình luận vào câu hỏi; `2`: Bình luận vào bài giải |
  | `target_id` hoặc `question_id` / `answer_id` | Integer | ID của đối tượng cha cần bình luận |
  | `parent_id` | Integer | (Tùy chọn) ID bình luận cấp trên nếu trả lời trực tiếp bình luận khác |

---

### 4.2. Đặt câu hỏi mới (Create Question)

* **Endpoints:**
  * `POST https://hoidap247.com/action/question`
  * `/question/create`, `/question/add`, `/question/save`
* **Payload Fields:**
  | Tên trường | Kiểu | Mô tả |
  | :--- | :--- | :--- |
  | `subject_id` | Integer | ID môn học (xem bảng danh mục) |
  | `class_id` | Integer | Khối lớp từ 1 đến 12 |
  | `point` | Integer | Số điểm thưởng cho bài giải (5, 10, 15, 20, ...) |
  | `content` | String | Nội dung đề bài (hỗ trợ văn bản và công thức LaTeX) |
  | `images[]` | Array/File | Tệp ảnh tải lên hoặc URL ảnh đã qua upload |

---

### 4.3. Gửi bài trả lời chính (Submit Answer)

* **Endpoints:**
  * `POST https://hoidap247.com/action/answer`
  * `/action/answer_question`, `/answer/create`, `/answer/add`, `/answer/save`
* **Payload Fields:**
  | Tên trường | Kiểu | Mô tả |
  | :--- | :--- | :--- |
  | `question_id` | Integer | ID câu hỏi đang giải |
  | `answer_content` | String (HTML) | Nội dung HTML xuất ra từ trình soạn thảo TinyMCE (`#answer_content_ifr`), chứa các khối code `<pre class="language-..."><code>...</code></pre>` và thẻ LaTeX |
  | `images[]` | Array/File | Ảnh bài làm đính kèm |

> **Ràng buộc nghiệp vụ quan trọng:**
> 1. Mỗi câu hỏi chỉ cho phép tối đa **2 bài trả lời** (`total_answer < 2`). Nếu đã đủ 2 người trả lời, hệ thống sẽ trả về lỗi `Câu hỏi đã đủ số lượng câu trả lời`.
> 2. Người tạo câu hỏi không được tự gửi bài giải cho câu hỏi của chính mình.
> 3. Không thể gửi nếu câu hỏi đã bị người quản trị khóa.

---

### 4.4. Chỉnh sửa nội dung (Edit Question / Answer)

* **Endpoints sửa câu hỏi:** `POST https://hoidap247.com/editingquestion` hoặc `/question/edit`
  * Payload: `id` (question_id), `content`, `subject_id`, `class_id`.
* **Endpoints sửa bài trả lời:** `POST https://hoidap247.com/editinganswer` hoặc `/answer/edit`
  * Payload: `id` (answer_id), `answer_content`.

---

### 4.5. Tải ảnh lên CDN (Upload Image)

* **Endpoints:** `POST https://hoidap247.com/action/upload` hoặc `/upload/image`
* **Content-Type:** `multipart/form-data`
* **Form Field:** `file: <Binary>`
* **Response Body thành công (HTTP 200):**
  ```json
  {
    "status": 1,
    "url": "https://img.hoidap247.com/raw/v2/20260927/hoidap247_image_hash.jpg",
    "thumb": "https://img.hoidap247.com/thumb/20260927/hoidap247_image_hash.jpg"
  }
  ```

---

## 5. Frontend Web Routing & SSR Data Hydration (Next.js)

### 5.1. Cấu trúc Hydration `__NEXT_DATA__`

Tại bất kỳ trang nào trên `https://hoidap247.com`, mã nguồn HTML luôn chứa một khối script chứa toàn bộ dữ liệu ban đầu đã render từ server:

```html
<script id="__NEXT_DATA__" type="application/json">
{
  "props": {
    "pageProps": {
      "question": {
        "id": 1234567,
        "content": "Cho hình chóp S.ABCD...",
        "point": 10,
        "subject_id": 1,
        "class_id": 12,
        "user_id": 98765,
        "total_answer": 1,
        "can_answer": true,
        "answers": [
          {
            "id": 556677,
            "user_id": 43210,
            "content": "<p>Lời giải chi tiết...</p>",
            "star": 5,
            "total_vote": 8,
            "total_thank": 10
          }
        ]
      }
    }
  },
  "page": "/cau-hoi/[id]",
  "query": { "id": "1234567" }
}
</script>
```

Các công cụ tự động hóa hoặc Extension có thể đọc trực tiếp `JSON.parse(document.getElementById('__NEXT_DATA__').textContent)` để lấy toàn bộ dữ liệu đối tượng mà không cần query DOM.

---

### 5.2. Danh mục URL 15 Môn học

Hoidap247 phân chia chuyên mục theo 15 đường dẫn chuẩn:

| Tên Môn Học | URL Slug | Query Parameters hỗ trợ |
| :--- | :--- | :--- |
| **Toán Học** | `https://hoidap247.com/mon-toan` | `?grade={1..12}&status={unanswered|all}&page={n}` |
| **Vật Lý** | `https://hoidap247.com/mon-ly` | `?grade={6..12}&page={n}` |
| **Hóa Học** | `https://hoidap247.com/mon-hoa` | `?grade={8..12}&page={n}` |
| **Tiếng Anh** | `https://hoidap247.com/mon-tieng-anh` | `?grade={1..12}&page={n}` |
| **Ngữ Văn** | `https://hoidap247.com/mon-van` | `?grade={1..12}&page={n}` |
| **Sinh Học** | `https://hoidap247.com/mon-sinh` | `?grade={6..12}&page={n}` |
| **Lịch Sử** | `https://hoidap247.com/mon-su` | `?grade={4..12}&page={n}` |
| **Địa Lý** | `https://hoidap247.com/mon-dia` | `?grade={4..12}&page={n}` |
| **GDCD** | `https://hoidap247.com/mon-gdcd` | `?grade={6..12}&page={n}` |
| **Tin Học** | `https://hoidap247.com/mon-tin` | `?grade={3..12}&page={n}` |
| **Công Nghệ** | `https://hoidap247.com/mon-cong-nghe`| `?grade={6..12}&page={n}` |
| **Nhạc Họa** | `https://hoidap247.com/mon-nhac-hoa` | `?grade={1..9}&page={n}` |
| **KHTN** (Khoa học Tự nhiên) | `https://hoidap247.com/mon-khtn` | `?grade={6..9}&page={n}` |
| **Lịch Sử & Địa Lý** | `https://hoidap247.com/mon-su-dia` | `?grade={6..9}&page={n}` |
| **Môn khác** | `https://hoidap247.com/mon-khac` | `?grade={1..12}&page={n}` |

---

### 5.3. Các Web Route chính

* `GET https://hoidap247.com/`: Feed tổng hợp câu hỏi mới nhất toàn bộ hệ thống.
* `GET https://hoidap247.com/cau-hoi/{question_id}`: Trang chi tiết một câu hỏi, danh sách bài trả lời và bình luận.
* `GET https://hoidap247.com/answer_question/{question_id}`: Trang giao diện trả lời câu hỏi trực tiếp (chứa editor TinyMCE).
* `GET https://hoidap247.com/thong-tin-ca-nhan/{user_id}`: Trang hồ sơ cá nhân.
  * Hỗ trợ phân trang danh sách bài giải: `?page={n}` hoặc `?trang={n}`.
* `GET https://hoidap247.com/search?keyword={query}`: Trang kết quả tìm kiếm câu hỏi theo từ khóa.

---

## 6. Bảng tra cứu Dữ liệu Hệ thống (Lookup Tables)

### 6.1. Bảng mã Lớp học (Grades)
* Cấp 1 (Tiểu học): `1`, `2`, `3`, `4`, `5`
* Cấp 2 (THCS): `6`, `7`, `8`, `9`
* Cấp 3 (THPT): `10`, `11`, `12`

### 6.2. Bảng mã Môn học (Subjects)
| Mã (`subject_id`) | Tên Môn Học | Ghi chú chương trình |
| :---: | :--- | :--- |
| `1` | Toán Học | Mọi khối lớp |
| `2` | Vật Lý | Lớp 6 - 12 (hoặc môn KHTN lớp 6-9) |
| `3` | Hóa Học | Lớp 8 - 12 (hoặc môn KHTN lớp 6-9) |
| `4` | Tiếng Anh | Mọi khối lớp |
| `5` | Ngữ Văn / Tiếng Việt | Mọi khối lớp |
| `6` | Sinh Học | Lớp 6 - 12 |
| `7` | Lịch Sử | Lớp 4 - 12 |
| `8` | Địa Lý | Lớp 4 - 12 |
| `9` | GDCD (Giáo dục công dân) | Lớp 6 - 12 |
| `10` | Tin Học | Lớp 3 - 12 |
| `11` | Công Nghệ | Lớp 6 - 12 |
| `12` | KHTN | Tích hợp Lý, Hóa, Sinh cấp 2 |
| `13` | Lịch Sử & Địa Lý | Tích hợp cấp 2 |
| `14` | Nhạc Họa / Âm Nhạc / Mỹ Thuật| Nghệ thuật |
| `15` | Môn khác | Đạo đức, Kỹ năng sống, v.v. |

---

## 7. Các Quy tắc Kỹ thuật & Anti-Abuse

1. **Bộ lọc Từ Cấm (Banned Words Filter):**
   * Hệ thống tự động quét các từ khóa trong danh sách `/system_config`.
   * Chặn hoàn toàn các liên kết ngoài thông qua biểu thức chính quy:
     * Chặn giao thức: `/(https?:\/\/[^\s]+)/gi`
     * Chặn tên miền: `.com`, `.vn`, `.net`, `.edu.vn`, v.v.
   * Để gửi nội dung an toàn mà không làm lỗi công thức toán hoặc thẻ code HTML, giải pháp chuẩn là chèn ký tự vô hình Zero-Width Space (`\u200B`) hoặc thay thế ký tự tương đồng (Homoglyphs) vào các từ nhạy cảm trước khi gửi.

2. **Định dạng Công thức Toán học:**
   * Sử dụng định dạng LaTeX chuẩn được bao bọc bởi:
     * Khối công thức riêng biệt: `$$...$$` hoặc `\[...\]`
     * Công thức cùng dòng (inline): `$...$` hoặc `\(...\)`
     * Thẻ chuẩn Hoidap247: `[tex]...[/tex]`

3. **Định dạng Mã Nguồn (Code Sample):**
   * TinyMCE trên Hoidap247 tích hợp plugin `codesample` của Prism.js.
   * Cấu trúc thẻ HTML hợp lệ bắt buộc là:
     ```html
     <pre class="language-{cpp|python|pascal|java|javascript|csharp|markup}"><code>MÃ_NGUỒN_ĐÃ_ESCAPE_HTML</code></pre>
     ```

4. **Giới hạn Tần suất (Rate Limiting & Cooldown):**
   * Hành động gửi Vote/Thank: Khuyến nghị giãn cách tối thiểu **1.2s - 2.5s** giữa các request liên tiếp để tránh bị hệ thống chặn IP tạm thời.
   * Hành động gửi bài giải: Cooldown tối thiểu giữa 2 lần trả lời liên tiếp là **20s** đối với tài khoản thường.
