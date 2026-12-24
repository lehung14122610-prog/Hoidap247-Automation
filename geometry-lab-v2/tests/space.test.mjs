import assert from "node:assert/strict";
import test from "node:test";
import { compile, parseSpec, solve, forApplet } from "../geometry.mjs";
import { toCommand, viewCommand, renderPlan } from "../commands.mjs";
import { describeChecks } from "../draft.mjs";
import { spaceExamples } from "../space-examples.mjs";
import { distance, dot, signed, unit, section, plane, face } from "../space-math.mjs";

const close = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-7, x + " ≠ " + y);
const copy = index => structuredClone(spaceExamples[index - 1].spec);
const bad = (spec, code) => assert.throws(() => compile(spec), { code });
const xyz = (id, ...coords) => ({ id, type: "point", xyz: coords });
const op = (id, type, keys, fields) => ({ id, type, args: keys.split(" "), ...fields });
const root = objects => ({ version: 1, family: "space", objects });
const cube = objects => ({ ...root(objects), template: { kind: "cube", side: 4 } });

for (const { title, spec } of spaceExamples) test("Không gian • " + title, () => {
  const serialized = JSON.stringify(spec);
  const scene = solve(parseSpec(serialized));
  assert.deepEqual(scene.assumed, []);
  for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
    const p = compile(spec, { width, height }), data = forApplet(p);
    assert.equal(p.family, "space");
    assert.ok(p.items.every(i => i.space === true));
    assert.ok(data.items.every(i => !("command" in i) && !("spec" in i)));
    assert.deepEqual(data.items.map(toCommand), p.items.map(i => i.command));
    assert.equal(describeChecks(p).length, p.verified + p.marks);
    assert.equal(p.labels.length, p.points.length);
    assert.ok(p.labels.every(l => !l.clipped && !l.blocked));
    close((p.view.xmax - p.view.xmin) * p.view.scale, width);
    close((p.view.ymax - p.view.ymin) * p.view.scale, height);
    for (const i of p.items.filter(i => i.type === "point")) {
      assert.ok(i.expected.length === 3 && i.expected.every(Number.isFinite));
    }
  }
  assert.equal(JSON.stringify(spec), serialized);
});

test("Mẫu khối cần số đo, tên theo thứ tự và số đỉnh đúng", () => {
  const s = copy(4);
  delete s.template.height;
  bad(s, "MISSING_SIZE");
  s.mode = "illustration";
  delete s.assertions;
  assert.deepEqual(solve(s).assumed, ["height"]);
  s.template.vertices = ["A", "B", "C", "D"];
  bad(s, "COUNT");
  const c = copy(1);
  c.objects.push(xyz("A", 0, 0, 0));
  bad(c, "DUPLICATE_ID");
});

test("Mỗi chế độ chặn kiểu dữ liệu của các chế độ khác", () => {
  const p = xyz("O", 0, 0, 0);
  bad({ version: 1, objects: [p] }, "SCHEMA");
  bad({ version: 1, family: "graph", objects: [p] }, "SCHEMA");
  bad(root([{ id: "A", type: "point", xy: [0, 0] }]), "SCHEMA");
  bad(root([{ id: "f", type: "function", expr: "x" }]), "SCHEMA");
  bad({ ...copy(2), template: { kind: "triangle" } }, "SCHEMA");
  bad({ ...copy(1), camera: [0, 0, 0] }, "DEGENERATE");
  bad({ ...copy(1), camera: [0, 0, 4] }, "CAMERA");
  bad(root([op("v", "line", "A B")]), "MISSING_REF");
  bad(root([op("M", "midpoint", "N N"), op("N", "midpoint", "M M")]), "CYCLE");
});

test("Góc khối, chân chiếu, giao tuyến và chiều cao tính trong không gian", () => {
  const s = cube([op("f", "plane", "A B C"), op("d", "line", "A C1"), op("p", "foot", "C1 f"),
    op("l", "normal", "B f"), op("g", "plane_parallel", "D1 f"), op("h", "intersection", "l g")]);
  s.assertions = [
    { type: "angle_between", args: ["d", "f"], value: Math.asin(1 / Math.sqrt(3)) * 180 / Math.PI },
    { type: "perpendicular", args: ["l", "f"] }, { type: "parallel", args: ["f", "g"] },
  ];
  const { by } = solve(s);
  close(distance(by.get("p").p, by.get("C").p), 0);
  close(distance(by.get("h").p, by.get("B1").p), 0);
  s.assertions[0].value = 45;
  bad(s, "CONTRADICTION");
  const m = copy(1);
  m.marks[0].args = ["A", "B", "C1"];
  bad(m, "MARK");
});

test("Đường chéo nhau, trùng mặt, đoạn ngoài miền và mặt song song", () => {
  for (const objects of [
    [op("a", "line", "A B"), op("b", "line", "D D1"), op("p", "intersection", "a b")],
    [op("a", "plane", "A B C"), op("b", "line", "A B"), op("p", "intersection", "a b")],
    [op("a", "plane", "A B C"), op("b", "plane", "A1 B1 C1"), op("p", "plane_intersection", "a b")],
    [op("a", "plane", "A B C"), op("M", "midpoint", "B B1"), op("b", "segment", "M B1"),
      op("p", "intersection", "a b")],
  ]) bad(cube(objects), "INTERSECTION");
  bad(cube([op("a", "plane", "A B C"), op("b", "plane_parallel", "B a")]), "DEGENERATE");
});

test("Đáy phải phẳng và lồi. Khối phải có chiều cao dương", () => {
  bad(cube([op("a", "polygon", "A B C D1")]), "FACE");
  bad(cube([op("a", "polygon", "A C B D")]), "FACE");
  bad(cube([op("a", "polygon", "A B C A B C")]), "FACE");
  bad(cube([op("a", "polygon", "A B C D A")]), "FACE");
  bad(cube([op("p", "pyramid", "base_face C")]), "DEGENERATE");
  bad(cube([op("a", "plane", "A A B")]), "DEGENERATE");
  assert.throws(() => face([[0, 0, 0], [2, 0, 0], [2, 2, 0], [1, 0.3, 0], [0, 2, 0]], "$"),
    { code: "FACE" });
});

test("Thiết diện tam giác, lục giác, tứ giác và suy biến ở mặt biên", () => {
  for (const [index, count, area] of [[10, 3, 8 * Math.sqrt(3)], [11, 6, 12 * Math.sqrt(3)], [12, 4, 9]]) {
    const scene = solve(copy(index)), slice = scene.by.get("slice");
    assert.equal(slice.vertices.length, count);
    close(slice.area, area);
    for (const p of slice.vertices) close(signed(p, scene.by.get("cut")), 0);
    assert.ok(Math.abs(dot(slice.n, scene.camera)) >= 0.25);
  }
  const q = cube([op("p", "plane", "A B C"), op("s", "section", "solid p")]);
  bad(q, "SECTION");
  const solid = solve(copy(1)).by.get("solid");
  for (const n of [[1, 1, 1], [1, 0, 1], [0, 0, 1]]) {
    assert.throws(() => section(solid, plane([0, 0, 0], n, "$"), "$"), { code: "SECTION" });
  }
  const edge = section(solid, plane([0, 0, 0], [1, -1, 0], "$"), "$");
  close(edge.area, 16 * Math.SQRT2);
  assert.equal(edge.vertices.length, 4);
});

test("200 thiết diện xuyên tâm lập phương có đỉnh nằm trên cạnh và đối xứng tâm", () => {
  const solid = solve(copy(1)).by.get("solid"), center = [2, 2, 2];
  for (let i = 1; i <= 200; i++) {
    const n = unit([Math.sin(0.37 * i), Math.cos(0.21 * i), 0.1 + i / 250]);
    const cut = plane(center, n, "$");
    const shape = section(solid, cut, "$");
    assert.ok([4, 6].includes(shape.vertices.length));
    for (const p of shape.vertices) {
      assert.equal(p.filter(x => Math.abs(x) < 1e-7 || Math.abs(4 - x) < 1e-7).length, 2);
      assert.ok(p.every(x => x >= -1e-7 && x <= 4 + 1e-7));
      assert.ok(shape.vertices.some(q => distance(q, p.map(x => 4 - x)) <= 1e-7));
      close(signed(p, cut), 0);
    }
  }
});

test("Thiết diện tròn, mặt phẳng ngoài khối và mặt phẳng không song song đáy", () => {
  for (const [i, radius] of [[7, 2.5], [8, 1.5], [9, 4], [15, Math.sqrt(5)]]) {
    const shape = solve(copy(i)).by.get(i === 15 ? "k" : "slice");
    close(shape.r, radius);
    close(shape.area, Math.PI * radius ** 2);
  }
  const s = copy(9);
  for (const p of s.objects.slice(0, 3)) p.xyz[2] = 5;
  bad(s, "SECTION");
  const c = copy(8);
  c.objects.splice(2, 1, xyz("A", 1, 0, 0), xyz("B", 1, 1, 0), op("cut", "plane", "M A B", { hidden: true }));
  bad(c, "SECTION");
});

test("Elip trên 80 mặt cắt xiên được xác nhận bằng phương trình mặt bên trong hệ trục bất kỳ", () => {
  // This oracle substitutes sample points directly into the plane and side equations.
  for (const kind of ["cylinder", "cone"]) {
    const spec = root([xyz("A", -1, 2, -3), xyz("B", 1, 6, 1), op("s", kind, "A B", { radius: 2 })]);
    const solid = solve(spec).by.get("s");
    for (let j = 1; j <= 40; j++) {
      const tilt = Math.sin(j) * 0.35, factor = j % 2 ? -1 : 1;
      const normal = solid.n.map((x, i) => factor * (x + tilt * [Math.cos(j), Math.sin(j), 0][i]));
      const plane0 = plane([0, 4, -1], normal, "$");
      const s = section(solid, plane0, "$");
      assert.equal(s.type, "ellipse");
      for (let i = 0; i < 32; i++) {
        const t = Math.PI * i / 16;
        const p = s.c.map((x, k) => x + s.major[k] * s.a * Math.cos(t) + s.minor[k] * s.b * Math.sin(t));
        const v = p.map((x, k) => x - solid.c[k]), h = dot(v, solid.n);
        const rho = Math.hypot(...v.map((x, k) => x - h * solid.n[k]));
        assert.ok(h > 0 && h < 6);
        close(signed(p, plane0), 0);
        close(rho, kind === "cone" ? 2 - h / 3 : 2);
        close(distance(p, s.foci[0]) + distance(p, s.foci[1]), 2 * s.a);
      }
    }
  }
});

test("Mặt cắt trục, mặt tiếp xúc và mặt xiên chỉ cắt một phần khối", () => {
  for (const k of [7, 8]) {
    const s = solve(copy(k)).by.get("solid");
    const f = section(s, plane(s.c, [1, -2, 0], "$"), "$");
    assert.equal(f.vertices.length, k === 7 ? 4 : 3);
    close(f.area, s.r * s.height * (k === 7 ? 2 : 1));
    for (const [origin, normal] of [
      [[s.r, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]],
      [[0, 0, 0], [0, 0, 1]], [[0, 0, 15], [1, 1, 1]],
    ]) assert.throws(() => section(s, plane(origin, normal, "$"), "$"), { code: "SECTION" });
  }
  const cone = solve(copy(8)).by.get("solid");
  const triangle = section(cone, plane(cone.top, [3, 0, 1], "$"), "$");
  close(triangle.area, Math.sqrt(5 * 40));
});

test("Giao mặt cầu phải tôn trọng chiều đường và miền của đoạn", () => {
  const s = copy(16), { by } = solve(s);
  close(by.get("A").p[0], -Math.sqrt(8));
  close(by.get("B").p[0], Math.sqrt(8));
  delete s.objects[3].choice;
  bad(s, "CHOICE");
  const t = copy(15);
  t.objects[1].xyz[0] = 4;
  bad(t, "INTERSECTION");
});

test("Quay quanh trục, lấy ảnh trong mặt phẳng, tịnh tiến và vị tự", () => {
  const s = copy(17);
  s.objects.push(op("P", "translate", "B O A"), op("Q", "dilate", "P O", { factor: 0.5 }));
  const { by } = solve(s);
  close(distance(by.get("B").p, [0, 3, 2]), 0);
  close(distance(by.get("C").p, [0, 3, -2]), 0);
  close(distance(by.get("Q").p, [1.5, 1.5, 2]), 0);
});

test("Tường ngăn lệnh không nhận góc máy, số hoặc tham chiếu tự do", async () => {
  for (const camera of [[1, 2, "3"], [0, 0, Infinity], [1, 2], [0, 0, 0], [0, 0, "1))"]]) {
    assert.throws(() => viewCommand(camera), { code: "COMMAND" });
  }
  for (const item of [
    { id: "G3", type: "plane", vertices: ["P1", "P2", "P3)"] },
    { id: "P9", type: "point", expected: [0, 1, "2);X=1"] },
    { id: "G2", type: "sphere", center: "P1", radius: "3" },
    { id: "G2", type: "circle", center: "P1", radius: 2, normal: [1, 1, 1] },
    { id: "G2", type: "prism", base: "G1\nB", top: "P1" },
    { id: "G2", type: "ellipse", foci: ["P1", "P2"], through: "P3)" },
    { id: "G2", type: "ellipse", foci: ["P1", "P2"], a: 5 },
    { id: "G2", type: "script" },
  ]) assert.throws(() => toCommand({ ...item, space: true }), { code: "COMMAND" });
  const plan = forApplet(compile(copy(1)));
  await assert.rejects(renderPlan({}, plan, { pixelRatio: 3 }), { code: "COMMAND" });
  plan.family = "geometry";
  await assert.rejects(renderPlan({}, plan), { code: "COMMAND" });
});
