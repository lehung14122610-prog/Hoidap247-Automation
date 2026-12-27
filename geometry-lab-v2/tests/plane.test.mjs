import test from "node:test";
import assert from "node:assert/strict";
import { compile, solve, parseSpec, forApplet } from "../geometry.mjs";
import { toCommand } from "../commands.mjs";
import { advanced } from "../plane-examples.mjs";
import { arcShape } from "../plane.mjs";

const copy = i => structuredClone(advanced[i - 1].spec);
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " ≠ " + y);
const invalid = (spec, code) => assert.throws(() => compile(spec), { code });

for (const { title, spec } of advanced) test("Hình phẳng • " + title, () => {
  const json = JSON.stringify(spec);
  const plan = compile(parseSpec(json));
  assert.deepEqual(plan, compile(spec));
  assert.equal(plan.mode, "measured");
  assert.deepEqual(plan.assumed, []);
  assert.equal(JSON.stringify(spec), json);
  const out = forApplet(plan);
  assert.deepEqual(out.items.map(toCommand), plan.items.map(item => item.command));
  assert.ok(out.items.every(item => !("command" in item)));
});

test("Đỉnh đều lệch gốc và số đỉnh không hợp lệ", () => {
  const s = copy(11);
  s.objects.push({ id: "D2", type: "regular_vertex", args: ["A", "B"], count: 6, index: 3, hidden: true });
  const { by } = solve(s);
  assert.deepEqual(by.get("D2").p, by.get("D").p);
  s.objects[1].index = 6;
  invalid(s, "RANGE");
  s.template.vertices = ["A", "B", "C"];
  invalid(s, "COUNT");
});

test("Đa giác tự cắt, trùng đỉnh hoặc ba đỉnh liên tiếp thẳng hàng", () => {
  const s = copy(12);
  const shape = s.objects.at(-1);
  for (const ids of ["A C E B", "A B C A E", "A D C E"]) {
    shape.args = ids.split(" ");
    invalid(s, "POLYGON");
  }
  shape.args = ["A", "B", "C", "E"];
  invalid(s, "CONTRADICTION");
});

test("Hai tiếp điểm, sai nhánh, điểm trong và tiếp tuyến không chạm", () => {
  const s = copy(1);
  const { by } = solve(s);
  close(by.get("A").p[0], 1.8);
  close(by.get("A").p[1], 2.4);
  close(by.get("B").p[1], -2.4);
  s.objects[3].choice = "right";
  invalid(s, "CHOICE");
  s.objects[1].xy[0] = 2;
  invalid(s, "DEGENERATE");
  const t = copy(14);
  t.objects[1].args[0] = "P";
  invalid(t, "DEGENERATE");
});

test("Đoạn nằm trên tiếp tuyến nhưng không chứa tiếp điểm", () => {
  const s = copy(1);
  s.objects.push({ id: "M", type: "midpoint", args: ["P", "A"] },
    { id: "PM", type: "segment", args: ["P", "M"] });
  s.assertions[0].args[0] = "PM";
  invalid(s, "CONTRADICTION");
});

test("Góc không thể dựng và dấu góc sai", () => {
  const s = copy(3);
  s.template.angleC = 125;
  invalid(s, "CONTRADICTION");
  const t = copy(4);
  t.marks[0].value = 61;
  invalid(t, "MARK");
  const r = copy(5);
  r.objects[2].hidden = true;
  invalid(r, "MARK");
});

test("Không đoán chiều nửa đường tròn, xác minh diện tích quạt và cung bù", () => {
  const half = d => arcShape("arc", [0, 0], [1, 0], [-1, 0], d, "$");
  assert.throws(() => half("minor"), { code: "CHOICE" });
  assert.ok(half("ccw").paths[0][32][1] > 0 && half("cw").paths[0][32][1] < 0);
  const s = copy(13);
  s.assertions.push({ type: "area", args: ["fan"], value: Math.PI * 16 * 110 / 360 });
  const { by } = solve(s);
  close(by.get("fan").sweep + by.get("outer").sweep, 2 * Math.PI);
  s.objects[2].args[1] = "O";
  invalid(s, "DEGENERATE");
});

test("Các phép biến hình có hướng và tỉ số âm", () => {
  const p = solve(copy(15)).by;
  assert.deepEqual(p.get("B").p, [2, -3]);
  assert.deepEqual(p.get("C").p, [-2, -3]);
  const s = copy(16);
  s.objects[4].factor = -2;
  s.assertions = [];
  const m = solve(s).by.get("M").p;
  close(m[0], -6); close(m[1], -6);
  s.objects[4].factor = 0;
  invalid(s, "DEGENERATE");
});

test("Chỉ cho phép tên nội bộ, nhãn và giá trị hữu hạn", () => {
  for (const item of [
    { type: "polygon", id: "G1", vertices: ["P1", "P2", "P3);X=1"] },
    { type: "arc", id: "G1", center: "P1", start: "P2", end: "P3\n" },
    { type: "text", id: "G1", value: 45, label: "A", at: [0, 1] },
    { type: "sector", id: "G1", center: "P1", start: "P2", end: "P3", fill: Infinity },
  ]) assert.throws(() => toCommand(item), { code: "COMMAND" });
});
