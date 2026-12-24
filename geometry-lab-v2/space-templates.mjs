import { requireThat } from "./contract.mjs";
import { add } from "./space-math.mjs";

export function expandSpace(t, mode) {
  const assumed = [], ops = [];
  const point = (id, xyz) => ops.push({ type: "point", id, xyz });
  function dimension(key, fallback) {
    if (Object.hasOwn(t, key)) return t[key];
    requireThat(mode !== "measured", "MISSING_SIZE", "$.template." + key,
      "Thiếu kích thước. Hãy bổ sung hoặc chọn minh họa nếu đề không cho.");
    assumed.push(key);
    return fallback;
  }
  if (!t) return { assumed, ops };
  const { kind } = t;
  if (kind === "sphere") {
    const center = t.center ?? "O";
    point(center, [0, 0, 0]);
    ops.push({ id: "solid", type: kind, args: [center], radius: dimension("radius", 3) });
  } else if (kind === "cylinder" || kind === "cone") {
    const vertices = t.vertices ?? ["O", kind === "cone" ? "S" : "T"];
    point(vertices[0], [0, 0, 0]);
    point(vertices[1], [0, 0, dimension("height", 5)]);
    ops.push({ id: "solid", type: kind, args: vertices, radius: dimension("radius", 2.5) });
  } else {
    const prism = ["box", "cube", "prism"].includes(kind);
    const n = t.count ?? (kind === "tetrahedron" ? 3 : 4);
    const lower = [..."ABCDEFGHIJKL"].slice(0, n);
    const labels = t.vertices ?? [...lower, ...(prism ? lower.map(id => id + "1") :
      [kind === "tetrahedron" ? "D" : "S"])];
    requireThat(labels.length === (prism ? 2 * n : n + 1), "COUNT", "$.template.vertices",
      "Nhập lần lượt các tên đáy rồi các tên mặt trên tương ứng hoặc đỉnh chóp.");
    const s = kind === "box" ? dimension("length", 6) : dimension("side", 4);
    const h = kind === "cube" ? s : kind === "tetrahedron" ? s * Math.sqrt(2 / 3) : dimension("height", 5);
    let base, center;
    if (kind === "cube" || kind === "box") {
      const w = kind === "cube" ? s : dimension("width", 3);
      base = [[0, 0, 0], [s, 0, 0], [s, w, 0], [0, w, 0]];
    } else {
      const d = s / (2 * Math.tan(Math.PI / n));
      center = [s / 2, d, 0];
      base = lower.map((_, i) => {
        const a = 2 * Math.PI * i / n, u = Math.cos(a), v = Math.sin(a);
        return add(center, [-s * u / 2 + d * v, -s * v / 2 - d * u, 0]);
      });
      base[0] = [0, 0, 0];
      base[1] = [s, 0, 0];
    }
    const shift = [...(t.offset ?? [0, 0]), h];
    const top = prism ? base.map(p => add(p, shift)) : [add(center, shift)];
    [...base, ...top].forEach((p, i) => point(labels[i], p));
    ops.push({ id: "base_face", type: "polygon", args: labels.slice(0, n), hidden: true });
    ops.push({ id: "solid", type: prism ? "prism" : "pyramid", args: ["base_face", labels[n]] });
  }
  return { assumed, ops };
}
