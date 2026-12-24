import test from "node:test";
import assert from "node:assert/strict";
import { solve, DiagramError } from "../geometry.mjs";

const point = (id, x, y) => ({ id, type: "point", xy: [x, y] });
const line = (id, a, b, type = "line") => ({ id, type, args: [a, b] });
const circle = (id, a, radius) => ({ id, type: "circle", args: [a], radius });
function hit(objects, choice, except, reverse = false) {
  const op = { id: "X", type: "intersection", args: reverse ? ["b", "a"] : ["a", "b"] };
  if (choice !== undefined) op.choice = choice;
  if (except) op.except = except;
  return solve({ version: 1, objects: [op, ...objects] }).by.get("X").p;
}
function fails(run, code = "INTERSECTION") {
  assert.throws(run, error => error instanceof DiagramError && error.code === code);
}
function near(p, q) {
  assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-7, p + " ≠ " + q);
}

const horizontal = [
  point("O", 0, 0), point("A", 3, 0), line("a", "A", "O"), circle("b", "O", 3),
];
const vertical = [
  point("O", 0, 0), point("A", 0, 3), line("a", "A", "O"), circle("b", "O", 3),
];
const circles = [point("O", 0, 0), point("I", 6, 0), circle("a", "O", 5), circle("b", "I", 5)];

test("Hai nghiệm cần nhánh tường minh, không thể chọn trên trục trùng nhau", () => {
  for (const choice of [undefined, "unique", "upper", "lower"]) fails(() => hit(horizontal, choice), "CHOICE");
  for (const choice of ["left", "right"]) fails(() => hit(vertical, choice), "CHOICE");
  near(hit(horizontal, "left"), [-3, 0]);
  near(hit(horizontal, "right", null, true), [3, 0]);
  near(hit(vertical, "upper"), [0, 3]);
  near(hit(vertical, "lower"), [0, -3]);
});
test("Giao còn lại xác nhận điểm bị loại thuộc cả hai đường", () => {
  near(hit(horizontal, "other", "A"), [-3, 0]);
  fails(() => hit(horizontal, "other", "O"), "CHOICE");
  fails(() => hit(horizontal, "other", "Z"), "MISSING_REF");
  fails(() => hit(horizontal, "other", "X"), "CYCLE");
  fails(() => hit(horizontal, "other", "b"), "REF_TYPE");
});
test("Hoán vị hai đường tròn không đổi phía trên hoặc dưới", () => {
  for (const reverse of [true, false]) {
    near(hit(circles, "upper", null, reverse), [3, 4]);
    near(hit(circles, "lower", null, reverse), [3, -4]);
    near(hit([...circles, point("P", 3, -4)], "other", "P", reverse), [3, 4]);
  }
  fails(() => hit(circles, "left"), "CHOICE");
});
test("Tiếp xúc trong, ngoài và tâm trùng", () => {
  const pair = (d, r) => [point("O", 0, 0), point("I", d, 0), circle("a", "O", 5), circle("b", "I", r)];
  near(hit(pair(10, 5)), [5, 0]);
  near(hit(pair(3, 2), "unique"), [5, 0]);
  near(hit(pair(3, 8)), [-5, 0]);
  fails(() => hit(pair(3, 2), "upper"), "CHOICE");
  for (const [d, r] of [[0, 5], [0, 4], [12, 6], [1, 1]]) fails(() => hit(pair(d, r)));
});
test("Tiếp tuyến có một nghiệm, cát tuyến hai nghiệm, ngoài đường tròn không có nghiệm", () => {
  const cut = y => [point("O", 0, 0), point("A", -5, y), point("B", 5, y), line("a", "A", "B"), circle("b", "O", 5)];
  near(hit(cut(5)), [0, 5]);
  near(hit(cut(3), "left"), [-4, 3]);
  near(hit(cut(-3), "right"), [4, -3]);
  fails(() => hit(cut(6)));
});
test("Tia và đoạn chỉ giữ giao thuộc miền, bác bỏ nhánh thừa", () => {
  const cut = (x, type) => [point("O", 0, 0), point("A", x, 0), point("B", x + 5, 0),
    line("a", "A", "B", type), circle("b", "O", 4)];
  for (const type of ["ray", "segment"]) {
    near(hit(cut(0, type)), [4, 0]);
    fails(() => hit(cut(0, type), "right"), "CHOICE");
    fails(() => hit(cut(5, type)));
  }
  near(hit(cut(-7, "segment")), [-4, 0]);
});
test("Giao của hai đoạn và giao ngoài miền", () => {
  const pair = (x, type = "segment") => [
    point("P", -2, 1), point("Q", 2, 1), point("R", x, -3), point("S", x, 2),
    line("a", "P", "Q", type), line("b", "R", "S", "segment"),
  ];
  near(hit(pair(2)), [2, 1]);
  near(hit(pair(0)), [0, 1]);
  fails(() => hit(pair(3)));
  near(hit(pair(3, "line")), [3, 1]);
  near(hit(pair(3, "ray")), [3, 1]);
  fails(() => hit(pair(-3, "ray")));
});
test("Đường song song, trùng hoặc sai loại không cho giao tùy tiện", () => {
  const pair = y => [
    point("P", -2, 1), point("Q", 2, 1), point("R", 0, y), point("S", 3, y),
    line("a", "P", "Q"), line("b", "R", "S"),
  ];
  fails(() => hit(pair(2)));
  fails(() => hit(pair(1)));
  fails(() => hit([point("a", 0, 1), point("b", 0, 2)]));
});
test("100 cấu hình ngẫu nhiên tái lập, kiểm nghiệm cả hai phương trình đường tròn", () => {
  let seed = 20261224;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 100; i++) {
    const r = 1 + 20 * rnd(), s = 1 + 20 * rnd();
    const d = Math.abs(r - s) + (0.1 + 1.8 * rnd()) * Math.min(r, s);
    const direction = 2 * Math.PI * rnd();
    const x = d * Math.cos(direction), y = d * Math.sin(direction);
    const items = [point("O", 0, 0), point("I", x, y), circle("a", "O", r), circle("b", "I", s)];
    const axis = Math.abs(x) > Math.abs(y) ? 1 : 0;
    const hi = hit(items, axis ? "upper" : "right");
    const lo = hit(items, axis ? "lower" : "left", undefined, true);
    assert.ok(hi[axis] > lo[axis]);
    for (const p of [hi, lo]) near([Math.hypot(...p), Math.hypot(p[0] - x, p[1] - y)], [r, s]);
  }
});
