# Geometry Lab v2

Dựng hình phẳng, đồ thị, đường conic và hình không gian với GeoGebra, dành cho người học và giáo viên tự nhập dữ liệu, xem trước và duyệt từng bản xuất. Thư mục này hoạt động độc lập. Không cần tài khoản, khóa API, tiện ích trình duyệt hay máy chủ của dự án chính.

[Phạm vi và mức kiểm thử](COVERAGE.md) · [Prompt tổng quát](SYSTEM_PROMPT.md) · [Chọn nhóm](ROUTER.md) · [JSON Schema](schema.json)

| Nhóm | Hướng dẫn | Ví dụ có sẵn |
| --- | --- | --- |
| Hình phẳng cơ bản | [Đầy đủ](BASIC_PROMPT.md) · [Rút gọn](MINI_PROMPT.md) | [15 bài](examples.mjs) |
| Hình phẳng nâng cao | [Đầy đủ](PLANE_PROMPT.md) · [Rút gọn](PLANE_MINI.md) | [18 bài](plane-examples.mjs) |
| Đồ thị và conic | [Đầy đủ](GRAPH_PROMPT.md) · [Rút gọn](GRAPH_MINI.md) | [24 bài](graph-examples.mjs) |
| Hình không gian 3D | [Đầy đủ](SPACE_PROMPT.md) · [Rút gọn](SPACE_MINI.md) | [25 bài](space-examples.mjs) |

## Dùng ngay

Cần Node.js 20 trở lên và trình duyệt hiện đại. Mở terminal tại thư mục gốc của nhánh rồi chạy hai lệnh sau.

```sh
cd geometry-lab-v2
node serve.mjs
```

Mở [Geometry Lab trên máy](http://127.0.0.1:4173/). Không cần cài gói npm. Nếu cổng đang bận, chạy `node serve.mjs 5173` rồi mở địa chỉ được in ra. Nhấn Ctrl+C để dừng. Hãy dùng máy chủ này để hai phần của ứng dụng chạy trên hai cổng riêng.

1. Chọn nhóm rồi chọn **Bài mẫu**, mở tệp JSON hoặc dán mô tả vào ô **Dữ liệu JSON**. Sửa trực tiếp để xem bản nháp, cảnh báo và các điều kiện được kiểm tra.
2. Nếu cần AI, chọn mẫu gần với bài toán rồi mở **Prompt cho AI**. Bản **Rút gọn** kèm đúng ví dụ có sẵn đang chọn. Bản **Đầy đủ** mô tả phép dựng của nhóm đang chọn. Bản **Tổng quát** tự phân nhóm theo đề. Bản **Giúp chọn nhóm** chỉ gợi ý tên nhóm để người dùng chọn thủ công. Sao chép hướng dẫn vào trường hệ thống của công cụ bạn dùng và gửi đề toán trong tin nhắn riêng. Dán kết quả JSON trở lại. Có thể bỏ qua bước này.
3. Chọn khung ngang, vuông hoặc dọc và độ phân giải 1× hoặc 2×. Bấm **Dựng bằng GeoGebra**. Bước này cần kết nối tới máy chủ chính thức của GeoGebra.
4. Bấm **Xem ảnh gốc** để kiểm tra nhãn và ký hiệu. Đối chiếu với đề, đánh dấu đã kiểm tra rồi tải PNG hoặc `.ggb`. Sửa JSON, đổi khung hay độ phân giải sẽ hủy lượt duyệt. Khi mất mạng, vẫn có thể sửa bản nháp và lưu JSON.
5. Giữ JSON để chỉnh sửa sau này. Tệp `.ggb` lưu một bản dựng với điểm cố định, các cạnh và nhãn, không bảo toàn toàn bộ quan hệ khi kéo thả.

## Mở từ tiện ích hoặc trang quản trị

Bản thử nghiệm MV3 dành riêng cho dựng hình. Từ **gốc kho mã**, dùng Node.js 24 và một đường dẫn đầu ra mới bên ngoài kho. Ví dụ dưới đây dùng thư mục cùng cấp với kho mã.

```sh
node extension/build.js --geolab-only ../geolab-manual
node geometry-lab-v2/serve.mjs
```

1. Trong một hồ sơ Chrome thử nghiệm, mở `chrome://extensions`, bật **Developer mode**, chọn **Load unpacked** và chọn thư mục `geolab-manual`. Không cài tệp ZIP của tiện ích đầy đủ.
2. Bấm biểu tượng thử nghiệm rồi chọn **GeoLab v2 · Dựng hình thủ công**. Bản thử có ID riêng, chỉ chứa trình biên tập và không cần quyền truy cập trang web. Trong bản đầy đủ, liên kết này nằm ở thanh bên. Mã nguồn thanh bên chưa đóng gói mở bản web trên cổng 4173.
3. Trình biên tập đã đóng gói có thể kiểm tra bản nháp khi chưa chạy máy chủ. Để xuất bằng GeoGebra, giữ máy chủ cục bộ đang chạy ở cổng mặc định 4173 và 4174. Chỉ dùng bộ kết xuất do bạn vừa khởi chạy. Nếu cổng bị chiếm, dừng lại và kiểm tra tiến trình. Khi Chrome không cho mở khung cục bộ, chọn **Lưu JSON**, mở bản web do chính bạn khởi chạy và chọn **Mở JSON**. Không hạ chính sách bảo mật của trình duyệt.
4. Trong bảng quản trị, người có quyền cộng tác viên trở lên có thể mở GeoLab hoặc bấm **Kiểm tra JSON**. Chỉ thao tác kiểm tra mới gửi nội dung ô nhập đến Worker qua phiên đăng nhập hiện có. Máy chủ trả số liệu kiểm tra. Khi hợp lệ, chọn **Tải JSON đã kiểm tra** rồi mở tệp đó trong GeoLab. Trang mở GeoLab không kèm thông tin đăng nhập hay nội dung đề trong URL.

**Giấy phép.** Bản tích hợp phục vụ thử nghiệm giáo dục phi thương mại. Gói MV3 không chứa thư viện GeoGebra. Việc sử dụng ứng dụng nhúng vẫn tuân theo [giấy phép GeoGebra](https://www.geogebra.org/license). Cần xác nhận giấy phép phù hợp với GeoGebra trước khi dùng thương mại, kể cả trong gói dịch vụ trả phí. Chưa phê duyệt phát hành công khai hoặc đưa lên cửa hàng tiện ích.

## Các tệp đã xuất

Mỗi bộ đi từ JSON qua trình duyệt tới GeoGebra. Nhấn liên kết PNG để xem ngay, hoặc tải tệp GGB và mở trong GeoGebra Classic. Thay đổi dữ kiện bằng cách mở JSON trong GeoLab.

| Bài | Dữ kiện | Ảnh GeoGebra | Tệp dựng |
| --- | --- | --- | --- |
| Hai tiếp tuyến từ điểm ngoài | [JSON](samples/tiep-tuyen.json) | [PNG](samples/tiep-tuyen.png) | [GGB](samples/tiep-tuyen.ggb) |
| Miền giữa y = x² và y = 4 | [JSON](samples/mien-to.json) | [PNG](samples/mien-to.png) | [GGB](samples/mien-to.ggb) |
| Hệ bất phương trình có biên mở và đóng | [JSON](samples/mien-nghiem.json) | [PNG](samples/mien-nghiem.png) | [GGB](samples/mien-nghiem.ggb) |
| Thiết diện lập phương qua B, D, A1 | [JSON](samples/thiet-dien.json) | [PNG](samples/thiet-dien.png) | [GGB](samples/thiet-dien.ggb) |
| Elip cắt xiên hình nón | [JSON](samples/elip-cat-non.json) | [PNG](samples/elip-cat-non.png) | [GGB](samples/elip-cat-non.ggb) |
| Tam giác vuông ghi số đo | [JSON](samples/ghi-do-dai.json) | [PNG](samples/ghi-do-dai.png) | [GGB](samples/ghi-do-dai.ggb) |
| Hoa thị cực | [JSON](samples/hoa-thi.json) | [PNG](samples/hoa-thi.png) | [GGB](samples/hoa-thi.ggb) |
| Hàm từng đoạn | [JSON](samples/ham-tung-doan.json) | [PNG](samples/ham-tung-doan.png) | [GGB](samples/ham-tung-doan.ggb) |
| Chóp cụt và thiết diện | [JSON](samples/chop-cut.json) | [PNG](samples/chop-cut.png) | [GGB](samples/chop-cut.ggb) |

![Thiết diện tam giác của khối lập phương được tô cam trong GeoGebra 3D](samples/thiet-dien.png)

### Bài hình phẳng cơ bản

Cho tam giác ABC. Kẻ đường cao AH và trung tuyến AM. Đánh dấu góc vuông ở H và BM = MC.

[Đầu vào JSON](samples/duong-cao.json) · [PNG 1800 × 1200](samples/duong-cao.png) · [Mở bằng GeoGebra](samples/duong-cao.ggb)

![Tam giác ABC có đường cao AH, trung tuyến AM và hai đoạn BM, MC bằng nhau](samples/duong-cao.png)

## Quy ước để AI chỉ cần mô tả dữ kiện

Đầu ra có `"version":1` và một `template`, danh sách `objects` hoặc cả hai. `family` nhận `geometry` (mặc định), `graph` hoặc `space`. `axes` mặc định bật cho đồ thị và tắt đối với hai nhóm hình học. Dùng số thập phân với dấu chấm, quy về cùng đơn vị trước khi nhập.

- **Minh họa** (`illustration`, mặc định cho hình phẳng và không gian) cho phép bỏ kích thước chưa biết của mẫu. Giao diện liệt kê những kích thước dùng để bố trí minh họa. Không suy ra số đo đề bài từ hình.
- **Theo số đo** (`measured`, mặc định cho đồ thị) yêu cầu đủ kích thước trong bảng. Kết quả kiểm tra đúng với dữ liệu JSON đã nhập. Ứng dụng không đọc đề tự do, nên người dùng vẫn cần phát hiện điều AI bỏ sót hoặc nhập sai.
- Nếu dữ kiện thiếu hoặc mâu thuẫn, mô hình có thể trả `{"version":1,"question":"Cạnh BC dài bao nhiêu?"}`. Giao diện dừng để hỏi lại. Không có cơ chế tự chèn dữ kiện hay gọi lại AI.
- Với đề rõ nhưng ngoài phạm vi, trả `{"version":1,"unsupported":"Chưa có phép dựng mặt xuyến."}`. Ứng dụng dừng và hiển thị lý do.
- Nếu công cụ AI hỗ trợ JSON Schema, nút **Tải schema của mẫu** trong hộp prompt giúp giới hạn kiểu phép dựng cho một bài gần giống. Tệp gọn chỉ dựa trên mẫu đóng gói, không lấy thông tin người dùng đang nhập. Dùng [schema đầy đủ](schema.json) khi cần phối hợp thêm loại phép dựng. Cả hai theo chuẩn 2020-12, không cam kết mọi dịch vụ AI nhận đủ các từ khóa của chuẩn.

Ví dụ, tam giác ABC vuông tại B có BA = 3 và BC = 4. Nối B với trung điểm AC.

```json
{
  "version": 1,
  "mode": "measured",
  "template": {"kind":"right_triangle","vertices":["B","A","C"],"base":3,"height":4},
  "objects": [
    {"id":"M","type":"midpoint","args":["A","C"]},
    {"id":"BM","type":"segment","args":["B","M"]}
  ],
  "assertions": [{"type":"length","args":["A","C"],"value":5}]
}
```

### Hình không gian

Chọn **Hình không gian · 3D**, thử **Thiết diện lục giác**, sau đó bấm **Dựng bằng GeoGebra**. Trình duyệt cần WebGL. Có thể dán dữ liệu sau để cắt một góc khối lập phương.

```json
{
  "version": 1, "family": "space", "mode": "measured",
  "template": {"kind":"cube","side":4},
  "objects": [
    {"id":"cut","type":"plane","args":["B","D","A1"],"hidden":true},
    {"id":"K","type":"section","args":["solid","cut"]}
  ],
  "assertions": [{"type":"volume","args":["solid"],"value":64}]
}
```

- Tên khối mẫu là `solid`. Khối đa diện có `base_face` là đa giác đáy. Dùng `plane` qua ba điểm để dựng mặt phẳng vô hạn. Kiểm tra [danh sách phép dựng và thứ tự tên đỉnh](SPACE_PROMPT.md) trước khi đổi mẫu. Hình hộp và lập phương được dựng như lăng trụ. Tứ diện đều là chóp có đáy tam giác đều và chiều cao được tính từ cạnh.
- Mọi phép tính diễn ra trong hệ XYZ. Mỗi điểm dùng `xyz` thay cho `xy`. Hình tùy biến có thể ghép đa giác đáy lồi với đỉnh chóp hoặc đỉnh đầu mặt trên của lăng trụ. `angle_between` kiểm tra góc nhỏ từ 0 đến 90 độ. `angle` kiểm tra góc ba điểm từ 0 đến 180 độ. Góc vuông chỉ được đánh dấu khi hai cạnh hiện và tích vô hướng phù hợp.
- Các mặt cắt phẳng của chóp và lăng trụ lấy giao điểm với các cạnh, loại điểm trùng, xếp đỉnh quanh tâm và kiểm tra đồng phẳng, lồi cùng diện tích. Với cầu, giao tuyến là đường tròn. Với trụ và nón, mặt cắt song song đáy cho đường tròn. Cắt dọc trụ song song trục được hình chữ nhật. Cắt qua đỉnh nón và một dây đáy được hình tam giác. Mặt chỉ chạm khối hoặc trùng mặt biên không tạo thiết diện.
- Khi mặt phẳng xiên tách trọn hai đầu của trụ hoặc tách đỉnh nón khỏi cả đáy, giao với mặt bên là một elip kín. GeoLab tính hai đầu trục lớn trên các đường sinh, xác nhận hai tiêu điểm, rồi tạo [elip trong GeoGebra](https://geogebra.github.io/docs/manual/en/commands/Ellipse/) từ hai tiêu điểm và một đầu trục nhỏ. Kiểm tra diện tích ngay khi dựng. Nếu mặt cắt tạo cung bị chặn bởi vành đáy, công cụ báo chưa hỗ trợ.
- Đặt `axes:true` để hiện Oxyz. `camera:[4,-7,4]` là hướng từ tâm khung tới người quan sát. Tránh hướng sát Oz. Nếu bỏ camera, ứng dụng có thể đổi góc khi thiết diện gần nhìn nghiêng. Nhãn chữ nghiêng được đặt cho hướng nhìn lúc xuất và có thể xê dịch khi quay tệp trong GeoGebra.
- Canvas dựng nhanh hình chiếu vuông góc, vẽ phác các mặt và đường bao. Nét khuất, độ trong suốt và trục chia số do GeoGebra xử lý khi xuất. Bản 3D sử dụng vùng WebGL đúng kích thước PNG. Ở 2×, bộ dựng tăng cỡ chữ, đường kính điểm và độ dày nét cùng tỉ lệ để hình dễ đọc khi thu nhỏ. Tỉ lệ, hướng nhìn và tâm khung được đọc lại từ applet. Nếu WebGL không hoạt động, sai khung hoặc ảnh trắng thì không mở khóa tải. Thử 1× khi máy thiếu bộ nhớ đồ họa.
- Xem tài liệu GeoGebra về [mặt phẳng](https://geogebra.github.io/docs/manual/en/commands/Plane/), [lăng trụ](https://geogebra.github.io/docs/manual/en/commands/Prism/), [chóp](https://geogebra.github.io/docs/manual/en/commands/Pyramid/), [cầu](https://geogebra.github.io/docs/manual/en/commands/Sphere/), [trụ](https://geogebra.github.io/docs/manual/en/commands/Cylinder/), [nón](https://geogebra.github.io/docs/manual/en/commands/Cone/) và [hướng nhìn](https://geogebra.github.io/docs/manual/en/commands/SetViewDirection/).

### Khối đa diện lồi từ tọa độ

Dùng đối tượng polyhedron nhận 4–24 đỉnh XYZ qua args, không cần thứ tự. Thích hợp cho bát diện, chóp cụt, khối lồi tùy chỉnh; mọi điểm đầu vào phải là đỉnh ngoài (không có điểm nằm giữa cạnh/mặt hoặc trong khối). Bộ dựng tìm từng mặt đỡ đồng phẳng, xếp đỉnh theo biên, kiểm tra cạnh thuộc đúng hai mặt và công thức Euler V−E+F=2, tính diện tích và thể tích bằng phân chia từ tâm trong. Sau đó có thể vẽ section và kiểm tra volume/area. GGB có các đa giác bản địa 3D; không có một đối tượng khối duy nhất, do đó thể tích được kiểm chứng ở kernel, còn diện tích mỗi mặt và thiết diện được đối chiếu trong GeoGebra.

```json
{
  "version":1,"family":"space","objects":[
    {"id":"A","type":"point","xyz":[2,0,0]},
    {"id":"B","type":"point","xyz":[0,2,0]},
    {"id":"C","type":"point","xyz":[-2,0,0]},
    {"id":"D","type":"point","xyz":[0,-2,0]},
    {"id":"S","type":"point","xyz":[0,0,2]},
    {"id":"T","type":"point","xyz":[0,0,-2]},
    {"id":"solid","type":"polyhedron","args":["A","B","C","D","S","T"]}
  ]
}
```

### Đồ thị và đường conic

Chọn **Đồ thị và conic** hoặc dán dữ liệu sau.

```json
{
  "version": 1, "family": "graph", "window": [-4,4,-1,6],
  "objects": [
    {"id":"f","type":"function","expr":"x^2"},
    {"id":"g","type":"function","expr":"4"},
    {"id":"S","type":"shade","args":["g","f"],"interval":[-2,2]},
    {"id":"A","type":"crossing","args":["f","g"],"interval":[0,3]}
  ],
  "assertions": [{"type":"on_graph","args":["A","g"]}]
}
```

- `window` là vùng nhìn mong muốn [xmin, xmax, ymin, ymax], mở rộng để hai trục cùng tỉ lệ. Khi tâm điểm sát mép, GeoLab chừa thêm lề hai phía để giữ trọn dấu chấm và nhãn. Mặc định là [-6,6,-4,4]. Bật lưới bằng `grid:true`, ẩn trục bằng `axes:false`. Điểm muốn hiện phải nằm trong khung.
- `domain` giới hạn đồ thị trên đoạn đóng, `interval` dùng cho một nghiệm hoặc một miền tô. Tối đa 8 hàm và đường tham số tổng cộng mỗi hình. Dùng x, pi, dấu nhân *, lũy thừa nguyên khác 0 từ −12 đến 12, sqrt, abs, sin, cos, tan, exp, ln. Góc trong biểu thức tính bằng radian. Xem [quy ước và ví dụ](GRAPH_PROMPT.md).
- `expression.mjs` tách biểu thức thành cây cú pháp có giới hạn số nút và độ sâu. Chỉ cây đã kiểm tra đi qua kênh tới applet. Trình dựng kiểm tra lại cây, phát hàm gốc của GeoGebra và lệnh [If](https://geogebra.github.io/docs/manual/en/commands/If/) khi cần giới hạn.
- `analysis.mjs` kiểm tra khoảng xác định và phép tính đạo hàm trên khoảng. Hiệu hai đa thức tới bậc hai được xét nghiệm trực tiếp. Trường hợp khác cần xác nhận được tính liên tục, dấu đạo hàm và điều kiện hai đầu trước khi chia đôi khoảng. Miền `shade` cần hai hàm liên tục theo đúng thứ tự trên đoạn, sử dụng [IntegralBetween](https://geogebra.github.io/docs/manual/en/commands/IntegralBetween/). Không suy diễn diện tích từ hình. Cận khoảng số thực có thể từ chối cả trường hợp đúng nếu chưa đủ cơ sở.
- `conic.mjs` dùng hệ trục cục bộ có hướng. [Elip](https://geogebra.github.io/docs/manual/en/commands/Ellipse/) và [hypebol](https://geogebra.github.io/docs/manual/en/commands/Hyperbola/) được dựng từ hai tiêu điểm và bán trục. [Parabol](https://geogebra.github.io/docs/manual/en/commands/Parabola/) dùng tiêu điểm và đường chuẩn. Có thể dựng các đường này cùng phép dựng hình phẳng, kể cả khi không ở nhóm đồ thị. Chọn nhánh giao như với đường tròn.

### Đường tham số, đường cong tọa độ cực

```json
{
  "version":1, "family":"graph", "window":[-4,4,-4,4],
  "objects":[{"id":"R","type":"parametric","xexpr":"3*cos(3*t)*cos(t)",
    "yexpr":"3*cos(3*t)*sin(t)","interval":[0,6.283185307]}]
}
```

Biểu thức xexpr, yexpr dùng biến t và cùng ngữ pháp số học với expr. Với đường cực r=r(t), viết xexpr=r(t)*cos(t), yexpr=r(t)*sin(t) (thay biểu thức r thật). Cận khoảng là số; ví dụ trên dùng 2π gần đúng. Đường phải có điểm hữu hạn trên cả đoạn đã khai báo; bộ kiểm tra khoảng có thể từ chối nếu không xác nhận được. Tạo điểm bằng point_at_parameter với args:[curve ID] và t, kiểm tra bằng on_parametric với args:[point ID, curve ID] và t. PNG/GGB được dựng bằng GeoGebra Curve, không phải nối đoạn của bản nháp. Giao điểm tự động giữa hai đường tham số chưa có; chọn điểm theo tham số đã biết.

### Hàm từng đoạn có biên riêng

```json
{
  "version":1,"family":"graph","window":[-4,4,-3,7],
  "objects":[{"id":"f","type":"piecewise","pieces":[
    {"expr":"x+1","interval":[-3,0],"leftClosed":true,"rightClosed":false},
    {"expr":"x^2+2","interval":[0,2],"leftClosed":true,"rightClosed":true}
  ]}]
}
```

Các nhánh phải tăng theo x, tối đa 12, không chồng miền; được phép có khoảng trống. Biên mở/đóng lưu bằng điều kiện If của GeoGebra và biểu tượng rỗng/đặc tại giá trị biểu thức hữu hạn. Hỗ trợ point_at và on_graph, kiểm tra giá trị tại biên, điểm giữa và khoảng trống bằng GeoGebra. Không tự suy ra giới hạn hữu hạn nếu biểu thức vô định ở ngay đầu mút; không tự tìm nghiệm hoặc giao điểm cho toàn hàm từng đoạn.

### Miền nghiệm của hệ bậc nhất

Trong nhóm **Đồ thị và conic**, chọn **Hệ có biên mở và đóng**. Ví dụ dưới đây tô giao của x ≥ 0, y ≥ 0 và x + y < 4. Hai trục thuộc biên đóng, cạnh xiên là biên mở.

```json
{
  "version": 1, "family": "graph", "window": [-2,6,-2,6],
  "objects": [
    {"id":"R","type":"inequality","constraints":[
      {"a":1,"b":0,"op":">=","c":0},
      {"a":0,"b":1,"op":">=","c":0},
      {"a":1,"b":1,"op":"<","c":4}
    ]},
    {"id":"A","type":"point","xy":[2,2]}
  ],
  "assertions": [{"type":"outside_region","args":["A","R"]}]
}
```

- Mỗi dòng là `a·x + b·y op c` với `op` thuộc `<`, `<=`, `>`, `>=`. Một đối tượng lấy giao của 1–12 nửa mặt phẳng. Hệ số khác 0 có trị tuyệt đối từ 0,000001 đến 10.000 và tối đa 9 chữ số thập phân. Dùng `in_region` hoặc `outside_region` để kiểm tra một điểm. Đặt `fill` từ 0,02 đến 0,65 để đổi độ đậm.
- `region.mjs` cắt đa giác theo từng nửa mặt phẳng để vẽ nháp và tìm điểm đối chiếu nằm trong, ngoài miền. Cần thấy biên và phần trong đủ rộng. Nếu miền rỗng, chỉ còn điểm hay đường, quá mỏng hoặc không nằm trong khung, ứng dụng sẽ báo để kiểm tra lại hệ và `window`.
- Tệp GGB chứa [bất phương trình GeoGebra](https://geogebra.github.io/docs/manual/en/Inequalities/) theo từng hệ, giữ nguyên dấu nghiêm ngặt và miền không bị chặn khi đổi khung. Chưa hỗ trợ phép hợp, hệ phi tuyến hoặc tối ưu hóa hàm mục tiêu.

### Mười mẫu cơ bản

Tên mặc định theo thứ tự ABC hoặc ABCD. `vertices` đổi tên theo vị trí. Đỉnh vuông của tam giác vuông và đỉnh cân là **đỉnh thứ nhất**. `edge_1`, `edge_2`, … lần lượt nối hai đỉnh liên tiếp, khép kín về đỉnh đầu.

| kind | Kích thước hoặc quy ước |
| --- | --- |
| `triangle` | `base` = BC, `height` từ A, `offset` là hoành độ của A khi B ở gốc, C ở bên phải |
| `triangle_sss` | `sides` theo thứ tự AB, BC, CA. Luôn cần cả ba cạnh |
| `right_triangle` | `base` = AB, `height` = AC |
| `isosceles_triangle` | `base` = BC, `height` từ A |
| `equilateral_triangle`, `square` | `side` là cạnh |
| `rectangle` | `base` = AB, `height` = BC |
| `parallelogram` | `base` = AB, `height` là chiều cao, `offset` là độ lệch ngang từ A tới D |
| `trapezoid` | Như hình bình hành, thêm `top` = CD |
| `circle` | `radius`, tâm `center` mặc định O, điểm `through` mặc định A bên phải. Có sẵn `circle_base` và `radius_base` |

Xem thêm [hướng dẫn nâng cao](PLANE_PROMPT.md) cho 8 mẫu bổ sung, các phép biến hình, đường tròn, cung, quạt, đa giác và ký hiệu số đo góc.

### Phép dựng cơ bản

Mỗi đối tượng có `id` riêng, `type` và các trường đúng kiểu. Tên dài 1–16 ký tự, bắt đầu bằng chữ Latin, sau đó có thể dùng chữ Latin, số và dấu gạch dưới. Tùy chọn `hidden:true` ẩn đối tượng dựng phụ. `aux:true` dùng nét phụ. Các tham chiếu có thể xuất hiện trước định nghĩa.

| type | Dữ liệu |
| --- | --- |
| `point` | `xy:[x,y]`, không có `args` |
| `segment`, `line`, `ray`, `midpoint` | `args` gồm hai điểm. Tia xuất phát từ điểm đầu |
| `point_on_segment` | Hai điểm và `ratio` từ 0 đến 1 tính từ điểm đầu |
| `parallel`, `perpendicular`, `foot` | Một điểm và một đường. Chân vuông góc tính trên đường thẳng chứa đoạn hoặc tia |
| `centroid`, `circumcenter` | Ba đỉnh của tam giác |
| `angle_bisector` | Ba điểm, đỉnh góc ở giữa. Kết quả là tia phân giác trong |
| `circle` | Tâm và điểm trên đường tròn, hoặc chỉ tâm kèm `radius` |
| `intersection` | Hai đối tượng đường thẳng, tia, đoạn hoặc đường tròn. Tôn trọng miền của mỗi đối tượng |

Một giao điểm thì bỏ `choice` hoặc dùng `unique`. Hai nghiệm phải chọn `upper`, `lower`, `left` hoặc `right` trên trục phân biệt được chúng. Nếu đã biết giao điểm A, thêm `"choice":"other","except":"A"`. Hai đường cùng giá đỡ cần được xử lý riêng. Bộ dựng từ chối giao điểm không xác định.

### Điều kiện, ký hiệu và giới hạn

Đã hỗ trợ đường song song có ký hiệu một, hai hoặc ba mũi tên và số đo chiều dài trên cạnh thật. Ví dụ marks gồm {"type":"length","args":["A","B"],"value":4,"unit":"cm"}. Trong không gian giá trị được kiểm tra theo tọa độ XYZ, không lấy độ dài từ ảnh chiếu. Chiều dài phải khớp dữ kiện, cùng đơn vị và đặt trên đoạn/cạnh đã vẽ. Nhãn số đo được đặt riêng để giảm che nét.

`assertions` dùng để kiểm tra, không di chuyển điểm để ép điều kiện đúng. Có thể kiểm tra độ dài, góc theo độ, vuông góc, song song, thẳng hàng, trung điểm, bằng nhau, thuộc đường hoặc đường tròn. `on_line` tôn trọng miền của đường được tham chiếu, `on_segment` yêu cầu đúng loại đoạn. Một số mẫu có ký hiệu mặc định. `marks` thay toàn bộ danh sách đó, `marks:[]` bỏ ký hiệu.

- `{"type":"right_angle","args":["A","H","B"]}` vẽ dấu vuông tại H sau khi kiểm tra AH vuông góc HB.
- `{"type":"equal_length","args":["B","M","M","C"],"group":1}` đặt vạch cho hai đoạn bằng nhau. Nhóm 1–3 dùng một, hai hoặc ba vạch. Cả nhóm phải cùng độ dài, các đoạn phải được vẽ.
- Tối đa 40.000 ký tự, 100 đối tượng kể cả phần mở rộng mẫu, 100 điều kiện và 30 ký hiệu. Tọa độ trong khoảng ±10.000 và kích thước nhập từ 0,0001 đến 10.000.
- [JSON Schema](schema.json) mô tả cấu trúc. Việc tham chiếu, kích thước bắt buộc ở chế độ đo, tính duy nhất của giao điểm và quan hệ toán học được kiểm tra thêm khi dựng. Phép tính dùng số thực với sai số xấp xỉ 10⁻⁸. Hình gần suy biến hoặc quá nhiều nhãn có thể cần đổi đơn vị, ẩn điểm phụ hay tách thành hai hình.
- Hình nháp Canvas phục vụ chỉnh sửa nhanh. Kiểu chữ, vạch chia trục và nét vẽ có thể khác bản xuất. Ảnh được duyệt là chính PNG tạo bởi GeoGebra.

## Kiến trúc và quyền riêng tư

1. `contract.mjs` phân tích JSON, phát hiện khóa trùng và kiểm tra trường theo từng biến thể. `schema.json` được xuất từ cùng định nghĩa.
2. `dependencies.mjs` giải quyết tham chiếu dùng chung. `construction.mjs`, `plane.mjs`, `graph.mjs`, `conic.mjs` và `space-model.mjs` kiểm tra dữ kiện trong từng hệ tọa độ. `space-math.mjs` tính hình 3D trước khi `space-layout.mjs` chiếu lên khung. `layout.mjs` giữ cùng tỉ lệ hai trục, thử nhiều vị trí nhãn và tính vạch ký hiệu.
3. `manual.mjs` dùng chung cho giao diện và tuyến kiểm tra của Worker. Nó đối chiếu kế hoạch do `geometry.mjs` tạo với dữ liệu đã loại bỏ chuỗi lệnh. `prompt-schema.mjs` tách các phép dựng trong bài mẫu thành schema gọn trước khi người học tải về. `commands.mjs` ghép lệnh GeoGebra từ loại đối tượng được hỗ trợ, tọa độ số và tên đã kiểm tra. Không nhận câu lệnh do mô hình viết. `draft.mjs` dựng bản nháp và mô tả điều kiện đã kiểm tra.
4. `serve.mjs` chỉ lắng nghe tại 127.0.0.1 trên hai cổng liền nhau. Trang biên tập và applet có origin riêng. `origins.mjs` kiểm tra cửa sổ cha, nguồn gửi và giao thức bắt tay. Cổng 4174 chấp nhận thêm hai ID tiện ích cố định. Các cổng khác chỉ chấp nhận trình biên tập web đi kèm. `app.mjs` chuyển các đối tượng đã biên dịch, nhãn, khung và hệ số xuất tới `applet.mjs` bằng MessageChannel. Nội dung đề, JSON thô và prompt không được gửi qua kênh này.
5. Applet dùng thư viện từ `https://www.geogebra.org/apps/` khi người dùng yêu cầu. Máy chủ GeoGebra nhận yêu cầu tải tài nguyên như khi truy cập web. Ứng dụng không có chức năng gửi bài, tải hình lên dịch vụ, ghi nhật ký nội dung hoặc gọi API mô hình. Trong phiên kiểm thử chỉ quan sát các yêu cầu GET tới tài nguyên GeoGebra. Cần tin cậy mã từ nhà cung cấp thư viện này.
6. `export.mjs` đo lại vùng đồ họa thật để bù viền applet, kiểm tra tỉ lệ, kích thước và định dạng trước khi mở khóa duyệt. Nếu GeoGebra lỗi, bản nháp không được dùng thay PNG.

Thiết kế dựa trên [cách nhúng ứng dụng](https://geogebra.github.io/docs/reference/en/GeoGebra_Apps_Embedding/), [tham số applet](https://geogebra.github.io/docs/reference/en/GeoGebra_App_Parameters/), [GeoGebra Apps API](https://geogebra.github.io/docs/reference/en/GeoGebra_Apps_API/), [Text](https://geogebra.github.io/docs/manual/en/commands/Text/), [Polygon](https://geogebra.github.io/docs/manual/en/commands/Polygon/), [CircularArc](https://geogebra.github.io/docs/manual/en/commands/CircularArc/) và [CircularSector](https://geogebra.github.io/docs/manual/en/commands/CircularSector/). Prompt trong thư mục này được viết riêng cho hợp đồng dữ liệu trên.

## Kiểm thử

Trong thư mục `geometry-lab-v2`, chạy `node --test`. Bộ Node dùng thư viện chuẩn và API GeoGebra giả lập cho các ca lỗi. Để xuất lại schema sau khi sửa `contract.mjs`, chạy lệnh này.

```sh
node --input-type=module -e 'import {schema} from "./contract.mjs"; import {writeFileSync} from "node:fs"; writeFileSync("schema.json", JSON.stringify(schema, null, 2)+"\n")'
```

Nếu có Python và thư viện `jsonschema`, chạy `python3 tests/schema_check.py` để kiểm tra độc lập schema đầy đủ và từng schema thu gọn theo chuẩn JSON Schema 2020-12.

Bài trình duyệt tùy chọn cần Python, Playwright, Chromium và Pillow. Bài tự mở máy chủ, nên dừng phiên đang chạy hoặc chọn `--port 5173`. Chỉ định `--browser /duong/dan/chromium` nếu dùng tệp thực thi có sẵn. Thêm `--offline` để chỉ thử phần cục bộ và mô phỏng mất mạng. Thêm `--output` với thư mục trống để giữ các tệp mẫu.

```sh
python3 tests/browser.py
python3 tests/browser.py --group advanced
python3 tests/browser.py --group graph
python3 tests/browser.py --group space
```

Đã thử với Node.js 24.24.0, Chromium 156 và GeoGebra Classic 5.4.936.0. 33 bài hình phẳng, 24 bài đồ thị và 25 bài 3D đã qua thao tác dựng, duyệt, tải PNG và .ggb. Đã mở lại tệp bằng applet mới và kiểm tra các đối tượng. Trong môi trường thử, tài nguyên GeoGebra chính thức được lưu đệm qua HTTPS vì Chromium không nhận chứng chỉ proxy. Mã applet là bản thật. Chưa đo độ chính xác của bất kỳ mô hình AI nào và chưa thử trên thiết bị di động thật.
