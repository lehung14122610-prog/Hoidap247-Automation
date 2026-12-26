# GeoLab v2 · Ma trận kiểm thử

**Ngày 27/12/2026 (ICT)** · [Ứng viên 78e2589](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/78e258917cf6a6fc0dfbbbc42f446f6e1fbcfe88) · [Nghiệm thu](RELEASE_REPORT.md) · [Bảo mật](SECURITY_REVIEW.md). Mọi số liệu bên dưới áp dụng cho cùng mã ứng viên trừ mục lịch sử. Chỉ dùng định danh giả, loopback và bộ đệm thử nghiệm. Không đăng nhập dịch vụ thật, triển khai hay gọi nhà cung cấp AI.

## Kết quả chạy qua giao diện

Lệnh `--group all --site --extra --faults` mở các hồ sơ Chromium Headless Shell 156.0.8078.79 tách biệt. Mỗi hồ sơ nạp trang popup và editor từ gói `--geolab-only` qua HTTP loopback. Applet GeoGebra Classic 5.4.936.0 thật chạy trong iframe của máy chủ cục bộ. Các URL tài nguyên chỉ được đáp ứng từ bộ đệm. [Dấu kiểm bộ đệm](integration/geolab/evidence/610d0ad-environment.txt) giữ thông tin 15 tệp dùng cho cả hai lần chạy.

| Nhóm | PNG đã kiểm | GGB đã mở lại | Đối chiếu |
| --- | ---: | ---: | --- |
| [Cơ bản](integration/geolab/evidence/78e2589-basic.txt) | 15/15 | 15/15 | Các đối tượng xác định, hai trục cùng tỉ lệ |
| [Nâng cao](integration/geolab/evidence/78e2589-advanced.txt) | 18/18 | 18/18 | Bao gồm nhãn 3, 4, 5 cm và 6,5 cm |
| [Đồ thị](integration/geolab/evidence/78e2589-graph.txt) | 24/24 | 24/24 | 47 kiểm tra giá trị và miền xác định, 21 kiểm tra miền nghiệm, 18 kiểm tra tham số, các đầu mút mở |
| [Không gian](integration/geolab/evidence/78e2589-space.txt) | 25/25 | 25/25 | XYZ, hình chiếu, diện tích hai elip, nhãn, mặt của hai khối đa diện |
| [Ngoài mẫu](integration/geolab/evidence/78e2589-extra.txt) | 12/12 | 12/12 | [12 bài](integration/geolab/cases.mjs) gồm 4 phẳng, 4 đồ thị và 4 không gian. Kiểm vị trí nhãn so với dải số trên trục. |
| **Tổng bài độc lập** | **94/94** | **94/94** | Một lệnh, sáu hồ sơ độc lập, không chạy lại nhóm nào trên mã ứng viên |
| [Quản trị](integration/geolab/evidence/78e2589-extra.txt) | 1/1 | 1/1 | Hình vuông 900 × 600, tính riêng |

Mỗi bài phải dựng qua editor, xem trước, đánh dấu duyệt và tải cả hai tệp bằng nút trong UI. Pillow kiểm định dạng, kích thước, độ đục và vùng có nét vẽ của PNG. Bộ kiểm duyệt cấu trúc ZIP, CRC, đối tượng và tọa độ trong GGB. Đối chiếu định nghĩa của applet trước khi cho tải. Sau đó nạp lại GGB bằng `setBase64` vào applet mới cho từng nhóm, kiểm tra sự tồn tại, trạng thái xác định và khả năng vẽ lại. Kết quả này không chứng minh mọi bài tùy ý đều đúng giả thiết hoặc không chồng nhãn.

Đối chiếu lại 12 PNG ngoài mẫu với lần chạy sạch của `610d0ad` bằng Pillow cho kết quả trùng khớp từng điểm ảnh sau giải mã RGBA. Kiểm tra trực quan ba ảnh `edge-label`, `two-branches`, `box-cross-section` cho thấy nhãn dài nằm trên dải số, hai giao điểm phân biệt và mặt cắt có nét khuất. [Nhật ký](integration/geolab/evidence/78e2589-extra.txt) có dấu kiểm từng tệp. Bài `sphere-oblique-plane` đã hoàn tất phần xuất trong 6,80 giây trên ứng viên, dưới giới hạn 120 giây.

## Thử lỗi trong hồ sơ riêng

[Nhật ký thử lỗi](integration/geolab/evidence/78e2589-faults.txt) không cộng thêm bài vào 94 bản dựng. Kiểm tra dữ liệu hiển thị dưới dạng văn bản, giao thức sai, mất CDN và WebGL, API applet thiếu, hủy thao tác và hết hạn. Ảnh trống, sai kích thước hoặc sai định dạng không mở tải. GGB cũ có cùng tên điểm nhưng chiều cao khác, hoặc giữ nguyên giao điểm khi đổi công thức, đều bị từ chối. PNG hợp lệ vẫn cần người dùng duyệt. Thử trang quản trị với mất phiên, lỗi mạng, phản hồi muộn sau hạn 15 giây, mã HTTP 401/403/413/422/429/500, phản hồi 200 sai cấu trúc và thử lại.

## Thành phần và giới hạn

| Thành phần | Kết quả của ứng viên |
| --- | --- |
| [Node.js 24.24.0](integration/geolab/evidence/78e2589-checks.txt) | **276 ca đạt trong 277 ca**. Một ca dừng tại `integration/geolab/extension.test.mjs:100` do thiếu `extension/popup.js` trong tập tệp được phép khôi phục. Lượt chạy đủ trả mã 1. Lọc đúng một ca đó trước khi đăng ký cho kết quả 276/276. Kiểm tra riêng hai liên kết, manifest, từ chối ID sai đạt. Còn thiếu xác nhận mã JS của thanh bên không gọi trình dựng cũ. |
| JSON Schema Draft 2020-12 | 82 mẫu + 12 bài hợp lệ theo cả hai schema, kiểm tra độc lập với JS. Thử sai phiên bản, loại lạ, trường thừa và trộn yêu cầu làm rõ với bản dựng. |
| [32 đầu vào viết tay](integration/geolab/weak-inputs.json) | 4 trường hợp bị chặn khi đọc JSON thô, 10 sai schema, 18 yêu cầu kiểm tra ngữ nghĩa. Editor nhận 4, Worker nhận 3 vì chỉ cho JSON thô. Chưa đo mô hình AI thật. |
| [Quyền](integration/geolab/evidence/78e2589-roles.txt) | 2/2 kiểm thử vai trò từ phần RBAC của `server/test/core.test.js` chạy riêng trên mô-đun thật và danh tính giả. Chưa chạy toàn bộ các test của máy chủ. |
| HTTP | Dùng router và handler thật. Thử 401/403/405, JSON UTF-8, giới hạn 40.000 ký tự, 400/413/415/422/429, AST, nguồn truy cập, `no-store` và không trả dữ liệu gốc. `requireLevel` của fixture dùng quyền giả. |
| [Build riêng](integration/geolab/evidence/78e2589-checks.txt) | Popup, 44 tệp editor, ID thử riêng. Không background, quyền host, content script hoặc thư viện GeoGebra trong gói. Thử nhập tệp, bản nháp, hướng dẫn, năm độ rộng, thiếu renderer và hủy duyệt. |
| Cài MV3 | **Bị chặn** trên Chromium 156.0.8078.79 đầy đủ. Hồ sơ mới với sandbox bật dừng tại `process_singleton_posix.cc:297` vì hệ điều hành từ chối socket AF_UNIX. Chưa xác nhận `chrome.runtime.id`, `chrome.action.getPopup()`, popup thật hoặc quyền mở iframe loopback. Giữ nguyên bảo vệ Chrome. |
| Tích hợp quản trị | Dùng DOM tối thiểu với `bootstrap.mjs`, `geo-labs.mjs`, `bridge.mjs`, gói Worker và editor. Chưa mở toàn bộ trang thật, xác thực Firebase hay thử build sản xuất. |

## Build thử trang quản trị và Worker

Dùng esbuild 0.25.5, workerd 2026-12-23, ngày tương thích 2026-01-01 và cờ `nodejs_compat`. Tất cả tệp thử được tạo tạm rồi xóa. Lệnh sau không chạy Wrangler và không tạo gói triển khai.

```sh
node integration/geolab/bundle-fixture.mjs "$ESBUILD" "$WORKERD"
```

Kết quả thực tế ở `78e2589` là gói Worker 185.029 byte, UI 21.965 byte. `workerd test` chạy 94 mẫu, 32 đầu vào viết tay, quyền, origin và giới hạn. Gói site dùng một mô-đun JS sau khi đóng gói. CLI từng bị vòng import dẫn đến thoát mã 13, đã tách phần nạp fixture. Playwright kiểm tra trực tiếp các yêu cầu tải mô-đun. Trình duyệt gọi gói Worker trong Node với danh tính giả, bài kiểm tra trực tiếp workerd chạy riêng. Không gọi tài khoản Firebase, tài nguyên Cloudflare hay AI thật.

## Chính sách riêng của tuyến kiểm tra

[Kiểm thử HTTP qua Worker](integration/geolab/http-policy.test.mjs) dùng tên miền `.invalid`, không đăng nhập thật. Kiểm tra chính xác nguồn, cổng, phương thức, header, đường dẫn có dấu gạch lặp, CORS trên lỗi và quyền contributor. Mô phỏng hết hạn cửa sổ 60 giây, tài khoản độc lập, bảng đầy, giới hạn khi nhập sai và mã 429. Xem [điều kiện nghiệm thu](SECURITY_REVIEW.md).

## Các lỗi đã tái hiện và mốc lịch sử

- Trên `610d0ad`, lần chạy đầu nhóm ngoài mẫu [dừng ở bài 11](integration/geolab/evidence/610d0ad-extra-first.txt) khi quá 120 giây. [Chạy mới trọn nhóm](integration/geolab/evidence/610d0ad-extra-clean.txt) không bật mô phỏng thời gian cho 12/12. [Thử hai tab trống](integration/geolab/evidence/610d0ad-environment.txt) chứng minh đồng hồ giả tiếp tục tác động đến tab mới trong cùng context. Chưa xác định đây là nguyên nhân duy nhất. `e361577` tách hẳn hồ sơ, không kéo dài thời hạn hay bỏ bài.
- Tệp cũ có thể giữ đủ ID và tọa độ dù công thức đã đổi. `59ac770` so khớp các thẻ định nghĩa của applet với bản xuất. Hai parabol `x²` và `x²/2 + 2` cùng giao `y = 4` tại `(-2, 4)` và `(2, 4)` là ca hồi quy trong giao diện.
- `78e2589` yêu cầu đúng giá trị boolean `true` khi xác minh email chủ sở hữu. Cần thử tài khoản thật trong staging trước khi áp dụng rộng.

- Khi thay chiều cao tam giác từ 4 thành 9, danh sách nhãn không đổi. Đã thêm đối chiếu tọa độ từng điểm 2D/3D, kể cả điểm phụ. Thử cả trên 10 tệp GGB gốc và trong giao diện với một tệp tham chiếu cũ.

- Một chuỗi ngắn bắt đầu bằng `PK` và chứa `geogebra.xml` vượt qua kiểm tra định dạng cũ. Nay kiểm tra cấu trúc ZIP, kích thước giải nén, CRC, XML và nhãn mong đợi trước khi bật tải. Tệp PNG cũng được kiểm CRC. [Kiểm thử xuất](integration/geolab/export.test.mjs) gồm tệp mẫu thật và dữ liệu lỗi.
- Nhãn 16 chữ W ở (0,0) có thể nằm ngoài khung dọc 600 × 900 hoặc che các số trên trục. Bộ bố trí mới loại vị trí bị cắt, chừa vùng số và điều chỉnh khung đồng tỉ lệ. Đã kiểm tra 4 góc ở 4 kích thước và xem PNG gốc. Không suy rộng thành cam kết không có va chạm với mọi bản dựng.

## Lặp lại

Dùng Node.js 24, Python 3.12.16 với Playwright 1.62.0, Pillow 13.0.0 và jsonschema 4.26.0. Đặt `CHROMIUM` là đường dẫn tệp thực thi và `GGB_CACHE` là thư mục tài nguyên GeoGebra hợp pháp sẵn có theo định dạng mô tả trong [checkpoint](CHECKPOINT.md). Cần các cổng loopback 4173–4175 trống.

```sh
node --test geometry-lab-v2/tests/*.test.mjs server/test/geolab-manual.test.js integration/geolab/*.test.mjs
python3 geometry-lab-v2/tests/schema_check.py
python3 integration/geolab/schema_test.py
python3 integration/geolab/browser_test.py --browser "$CHROMIUM" --cache "$GGB_CACHE" --mirror --group all --site --extra --faults --esbuild "$ESBUILD" --evidence "$NEW_EVIDENCE_DIR"
```

Đặt `ESBUILD` và `WORKERD` tới hai tệp thực thi cục bộ phù hợp. Dùng đường dẫn mới ngoài kho cho `NEW_EVIDENCE_DIR` để giữ 12 cặp tệp ngoài mẫu. Trên Chromium đầy đủ hỗ trợ MV3, bỏ `--mirror` và dùng hồ sơ thử riêng. Nếu cần khoanh vùng, chỉ định một nhóm trong `basic`, `advanced`, `graph`, `space`, hoặc `draft --extra`. Không tải tài nguyên từ mạng khi thiếu bộ đệm. Không phân phối lại applet hay bộ đệm. Kiểm tra [giấy phép GeoGebra](https://www.geogebra.org/license) trước khi phát hành hoặc sử dụng thương mại.
