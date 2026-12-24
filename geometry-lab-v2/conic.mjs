import { requireThat } from "./contract.mjs";
import { EPS, add, sub, mul, dot, unit, perp, near, bounded, distance } from "./euclid.mjs";
import { rootsOfQuadratic } from "./analysis.mjs";

export const isConic = o => ["ellipse", "parabola", "hyperbola"].includes(o.type);
const local = (q, v) => [dot(q.u, v), dot(q.v, v)];
const world = (q, x, y) => add(q.center, add(mul(q.u, x), mul(q.v, y)));

export function conic(op, center, path) {
  const angle = (op.degrees ?? 0) * Math.PI / 180 + (op.axis === "y" ? Math.PI / 2 : 0);
  const u = [Math.cos(angle), Math.sin(angle)], v = perp(u);
  const { type, a, b, focal } = op;
  const q = { type, u, v, center, a, b, focal };
  if (type === "parabola") {
    requireThat(Math.abs(focal) >= 1e-4, "DEGENERATE", path, "Khoảng tiêu có hướng phải khác 0.");
    q.foci = [world(q, focal, 0)];
    q.directrix = [world(q, -focal, -1), world(q, -focal, 1)];
    q.extent = [center, ...q.foci, world(q, 4 * focal, 4 * focal), world(q, 4 * focal, -4 * focal)];
  } else {
    requireThat(type !== "ellipse" || a - b > EPS, "DEGENERATE", path,
      "Elip cần a > b. Chọn axis để đặt trục lớn hoặc dùng circle nếu a = b.");
    const c = type === "ellipse" ? Math.sqrt((a - b) * (a + b)) : Math.hypot(a, b);
    requireThat(c > EPS && Math.abs(c - a) > 1e-10, "DEGENERATE", path,
      "Khoảng tiêu quá gần bán trục để dựng ổn định. Đổi đơn vị hoặc kích thước.");
    q.foci = [world(q, c, 0), world(q, -c, 0)];
    const k = type === "ellipse" ? 1 : 1.8;
    q.extent = [center, ...q.foci, ...[-1, 1].flatMap(t =>
      [world(q, t * k * a, k * b), world(q, t * k * a, -k * b)])];
  }
  requireThat(q.foci.flat().every(bounded) && (!q.directrix || q.directrix.flat().every(bounded)),
    "RANGE", path, "Tiêu điểm hoặc đường chuẩn vượt miền tọa độ.");
  return q;
}

export function conicPaths(q, view) {
  const sequence = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  const radius = Math.max(...[view.xmin, view.xmax].flatMap(x => [view.ymin, view.ymax]
    .map(y => distance([x, y], q.center)))) * 1.01;
  if (q.type === "ellipse") return [sequence(320, t =>
    world(q, q.a * Math.cos(t * 2 * Math.PI), q.b * Math.sin(t * 2 * Math.PI)))];
  if (q.type === "parabola") {
    const span = Math.sqrt(4 * Math.abs(q.focal) * radius);
    return [sequence(400, t => {
      const y = span * (2 * t - 1);
      return world(q, y * y / (4 * q.focal), y);
    })];
  }
  const span = Math.asinh(radius / q.b);
  return [1, -1].map(sign => sequence(320, p => {
    const t = span * (2 * p - 1);
    return world(q, sign * q.a * Math.cosh(t), q.b * Math.sinh(t));
  }));
}

export function onConic(q, p) {
  const [x, y] = local(q, sub(p, q.center));
  if (q.type === "parabola") return near(y * y, 4 * q.focal * x);
  return near((x / q.a) ** 2 + (q.type === "ellipse" ? 1 : -1) * (y / q.b) ** 2, 1);
}

export function conicOp(op, by, path, point) {
  const [first, second] = op.args ?? [];
  if (isConic(op)) return conic(op, point(first), path);
  if (op.type !== "conic_tangent" && op.type !== "focus") return null;
  const q = by.get(op.type === "focus" ? first : second);
  requireThat(isConic(q), "REF_TYPE", path, "Cần elip, parabol hoặc hypebol.");
  if (op.type === "focus") {
    requireThat(q.foci.length === 1 ? op.side === undefined : op.side !== undefined,
      "CHOICE", path, "Hai tiêu điểm cần side bằng 1 hoặc −1. Với parabol hãy bỏ side.");
    return { p: q.foci[op.side === -1 ? 1 : 0] };
  }
  const p = point(first);
  requireThat(onConic(q, p), "CONTRADICTION", path, "Tiếp điểm không thuộc đường conic.");
  const [x, y] = local(q, sub(p, q.center));
  const normal = q.type === "parabola" ? add(mul(q.u, -2 * q.focal), mul(q.v, y))
    : add(mul(q.u, x / q.a ** 2), mul(q.v, (q.type === "ellipse" ? 1 : -1) * y / q.b ** 2));
  return { type: "line", a: p, d: unit(perp(normal), path) };
}

export function intersectConic(line, q, path) {
  const direction = unit(line.d), [x, y] = local(q, sub(line.a, q.center));
  const [u, v] = local(q, direction);
  let A, B, C;
  if (q.type === "parabola") {
    A = v ** 2;
    B = 2 * y * v - 4 * q.focal * u;
    C = y ** 2 - 4 * q.focal * x;
    if (Math.abs(v) < 1e-14) A = 0;
  } else {
    const Ax = 1 / (q.a * q.a), Ay = (q.type === "ellipse" ? 1 : -1) / (q.b * q.b);
    A = u * u * Ax + v * v * Ay;
    B = 2 * (x * u * Ax + y * v * Ay);
    C = x * x * Ax + y * y * Ay - 1;
    if (Math.abs(A) < 1e-14 * (u * u * Ax + v * v * Math.abs(Ay))) A = 0;
  }
  const hits = rootsOfQuadratic(A, B, C, path).map(t => add(line.a, mul(direction, t)));
  requireThat(hits.length && hits.every(p => onConic(q, p)), "INTERSECTION", path,
    "Không có giao điểm ổn định giữa đường và conic.");
  return hits;
}
