// Orthographic projection for framing, collision checks and the editable draft.
// The exported geometry itself stays in 3D throughout the GeoGebra construction.
import { requireThat } from "./contract.mjs";
import { add, sub, mul, dot, cross, distance, unit, basis, isLine } from "./space-math.mjs";
import { placeLabels } from "./layout.mjs";
import { toCommand } from "./commands.mjs";

const ring = (c, r, [u, v], minor = r) => Array.from({ length: 129 }, (_, i) => {
  const angle = i * Math.PI / 64;
  return add(c, add(mul(u, r * Math.cos(angle)), mul(v, minor * Math.sin(angle))));
});

export function compileSpace(scene, { width = 900, height = 600 } = {}) {
  requireThat([width, height].every(n => Number.isInteger(n) && n >= 320 && n <= 2048),
    "DIMENSIONS", "Khung hình", "Chiều rộng và chiều cao phải là số nguyên từ 320 đến 2048 px.");
  const visible = scene.objects.filter(o => !o.hidden);
  const camera = scene.camera, u = unit(cross([0, 0, 1], camera)), v = unit(cross(camera, u));
  const project = p => [dot(u, p), dot(v, p)];
  const all = [], anchors = [];
  const pathsOf = new Map();
  const warnings = new Set();
  // Collect actual outlines. The sphere silhouette is orthogonal to the camera.
  for (const o of visible) {
    if (o.section && Math.abs(dot(o.n, camera)) < 0.2) {
      warnings.add("Thiết diện gần song song hướng nhìn. Thử thay đổi camera để thấy rõ hơn.");
    }
    const world = o.p ? [o.p] : o.extent;
    all.push(...world);
    anchors.push(...world.map(project));
    if (!o.r && o.type !== "ellipse") continue;
    let paths;
    if (o.type === "ellipse") {
      paths = [ring(o.c, o.a, [o.major, o.minor], o.b)];
    } else if (o.type === "sphere") {
      paths = [ring(o.c, o.r, [u, v]), ring(o.c, o.r, [[1, 0, 0], [0, 1, 0]])];
    } else {
      const frame = basis(o.n), bottom = ring(o.c, o.r, frame);
      paths = [bottom];
      if (o.type === "cylinder") paths.push(ring(o.top, o.r, frame));
      if (o.top) {
        // Tangent generators for cylinders and cones seen from an oblique angle.
        const eye = sub(camera, mul(o.n, dot(camera, o.n))), len = Math.hypot(...eye);
        if (len > 1e-8) {
          const toward = unit(eye), side = unit(cross(o.n, toward));
          const offset = o.type === "cylinder" ? 0 : -o.r * dot(camera, o.n) / (o.height * len);
          if (Math.abs(offset) < 1) for (const sign of [-1, 1]) {
            const radial = mul(add(mul(toward, offset), mul(side, sign * Math.sqrt(1 - offset ** 2))), o.r);
            paths.push([add(o.c, radial), o.type === "cylinder" ? add(o.top, radial) : o.top]);
          }
        }
      }
    }
    pathsOf.set(o, paths);
    for (const path of paths) anchors.push(...path.map(project));
  }
  if (scene.axes) anchors.push([0, 0]);
  const ranges = [0, 1].map(axis => {
    const values = anchors.map(p => p[axis]);
    return [Math.min(...values), Math.max(...values)];
  });
  const [[x0, x1], [y0, y1]] = ranges;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const padding = Math.max(48, Math.min(width, height) * 0.14);
  const extent = Math.max(x1 - x0, y1 - y0);
  const scale = extent < 1e-8 ? Math.min(width, height) / 5 :
    Math.min((width - 2 * padding) / (x1 - x0 || 1e-10), (height - 2 * padding) / (y1 - y0 || 1e-10));
  requireThat(scale >= 0.001 && scale <= 1e6, "VIEW", "Khung 3D", "Hãy đổi đơn vị hoặc góc nhìn.");
  const depths = all.map(p => dot(camera, p));
  const depth = (Math.max(...depths) + Math.min(...depths)) / 2;
  const lift = ([x, y], z) => add(add(mul(u, x), mul(v, y)), mul(camera, z));
  const view = { w: width, h: height, scale, camera, center: lift([cx, cy], depth),
    xmin: cx - width / scale / 2, xmax: cx + width / scale / 2,
    ymin: cy - height / scale / 2, ymax: cy + height / scale / 2 };
  const items = [], coords = new Map(), faceIds = new Map(), pointIds = {};
  function emit(type, data) {
    const id = (type === "point" ? "P" : "G") + (items.length + 1);
    const item = { id, type, space: true, ...data };
    items.push({ ...item, command: toCommand(item) });
    return id;
  }
  const key = p => p.map(n => n.toFixed(12)).join(",");
  function point(p, hidden = true, aux = false) {
    const id = emit("point", { expected: p, hidden, aux });
    coords.set(key(p), id);
    return id;
  }
  const helper = p => coords.get(key(p)) ?? point(p);
  for (const o of visible) if (o.p) pointIds[o.id] = point(o.p, false, o.aux);
  const shapes = [];
  function draftLine(type, p, q, data = {}) {
    const a = project(p), b = project(q), d = sub(b, a);
    if (Math.hypot(...d) * scale < 0.4) {
      warnings.add("Một cạnh thẳng hướng nhìn. Đổi camera để phân biệt các đỉnh.");
      return;
    }
    shapes.push({ ...data, type, a, d, ...(type === "vector" && { paths: [[a, b]] }) });
  }
  function polygon(o, style) {
    if (!faceIds.has(o.id)) faceIds.set(o.id, emit("polygon", {
      ...style, vertices: o.vertices.map(helper), quantity: o.area,
    }));
    return faceIds.get(o.id);
  }
  for (const o of visible) {
    if (o.p) continue;
    const style = { aux: o.aux, fill: o.fill, section: !!o.section };
    if (isLine(o) || o.type === "vector") {
      emit(o.type, { start: helper(o.a), end: helper(o.b), aux: o.aux });
      draftLine(o.type, o.a, o.b, { id: o.id, aux: o.aux });
    } else if (o.type === "plane") {
      emit("plane", { ...style, vertices: o.points.map(helper) });
      const [r, s] = basis(o.n), k = Math.min(width, height) / (scale * 3);
      const patch = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]]
        .map(([i, j]) => project(add(o.a, add(mul(r, k * i), mul(s, k * j)))));
      shapes.push({ id: o.id, type: o.type, paths: [patch], aux: true, fill: o.fill });
    } else if (o.type === "polygon") {
      polygon(o, style);
      shapes.push({ id: o.id, type: o.type, ...style, paths: [[...o.vertices, o.vertices[0]].map(project)] });
    } else if (o.type === "polyhedron") {
      // Each supporting face is a real GeoGebra 3D Polygon. Geometric volume
      // and section belong to the verified JSON solid, not a fake GGB solid.
      for (const f of o.faces) {
        emit("polygon", {...style, vertices:f.vertices.map(helper), quantity:f.area});
        shapes.push({type:"polygon", ...style,paths:[[...f.vertices,f.vertices[0]].map(project)]});
      }
    } else if (o.type === "prism" || o.type === "pyramid") {
      const base = polygon(o.base, o.base.hidden ? style : { aux: o.base.aux, fill: o.base.fill });
      emit(o.type, { ...style, base, top: helper(o.top), quantity: o.volume });
      for (const [a, b] of o.edges) draftLine("segment", a, b, { aux: o.aux });
    } else {
      if (o.type === "ellipse") {
        emit("ellipse", { ...style, foci: o.foci.map(helper), through: helper(o.through), quantity: o.area });
      } else {
        emit(o.type, { ...style, center: helper(o.c), radius: o.r,
          ...(o.type === "circle" && { normal: o.n }), ...(o.top && { top: helper(o.top), quantity: o.volume }) });
      }
      const paths = pathsOf.get(o).map(path => path.map(project));
      shapes.push({ id: o.id, type: o.type, ...style, paths });
    }
  }
  for (const mark of scene.marks) {
    if (mark.type === "length") continue;
    const [a, b, c] = mark.args.map(id => scene.by.get(id).p);
    const k = Math.min(20 / scale, distance(a, b) * 0.23, distance(c, b) * 0.23);
    const p = add(b, mul(unit(sub(a, b)), k)), r = add(b, mul(unit(sub(c, b)), k));
    const q = sub(add(p, r), b);
    for (const [start, end] of [[p, q], [q, r]]) {
      emit("segment", { start: helper(start), end: helper(end), mark: true });
      draftLine("segment", start, end, { mark: true });
    }
  }
  const points = visible.filter(o => o.p).map(o => ({
    id: o.id, p: project(o.p), aux: o.aux, ...(o.otherRoot && { otherRoot: project(o.otherRoot) }),
  }));
  const ink = [...shapes];
  if (scene.axes) for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const d = project(axis);
    if (Math.hypot(...d) > 1e-6) ink.push({ type: "line", a: [0, 0], d, aux: true, axis: true });
  }
  const lengths = [];
  const labels = placeLabels({ family: "space", objects: points, marks: scene.marks }, view, ink, warnings, lengths,
    id => project(scene.by.get(id).p));
  for (const { args, distance, unit, at } of lengths) {
    const depth = args.map(id => dot(scene.by.get(id).p, camera));
    emit("text", { distance, unit, at: lift(at, Math.max(...depth) + 0.02 / scale) });
  }
  for (const label of labels) {
    const world = scene.by.get(label.id).p;
    emit("text", { label: label.id, at: lift(label.at, dot(world, camera) + 0.01 / scale) });
  }
  requireThat(items.length <= 1100, "COUNT", "$", "Quá nhiều đối tượng sau khi biên dịch.");
  return { family: "space", items, points, labels, lengths, pointIds, shapes: ink, view, axes: scene.axes, grid: false,
    mode: scene.mode, assumed: scene.assumed, warnings: [...warnings], verified: scene.assertions.length,
    marks: scene.marks.length, checks: scene.assertions, symbols: scene.marks };
}
