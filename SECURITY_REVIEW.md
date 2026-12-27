# Rà soát bảo mật GeoLab thủ công

## Phạm vi xác nhận tại [`10f38fe`](https://github.com/lehung14122610-prog/Hoidap247-Automation/commit/10f38fe6d63f6a43e6642802a23ec00b891c7002)

[Nhật ký kiểm thử](integration/geolab/evidence/round7-final.txt) · [Firestore Emulator](integration/geolab/evidence/round7-firestore.txt) · [Nguồn phụ thuộc](integration/geolab/evidence/round7-supply.txt). Các bước dùng dữ liệu giả, cơ sở dữ liệu emulator cục bộ và danh tính thử. Đã kiểm tra thay vai trò, chặn ghi chéo, đình chỉ và khôi phục, phản hồi muộn và hủy cache. Chu kỳ lưu hồ sơ 15 giây và hạn mức theo isolate vẫn cần kiểm tra ở nhiều vùng. Luật tạm chỉ áp dụng cho fixture. Chưa kiểm chứng Firebase Auth, IAM hay luật triển khai.

Lệnh cài bỏ qua script vòng đời. Hai lockfile có bằng chứng nguồn và SBOM riêng với bộ nháp. Đối chiếu SHA-512 giúp nhận biết sai khác với bản đã khóa. Việc đánh giá cảnh báo lỗ hổng hiện hành và quyền phân phối còn mở. Kiểm tra giấy phép nghiêm trả 78. Thay đổi Wrangler 3 sang 4 cần thử lại với đầy đủ cấu hình staging. Không gỡ bảo vệ mạng cục bộ của trình duyệt để nạp khung. Cần giữ cổng phát hành đóng.

## Kiểm soát dữ liệu phiên ngày 28/12/2026 ICT

[Bằng chứng trước và sau](integration/geolab/evidence/round7-session.txt) · [Hồ sơ và quyền](integration/geolab/evidence/round6-auth.txt). Đã tái hiện trường hợp phiên trước để lại bản nháp chưa gửi sau khi đăng nhập lại. Việc dùng cùng đối tượng bridge không chứng minh vẫn là cùng người. GeoLab đặt lại bản nhập, hủy kiểm tra và khóa tải ở mọi sự kiện `admin:authenticated`, đăng xuất được thông báo, khi rời trang và khi gặp 401/403. Thông báo đăng nhập lặp lại cũng có thể xóa bản nháp. Giao diện nhắc lưu bản riêng trước khi đổi phiên. Việc đóng khung nhập này không xóa JSON do người dùng đã tải xuống.

Nếu trang chủ không phát sự kiện, chưa thể đảm bảo phát hiện ngay thời điểm đổi tài khoản. Cần kiểm tra trên staging. Quyền trả phí không cấp quyền nhân viên. Cửa sổ 60 lượt/UID/phút vẫn được giữ khi cấp lại token và đổi vai trò trong cùng isolate. Hạn mức liên vùng, thu hồi liên vùng và xác thực Firebase trực tiếp chưa xác nhận.

## Bằng chứng trước đây

**Phạm vi ngày 26–27/12/2026.** Trình biên tập web và gói thử MV3, iframe applet, tệp xuất, khung nhập liệu quản trị, đường đi qua `worker.fetch` đến `POST /api/v2/admin/geometry/validate`. Kiểm tra bằng mã nguồn và dữ liệu giả. Chưa triển khai, chưa chứng nhận bảo mật cho toàn kho.

## Đợt 5 · `382ebfa`

**Chỉ dùng nội bộ với dữ liệu giả.** [Kiểm tra bộ dựng và Worker](integration/geolab/evidence/382ebfa-checks.txt) · [Bộ thử phân quyền riêng](integration/geolab/evidence/382ebfa-auth.txt) · [Lỗi đầu vào đã tái hiện](integration/geolab/evidence/round5-http.txt).

- **Luồng nhận dữ liệu.** Worker trả 400 cho khoảng trắng ngoài JSON ở hai đầu, kể cả NBSP, 413 khi vượt kích thước và 408 nếu nhận nội dung quá 10 giây. Đồng hồ tính toàn bộ lượt đọc, không đặt lại sau mỗi đoạn. Không chờ tác vụ dọn luồng hoàn tất mới trả lỗi. App quản trị vẫn dùng giới hạn 15 giây và chỉ cho tải JSON sau khi xác thực thành công. Bộ đếm áp dụng sau xác thực và trước khi đọc.
- **Quyền và bộ nhớ đệm.** Với hồ sơ giả, yêu cầu thiếu Bearer nhận 401 trước khi đọc kho. Chỉ giá trị boolean `true` ở cờ xác minh mới cho phép nâng quyền theo email chủ sở hữu. Kiểm tra các vai trò không cấp quyền dựa trên cờ không giới hạn. Dữ liệu hai UID khác nhau được tách. Hồ sơ cũ của cùng UID còn trong cache ở 14.999 ms sau lần đọc đầu tiên. Ở mốc 15.000 ms lần đọc tiếp theo nhận trạng thái khóa mới. Đã kiểm tra đọc mới và xóa cache theo UID. Đây là hành vi trong một tiến trình, chưa đo thời gian lan truyền trên Firebase hoặc nhiều Worker. Cần xác nhận yêu cầu thu hồi quyền trên staging. Không tự tăng số lượt đọc dịch vụ thật.
- **Gói riêng.** Manifest dùng CSP mặc định của MV3, không khai báo quyền hoặc host. Popup không có script. Editor đặt thêm CSP trong HTML, chỉ mở khung ở `http://127.0.0.1:4174`. Kiểm tra tĩnh 29 mô-đun JavaScript, bộ kiểm tra định dạng thông điệp trên 102 hình ở hai mức xuất và [240 biến thể sai](integration/geolab/evidence/round5-stress.txt) đều đạt. Không đưa chuỗi lệnh, khóa, dữ liệu phiên hoặc bộ đệm applet vào gói gửi thử.
- **Giới hạn.** `workerd test` dùng router và bộ kiểm tra thật, thay dịch vụ xác thực bằng vai trò thử. Bài kiểm tra quyết định phân quyền chạy riêng. Chưa chạy Firebase thật, bản dựng đầy đủ, cài đặt MV3 hay kiểm toán mọi luồng. Các giới hạn CORS, rate limit, điều kiện cấp phép và kiểm tra phụ thuộc đã ghi bên dưới vẫn áp dụng.

## Kết luận trước đó cho `78e2589`

**Chỉ thử nội bộ. Chưa phát hành.** Không đóng gói các stub đăng nhập hoặc thư viện GeoGebra để phân phối. [Phiếu nghiệm thu](RELEASE_REPORT.md) ghi trạng thái kiểm thử.

- **Phân quyền quản trị.** Tại `610d0ad`, thử trực tiếp chính sách vai trò với tài khoản giả có địa chỉ trùng địa chỉ chủ sở hữu cho thấy nếu thiếu cờ xác minh, quyền Super Admin vẫn được cấp. `78e2589` yêu cầu boolean `true` khi đọc claim, đọc kết quả tra cứu và xét vai trò. [Hai ca kiểm tra chính sách](integration/geolab/evidence/78e2589-roles.txt) đã đạt sau sửa. Không thay đổi vai trò contributor/ctv hoặc admin do hồ sơ cấp. Ảnh hưởng cả hệ thống. Chủ sở hữu thiếu cờ này sẽ mất đặc quyền theo email. Xác minh cờ và phương án khôi phục quản trị trước khi triển khai. Chưa kiểm tra Firebase hay xác nhận có tài khoản thật bị ảnh hưởng.
- **Đối chiếu bản dựng.** Tệp của `x+2` đã được bộ kiểm cũ chấp nhận khi bản nháp là `x+3` với cùng tên và tọa độ điểm. `59ac770` so khớp SHA-256 của các thẻ định nghĩa, lệnh, đầu vào, đầu ra, loại và nhãn đối tượng từ `api.getXML()` ngay trước lúc xuất với nội dung `geogebra.xml`. Khác định nghĩa, thiếu dấu kiểm hay thiếu Web Crypto đều khóa GGB và cho duyệt PNG hợp lệ. Việc này phát hiện nhầm tệp trong quá trình kết xuất. Một tiến trình applet đã bị chiếm quyền có thể tự tạo cả hai giá trị. Không sử dụng bộ kiểm này để tin cậy tệp tùy ý hay thay chữ ký số.
- **Mô phỏng thời hạn.** Playwright dùng cùng đồng hồ giả cho các tab trong một context. [Thử với hai tab trống](integration/geolab/evidence/610d0ad-environment.txt) xác nhận ảnh hưởng đến hẹn giờ và nhịp vẽ. `e361577` tách thử lỗi và từng nhóm ảnh sang hồ sơ riêng. Giữ nguyên thời hạn 120 giây của ứng dụng.

## Phát hiện và xử lý

| Mục | Bằng chứng | Kết quả |
| --- | --- | --- |
| Nguồn truy cập API | Trên `f05eacd`, fixture có quyền contributor nhận 204 khi hỏi trước và 200 khi POST từ nguồn ngoài danh sách. CORS chung phản chiếu Origin và cho dùng thông tin xác thực. Vẫn phải có tài khoản hợp lệ. | `2755647` chỉ cho cùng origin hoặc origin HTTPS khớp chính xác. Từ chối nguồn không tin cậy ngay cả khi có vai trò. Bỏ wildcard và cookie trên cả phản hồi lỗi. Mã HTTP chung của các dịch vụ khác được giữ nguyên. |
| Hạn mức | Trước `b7d6576`, cả 61 lần kiểm tra liên tiếp bằng một danh tính giả đều trả 200. | Mỗi tài khoản đã xác minh có tối đa 60 lần trong một cửa sổ cố định 60 giây trên mỗi isolate, kể cả dữ liệu gửi sai. Lượt tiếp theo trả 429 và Retry-After trước khi đọc JSON. Tối đa 2.048 danh tính mỗi isolate. Bản ghi hết hạn được dọn khi có lần gọi tiếp theo. Chưa có giới hạn phối hợp giữa các isolate, điểm hiện diện hay lần khởi động lại. |
| Xác thực | Router gọi `requireLevel` với contributor trước khi kiểm tra hình, dùng `user.identity.uid`. Bộ thử Worker dùng vai trò giả và kiểm tra 401/403/405. Hai ca RBAC riêng chạy hàm xét quyền thực trên danh tính giả. | Không có quyền do trình duyệt tự cấp trong mã sản phẩm. Header `X-Fixture-*` chỉ có trong bộ thử. Cần thử một phiên staging hợp lệ, hết hạn và bị thu hồi trước khi phát hành. |
| Dữ liệu, URL và mã thực thi | Schema chặn trường thừa, tên HTML, lệnh hoặc URL lạ. Kiểm tra trùng khóa và kích thước trước khi dựng. AST giới hạn 200 ký tự, 100 thành phần, 72 nút, độ sâu 18, số mũ nguyên khác 0 từ −12 đến 12. | Tuyến thủ công không có thao tác tải URL từ JSON, không gọi AI, không đưa prompt hay khóa vào phản hồi. Kiểm tra chuỗi HTML được hiển thị bằng văn bản. Không tìm thấy `eval`, `Function` hay gán HTML động trong các tệp đã quét trên đường này. |
| Tách applet | Gói thử chỉ chứa editor. CSP của editor giới hạn script và kết nối vào cùng nguồn. Iframe ở cổng 4174 có CSP riêng, kiểm tra origin, cửa sổ cha, thông điệp chào và MessageChannel. | Thư viện chính thức chỉ được tải trong trang applet ngoài extension sau khi kiểm tra bản dựng. CSP trang applet cho inline để hỗ trợ runtime, không cho unsafe-eval. Không nới CSP của MV3. Cần tin cậy tiến trình loopback do người dùng chạy. Không mở khi có dịch vụ lạ chiếm cổng. |
| Tệp tải | Kiểm tra CRC và kích thước PNG, mực vẽ, cấu trúc ZIP, giới hạn giải nén, nhãn XML, tọa độ điểm theo đúng số chiều và mã khởi tạo mặc định của GeoGebra. | Người dùng phải duyệt đúng ảnh. GGB lỗi thì chỉ có PNG hợp lệ để duyệt. Các kiểm tra áp dụng cho tệp do bộ dựng tạo, không dùng để xác nhận tệp GGB tùy ý từ nguồn khác an toàn. |

## Build thử và phạm vi tin cậy

Bản build thử chỉ đưa mô-đun thủ công và router vào cây tạm. Các dịch vụ xác thực, tài khoản, báo cáo, lưu trữ và AI dùng stub. `workerd test` chặn kết nối ra ngoài, không mở socket phục vụ. Chỉ dùng esbuild và workerd từ nguồn đã kiểm tra, không phát hành output có vai trò thử. Thử nghiệm xác minh gói thủ công chạy trên runtime Cloudflare cục bộ. Toàn bộ Worker sản xuất, Firebase và các ràng buộc hạ tầng thật chưa được thử.

## Đối chiếu tĩnh ngoài luồng vẽ

Đã kiểm tra có chọn lọc trên `78e2589`. Không gọi API thật, đọc dữ liệu người dùng hay thay đổi dịch vụ bên ngoài.

| Nguồn | Nhận xét và việc cần xác minh |
| --- | --- |
| `server/src/lib/http.js` | CORS chung vẫn phản chiếu nhiều origin và có thể trả `Access-Control-Allow-Credentials` trên tuyến khác. Tuyến GeoLab có bộ lọc riêng áp dụng cả lỗi. Cần kiểm kê ứng dụng và cách cấp token trước khi thay chính sách chung. Chưa chứng minh có rò rỉ dữ liệu. |
| `website/Manage/firestore-rules.txt` | Tệp trong kho cho phép đọc công khai `config/main`, `feedbacks` và `daily_questions` tại dòng 27, 40 và 84. Chỉ để dữ liệu công khai trong các tài liệu đó. Kiểm tra quy tắc thực tế trên emulator với dữ liệu giả trước phát hành. Chưa xác nhận bộ quy tắc đang vận hành. |
| Phụ thuộc và quyền | 172 mục có URL trong `extension/package-lock.json` dùng HTTPS của npm và có SHA-512. Không mục nào đánh dấu `hasInstallScript`. Manifest đầy đủ có 6 khai báo host, không có `<all_urls>` trong trường đó. Kết quả không chứng nhận các gói an toàn. |
| Worker | `server/package.json` dùng `wrangler ^3.100.0`, không có `server/package-lock.json` trong cây đã kiểm. `wrangler.toml` và fixture cùng ngày tương thích và cờ Node. Trước build chính thức cần khóa phiên bản, rà phụ thuộc và kiểm tra bindings. Không chạy `npm audit` qua mạng hoặc triển khai. |

## Điều kiện trước khi dùng ngoài thử nghiệm

- Khi trang quản trị nằm ở origin khác Worker, xác nhận origin HTTPS thật có trong `WEB_ORIGINS`. Có thể cấu hình riêng `GEOLAB_ADMIN_ORIGINS` bằng danh sách origin phân cách bằng dấu phẩy. Giá trị này thay danh sách mặc định, không hỗ trợ wildcard. Dùng Bearer rõ ràng, không dựa vào cookie. Lệnh không kèm Origin vẫn phải được phân quyền.
- Xác minh hạn mức ở gateway nếu cần giới hạn tổng trên nhiều máy. Hạn mức trong Worker chỉ bảo vệ bước biên dịch sau xác thực.
- Chromium đầy đủ bị chặn khi khởi tạo hồ sơ do AF_UNIX. Cần thử unpacked trong hồ sơ sạch với chính sách mặc định. Không hạ CSP hay cơ chế bảo vệ của Chrome.
- Kiểm tra [giấy phép GeoGebra](https://www.geogebra.org/license) trước khi thương mại hóa hoặc phân phối. Không đưa bộ đệm hoặc bản thư viện vào gói. Nguồn chính thức có thể thay đổi sau lần thử nghiệm.
- Phần CORS mặc định của các tuyến khác và các tính năng tự động bên ngoài đường thủ công không được chỉnh trong đợt này. Nên kiểm kê origin hợp lệ theo từng ứng dụng trước khi thay chính sách chung.

[Ma trận kiểm thử](TEST_MATRIX.md) · [Checkpoint](CHECKPOINT.md)
