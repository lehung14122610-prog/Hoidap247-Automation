# 📂 WEBSITE MANAGEMENT & SECURITY RULES (KHO QUẢN TRỊ)

Thư mục này chứa các tệp bảo mật, quy tắc Firestore / Storage. **KHÔNG** đưa thư mục này lên Netlify deploy.

---

## 📁 Cấu trúc thư mục:
- `firestore-rules.txt`: Quy tắc bảo mật Firestore (Zero-Trust). Dán vào Firebase Console -> Firestore Database -> tab Rules.
- `storage-rules.txt`: Quy tắc bảo mật Firebase Cloud Storage. Dán vào Firebase Console -> Storage -> tab Rules.

> **Lưu ý:** Các tệp nén `.zip` Extension đã được chuyển sang thư mục `Package/` ở gốc dự án. Thư mục này chỉ chứa rules bảo mật.

---

## 🚀 Hướng dẫn Deploy Website lên Netlify:
- Khi liên kết Netlify với repository hoặc kéo thả thư mục:
  - **Publish directory (Thư mục xuất bản):** `website/Deploys`
  - Thư mục `website/Deploys` chứa toàn bộ mã nguồn tĩnh sạch (HTML, CSS, JS, Icon, Images, Logo), không chứa tệp zip và không chứa file quy tắc bảo mật.
