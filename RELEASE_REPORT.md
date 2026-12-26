# GeoLab v2 · Phiếu nghiệm thu ngày 27/12/2026

**GO cho thử nghiệm tích hợp nội bộ trên dữ liệu giả. NO-GO cho phát hành hoặc nhập vào nhánh chính.** Mã ứng viên [`78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88) trên `integration/geolab-release`. So với `610d0ad`, bộ thử đã tách đồng hồ mô phỏng, trình biên tập kiểm tra thêm định nghĩa GGB và máy chủ yêu cầu cờ xác minh email rõ ràng cho Super Admin. Chưa triển khai.

## Trạng thái

| Hạng mục | Kết quả của chính ứng viên |
| --- | --- |
| Mã nguồn | 135 blob phục vụ kiểm thử được so khớp GitHub. Đây là tập con phục vụ GeoLab. |
| Node.js 24.24.0 | 276 đạt trong 277 ca. Một ca dừng vì máy thử không có `extension/popup.js`. Chạy riêng 276 ca còn lại đạt toàn bộ. Thử bổ sung xác nhận đúng hai liên kết HTML được thay, manifest giữ nguyên và ID sai bị chặn. Còn thiếu kiểm tra JS thanh bên trên checkout đầy đủ. |
| Schema | Cả 82 mẫu gốc và 12 bài mới đạt trên schema đầy đủ và rút gọn. 32 đầu vào viết tay được phân loại theo lỗi cú pháp, cấu trúc và ngữ nghĩa. Chưa đo mô hình AI thật. |
| Gói thử và Worker | `--geolab-only` sinh popup, manifest MV3 và 44 tệp editor. esbuild 0.25.5 sinh Worker thử 185.029 byte và giao diện 21.965 byte. workerd 2026-12-23 đạt 94 bản dựng, 32 đầu vào giả lập và các kiểm tra quyền, origin, hạn mức. [Nhật ký](integration/geolab/evidence/78e2589-checks.txt) |
| Ảnh và GGB | Đang chạy lại trọn bộ trên ứng viên mới. [Kết quả 94/94 tại mốc trước](CHECKPOINT.md) chỉ dùng để so sánh. |
| Cài đặt MV3 | [Chromium đầy đủ](integration/geolab/evidence/78e2589-checks.txt) không thể tạo socket AF_UNIX trong môi trường thử. Chưa xác nhận cài đặt và quyền mở iframe loopback trong MV3. |
| Phân quyền | [2/2 ca chính sách](integration/geolab/evidence/78e2589-roles.txt) đạt với danh tính giả. Chưa đăng nhập Firebase. |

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

- Trước khi đổi Worker, kiểm tra tài khoản chủ sở hữu trên staging thực sự có `email_verified: true` hoặc `emailVerified: true` từ dịch vụ danh tính. Giá trị thiếu hoặc sai kiểu không còn cấp quyền Super Admin. Chuẩn bị cách khôi phục tài khoản được phê duyệt. Khi có lỗi, ưu tiên giữ bản vá phân quyền và hoàn tác riêng giao diện GeoLab.
- Không đổi schema cơ sở dữ liệu. Giữ bản JSON gốc của người dùng. Trước khi thay giao diện, chụp lại cấu hình origin và phiên bản Worker, trang quản trị, tiện ích và máy chủ loopback đang hoạt động. Thử endpoint trước khi trỏ giao diện staging vào đó. Danh sách HTTPS `GEOLAB_ADMIN_ORIGINS` thay thế `WEB_ORIGINS` nếu được đặt. Kiểm tra riêng quyền contributor và hạn mức ở gateway.
- Khi cần quay lại, dừng thử nghiệm, gỡ gói riêng khỏi hồ sơ thử và dừng máy chủ cục bộ. Nếu đã thử trên staging, khôi phục giao diện và gói tiện ích trước, sau đó đưa Worker và cấu hình origin về phiên bản đã lưu qua quy trình phát hành được cấp phép. Không cần ghi đè lịch sử Git. Không xóa tệp của người dùng.
- Chỉ xem xét phát hành sau khi đủ bằng chứng trên trình duyệt MV3, build đầy đủ, trang quản trị thật trong staging, xác thực Firebase và [điều kiện cấp phép GeoGebra](https://www.geogebra.org/license). Không đóng gói lại thư viện hoặc bộ đệm. Chưa xác minh quyền phân phối hay quyền thương mại.
