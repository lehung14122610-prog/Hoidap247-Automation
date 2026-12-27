import { requireThat } from "./contract.mjs";

export const EPS = 1e-8;
export const bounded = n => Number.isFinite(n) && Math.abs(n) <= 10000;
export const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
export const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
export const mul = (p, k) => [p[0] * k, p[1] * k];
export const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
export const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
export const norm = p => Math.hypot(...p);
export const distance = (p, q) => norm(sub(p, q));
export const perp = p => [-p[1], p[0]];
export const mid = (p, q) => mul(add(p, q), 0.5);
export const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));
// Squared and cubed units can be far below 1. An absolute floor of EPS
// would certify orders of magnitude of error on a small area or volume.
export const sameMeasure = (a, b) => Number.isFinite(a) && Number.isFinite(b) &&
  Math.abs(a - b) <= EPS * Math.max(Math.abs(a), Math.abs(b));

// A drawing tolerance is too coarse to decide the number of intersections.
// Allow a small rounding margin for the computed distance and radii.
// The coordinates also matter: (9999 + 0.1) - 9999 loses precision.
export function compareDistance(d, limit, ...points) {
  const scale = Math.max(0, ...points.flat().map(Math.abs));
  const tol = Number.EPSILON * (16 * Math.max(Math.abs(d), Math.abs(limit)) + 4 * scale);
  return Math.abs(d - limit) <= tol ? 0 : Math.sign(d - limit);
}

export const samePoint = (a, b) => distance(a, b) <= EPS;
export const linear = o => ["line", "ray", "segment"].includes(o.type);
export function unit(vector, path = "") {
  const length = norm(vector);
  requireThat(length > EPS, "DEGENERATE", path, "Hai điểm trùng nhau hoặc hướng không xác định.");
  return mul(vector, 1 / length);
}
export function projection(p, line) {
  const u = unit(line.d);
  return add(line.a, mul(u, dot(sub(p, line.a), u)));
}
export function within(line, p) {
  const t = dot(sub(p, line.a), unit(line.d));
  return line.type === "line" || (t >= -EPS && (line.type === "ray" || t <= norm(line.d) + EPS));
}
export function onObject(line, p) {
  return Math.abs(cross(sub(p, line.a), unit(line.d))) <= EPS && within(line, p);
}
