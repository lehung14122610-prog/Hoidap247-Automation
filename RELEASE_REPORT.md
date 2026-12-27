# GeoLab v2 · Phiếu nghiệm thu ngày 28/12/2026 ICT

**GO cho kiểm thử nội bộ với dữ liệu giả. NO-GO cho bán, phát hành hoặc nhập vào main.** Ứng viên [`10f38fe`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/10f38fe6d63f6a43e6642802a23ec00b891c7002) trên `integration/geolab-release`. [Nhật ký kiểm thử](integration/geolab/evidence/round7-final.txt) · [Ma trận](TEST_MATRIX.md) · [Cổng thương mại](COMMERCIAL_READINESS.md) · [Dùng ZIP trên Windows](integration/geolab/MANUAL_WINDOWS.md) · [Hướng dẫn staging](integration/geolab/STAGING.md).

## Bàn giao và thay đổi

- Bộ `GeoLab-Manual-v2.1.0-test.2.zip` gồm 104 tệp, 979958 byte. SHA-256 `50e43e7b4e90d59f5ac5952ecfb03bea84bc6b5084e445a282507c206ab8ba2c`. Đã kiểm tra nội dung với bản đã giao, checksum và SBOM. Sau khi kiểm tra SHA-256 bên ngoài và giải nén, dùng Node 24 chạy `node launcher.mjs verify`, rồi `node launcher.mjs start`. Mở http://127.0.0.1:4173/ để soạn JSON. Chế độ mặc định không nạp applet và khóa xuất PNG/GGB.
- Worker đã khóa công cụ phát triển và có trình thử riêng. Wrangler 4.177.0 thay bản 3 thiếu hỗ trợ ngày tương thích. Hạn mức, origin, vai trò và 102 hình cùng 32 ca giả đạt trong workerd. SBOM build ghi cả phụ thuộc cho các nền tảng khác.
- Đã sửa trường hợp phiên quản trị mới đọc được bản nháp chưa gửi của phiên trước. Lưu riêng dữ liệu trước khi đăng nhập lại. Kiểm tra UI dùng HTTP và dịch vụ thay thế. 6/6 ca với Firestore Emulator thành công.

## Còn phải nghiệm thu

1. Đủ quyền với mã nguồn để chạy lại bộ Node 328/329, ca còn lại thiếu `extension/popup.js`. Thử ứng dụng đầy đủ trên staging biệt lập với Wrangler 4, Firebase Auth, luật và quyền thật của staging, thu hồi và giới hạn nhiều vùng.
2. Kiểm tra Chrome MV3 trên Windows sạch. Khung popup HTTP thử bị chặn truy cập mạng cục bộ. Chưa thử applet thật ở mã này. Kết quả 102/102 xuất và mở lại trước đây chỉ thuộc `382ebfa`.
3. Chủ kho xác nhận điều khoản mã tiện ích, nguồn GeoGebra, các tài sản khác và phạm vi phân phối. Dù có bằng chứng MIT của prelude-ls 1.1.2, chế độ kiểm tra nghiêm vẫn trả 78. Cần đánh giá phụ thuộc, quyền theo gói, sao lưu, ký và phân phối trước khi bán.

Không triển khai hay thay đổi dữ liệu. Giữ bản JSON và ZIP đã kiểm tra ở nơi riêng. Nếu công cụ mới có lỗi, dùng checkout riêng tại `8b1e2b5` để đối chiếu bộ cũ hoặc `06a5ac2` cho toàn bộ mốc trước đợt này. Không dùng phiên quản trị cũ trên máy chia sẻ vì lỗi lưu bản nháp. Không hạ ngày tương thích hay đưa cấu hình fixture lên dịch vụ thật.

## Hồ sơ cũ ngày 27/12/2026

**GO cho kiểm thử nội bộ với dữ liệu giả. NO-GO cho phát hành hoặc nhập vào nhánh chính.** Mã ứng viên [`382ebfad06588b77adcb7fcac613a2ba93066273`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/382ebfad06588b77adcb7fcac613a2ba93066273) trên nhánh `integration/geolab-release`. Chưa triển khai. [Ma trận và nhật ký](TEST_MATRIX.md) · [Rà soát bảo mật](SECURITY_REVIEW.md) · [Bàn giao](CHECKPOINT.md).

## Những thay đổi cần kiểm tra khi chuyển phiên bản

- Bộ dựng giữ nguyên hai đầu khoảng thập phân, phân biệt đường ngoài, tiếp xúc và hai giao điểm gần nhau trong giới hạn số thực. Nếu hai nghiệm gần hơn 2 px trên hình chiếu, editor cảnh báo ngay cả khi chỉ vẽ một nhánh. Chọn lại khung nhìn khi cần. Kiểm tra diện tích và thể tích dùng sai số tương đối trong cả mô hình và bước đọc lại số đo từ applet.
- Worker yêu cầu khoảng trắng đúng chuẩn JSON. Có thể dán văn bản định dạng vào editor để kiểm tra cục bộ trước. Nếu nội dung chưa gửi xong sau 10 giây, Worker trả 408. Giao diện quản trị giữ thời hạn 15 giây và cho phép thử lại. Các thao tác dựng hình, duyệt và xuất vẫn do người dùng thực hiện.

## Kết quả của ứng viên

| Hạng mục | Kết quả và giới hạn |
| --- | --- |
| Mã nguồn | 41 commit, 87 tệp khác `geometry-lab-v2` tại thời điểm chốt mã. Đã đối chiếu đúng Git blob của 138 tệp dùng để thử. Bản thử thiếu một số tệp của hệ thống đầy đủ. |
| Node.js 24.24.0 | **297/298**. Lượt đầy đủ trả mã 1. Thiếu `extension/popup.js` trong bản thử nên chưa thể xác nhận JS thanh bên đã bỏ lời gọi trình dựng cũ. Kiểm tra thay đúng hai liên kết HTML, giữ manifest và từ chối ID sai đã qua độc lập. Không bỏ qua ca bắt buộc. |
| JSON Schema và tính toán | 82 mẫu, 12 bài ngoài mẫu, 8 bài sát biên đều đạt schema đầy đủ và rút gọn. [Năm nhóm dữ liệu sinh](integration/geolab/stress.test.mjs) kiểm tra tính toán 2D/3D, miền hàm, dữ liệu đầu vào và thông điệp applet. 32 đầu vào viết tay được kiểm riêng. Chưa đo mô hình AI thật. |
| [Build và Worker](integration/geolab/evidence/382ebfa-checks.txt) | Hai lần tạo gói riêng cho 47 tệp giống từng byte. esbuild 0.25.5 tạo Worker thử 187.027 byte và giao diện 22.083 byte. workerd 2026-12-23 đạt 102 bản dựng, 32 đầu vào giả, kiểm tra HTTP, quyền, origin và hạn mức. |
| PNG và GGB | **102/102** bài đã xem trước, duyệt trong giao diện thử, xuất cả hai tệp và mở lại GGB bằng GeoGebra Classic 5.4.936.0 thật từ bộ đệm. Đã kiểm tra PNG bằng Pillow. Kết quả áp dụng cho bộ bài này. |
| Cài MV3 | [Chromium đầy đủ](integration/geolab/evidence/round5-entry.txt) dừng trước khi nạp tiện ích vì hệ điều hành từ chối tạo socket AF_UNIX. Không thay đổi biện pháp bảo vệ. Chưa kiểm tra quyền mở iframe loopback của tiện ích trong Chrome. |
| [Phân quyền](integration/geolab/evidence/382ebfa-auth.txt) | Đã thử cờ xác minh email, vai trò, tách hai hồ sơ giả và hết hạn cache trong một tiến trình. Hồ sơ cũ có thể còn hiệu lực gần 15 giây sau thay đổi. Chưa thử Firebase. |

## Đường đi đã xác minh

- Popup của gói riêng mở editor trên bản sao HTTP loopback. Người dùng phải bấm dựng và duyệt ảnh trước khi xuất. Thay dữ liệu hoặc kích thước hủy duyệt. 82 mẫu, [12 bài ngoài danh mục](integration/geolab/evidence/382ebfa-extra.txt) và [8 bài sát biên](integration/geolab/evidence/382ebfa-precision.txt) cùng chạy trên một mã. Các lần thử trước đó không cộng dồn. Cả 12 PNG ngoài danh mục khớp từng byte với ảnh từ `78e2589`.
- Trang quản trị thử dùng DOM tối thiểu và Worker đóng gói chạy trong Node, không tự gửi khi mở. Hình vuông 900 × 600 qua kiểm tra, tải JSON, mở trong editor, duyệt, xuất và mở lại, tính riêng ngoài 102 bài. Bài `workerd test` chạy độc lập.
- [Thử lỗi](integration/geolab/evidence/382ebfa-faults.txt) bao gồm tệp cũ có cùng giao điểm nhưng khác công thức, ảnh trắng, mất mạng, thiếu WebGL, hết hạn, thông điệp sai, mất phiên và hủy tác vụ. Việc duyệt trong bộ thử do Playwright thao tác trên dữ liệu giả. Cần kiểm tra bằng mắt với bài thực tế trước khi sử dụng.
- Không truy cập Hoidap247 hoặc kết nối với luồng tự động đăng, trả lời hay bỏ phiếu. Bộ thử không dùng thông tin đăng nhập, khóa dự án, tài khoản sản xuất hay mô hình AI.

## Các điều kiện còn thiếu trước phát hành

1. **Tiện ích.** Chạy lại đủ 298 ca trên checkout đầy đủ. Dùng bản build riêng, nạp thật trên Chromium hỗ trợ MV3 với sandbox mặc định. Xác minh ID, popup, hai liên kết của thanh bên khi đóng gói đầy đủ, iframe cổng 4174, CSP, hủy duyệt, tải PNG/GGB và mở lại bằng applet mới. Xác nhận bản dựng sản xuất không đưa thư viện từ xa vào ngữ cảnh tiện ích.
2. **Máy chủ và quản trị.** Dựng gói sản xuất trong môi trường staging tách biệt, kiểm tra bundler truy cập được `geometry-lab-v2` từ gốc kho. Trang đầy đủ phải còn khối trước `geoConfigSaveStatus` với `geoSandboxRunBtn`, `geoSandboxLocalBtn`, `geoSandboxQuestionInput`, `geoSandboxPreviewImg`. Thử bằng tài khoản staging từ cấp người dùng đến quản trị. Khi chưa xác thực, bị cấm hoặc phiên bị thu hồi, không được tải dữ liệu vừa kiểm bằng phiên đó.
3. **Vận hành.** Kiểm tra HTTPS origin và giới hạn theo tài khoản. Xác nhận khoảng trễ thu hồi quyền tối đa chấp nhận được so với cache hồ sơ 15 giây. Mặc định 60 lượt trong cửa sổ 60 giây trên mỗi isolate sau xác thực. Nếu cần giới hạn trên toàn hệ thống, kiểm tra cấu hình của gateway. Không phát hành khi chưa xác nhận giấy phép GeoGebra, nguồn thư viện và chính sách mã từ xa.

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

- Nếu đang dùng phiên bản trước `78e2589`, hãy kiểm tra trước khi nâng cấp Worker rằng tài khoản chủ sở hữu trên staging thực sự có `email_verified: true` hoặc `emailVerified: true` từ dịch vụ danh tính. Giá trị thiếu hoặc sai kiểu không còn cấp quyền Super Admin. Chuẩn bị cách khôi phục tài khoản được phê duyệt. Khi có lỗi, ưu tiên giữ bản vá phân quyền và hoàn tác riêng giao diện GeoLab.
- Hợp đồng JSON dựng hình giữ nguyên. Khi nâng cấp, cài cả editor và máy chủ applet từ cùng commit. JSON ngoài chuẩn trước đây có khoảng trắng không hợp lệ ở đầu hoặc cuối có thể cần lưu lại. Hai giao điểm gần tiếp xúc cần chọn nhánh rõ. Một khẳng định diện tích, thể tích hoặc tiếp tuyến trước đây được chấp nhận có thể bị từ chối sau khi tính lại. Không tự sửa kích thước để bỏ qua lỗi.
- Không đổi schema cơ sở dữ liệu. Giữ bản JSON gốc của người dùng. Trước khi thay giao diện, chụp lại cấu hình origin và phiên bản Worker, trang quản trị, tiện ích và máy chủ loopback đang hoạt động. Thử endpoint trước khi trỏ giao diện staging vào đó. Danh sách HTTPS `GEOLAB_ADMIN_ORIGINS` thay thế `WEB_ORIGINS` nếu được đặt. Kiểm tra riêng quyền contributor và hạn mức ở gateway.
- Để đối chiếu, mốc bàn giao trước đợt này là `1bcb6688ef6e197c7549de4d3f5c64a962486feb`, ứng viên mã cũ là `78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88`. Hai bản đó chưa đủ điều kiện phát hành. Khi cần quay lại, dừng thử nghiệm, gỡ gói riêng khỏi hồ sơ thử và dừng máy chủ cục bộ. Nếu đã thử trên staging, khôi phục giao diện và gói tiện ích trước, sau đó đưa Worker và cấu hình origin về phiên bản đã lưu qua quy trình phát hành được cấp phép. Không cần ghi đè lịch sử Git. Không xóa tệp của người dùng.
- Chỉ xem xét phát hành sau khi đủ bằng chứng trên trình duyệt MV3, build đầy đủ, trang quản trị thật trong staging, xác thực Firebase và [điều kiện cấp phép GeoGebra](https://www.geogebra.org/license). Không đóng gói lại thư viện hoặc bộ đệm. Chưa xác minh quyền phân phối hay quyền thương mại.
