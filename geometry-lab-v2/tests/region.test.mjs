import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { compile, forApplet, solve } from "../geometry.mjs";
import { inRegion } from "../region.mjs";
import { toCommand } from "../commands.mjs";
import { graphs } from "../graph-examples.mjs";

const r = (...rows) => ({ type: "inequality", id: "R",
  constraints: rows.map(([a, b, op, c]) => ({ a, b, op, c })) });
const graph = (...objects) => ({ version: 1, family: "graph", objects });
const fail = (spec, code) => assert.throws(() => compile(spec), { code });
const copy = n => structuredClone(graphs[n - 1].spec);

test("Miền một hoặc nhiều nửa mặt phẳng nhận đúng 21 điểm độc lập kể cả trên biên", () => {
  const probes = JSON.parse(readFileSync(new URL("./region-values.json", import.meta.url), "utf8"));
  for (const [key, values] of Object.entries(probes)) {
    const data = copy(+key);
    const region = solve(data).by.get("R");
    for (const [x, y, inside] of values) assert.equal(inRegion(region, [x, y]), inside);
    for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
      const plan = compile(data, { width, height });
      const item = plan.items.find(o => o.type === "inequality");
      for (const [x, y, inside] of item.probes) assert.equal(inRegion(region, [x, y]), inside);
      assert.ok(item.probes.some(p => p[2]) && item.probes.some(p => !p[2]));
      assert.equal(item.command, toCommand(forApplet(plan).items.find(o => o.id === item.id)));
    }
  }
});

test("Phân biệt biên mở, biên đóng, hướng bất phương trình và kiểm tra khẳng định sai", () => {
  for (const sign of [">", ">=", "<", "<="]) {
    const reg = solve(graph(r([1, -1, sign, 2]))).by.get("R");
    assert.equal(inRegion(reg, [4, 2]), sign.includes("="));
    assert.equal(inRegion(reg, [4, 1]), sign.startsWith(">"));
    assert.equal(inRegion(reg, [3, 2]), sign.startsWith("<"));
  }
  const data = copy(18);
  data.assertions[0].type = "in_region";
  fail(data, "CONTRADICTION");
  data.assertions[0].args = ["A", "B"];
  fail(data, "REF_TYPE");
});

test("Từ chối miền rỗng, chỉ còn đường hoặc điểm, quá mỏng, ngoài khung và che kín khung", () => {
  for (const region of [
    r([1, 0, ">", 3], [1, 0, "<", 2]),
    r([1, 0, ">=", 1], [1, 0, "<=", 1]),
    r([1, 0, ">=", 0], [0, 1, ">=", 0], [1, 1, "<=", 0]),
    r([1, 0, ">", 1], [1, 0, "<", 1.000001]),
    r([0, 1, ">=", 40]), r([0, 1, "<", 40]), r([0, 0, "<", 1]), r([1e-7, 1, ">", 0]),
  ]) fail(graph(region), "REGION");
  const data = graph(r([0, 1, ">", 40]));
  data.window = [-2, 2, 39, 42];
  assert.ok(compile(data).items.length);
});

test("Chỉ nhận hệ số hữu hạn và dấu đã liệt kê, chặn chèn lệnh qua mọi trường", () => {
  for (const condition of [
    [1, 1, "||", 0], [1, 0, "<=0);X=1", 4], ["1", -1, ">", 4], [0, "x", ">", 1],
    [0, 1, "<=", "0)"], [0, -Infinity, ">", 0], [1, 2, "<", 20000],
  ]) fail(graph(r(condition)), "SCHEMA");
  fail(graph(r()), "SCHEMA");
  fail(graph(r(...Array(13).fill([1, 0, ">", 0]))), "SCHEMA");
  fail({ version: 1, objects: [r([1, 0, "<", 4])] }, "SCHEMA");
  const item = compile(copy(17)).items.find(o => o.type === "inequality");
  for (const change of [
    { bounds: [[1, 0, 0, "false"]] }, { bounds: [["1);", 1, 1, false]] }, { bounds: [[0, 0, 0, false]] },
    { bounds: [] }, { probes: [[1, 2, true], ["0)", 3, false]] }, { fill: "0.5" }, { id: "G1(x)" },
  ]) assert.throws(() => toCommand({ ...item, ...change }), { code: "COMMAND" });
});

test("64 cửa sổ cắt miền nghiêng cho phần trong đúng và không sinh đỉnh nằm ngoài biên", () => {
  for (let i = 1; i <= 64; i++) {
    const a = i % 7 + 1, b = 1 + i % 5;
    const data = graph(r([a, b, "<=", 5], [a, b, ">=", -4], [b, -a, "<=", 3], [b, -a, ">=", -6]));
    const plan = compile({ ...data, window: [-2, 3, -2, 2] }, { width: 340 + i, height: 500 - i });
    const shape = plan.shapes[0];
    for (const [x, y] of shape.paths[0]) {
      const u = a * x + b * y, v = b * x - a * y;
      assert.ok(u <= 5 + 1e-9 && u >= -4 - 1e-9 && v <= 3 + 1e-9 && v >= -6 - 1e-9);
      assert.ok(x >= plan.view.xmin - 1e-9 && x <= plan.view.xmax + 1e-9);
      assert.ok(y >= plan.view.ymin - 1e-9 && y <= plan.view.ymax + 1e-9);
    }
  }
});
