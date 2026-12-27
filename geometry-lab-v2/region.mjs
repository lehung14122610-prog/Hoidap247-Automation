// Conjunctions of affine half-planes. Keep the original coefficients for
// GeoGebra, normalize distances only for the floating-point clipping tests.
import { requireThat } from "./contract.mjs";

export function region(op, path) {
  const bounds = op.constraints.map(({ a, b, c, op: sign }, i) => {
    const key = path + ".constraints[" + i + "]";
    requireThat(a !== 0 || b !== 0, "REGION", key, "Hai hệ số của x và y không thể cùng bằng 0.");
    requireThat([a, b, c].every(n => n === 0 || (Math.abs(n) >= 1e-6 && +n.toFixed(9) === n)),
      "REGION", key, "Quy đổi hệ số về trị tuyệt đối từ 0,000001 đến 10.000 với tối đa 9 chữ số thập phân, hoặc 0.");
    const k = sign === ">" || sign === ">=" ? -1 : 1;
    return [k * a, k * b, k * c, sign.length === 1];
  });
  return { bounds, fill: op.fill ?? 0.19 };
}

export function inRegion(o, [x, y], path) {
  requireThat(o.type === "inequality", "REF_TYPE", path, "Cần một miền bất phương trình bậc nhất.");
  return o.bounds.every(([a, b, c, strict]) => {
    const diff = a * x + b * y - c;
    const roundoff = 16 * Number.EPSILON * (Math.abs(a * x) + Math.abs(b * y) + Math.abs(c));
    return strict ? diff < -roundoff : diff <= roundoff;
  });
}

const signed = ([a, b, c], [x, y]) => (a * x + b * y - c) / Math.hypot(a, b);
const opposite = ([a, b], [x, y], t) => [a + t * (x - a), b + t * (y - b)];

// Clip only the local preview to the screen. The exported inequality remains
// unbounded when applicable and has true open or closed boundary semantics.
export function regionView(o, view) {
  const { xmin, xmax, ymin, ymax, scale } = view;
  const corners = [[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]];
  let polygon = corners;
  const lines = [];
  for (const bound of o.bounds) {
    const [a, b, c, strict] = bound, n = Math.hypot(a, b);
    lines.push({ type: "line", a: [a * c / n ** 2, b * c / n ** 2], d: [-b / n, a / n], strict });
    const clipped = [];
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      const s = signed(bound, p), t = signed(bound, q);
      if (s <= 0) clipped.push(p);
      if ((s < 0 && t > 0) || (s > 0 && t < 0)) clipped.push(opposite(p, q, s / (s - t)));
    }
    polygon = clipped;
  }
  const check = (ok, message) => requireThat(ok, "REGION", o.id, message);
  check(polygon.length >= 3, "Miền rỗng, chỉ có điểm hoặc đoạn, hay nằm ngoài khung. Kiểm tra hệ và window.");
  const mean = [0, 1].map(k => polygon.reduce((sum, p) => sum + p[k], 0) / polygon.length);
  // An interior witness rules out coincident opposite bounds and tiny regions
  // that would otherwise be drawn indistinguishably from a single line.
  check(o.bounds.every(v => signed(v, mean) * scale < -0.25) && inRegion(o, mean, o.id),
    "Cần miền có phần trong nhìn thấy. Hãy kiểm tra các dấu và thu hẹp window nếu miền quá mỏng.");
  const outside = corners.filter(p => o.bounds.some(v => signed(v, p) * scale > 0.25));
  check(outside.length > 0, "Cả khung nằm trong miền. Hãy mở rộng window để thấy biên.");
  const probes = [[...mean, true], ...outside.map(p => [...p, false])];
  return { paths: [[...polygon, polygon[0]]], lines, probes };
}
