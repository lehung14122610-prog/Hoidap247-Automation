# GeoLab Manual 2.1.0-test.2 trên Windows

Gói thử nội bộ cho việc tự dựng hình. Chỉ dùng dữ liệu giả. Bản nháp chạy trên máy. Gói không gồm phần mềm GeoGebra, tài khoản, khóa, máy chủ bán hàng hay chức năng đăng bài. **Chưa được phát hành hoặc bán.**

## Kiểm tra trước khi mở

1. Cần Node.js 24 LTS có trong PATH (tối thiểu 22.15) và Chrome cập nhật. Dùng tài khoản Windows thông thường, giữ nguyên bảo vệ của trình duyệt. Không cần npm install hay quyền quản trị để chạy gói.
2. Tải ZIP và lấy mã SHA-256 gồm 64 ký tự từ báo cáo bàn giao đáng tin cậy. Kiểm tra trước khi chạy bất kỳ tệp nào trong ZIP. Tệp *.sha256.txt đi kèm chỉ tiện đối chiếu. Checksum không phải chữ ký số.
3. Mở PowerShell trong thư mục chứa ZIP và chạy các lệnh dưới đây. Dùng một thư mục đích mới, không giải nén chồng bản cũ.

```powershell
$zip = '.\GeoLab-Manual-v2.1.0-test.2.zip'
$expected = (Read-Host 'Nhap SHA-256 tu bao cao ban giao').Trim()
if ($expected -notmatch '^[0-9a-fA-F]{64}$' -or (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash -ne $expected) { throw 'Sai SHA-256. Dung lai.' }
if (Test-Path -LiteralPath '.\GeoLab-test') { throw 'Da co thu muc GeoLab-test. Chon dich moi.' }
Expand-Archive -LiteralPath $zip -DestinationPath '.\GeoLab-test'
Set-Location '.\GeoLab-test\GeoLab-Manual-v2.1.0-test.2'
node --version
node .\launcher.mjs verify
if ($LASTEXITCODE -ne 0) { throw 'Khong chay goi nay.' }
```

Trong gói, CONTENTS.sha256 liệt kê các tệp còn lại. SBOM.cdx.json ghi thành phần, mã băm, chương trình cần cài riêng và nguồn thử tùy chọn. Không thêm tệp, sửa cấu hình hoặc lưu bản vẽ trong thư mục chương trình.

## Mở bản nháp ngoại tuyến

Chạy `node .\launcher.mjs start` hoặc mở `Start-GeoLab.cmd`. Giữ cửa sổ đó mở. Truy cập **http://127.0.0.1:4173/**. Máy chủ chỉ lắng nghe trên 127.0.0.1 ở cổng 4173 và 4174. Dừng bằng Ctrl+C. Không chuyển tiếp cổng ra mạng.

- Chọn nhóm hình và mẫu. Sửa JSON, kiểm tra hình nháp và thông báo lỗi. Chọn **Lưu JSON**, lưu ngoài thư mục chương trình. Dùng **Mở JSON** để kiểm tra lại.
- Chế độ mặc định không tải GeoGebra. Có thể làm việc với JSON. Xuất PNG và GGB bị khóa. Nút dựng sẽ giải thích cách thử applet.
- Để thử tiện ích, dùng hồ sơ Chrome sạch. Vào `chrome://extensions`, bật **Chế độ dành cho nhà phát triển** và chọn **Tải tiện ích đã giải nén**. Chọn đúng thư mục con **extension**. Ghim GeoLab và bấm nút dựng hình trong popup. Kiểm tra không có yêu cầu truy cập trang web. Nếu Chrome chặn khung, giữ bảo vệ, lưu JSON rồi mở bằng trang web cục bộ. Ghi lại phiên bản Chrome và lỗi. Kết quả web phải báo riêng với kết quả MV3.
- Nếu máy do tổ chức quản lý không cho nạp tiện ích thử, giữ nguyên chính sách. Dùng trang web cục bộ và ghi trạng thái MV3 bị chặn. Khi xong, gỡ tiện ích thử và dừng máy chủ.

## Chỉ khi được phép đánh giá GeoGebra

Dừng bản nháp. Chỉ dùng cho thử nghiệm phi thương mại đã được phép theo điều khoản hiện hành tại https://www.geogebra.org/license. Hỏi người phụ trách giấy phép trước khi bật nếu chưa rõ quyền. Lệnh này không cấp quyền phân phối.

```powershell
node .\launcher.mjs start --renderer geogebra-test
```

Tải lại trang, kiểm tra thông báo chế độ. Chọn mẫu và bấm **Dựng**. Khung thử cần mạng để tải trình chạy từ https://www.geogebra.org/apps/. Bên cung cấp có thể thấy thông tin truy cập mạng và mã của họ xử lý hình đã kiểm tra trong khung riêng. Không nhập nội dung riêng tư. Xem lại hình, nhãn, dấu và tỷ lệ. Chỉ đánh dấu đã kiểm tra khi hình đúng. Tải PNG và GGB, mở PNG trong trình xem ảnh và thử mở GGB trong môi trường GeoGebra được phép. Sau khi sửa JSON, nút tải phải khóa lại. Nếu tải applet thất bại, lưu JSON để thử sau.

## Lưu dữ liệu và quay lại bản cũ

Tạo một thư mục làm việc riêng bên ngoài chương trình. Ví dụ sau dùng đường dẫn tương đối từ thư mục chứa launcher. Lưu bản vẽ vào `..\bai-1.json` trước khi chạy. Chạy từng lệnh, chỉ tiếp tục khi mã thoát là 0. `check` kiểm tra cả phép dựng. `backup` và `restore` bảo toàn nguyên văn JSON đúng định dạng kể cả khi bài đang sửa.

```powershell
node .\launcher.mjs check ..\bai-1.json
node .\launcher.mjs backup ..\bai-1.json ..\sao-luu-01
node .\launcher.mjs restore ..\sao-luu-01 ..\khoi-phuc-01.json
node .\launcher.mjs check ..\khoi-phuc-01.json
Get-FileHash -Algorithm SHA256 -LiteralPath ..\bai-1.json,..\khoi-phuc-01.json
```

Hai mã băm phải trùng. Bản sao gồm drawing.json và backup.json, không mã hóa. Giữ trong thư mục cá nhân được bảo vệ. Không đổi nội dung hay thêm tệp. Công cụ chỉ tạo đích mới, từ chối ghi đè. Chỉ nhận JSON UTF-8 tối đa 40.000 ký tự. Sao lưu riêng PNG/GGB nếu cần. Gói không tự đồng bộ hay di chuyển dữ liệu.

Trước khi cập nhật, giữ ZIP cũ đã kiểm tra và sao lưu JSON. Dừng máy chủ, gỡ tiện ích thử và giải nén bản tiếp theo ở chỗ mới. Phục hồi sang một tệp mới, kiểm tra và mở trong trình soạn thảo. Nếu lỗi, dừng bản mới, mở lại bản cũ đã kiểm tra và nhập bản sao JSON tương thích. Không có thay đổi cơ sở dữ liệu hoặc tài khoản.

## Xử lý lỗi

- **Sai SHA-256 hoặc thiếu/thừa tệp** — dừng, lấy lại ZIP từ nguồn tin cậy và giải nén vào thư mục trống. Không tự cập nhật danh sách checksum.
- **Không tìm thấy Node** — kiểm tra `node --version` ở PowerShell mới và xác nhận Node.js từ nguồn được phê duyệt có trong PATH.
- **Chrome chặn khung cục bộ** — lưu JSON rồi thử mở bằng bản web ở 127.0.0.1. Nếu bản web cũng bị chặn, dừng thử xuất và báo mã lỗi cho người kiểm thử. Không thay đổi cờ bảo mật. Nếu gặp ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS, ghi riêng mã này trong biên bản.
- **Cổng bận** — đóng cửa sổ máy chủ thử cũ của chính bạn. Nếu chưa rõ tiến trình đang chạy, nhờ người quản trị kiểm tra. Không tắt bảo vệ hoặc dừng dịch vụ lạ.
- **BLOCKED hoặc mã 78** — đây là gói nội bộ. Môi trường production và mọi cấu hình thương mại đều bị chặn. Không sửa cờ để phát hành.
- **Tệp bị lỗi** — giữ bản gốc và kiểm tra UTF-8, phiên bản 1, khóa trùng, kiểu đối tượng và các điều kiện toán học. Dùng dữ liệu giả khi báo lỗi.

Cần kiểm chứng thêm bằng Windows và Chrome MV3 thực tế trước khi phê duyệt. Việc kiểm tra web trên máy thử không thay thế bước này.
