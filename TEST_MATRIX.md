# GeoLab v2 · Ma trận kiểm thử

## Nghiệm thu ứng viên [`10f38fe`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/10f38fe6d63f6a43e6642802a23ec00b891c7002) ngày 28/12/2026 ICT

[Nhật ký kiểm thử](integration/geolab/evidence/round7-final.txt) · [Hướng dẫn staging](integration/geolab/STAGING.md) · [Điều kiện phát hành](COMMERCIAL_READINESS.md). Bằng chứng bên dưới chỉ áp dụng cho 167 tệp đã đối chiếu và môi trường thử riêng.

| Cổng | Trạng thái | Kết quả |
| --- | --- | --- |
| Node | BLOCKED | 328/329 đạt, 0 bỏ qua, 1 lỗi ENOENT tại ca đọc `extension/popup.js`. Không kết luận hành vi của thanh bên. |
| Schema | PASS | 82 gốc và 20 bổ sung ở cả hai schema. Trong 32 ca giả, 4 lỗi phân tích, 10 lỗi schema, 18 cần kiểm tra ngữ nghĩa. |
| Worker và site | PASS | Cài 45 gói Linux bằng npm ci ngoại tuyến. SHA-256 của lock giữ nguyên, khôi phục lại được từ manifest và cache cố định. workerd chạy 102 hình, 32 ca giả, origin, vai trò, giới hạn và lỗi tải lên. Bundle Worker 187112 byte và trang thử 23212 byte. |
| Firestore Emulator 1.20.2 | PASS | 6/6 ca danh tính đã nằm trong bộ Node, lần này có thêm I/O REST cục bộ, thay vai trò, khóa, phục hồi và chặn ghi chéo. |
| Web và trang quản trị | PASS | HTTP headless. Không tự gửi, loại phản hồi muộn, xóa bản nháp khi xác thực lại, thử ngoại tuyến và các mã lỗi. Applet giả kiểm tra PNG rỗng, dữ liệu GGB sai và khóa xuất. |
| ZIP độc lập | PASS | Trùng bản bàn giao, 104 tệp, 979958 byte. Kiểm tra xung đột cổng, bốn nhóm, UTF-8 lỗi, 100 điều kiện, lưu và phục hồi. |
| SBOM | PASS | Hai SBOM riêng. SBOM build đúng CycloneDX 1.5, 273 vị trí thư viện, 276 nút truy cập được và 377 liên kết. |
| Giấy phép | BLOCKED | Chế độ nghiêm trả 78. [Đã kiểm chứng MIT upstream](integration/geolab/evidence/round7-supply.txt), hai mục metadata vẫn thiếu. |
| [Thiếu runtime](integration/geolab/evidence/10f38fe-applet.txt) | PASS | 102/102 qua popup và editor HTTP. Chặn đúng yêu cầu loader tại máy, bản nháp còn nguyên, duyệt và tải bị khóa, có thể thử lại. Sáu nhóm lần lượt 15, 18, 24, 25, 12 và 8 bài. |
| [GeoGebra thật](integration/geolab/evidence/10f38fe-applet.txt) | BLOCKED | Không có bộ đệm hợp lệ. Bộ chạy chuẩn dừng với mã 2. Cả 102 bài chưa chạy bước xuất và mở lại tại SHA này. Kết quả 102/102 trước đó thuộc `382ebfa`. |
| Chrome MV3 | BLOCKED | Popup mở editor qua HTTP. Trình duyệt ngăn khung cục bộ trong thử nghiệm ZIP. Chưa xác minh native MV3. |
| Phát hành | BLOCKED | Thiếu Windows, Firebase Auth và luật thật, hạn mức nhiều vùng, bản build đầy đủ, quyền thương mại và quy trình phân phối. Không chạy benchmark AI. |

## Lịch sử các bản trước

### Kiểm tra bộ bàn giao cũ ngày 28/12/2026 ICT

[`06a5ac2` và log kiểm thử](integration/geolab/evidence/round7-handoff.txt) · [Bản thử và điều kiện phát hành](COMMERCIAL_READINESS.md). 320/321 Node, một ca thiếu mã popup. Schema 102 bài và 32 đầu vào giả, Worker staging, kiểm tra ZIP và SBOM đạt. Trình duyệt chặn khung từ popup HTTP giả. Chưa nghiệm thu Windows, MV3, Firebase hoặc xuất thật trên revision này.

## Mốc trước đó

**Ngày 27/12/2026 (ICT)** · [Ứng viên 382ebfa](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/382ebfad06588b77adcb7fcac613a2ba93066273) · [Nghiệm thu](RELEASE_REPORT.md) · [Bảo mật](SECURITY_REVIEW.md). Mọi số liệu bên dưới áp dụng cho cùng mã ứng viên trừ mục lịch sử. Chỉ dùng định danh giả, loopback và bộ đệm thử nghiệm. Không đăng nhập dịch vụ thật, triển khai hay gọi nhà cung cấp AI.

## Kết quả chạy qua giao diện

Hai lệnh `--group all --site --extra --faults` và `--precision` mở các hồ sơ Chromium Headless Shell 156.0.8078.79 tách biệt. Mỗi hồ sơ nạp trang popup và editor từ gói `--geolab-only` qua HTTP loopback. Applet GeoGebra Classic 5.4.936.0 thật chạy trong iframe của máy chủ cục bộ. Các URL tài nguyên chỉ được đáp ứng từ bộ đệm. [Dấu kiểm bộ đệm](integration/geolab/evidence/610d0ad-environment.txt) giữ thông tin 15 tệp dùng để đối chiếu bộ đệm thử.

| Nhóm | PNG đã kiểm | GGB đã mở lại | Đối chiếu |
| --- | ---: | ---: | --- |
| [Cơ bản](integration/geolab/evidence/382ebfa-basic.txt) | 15/15 | 15/15 | Các đối tượng xác định, hai trục cùng tỉ lệ |
| [Nâng cao](integration/geolab/evidence/382ebfa-advanced.txt) | 18/18 | 18/18 | Bao gồm nhãn 3, 4, 5 cm và 6,5 cm |
| [Đồ thị](integration/geolab/evidence/382ebfa-graph.txt) | 24/24 | 24/24 | 47 kiểm tra giá trị và miền xác định, 21 kiểm tra miền nghiệm, 18 kiểm tra tham số, các đầu mút mở |
| [Không gian](integration/geolab/evidence/382ebfa-space.txt) | 25/25 | 25/25 | XYZ, hình chiếu, diện tích hai elip, nhãn, mặt của hai khối đa diện |
| [Ngoài mẫu](integration/geolab/evidence/382ebfa-extra.txt) | 12/12 | 12/12 | [12 bài](integration/geolab/cases.mjs) gồm 4 phẳng, 4 đồ thị và 4 không gian. Kiểm vị trí nhãn so với dải số trên trục. |
| **Tổng bộ hồi quy cũ** | **94/94** | **94/94** | 82 bài danh mục và 12 bài ngoài mẫu |
| [Sát biên](integration/geolab/evidence/382ebfa-precision.txt) | 8/8 | 8/8 | [Bài mới](integration/geolab/precision-cases.mjs) có tọa độ kỳ vọng riêng. Bốn cảnh báo đúng khi nghiệm gần trùng. Đọc lại diện tích đáy và thể tích của lập phương cạnh 0,001. |
| **Tổng bài độc lập** | **102/102** | **102/102** | Hai lượt lệnh, bảy hồ sơ tách biệt, cả hai lệnh thoát mã 0 trên mã ứng viên. Không cộng các lần thử phát triển hay hình vuông quản trị. |
| [Quản trị](integration/geolab/evidence/382ebfa-extra.txt) | 1/1 | 1/1 | Hình vuông 900 × 600, tính riêng |

Mỗi bài phải dựng qua editor, xem trước, đánh dấu duyệt và tải cả hai tệp bằng nút trong UI. Pillow kiểm định dạng, kích thước, độ đục và vùng có nét vẽ của PNG. Bộ kiểm duyệt cấu trúc ZIP, CRC, đối tượng và tọa độ trong GGB. Đối chiếu định nghĩa của applet trước khi cho tải. Sau đó nạp lại GGB bằng `setBase64` vào applet mới cho từng nhóm, kiểm tra sự tồn tại, trạng thái xác định và khả năng vẽ lại. Kết quả này không chứng minh mọi bài tùy ý đều đúng giả thiết hoặc không chồng nhãn.

SHA-256 của 12 PNG ngoài mẫu trùng với [nhật ký `78e2589`](integration/geolab/evidence/78e2589-extra.txt) cho từng tệp. Khi kiểm tra trực quan ba ảnh `edge-label`, `two-branches`, `box-cross-section`, nhãn dài nằm trên dải số, hai giao điểm phân biệt và mặt cắt có nét khuất. Trên `382ebfa`, bài mặt cầu với mặt phẳng xiên xuất trong 3,91 giây. Mốc chờ của editor là 120 giây. Bảng dấu kiểm từng tệp gồm SHA-256 của PNG gốc, pixel đã giải mã RGBA và tệp GGB. Siêu dữ liệu GGB có thể khác khi xuất lại. Tám PNG sát biên khớp từng pixel RGBA với lượt thử ngay trước khi chốt mã. Bảy phép đo diện tích hoặc thể tích trong nhóm 12 bài và hai phép đo trong nhóm 8 bài được đọc lại từ applet với ngưỡng sai số tương đối 10⁻⁷. Các điểm mục tiêu trong nhóm 8 bài được kiểm với sai số tuyệt đối dưới 10⁻⁷ theo từng tọa độ.

## Thử lỗi trong hồ sơ riêng

[Nhật ký thử lỗi](integration/geolab/evidence/382ebfa-faults.txt) không cộng thêm bài vào tổng số hình. Kiểm tra dữ liệu hiển thị dưới dạng văn bản, giao thức sai, mất CDN và WebGL, API applet thiếu, hủy thao tác và hết hạn. Ảnh trống, sai kích thước hoặc sai định dạng không mở tải. GGB cũ có cùng tên điểm nhưng chiều cao khác, hoặc giữ nguyên giao điểm khi đổi công thức, đều bị từ chối. PNG hợp lệ vẫn cần người dùng duyệt. Thử trang quản trị với mất phiên, lỗi mạng, phản hồi muộn sau hạn 15 giây, mã HTTP 401/403/408/413/422/429/500, phản hồi 200 sai cấu trúc và thử lại.

## Thành phần và giới hạn

| Thành phần | Kết quả của ứng viên |
| --- | --- |
| [Node.js 24.24.0](integration/geolab/evidence/382ebfa-checks.txt) | **297 ca đạt trong 298 ca**, không bỏ qua ca nào. Lượt đủ trả mã 1 vì thiếu `extension/popup.js` trong bản thử được phép. Kiểm tra các liên kết thanh bên, manifest và ID sai đã qua trong ca độc lập. [Ca bắt buộc](integration/geolab/extension.test.mjs#L112) vẫn cần checkout đầy đủ để xác nhận JS không gọi trình dựng cũ. |
| JSON Schema Draft 2020-12 | 82 mẫu + 12 bài ngoài mẫu + 8 bài sát biên hợp lệ theo cả hai schema, kiểm tra độc lập với JS. Thử sai phiên bản, loại lạ, trường thừa và trộn yêu cầu làm rõ với bản dựng. |
| [32 đầu vào viết tay](integration/geolab/weak-inputs.json) | 4 trường hợp bị chặn khi đọc JSON thô, 10 sai schema, 18 yêu cầu kiểm tra ngữ nghĩa. Editor nhận 4, Worker nhận 3 vì chỉ cho JSON thô. Chưa đo mô hình AI thật. |
| [Quyền](integration/geolab/evidence/382ebfa-auth.txt) | Thiếu Bearer bị từ chối. Kiểm tra hàm phân vai với 8 biến thể cờ xác minh và 8 biến thể vai trò, hai hồ sơ có UID riêng và thời hạn cache 15 giây. Chưa kiểm tra tài khoản Firebase, khóa công khai hoặc thu hồi phiên thật. |
| HTTP | Dùng router và handler thật. Thử 401/403/405, JSON UTF-8, giới hạn 40.000 ký tự, 400/408/413/415/422/429, AST, nguồn truy cập, `no-store` và không trả dữ liệu gốc. `requireLevel` của fixture dùng quyền giả. |
| [Build riêng](integration/geolab/evidence/382ebfa-checks.txt) | Popup, 44 tệp editor, ID thử riêng. Không background, quyền host, content script hoặc thư viện GeoGebra trong gói. Thử nhập tệp, bản nháp, hướng dẫn, năm độ rộng, thiếu renderer và hủy duyệt. |
| [Cài MV3](integration/geolab/evidence/round5-entry.txt) | **Bị chặn trong bước kiểm tra môi trường đầu đợt** trên Chromium 156.0.8078.79 đầy đủ. Hồ sơ mới với sandbox bật dừng tại `process_singleton_posix.cc:297` vì hệ điều hành từ chối socket AF_UNIX. Chưa xác nhận `chrome.runtime.id`, `chrome.action.getPopup()`, popup thật hoặc quyền mở iframe loopback. Giữ nguyên bảo vệ Chrome. |
| Tích hợp quản trị | Dùng DOM tối thiểu với `bootstrap.mjs`, `geo-labs.mjs`, `bridge.mjs`, gói Worker và editor. Chưa mở toàn bộ trang thật, xác thực Firebase hay thử build sản xuất. |

## Build thử trang quản trị và Worker

Dùng esbuild 0.25.5, workerd 2026-12-23, ngày tương thích 2026-01-01 và cờ `nodejs_compat`. Tất cả tệp thử được tạo tạm rồi xóa. Lệnh sau không chạy Wrangler và không tạo gói triển khai.

```sh
node integration/geolab/bundle-fixture.mjs "$ESBUILD" "$WORKERD"
```

Kết quả ở `382ebfa` là gói Worker 187.027 byte, UI 22.083 byte. `workerd test` chạy 102 mẫu, 32 đầu vào viết tay, quyền, origin và giới hạn. Kiểm tra luồng đầu vào treo trên workerd trả 408, máy chủ hủy đúng một lần, giữ `no-store` và CORS đúng nguồn, chấp nhận thử lại. Gói site dùng một mô-đun JS sau khi đóng gói. CLI từng bị vòng import dẫn đến thoát mã 13, đã tách phần nạp fixture. Playwright kiểm tra trực tiếp các yêu cầu tải mô-đun. Trình duyệt gọi gói Worker trong Node với danh tính giả, bài kiểm tra trực tiếp workerd chạy riêng. Không gọi tài khoản Firebase, tài nguyên Cloudflare hay AI thật.

## Chính sách riêng của tuyến kiểm tra

[Kiểm thử HTTP qua Worker](integration/geolab/http-policy.test.mjs) dùng tên miền `.invalid`, không đăng nhập thật. Kiểm tra chính xác nguồn, cổng, phương thức, header, đường dẫn có dấu gạch lặp, CORS trên lỗi và quyền contributor. Mô phỏng hết hạn cửa sổ 60 giây, tài khoản độc lập, bảng đầy, giới hạn khi nhập sai và mã 429. Xem [điều kiện nghiệm thu](SECURITY_REVIEW.md).

## Sai số và dữ liệu sinh

- [Ca trước và sau khi sửa](integration/geolab/evidence/round5-precision.txt) cho thấy việc dựng lại đầu phải từ hiệu hai số thập phân có thể vượt miền khai báo. Các phép lấy mẫu giờ dùng đúng hai đầu đã nhập. Sai số làm tròn khi tịnh tiến cũng được tính riêng với sai số bố trí hình.
- [Kiểm tra nhìn gần tiếp xúc](integration/geolab/evidence/round5-visibility.txt) yêu cầu hiện cảnh báo khi hai nghiệm cách nhau dưới 2 px logic trên hình chiếu. Bản dựng chỉ xuất nhánh được chọn. Với hình cực sát tiếp xúc, cần xem dữ kiện gốc thay vì suy ra số nghiệm từ hình.
- [Bộ thử cố định hạt giống](integration/geolab/stress.test.mjs) gồm 5 ca Node. 72 cấu hình đường–tròn và 72 đường–cầu đều kiểm tra không giao, tiếp xúc và hai nhánh. 64 khoảng thập phân đều kiểm tra cả đầu mút hợp lệ và vượt miền. 160 đầu vào lỗi bị chặn nhất quán trong editor và handler máy chủ. 240 thay đổi thông điệp bị chặn trước khi tải applet. [Nhật ký](integration/geolab/evidence/round5-stress.txt). Đây là vòng lặp bên trong 5 ca, không cộng thêm vào tổng số hình hay số ca Node.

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
python3 integration/geolab/browser_test.py --browser "$CHROMIUM" --cache "$GGB_CACHE" --mirror --precision --evidence "$NEW_PRECISION_DIR"
```

Đặt `ESBUILD` và `WORKERD` tới hai tệp thực thi cục bộ phù hợp. Dùng đường dẫn mới ngoài kho cho `NEW_EVIDENCE_DIR` để giữ 12 cặp tệp ngoài mẫu, dùng một thư mục mới khác cho `NEW_PRECISION_DIR` để lưu 8 cặp sát biên. Hai cờ `--extra` và `--precision` chạy ở hai lượt riêng. Trên Chromium đầy đủ hỗ trợ MV3, bỏ `--mirror` và dùng hồ sơ thử riêng. Nếu cần khoanh vùng, chỉ định một nhóm trong `basic`, `advanced`, `graph`, `space`, hoặc `draft --extra`. Không tải tài nguyên từ mạng khi thiếu bộ đệm. Không phân phối lại applet hay bộ đệm. Kiểm tra [giấy phép GeoGebra](https://www.geogebra.org/license) trước khi phát hành hoặc sử dụng thương mại.
