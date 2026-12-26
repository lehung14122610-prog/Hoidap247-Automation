# GeoLab v2 · Phiếu nghiệm thu ngày 27/12/2026

**GO cho thử nghiệm tích hợp nội bộ trên dữ liệu giả. NO-GO cho phát hành hoặc nhập vào nhánh chính.** Mã ứng viên [`78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88) trên `integration/geolab-release`. So với `610d0ad`, bộ thử đã tách đồng hồ mô phỏng, trình biên tập kiểm tra thêm định nghĩa GGB và máy chủ yêu cầu cờ xác minh email rõ ràng cho Super Admin. Chưa triển khai.

## Trạng thái

| Hạng mục | Kết quả của chính ứng viên |
| --- | --- |
| Mã nguồn | Đối chiếu nội dung 135 tệp dùng để thử GeoLab với GitHub. Các commit sau mã ứng viên chỉ bổ sung báo cáo và bằng chứng. |
| Node.js 24.24.0 | 276 đạt trong 277 ca. Một ca dừng vì máy thử không có `extension/popup.js`. Chạy riêng 276 ca còn lại đạt toàn bộ. Thử bổ sung xác nhận đúng hai liên kết HTML được thay, manifest giữ nguyên và ID sai bị chặn. Còn thiếu kiểm tra JS thanh bên trên checkout đầy đủ. |
| Schema | Cả 82 mẫu gốc và 12 bài mới đạt trên schema đầy đủ và rút gọn. 32 đầu vào viết tay được phân loại theo lỗi cú pháp, cấu trúc và ngữ nghĩa. Chưa đo mô hình AI thật. |
| Gói thử và Worker | `--geolab-only` tạo hai lần được 47 tệp giống nhau từng byte, trong đó 44 tệp thuộc editor. esbuild 0.25.5 sinh Worker thử 185.029 byte và giao diện 21.965 byte. workerd 2026-12-23 đạt 94 bản dựng, 32 đầu vào giả lập và các kiểm tra quyền, origin, hạn mức. [Nhật ký](integration/geolab/evidence/78e2589-checks.txt) |
| Ảnh và GGB | **94/94 bài** qua xuất PNG, GGB, mở lại và kiểm tra đối tượng trong GeoGebra Classic 5.4.936.0 thật. Không có lần chạy lại trên ứng viên. [Ma trận và log từng nhóm](TEST_MATRIX.md). |
| Cài đặt MV3 | [Chromium đầy đủ](integration/geolab/evidence/78e2589-checks.txt) không thể tạo socket AF_UNIX trong môi trường thử. Chưa xác nhận cài đặt và quyền mở iframe loopback trong MV3. |
| Phân quyền | [2/2 ca chính sách](integration/geolab/evidence/78e2589-roles.txt) đạt với danh tính giả. Chưa đăng nhập Firebase. |

## Đường đi đã xác minh

- Popup của gói riêng mở editor trên bản sao HTTP loopback. Chọn mẫu hoặc nhập JSON, dựng, duyệt rồi tải. GGB được mở bằng GeoGebra mới. Thay dữ liệu hoặc kích thước sẽ hủy duyệt.
- [Trang quản trị thử](integration/geolab/evidence/78e2589-extra.txt) dùng DOM tối thiểu và Worker đóng gói chạy trong Node. Không tự gửi khi mở. Sau khi kiểm tra, người dùng tải JSON, mở trong editor và duyệt. Hình vuông 900 × 600 xuất PNG/GGB và mở lại thành công, tính riêng ngoài 94 bài. `workerd test` chạy độc lập.
- [Thử lỗi](integration/geolab/evidence/78e2589-faults.txt) bao gồm tệp cũ có cùng giao điểm nhưng khác công thức, ảnh trắng, mất mạng, hết hạn, thông điệp sai và hủy tác vụ. Đợt đầu trên `610d0ad` từng quá hạn với mặt cầu. Ở `78e2589`, bài đó xuất trong 6,80 giây ở hồ sơ riêng, giữ thời hạn 120 giây. 12 ảnh ngoài mẫu giống từng điểm ảnh với lượt chạy sạch trước khi sửa.
- Bộ thử chỉ dùng dữ liệu giả và tài nguyên GeoGebra từ bộ đệm cục bộ. Không truy cập Hoidap247, không thực thi luồng tự động gửi bài, trả lời hay bỏ phiếu.

## Các điều kiện còn thiếu trước phát hành

1. **Tiện ích.** Chạy lại đủ 277 ca trên checkout đầy đủ. Dùng bản build riêng, nạp thật trên Chromium hỗ trợ MV3 với sandbox mặc định. Xác minh ID, popup, hai liên kết của thanh bên khi đóng gói đầy đủ, iframe cổng 4174, CSP, hủy duyệt, tải PNG/GGB và mở lại bằng applet mới. Xác nhận bản dựng sản xuất không đưa thư viện từ xa vào ngữ cảnh tiện ích.
2. **Máy chủ và quản trị.** Dựng gói sản xuất trong môi trường staging tách biệt, kiểm tra bundler truy cập được `geometry-lab-v2` từ gốc kho. Trang đầy đủ phải còn khối trước `geoConfigSaveStatus` với `geoSandboxRunBtn`, `geoSandboxLocalBtn`, `geoSandboxQuestionInput`, `geoSandboxPreviewImg`. Thử bằng tài khoản staging từ cấp người dùng đến quản trị. Khi chưa xác thực, bị cấm hoặc phiên bị thu hồi, không được tải dữ liệu vừa kiểm bằng phiên đó.
3. **Vận hành.** Kiểm tra HTTPS origin và giới hạn theo tài khoản. Mặc định 60 lượt trong cửa sổ 60 giây trên mỗi isolate sau xác thực. Nếu cần giới hạn trên toàn hệ thống, kiểm tra cấu hình của gateway. Không phát hành khi chưa xác nhận giấy phép GeoGebra, nguồn thư viện và chính sách mã từ xa.

## Cách thử không dùng môi trường thật

Tại thư mục gốc của phiên bản đã chọn, dùng Node.js 24. Bản nháp và kiểm tra tại editor chạy cục bộ. Khi dùng ngoài bộ thử, thao tác dựng cần tải applet từ máy chủ chính thức của GeoGebra. Chỉ định thư mục đầu ra mới, ngoài kho mã. Hai cổng loopback 4173 và 4174 cần trống.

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
