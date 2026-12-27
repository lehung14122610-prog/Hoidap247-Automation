import test from "node:test";
import assert from "node:assert/strict";
import { compile, solve } from "../geometry.mjs";
import { catalog } from "../catalog.mjs";
import { toCommand } from "../commands.mjs";
import { describeChecks } from "../draft.mjs";

const copy = (key, i) => structuredClone(catalog[key].samples[i - 1].spec);
const invalid = (s, code) => assert.throws(() => compile(s), { code });
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

test("Kiểm tra khung nhãn, số đo và cảnh báo của tất cả bài trên cả ba khung", () => {
  for (const { samples } of Object.values(catalog)) for (const { title, spec } of samples) {
    for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
      const p = compile(spec, { width, height });
      const all = [...p.labels, ...p.lengths];
      assert.deepEqual(p.warnings, [], title);
      assert.equal(p.lengths.length, (spec.marks ?? []).filter(m => m.type === "length").length);
      for (let i = 0; i < all.length; i++) {
        const { rect } = all[i];
        assert.ok(rect[0] > 0 && rect[1] > 0 && rect[2] < width && rect[3] < height, title);
        assert.ok(all.slice(0, i).every(other => !overlaps(rect, other.rect)), title);
      }
    }
  }
});

test("Số đo đã kiểm tra giữ đơn vị và dấu phẩy thập phân, không suy từ kích thước chiếu", () => {
  const s = copy("advanced", 18);
  const plan = compile(s);
  assert.ok(plan.items.some(i => i.command.includes('Text("6,5 cm",')));
  assert.ok(describeChecks(plan).some(s => s.includes("6.5 cm")));
  const box = copy("space", 23);
  for (const camera of [[6, -4, 5], [-3, -7, 6], [5, 3, 4]]) {
    const p = compile({ ...box, camera });
    assert.deepEqual(p.items.filter(i => i.distance).map(i => i.distance), [6, 3, 4]);
  }
  box.marks[2].value = 3.8;
  invalid(box, "MARK");
});

test("Chặn số đo sai, thiếu cạnh, nhãn trùng, đơn vị lẫn lộn và nhãn quá dài", () => {
  const s = copy("advanced", 17);
  s.marks[1].value = 3;
  invalid(s, "MARK");
  s.marks[1].value = 4;
  s.marks[1].unit = "m";
  invalid(s, "MARK");
  s.marks[1].unit = "cm";
  s.marks.push({ ...s.marks[1], args: ["B", "A"] });
  invalid(s, "MARK");
  const box = copy("space", 23);
  box.marks = [{ type: "length", args: ["A", "C"], value: 5 }];
  box.template = { kind: "box", length: 3, width: 4, height: 6 };
  delete box.assertions;
  invalid(box, "MARK");
  const tiny = { version: 1, template: { kind: "rectangle", base: 100, height: 0.01 },
    marks: [{ type: "length", args: ["B", "C"], value: 0.01 }] };
  invalid(tiny, "MARK");
});

test("Mũi tên của các cạnh ngược chiều có cùng hướng và đúng số vạch", () => {
  const data = copy("advanced", 18);
  const strokes = compile(data).shapes.filter(o => o.mark);
  assert.equal(strokes.length, 12);
  const slopes = strokes.map(s => s.d.map(v => v.toFixed(8)));
  assert.deepEqual(slopes.slice(0, 2), slopes.slice(2, 4));
  assert.deepEqual(slopes.slice(4, 8), slopes.slice(8, 12));
  data.marks[1].group = 1;
  invalid(data, "MARK");
  data.marks[1].group = 2;
  data.marks[0].args = ["edge_1", "edge_2"];
  invalid(data, "MARK");
  data.objects = [{ id: "x", type: "line", args: ["C", "D"], hidden: true }];
  data.marks[0].args = ["edge_1", "x"];
  invalid(data, "MARK");
});

test("Lớp applet chỉ cho nhãn số đã định dạng, từ chối mã hay đơn vị tùy ý", () => {
  const item = { id: "G1", type: "text", at: [0, 1], distance: 2.5, unit: "cm" };
  assert.ok(toCommand(item).includes('"2,5 cm"'));
  for (const x of [
    { unit: 'cm");X=1' }, { unit: "abc" }, { unit: ["cm"] }, { distance: "3" },
    { distance: 0 }, { distance: NaN }, { distance: 1 / 3 }, { label: "A" }, { value: 45 },
  ]) assert.throws(() => toCommand({ ...item, ...x }), { code: "COMMAND" });
  const data = copy("space", 23);
  data.marks[0].unit = "m2";
  assert.throws(() => solve(data), { code: "SCHEMA" });
});
