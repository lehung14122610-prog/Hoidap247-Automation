// Additional planar constructions. All numeric inputs have already passed the schema.
import { requireThat } from "./contract.mjs";
import {
  EPS, add, sub, mul, dot, cross, norm, distance, mid, perp, unit, near, samePoint,
  projection, onObject, bounded, sameMeasure, compareDistance,
} from "./euclid.mjs";

const TAU = 2 * Math.PI;
const rad = degrees => degrees * Math.PI / 180;
const rotate = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const polar = (center, r, t) => add(center, [r * Math.cos(t), r * Math.sin(t)]);

export function measureAngle(a, b, c, path) {
  const u = unit(sub(a, b), path), v = unit(sub(c, b), path);
  return Math.atan2(Math.abs(cross(u, v)), dot(u, v)) * 180 / Math.PI;
}

function regular(a, b, count, index, path) {
  requireThat(index < count, "RANGE", path, "Chỉ số đỉnh phải nhỏ hơn số cạnh. Hai đỉnh đầu có chỉ số 0, 1.");
  const edge = sub(b, a);
  unit(edge, path);
  const center = add(mid(a, b), mul(perp(edge), 0.5 / Math.tan(Math.PI / count)));
  return add(center, rotate(sub(a, center), index * TAU / count));
}

export function specialTemplate(t, dimension) {
  const path = "$.template";
  const vertices = t.vertices ?? [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].slice(0, t.count ??
    (t.kind.includes("triangle") ? 3 : 4));
  const [a, b, c, d] = vertices;
  const marks = [];
  const right = (...args) => marks.push({ type: "right_angle", args });
  const equal = (group, ...args) => marks.push({ type: "equal_length", args, group });
  let coords;
  switch (t.kind) {
    case "regular_polygon": {
      requireThat(vertices.length === t.count, "COUNT", path, "Số tên đỉnh phải khớp với count.");
      const side = dimension("side", 3);
      coords = vertices.map((_, i) => regular([0, 0], [side, 0], t.count, i, path));
      break;
    }
    case "triangle_sas": {
      const angle = rad(dimension("degrees", 55));
      coords = [[0, 0], [dimension("ab", 6), 0], polar([0, 0], dimension("ac", 4.5), angle)];
      break;
    }
    case "triangle_asa": {
      const base = dimension("base", 6);
      const beta = rad(dimension("angleB", 55)), gamma = rad(dimension("angleC", 40));
      requireThat(beta + gamma < Math.PI - EPS, "CONTRADICTION", path, "Tổng hai góc đáy phải nhỏ hơn 180°.");
      const ab = base * Math.sin(gamma) / Math.sin(beta + gamma);
      coords = [polar([0, 0], ab, beta), [0, 0], [base, 0]];
      break;
    }
    case "right_isosceles_triangle": {
      const s = dimension("side", 5);
      coords = [[0, 0], [s, 0], [0, s]];
      right(b, a, c);
      equal(1, a, b, a, c);
      break;
    }
    case "rhombus": {
      const s = dimension("side", 5), v = polar([0, 0], s, rad(dimension("degrees", 62)));
      coords = [[0, 0], [s, 0], add([s, 0], v), v];
      equal(1, a, b, b, c);
      equal(1, c, d, d, a);
      break;
    }
    case "kite": {
      const half = dimension("width", 5) / 2;
      coords = [[0, dimension("above", 2)], [-half, 0], [0, -dimension("below", 4)], [half, 0]];
      equal(1, a, b, a, d);
      equal(2, b, c, d, c);
      break;
    }
    case "right_trapezoid":
    case "isosceles_trapezoid": {
      const base = dimension("base", 7), top = dimension("top", base * 0.56);
      const h = dimension("height", 3.5);
      const offset = t.kind === "right_trapezoid" ? 0 : (base - top) / 2;
      coords = [[0, 0], [base, 0], [top + offset, h], [offset, h]];
      if (t.kind === "right_trapezoid") right(b, a, d);
      else equal(1, a, d, b, c);
      break;
    }
    default: return null;
  }
  return {
    marks,
    ops: [
      ...vertices.map((id, i) => ({ id, type: "point", xy: coords[i] })),
      ...vertices.map((id, i) => ({
        id: "edge_" + (i + 1), type: "segment", args: [id, vertices[(i + 1) % vertices.length]],
      })),
    ],
  };
}

export function polygonEdges(shape) {
  const points = shape.vertices;
  const n = points.length - (shape.type === "polyline" ? 1 : 0);
  return points.slice(0, n).map((a, i) => ({
    type: "segment", a, d: sub(points[(i + 1) % points.length], a),
  }));
}

// Validate the boundary before computing area. Includes concave, simple polygons.
export function polygonArea(vertices, path) {
  const edges = polygonEdges({ vertices });
  const n = edges.length;
  const check = (ok, message) => requireThat(ok, "POLYGON", path, message);
  let twice = 0;
  const origin = vertices[0];
  for (let i = 0; i < n; i++) {
    const e = edges[i], u = unit(e.d, path);
    twice += cross(sub(e.a, origin), e.d);
    check(Math.abs(cross(u, unit(edges[(i + 1) % n].d, path))) > EPS, "Ba đỉnh liên tiếp thẳng hàng.");
    for (let j = i + 1; j < n; j++) {
      const f = edges[j];
      check(!samePoint(e.a, f.a), "Đa giác có hai đỉnh trùng nhau.");
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const v = unit(f.d, path), det = cross(u, v);
      const d = sub(f.a, e.a);
      if (Math.abs(det) <= EPS) {
        check(!onObject(e, f.a) && !onObject(f, e.a) &&
          !onObject(e, add(f.a, f.d)) && !onObject(f, add(e.a, e.d)), "Hai cạnh đa giác chồng nhau.");
      } else {
        const s = cross(d, v) / det, t = cross(d, u) / det;
        check(s < -EPS || s > norm(e.d) + EPS || t < -EPS || t > norm(f.d) + EPS,
          "Đa giác tự cắt. Sắp xếp đỉnh theo thứ tự trên đường biên.");
      }
    }
  }
  check(Math.abs(twice) > 1e-12, "Đa giác suy biến.");
  return Math.abs(twice) / 2;
}

export function arcShape(type, center, start, end, direction, path) {
  const r = distance(center, start);
  requireThat(r > EPS && near(r, distance(center, end)) && !samePoint(start, end),
    "DEGENERATE", path, "Cung cần hai đầu mút khác nhau, cách đều tâm với bán kính dương.");
  const u = unit(sub(start, center)), v = unit(sub(end, center));
  const angle = Math.atan2(cross(u, v), dot(u, v));
  if (Math.abs(Math.PI - Math.abs(angle)) <= EPS) {
    requireThat(["ccw", "cw"].includes(direction), "CHOICE", path, "Nửa đường tròn cần chọn cw hoặc ccw.");
  }
  const ccw = (angle + TAU) % TAU;
  const reverse = direction === "cw" || (direction === "minor" && ccw > Math.PI) ||
    (direction === "major" && ccw < Math.PI);
  const sweep = reverse ? TAU - ccw : ccw;
  requireThat(sweep > EPS && sweep < TAU - EPS, "DEGENERATE", path, "Cung quá nhỏ hoặc trùng đầu mút.");
  if (reverse) [start, end] = [end, start];
  const t = Math.atan2(start[1] - center[1], start[0] - center[0]);
  const count = Math.max(12, Math.ceil(40 * sweep));
  const points = Array.from({ length: count + 1 }, (_, i) => polar(center, r, t + sweep * i / count));
  if (type === "sector") points.push(center, start);
  return { type, center, start, end, sweep, r, paths: [points], extent: points };
}

export function buildPlanar(op, by, path, { point, line, choose, verticesOfTriangle }) {
  const { type, args = [] } = op;
  const [a, b, c] = args;
  const check = (ok, message) => requireThat(ok, "DEGENERATE", path, message);
  function circle(key) {
    const o = by.get(key);
    requireThat(o.type === "circle", "REF_TYPE", path, key + " phải là đường tròn.");
    return o;
  }
  switch (type) {
    case "polygon":
    case "polyline": {
      const vertices = args.map(point);
      const closed = type === "polygon";
      const area = closed ? polygonArea(vertices, path) : null;
      for (let i = 1; i < vertices.length; i++) unit(sub(vertices[i], vertices[i - 1]), path);
      return { vertices, area, fill: op.fill ?? 0, paths: [closed ? [...vertices, vertices[0]] : vertices],
        extent: vertices };
    }
    case "regular_vertex": return { p: regular(point(a), point(b), op.count, op.index, path) };
    case "translate": return { p: add(point(a), sub(point(c), point(b))) };
    case "reflect_line": return { p: sub(mul(projection(point(a), line(b)), 2), point(a)) };
    case "reflect_point": return { p: sub(mul(point(b), 2), point(a)) };
    case "rotate": return { p: add(point(b), rotate(sub(point(a), point(b)), rad(op.degrees))) };
    case "dilate":
      check(Math.abs(op.factor) > EPS, "Tỉ số vị tự phải khác 0.");
      return { p: add(point(b), mul(sub(point(a), point(b)), op.factor)) };
    case "vector": {
      const d = sub(point(b), point(a));
      unit(d, path);
      return { a: point(a), d, points: args, extent: [point(a), point(b)], paths: [[point(a), point(b)]] };
    }
    case "perp_bisector":
      return { type: "line", a: mid(point(a), point(b)), d: unit(perp(sub(point(b), point(a))), path) };
    case "point_on_circle": {
      const o = circle(a);
      return { p: polar(o.c, o.r, rad(op.degrees)) };
    }
    case "chord": {
      const o = circle(c), start = point(a), end = point(b);
      check(near(distance(o.c, start), o.r) && near(distance(o.c, end), o.r), "Hai đầu dây phải thuộc đường tròn.");
      const d = sub(end, start);
      unit(d, path);
      return { type: "segment", a: start, d, points: [a, b] };
    }
    case "arc": case "sector":
      return { ...arcShape(type, point(a), point(b), point(c), op.direction, path), fill: op.fill ?? 0.16 };
    case "tangent": case "contact": case "polar": {
      const p = point(a), o = circle(b), length = distance(p, o.c);
      const u = unit(sub(p, o.c), path);
      if (type === "tangent") {
        check(compareDistance(length, o.r, p, o.c) === 0, "Tiếp tuyến cần một điểm nằm trên đường tròn. Dùng contact cho điểm ngoài.");
        return { type: "line", a: p, d: perp(u) };
      }
      const x = o.r * o.r / length, base = add(o.c, mul(u, x));
      if (type === "polar") {
        check(base.every(bounded), "Đường đối cực nằm ngoài giới hạn tọa độ.");
        return { type: "line", a: base, d: perp(u) };
      }
      check(length > o.r + EPS, "Hai tiếp điểm chỉ xác định từ một điểm nằm ngoài đường tròn.");
      const delta = mul(perp(u), Math.sqrt(Math.max(0, o.r * o.r - x * x)));
      const hit = choose([add(base, delta), sub(base, delta)], op, point, path);
      check(near(distance(o.c, hit), o.r) && Math.abs(dot(unit(sub(p, hit)), unit(sub(hit, o.c)))) < EPS,
        "Không xác minh được điều kiện tiếp xúc.");
      return { p: hit };
    }
    case "centroid": case "circumcenter": case "orthocenter": case "incenter":
    case "incircle": case "circumcircle": case "angle_bisector": {
      const { a: A, b: B, c: C, u, v } = verticesOfTriangle(args, point, path);
      if (type === "angle_bisector") return { type: "ray", a: B, d: unit(add(unit(sub(A, B)), unit(sub(C, B))), path) };
      if (type === "centroid") return { p: mul(add(add(A, B), C), 1 / 3) };
      if (type === "incenter" || type === "incircle") {
        const x = distance(B, C), y = distance(A, C), z = distance(A, B);
        const center = mul(add(add(mul(A, x), mul(B, y)), mul(C, z)), 1 / (x + y + z));
        if (type === "incenter") return { p: center };
        const r = Math.abs(cross(u, v)) / (x + y + z);
        check(r > EPS && [[A, B], [B, C], [C, A]].every(([s, t]) =>
          near(Math.abs(cross(sub(center, s), unit(sub(t, s)))), r)), "Đường tròn nội tiếp suy biến.");
        return { type: "circle", c: center, r };
      }
      const center = add(A, mul(sub(mul(perp(u), dot(v, v)), mul(perp(v), dot(u, u))), 1 / (2 * cross(u, v))));
      if (type === "orthocenter") return { p: sub(add(add(A, B), C), mul(center, 2)) };
      if (type === "circumcenter") return { p: center };
      const r = distance(center, A);
      check(center.every(bounded) && near(distance(center, B), r) && near(distance(center, C), r),
        "Không xác minh được đường tròn ngoại tiếp trong miền tọa độ.");
      return { type: "circle", c: center, r };
    }
    default: return null;
  }
}

export function verifyPlanar(condition, path, { point, get, line }) {
  const { type, args, value } = condition;
  const [a, b] = args;
  if (type === "equal_angle") {
    const pts = args.map(point);
    return near(measureAngle(...pts.slice(0, 3), path), measureAngle(...pts.slice(3), path));
  }
  if (type === "area") {
    const shape = get(a);
    const area = shape.type === "circle" ? Math.PI * shape.r ** 2 :
      shape.type === "sector" ? shape.sweep * shape.r ** 2 / 2 : shape.area;
    requireThat(Number.isFinite(area), "REF_TYPE", path, "Diện tích cần đa giác, hình quạt hoặc đường tròn.");
    return sameMeasure(area, value);
  }
  if (type === "radius" || type === "tangent") {
    const o = get(type === "radius" ? a : b);
    requireThat(o.type === "circle", "REF_TYPE", path, "Cần tham chiếu một đường tròn.");
    if (type === "radius") return near(o.r, value);
    const l = line(a), foot = projection(o.c, l);
    return compareDistance(distance(foot, o.c), o.r, o.c, foot, l.a) === 0 && onObject(l, foot);
  }
  return null;
}
