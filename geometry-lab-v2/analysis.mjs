// Conservative interval estimates for continuity and derivative sign. A failed
// bound means "cannot certify" and never authorizes an intersection or fill.
import { requireThat } from "./contract.mjs";
import { valueAt } from "./expression.mjs";

const pair = x => [x, x];
const zero = pair(0), one = pair(1);
const hull = (...values) => [Math.min(...values), Math.max(...values)];
const neg = v => v && [-v[1], -v[0]];
const plus = (u, v) => u && v && [u[0] + v[0], u[1] + v[1]];
const prod = (u, v) => u && v && hull(u[0] * v[0], u[0] * v[1], u[1] * v[0], u[1] * v[1]);
const throughZero = ([a, b]) => a <= 0 && b >= 0;
const inverse = u => u && !throughZero(u) ? [1 / u[1], 1 / u[0]] : null;
function power(u, n) {
  if (n === 0) return one;
  if (n < 0) return inverse(power(u, -n));
  const out = hull(u[0] ** n, u[1] ** n);
  if (n % 2 === 0 && throughZero(u)) out[0] = 0;
  return out;
}
const phase = ([lo, hi], start, period) =>
  Math.ceil((lo - start) / period - 1e-13) <= Math.floor((hi - start) / period + 1e-13);
function trig(u, cos = false) {
  const fn = cos ? Math.cos : Math.sin, top = cos ? 0 : Math.PI / 2;
  const out = hull(fn(u[0]), fn(u[1]));
  if (phase(u, top, Math.PI * 2)) out[1] = 1;
  if (phase(u, top + Math.PI, Math.PI * 2)) out[0] = -1;
  return out;
}

export function estimate([op, a, b], domain) {
  const pack = (v, d) => v && v.every(Number.isFinite)
    ? { v, d: d && d.every(Number.isFinite) ? d : null } : null;
  if (op === "x") return pack(domain, one);
  if (op === "num" || op === "pi") return pack(pair(op === "pi" ? Math.PI : a), zero);
  const left = estimate(a, domain);
  if (!left) return null;
  const { v: u, d } = left;
  if (op === "neg") return pack(neg(u), neg(d));
  if (op === "^") return pack(power(u, b), prod(prod(pair(b), power(u, b - 1)), d));
  if (op === "sin") return pack(trig(u), prod(trig(u, true), d));
  if (op === "cos") return pack(trig(u, true), prod(neg(trig(u)), d));
  if (op === "tan") {
    if (phase(u, Math.PI / 2, Math.PI)) return null;
    const v = u.map(Math.tan);
    return pack(v, prod(plus(one, power(v, 2)), d));
  }
  if (op === "abs") {
    if (throughZero(u)) return pack([0, Math.max(-u[0], u[1])], null);
    return u[1] < 0 ? pack(neg(u), neg(d)) : left;
  }
  if (op === "ln") return u[0] <= 0 ? null : pack(u.map(Math.log), prod(inverse(u), d));
  if (op === "exp") {
    const v = u.map(Math.exp);
    return pack(v, prod(v, d));
  }
  if (op === "sqrt") {
    if (u[0] < 0) return null;
    const v = u.map(Math.sqrt);
    return pack(v, prod(inverse(prod(pair(2), v)), d));
  }
  const right = estimate(b, domain);
  if (!right) return null;
  const { v, d: e } = right;
  if (op === "+") return pack(plus(u, v), plus(d, e));
  if (op === "-") return pack(plus(u, neg(v)), plus(d, neg(e)));
  if (op === "*") return pack(prod(u, v), plus(prod(d, v), prod(u, e)));
  if (throughZero(v)) return null;
  return pack(prod(u, inverse(v)),
    prod(plus(prod(d, v), neg(prod(u, e))), inverse(power(v, 2))));
}

// Only reduce expressions that are actually polynomials of degree at most two.
// In particular, never cancel unknown denominators or removable holes.
function quadratic([op, a, b]) {
  if (op === "x") return [0, 1, 0];
  if (op === "num" || op === "pi") return [op === "pi" ? Math.PI : a, 0, 0];
  const p = quadratic(a);
  if (!p) return null;
  if (op === "neg") return p.map(x => -x);
  if (op === "^" && b === 1) return p;
  if (op === "^" && b === 2) return p[2] ? null : [p[0] ** 2, 2 * p[0] * p[1], p[1] ** 2];
  if (!["+", "-", "*", "/"].includes(op)) return null;
  const q = quadratic(b);
  if (!q) return null;
  if (op === "+" || op === "-") return p.map((x, i) => op === "+" ? x + q[i] : x - q[i]);
  if (op === "/") return q[0] !== 0 && !q[1] && !q[2] ? p.map(x => x / q[0]) : null;
  if ((p[2] && (q[1] || q[2])) || (q[2] && p[1])) return null;
  return [p[0] * q[0], p[1] * q[0] + p[0] * q[1], p[0] * q[2] + p[1] * q[1] + p[2] * q[0]];
}

export function rootsOfQuadratic(a, b, c, path) {
  const check = (ok, msg) => requireThat(ok, "INTERSECTION", path, msg);
  check([a, b, c].every(Number.isFinite), "Hệ số quá lớn.");
  if (a === 0) {
    check(b !== 0 || c !== 0, "Hai biểu thức trùng nhau trên cả khoảng.");
    return b !== 0 ? [-c / b] : [];
  }
  const disc = b * b - 4 * a * c;
  check(Number.isFinite(disc), "Biệt thức quá lớn.");
  const tol = 32 * Number.EPSILON * (b * b + Math.abs(4 * a * c));
  if (disc < -tol) return [];
  if (Math.abs(disc) <= tol) return [-b / (2 * a)];
  const q = -0.5 * (b + (b >= 0 ? 1 : -1) * Math.sqrt(disc));
  return [q / a, c / q].sort((x, y) => x - y);
}

export function singleRoot(tree, domain, path) {
  const test = (ok, msg) => requireThat(ok, "INTERSECTION", path, msg);
  let [lo, hi] = domain;
  const range = estimate(tree, domain);
  test(range, "Khoảng có thể chứa điểm gián đoạn hoặc ngoài miền xác định.");
  const poly = quadratic(tree);
  if (poly) {
    const roots = rootsOfQuadratic(poly[2], poly[1], poly[0], path)
      .filter(x => x >= lo - 1e-12 && x <= hi + 1e-12);
    test(roots.length === 1, "Cần đúng một nghiệm trong khoảng đóng đã chọn.");
    return Math.min(hi, Math.max(lo, roots[0]));
  }
  const { d } = range;
  test(d && (d[0] > 1e-12 || d[1] < -1e-12),
    "Chưa xác nhận được tính đơn điệu. Chọn khoảng hẹp hơn hoặc dựng một điểm đã biết.");
  const left = valueAt(tree, lo), right = valueAt(tree, hi);
  if (left === 0) return lo;
  if (right === 0) return hi;
  test(Math.sign(left) !== Math.sign(right), "Hai đầu khoảng phải trái dấu.");
  for (let i = 0; i < 72; i++) {
    const mid = (lo + hi) / 2, value = valueAt(tree, mid);
    if (value === 0) return mid;
    if (Math.sign(value) === Math.sign(left)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function certifyBand(tree, interval, path) {
  const [lo, hi] = interval;
  const range = estimate(tree, interval);
  requireThat(range, "DOMAIN", path, "Không thể xác nhận hai hàm liên tục trên đoạn tô.");
  const poly = quadratic(tree);
  const values = [lo, hi, (lo + hi) / 2].map(x => valueAt(tree, x));
  if (poly && poly[2] !== 0) {
    const t = -poly[1] / (2 * poly[2]);
    if (t > lo && t < hi) values.push(valueAt(tree, t));
  }
  const [min, max] = poly ? hull(...values) : range.v;
  requireThat(values.every(Number.isFinite) && min >= -1e-12 && max > 1e-9 &&
    values.some(n => n > 1e-9), "BAND", path,
    "Cần hàm trên đứng trước, không cắt qua hàm dưới trên đoạn tô. Có thể tách miền thành nhiều đoạn.");
}
