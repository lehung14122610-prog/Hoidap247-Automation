import { requireThat, lengthText, labelMetrics } from "./contract.mjs";
import { arcShape } from "./plane.mjs";
import { graphPaths } from "./graph.mjs";
import { regionView } from "./region.mjs";
import { conicPaths, isConic } from "./conic.mjs";
import { add, sub, mul, mid, distance, unit, perp } from "./construction.mjs";

// Width and height are logical pixels in GeoGebra's graphics view.
// Equal scale on both axes preserves circles and right angles.
function bounds(scene, width, height) {
  requireThat([width, height].every(n => Number.isInteger(n) && n >= 320 && n <= 2048),
    "DIMENSIONS", "Khung hình", "Chiều rộng và chiều cao phải là số nguyên từ 320 đến 2048 px.");
  if (scene.window) {
    const [x0, x1, y0, y1] = scene.window;
    const fit = Math.min(width / (x1 - x0), height / (y1 - y0));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    // Validate the original window first. A point on its border needs room
    // for its dot, and GeoGebra moves numbered ticks inward near an edge.
    let inset = 0;
    for (const o of scene.objects) if (o.p && !o.hidden) {
      const margin = Math.min(width / 2 - Math.abs(o.p[0] - cx) * fit,
        height / 2 - Math.abs(o.p[1] - cy) * fit);
      requireThat(margin >= -1e-7, "VIEW", o.id, "Điểm ngoài khung. Hãy mở rộng window hoặc ẩn điểm phụ.");
      if (margin < 7) inset = scene.axes ? 42 : 10;
    }
    const scale = fit * (1 - 2 * inset / Math.min(width, height));
    const dx = width / scale / 2, dy = height / scale / 2;
    return { xmin: cx - dx, xmax: cx + dx, ymin: cy - dy, ymax: cy + dy, w: width, h: height, scale };
  }
  const anchors = [];
  for (const o of scene.objects) {
    if (o.hidden) continue;
    if (o.p) anchors.push(o.p);
    else if (o.extent) anchors.push(...o.extent);
    else if (o.c) anchors.push(add(o.c, [o.r, o.r]), sub(o.c, [o.r, o.r]));
    else anchors.push(o.a, add(o.a, o.d));
  }
  const xs = anchors.map(p => p[0]), ys = anchors.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const pad = Math.max(46, Math.min(width, height) * 0.105);
  const minSpan = x1 === x0 && y1 === y0 ? 1 : 1e-8;
  const scale = Math.min((width - pad * 2) / Math.max(minSpan, x1 - x0),
    (height - pad * 2) / Math.max(minSpan, y1 - y0));
  const dx = width / scale / 2, dy = height / scale / 2;
  return { xmin: cx - dx, xmax: cx + dx, ymin: cy - dy, ymax: cy + dy, w: width, h: height, scale };
}

export function pixels(view, p) {
  return [(p[0] - view.xmin) * view.scale, (view.ymax - p[1]) * view.scale];
}
function world(view, p) {
  return [view.xmin + p[0] / view.scale, view.ymax - p[1] / view.scale];
}

// Slab clipping preserves the beginning of a ray and both ends of a segment.
export function clip(l, rect) {
  let low = l.type === "line" ? -Infinity : 0;
  let high = l.type === "segment" ? 1 : Infinity;
  for (let i = 0; i < 2; i++) {
    if (Math.abs(l.d[i]) < 1e-14) {
      if (l.a[i] < rect[i] || l.a[i] > rect[i + 2]) return null;
    } else {
      const t0 = (rect[i] - l.a[i]) / l.d[i], t1 = (rect[i + 2] - l.a[i]) / l.d[i];
      low = Math.max(low, Math.min(t0, t1));
      high = Math.min(high, Math.max(t0, t1));
      if (low > high) return null;
    }
  }
  return [add(l.a, mul(l.d, low)), add(l.a, mul(l.d, high))];
}

function markStrokes(scene, view, warnings) {
  const result = [], drawn = new Set(), parallel = new Set();
  function stroke(a, b) {
    result.push({ type: "segment", a, d: sub(b, a), mark: true });
  }
  for (const m of scene.marks) {
    if (m.type === "length") continue;
    if (m.type === "parallel") {
      const group = m.group ?? 1;
      for (const id of m.args) {
        if (parallel.has(id)) continue;
        parallel.add(id);
        const line = scene.by.get(id);
        const ends = clip(line, [view.xmin, view.ymin, view.xmax, view.ymax]);
        requireThat(ends && distance(...ends) * view.scale >= 22 + 10 * group,
          "MARK", id, "Phần đường nhìn thấy quá ngắn để đặt dấu song song.");
        // Choose a consistent direction even when two segments are stored
        // in opposite order on a polygon boundary.
        let u = unit(line.d);
        if ((Math.abs(u[0]) > 1e-8 ? u[0] : u[1]) < 0) u = mul(u, -1);
        const v = perp(u), pad = (11 + 4 * (group - 1)) / view.scale;
        const anchor = [0.38, 0.62, 0.5, 0.26, 0.74].map(t => add(ends[0], mul(sub(ends[1], ends[0]), t)))
          .find(([x, y]) => {
            const rect = [x - pad, y - pad, x + pad, y + pad];
            return !scene.objects.some(o => {
              if (o.hidden || o.id === id) return false;
              if (o.p) return contains(rect, o.p);
              if (o.d && Math.abs(u[0] * o.d[1] - u[1] * o.d[0]) < 1e-8) return false;
              return hit(o, rect);
            });
          });
        requireThat(anchor, "MARK", id, "Không đủ chỗ cho dấu song song. Đổi khung hoặc ẩn đường phụ.");
        for (let i = 0; i < group; i++) {
          const tip = add(anchor, mul(u, (4 + 8 * (i - (group - 1) / 2)) / view.scale));
          const back = sub(tip, mul(u, 9 / view.scale));
          for (const sign of [1, -1]) stroke(tip, add(back, mul(v, 5 * sign / view.scale)));
        }
      }
      continue;
    }
    const points = m.args.map(id => scene.by.get(id).p);
    if (m.type === "angle" || m.type === "equal_angle") {
      for (let i = 0; i < points.length; i += 3) {
        const [a, b, c] = points.slice(i, i + 3);
        const u = unit(sub(a, b)), v = unit(sub(c, b));
        const k = Math.min(23 / view.scale, 0.26 * distance(a, b), 0.26 * distance(c, b));
        if (k * view.scale < 9) warnings.add("Góc quá nhỏ để đặt ký hiệu rõ ràng.");
        for (let j = 0; j < (m.group ?? 1); j++) {
          const r = k + j * 4 / view.scale;
          const arc = arcShape("arc", b, add(b, mul(u, r)), add(b, mul(v, r)), "minor", "$.marks");
          arc.mark = true;
          if (m.type === "angle") {
            arc.measure = { value: m.value, at: add(b, mul(unit(add(u, v)), k + 26 / view.scale)) };
          }
          result.push(arc);
        }
      }
    } else if (m.type === "right_angle") {
      const [a, b, c] = points;
      const u = unit(sub(a, b)), v = unit(sub(c, b));
      const size = Math.min(16 / view.scale, distance(a, b) * 0.23, distance(c, b) * 0.23);
      if (size * view.scale < 6) warnings.add("Dấu vuông góc quá nhỏ. Hãy tăng khung hình.");
      const p = add(b, mul(u, size)), q = add(b, mul(v, size));
      const corner = add(p, mul(v, size));
      stroke(p, corner);
      stroke(corner, q);
    } else {
      const group = m.group ?? 1;
      for (let i = 0; i < 4; i += 2) {
        const key = m.args.slice(i, i + 2).sort().join(":");
        if (drawn.has(key)) continue;
        drawn.add(key);
        const a = points[i], b = points[i + 1], u = unit(sub(b, a));
        const tick = mul(perp(u), 5.5 / view.scale);
        const gap = Math.min(4.4 / view.scale, distance(a, b) / (group + 1));
        if (distance(a, b) * view.scale < 10 + group * 5) warnings.add("Vạch bằng nhau có thể quá sát đầu đoạn.");
        // Prefer the midpoint, but never put a tick directly on a marked midpoint
        // or an intersecting construction when there is a clear nearby location.
        const clearance = (10 + 2.2 * (group - 1)) / view.scale;
        const anchor = [0.5, 0.43, 0.57, 0.36, 0.64, 0.29, 0.71]
          .map(t => add(a, mul(sub(b, a), t)))
          .find(p => !scene.objects.some(o => {
            if (o.hidden) return false;
            if (o.p) return distance(p, o.p) < clearance;
            if (o.d && Math.abs(o.d[0] * u[1] - o.d[1] * u[0]) < 1e-8) return false;
            const [x, y] = p;
            return hit(o, [x - clearance, y - clearance, x + clearance, y + clearance]);
          }));
        if (!anchor) warnings.add("Vạch trên " + key.replace(":", "–") + " có thể đè lên điểm hoặc đường khác.");
        for (let j = 0; j < group; j++) {
          const center = add(anchor ?? mid(a, b), mul(u, (j - (group - 1) / 2) * gap));
          stroke(sub(center, tick), add(center, tick));
        }
      }
    }
  }
  return result;
}

function hit(shape, rect) {
  if (shape.paths) {
    return shape.paths.some(path => {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        if (Math.max(a[0], b[0]) < rect[0] || Math.min(a[0], b[0]) > rect[2] ||
            Math.max(a[1], b[1]) < rect[1] || Math.min(a[1], b[1]) > rect[3]) continue;
        if (clip({ type: "segment", a, d: sub(b, a) }, rect)) return true;
      }
      return false;
    });
  }
  if (shape.type !== "circle") return Boolean(clip(shape, rect));
  // A ring touches a rectangle iff its radius is between the nearest and
  // farthest distances from the center to that rectangle.
  const [x, y] = shape.c;
  const min = Math.hypot(Math.max(0, rect[0] - x, x - rect[2]), Math.max(0, rect[1] - y, y - rect[3]));
  const max = Math.hypot(Math.max(Math.abs(x - rect[0]), Math.abs(x - rect[2])),
    Math.max(Math.abs(y - rect[1]), Math.abs(y - rect[3])));
  return min <= shape.r && max >= shape.r;
}

const contains = (r, p) => p[0] >= r[0] && p[1] >= r[1] && p[0] <= r[2] && p[1] <= r[3];
const expand = (r, d) => [r[0] - d, r[1] - d, r[2] + d, r[3] + d];
const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function placeLabels(scene, view, shapes, warnings, lengths = [], coordinate = id => scene.by.get(id).p) {
  const labels = [];
  const points = scene.objects.filter(o => o.p && !o.hidden).map(o => {
    if (o.otherRoot && distance(o.p, o.otherRoot) * view.scale < 2) {
      warnings.add("Giao điểm " + o.id + " và nghiệm còn lại cách nhau dưới 2 px trên hình. Hãy kiểm tra nhánh đã chọn.");
    }
    return { id: o.id, p: pixels(view, o.p) };
  });
  const ink = shapes.flatMap(o => o.lines ?? [o]).map(o => o.paths ? { paths: o.paths.map(path => path.map(p => pixels(view, p))) } : o.c
    ? { type: "circle", c: pixels(view, o.c), r: o.r * view.scale }
    : { type: o.type, a: pixels(view, o.a), d: [o.d[0] * view.scale, -o.d[1] * view.scale] });
  if (scene.axes) {
    const origin = pixels(view, [0, 0]);
    for (const d of [[1, 0], [0, 1]]) ink.push({ type: "line", a: origin, d });
  }
  const ticks = [];
  if (scene.family === "graph" && scene.axes) {
    const [x, y] = pixels(view, [0, 0]);
    // GeoGebra chooses its own tick spacing. Leave space on the numbered
    // side of each axis rather than guessing which ticks it will select.
    if (x >= 0 && x <= view.w) ticks.push([x - 37, 0, x < 37 ? x + 37 : x, view.h]);
    if (y >= 0 && y <= view.h) ticks.push([0, y > view.h - 26 ? y - 26 : y, view.w, y + 26]);
  }
  const reserved = shapes.filter(s => s.measure).map(({ measure }) => {
    const [x, y] = pixels(view, measure.at), width = String(measure.value).length * 5.5 + 8;
    const rect = [x - width, y - 11, x + width, y + 11];
    if (ink.some(o => hit(o, rect)) || points.some(p => contains(rect, p.p)) ||
        rect[0] < 0 || rect[1] < 0 || rect[2] > view.w || rect[3] > view.h) {
      warnings.add("Kiểm tra vị trí số đo " + measure.value + "° trên hình.");
    }
    return rect;
  });
  // The numeric value was verified in the original (possibly 3D) metric.
  // Only placement uses the screen projection, never the printed length.
  for (const m of scene.marks ?? []) if (m.type === "length") {
    const [a, b] = m.args.map(id => pixels(view, coordinate(id)));
    const label = lengthText(m.value, m.unit), width = 6 * label.length + 4;
    const key = m.args.join("–");
    requireThat(distance(a, b) >= Math.max(28, width + 12), "MARK", key,
      "Cạnh nhìn thấy quá ngắn để đặt số đo. Đổi góc nhìn hoặc tăng kích thước hình.");
    const d = sub(b, a), normal = perp(unit(d));
    const sign = (mid(a, b)[0] - view.w / 2) * normal[0] +
      (mid(a, b)[1] - view.h / 2) * normal[1] >= 0 ? 1 : -1;
    const base = Math.abs(normal[0]) * width + Math.abs(normal[1]) * 12 + 7 + (scene.family === "space" ? 10 : 0);
    let best;
    for (const offset of [0, 6, 14]) for (const t of [0.5, 0.43, 0.57, 0.35, 0.65]) for (const side of [1, -1]) {
      const [x, y] = add(add(a, mul(d, t)), mul(normal, (base + offset) * sign * side));
      const rect = [x - width, y - 12, x + width, y + 12], box = expand(rect, 4);
      const score = Math.abs(t - 0.5) * 60 + offset + (side < 0 ? 8 : 0);
      if (best && score >= best.score) continue;
      if (box[0] < 1 || box[1] < 1 || box[2] > view.w - 1 || box[3] > view.h - 1 ||
          points.some(p => contains(box, p.p)) || ink.some(o => hit(o, box)) ||
          reserved.some(r => overlap(box, r)) || ticks.some(r => overlap(box, r))) continue;
      best = { args: m.args, distance: m.value, unit: m.unit, at: world(view, [x, y]), rect, score };
    }
    requireThat(best, "MARK", key, "Không đủ chỗ ghi số đo mà không che nét. Đổi khung hoặc ẩn đường phụ.");
    reserved.push(best.rect);
    lengths.push(best);
  }
  for (let i = 0; i < points.length; i++) {
    const { id, p } = points[i];
    const close = points.slice(0, i).find(q => distance(p, q.p) < 9);
    if (close) warnings.add("Hai điểm " + id + " và " + close.id + " ở sát hoặc trùng nhau.");
    const { halfW, halfH } = labelMetrics(id, view.w);
    const toward = Math.atan2(p[1] - view.h / 2, p[0] - view.w / 2);
    let best = null;
    function consider(cx, cy, angle, radius) {
      const rect = [cx - halfW, cy - halfH, cx + halfW, cy + halfH];
      const margin = expand(rect, 5);
      if (margin[0] < 0 || margin[1] < 0 || margin[2] > view.w || margin[3] > view.h) return;
      const blocked = labels.some(l => overlap(margin, l.rect)) || points.some(q => contains(margin, q.p)) ||
        reserved.some(r => overlap(margin, r));
      const touches = ink.some(o => hit(o, expand(rect, 3)));
      const score = radius + 9 * (1 - Math.cos(angle - toward)) +
        (touches ? 180 : 0) + (blocked ? 2000 : 0) + (ticks.some(r => overlap(expand(rect, 3), r)) ? 90 : 0);
      if (!best || score < best.score) {
        best = { id, at: world(view, [cx, cy]), rect, score, blocked, clipped: false, touches, radius };
      }
    }
    for (const radius of [23, 29, 38, 51, 68, 88, 114]) {
      for (let k = 0; k < 24; k++) {
        const angle = k * Math.PI / 12;
        consider(p[0] + Math.cos(angle) * radius, p[1] + Math.sin(angle) * radius, angle, radius);
      }
      if (best && best.score < radius + 6) break;
    }
    // A long identifier can be wider than the entire radial search at a
    // corner. Anchor its nearest edge inside the frame, without moving the
    // point or changing the graph's explicit coordinate window.
    if (!best || best.blocked || best.touches || best.radius >= 68 || ticks.some(r => overlap(expand(best.rect, 3), r))) {
      const bound = (v, half, span) => Math.max(half + 6, Math.min(span - half - 6, v));
      for (const dy of [0, -23, 23, -38, 38, -44, 44, -55, 55, -78, 78, -102, 102]) {
        for (const dx of [0, -halfW - 11, halfW + 11, -halfW - 21, halfW + 21, -halfW - 27, halfW + 27, -halfW - 45, halfW + 45, -48, 48]) {
          const x = bound(p[0] + dx, halfW, view.w);
          const y = bound(p[1] + dy, halfH, view.h);
          consider(x, y, Math.atan2(y - p[1], x - p[0]), Math.hypot(x - p[0], y - p[1]));
        }
      }
    }
    requireThat(best, "VIEW", id, "Nhãn không vừa khung. Hãy rút ngắn tên hoặc tăng kích thước khung.");
    const [l, t, r, b] = best.rect;
    const gap = Math.hypot(Math.max(l - p[0], p[0] - r, 0), Math.max(t - p[1], p[1] - b, 0));
    if (best.blocked || best.touches || gap >= 52 || ticks.some(r => overlap(expand(best.rect, 3), r))) {
      warnings.add("Kiểm tra vị trí nhãn " + id + ". Có thể cần ẩn bớt điểm phụ hoặc đổi khung hình.");
    }
    labels.push(best);
  }
  // Match each visible function to its own colored label. Pick a short,
  // nearby offset clear of ticks, other curves, point labels and the frame.
  const plots = shapes.filter(s => s.type === "function" || s.type === "piecewise" || s.type === "parametric");
  if (plots.length > 1) for (const plot of plots) {
    const w = Math.max(12.5, labelMetrics(plot.id, view.w).halfW);
    let best;
    for (const path of plot.paths) {
      const stride = Math.max(1, Math.ceil(path.length / 50));
      for (let i = 0; i < path.length; i += stride) {
        const [x, y] = pixels(view, path[i]);
        if (x < 20 || x > view.w - 20 || y < 20 || y > view.h - 20) continue;
        for (const [dx, dy] of [[0, -22], [0, 22], [w + 10, 0], [-w - 10, 0],
          [w + 8, -21], [-w - 8, -21], [w + 8, 21], [-w - 8, 21], [0, 38], [0, -38]]) {
          const u = x + dx, v = y + dy;
          const rect = [u - w, v - 12, u + w, v + 12], padded = expand(rect, 5);
          if (padded[0] < 2 || padded[1] < 2 || padded[2] > view.w - 2 || padded[3] > view.h - 2) continue;
          const score = Math.abs(x - view.w * 0.78) + Math.abs(y - view.h * 0.3) * 0.16 + Math.hypot(dx, dy);
          if ((best && best.score <= score) || labels.some(l => overlap(padded, l.rect)) ||
            points.some(p => contains(padded, p.p)) || reserved.some(r => overlap(padded, r)) ||
            ticks.some(r => overlap(padded, r)) || ink.some(o => hit(o, padded))) continue;
          best = { id: plot.id, rect, at: world(view, [u, v]), color: plot.color, score };
        }
      }
    }
    if (best) labels.push(best);
    else warnings.add("Chưa đủ chỗ đặt nhãn đồ thị " + plot.id + ". Hãy đổi khung hoặc ẩn bớt đường.");
  }
  return labels;
}

export function layout(scene, { width = 900, height = 600 } = {}) {
  const view = bounds(scene, width, height), warnings = new Set();
  const shapes = scene.objects.filter(o => !o.hidden && !o.p);
  for (const o of shapes) {
    if (isConic(o)) o.paths = conicPaths(o, view);
    if (o.type === "inequality") Object.assign(o, regionView(o, view));
    if (o.type === "function" || o.type === "piecewise" || o.type === "parametric" || o.type === "shade") {
      o.paths = graphPaths(o, view);
      const rect = [view.xmin, view.ymin, view.xmax, view.ymax];
      requireThat(hit(o, rect), "DOMAIN", o.id, "Không thấy đồ thị trong khung. Kiểm tra biểu thức và window.");
    }
  }
  shapes.push(...markStrokes(scene, view, warnings));
  const lengths = [];
  const labels = placeLabels(scene, view, shapes, warnings, lengths);
  return { shapes, view, labels, lengths, warnings: [...warnings] };
}
