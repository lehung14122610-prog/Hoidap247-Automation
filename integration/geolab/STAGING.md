# GeoLab · Kiểm thử biệt lập trên máy mới

Dùng checkout được cấp quyền trên `integration/geolab-release`, dữ liệu giả và hồ sơ trình duyệt mới. Không dùng tài khoản, mã bí mật hoặc dữ liệu người thật. Không chạy lệnh triển khai. [Điều kiện phát hành](../../COMMERCIAL_READINESS.md) và [hướng dẫn dùng ZIP](MANUAL_WINDOWS.md) là hai tài liệu riêng.

## 1. Xác nhận mã và thiết lập máy

Ghi SHA, hệ điều hành và kiến trúc, phiên bản Node, npm, trình duyệt và Java. Mốc đã chạy dùng Node 24.24.0, npm 11.21.3, Python 3.12, Playwright 1.62.0, Pillow 13.0.0, jsonschema 4.26.0 và OpenJDK 21. Chuẩn bị thư mục kiểm thử trống. `npm ci` thay thế node_modules ở thư mục đích.

```powershell
git rev-parse HEAD
node --version
npm --version
npm --prefix server ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm --prefix server run test:geolab:staging --ignore-scripts
node --test --test-reporter=spec "integration/geolab/*.test.mjs" "server/test/geolab-manual.test.js" "geometry-lab-v2/tests/*.test.mjs"
python geometry-lab-v2/tests/schema_check.py
python integration/geolab/schema_test.py
```

Kỳ vọng Worker ghi nhận 102 bản vẽ và 32 đầu vào tự soạn, site kiểm tra hình vuông. Không cộng số lần chạy lại thành số bản vẽ. Ghi lỗi nguyên trạng nếu thiếu mã hoặc sai ngày tương thích. Không tự tạo popup.js hay thay thế bằng tệp giả cho ca hồi quy của tiện ích chính.

## 2. Vai trò và hồ sơ với Firestore Emulator

Đây là cổng thử bổ sung, dùng Firestore Emulator và bộ chuyển đổi dữ liệu thật, danh tính ký bằng khóa tạm chỉ có ý nghĩa trong tiến trình thử. Bộ luật tạm chỉ cho phép thao tác trên một số hồ sơ giả được tạo ngẫu nhiên. Không kết nối Firebase của Hưng, không dùng Firebase CLI login. Không sao chép bộ luật hoặc adapter vào bất kỳ môi trường triển khai nào.

Dùng [metadata Firebase Tools v15.2.1](https://github.com/firebase/firebase-tools/blob/v15.2.1/src/emulator/downloadableEmulatorInfo.json). Nếu có quyền sử dụng công cụ thử, lưu [JAR 1.20.2 từ nhà cung cấp](https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.20.2.jar) bên ngoài kho và ngoài ZIP. Đối chiếu SHA-256 trước khi chạy. Không lấy bản khác rồi đổi tên.

```powershell
$jar = '..\cloud-firestore-emulator-v1.20.2.jar'
if ((Get-FileHash -LiteralPath $jar -Algorithm SHA256).Hash -ne '4a117fc297b1441eac1b7756e80442e86ef88865b9e3caf6f59eabf83da574f8') { throw 'Sai SHA-256' }
java -version
node integration/geolab/firestore-stage.mjs $jar
```

Tìm dòng `PASS Firestore Emulator 1.20.2` và 6 ca thành công. Core test dùng Worker và luồng phân quyền thật với nhà cung cấp danh tính giả. Một tài khoản chưa có hồ sơ hoặc chỉ có Pro phải nhận 403, contributor nhận 200, bị khóa hoặc mất vai trò nhận 403 sau khi xóa cache, cấp lại vai trò nhận 200. Xác minh hồ sơ thứ hai không thay đổi. Tiến trình chỉ nghe trên 127.0.0.1 và tự dừng. Nếu cần dừng thủ công, chỉ dừng tiến trình thử của mình. Nhà cung cấp danh tính thật, IAM, luật thật và thu hồi liên vùng vẫn là các cổng riêng.

## 3. ZIP và Chrome MV3 trên Windows

1. Kiểm tra checksum và giải nén theo [MANUAL_WINDOWS.md](MANUAL_WINDOWS.md). Ghi nhận `node launcher.mjs verify`. Mở `Start-GeoLab.cmd`, kiểm tra trang 127.0.0.1:4173 và chế độ nháp. Nếu bị tổ chức chặn, ghi BLOCKED. Không tắt chính sách hoặc sandbox.
2. Trên hồ sơ Chrome sạch, chỉ nạp thư mục `extension` của gói thử. Kiểm tra MV3, tên GeoLab v2 · Thử nghiệm thủ công, phiên bản `2.1.0.2`, ID `kkopfjhnjgohcbchcpkkkodaihkaojpp`. Không có quyền host, background hoặc content script. Mở từ biểu tượng, bấm liên kết trong popup. URL phải thuộc chính tiện ích và kết thúc bằng `/geolab/index.html`. Nếu URL là HTTP, chỉ ghi kết quả web.
3. Đổi qua bốn nhóm, kiểm tra nháp 2D, đồ thị và 3D. Mở JSON sai rồi đúng. Dữ liệu cũ phải còn khi tệp sai. Chọn lưu ra ngoài thư mục chương trình và mở lại. Chế độ nháp và khung lỗi đều phải khóa duyệt và tải. Nếu có lỗi mạng cục bộ, ghi nguyên văn mã lỗi và thử riêng bản web. Không cấp ngoại lệ bảo mật để làm xanh báo cáo.
4. Sau khi xác minh quyền và nguồn GeoGebra, làm theo phần thử có mạng trong hướng dẫn Windows. Chỉ dựng dữ liệu giả. Duyệt thủ công, mở PNG, mở lại GGB rồi đối chiếu tọa độ, nhãn và dấu. Sửa JSON phải hủy lần duyệt. Ghi riêng từng nhóm thành công, thất bại hoặc chưa thử. Không dùng lại kết quả của SHA cũ.
5. Gỡ tiện ích thử, dừng cửa sổ launcher, khôi phục bản sao JSON sang tệp mới. Không ghi đè dữ liệu gốc.

Bộ thử tự động sau kiểm tra mã từ checkout trên Chromium hỗ trợ nạp tiện ích. Nó tạo profile thử riêng. Dùng đường dẫn tuyệt đối đến Chromium đầy đủ được phê duyệt. Hỗ trợ dòng lệnh nạp tiện ích tùy bản Chromium. Không đồng nhất kết quả với phiên nạp ZIP bằng tay.

```powershell
python integration/geolab/browser_test.py --browser $Chromium --site --faults --esbuild .\server\node_modules\@esbuild\win32-x64\esbuild.exe
```

Nếu chỉ có headless-shell, thêm `--mirror` và ghi **HTTP**. Không dùng kết quả này thay cho MV3. `kit_smoke.py` cũng chỉ kiểm tra HTTP. Linux hiện tại không có Chromium đầy đủ phù hợp, lần thử trước dừng ở AF_UNIX.

## 4. Trang quản trị và xác thực trước phát hành

Chỉ nghiệm thu trên bản staging được phép, tách khóa, nguồn dữ liệu, chủ thể và hạn mức khỏi ứng dụng hoạt động. Không đưa token vào báo cáo. Các bước dưới đây còn chờ staging đầy đủ.

- Người chưa đăng nhập không có công cụ kiểm tra quản trị. Gửi trực tiếp yêu cầu thử thiếu xác thực nhận 401. User, Pro và tài khoản bị khóa nhận 403. Contributor hợp lệ nhận bản tóm tắt. Không cấp quyền theo cú pháp email hay cờ Pro.
- Không tự gửi nội dung khi mở trang. Thử JSON sai, mạng ngắt, timeout, đăng xuất và đăng nhập tài khoản khác trên cùng tab khi có yêu cầu treo. Đảm bảo JSON cũ và nút đã duyệt không theo sang phiên mới. Sự kiện xác thực lại luôn đưa ô nhập về mẫu. Lưu bản riêng trước khi chuyển phiên.
- Kiểm tra hai UID tách biệt. Sau 60 lượt trong một phút của một UID, lần kế nhận 429 cùng Retry-After, kể cả khi làm mới token. Kiểm tra nhiều vùng trước khi coi đây là chính sách toàn cục. Xác minh thu hồi quyền ở cả các isolate khác.
- Đối chiếu nguồn trang quản trị, CORS, cache và phản hồi lỗi. Chỉ báo PASS khi có bằng chứng cho Firebase Auth, luật dữ liệu thực tế, thay đổi vai trò, hoàn tác và quyền phân phối sản phẩm.

Biên bản cần ghi SHA mã, SHA-256 ZIP, hệ điều hành, phiên bản Chrome, từng đầu vào thử, kết quả dự kiến, quan sát, trạng thái PASS/BLOCKED/FAIL, vị trí log đã lọc và người kiểm tra. Không ghi thông tin định danh hoặc khóa phiên.
