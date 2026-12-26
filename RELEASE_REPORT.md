# GeoLab v2 · Phiếu nghiệm thu ngày 27/12/2026

**Quyết định hiện tại** — Cho phép thử nội bộ luồng dựng hình thủ công trên dữ liệu giả. **NO-GO cho phát hành**. Chưa triển khai, chưa nhập vào `main`. Ứng viên [`610d0ad`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/610d0adaec6e886119ad0c2109f6a87b40e4d54e) trên nhánh `integration/geolab-release` đã có bước so khớp tọa độ điểm trong GGB. Các commit sau mốc này dùng để lưu bằng chứng.

## Trạng thái

| Hạng mục | Kết quả của chính ứng viên |
| --- | --- |
| Mã nguồn | 138 blob phục vụ kiểm thử được so khớp GitHub. Đây là tập con phục vụ GeoLab. |
| Node.js 24.24.0 | 274 đạt trong 275 ca. Một ca dừng vì máy thử không có `extension/popup.js`. Chạy riêng 274 ca còn lại đạt toàn bộ. Thử bổ sung xác nhận đúng hai liên kết HTML được thay, manifest giữ nguyên và ID sai bị chặn. Còn thiếu kiểm tra JS thanh bên trên checkout đầy đủ. |
| Schema | Cả 82 mẫu gốc và 12 bài mới đạt trên schema đầy đủ và rút gọn. 32 đầu vào viết tay được phân loại theo lỗi cú pháp, cấu trúc và ngữ nghĩa. Chưa đo mô hình AI thật. |
| Gói thử và Worker | `--geolab-only` sinh popup, manifest MV3 và 44 tệp editor. esbuild 0.25.5 sinh Worker thử 185.029 byte và giao diện 21.965 byte. workerd 2026-12-23 đạt 94 bản dựng, 32 đầu vào giả lập và các kiểm tra quyền, origin, hạn mức. [Nhật ký](integration/geolab/evidence/610d0ad-checks.txt) |
| Ảnh và GGB | 94/94 qua xuất PNG và GGB, mở lại đủ 94 GGB. Trang quản trị thử qua thêm 1 hình vuông riêng. [Bằng chứng và lần quá hạn](CHECKPOINT.md). Còn phải kiểm tra khi đổi biểu thức nhưng giữ các giao điểm. |
| Cài đặt MV3 | [Chromium đầy đủ](integration/geolab/evidence/610d0ad-environment.txt) không thể tạo socket AF_UNIX trong môi trường thử. Chưa xác nhận cài đặt và quyền mở iframe loopback trong MV3. |

## Cách thử không dùng môi trường thật

Tại thư mục gốc, dùng Node.js 24. Chỉ định thư mục đầu ra mới, ngoài kho mã. Hai cổng loopback 4173 và 4174 cần trống.

```sh
node extension/build.js --geolab-only ../geolab-manual
node geometry-lab-v2/serve.mjs
```

1. Dùng một hồ sơ Chromium sạch hỗ trợ MV3. Vào `chrome://extensions`, bật chế độ nhà phát triển và nạp thư mục `../geolab-manual`. Mở popup, bấm **Dựng hình thủ công**. Đối chiếu địa chỉ của editor với ID extension. Có thể mở riêng bản web tại <http://127.0.0.1:4173/> để kiểm tra máy chủ.
2. Chọn mẫu hoặc mở JSON thử. Dựng bằng GeoGebra, kiểm tra hình, duyệt rồi xuất PNG và GGB. Sửa dữ liệu hoặc kích thước phải khóa tải. Mở GGB bằng applet mới và đối chiếu điểm, trục, ký hiệu. Luôn giữ nguyên bảo vệ trình duyệt.
3. Xem [ma trận](TEST_MATRIX.md) để chạy bộ thử ngoại tuyến với bộ đệm GeoGebra được phép dùng. Lệnh `node integration/geolab/bundle-fixture.mjs "$ESBUILD" "$WORKERD"` chỉ tạo gói thử tạm, dùng danh tính giả và xóa sau khi chạy. **Không đưa gói này lên máy chủ.**
4. Khi có môi trường staging được phê duyệt, dựng trang quản trị và Worker từ nguồn đầy đủ, dùng tài khoản thử tách biệt. Kiểm tra thao tác bấm **Kiểm tra JSON**, trả tóm tắt qua `POST /api/v2/admin/geometry/validate` và tải JSON về để mở trong editor. Thử cả phiên mất quyền, hết hạn và bị thu hồi. Xem [điều kiện bảo mật](SECURITY_REVIEW.md).

## Chuyển phiên bản và hoàn tác

- Không đổi schema cơ sở dữ liệu. Giữ bản JSON gốc của người dùng. Trước khi thay giao diện, chụp lại cấu hình origin và phiên bản Worker, trang quản trị, tiện ích và máy chủ loopback đang hoạt động. Thử endpoint trước khi trỏ giao diện staging vào đó. Danh sách HTTPS `GEOLAB_ADMIN_ORIGINS` thay thế `WEB_ORIGINS` nếu được đặt. Kiểm tra riêng quyền contributor và hạn mức ở gateway.
- Khi cần quay lại, dừng thử nghiệm, gỡ gói riêng khỏi hồ sơ thử và dừng máy chủ cục bộ. Nếu đã thử trên staging, khôi phục giao diện và gói tiện ích trước, sau đó đưa Worker và cấu hình origin về phiên bản đã lưu qua quy trình phát hành được cấp phép. Không cần ghi đè lịch sử Git. Không xóa tệp của người dùng.
- Chỉ xem xét phát hành sau khi đủ bằng chứng trên trình duyệt MV3, build đầy đủ, trang quản trị thật trong staging, xác thực Firebase và [điều kiện cấp phép GeoGebra](https://www.geogebra.org/license). Không đóng gói lại thư viện hoặc bộ đệm. Chưa xác minh quyền phân phối hay quyền thương mại.
