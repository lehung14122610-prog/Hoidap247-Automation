import assert from "node:assert/strict";
import test from "node:test";
import { compile, forApplet, parseSpec, solve } from "../geometry.mjs";
import { toCommand, renderPlan } from "../commands.mjs";
import { parseExpression, valueAt, formula } from "../expression.mjs";
import { estimate } from "../analysis.mjs";
import { conic, intersectConic, onConic } from "../conic.mjs";
import { graphs } from "../graph-examples.mjs";
import { describeChecks } from "../draft.mjs";

const spec = (...objects) => ({ version: 1, family: "graph", objects });
const fn = (expr, domain, id = "f") => ({ id, type: "function", expr, ...(domain && { domain }) });
const op = (type, fields) => ({ type, id: "A", args: ["f"], ...fields });
const checkBad = (data, code) => assert.throws(() => compile(data), { code });
const copy = i => structuredClone(graphs[i - 1].spec);
const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-8, a + " ≠ " + b);
for (const { title, spec: s } of graphs) test("Đồ thị • " + title, () => {
  const p = compile(parseSpec(JSON.stringify(s)));
  assert.ok(p.axes);
  assert.equal(p.family, "graph");
  const typed = forApplet(p);
  assert.deepEqual(typed.items.map(toCommand), p.items.map(item => item.command));
  assert.ok(typed.items.every(i => !("expr" in i) && !("command" in i)));
  assert.equal(describeChecks(p).length, s.assertions?.length ?? 0);
  for (const item of p.shapes.filter(s => s.type === "function" || s.foci)) {
    assert.ok(item.paths.some(path => path.length > 1));
  }
});

test("Nhãn hàm số khác màu và có vị trí trống trên cả ba khung", () => {
  for (const i of [2, 7, 9, 10]) {
    for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
      const plan = compile(copy(i), { width, height });
      const curves = plan.shapes.filter(o => o.type === "function");
      const labels = plan.labels.filter(o => o.color !== undefined);
      assert.deepEqual(labels.map(o => o.id), curves.map(o => o.id));
      assert.equal(new Set(labels.map(o => o.color)).size, curves.length);
    }
  }
});

test("Ưu tiên phép toán, dấu âm, số mũ âm, đơn vị radian và hàm lồng", () => {
  for (const [expr, x, value] of [
    ["-x^2", 3, -9], ["(-x)^2", 3, 9], ["x^(-2)", 4, 1 / 16], ["x^-3", -2, -1 / 8],
    ["3*x/2+1", 4, 7], ["abs(-sin(pi/2))", 1, 1], ["ln(exp(3))", 0, 3],
    ["sqrt(x^2+1)", -2, Math.sqrt(5)], ["cos(0)+1/2", 0, 1.5], ["tan(pi/4)", 0, 1],
  ]) close(valueAt(parseExpression(expr), x), value);
});

test("Bộ đọc chặn ký tự lạ, lệnh, phép nhân ngầm, biểu thức nặng và cú pháp mơ hồ", () => {
  for (const text of [
    "2x", "x=3", "1;Delete(A)", "x\nB=2", "https://a", "x[0]", "x.constructor", "sin x", "Sin(x)",
    "sin(x,2)", "sqrt()", "sinh(x)", "(x+1", "2.4.5", "x^0", "2^3^4", "x^x", "x^20", "x^1.5",
    "x^(x+1)", "x^-", "0.0000000001", "10001", "1e-6", " ".repeat(200), "-".repeat(50) + "x",
    "+".repeat(201) + "1", "x+".repeat(70) + "1", "π", "x--", "null", "constructor(1)",
  ]) assert.throws(() => parseExpression(text), error => ["EXPRESSION", "AST"].includes(error.code), text);
});

test("Lớp applet từ chối AST giả mạo, kể cả khi bỏ qua bộ đọc", () => {
  for (const tree of [
    ["x", "evil"], ["num", "1"], ["num", Infinity], ["num", -1], ["num", 0.0000000001],
    ["^", ["x"], "2"], ["^", ["x"], 13], ["__proto__", ["x"]], ["x);B=1"], ["+", "x", "y"],
    ["sin", ["num", 1], ["x"]], ["sqrt", null], ["pi", 1], ["eval", ["x"]], [],
  ]) assert.throws(() => formula(tree, String), { code: "AST" });
  const item = { id: "f2", type: "function", color: 1, tree: ["x"] };
  for (const change of [{ id: "f1\nP1" }, { color: 10 }, { domain: [2, 1] }, { domain: [0, "2"] }]) {
    assert.throws(() => toCommand({ ...item, ...change }), { code: "COMMAND" });
  }
});

test("Cực và lỗ không tạo giao điểm giả hoặc nối qua hai nhánh", () => {
  for (const [expr, interval] of [
    ["1/x", [-1, 1]], ["(x-1)/(x-1)", [0, 2]], ["1/(x^2-2)", [1, 2]],
    ["tan(x)", [1, 2]], ["sqrt(x)", [-1, 1]], ["ln(x)", [0, 2]],
  ]) {
    assert.equal(estimate(parseExpression(expr), interval), null);
    checkBad(spec(fn(expr), op("zero", { interval })), "INTERSECTION");
  }
  const paths = compile(spec(fn("1/(x-1)"))).shapes[0].paths;
  assert.equal(paths.length, 2);
  assert.ok(paths[0].every(([x]) => x < 1) && paths[1].every(([x]) => x > 1));
});

test("Từ chối nghiệm kép mơ hồ, xác nhận một nghiệm tiếp xúc và nghiệm lượng giác", () => {
  checkBad(spec(fn("x^2-1"), op("zero", { interval: [-2, 2] })), "INTERSECTION");
  checkBad(spec(fn("sin(x)"), op("zero", { interval: [-4, 4] })), "INTERSECTION");
  checkBad(spec(fn("x^2+1"), op("zero", { interval: [-1, 1] })), "INTERSECTION");
  const root = solve(spec(fn("(x-2)^2"), op("zero", { interval: [-3, 3] })));
  close(root.by.get("A").p[0], 2);
  close(solve(copy(7)).by.get("M").p[0], Math.PI / 4);
});

test("Kiểm tra miền tại điểm, trên khoảng và khi vẽ", () => {
  checkBad(spec(fn("sqrt(x)"), op("point_at", { x: -1 })), "DOMAIN");
  checkBad(spec(fn("ln(x)"), op("point_at", { x: 0 })), "DOMAIN");
  checkBad(spec(fn("tan(x)"), op("point_at", { x: Math.PI / 2 })), "DOMAIN");
  checkBad(spec(fn("x", [1, 1])), "DOMAIN");
  checkBad(spec(fn("x", [0, 1]), op("point_at", { x: 1.1 })), "DOMAIN");
  checkBad(spec(fn("x", [-1, 1]), op("zero", { interval: [-2, 2] })), "DOMAIN");
  checkBad(spec(fn("1/0")), "DOMAIN");
  checkBad(spec(fn("x", [300, 310])), "DOMAIN");
  const s = spec(fn("ln(x)"), { id: "O", type: "point", xy: [0, 0] });
  s.assertions = [{ type: "on_graph", args: ["O", "f"] }];
  checkBad(s, "CONTRADICTION");
});

test("API giả lập · kiểm tra hàm ẩn trong miền khai báo khi miền nằm ngoài khung", async () => {
  const data = spec({ ...fn("x", [300, 310]), hidden: true }, { id: "O", type: "point", xy: [0, 0] });
  const plan = forApplet(compile(data)), probes = [];
  const noop = () => {};
  const api = {
    newConstruction: noop, exists: () => true, isDefined: () => true, evalCommand: () => true,
    getXcoord: () => 0, getYcoord: () => 0, setVisible: noop, setLabelVisible: noop, setColor: noop,
    setFixed: noop, setPointSize: noop, setLineThickness: noop, setCoordSystem: noop,
    setAxesVisible: noop, setGridVisible: noop,
    getValue(call) {
      const n = Number(call.slice(call.indexOf("(") + 1, -1));
      probes.push(n);
      return n >= 300 && n <= 310 ? n : NaN;
    },
  };
  await renderPlan(api, plan);
  assert.equal(probes.length, 7);
  assert.ok(probes.every(x => 300 < x && x < 310));
  await assert.rejects(renderPlan({ ...api, getValue: () => NaN }, plan), { code: "MISMATCH" });
});

test("Tiếp tuyến cần đạo hàm hữu hạn và duy nhất", () => {
  for (const expr of ["abs(x)", "sqrt(x)", "1/x"]) {
    checkBad(spec(fn(expr), op("graph_tangent", { x: 0 })), "DOMAIN");
  }
  const d = solve(spec(fn("sin(x)+exp(x)"), op("graph_tangent", { x: 0 }))).by.get("A").d;
  close(d[1] / d[0], 2);
});

test("Không cho tô ngược, tô qua cực hoặc qua điểm đổi thứ tự", () => {
  const band = (a, b) => spec(fn(a), fn(b, null, "g"),
    op("shade", { args: ["f", "g"], interval: [-2, 2] }));
  checkBad(band("x^2", "4"), "BAND");
  checkBad(band("0", "0"), "BAND");
  checkBad(band("x^2-1", "0"), "BAND");
  checkBad(band("1/x", "0"), "DOMAIN");
  assert.ok(compile(band("4", "x^2")).items.some(i => i.type === "shade"));
});

test("Trục, khung, loại biểu thức và giới hạn số hàm", () => {
  checkBad({ ...copy(1), window: [2, -2, -1, 1] }, "DOMAIN");
  checkBad({ ...copy(1), window: [-1, 1, -1, 1] }, "VIEW");
  checkBad({ version: 1, objects: [fn("x")] }, "SCHEMA");
  checkBad(spec(...Array.from({ length: 9 }, (_, i) => fn("x", null, "f" + i))), "COUNT");
  checkBad(spec({ type: "point", id: "f", xy: [0, 0] }, op("point_at", { x: 0 })), "REF_TYPE");
});

test("Conic quay, giao với tia và đoạn tôn trọng miền", () => {
  const e = { id: "E", type: "ellipse", args: ["O"], a: 5, b: 3, axis: "y" };
  const O = { id: "O", type: "point", xy: [1, 2] };
  const P = { id: "P", type: "point", xy: [2, 2] };
  const s = { version: 1, objects: [O, P, e, { id: "d", type: "ray", args: ["O", "P"] },
    { id: "T", type: "intersection", args: ["d", "E"] }] };
  close(solve(s).by.get("T").p[0], 4);
  s.objects[3].type = "segment";
  checkBad(s, "INTERSECTION");
  s.objects[3].type = "line";
  checkBad(s, "CHOICE");
  s.objects[4].choice = "left";
  close(solve(s).by.get("T").p[0], -2);
});

test("Từ chối conic suy biến, tiêu điểm mơ hồ và tiếp điểm sai", () => {
  const e = copy(12);
  e.objects[1].a = 3;
  checkBad(e, "DEGENERATE");
  e.objects[1].a = 5;
  delete e.objects[2].side;
  checkBad(e, "CHOICE");
  const p = copy(14);
  p.objects[1].focal = 0;
  checkBad(p, "DEGENERATE");
  p.objects[1].focal = -1;
  checkBad(p, "CONTRADICTION");
});

test("Kiểm tra độc lập 120 giao của đường thẳng với conic đã quay", () => {
  for (let i = 0; i < 120; i++) {
    const type = ["ellipse", "parabola", "hyperbola"][i % 3];
    const q = conic({ type, a: 5, b: 3, focal: 1.5, degrees: i * 17 }, [1, -2], "$");
    const line = { a: q.center, d: q.u };
    const hits = intersectConic(line, q, "$");
    assert.equal(hits.length, type === "parabola" ? 1 : 2);
    for (const p of hits) {
      assert.ok(onConic(q, p));
      close(Math.hypot(p[0] - 1, p[1] + 2), type === "parabola" ? 0 : 5);
    }
  }
});
