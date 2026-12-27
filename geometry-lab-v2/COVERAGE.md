# Phạm vi đã kiểm tra

GeoLab biên dịch dữ kiện có cấu trúc. Bộ tham chiếu gồm 82 bài, cả 82 đều đã xuất PNG và mở lại GGB qua applet. Thư viện Python `jsonschema` đối chiếu thêm từng bài với cả schema chung và bản thu gọn từ 1.077 đến 3.933 byte. Mỗi hàng dưới đây nêu các bài tham chiếu trong danh sách chọn. Người học vẫn cần đối chiếu bài gốc và duyệt ảnh trước khi tải. Các bài này không đánh giá năng lực của mô hình AI.

| Nhóm và số bài | Phép dựng đã thử | Mức kiểm chứng |
| --- | --- | --- |
| Cơ bản 1–6, 14–15 | Tam giác thường, vuông, cân, đều, ba cạnh, đường cao, trung tuyến, phân giác, trọng tâm, tâm ngoại tiếp | Node và applet |
| Cơ bản 7–10 | Chữ nhật, vuông, thang, bình hành | Node và applet |
| Cơ bản 11–13 | Đường tròn, đường kính, hai nhánh giao, song song và vuông góc | Node và applet |
| Nâng cao 1–5 | Hai tiếp điểm, dây tiếp điểm, nội tiếp, ngoại tiếp, trực tâm, trung trực, tam giác góc–cạnh–góc và cạnh–góc–cạnh, ghi góc, hai góc bằng nhau | Node và applet |
| Nâng cao 6–10 | Vuông cân, thoi, diều, thang cân, thang vuông | Node và applet |
| Nâng cao 11–12 | Lục giác đều, tam giác lồng, đa giác lõm, diện tích | Node và applet |
| Nâng cao 13–14 | Dây, cung lớn, quạt nhỏ, tiếp tuyến và đường đối cực | Node và applet |
| Nâng cao 15–16 | Đối xứng trục, đối xứng tâm, tịnh tiến, quay, vị tự, véc-tơ, đường gấp khúc | Node và applet |
| Nâng cao 17–18 | Số đo cạnh, dấu song song theo nhóm, đơn vị và dấu phẩy thập phân | Node và applet |
| Đồ thị 1–3, 11 | Đường thẳng, bậc hai, bậc ba, nghiệm, hai giao điểm, tiếp tuyến, trục và lưới | Node và applet |
| Đồ thị 4–9 | Hữu tỉ, hai tiệm cận khai báo riêng, căn trên đoạn, trị tuyệt đối, sin, cos, tan, logarit và hàm mũ | Node và applet |
| Đồ thị 10 | Tô miền giới hạn bởi hai hàm trên đoạn đóng | Node và applet |
| Đồ thị 12–16 | Elip, hypebol, parabol, tiêu điểm, tiếp tuyến, đường nghiêng, giao với đường thẳng, đường tròn trên hệ trục | Node và applet |
| Đồ thị 17–19 | Miền tam giác đóng, nửa mặt phẳng mở và hệ có hai loại biên. Đối chiếu [21 điểm](tests/region-values.json) khi mở lại các bất phương trình | Node và applet |
| Đồ thị 20–22 | Đường tham số elip, cycloid, hoa thị cực, điểm theo t và đối chiếu tọa độ | Node và applet |
| Đồ thị 23–24 | Hàm từng đoạn, bước nhảy, khoảng trống, biên mở/đóng, điểm tại hoành độ xác định | Node và applet |
| Biên đồ thị | Kiểm tra 64 khung cắt miền nghiêng, chặn hệ suy biến, cú pháp lạ, cây giả, chỗ gián đoạn, giao mơ hồ, tô ngược, tiếp tuyến không duy nhất, 120 cấu hình cắt conic | Node |
| Không gian 1–6 | Lập phương, hộp chữ nhật, lăng trụ đứng, lăng trụ xiên, chóp và tứ diện đều, đường cao, dấu vuông góc, đường chéo, thể tích | Node và applet 3D |
| Không gian 7–9 | Khối trụ, nón và cầu. Mặt cắt song song với đáy của trụ và nón. Đường tròn cắt cầu | Node và applet 3D |
| Không gian 10–12 | Thiết diện tam giác và lục giác của lập phương, thiết diện vuông của chóp, kiểm tra diện tích | Node và applet 3D |
| Không gian 13–16 | Oxyz, giao đường và mặt, giao tuyến hai mặt, giao hai mặt cầu, hai giao điểm của cát tuyến với cầu | Node và applet 3D |
| Không gian 17–18 | Véc-tơ, quay quanh trục, đối xứng mặt phẳng, chóp từ tọa độ, hình chiếu vuông góc | Node và applet 3D |
| Không gian 19–22 | Hình chữ nhật khi cắt dọc trụ, tam giác qua đỉnh nón, elip cắt xiên trụ và nón. Đối chiếu lại diện tích hai elip sau khi mở GGB | Node và applet 3D |
| Không gian 23–25 | Số đo hình hộp, bát diện đều, chóp cụt, mặt của khối đa diện lồi và thiết diện | Node và applet 3D |
| Biên 3D | 200 mặt cắt qua tâm lập phương, 2.560 điểm trên 80 elip cắt hai loại khối có trục xiên, góc giữa đường và mặt, kiểm tra điểm trùng, đường chéo nhau, sai nhánh, mặt không đồng phẳng, mặt tiếp xúc, lệnh giả | Node |
| Biên hình phẳng | Tỉ số âm, đỉnh đều theo chỉ số, nửa đường tròn có hướng, từ chối cung mơ hồ, cạnh tự cắt, tiếp điểm ngoài đoạn, trục chọn nhầm, góc sai, tham chiếu vòng, chèn lệnh | Node |

Đồ thị hỗ trợ hàm một biến, hàm từng đoạn, đường tham số với hai thành phần liên tục hữu hạn, tô giữa hai hàm trên đoạn đóng và giao từ 1 đến 12 nửa mặt phẳng có phần trong nhìn thấy. Chưa có bộ giải bất phương trình tổng quát, giao hai conic/đường tham số tùy ý, bộ tìm nghiệm/giao/tiếp tuyến tổng quát cho hàm từng đoạn, ký hiệu tự động cho lỗ gián đoạn hoặc tiệm cận. Nét cong bản nháp được lấy mẫu. Với dao động nhanh, điểm gián đoạn hoặc điều kiện biên, cần đối chiếu với miền xác định ban đầu.

**Applet 3D** kiểm tra phép chiếu vuông góc trong khung 3D thật, kích thước PNG và tọa độ XYZ của điểm sau khi mở lại GGB. Đã đối chiếu cỡ chữ, kích thước điểm ở 1× và 2× trong GGB, đồng thời mô phỏng trường hợp thiếu WebGL và mất mạng để kiểm tra khóa tải. Nét khuất do GeoGebra tự quyết định. Khối đa diện lồi từ 4–24 đỉnh xuất theo các đa giác mặt bản địa; có kiểm tra diện tích mặt trong applet và thể tích ở kernel. Chưa hỗ trợ đường cắt xiên bị vành đáy chặn tạo cung, khối lõm, mặt tham số tùy ý, hay nhãn tự bám khi xoay. Trình duyệt cần WebGL.

**Node** có 203 ca kiểm thử, gồm 57 ca hồi quy của bản đầu. Bộ này kiểm tra dữ kiện và bộ biên dịch. Một số bài kiểm thử lỗi dùng API giả. **Applet** là thao tác qua giao diện trên Chromium 156, GeoGebra Classic 5.4.936.0, tải PNG và GGB sau duyệt, kiểm tra kích thước PNG, đối tượng, tỉ lệ hai trục rồi mở lại GGB trong một applet mới. Riêng các hàm, 47 phép kiểm tra độc lập so sánh giá trị và miền sau khi mở lại với [bảng số tham chiếu](tests/graph-values.json). 18 giá trị tọa độ độc lập được đối chiếu trên ba đường tham số đã mở lại. Nhãn và số đo của toàn bộ 82 bài được kiểm tra va chạm bố cục trên cả ba khung (246 cấu hình). Mỗi bài chọn một tổ hợp khung và độ phân giải, chưa thử mọi tổ hợp.

Xem [bài cơ bản](examples.mjs), [bài nâng cao](plane-examples.mjs), [bài đồ thị](graph-examples.mjs), [bài 3D](space-examples.mjs), [kiểm thử giao diện](tests/browser.py) và [cách chạy](README.md). Đa giác đều nhận 3–24 đỉnh. Bản xuất cố định tọa độ đã tính. Cảnh có nhiều nhãn, góc nhỏ hoặc gần suy biến cần kiểm tra trực quan. Không nhận đầu vào tùy ý như mã lệnh hoặc trang web.
