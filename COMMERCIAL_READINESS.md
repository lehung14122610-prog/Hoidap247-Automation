# GeoLab Manual · Quyết định thương mại

**GO cho kiểm thử nội bộ với dữ liệu giả. NO-GO cho phát hành, bán hoặc nhập vào main.** Ngày 28/12/2026 ICT. [Bàn giao đã đối chiếu](integration/geolab/evidence/round7-handoff.txt) · [Hướng dẫn Windows](integration/geolab/MANUAL_WINDOWS.md) · [Kiểm thử](TEST_MATRIX.md) · [Bảo mật](SECURITY_REVIEW.md).

## Bản thử độc lập

Gói `GeoLab-Manual-v2.1.0-test.2` được dựng từ [`06a5ac2`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/06a5ac2f3acdca61ae75ee47f9886b8061c30965). ZIP 979958 byte, 104 tệp. Bộ chạy GeoGebra, mã tự động hóa, đăng bài, thông tin tài khoản, khóa riêng, dịch vụ Worker và thư viện npm đều nằm ngoài gói. Tệp ZIP, checksum và SBOM được bàn giao riêng cho chủ kho. Không có bản phát hành GitHub.

```text
50e43e7b4e90d59f5ac5952ecfb03bea84bc6b5084e445a282507c206ab8ba2c  GeoLab-Manual-v2.1.0-test.2.zip
092e4500a8cf6df3340bb655a8b3ba14b7163b75a1525a63ad50c916a07af0d5  GeoLab-Manual-v2.1.0-test.2.cdx.json
```

Dùng Node.js 24 LTS. Từ thư mục gốc dự án, chọn thư mục đầu ra hoàn toàn mới ở ngoài kho.

```powershell
node integration/geolab/package.mjs build --profile internal-test --out ../manual-check
node integration/geolab/package.mjs verify --file ../manual-check/GeoLab-Manual-v2.1.0-test.2.zip --sha256 50e43e7b4e90d59f5ac5952ecfb03bea84bc6b5084e445a282507c206ab8ba2c
```

Trước khi chạy, dùng Get-FileHash với SHA-256 từ kênh bàn giao độc lập, giải nén vào chỗ mới, vào thư mục chứa launcher rồi chạy `node launcher.mjs verify` và `node launcher.mjs start`. Mở http://127.0.0.1:4173/ để soạn và lưu JSON. Chế độ nháp không kết nối GeoGebra, không xuất PNG/GGB. Hướng dẫn Windows mô tả sao lưu, phục hồi, dùng Chrome và cách thử applet khi đủ điều kiện. Checksum chỉ đối chiếu nội dung, chưa có chữ ký nhà phát hành.

## Cài đặt Worker để thử thủ công

**PASS trong fixture biệt lập.** [Bằng chứng và lần thử không tương thích](integration/geolab/evidence/round7-lock.txt). Wrangler 3.114.17 chỉ nạp được workerd 2025-07-18. Ứng dụng yêu cầu 2026-01-01. Nâng công cụ phát triển lên Wrangler 4.177.0, workerd 1.20261217.1 và esbuild 0.28.2. Server cần Node từ 22.19, khuyến nghị Node 24 LTS. Gói nháp độc lập vẫn dùng yêu cầu phiên bản trong hướng dẫn riêng. Dùng checkout kiểm thử mới để `npm ci` không thay thư mục phụ thuộc đang dùng.

```powershell
npm --prefix server ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm --prefix server run test:geolab:staging --ignore-scripts
```

Thêm `--offline` ở bước cài nếu cache npm đã có đủ gói cho kiến trúc hiện tại. Trình chạy chọn đúng tệp nhị phân theo nền tảng, kiểm tra lockfile và ngày tương thích, giới hạn biến môi trường truyền cho tiến trình con. Máy thử dùng 45 trong 101 mục phát triển của lockfile. Chỉ kiểm tra bảng ánh xạ trên Windows x64 và macOS. Chưa chạy hai hệ điều hành đó. Không dùng bundle fixture để triển khai. Không hạ ngày tương thích để chạy bản cũ.

**BLOCKED đối với ứng dụng đầy đủ.** Cần kiểm thử Wrangler 4 với cấu hình và dịch vụ thay thế cho mọi binding trên bản mã được cấp quyền. Chưa xác nhận di chuyển công cụ triển khai. Muốn quay lại, giữ nguyên nhánh thử và dùng checkout riêng tại `8b1e2b5` với bộ công cụ cũ đã phê duyệt. Bản cũ không có lockfile Worker, không dùng để kết luận có thể build lặp lại.

## Phụ thuộc và phạm vi cấp phép

[Nhật ký kiểm kê](integration/geolab/evidence/round7-supply.txt) · [Thông báo MIT nguyên gốc của prelude-ls](integration/geolab/prelude-ls.LICENSE.txt). GitHub ghi chủ kho là `lehung14122610-prog`, trạng thái công khai, không có mã SPDX áp dụng toàn kho. Tên chủ kho không chứng minh quyền đối với mọi tài sản. Hưng tự quyết định giấy phép cho mã riêng và xác nhận điều khoản bên thứ ba. Không thay đổi quyền xem kho. Nếu cần giữ mã thương mại riêng, cần xem xét khả năng truy cập mã và lịch sử hiện tại.

- **PASS cho kiểm kê**. 172 vị trí trong lockfile tiện ích và 101 của Worker. SBOM đầu vào build theo CycloneDX 1.5 có 273 thành phần thư viện và 377 liên kết. Bao gồm các gói tùy chọn theo nền tảng. Trên máy Linux, hai lượt cài riêng thu được 172 và 45 gói. SBOM của ZIP thủ công mô tả một tập tệp khác.
- **PASS cho nguồn của prelude-ls 1.1.2**. [Tarball chính thức](https://registry.npmjs.org/prelude-ls/-/prelude-ls-1.1.2.tgz) khớp SHA-512 của lockfile. Cả tarball và bản cài sạch có cùng metadata và thông báo MIT của George Zahariev. Metadata dùng trường cũ `licenses[0].type`. Giữ thông báo bản quyền và điều kiện MIT khi phân phối bản sao hoặc phần đáng kể của thư viện. Bản kiểm tra không phụ thuộc tag Git.
- **BLOCKED cho điều kiện phân phối**. `node integration/geolab/dependency-report.mjs --strict` trả 78 do thiếu giấy phép trong manifest tiện ích và thiếu trường `license` dạng mới trên một mục lock. Chứng cứ upstream được ghi riêng. Chưa sửa hai tệp của tiện ích. MIT trong manifest Worker không cấp quyền cho toàn hệ thống. Cần xem xét riêng các khai báo LGPL của thư viện nền tảng, các tài sản tĩnh, quyền phân phối mã, logo và GeoGebra. Chưa rà quét lỗ hổng bằng dịch vụ tư vấn bên ngoài.

Dùng checkout thử mới. Lệnh đầu chỉ cài để kiểm kê. Các lệnh còn lại không cần mạng và có thể dùng bản cài đã kiểm tra trước đó.

```powershell
npm --prefix extension ci --ignore-scripts --no-audit --no-fund
node integration/geolab/license-evidence.mjs extension
node integration/geolab/source-bom.mjs --out ../GeoLab-Build-Inputs.cdx.json
node integration/geolab/dependency-report.mjs --strict
```

Có thể truyền đường dẫn tarball đã lấy từ npm sau tham số `extension` để đối chiếu thêm SHA-256 và SHA-512. Mã SHA-256 của SBOM build được xác nhận là `db7760d5505bcecad53edbdee0b00c646dcdbdd09a8cbd70cf154eedd3e5590b`. Phải tạo lại khi thay đổi lockfile.

## Các điều kiện nghiệm thu ở [`10f38fe`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/10f38fe6d63f6a43e6642802a23ec00b891c7002)

[Nhật ký kiểm thử](integration/geolab/evidence/round7-final.txt) · [Hướng dẫn staging](integration/geolab/STAGING.md). Đã dựng và kiểm tra lại ZIP từ mã ứng viên. Bộ bàn giao ban đầu vẫn trùng từng byte, không cần đổi gói. Bản vá phiên chỉ nằm ở trang quản trị của dự án. Gói nháp độc lập không chứa trang quản trị.

| Hạng mục | Trạng thái | Bằng chứng hoặc việc còn thiếu |
| --- | --- | --- |
| ZIP nội bộ | PASS | Ba lần build giống nhau. 59 tệp đầu vào đổi sang CRLF ở đường dẫn tiếng Việt vẫn cho cùng ZIP trên Linux. Đã tải lại ba tệp từ Library, so từng byte. |
| SBOM | PASS | 102 tệp nội dung, hai chương trình cài riêng và một dịch vụ tùy chọn. Đúng schema CycloneDX 1.5, bảng hash và đồ thị tham chiếu. |
| Dựng hình cục bộ | PASS | Thử bản web trực tiếp từ ZIP, bốn nhóm hình và prompt, giữ bản nháp khi UTF-8 lỗi, mở lại 100 điều kiện, phục hồi đúng byte, khóa xuất khi khung lỗi. |
| Schema và Worker giả | PASS | 102 mẫu, 32 đầu vào tự soạn, kiểm tra vai trò, giới hạn, origin và timeout. Chưa đánh giá mô hình AI thật. |
| Bộ Node | BLOCKED | 328/329 đạt, 0 bỏ qua. Ca còn lại thiếu `extension/popup.js` ở checkout được cấp quyền. Không bỏ qua hoặc sửa điều kiện kiểm tra. |
| Windows, Chrome MV3 | BLOCKED | Linux headless chỉ thử HTTP. Trình duyệt chặn khung từ tài liệu popup giả qua chính sách mạng cục bộ. Lần thử Chromium đầy đủ trước đây dừng ở AF_UNIX. Cần máy Windows và hồ sơ Chrome sạch. |
| Xuất và mở lại thực tế | BLOCKED | 102/102 PNG và GGB là bằng chứng của `382ebfa`. Cần chạy lại trên bản sắp phân phối sau khi xác nhận nguồn và quyền GeoGebra. |
| Phiên quản trị và Firestore Emulator | PASS | 6/6 ca qua emulator, không ghi chéo, kiểm tra khóa và phục hồi. UI loại dữ liệu của phiên cũ, kể cả bản chưa gửi. Nên lưu riêng trước khi xác thực lại vì thông báo lặp cũng xóa bản nhập. |
| Kiểm tra metadata nghiêm | BLOCKED | Mã 78. Chủ kho quyết định điều khoản tiện ích, phê duyệt cách ghi nhận metadata cũ và xem xét thông báo bản quyền. |
| Xác thực và quyền theo gói | BLOCKED | Chưa có nghiệm thu Firebase Auth, IAM, quy tắc thật, thu hồi liên vùng, thanh toán hoặc cấp quyền theo sản phẩm. |
| Sở hữu và phân phối | BLOCKED | Hưng xác nhận điều khoản đối với mã, thương hiệu, tài sản và nguồn GeoGebra. Chưa xác minh được giấy phép thương mại. |
| Toàn bộ ứng dụng | BLOCKED | Chưa kiểm thử đầy đủ bản build phân phối, quy trình ký, kiểm duyệt cửa hàng, khôi phục dữ liệu tài khoản hay staging với đầy đủ phụ thuộc. |

## Cấu hình và hoàn tác

`integration/geolab/manual-policy.json` cố định profile nội bộ. Chế độ production, URL chưa duyệt và cờ cấp phép tự sửa đều bị từ chối. Thử nghiệm có mạng chỉ thực hiện rõ ràng bằng `node launcher.mjs start --renderer geogebra-test` khi có quyền phù hợp. Cần chọn và kiểm chứng nguồn, giấy phép, phạm vi người dùng, quyền riêng tư, phiên bản và quy trình kiểm tra tính toàn vẹn trước khi xây dựng luồng thương mại. Không gửi khóa hay nội dung riêng tư vào bài thử.

Không di chuyển cơ sở dữ liệu. Sao lưu JSON ra ngoài gói, giữ ZIP cũ đã đối chiếu. Dừng máy chủ, gỡ tiện ích thử rồi giải nén bản mới ở nơi riêng. Mở bản phục hồi mới và so mã băm. Nếu có lỗi, dừng bản mới và quay về ZIP đã kiểm tra. Không đưa fixture có vai trò giả vào máy chủ hoạt động.
