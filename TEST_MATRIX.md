# GeoLab v2 · Ma trận kiểm thử

Ngày 26/12/2026, nhánh `integration/geolab-release`. Các bài thử chỉ dùng dữ liệu giả, loopback và bản applet GeoGebra Classic 5.4.936.0 từ bộ đệm thử nghiệm. Không dùng tài khoản, nhà cung cấp AI hay dịch vụ sản xuất. [Checkpoint](CHECKPOINT.md) có danh sách commit và cách mở giao diện.

## Kết quả theo đường đi

| Thành phần | Cách thử | Kết quả và giới hạn |
| --- | --- | --- |
| Compiler, kế hoạch vẽ và Worker | Node.js 24, `node --test` | 273/273 đạt ở `b7d6576`, gồm 203 ca gốc. Không bỏ qua ca nào. |
| Schema | `jsonschema.Draft202012Validator` độc lập với JS | 82 mẫu gốc + 12 bài mới hợp lệ theo cả hai schema. Thử thêm phiên bản sai, loại lạ, trường thừa và lẫn yêu cầu bổ sung với bản dựng. |
| Đầu vào giả lập | [32 tình huống](integration/geolab/weak-inputs.json) | 4 lỗi đọc JSON thô gồm cả khóa trùng và Markdown, 10 sai schema, 18 đúng cấu trúc. Trình biên tập nhận 4 trường hợp, Worker nhận 3 vì chỉ cho JSON thô. Đây là dữ liệu viết tay, chưa đo model thật. |
| Quyền và lỗi HTTP | `worker.fetch` qua router và handler thật, giả lập `requireLevel` và dịch vụ ngoài | Thiếu phiên 401, thiếu quyền 403, sai phương thức 405. Contributor và admin được kiểm tra. Kiểm tra UTF-8, giới hạn 40.000 ký tự, 400/413/415/422, AST, `no-store` và phản hồi không lặp lại dữ liệu thô. Chưa chạy xác thực Firebase hay Wrangler thật. |
| Build | `node extension/build.js --geolab-only` | Sinh gói thử có ID riêng, không quyền, không background, không content script, không chứa runtime GeoGebra. Kiểm tra hai liên kết trên bản sao thanh bên. Không chạy quy trình đóng gói sản xuất. |
| Cài MV3 | Chromium 156.0.8078.79 đầy đủ, hồ sơ thử rỗng | **Bị chặn trước lúc nạp extension** do hệ điều hành từ chối socket AF_UNIX. Headless Shell không nạp được URL `chrome-extension://`. Cần máy hỗ trợ extension để xác nhận `chrome.runtime.id`, `chrome.action.getPopup()` và quyền mở iframe loopback. |
| Popup và trình biên tập | Headless Shell 156.0.8078.79, Playwright `--mirror` | Từ liên kết popup qua chính tệp đã build trên HTTP loopback. Kiểm tra bản nháp, nhập tệp, hướng dẫn, 5 độ rộng, mất bộ kết xuất, duyệt và hủy duyệt. Không thay thế thử cài MV3. |
| Danh mục | 15 cơ bản, 18 nâng cao, 24 đồ thị, 25 không gian | Đợt 1 xuất và mở lại 82 GGB. Ở `f05eacd`, đã chạy lại 33 hình phẳng, 24 đồ thị và 25 hình không gian. [Log](integration/geolab/evidence/f05eacd.txt) ghi đầy đủ cả lần quá hạn và lần chạy theo nhóm. |
| Bài mới | [12 bài](integration/geolab/cases.mjs) gồm 4 hình phẳng, 4 đồ thị, 4 hình 3D | Node kiểm tra 3 khung mỗi bài, tọa độ và va chạm. Trình duyệt xuất 12 PNG + 12 GGB và mở lại trong applet mới. Bài nhãn dài ở gốc trục có kiểm tra vùng chữ trực tiếp trong PNG. |
| Trang quản trị thử | DOM tối thiểu, `bootstrap.mjs`, `geo-labs.mjs`, `bridge.mjs`, Worker và editor thật | Kiểm tra mở không tự POST, lỗi, phản hồi muộn, tải và mở đúng tệp JSON. Duyệt hình vuông, xuất PNG 900 × 600 và mở lại GGB. Chưa kiểm tra toàn bộ trang quản trị sản xuất. |

## Build thử trang quản trị và Worker

Dùng esbuild 0.25.5, workerd 2026-12-23, ngày tương thích 2026-01-01 và cờ `nodejs_compat`. Tất cả tệp thử được tạo tạm rồi xóa. Lệnh sau không chạy Wrangler và không tạo gói triển khai.

```sh
node integration/geolab/bundle-fixture.mjs "$ESBUILD" "$WORKERD"
```

Kết quả thực tế ở `1072294` là gói Worker 185.029 byte, UI 21.965 byte. `workerd test` chạy 94 mẫu, 32 đầu vào viết tay, quyền, origin và giới hạn. Gói site dùng một mô-đun JS sau khi đóng gói. CLI từng bị vòng import dẫn đến thoát mã 13, đã tách phần nạp fixture. Playwright kiểm tra trực tiếp các yêu cầu tải mô-đun. Trình duyệt gọi gói Worker trong Node với danh tính giả, bài kiểm tra trực tiếp workerd chạy riêng. Không gọi tài khoản Firebase, tài nguyên Cloudflare hay AI thật.

## Chính sách riêng của tuyến kiểm tra

[Kiểm thử HTTP qua Worker](integration/geolab/http-policy.test.mjs) dùng tên miền `.invalid`, không đăng nhập thật. Kiểm tra chính xác nguồn, cổng, phương thức, header, đường dẫn có dấu gạch lặp, CORS trên lỗi và quyền contributor. Mô phỏng hết hạn cửa sổ 60 giây, tài khoản độc lập, bảng đầy, giới hạn khi nhập sai và mã 429. Xem [điều kiện nghiệm thu](SECURITY_REVIEW.md).

## Lỗi đã tái hiện

- Khi thay chiều cao tam giác từ 4 thành 9, danh sách nhãn không đổi. Đã thêm đối chiếu tọa độ từng điểm 2D/3D, kể cả điểm phụ. Thử cả trên 10 tệp GGB gốc và trong giao diện với một tệp tham chiếu cũ.

- Một chuỗi ngắn bắt đầu bằng `PK` và chứa `geogebra.xml` vượt qua kiểm tra định dạng cũ. Nay kiểm tra cấu trúc ZIP, kích thước giải nén, CRC, XML và nhãn mong đợi trước khi bật tải. Tệp PNG cũng được kiểm CRC. [Kiểm thử xuất](integration/geolab/export.test.mjs) gồm tệp mẫu thật và dữ liệu lỗi.
- Nhãn 16 chữ W ở (0,0) có thể nằm ngoài khung dọc 600 × 900 hoặc che các số trên trục. Bộ bố trí mới loại vị trí bị cắt, chừa vùng số và điều chỉnh khung đồng tỉ lệ. Đã kiểm tra 4 góc ở 4 kích thước và xem PNG gốc. Không suy rộng thành cam kết không có va chạm với mọi bản dựng.

## Lặp lại

Dùng Node.js 24, Python 3.12 với Playwright, Pillow, jsonschema. Đặt `CHROMIUM` là đường dẫn tệp thực thi và `GGB_CACHE` là thư mục tài nguyên GeoGebra hợp pháp sẵn có theo định dạng mô tả trong [checkpoint](CHECKPOINT.md). Cần các cổng loopback 4173–4175 trống.

```sh
node --test geometry-lab-v2/tests/*.test.mjs server/test/geolab-manual.test.js integration/geolab/*.test.mjs
python3 geometry-lab-v2/tests/schema_check.py
python3 integration/geolab/schema_test.py
python3 integration/geolab/browser_test.py --browser "$CHROMIUM" --mirror --site --extra --faults --group all --cache "$GGB_CACHE"
```

Thêm `--esbuild "$ESBUILD"` khi thử cả hai gói staging. Bỏ `--mirror` trên máy hỗ trợ Chromium MV3. Muốn giữ 12 cặp tệp thử mới, thêm `--evidence` với đường dẫn thư mục mới bên ngoài kho. Không tải tài nguyên từ mạng khi thiếu bộ đệm. Không phân phối lại applet hay bộ đệm. Kiểm tra [giấy phép GeoGebra](https://www.geogebra.org/license) trước khi phát hành hoặc sử dụng thương mại.
