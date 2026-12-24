import test from "node:test";
import assert from "node:assert/strict";
import { compile, render, forApplet } from "../geometry.mjs";
import { toCommand, renderPlan } from "../commands.mjs";
import { decodeFile, fitView, constructionFile } from "../export.mjs";
import { examples } from "../examples.mjs";

const sample = examples[0].spec;
const noop = () => {};
function stub() {
  const objects = new Map();
  const api = {
    count: 0, commands: [], repaint: [], objects, fixed: [], visible: new Map(),
    newConstruction() { this.count++; objects.clear(); },
    setRepaintingActive(active) { this.repaint.push(active); },
    evalCommand(command) {
      const [id, expr] = command.split("=");
      const position = expr.startsWith("(") ? expr.slice(1, -1).split(",").map(Number) : [];
      objects.set(id, position);
      this.commands.push(command);
      return true;
    },
    exists: id => objects.has(id), isDefined: id => objects.has(id),
    getXcoord: id => objects.get(id)[0], getYcoord: id => objects.get(id)[1],
    setVisible(id, value) { this.visible.set(id, value); },
    setLabelVisible: noop, setColor: noop,
    setFixed(...args) { this.fixed.push(args); },
    setPointSize: noop, setLineThickness: noop,
    setCoordSystem(...range) { this.range = range; },
    setAxesVisible(...axes) { this.axes = axes; }, setGridVisible(flag) { this.grid = flag; },
  };
  return api;
}

test("API giả lập · chỉ phát các lệnh đã biên dịch, ẩn điểm phụ, tắt lưới và khóa hình", async () => {
  const api = stub(), p = await render(api, sample);
  assert.equal(api.count, 1);
  assert.deepEqual(api.commands, p.items.map(i => i.command));
  assert.deepEqual(api.axes, [false, false]);
  assert.equal(api.grid, false);
  assert.deepEqual(api.repaint, [false, true]);
  for (const item of p.items) assert.equal(api.visible.get(item.id), !item.hidden);
  assert.ok(api.fixed.every(([, fixed, selectable]) => fixed && !selectable));
  assert.deepEqual(api.range, [p.view.xmin, p.view.xmax, p.view.ymin, p.view.ymax]);
});
test("API giả lập · ưu tiên asyncEvalCommand để chờ mô-đun GeoGebra", async () => {
  const api = stub();
  let active = 0, peak = 0;
  const sync = api.evalCommand.bind(api);
  delete api.evalCommand;
  api.asyncEvalCommand = async cmd => {
    active++;
    peak = Math.max(active, peak);
    await Promise.resolve();
    sync(cmd);
    active--;
    return "";
  };
  await render(api, { ...sample, axes: true });
  assert.equal(peak, 1);
  assert.deepEqual(api.axes, [true, true]);
});
test("API giả lập · lỗi JSON, thiếu API hay thiếu tham chiếu không xóa bản hiện tại", async () => {
  const api = stub();
  await assert.rejects(render(api, { version: 1, objects: [{}] }), { code: "SCHEMA" });
  await assert.rejects(render(api, { ...sample, objects: [{ id: "M", type: "midpoint", args: ["Z", "A"] }] }),
    { code: "MISSING_REF" });
  delete api.isDefined;
  await assert.rejects(render(api, sample), { code: "API" });
  assert.equal(api.count, 0);
});
test("API giả lập · hủy hình dựng dở và bật vẽ lại sau lỗi lệnh hoặc sai tọa độ", async () => {
  for (const overrides of [
    { evalCommand: () => false }, { isDefined: () => false }, { exists: () => false },
    { getObjectType: () => "number" },
    { getXcoord: () => NaN }, { getYcoord: () => 5.15 },
    { asyncEvalCommand: async () => { throw Error("GeoGebra refused"); } },
  ]) {
    const api = Object.assign(stub(), overrides);
    await assert.rejects(render(api, sample));
    assert.equal(api.count, 2);
    assert.equal(api.objects.size, 0);
    assert.deepEqual(api.repaint, [false, true]);
  }
});
test("Biên giới applet · bỏ qua chuỗi lệnh giả, ghép lại từ dữ liệu kiểu hóa", async () => {
  const api = stub(), typed = forApplet(compile(sample));
  typed.items[0].command = "Delete(P1)";
  await renderPlan(api, typed);
  assert.ok(api.commands.every(c => !c.includes("Delete")));
  assert.match(api.commands[0], /^P1=\(/);
});
test("Biên giới applet · chặn phương thức, tên, nhãn, số, tham chiếu giả mạo", async () => {
  for (const item of [
    { id: "G1", type: "Execute", start: "P1", end: "P2" },
    { id: "G1", type: "segment", start: "P1", end: "P2)\nDelete(P1" },
    { id: "G1", type: "text", label: 'X")', at: [0, 0] },
    { id: "p1", type: "point", expected: [0, 0] },
    { id: "P1", type: "point", expected: ["3", 4] },
    { id: "P1", type: "point", expected: [Infinity, 0] },
    { id: "G1", type: "circle", center: "P1", radius: -2 },
  ]) {
    const api = stub(), typed = forApplet(compile(sample));
    typed.items.push(item);
    await assert.rejects(renderPlan(api, typed), { code: "COMMAND" });
    assert.equal(api.count, 0);
  }
});
test("Định dạng số hữu hạn, giữ số nguyên chẵn chục và không phát ký hiệu mũ", () => {
  assert.equal(toCommand({ id: "P1", type: "point", expected: [1000, -0] }), "P1=(1000,0)");
  assert.equal(toCommand({ id: "P2", type: "point", expected: [1e-8, 3.14] }), "P2=(0.00000001,3.14)");
});
test("PNG · xác nhận đầu tệp, đuôi tệp, kích thước và Base64", () => {
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  assert.ok(decodeFile(pixel, "png", [1, 1]) instanceof Uint8Array);
  assert.throws(() => decodeFile(pixel, "png", [2, 1]), { code: "EXPORT" });
  for (const bad of ["", "!", "aGVsbG8=", pixel.slice(0, -16), null]) {
    assert.throws(() => decodeFile(bad, "png", [1, 1]), { code: "EXPORT" });
  }
});
test("GGB · phân biệt ZIP GeoGebra, sai định dạng, lỗi API, hết thời gian", async () => {
  assert.throws(() => decodeFile(btoa("PK\x03\x04test"), "ggb"), { code: "EXPORT" });
  assert.throws(() => decodeFile(btoa("PK\x03\x04geogebra.xml"), "ggb"), { code: "EXPORT" });
  assert.equal(await constructionFile({ getBase64: () => "sync" }), "sync");
  assert.equal(await constructionFile({ getBase64: cb => queueMicrotask(() => cb("async")) }), "async");
  await assert.rejects(constructionFile({ getBase64: () => { throw new Error("API"); } }, 5));
  await assert.rejects(constructionFile({ getBase64: noop }, 4));
});
test("Khung thật · tự bù phần viền applet và từ chối khi hai trục bị méo", async () => {
  const v = compile(sample).view;
  const api = {
    setPerspective: noop, setCoordSystem: noop,
    setSize(w, h) { this.w = w - 3; this.h = h - 3; },
    getViewProperties() {
      return JSON.stringify({ width: this.w, height: this.h, xMin: v.xmin, yMin: v.ymin,
        invXscale: 1 / v.scale, invYscale: this.bad ? 2 / v.scale : 1 / v.scale });
    },
  };
  await fitView(api, v);
  assert.deepEqual([api.w, api.h], [v.w, v.h]);
  api.bad = true;
  await assert.rejects(fitView(api, v), { code: "VIEW" });
});
