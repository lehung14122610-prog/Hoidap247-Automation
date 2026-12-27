import { requireThat, checkLengths } from "./contract.mjs";
import { EPS, bounded, near, sameMeasure } from "./euclid.mjs";
import { resolveObjects } from "./dependencies.mjs";
import { expandSpace } from "./space-templates.mjs";
import {
  add, sub, mul, dot, cross, norm, unit, distance, mean, radians, degrees, rotate,
  straight, plane, through, face, polyhedron, convexPolyhedron, round, signed, isLine, isPlane,
  lineFoot, planeFoot, onLine, section, intersectionPoint, intersectPlanes, intersectSpheres,
} from "./space-math.mjs";

function references(by, path) {
  const get = (key, test, description) => {
    requireThat(by.has(key), "MISSING_REF", path, "Thiếu tham chiếu " + key + ".");
    const obj = by.get(key);
    if (test) requireThat(test(obj), "REF_TYPE", path, key + " phải là " + description + ".");
    return obj;
  };
  return {
    get,
    point: key => get(key, o => o.type === "point", "điểm").p,
    line: key => get(key, isLine, "đường thẳng, đoạn hoặc tia"),
    flat: key => get(key, isPlane, "mặt phẳng"),
    sphere: key => get(key, o => o.type === "sphere", "mặt cầu"),
  };
}

function construct(op, by, path) {
  const { args = [], type, radius } = op, [a, b, c] = args;
  const { get, point, line, flat, sphere } = references(by, path);
  const check = (ok, message) => requireThat(ok, "DEGENERATE", path, message);
  const at = p => ({ type: "point", p });
  switch (type) {
    case "point": return at(op.xyz.slice());
    case "midpoint": case "point_on_segment": {
      const v = sub(point(b), point(a));
      unit(v, path);
      return at(add(point(a), mul(v, op.ratio ?? 0.5)));
    }
    case "centroid": {
      const points = args.map(point);
      through(points, path);
      return at(mean(points));
    }
    case "translate": return at(add(point(a), sub(point(c), point(b))));
    case "rotate_axis": return at(rotate(point(a), line(b), radians(op.degrees)));
    case "dilate": case "reflect_point": {
      const k = type === "dilate" ? op.factor : -1;
      check(Math.abs(k) > EPS, "Tỉ số vị tự không thể bằng 0.");
      return at(add(point(b), mul(sub(point(a), point(b)), k)));
    }
    case "reflect_plane": return at(sub(mul(planeFoot(point(a), flat(b)), 2), point(a)));
    case "foot": return at(isPlane(get(b)) ? planeFoot(point(a), flat(b)) : lineFoot(point(a), line(b)));
    case "segment": case "line": case "ray": case "vector":
      return straight(type, point(a), point(b), path);
    case "parallel": {
      const l = line(b), p = point(a);
      check(distance(p, lineFoot(p, l)) > EPS, "Đường song song sẽ trùng đường đã cho.");
      return straight("line", p, add(p, l.unit), path);
    }
    case "normal": return straight("line", point(a), add(point(a), flat(b).n), path);
    case "plane": return through(args.map(point), path);
    case "plane_normal": return plane(point(a), line(b).unit, path);
    case "plane_parallel": {
      const f = flat(b);
      check(Math.abs(signed(point(a), f)) > EPS, "Mặt phẳng mới trùng mặt đã cho.");
      return plane(point(a), f.n, path);
    }
    case "polygon": return face(args.map(point), path);
    case "prism": case "pyramid": return polyhedron(type, get(a), point(b), path);
    case "polyhedron": return convexPolyhedron(args.map(point), path);
    case "sphere": return round(type, point(a), radius);
    case "cone": case "cylinder":
      return round(type, point(a), radius, unit(sub(point(b), point(a)), path), point(b));
    case "circle": {
      const f = flat(b);
      check(Math.abs(signed(point(a), f)) < EPS, "Tâm phải nằm trên mặt phẳng chứa đường tròn.");
      return round(type, point(a), radius, f.n);
    }
    case "section": return { ...section(get(a), flat(b), path), section: true };
    case "intersection": return { type: "point", ...intersectionPoint(get(a), get(b), op.choice, path) };
    case "plane_intersection": return intersectPlanes(flat(a), flat(b), path);
    case "sphere_intersection": return { ...intersectSpheres(sphere(a), sphere(b), path), section: true };
    case "center": return at(get(a, o => ["circle", "sphere", "ellipse"].includes(o.type), "đường tròn, elip hoặc mặt cầu").c);
    case "vertex": {
      const o = get(a, q => q.vertices, "mặt đa giác hoặc khối đa diện");
      requireThat(op.index <= o.vertices.length, "RANGE", path, "Chỉ số đỉnh vượt số đỉnh của hình.");
      return at(o.vertices[op.index - 1]);
    }
    default: requireThat(false, "TYPE", path, "Phép dựng 3D chưa được hỗ trợ.");
  }
}

function build(op, by, path) {
  const result = construct(op, by, path);
  const coords = result.p ?? result.extent.flat();
  requireThat(coords.every(bounded), "RANGE", path, "Tọa độ dựng nằm ngoài khoảng ±10.000.");
  return {
    ...result, id: op.id, hidden: op.hidden ?? false, aux: op.aux ?? false,
    fill: op.fill ?? (result.section ? 0.45 : result.type === "plane" ? 0.12 : 0.10),
  };
}

function angleBetween(a, b, path) {
  requireThat([a, b].every(o => isLine(o) || isPlane(o)), "REF_TYPE", path, "Cần đường hoặc mặt phẳng.");
  const u = a.n ?? a.unit, v = b.n ?? b.unit;
  const sameKind = isPlane(a) === isPlane(b);
  const angle = degrees(Math.atan2(norm(cross(u, v)), Math.abs(dot(u, v))));
  return sameKind ? angle : 90 - angle;
}

function verify({ type, args, value }, by, path) {
  const [a, b, c, d] = args;
  const { get, point, line, flat, sphere } = references(by, path);
  const length = (p, q) => {
    const x = distance(point(p), point(q));
    requireThat(x > EPS, "DEGENERATE", path, "Không so sánh đoạn dài bằng 0.");
    return x;
  };
  if (type === "length") return near(length(a, b), value);
  if (type === "equal_length") return near(length(a, b), length(c, d));
  if (type === "midpoint") {
    length(b, c);
    return distance(point(a), mean([point(b), point(c)])) <= EPS;
  }
  if (type === "collinear") {
    const u = unit(sub(point(c), point(b)), path);
    return norm(cross(sub(point(a), point(b)), u)) <= EPS;
  }
  if (type === "angle" || type === "right_angle") {
    const u = unit(sub(point(a), point(b)), path), v = unit(sub(point(c), point(b)), path);
    return near(degrees(Math.atan2(norm(cross(u, v)), dot(u, v))), value ?? 90);
  }
  if (type === "parallel" || type === "perpendicular" || type === "angle_between") {
    const l = get(a), r = get(b), angle = angleBetween(l, r, path);
    if (type !== "parallel") return near(angle, value ?? 90);
    if (!near(angle, 0)) return false;
    if (isPlane(l) || isPlane(r)) {
      const [f, other] = isPlane(l) ? [l, r] : [r, l];
      return Math.abs(signed(other.a, f)) > EPS;
    }
    return distance(r.a, lineFoot(r.a, l)) > EPS;
  }
  if (type === "on_plane") return Math.abs(signed(point(a), flat(b))) <= EPS;
  if (type === "on_line" || type === "on_segment") {
    const l = line(b);
    return (type !== "on_segment" || l.type === "segment") && onLine(point(a), l);
  }
  if (type === "on_sphere") return near(distance(point(a), sphere(b).c), sphere(b).r);
  if (type === "on_circle") {
    const o = get(b, q => q.type === "circle", "đường tròn");
    return near(distance(point(a), o.c), o.r) && Math.abs(dot(sub(point(a), o.c), o.n)) <= EPS;
  }
  if (type === "volume" || type === "area") {
    const o = get(a);
    requireThat(Number.isFinite(o[type]), "REF_TYPE", path, "Không có đại lượng này trên đối tượng đã chọn.");
    return sameMeasure(o[type], value);
  }
  requireThat(false, "TYPE", path, "Điều kiện 3D chưa được hỗ trợ.");
}

function checkMarks(marks, objects, by) {
  checkLengths(marks);
  const lines = objects.filter(o => !o.hidden).flatMap(o => isLine(o) ? [o] :
    (o.edges ?? []).map(([a, b]) => straight("segment", a, b, "$.marks")));
  for (const [i, mark] of marks.entries()) {
    const path = "$.marks[" + i + "]";
    if (mark.type === "length") {
      requireThat(verify(mark, by, path), "MARK", path, "Độ dài phải khớp tọa độ XYZ.");
      requireThat(lines.some(l => mark.args.every(id => onLine(by.get(id).p, l))), "MARK", path,
        "Cần hiện cạnh trước khi đặt số đo.");
      continue;
    }
    requireThat(verify(mark, by, path), "MARK", path, "Ba điểm không tạo góc vuông trong không gian.");
    const [a, b, c] = mark.args.map(id => by.get(id).p);
    requireThat([a, c].every(p => lines.some(l => onLine(b, l) && onLine(p, l))),
      "MARK", path, "Cần hiện cả hai cạnh trước khi đánh dấu góc vuông.");
  }
}

export function solveSpace(spec) {
  const mode = spec.mode ?? "illustration";
  const base = expandSpace(spec.template, mode);
  const by = resolveObjects(base, spec, build);
  const objects = [...by.values()], assertions = spec.assertions ?? [], marks = spec.marks ?? [];
  requireThat(objects.some(o => !o.hidden), "EMPTY", "$", "Không có đối tượng nào hiện trên hình.");
  for (const [i, test] of assertions.entries()) {
    const path = "$.assertions[" + i + "]";
    requireThat(verify(test, by, path), "CONTRADICTION", path,
      "Điều kiện " + test.type + " (" + test.args.join(", ") + ") không đúng trong không gian.");
  }
  checkMarks(marks, objects, by);
  let camera = unit(spec.camera ?? [4, -7, 4], "$.camera");
  // Favor an oblique view where a requested section has a readable projected area.
  // Preserve an explicit camera, even for edge-on inspection.
  const cuts = objects.filter(o => o.section && !o.hidden);
  if (!spec.camera && cuts.some(o => Math.abs(dot(o.n, camera)) < 0.25)) {
    const score = direction => Math.min(...cuts.map(o => Math.abs(dot(o.n, direction)))) -
      0.2 * Math.abs(direction[2] - 0.43);
    const candidates = [[-5, -8, 4], [5, -3, 6], [7, 4, 4], [-6, 3, 5], [3, -8, 4]];
    for (const candidate of candidates.map(v => unit(v))) {
      if (score(candidate) > score(camera)) camera = candidate;
    }
  }
  requireThat(Math.hypot(camera[0], camera[1]) >= 0.01, "CAMERA", "$.camera",
    "Chọn hướng nhìn không trùng hoặc sát trục Oz.");
  return { family: "space", objects, by, mode, axes: spec.axes ?? false, camera, assumed: base.assumed, assertions, marks };
}
