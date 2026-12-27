import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSpec, compile, solve, schema, forApplet, DiagramError } from "../geometry.mjs";
import { examples, formatSpec } from "../examples.mjs";
import { clip, pixels } from "../layout.mjs";
import { toCommand } from "../commands.mjs";

const point = (id, x, y, hidden = false) => ({ id, type: "point", xy: [x, y], hidden });
const op = (id, type, args, extra = {}) => ({ id, type, args, ...extra });
const spec = (objects, extra = {}) => ({ version: 1, objects, ...extra });
const template = (kind, dims = {}, extra = {}) => ({ version: 1, template: { kind, ...dims }, ...extra });
const cond = (type, args, extra = {}) => ({ type, args, ...extra });
const expectError = (action, code) => assert.throws(action, e => e instanceof DiagramError && e.code === code);
const reject = (value, code) => expectError(() => compile(value), code);
const close = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, a + " ≠ " + b);
const xy = (s, id) => solve(s).by.get(id).p;

for (const item of examples) {
  test("Mẫu · " + item.title, () => {
    const value = parseSpec(formatSpec(item.spec));
    assert.deepEqual(value, item.spec);
    for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
      const plan = compile(value, { width, height });
      assert.deepEqual(compile(value, { width, height }), plan);
      assert.ok(plan.items.length > 0 && plan.points.length > 0);
      const v = plan.view;
      close(width / (v.xmax - v.xmin), height / (v.ymax - v.ymin));
      for (const [i, label] of plan.labels.entries()) {
        const [x0, y0, x1, y1] = label.rect;
        assert.ok(x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height);
        for (const p of plan.points) {
          const [x, y] = pixels(v, p.p);
          assert.ok(x < x0 || x > x1 || y < y0 || y > y1, label.id + " overlaps " + p.id);
        }
        for (const other of plan.labels.slice(i + 1)) {
          const [a, b, c, d] = other.rect;
          assert.ok(x1 < a || x0 > c || y1 < b || y0 > d);
        }
      }
      const typed = forApplet(plan);
      assert.ok(!typed.items.some(i => "command" in i));
      assert.deepEqual(typed.items.map(toCommand), plan.items.map(i => i.command));
    }
  });
}

test("Schema tải xuống khớp chính xác với bộ kiểm tra", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../schema.json", import.meta.url))), schema);
});
test("Các câu trả lời trong prompt hoạt động qua entry point", () => {
  const text = readFileSync(new URL("../SYSTEM_PROMPT.md", import.meta.url), "utf8");
  const lines = text.split("\n").filter(line => line.startsWith("{"));
  assert.ok(lines.length >= 4);
  for (const line of lines) {
    const value = parseSpec(line);
    if (value.question) reject(value, "CLARIFY");
    else assert.ok(compile(value).items.length);
  }
});
test("Chấp nhận một hàng rào Markdown nhất quán, không đoán JSON trong văn xuôi", () => {
  const raw = JSON.stringify(template("square"));
  assert.deepEqual(parseSpec("\x60\x60\x60json\n" + raw + "\n\x60\x60\x60"), template("square"));
  for (const junk of ["", "abc" + raw, raw + raw, raw + " ok", "{'v':1}", "{", "[", "1e"]) {
    expectError(() => parseSpec(junk), "JSON");
  }
});
test("Từ chối khóa trùng, kể cả cách viết escape và khóa lồng", () => {
  for (const raw of [
    '{"version":1,"ver\\u0073ion":1}',
    '{"version":1,"template":{"kind":"square","kind":"triangle"}}',
  ]) expectError(() => parseSpec(raw), "DUPLICATE_KEY");
  assert.equal(parseSpec('{"version":1,"question":"{ \\"a\\" : 1 } ?"}').question, '{ "a" : 1 } ?');
});
test("Giới hạn đầu vào, mảng, ký tự và số vô hạn", () => {
  expectError(() => parseSpec(" ".repeat(40001)), "SIZE");
  expectError(() => parseSpec('{"version":1,"template":{"kind":"square","side":1e999}}'), "SCHEMA");
  reject(spec(Array.from({ length: 101 }, (_, i) => point("P" + i, i, 0))), "SCHEMA");
  reject(template("square", {}, { objects: Array.from({ length: 93 }, (_, i) => point("P" + i, i, 0)) }), "COUNT");
  reject(template("triangle", {}, { marks: Array(31).fill(cond("right_angle", ["A", "B", "C"])) }), "SCHEMA");
  reject(spec([point("A", NaN, 1)]), "SCHEMA");
  reject(spec([point("A", 10001, 1)]), "SCHEMA");
  reject(template("square", {}, { assertions: Array(101).fill({}) }), "SCHEMA");
});
test("Chặn các trường thừa, sai kiểu, lẫn lộn giữa các biến thể", () => {
  for (const value of [
    null, [], { version: 1 }, spec([]), { version: 2, template: { kind: "square" } },
    template("right_triangle", { radius: 3 }), template("square", { height: 0 }),
    template("circle", { radius: "3" }), template("square", { side: null }),
    template("triangle", { vertices: ["A", "B"] }), template("sphere"),
    template("square", {}, { axes: 1 }), template("square", {}, { objects: null }),
    spec([op("M", "midpoint", ["A", "B"], { choice: "left" })]),
    spec([op("C", "circle", ["A", "B"], { radius: 3 })]),
    spec([op("C", "circle", ["A"])]), spec([op("M", "point_on_segment", ["A", "B"])]),
    spec([op("A", "intersection", ["a", "b"], { choice: "other" })]),
    spec([op("H", "foot", ["A", "b"], { hidden: "no" })]),
    { version: 1, question: " ", template: { kind: "triangle" } },
  ]) reject(value, "SCHEMA");
});
test("Tên không thể chèn mã hoặc lệnh GeoGebra", () => {
  for (const id of ['A")', "X\nDelete(A)", "A;B", "A\\u0000", "x_", "A<b>", "A ".trimStart(),
    "9", "aaaaaaaaaaaaaaaaa", "__proto__", "H'"]) {
    if (id === "x_") assert.equal(compile(spec([point(id, 0, 0)])).labels[0].id, id);
    else reject(spec([point(id, 1, 2)]), "SCHEMA");
  }
  for (const key of ["__proto__", "constructor", "toString", "command", "html", "url", "script"]) {
    expectError(() => parseSpec(JSON.stringify({ ...template("triangle"), [key]: "x" })), "SCHEMA");
  }
  assert.equal({}.x, undefined);
});
test("Mặc định minh họa, đo kích thước chỉ khi khai báo đủ", () => {
  assert.deepEqual(compile(template("triangle")).assumed, ["base", "height", "offset"]);
  for (const kind of ["square", "right_triangle", "rectangle", "trapezoid", "parallelogram", "circle"]) {
    reject(template(kind, {}, { mode: "measured" }), "MISSING_SIZE");
  }
  const plan = compile(template("trapezoid", { base: 7, height: 3, top: 4, offset: 0 }, { mode: "measured" }));
  assert.deepEqual(plan.assumed, []);
  assert.equal(plan.mode, "measured");
});
test("Dựng tam giác theo ba cạnh đúng thứ tự AB, BC, CA", () => {
  for (const [ab, bc, ca] of [[3, 4, 5], [2, 5, 4], [3.1, 7, 5.5], [3, 3, 3]]) {
    const value = template("triangle_sss", { sides: [ab, bc, ca] }, {
      mode: "measured", assertions: [
        cond("length", ["A", "B"], { value: ab }), cond("length", ["B", "C"], { value: bc }),
        cond("length", ["C", "A"], { value: ca }),
      ],
    });
    assert.equal(compile(value).verified, 3);
  }
  for (const sides of [[1, 1, 2], [2, 2, 6], [7, 2, 3]]) reject(template("triangle_sss", { sides }), "DEGENERATE");
});
test("Đỉnh vuông ở vị trí đầu, đổi tên không thay đổi ý nghĩa", () => {
  const value = template("right_triangle", { vertices: ["B", "A", "C"], base: 3, height: 4 });
  assert.deepEqual(xy(value, "B"), [0, 0]);
  assert.deepEqual(xy(value, "A"), [3, 0]);
  assert.deepEqual(xy(value, "C"), [0, 4]);
});
test("Sắp xếp tham chiếu ngược và bắt lỗi vòng, thiếu, sai kiểu, trùng tên", () => {
  const a = point("A", 0, 0), b = point("B", 6, 0), m = op("M", "midpoint", ["A", "B"]);
  assert.deepEqual(xy(spec([m, a, b]), "M"), [3, 0]);
  reject(spec([m, a]), "MISSING_REF");
  reject(spec([m, op("A", "midpoint", ["M", "B"]), b]), "CYCLE");
  reject(spec([a, b, op("M", "midpoint", ["M", "B"])]), "CYCLE");
  reject(spec([a, a]), "DUPLICATE_ID");
  reject(template("triangle", {}, { objects: [a] }), "DUPLICATE_ID");
  reject(spec([a, b, op("d", "segment", ["A", "B"]), op("e", "line", ["A", "d"])]), "REF_TYPE");
});
test("Không chấp nhận hình rỗng, đoạn suy biến, đường tròn bán kính 0 hoặc tam giác thẳng hàng", () => {
  reject(spec([point("X", 1, 2, true)]), "EMPTY");
  const p = [point("A", 0, 0), point("B", 0, 0)];
  for (const t of ["segment", "midpoint", "circle", "line", "ray"]) {
    reject(spec([...p, op("d", t, ["A", "B"])]), "DEGENERATE");
  }
  for (const t of ["centroid", "circumcenter", "angle_bisector"]) {
    reject(spec([point("A", -1, 2), point("B", 2, 2), point("C", 4, 2),
      op("O", t, ["A", "B", "C"])]), "DEGENERATE");
  }
});
test("Chân vuông góc trên đường kéo dài khác giao điểm trên đoạn", () => {
  const value = template("triangle", { base: 4, height: 3, offset: -1 },
    { objects: [op("H", "foot", ["A", "edge_2"])] });
  assert.deepEqual(xy(value, "H"), [-1, 0]);
  reject({ ...value, assertions: [cond("on_segment", ["H", "edge_2"])] }, "CONTRADICTION");
  reject({ ...value, objects: [op("h", "perpendicular", ["A", "edge_2"]),
    op("H", "intersection", ["h", "edge_2"])] }, "INTERSECTION");
});
test("Điểm chia đoạn không mặc định thành trung điểm", () => {
  const value = template("rectangle", { base: 8 },
    { objects: [op("M", "point_on_segment", ["A", "B"], { ratio: 0.25 })] });
  assert.deepEqual(xy(value, "M"), [2, 0]);
  reject({ ...value, assertions: [cond("midpoint", ["M", "A", "B"])] }, "CONTRADICTION");
});
test("Bác bỏ điều kiện mâu thuẫn, kể cả khi độ dài hợp lệ riêng lẻ", () => {
  const s = template("square", { side: 3 }, { assertions: [
    cond("length", ["A", "B"], { value: 3 }), cond("length", ["A", "B"], { value: 4 }),
  ] });
  reject(s, "CONTRADICTION");
  reject(template("rectangle", {}, { assertions: [cond("parallel", ["edge_1", "edge_1"])] }), "CONTRADICTION");
  reject(template("square", {}, { assertions: [cond("angle", ["B", "A", "D"], { value: 30 })] }), "CONTRADICTION");
  reject(template("triangle", {}, { assertions: [cond("collinear", ["A", "B", "C"])] }), "CONTRADICTION");
});
test("Dấu vuông góc và bằng nhau cần cạnh nhìn thấy, đúng quan hệ và nhóm nhất quán", () => {
  const wrong = cond("right_angle", ["A", "B", "C"]);
  reject(template("triangle", {}, { marks: [wrong] }), "MARK");
  reject(spec([point("A", 0, 1), point("B", 0, 0), point("C", 1, 0)], { marks: [wrong] }), "MARK");
  const u = cond("equal_length", ["A", "B", "C", "D"]), v = cond("equal_length", ["B", "C", "A", "D"]);
  reject(template("rectangle", {}, { marks: [u, v] }), "MARK");
  reject(template("square", {}, { marks: [u, { ...u, group: 2 }] }), "MARK");
  assert.ok(compile(template("rectangle", {}, { marks: [u, { ...v, group: 2 }] })).marks === 2);
  assert.equal(compile(template("square", {}, { marks: [] })).marks, 0);
});
test("Cỡ khung sai bị từ chối trước khi gọi applet", () => {
  for (const width of [-1, 319, 500.5, 2049, Infinity, "900", null]) {
    expectError(() => compile(template("circle"), { width }), "DIMENSIONS");
  }
});
test("Nhãn chật có cảnh báo, điểm ẩn không có nhãn", () => {
  const p = compile(spec([point("A", 0, 0), point("B", 0, 0), point("C", 1, 1, true)]));
  assert.equal(p.labels.length, 2);
  assert.ok(p.warnings.some(w => w.includes("trùng")));
});
test("Ký hiệu bằng nhau tránh trung điểm đã được đặt tên", () => {
  const plan = compile(template("square", {}, { objects: [op("M", "midpoint", ["A", "B"])] }));
  const midpoint = plan.points.find(p => p.id === "M").p;
  const firstTick = plan.shapes.find(s => s.mark && Math.abs(s.a[1]) < 0.2 && s.a[0] > 1);
  assert.ok(Math.abs(firstTick.a[0] - midpoint[0]) * plan.view.scale >= 10);
});
test("Cắt tia và đường theo khung, không kéo dài đoạn", () => {
  const range = [-5, -5, 5, 5], base = { a: [0, 1], d: [2, 0] };
  assert.deepEqual(clip({ ...base, type: "line" }, range), [[-5, 1], [5, 1]]);
  assert.deepEqual(clip({ ...base, type: "ray" }, range), [[0, 1], [5, 1]]);
  assert.deepEqual(clip({ ...base, type: "segment" }, range), [[0, 1], [2, 1]]);
  assert.equal(clip({ ...base, type: "line", a: [1, 10] }, range), null);
});
