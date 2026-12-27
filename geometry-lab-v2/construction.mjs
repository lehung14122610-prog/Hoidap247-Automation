// Euclidean model. Coordinates in this module have y pointing up.
import { validate, requireThat, DiagramError, checkLengths } from "./contract.mjs";

import {
  EPS, bounded, add, sub, mul, dot, cross, norm, perp, mid, near, samePoint, linear, unit,
  distance, projection, within, onObject, compareDistance,
} from "./euclid.mjs";
export { add, sub, mul, distance, perp, mid, unit } from "./euclid.mjs";
import { specialTemplate, buildPlanar, measureAngle, verifyPlanar, polygonEdges } from "./plane.mjs";

import { resolveObjects } from "./dependencies.mjs";
import { solveSpace } from "./space-model.mjs";
import { conicOp, intersectConic, onConic, isConic } from "./conic.mjs";
import { graphWindow, graphOp, onGraph, parameterPoint } from "./graph.mjs";
import { region, inRegion } from "./region.mjs";

function expand(t, mode) {
  if (!t) return { ops: [], marks: [], assumed: [] };
  const assumed = [];
  function dimension(key, fallback) {
    if (Object.hasOwn(t, key)) return t[key];
    requireThat(mode !== "measured", "MISSING_SIZE", "$.template." + key,
      "Chế độ theo số đo cần giá trị này. Nếu đề không cho, hãy hỏi lại hoặc chọn illustration.");
    assumed.push(key);
    return fallback;
  }
  const special = specialTemplate(t, dimension);
  if (special) return { ...special, assumed };
  const point = (id, xy) => ({ id, type: "point", xy });
  const segment = (id, a, b) => ({ id, type: "segment", args: [a, b] });
  if (t.kind === "circle") {
    const center = t.center ?? "O", through = t.through ?? "A";
    return { ops: [
      point(center, [0, 0]), point(through, [dimension("radius", 3), 0]),
      { id: "circle_base", type: "circle", args: [center, through] },
      segment("radius_base", center, through),
    ], marks: [], assumed };
  }
  const triangle = t.kind.includes("triangle");
  const vertices = t.vertices ?? (triangle ? ["A", "B", "C"] : ["A", "B", "C", "D"]);
  const [a, b, c, d] = vertices;
  const marks = [];
  const right = (...args) => marks.push({ type: "right_angle", args });
  const equal = (...args) => marks.push({ type: "equal_length", args });
  let coords;
  if (t.kind === "triangle_sss") {
    const [ab, bc, ca] = t.sides;
    requireThat(Math.min(ab + bc - ca, ab + ca - bc, bc + ca - ab) > EPS,
      "DEGENERATE", "$.template.sides", "Ba cạnh không thỏa bất đẳng thức tam giác nghiêm.");
    const x = ((ab - ca) * (ab + ca) + bc * bc) / (2 * bc);
    const h = Math.sqrt((ab - x) * (ab + x));
    coords = [[x, h], [0, 0], [bc, 0]];
  } else if (t.kind === "equilateral_triangle") {
    const side = dimension("side", 6);
    coords = [[side / 2, side * Math.sqrt(3) / 2], [0, 0], [side, 0]];
    equal(a, b, a, c);
    equal(a, b, b, c);
  } else if (t.kind === "right_triangle") {
    // First vertex is always the right-angle vertex, including after renaming.
    coords = [[0, 0], [dimension("base", 6), 0], [0, dimension("height", 4)]];
    right(b, a, c);
  } else if (triangle) {
    const base = dimension("base", 6), height = dimension("height", 4);
    const isosceles = t.kind === "isosceles_triangle";
    coords = [[isosceles ? base / 2 : dimension("offset", base * 0.36), height], [0, 0], [base, 0]];
    if (isosceles) equal(a, b, a, c);
  } else {
    const square = t.kind === "square";
    const base = square ? dimension("side", 5) : dimension("base", 6);
    const height = square ? base : dimension("height", 4);
    const trap = t.kind === "trapezoid";
    const top = trap ? dimension("top", base * 0.64) : base;
    const offset = trap || t.kind === "parallelogram"
      ? dimension("offset", base * (trap ? 0.16 : 0.28)) : 0;
    coords = [[0, 0], [base, 0], [top + offset, height], [offset, height]];
    if (square || t.kind === "rectangle") right(d, a, b);
    if (square) {
      equal(a, b, b, c);
      equal(c, d, d, a);
    }
  }
  return {
    ops: [
      ...vertices.map((id, i) => point(id, coords[i])),
      ...vertices.map((id, i) => segment("edge_" + (i + 1), id, vertices[(i + 1) % vertices.length])),
    ],
    marks, assumed,
  };
}

function intersections(a, b, path) {
  const check = (ok, message) => requireThat(ok, "INTERSECTION", path, message);
  let roots;
  if (linear(a) && linear(b)) {
    const u = unit(a.d), v = unit(b.d), denom = cross(u, v);
    check(Math.abs(denom) > EPS, "Hai đường song song hoặc cùng giá đỡ. Cần giao điểm duy nhất.");
    roots = [add(a.a, mul(u, cross(sub(b.a, a.a), v) / denom))];
  } else if (linear(a) && isConic(b)) {
    roots = intersectConic(a, b, path);
  } else if (isConic(a) && linear(b)) {
    roots = intersectConic(b, a, path);
  } else if (linear(a) && b.type === "circle") {
    const f = projection(b.c, a), delta = distance(b.c, f);
    const side = compareDistance(delta, b.r, b.c, f, a.a);
    check(side <= 0, "Đường không cắt đường tròn.");
    if (side === 0) roots = [f];
    else {
      const v = mul(unit(a.d), Math.sqrt((b.r - delta) * (b.r + delta)));
      roots = [add(f, v), sub(f, v)];
    }
  } else if (a.type === "circle" && linear(b)) {
    return intersections(b, a, path);
  } else {
    check(a.type === "circle" && b.type === "circle",
      "Dùng đường thẳng, tia hoặc đoạn để cắt conic. Với hai hàm số hãy dùng crossing.");
    const d = distance(a.c, b.c);
    check(d > EPS, "Hai đường tròn đồng tâm không xác định được giao điểm duy nhất.");
    const outside = a.r + b.r, inside = Math.abs(a.r - b.r);
    const outer = compareDistance(d, outside, a.c, b.c);
    const inner = compareDistance(d, inside, a.c, b.c);
    check(outer <= 0 && inner >= 0, "Hai đường tròn không giao nhau.");
    const u = unit(sub(b.c, a.c));
    const x = ((a.r - b.r) * (a.r + b.r) + d * d) / (2 * d);
    const base = add(a.c, mul(u, x));
    if (outer === 0 || inner === 0) roots = [base];
    else {
      // Factoring the chord height avoids subtracting two near-equal squares.
      const h = Math.sqrt((outside - d) * (outside + d) * (d - inside) * (d + inside)) / (2 * d);
      const v = mul(perp(u), h);
      roots = [add(base, v), sub(base, v)];
    }
  }
  const valid = roots.filter(p => [a, b].every(o => !linear(o) || within(o, p)));
  check(valid.length, "Giao điểm nằm ngoài đoạn hoặc tia. Kiểm tra loại đường.");
  return valid;
}

function choose(roots, op, getPoint, path) {
  const choice = op.choice ?? "unique";
  const check = (ok, message) => requireThat(ok, "CHOICE", path + ".choice", message);
  if (roots.length === 1) {
    check(choice === "unique", "Chỉ có một giao điểm. Bỏ choice hoặc dùng unique.");
    return roots[0];
  }
  if (choice === "other") {
    const except = getPoint(op.except);
    const remaining = roots.filter(p => !samePoint(p, except));
    check(remaining.length === 1, "except phải là một trong hai giao điểm đã biết.");
    return remaining[0];
  }
  check(choice !== "unique", "Có hai giao điểm. Chọn upper, lower, left, right hoặc other kèm except.");
  const axis = ["left", "right"].includes(choice) ? 0 : 1;
  const diff = roots[0][axis] - roots[1][axis];
  check(Math.abs(diff) > EPS, "Hai nghiệm trùng trên trục đã chọn. Hãy đổi trục hoặc dùng other.");
  return (diff > 0) === ["right", "upper"].includes(choice) ? roots[0] : roots[1];
}

function verticesOfTriangle(args, point, path) {
  const [a, b, c] = args.map(point);
  const u = sub(b, a), v = sub(c, a);
  requireThat(Math.abs(cross(unit(u, path), unit(v, path))) > EPS,
    "DEGENERATE", path, "Ba đỉnh phải tạo thành tam giác không suy biến.");
  return { a, b, c, u, v };
}

function build(op, by, path) {
  const { id, type, args = [] } = op;
  const [first, second] = args;
  const object = { id, type, hidden: op.hidden ?? false, aux: op.aux ?? false };
  const point = key => {
    const o = by.get(key);
    requireThat(o.type === "point", "REF_TYPE", path, key + " phải là điểm.");
    return o.p;
  };
  const line = key => {
    const o = by.get(key);
    requireThat(linear(o), "REF_TYPE", path, key + " phải là đường thẳng, đoạn hoặc tia.");
    return o;
  };
  if (type === "point") object.p = op.xy.slice();
  else if (type === "midpoint" || type === "point_on_segment") {
    const a = point(first), v = sub(point(second), a);
    unit(v, path);
    object.p = add(a, mul(v, op.ratio ?? 0.5));
  } else if (linear(object)) {
    object.a = point(first);
    object.d = sub(point(second), object.a);
    unit(object.d, path);
    object.points = args;
  } else if (type === "circle") {
    object.center = first;
    object.c = point(first);
    object.r = op.radius ?? distance(object.c, point(second));
    requireThat(object.r > EPS, "DEGENERATE", path, "Bán kính phải dương.");
  } else if (type === "parallel" || type === "perpendicular") {
    const base = line(second);
    object.type = "line";
    object.a = point(first);
    object.d = type === "parallel" ? unit(base.d) : unit(perp(base.d));
    if (type === "parallel") requireThat(distance(projection(object.a, base), object.a) > EPS,
      "DEGENERATE", path, "Điểm thuộc đường gốc, đường song song sẽ trùng nhau.");
  } else if (type === "foot") {
    object.p = projection(point(first), line(second));
  } else if (type === "intersection") {
    const roots = intersections(by.get(first), by.get(second), path);
    object.p = choose(roots, op, point, path);
    // The second root is only for checking readability at the chosen scale.
    if (roots.length === 2) object.otherRoot = roots.find(p => p !== object.p);
  } else if (type === "inequality") {
    Object.assign(object, region(op, path));
  } else {
    const extra = graphOp(op, by, path) ?? conicOp(op, by, path, point) ??
      buildPlanar(op, by, path, { point, line, choose, verticesOfTriangle });
    requireThat(extra, "TYPE", path, "Phép dựng chưa được hỗ trợ.");
    Object.assign(object, extra);
  }
  if (object.p) {
    object.type = "point";
    requireThat(object.p.every(bounded), "RANGE", path, "Tọa độ nằm ngoài khoảng ±10.000.");
  }
  return object;
}

function verify(condition, by, path) {
  const { args, type, value } = condition;
  const [a, b, c, d] = args;
  const get = key => {
    requireThat(by.has(key), "MISSING_REF", path, "Thiếu đối tượng " + key + ".");
    return by.get(key);
  };
  const point = key => {
    const o = get(key);
    requireThat(o.type === "point", "REF_TYPE", path, key + " phải là điểm.");
    return o.p;
  };
  const length = (x, y) => {
    const n = distance(point(x), point(y));
    requireThat(n > EPS, "DEGENERATE", path, "Không dùng đoạn có độ dài bằng 0.");
    return n;
  };
  const line = key => {
    const l = get(key);
    requireThat(linear(l), "REF_TYPE", path, key + " phải là đường thẳng, đoạn hoặc tia.");
    return l;
  };
  if (type === "in_region" || type === "outside_region") return inRegion(get(b), point(a), path) === (type === "in_region");
  if (type === "on_graph") return onGraph(get(b), point(a), path);
  if (type === "on_parametric") return distance(parameterPoint(get(b), condition.t, path), point(a)) <= EPS;
  if (type === "on_conic") {
    requireThat(isConic(get(b)), "REF_TYPE", path, "Cần elip, parabol hoặc hypebol.");
    return onConic(get(b), point(a));
  }
  const special = verifyPlanar(condition, path, { point, get, line });
  if (special !== null) return special;
  if (type === "equal_length") return near(length(a, b), length(c, d));
  if (type === "length") return near(length(a, b), value);
  if (type === "parallel" || type === "perpendicular") {
    const l = line(a), r = line(b), u = unit(l.d), v = unit(r.d);
    return type === "perpendicular" ? Math.abs(dot(u, v)) <= EPS :
      Math.abs(cross(u, v)) <= EPS && distance(projection(l.a, r), l.a) > EPS;
  }
  if (type === "collinear") {
    return Math.abs(cross(sub(point(c), point(a)), unit(sub(point(b), point(a)), path))) <= EPS;
  }
  if (type === "on_circle") {
    const circle = get(b);
    requireThat(circle.type === "circle", "REF_TYPE", path, b + " phải là đường tròn.");
    return near(distance(point(a), circle.c), circle.r);
  }
  if (type === "on_line" || type === "on_segment") {
    const l = line(b);
    requireThat(type !== "on_segment" || l.type === "segment", "REF_TYPE", path, b + " phải là đoạn.");
    return onObject(l, point(a));
  }
  if (type === "midpoint") {
    length(b, c);
    return samePoint(point(a), mid(point(b), point(c)));
  }
  const u = unit(sub(point(a), point(b)), path), v = unit(sub(point(c), point(b)), path);
  if (type === "right_angle") return Math.abs(dot(u, v)) <= EPS;
  if (type === "angle") return near(Math.atan2(Math.abs(cross(u, v)), dot(u, v)) * 180 / Math.PI, value);
  throw new DiagramError("TYPE", path, "Điều kiện chưa được hỗ trợ.");
}

function verifyMarks(marks, by) {
  checkLengths(marks);
  const parallelGroups = new Map(), arrows = new Map();
  const visible = [...by.values()].filter(o => !o.hidden)
    .flatMap(o => linear(o) ? [o] : o.vertices ? polygonEdges(o) : []);
  const angleGroups = new Map();
  const groups = new Map(), strokes = new Map();
  for (const [i, mark] of marks.entries()) {
    const path = "$.marks[" + i + "]";
    const check = (valid, msg) => requireThat(valid, "MARK", path, msg);
    check(verify(mark, by, path), "Ký hiệu " + mark.type + " không đúng với hình.");
    const [a, b, c, d] = mark.args;
    if (mark.type === "length") {
      check(visible.some(o => mark.args.every(id => onObject(o, by.get(id).p))),
        "Cần vẽ cạnh cần ghi độ dài trước khi đặt số đo.");
      continue;
    }
    if (mark.type === "parallel") {
      const group = mark.group ?? 1;
      for (const id of mark.args) {
        const line = by.get(id);
        check(!line.hidden, "Cần hiện cả hai đường song song.");
        check(!arrows.has(id) || arrows.get(id) === group, "Một đường chỉ dùng một nhóm dấu song song.");
        const direction = unit(line.d);
        check(!parallelGroups.has(group) || Math.abs(cross(direction, parallelGroups.get(group))) <= EPS,
          "Các đường dùng cùng nhóm mũi tên phải song song.");
        arrows.set(id, group);
        parallelGroups.set(group, direction);
      }
      continue;
    }
    const pairs = mark.type === "equal_length" ? [[a, b], [c, d]] : [[a, b], [b, c]];
    if (mark.type === "equal_angle" || mark.type === "angle") {
      const theta = measureAngle(...mark.args.slice(0, 3).map(id => by.get(id).p), path);
      check(theta > EPS && theta < 180 - EPS, "Chỉ đánh dấu góc trong khoảng 0° đến 180°.");
      if (mark.type === "equal_angle") {
        const group = mark.group ?? 1;
        check(!angleGroups.has(group) || near(angleGroups.get(group), theta), "Các góc cùng nhóm phải bằng nhau.");
        angleGroups.set(group, theta);
        const [, , , x, y, z] = mark.args;
        check(b !== y || !([a, c].includes(x) && [a, c].includes(z)), "Cần hai góc khác nhau.");
        pairs.push([x, y], [y, z]);
      }
    }
    const key = ([x, y]) => [x, y].sort().join(":");
    check(key(pairs[0]) !== key(pairs[1]), "Phải chọn hai cạnh khác nhau.");
    for (const pair of pairs) {
      const [p, q] = pair.map(id => by.get(id).p);
      check(visible.some(o => onObject(o, p) && onObject(o, q)),
        "Cần vẽ cạnh " + pair.join("–") + " trước khi đặt ký hiệu.");
      if (mark.type === "equal_length") {
        const group = mark.group ?? 1;
        check(!groups.has(group) || near(groups.get(group), distance(p, q)),
          "Những đoạn cùng nhóm gạch phải có độ dài bằng nhau.");
        check(!strokes.has(key(pair)) || strokes.get(key(pair)) === group,
          "Một đoạn không thể mang hai kiểu gạch khác nhau.");
        groups.set(group, distance(p, q));
        strokes.set(key(pair), group);
      }
    }
  }
}

export function solve(spec) {
  validate(spec);
  if (spec.question) throw new DiagramError("CLARIFY", "", spec.question);
  if (spec.unsupported) throw new DiagramError("UNSUPPORTED", "", spec.unsupported);
  if (spec.family === "space") return solveSpace(spec);
  const graph = spec.family === "graph";
  const mode = spec.mode ?? (graph ? "measured" : "illustration");
  const base = expand(spec.template, mode);
  const by = resolveObjects(base, spec, build);
  const assertions = spec.assertions ?? [];
  for (const [i, condition] of assertions.entries()) {
    const path = "$.assertions[" + i + "]";
    requireThat(verify(condition, by, path), "CONTRADICTION", path,
      "Điều kiện " + condition.type + " (" + condition.args.join(", ") + ") không đúng với hình.");
  }
  const marks = spec.marks ?? base.marks;
  verifyMarks(marks, by);
  const objects = [...by.values()];
  requireThat(objects.some(o => !o.hidden), "EMPTY", "$", "Không có đối tượng nào hiện trên hình.");
  return { family: spec.family ?? "geometry", mode, objects, by, assertions, marks, axes: spec.axes ?? graph,
    grid: spec.grid ?? false, window: graph ? graphWindow(spec.window) : undefined, assumed: base.assumed };
}
