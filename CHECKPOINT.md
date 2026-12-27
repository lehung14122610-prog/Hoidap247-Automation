# GeoLab v2 · Đợt 8 ngày 28/12/2026 ICT

[Phân quyền tài khoản tại `46069ef`](integration/geolab/evidence/round8-baseline.txt). 8/8 ca nền mới qua `worker.fetch` trong Node với danh tính và kho dữ liệu cục bộ. Đã kiểm tra mã sử dụng một lần, hai lệnh cấp đồng thời, thu hồi và phân biệt người trả phí với nhân viên. Chưa kết luận về hệ thống thanh toán hoặc phát hành. Kho thử chỉ chứa các mô-đun cần thiết. Không dùng dịch vụ thật.

# GeoLab v2 · Đợt 7 ngày 28/12/2026 ICT

## Kiểm tra applet trên `10f38fe` ngày 28/12/2026 ICT

**BLOCKED cho xuất và mở lại.** Bộ chạy chuẩn dừng trước khi xuất vì không có bộ đệm được phép dùng. Không tải runtime. Chưa có kết quả PNG/GGB mới. [Nhật ký, đối chiếu SHA và hai lệnh tiếp tục](integration/geolab/evidence/10f38fe-applet.txt). Cần bộ đệm đã duyệt có cả tệp loader và metadata. Chạy cả lượt chính và lượt `--precision` trong thư mục bằng chứng mới.

**PASS cho mất bộ đệm.** Qua popup và trình biên tập HTTP, 102/102 bài đến bước nạp thư viện đã bị chặn có chủ đích. Cả 102 giữ bản nháp, cho phép thử lại và khóa duyệt cùng hai nút tải. Chỉ kiểm tra tình huống lỗi. Không thay đổi mã chức năng.

**Bàn giao mã [`10f38fe`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/10f38fe6d63f6a43e6642802a23ec00b891c7002) · Chỉ thử nội bộ với dữ liệu giả.** [Nhật ký kiểm thử](integration/geolab/evidence/round7-final.txt) · [Phiếu nghiệm thu](RELEASE_REPORT.md) · [Hướng dẫn staging](integration/geolab/STAGING.md). Đối chiếu 167 tệp được cấp quyền với Git trước và sau kiểm thử. Dựng lại ZIP thủ công, checksum, SBOM và kiểm tra từng byte với bộ đã bàn giao. Không kèm runtime GeoGebra.

- **PASS** cho 102 bản vẽ và 32 đầu vào giả qua schema và Worker, kiểm tra phiên quản trị qua HTTP, 6/6 trên Firestore Emulator và tái tạo lockfile ngoại tuyến từ cache cố định.
- **BLOCKED** cho Node 328/329 vì thiếu `extension/popup.js`, kiểm tra license nghiêm trả 78. Windows, MV3 thật, Firebase Auth, ứng dụng đầy đủ và quyền phân phối vẫn chờ xác nhận. 102 lượt xuất và mở lại trong applet thuộc `382ebfa`.
- **Bước tiếp theo**. Chạy lại trên checkout đầy đủ được phép, ưu tiên hồi quy popup, Chrome sạch và staging với danh tính giả. Kiểm tra Wrangler 4 với các binding thử. Chỉ chạy nghiệm thu GeoGebra khi có quyền với nguồn đã chọn. Lưu riêng bản nháp trước khi đổi phiên. Không có migration hoặc triển khai.

### Bằng chứng theo mốc

[Worker staging đã được khóa phiên bản](integration/geolab/evidence/round7-lock.txt). Đã tái hiện lỗi trên Wrangler 3, xác nhận hai lượt npm ci ngoại tuyến và chạy Worker thành công bằng Wrangler 4.177.0, esbuild 0.28.2, workerd 1.20261217.1, Node 24.24.0. Không đổi ngày tương thích hay triển khai. Cần xác nhận công cụ mới trên ứng dụng đầy đủ trước khi nhập nhánh.

[Firestore Emulator](integration/geolab/evidence/round7-firestore.txt) chạy hai lượt độc lập, mỗi lượt đạt 6/6 ca danh tính và cache. Đã xác minh profile qua emulator, không dùng khóa hoặc tài khoản thật. Chưa chạy Firebase Auth, IAM, luật thật. [Quy trình Windows, Chromium và staging](integration/geolab/STAGING.md).

[Tách dữ liệu giữa phiên](integration/geolab/evidence/round7-session.txt). Đã tái hiện và sửa bản nháp chưa gửi còn trong giao diện sau khi đăng nhập lại trên cùng bridge. Khi trang báo xác thực lại hoặc máy chủ trả 401/403, bản nhập quản trị trở về mẫu công khai. Lỗi mạng và 429 giữ nguyên bản nhập. 15/15 ca Worker và thử qua giao diện giả đạt. Cần kiểm tra hợp đồng sự kiện với ứng dụng quản trị thật ở staging.

[Kiểm kê build](integration/geolab/evidence/round7-supply.txt) bao gồm 273 vị trí dependency, 377 liên kết và bằng chứng MIT cho đúng `prelude-ls@1.1.2`. Cổng nghiêm vẫn trả 78. GitHub đang để kho công khai. Không thay đổi quyền, không gắn giấy phép thay chủ kho.

Đã khôi phục bàn giao tại [`06a5ac2`](integration/geolab/evidence/round7-handoff.txt). Cả ZIP, checksum và SBOM đều có trong Library và trùng từng byte khi tải lại. Không tải lên bản trùng. [Quyết định và hướng dẫn kiểm tra](COMMERCIAL_READINESS.md). Giữ NO-GO thương mại.

## GeoLab v2 · Đợt 6 ngày 27/12/2026

**Gói thử hiện tại [GeoLab-Manual-v2.1.0-test.2](integration/geolab/evidence/round6-zip-smoke.txt)**. ZIP 979958 byte, SHA-256 `50e43e7b4e90d59f5ac5952ecfb03bea84bc6b5084e445a282507c206ab8ba2c`. 7/7 CLI, hai lần build giống từng byte, Chromium qua bản web thật ở loopback kiểm tra cả bốn nhóm, bản sao, tệp hỏng và lỗi mạng. Popup HTTP mở được editor, trình duyệt từ chối khung từ popup giả lập. Đã thử hướng dẫn phục hồi. Giữ BLOCKED cho khung đó và chưa xác nhận MV3, Windows, Firebase hoặc phát hành.

[Máy chủ và phiên quản trị giả](integration/geolab/evidence/round6-staff.txt) đã tái hiện và sửa lỗi kết quả của phiên trước bật lại nút tải. 7/7 chính sách HTTP đạt. Cần đối chiếu tín hiệu đăng xuất với ứng dụng thực và xác minh Firebase, quyền theo gói trả phí và hạn mức dùng chung.

[Kiểm kê thành phần](integration/geolab/evidence/round6-supply.txt) xác minh ZIP và SBOM CycloneDX 1.5 bằng schema công khai đã ghim. Cổng phụ thuộc toàn dự án trả mã 78. Thiếu khai báo giấy phép extension và một thư viện chuyển tiếp, Worker chưa có lockfile. Không đóng gói các thành phần này trong ZIP.

[Bộ nhớ đệm phân quyền dùng chung](integration/geolab/evidence/round6-auth.txt) đã sửa hai ca đọc muộn làm sống lại quyền cũ. 15/15 ca Worker, quyền và giới hạn đạt trên hồ sơ giả. Yêu cầu bị thu hồi trong lúc đọc trả 503, lần tiếp theo 403. TTL thông thường 15 giây vẫn còn nếu không có thông báo thu hồi. Cần thử hồi quy các luồng xác thực khác trước khi áp dụng thay đổi chung.

Khởi đầu ở `82f13f7`. `main` đã ở `ae07855` trước đợt này, hơn một commit và không lệch nội dung. Chỉ ghi vào `integration/geolab-release`. [Mở lại JSON dài](integration/geolab/evidence/round6-document.txt) đã qua, 300/301 Node và workerd qua 102 hồ sơ hình + 32 đầu vào giả. Thiếu tệp `popup.js` trong bản thử. Chưa xác nhận phát hành, chưa triển khai.

[Kênh nháp](integration/geolab/evidence/round6-channel.txt) từ chối tài nguyên applet và kết nối ngoài. Đã thử chế độ nháp và chế độ đánh giá tách biệt trên loopback. Gói thử lấy một liên kết cố định riêng. Chỉ mở trình biên tập và không kế thừa mã popup khác. 303/304 ca Node đạt.

[Gói mốc cũ GeoLab-Manual-v2.1.0-test.1](integration/geolab/evidence/round6-kit.txt) tạo lại giống từng byte ở hai đích, chứa 104 tệp. SHA-256 ZIP `88f7b1157bd1d7c4b8eff7aa0e4f15d3013b4ce122df4fb5b4a6968ad9177ff7`. [Hướng dẫn dùng thử trên Windows](integration/geolab/MANUAL_WINDOWS.md). 7/7 kiểm thử CLI đạt trên Linux. Mặc định ngoại tuyến. Chặn profile thương mại. Chưa xác nhận Chrome MV3, Windows hoặc giấy phép.

## Bàn giao đợt trước

**GO kiểm thử nội bộ trên dữ liệu giả. NO-GO phát hành hoặc nhập vào nhánh chính.** [Ứng viên `382ebfa`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/382ebfad06588b77adcb7fcac613a2ba93066273) · [Báo cáo](RELEASE_REPORT.md) · [Ma trận kiểm thử](TEST_MATRIX.md) · [Bảo mật](SECURITY_REVIEW.md).

## Kết quả đợt 5

Mã ứng viên `382ebfad06588b77adcb7fcac613a2ba93066273`. [Node, schema, build, workerd](integration/geolab/evidence/382ebfa-checks.txt) và [kiểm tra quyền cục bộ](integration/geolab/evidence/382ebfa-auth.txt). 297/298 ca Node đạt, kiểm tra được 138 tệp đúng SHA. Đã xuất và mở lại đủ 82 mẫu gốc trên cùng mã, gồm [15 cơ bản](integration/geolab/evidence/382ebfa-basic.txt), [18 nâng cao](integration/geolab/evidence/382ebfa-advanced.txt), [24 đồ thị](integration/geolab/evidence/382ebfa-graph.txt) và [25 không gian](integration/geolab/evidence/382ebfa-space.txt). Đã hoàn tất cả [12 bài ngoài mẫu và hình vuông quản trị](integration/geolab/evidence/382ebfa-extra.txt), [8 bài sát biên](integration/geolab/evidence/382ebfa-precision.txt) và [thử lỗi](integration/geolab/evidence/382ebfa-faults.txt). **102/102 bài** xuất qua các nút PNG/GGB của editor và mở lại GGB bằng applet mới cho từng nhóm. Hình vuông từ trang quản trị tính riêng. Cả hai lệnh trình duyệt trả mã 0 trên mã ứng viên. 138 tệp nguồn và kiểm thử khớp GitHub trước và sau lượt chạy. Chỉ thay nhật ký và báo cáo sau khi chốt mã.

Mốc gốc `1bcb668`. [Nhật ký kiểm tra thanh bên](integration/geolab/evidence/round5-entry.txt). Đã tách ca kiểm hai liên kết HTML và manifest khỏi ca kiểm mã JS cũ. Ca đóng gói đã đạt. Vẫn thiếu `extension/popup.js` trong bản thử được phép, nên lượt đầy đủ còn 1 lỗi ENOENT. Chromium đầy đủ có sandbox tiếp tục dừng khi tạo socket AF_UNIX. Duy trì **NO-GO phát hành**.

### Việc cần môi trường khác

1. Chạy cả 298 ca Node trong checkout đầy đủ được cấp quyền. Nạp gói `--geolab-only` trong hồ sơ Chromium sạch có sandbox. Thử popup, editor, iframe, duyệt, tải và mở lại. HTTP loopback không xác nhận các bước của Chrome.
2. Kiểm tra bản dựng đầy đủ và quyền trên staging được phê duyệt. Thử thu hồi phiên, khóa tài khoản, đổi vai trò, CORS và hạn mức giữa nhiều Worker. Bộ đệm hồ sơ trong một tiến trình tồn tại 15 giây. Đợt này chỉ dùng danh tính giả và gói thử không có kết nối dịch vụ.
3. Xác nhận điều kiện sử dụng GeoGebra và chính sách MV3 trước khi phân phối. Không dùng gói Worker có dịch vụ giả cho triển khai. Xem [hướng dẫn thử và hoàn tác](RELEASE_REPORT.md).

## Các mốc trong đợt 5

### Mốc số học

Đã sửa lấy mẫu đầu mút thập phân, số giao điểm sát tiếp tuyến và kiểm tra diện tích, thể tích nhỏ. [Nhật ký và ca hồi quy](integration/geolab/evidence/round5-precision.txt). 10/10 ca số học qua, toàn bộ Node đạt 287/288, còn ca thiếu `popup.js`. [Đã kiểm tra qua applet](integration/geolab/evidence/round5-boundary.txt) trên `942c2b6` cho 8 bài riêng. Mỗi bài xuất PNG/GGB và mở lại GGB, có kiểm tra tọa độ độc lập. [Editor cảnh báo](integration/geolab/evidence/round5-visibility.txt) khi hai nghiệm cách nhau dưới 2 px trên hình chiếu, kể cả chỉ vẽ một nhánh. Đã xuất và mở lại 8/8 bài sau thay đổi.

### Mốc tiếp nhận dữ liệu

[Worker, giao diện và giới hạn](integration/geolab/evidence/round5-http.txt). Giới hạn tổng 10 giây khi đọc nội dung, trả 408 cho lượt chưa xong, hủy luồng lỗi không chờ hạ tầng dọn xong. Kiểm tra khoảng trắng JSON ở hai đầu. Đã thử workerd tách dịch vụ ngoài với 102 bài và 32 đầu vào tổng hợp. Node 291/292, vẫn thiếu một tệp trong bản thử.

### Mốc kiểm tra số đo trả về

[Ca mô phỏng, dữ liệu sinh và applet thật](integration/geolab/evidence/round5-stress.txt). Thể tích 10⁻⁹ không còn chấp nhận kết quả 0 từ API. Khi mở lại tệp lập phương trong 8 bài riêng, applet đọc đúng diện tích đáy và thể tích. Năm nhóm kiểm thử sinh dữ liệu đều đạt.

## Kết quả lịch sử trước đợt 5

[Ứng viên `78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88) trên `integration/geolab-release` của `lehung14122610-prog/Hoidap247-Automation`. 29 commit và 62 tệp thay đổi so với `geometry-lab-v2` tại thời điểm chốt mã. Các commit bằng chứng và tài liệu sau đó không thay đổi chương trình.

**GO thử tích hợp nội bộ bằng dữ liệu giả. NO-GO phát hành.** [Phiếu nghiệm thu](RELEASE_REPORT.md) · [Ma trận](TEST_MATRIX.md) · [Bảo mật](SECURITY_REVIEW.md) · [Cách mở](#thử-nhanh-trong-hồ-sơ-riêng).

| Mốc | Phạm vi |
| --- | --- |
| `e361577` | Tách các hồ sơ Chromium để mô phỏng đồng hồ không ảnh hưởng các bài WebGL. Giữ giới hạn 120 giây. |
| `59ac770` | Kiểm tra định nghĩa vừa xuất với GeoGebra đang mở. Tệp cũ có cùng tọa độ nhưng khác biểu thức không được tải. Khi chỉ GGB bị lỗi vẫn có thể duyệt PNG hợp lệ. |
| `78e2589` | Yêu cầu cờ xác minh email đúng kiểu khi cấp Super Admin theo email. Cần thử trên staging trước khi nâng cấp Worker. [Hai kiểm thử quyền](integration/geolab/evidence/78e2589-roles.txt) |
| Kiểm tra độc lập | [Node, schema, build, workerd và trình duyệt](integration/geolab/evidence/78e2589-checks.txt). 276 ca đạt và 1 ca thiếu tệp `popup.js`. Chromium có sandbox dừng khi tạo socket AF_UNIX trước khi nạp tiện ích. |

**Kết quả đợt 4.** Đã duyệt và xuất 94 PNG, tải 94 GGB và mở lại 94 GGB bằng applet GeoGebra Classic 5.4.936.0 trong một lệnh tách sáu hồ sơ. [15 cơ bản](integration/geolab/evidence/78e2589-basic.txt), [18 nâng cao](integration/geolab/evidence/78e2589-advanced.txt), [24 đồ thị](integration/geolab/evidence/78e2589-graph.txt), [25 không gian](integration/geolab/evidence/78e2589-space.txt), [12 ngoài mẫu và một hình quản trị riêng](integration/geolab/evidence/78e2589-extra.txt). [Hồ sơ mô phỏng lỗi](integration/geolab/evidence/78e2589-faults.txt) chạy sau các bài thật. Không quá hạn ngoài dự kiến, không cần chạy lại trên mã ứng viên. Các tệp lịch sử `610d0ad` và `f05eacd` không được cộng vào số liệu của ứng viên.

## Mốc đầu đợt 4 · `610d0ad`

Nhánh `integration/geolab-release` trong `lehung14122610-prog/Hoidap247-Automation`. Mã nguồn kiểm tra [`610d0adaec6e886119ad0c2109f6a87b40e4d54e`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/610d0adaec6e886119ad0c2109f6a87b40e4d54e) gồm 21 commit và 51 tệp thay đổi so với `geometry-lab-v2`. [Phiếu nghiệm thu](RELEASE_REPORT.md) · [Ma trận](TEST_MATRIX.md) · [Bảo mật](SECURITY_REVIEW.md) · [Cách mở](#thử-nhanh-trong-hồ-sơ-riêng).

- [Kiểm tra ban đầu](integration/geolab/evidence/610d0ad-checks.txt) tại `baf24d6` ghi build riêng, hai schema, workerd cục bộ và 274 ca Node đạt. Một ca khác cần `extension/popup.js` bị thiếu trên máy thử.
- [Không gian](integration/geolab/evidence/610d0ad-space.txt) đã xuất 25 PNG, tải 25 GGB và mở lại đủ 25 GGB bằng GeoGebra Classic 5.4.936.0. Kiểm tra đối tượng, XYZ và khung 3D. Bài 13 đạt ở 1800 × 1200 trong lần chạy đầu của nhóm. Không gặp quá hạn.
- Đủ **94/94** bài trên `610d0ad` sau một lần chạy lại. [15 cơ bản](integration/geolab/evidence/610d0ad-basic.txt), [18 nâng cao](integration/geolab/evidence/610d0ad-advanced.txt), [24 đồ thị](integration/geolab/evidence/610d0ad-graph.txt), 25 không gian và [12 bài ngoài mẫu](integration/geolab/evidence/610d0ad-extra-clean.txt). Một hình vuông riêng từ quản trị cũng được duyệt, xuất và mở lại.
- [Lượt đầu](integration/geolab/evidence/610d0ad-extra-first.txt) dừng vì quá 120 giây ở bài 11 ngoài mẫu. [Đo thực tế](integration/geolab/evidence/610d0ad-environment.txt) cho thấy đồng hồ giả của Playwright còn ảnh hưởng cả tab mới. Chạy lại từ đầu trong hồ sơ sạch không bật mô phỏng thời gian, giữ nguyên giới hạn và kích thước. Hai bước đã được tách trong `e361577`.
- Chưa cho phép phát hành. Chromium đầy đủ dừng khi tạo socket trước lúc nạp MV3. Phiên bản này còn có thể chấp nhận GGB của đồ thị cũ có cùng tên và tọa độ điểm. Đã bổ sung đối chiếu định nghĩa trong `59ac770`.

## Đợt 3 ngày 26/12/2026

Nhánh `integration/geolab-release` của `lehung14122610-prog/Hoidap247-Automation`. Mã đầu đợt là `f05eacd7c7cc6ef0a14b1b23692945b9499b0740`, đi trước `geometry-lab-v2` 14 commit và thay đổi 43 tệp. Chưa triển khai. [Ma trận](TEST_MATRIX.md) · [Rà soát bảo mật](SECURITY_REVIEW.md) · [Thử nhanh](#thử-nhanh-trong-hồ-sơ-riêng).

| Mốc | Bằng chứng |
| --- | --- |
| `fd546d1d4e7045d988bf918b97c665d8f39189ef` | Chặn ảnh trắng cả 2D, đồ thị và 3D. Tách tình huống lỗi giao thức, CDN, WebGL và thời gian chờ. |
| `91e5f27ab23184826197be734d4c95ae4cd0dd7f` | Khóa tải khi hết phiên hoặc nhận bản tóm tắt sai cấu trúc. |
| `f05eacd7c7cc6ef0a14b1b23692945b9499b0740` | Kiểm tra thông điệp, kích cỡ, tham chiếu và thứ tự đối tượng trước khi tải GeoGebra. Khôi phục từ GitHub và khớp 131 tệp cần cho thử nghiệm. 267/267 ca Node đạt. |
| `27556474587c5f31e8a737bbb507cf18547abb6f` | Tách CORS của tuyến thủ công, 270/270 ca Node đạt. |
| `b7d6576e7ef5d06b928f3604bfb54b9fff89c0d8` | Giới hạn bộ biên dịch theo danh tính thật do Worker xác minh, 273/273 ca Node đạt trên danh tính giả. |
| `10722940a9c43c61b163abdbc00d93afce90435d` | Build staging tách riêng bằng esbuild. Đã chạy gói Worker qua workerd test 2026-12-23 với 94 hình, 32 đầu vào giả lập, quyền, nguồn và hạn mức. |
| `a3647bc6f0b30304373e5495e84436c832224b9c` | Chặn GGB có cùng tên điểm nhưng khác tọa độ. Tệp gốc của tam giác cao 4 không còn được nhận cho tam giác cao 9. |

**Mốc kiểm tra giữa đợt.** [Nhật ký f05eacd](integration/geolab/evidence/f05eacd.txt) ghi 94/94 bài riêng biệt và một hình vuông từ trang quản trị đã xuất PNG/GGB, mở lại GGB. Kết quả của mã đầu đợt ghép từ hai lượt cùng SHA. Lượt chạy liên tiếp dừng ở bài không gian 13 sau 120 giây. Thử lại đúng hình 1800 × 1200 ở hồ sơ mới mất 7,9 giây. Bộ 25 hình 3D chạy lại trọn vẹn và qua cả kiểm tra tọa độ. Chromium đầy đủ vẫn bị chặn khi khởi động. Cần chạy lại trên mã mới sau khi siết đối chiếu tọa độ.

Các phần dưới đây lưu số liệu ở từng mốc lịch sử.

## Đợt 2 ngày 26/12/2026


Nhánh thử nghiệm `integration/geolab-release`. Hướng dẫn chạy ở [phần thử nhanh](#thử-nhanh-trong-hồ-sơ-riêng) và [ma trận kiểm thử](TEST_MATRIX.md). Bản này chỉ thay đường dựng hình thủ công. Chưa triển khai, chưa nhập vào `main`.

## Tiến độ đợt 2

| Commit | Kết quả |
| --- | --- |
| `653e06a1909a2a75f78c684c0a65c27e7aaa742f` | Lưu kết quả kiểm thử đợt 1 sau khi so khớp 6 commit đầu với GitHub. |
| `01fb23224044ae6569a3310990f8e429308bf4ab` | Kiểm tra CRC, kích thước, cấu trúc PNG và tệp GGB gốc. Lỗi GGB vẫn cho duyệt PNG hợp lệ. |
| `33f6bbb52ac4a3b91386cbb9fbbfb401bdf6a5a2` | Sửa vị trí nhãn ở mép khung và số trên trục, thêm 12 bài ngoài danh mục, thử xuất và mở lại tệp thật. |
| `f96d2161f5f9e019b2661160c37e635a154a6815` | Kiểm tra 32 đầu vào viết tay qua trình biên tập, Worker và bộ kiểm JSON Schema độc lập. |

Đến mốc này, 263/263 kiểm thử Node đạt. Đã đối chiếu schema đầy đủ và rút gọn cho 82 mẫu gốc và 12 bài mới. Trên Chromium đầy đủ 156.0.8078.79, hệ điều hành từ chối tạo socket AF_UNIX khi khởi động hồ sơ mới (`process_singleton_posix.cc:297`, `Operation not permitted`). Chưa xác nhận cài đặt MV3 unpacked. Chromium Headless Shell chạy được các tệp đã đóng gói từ HTTP loopback.

Tiếp theo cần thử ảnh trống và mất mạng, kiểm tra chính sách tách nguồn và chạy lại toàn bộ bộ thử trong cùng một lần. Kết quả của đợt 1 bên dưới là mốc lịch sử.

## Mốc đợt 1


**Nhánh** `integration/geolab-release` trong `lehung14122610-prog/Hoidap247-Automation`. Điểm xuất phát là `geometry-lab-v2` tại `149fc17ccdf3dd8929039dd0e76defae12838c2b`. Khi tạo nhánh, bản gốc có 92 tệp GeoLab, 82 mẫu và 203 kiểm thử Node đạt. Không thấy commit mới của Antigravity trên hai nhánh gốc. `main` ở `61913837b426127a09ca913eac454a8332c9c7ec`.

Đã tích hợp **dựng hình thủ công** vào thanh bên và khung thử hình trong quản trị. Chưa triển khai. Giữ nguyên các luồng trả lời, đăng bài, OCR, định tuyến AI, bỏ phiếu, tác vụ nền và các API vẽ tự động cũ. Không cần truy cập trang Hoidap247 để thử GeoLab.

## Thử nhanh trong hồ sơ riêng

Tại gốc kho, dùng Node.js 24 và một thư mục đầu ra mới bên ngoài kho. Bản thử chỉ có popup và trình biên tập, dùng ID riêng. Không cần cài npm.

```sh
node extension/build.js --geolab-only ../geolab-manual
node geometry-lab-v2/serve.mjs
```

1. Ở `chrome://extensions`, bật Developer mode, chọn Load unpacked và chọn `../geolab-manual`. Mở biểu tượng thử nghiệm rồi chọn **GeoLab v2 · Dựng hình thủ công**. Có thể dùng riêng [bản web cục bộ](http://127.0.0.1:4173/).
2. Chọn mẫu hoặc **Mở JSON**. Bản nháp và kiểm tra dữ kiện chạy cục bộ. Chọn **Dựng bằng GeoGebra**, đối chiếu nhãn và các quan hệ, đánh dấu duyệt rồi tải PNG hoặc GGB. Sửa JSON, đổi khung hoặc độ phân giải sẽ hủy duyệt.
3. Bản đóng gói cần dịch vụ trên cổng 4173 và 4174 khi xuất. Chỉ dùng tiến trình do bạn khởi chạy. Nếu trình duyệt chặn iframe, lưu JSON rồi mở lại bằng bản web cục bộ. Giữ nguyên chính sách bảo mật của trình duyệt.
4. Trên trang quản trị đã đăng nhập, phần GeoLab có nút mở bản web. **Kiểm tra JSON** là thao tác riêng, gửi nguyên văn dữ liệu đến `POST /api/v2/admin/geometry/validate` qua cầu nối hiện có, yêu cầu quyền contributor trở lên. Khi hợp lệ, tải JSON rồi chọn **Mở JSON** trong GeoLab. Trang mở localhost không mang tham số, phiên đăng nhập hay nội dung đề.

## Các mốc đã đẩy

| Commit | Phạm vi |
| --- | --- |
| `4166a9f51eed2311998068ab68061e9ad25701b1` | Adapter dùng chung cho trình biên tập và Worker. Xác thực, giới hạn đầu vào và trả số liệu kiểm tra với `no-store`. |
| `567ccf8afc8fb5b7da63c4752447d8868cbe9e2a` | Tách nguồn applet, xác minh cửa sổ cha, giao thức và kênh riêng. Kiểm tra lệnh trước khi tải applet. |
| `9dc9b59b1cdc57403f42c44c61e730608c62671e` | Hai liên kết ở thanh bên, đóng gói editor vào bản build, đích `--geolab-only` và kiểm thử trình duyệt. |
| `0f7ac3d3b1455bfb1c83643ee6ab261fdff03f64` | Kiểm tra UTF-8, dữ liệu nhiều phần, giới hạn 40.000 ký tự và AST qua Worker. |
| `d0383a820278cce5a476516ddb5de6af7a7edbf4` | Thay sandbox quản trị sau xác thực, khóa tải khi sửa dữ liệu và thêm fixture trang quản trị. |
| `e9d79ac4f271b9f1787ca83d468f7d3095467600` | Hướng dẫn và điều kiện sử dụng GeoGebra. |

## Kết quả đã kiểm tra trong đợt 1

- **214/214 kiểm thử Node** gồm 203 ca gốc và 11 ca tích hợp. Đã gọi `worker.fetch` qua router thật với danh tính và dịch vụ ngoài giả lập. Kiểm tra quyền, JSON sai, khóa trùng, mâu thuẫn, AST quá sâu, biểu thức không được phép, lệnh giả và lỗi kích thước.
- **82/82 mẫu** hợp lệ với cả JSON Schema 2020-12 đầy đủ và schema rút gọn. Trình biên tập và Worker trả cùng kết quả cho các mẫu.
- **Build** bằng đúng lệnh `--geolab-only`. Hai liên kết trên bản sao thanh bên được kiểm tra khi đóng gói. Gói riêng không có quyền, tác vụ nền, content script hoặc mã GeoGebra. Không sửa manifest sản xuất.
- **Trình duyệt** dùng Chromium Headless Shell 156.0.8078.79, Python 3.12.16 và GeoGebra Classic 5.4.936.0 thật từ bộ đệm cục bộ. Đã đi từ liên kết popup qua chính các tệp đóng gói phục vụ trên HTTP loopback, kiểm tra giao diện ở 5 độ rộng, mất bộ kết xuất và hủy duyệt. Đã xuất PNG và GGB của 15 bài cơ bản, 18 bài nâng cao, 24 đồ thị, 25 hình 3D. Mở lại cả 82 GGB trong applet mới để kiểm tra đối tượng, tỉ lệ và tọa độ. Có thêm 47 phép thử giá trị và miền xác định, 21 phép thử miền tô và 18 phép thử đường tham số.
- **Trang quản trị** dùng DOM tối thiểu cùng `bootstrap.mjs`, `geo-labs.mjs`, `bridge.mjs` thật. Các mô-đun quản trị khác và danh tính được giả lập. Đã thử không tự gửi khi mở trang, dữ liệu sai, phản hồi đến muộn, tải và nhập đúng tệp JSON, duyệt, xuất hình vuông 900 × 600 và mở lại GGB. Không gọi AI hoặc dịch vụ thật. Bộ thử chặn tải ngoài, kể cả khi thiếu bộ đệm.

## Lặp lại kiểm thử

Chạy các lệnh ở gốc kho khi cổng 4173–4175 trống. Python cần `jsonschema`, Playwright và Pillow. Đặt `CHROMIUM` thành đường dẫn tệp thực thi cục bộ.

```sh
node --test geometry-lab-v2/tests/*.test.mjs server/test/geolab-manual.test.js integration/geolab/*.test.mjs
python3 geometry-lab-v2/tests/schema_check.py
python3 integration/geolab/browser_test.py --browser "$CHROMIUM" --mirror --site
```

Để chạy cả phần xuất và mở lại, thêm `--group all --cache "$GGB_CACHE"` vào lệnh cuối. Bộ đệm phải có sẵn hợp pháp. Mỗi URL tài nguyên chính thức ánh xạ tới tệp tên SHA-256 dạng hex của URL và tệp cùng tên thêm đuôi `.json` chứa `[url, headers]`. Không đóng gói hoặc phân phối thư viện, bộ đệm hay dữ liệu phiên. Bỏ `--mirror` để chạy phép thử MV3 unpacked với Chromium đầy đủ có hỗ trợ tiện ích.

## Giới hạn tại đợt 1

1. Chromium Headless Shell trả `ERR_ABORTED` khi mở URL `chrome-extension://`. Chưa xác minh MV3 unpacked, quyền truy cập mạng nội bộ trên Chrome đầy đủ hoặc toàn bộ thanh bên sản xuất. Thử lại bản riêng trong hồ sơ sạch, kiểm tra CSP và thao tác mở, duyệt, tải trước khi xem xét phát hành.
2. Chưa chạy bản quản trị đầy đủ, Firebase, Wrangler hay gói ZIP sản xuất. Xác minh trong staging được cấp phép rằng khối sandbox cũ vẫn nằm ngay trước `geoConfigSaveStatus` với bốn ID mà adapter kiểm tra. Khi bố cục không khớp, adapter giữ nguyên khu vực đó. Kiểm tra bundler Worker có truy cập được thư mục `geometry-lab-v2` ở gốc kho.
3. Máy chủ web mặc định chỉ phục vụ loopback. Bản nháp hoạt động ngoại tuyến. Khi triển khai sử dụng, thao tác dựng ảnh cần tải applet từ nguồn chính thức. Xem [hướng dẫn](geometry-lab-v2/README.md), [phạm vi](geometry-lab-v2/COVERAGE.md) và [giấy phép GeoGebra](https://www.geogebra.org/license). Giới hạn đợt này ở thử nghiệm giáo dục phi thương mại. Cần xác nhận quyền sử dụng trước khi tích hợp vào sản phẩm thương mại hoặc phân phối công khai.
