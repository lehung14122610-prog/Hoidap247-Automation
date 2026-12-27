// This module is the single source for the downloadable schema and the local checker.
// Keep the validator intentionally limited to the keywords used here.
export class DiagramError extends Error {
  constructor(code, path, message) {
    super((path ? path + " — " : "") + message);
    this.name = "DiagramError";
    this.code = code;
    this.path = path;
  }
}

export function requireThat(ok, code, path, message) {
  if (!ok) throw new DiagramError(code, path, message);
}

const object = (properties, required) => ({
  type: "object", additionalProperties: false, properties, required,
});
const list = (items, minItems, maxItems = minItems) => ({
  type: "array", items, minItems, maxItems,
});
const ref = key => ({ $ref: "#/$defs/" + key });
const names = count => list(ref("name"), count);
const number = (minimum, maximum) => ({ type: "number", minimum, maximum });
const size = ref("size");
const coordinate = ref("coordinate");
const flag = { type: "boolean" };
const constant = value => ({ const: value });
const variants = items => ({ oneOf: items });

const template = (kind, count, dimensions, required = []) => object({
  kind: constant(kind),
  ...(count ? { vertices: names(count) } : {}),
  ...dimensions,
}, ["kind", ...required]);
const baseHeight = { base: size, height: size };
const innerAngle = number(0.001, 179.999);
const sides = { type: "integer", minimum: 3, maximum: 24 };
const fill = number(0, 0.65);
const templates = [
  template("triangle_sas", 3, { ab: size, ac: size, degrees: innerAngle }),
  template("triangle_asa", 3, { base: size, angleB: innerAngle, angleC: innerAngle }),
  template("right_isosceles_triangle", 3, { side: size }),
  template("rhombus", 4, { side: size, degrees: innerAngle }),
  template("kite", 4, { width: size, above: size, below: size }),
  template("right_trapezoid", 4, { ...baseHeight, top: size }),
  template("isosceles_trapezoid", 4, { ...baseHeight, top: size }),
  template("regular_polygon", 0, { count: sides, side: size, vertices: list(ref("name"), 3, 24) }, ["count"]),
  template("triangle", 3, { ...baseHeight, offset: coordinate }),
  template("triangle_sss", 3, { sides: list(size, 3) }, ["sides"]),
  template("right_triangle", 3, baseHeight),
  template("isosceles_triangle", 3, baseHeight),
  template("equilateral_triangle", 3, { side: size }),
  template("rectangle", 4, baseHeight),
  template("square", 4, { side: size }),
  template("parallelogram", 4, { ...baseHeight, offset: coordinate }),
  template("trapezoid", 4, { ...baseHeight, top: size, offset: coordinate }),
  template("circle", 0, { center: ref("name"), through: ref("name"), radius: size }),
];

const operation = (type, fields, required = Object.keys(fields)) => object({
  type: constant(type), id: ref("name"), hidden: flag, aux: flag, ...fields,
}, ["id", "type", ...required]);
const conicSpecs = { args: names(1), axis: { enum: ["x", "y"] }, degrees: number(-3600, 3600) };
const operations = [
  ...["ellipse", "hyperbola"].map(type => operation(type, {
    ...conicSpecs, a: size, b: size,
  }, ["args", "a", "b"])),
  operation("parabola", { ...conicSpecs, focal: coordinate }, ["args", "focal"]),
  operation("conic_tangent", { args: names(2) }),
  operation("focus", { args: names(1), side: { enum: [1, -1] } }, ["args"]),
  operation("polygon", { args: list(ref("name"), 3, 24), fill }, ["args"]),
  operation("polyline", { args: list(ref("name"), 2, 24) }),
  operation("regular_vertex", { args: names(2), count: sides, index: { type: "integer", minimum: 2, maximum: 23 } }),
  ...["reflect_line", "reflect_point", "perp_bisector", "tangent", "vector", "polar"]
    .map(type => operation(type, { args: names(2) })),
  ...["translate", "orthocenter", "incenter", "incircle", "circumcircle", "chord"]
    .map(type => operation(type, { args: names(3) })),
  operation("rotate", { args: names(2), degrees: number(-3600, 3600) }),
  operation("dilate", { args: names(2), factor: number(-1000, 1000) }),
  operation("contact", { args: names(2), choice: { enum: ["upper", "lower", "left", "right"] } }),
  operation("point_on_circle", { args: names(1), degrees: number(-3600, 3600) }),
  ...["arc", "sector"].map(type => operation(type, {
    args: names(3), direction: { enum: ["cw", "ccw", "minor", "major"] },
    ...(type === "sector" ? { fill } : {}),
  }, ["args", "direction"])),
  operation("point", { xy: list(coordinate, 2) }),
  ...["segment", "line", "ray", "midpoint", "parallel", "perpendicular", "foot"]
    .map(type => operation(type, { args: names(2) })),
  ...["centroid", "circumcenter", "angle_bisector"]
    .map(type => operation(type, { args: names(3) })),
  operation("point_on_segment", { args: names(2), ratio: number(0, 1) }),
  operation("circle", { args: names(1), radius: size }),
  operation("circle", { args: names(2) }),
  operation("intersection", {
    args: names(2), choice: { enum: ["unique", "upper", "lower", "left", "right"] },
  }, ["args"]),
  operation("intersection", { args: names(2), choice: constant("other"), except: ref("name") }),
];
const condition = (type, n, extra = {}) => object({
  type: constant(type), args: names(n), ...extra,
}, ["type", "args", ...Object.keys(extra)]);
const assertions = [
  condition("on_conic", 2), condition("equal_angle", 6), condition("tangent", 2),
  condition("radius", 1, { value: size }), condition("area", 1, { value: number(1e-8, 1e9) }),
  condition("length", 2, { value: size }),
  condition("angle", 3, { value: number(0, 180) }),
  ...["perpendicular", "parallel", "on_circle", "on_line", "on_segment"]
    .map(type => condition(type, 2)),
  ...["collinear", "midpoint", "right_angle"].map(type => condition(type, 3)),
  condition("equal_length", 4),
];
const lengthUnits = ["mm", "cm", "dm", "m", "km"];
const lengthMark = object({
  type: constant("length"), args: names(2), value: number(0.0001, 50000), unit: { enum: lengthUnits },
}, ["type", "args", "value"]);

// No free text on a dimension. The command builder also calls this on the
// receiving side before quoting any label into a GeoGebra Text command.
export function lengthText(value, unit) {
  requireThat(Number.isFinite(value) && value >= 0.0001 && value <= 50000 &&
    +value.toFixed(6) === value && (unit === undefined || lengthUnits.includes(unit)),
    "COMMAND", "", "Số đo cạnh cần tối đa 6 chữ số thập phân và đơn vị độ dài hợp lệ.");
  return String(value).replace(".", ",") + (unit ? " " + unit : "");
}

// The input has no font option. Derive the same conservative type metrics
// for the planner, Canvas draft and native text on very narrow frames.
export function labelMetrics(id, width) {
  const half = [...id].reduce((n, c) => n + (/[MW]/.test(c) ? 9 : /[A-Z]/.test(c) ? 7.3 : 5.5), 0);
  const font = (half + 4) * 2 > width * 0.75 ? 16 : 20;
  return { halfW: 4 + half * font / 20, halfH: Math.ceil(12 * font / 20), font };
}

export function checkLengths(marks) {
  const segments = new Set(), units = new Set();
  for (const mark of marks) if (mark.type === "length") {
    const key = [...mark.args].sort().join(":");
    requireThat(!segments.has(key), "MARK", "$.marks", "Chỉ ghi độ dài một lần cho mỗi đoạn.");
    segments.add(key);
    if (mark.unit) units.add(mark.unit);
    requireThat(units.size < 2, "MARK", "$.marks", "Đổi tất cả số đo về cùng đơn vị trước khi vẽ.");
    lengthText(mark.value, mark.unit);
  }
}

const marks = [
  lengthMark,
  object({ type: constant("parallel"), args: names(2), group: { enum: [1, 2, 3] } }, ["type", "args"]),
  condition("angle", 3, { value: innerAngle }),
  object({ type: constant("equal_angle"), args: names(6), group: { enum: [1, 2, 3] } }, ["type", "args"]),
  condition("right_angle", 3),
  object({ type: constant("equal_length"), args: names(4), group: { enum: [1, 2, 3] } },
    ["type", "args"]),
];
const top = {
  version: constant(1), family: constant("geometry"), mode: { enum: ["illustration", "measured"] },
  template: ref("template"), objects: list(ref("operation"), 0, 100),
  assertions: list(ref("assertion"), 0, 100), marks: list(ref("mark"), 0, 30), axes: flag,
};

const interval = list(coordinate, 2);
const halfPlane = object({ a: coordinate, b: coordinate, c: coordinate, op: { enum: ["<", "<=", ">", ">="] } },
  ["a", "b", "op", "c"]);
const pieceRule=object({
  expr:{type:"string",minLength:1,maxLength:200,pattern:"^[0-9a-z+*/().^ \\t-]+$"},
  interval, leftClosed:flag, rightClosed:flag,
},["expr","interval","leftClosed","rightClosed"]);
const graphOps = [
  operation("piecewise", { pieces:list(pieceRule,2,12) }),

  operation("parametric", {
    xexpr: { type: "string", minLength: 1, maxLength: 200, pattern: "^[0-9a-z+*/().^ \\t-]+$" },
    yexpr: { type: "string", minLength: 1, maxLength: 200, pattern: "^[0-9a-z+*/().^ \\t-]+$" },
    interval,
  }),
  operation("point_at_parameter", { args: names(1), t: coordinate }),

  operation("inequality", { constraints: list(halfPlane, 1, 12), fill: number(0.02, 0.65) }, ["constraints"]),
  operation("function", {
    expr: { type: "string", minLength: 1, maxLength: 200, pattern: "^[0-9a-z+*/().^ \\t-]+$" },
    domain: interval,
  }, ["expr"]),
  ...["point_at", "graph_tangent"].map(type => operation(type, { args: names(1), x: coordinate })),
  operation("zero", { args: names(1), interval }),
  operation("crossing", { args: names(2), interval }),
  operation("shade", { args: names(2), interval, fill: number(0.02, 0.65) }, ["args", "interval"]),
];
const graph = {
  version: top.version, family: constant("graph"), mode: top.mode,
  window: list(coordinate, 4), axes: flag, grid: flag,
  objects: list(ref("graphOperation"), 1, 100), assertions: list(ref("graphAssertion"), 0, 100), marks: top.marks,
};


const xyz = list(coordinate, 3);
const count3 = { type: "integer", minimum: 3, maximum: 12 };
const spaceTemplates = [
  template("box", 8, { length: size, width: size, height: size }),
  template("cube", 8, { side: size }),
  template("tetrahedron", 4, { side: size }),
  ...["prism", "pyramid"].map(kind => template(kind, 0, {
    count: count3, side: size, height: size, offset: list(coordinate, 2),
    vertices: list(ref("name"), 4, 24),
  }, ["count"])),
  ...["cylinder", "cone"].map(kind => template(kind, 2, { height: size, radius: size })),
  template("sphere", 0, { center: ref("name"), radius: size }),
];
const solid = (type, n, extra = {}) => operation(type,
  { args: names(n), ...extra, fill }, ["args", ...Object.keys(extra)]);
const spaceOps = [
  operation("point", { xyz }),
  ...["segment", "ray", "line", "vector", "midpoint", "foot", "parallel", "normal",
    "reflect_plane", "reflect_point", "plane_intersection", "sphere_intersection"]
    .map(type => operation(type, { args: names(2) })),
  ...["centroid", "translate"].map(type => operation(type, { args: names(3) })),
  operation("rotate_axis", { args: names(2), degrees: number(-3600, 3600) }),
  operation("dilate", { args: names(2), factor: number(-1000, 1000) }),
  operation("point_on_segment", { args: names(2), ratio: number(0, 1) }),
  operation("intersection", { args: names(2), choice: { enum: ["unique", "first", "last"] } }, ["args"]),
  solid("plane", 3), solid("plane_normal", 2), solid("plane_parallel", 2),
  solid("section", 2), solid("sphere", 1, { radius: size }),
  ...["cylinder", "cone", "circle"].map(type => solid(type, 2, { radius: size })),
  ...["pyramid", "prism"].map(type => solid(type, 2)),
  operation("polygon", { args: list(ref("name"), 3, 18), fill }, ["args"]),
  operation("polyhedron", { args: list(ref("name"), 4, 24), fill }, ["args"]),
  operation("center", { args: names(1) }),
  operation("vertex", { args: names(1), index: { type: "integer", minimum: 1, maximum: 36 } }),
];
const spaceAssertions = [
  condition("length", 2, { value: number(0.0001, 50000) }),
  condition("area", 1, { value: number(1e-8, 1e10) }),
  condition("volume", 1, { value: number(1e-10, 1e14) }),
  condition("angle", 3, { value: number(0, 180) }),
  condition("angle_between", 2, { value: number(0, 90) }),
  ...["perpendicular", "parallel", "on_plane", "on_line", "on_segment", "on_sphere", "on_circle"]
    .map(type => condition(type, 2)),
  ...["collinear", "midpoint", "right_angle"].map(type => condition(type, 3)),
  condition("equal_length", 4),
];
const space = {
  version: top.version, family: constant("space"), mode: top.mode, axes: flag, camera: xyz,
  template: ref("spaceTemplate"), objects: list(ref("spaceOperation"), 0, 100),
  assertions: list(ref("spaceAssertion"), 0, 100), marks: list(variants([condition("right_angle", 3), lengthMark]), 0, 30),
};

export const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Geometry Lab · Dữ liệu dựng hình v1",
  $defs: {
    name: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_]{0,15}$" },
    coordinate: number(-10000, 10000), size: number(0.0001, 10000),
    template: variants(templates), operation: variants(operations),
    graphOperation: { oneOf: [ref("operation"), ...graphOps] },
    spaceTemplate: variants(spaceTemplates), spaceOperation: variants(spaceOps),
    spaceAssertion: variants(spaceAssertions),
    graphAssertion: { oneOf: [ref("assertion"), condition("on_graph", 2), condition("on_parametric", 2, { t: coordinate }), condition("in_region", 2), condition("outside_region", 2)] },
    assertion: variants(assertions), mark: variants(marks),
  },
  oneOf: [
    object({ version: constant(1), question: { type: "string", minLength: 1, maxLength: 320,
      pattern: "\\S" } }, ["version", "question"]),
    object(top, ["version", "template"]),
    object(Object.fromEntries(Object.entries({
      ...top, objects: list(ref("operation"), 1, 100),
    }).filter(([key]) => key !== "template")), ["version", "objects"]),
    object(graph, ["version", "family", "objects"]),
    object(space, ["version", "family", "template"]),
    object(Object.fromEntries(Object.entries({
      ...space, objects: list(ref("spaceOperation"), 1, 100),
    }).filter(([key]) => key !== "template")), ["version", "family", "objects"]),
    object({ version: constant(1), unsupported: { type: "string", minLength: 1, maxLength: 320,
      pattern: "\\S" } }, ["version", "unsupported"]),
  ],
};

const has = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
function check(rule, value, path) {
  const ok = (valid, message) => requireThat(valid, "SCHEMA", path, message);
  if (rule.$ref) return check(schema.$defs[rule.$ref.slice(8)], value, path);
  if (rule.oneOf) {
    ok(value && typeof value === "object" && !Array.isArray(value), "Cần một đối tượng JSON.");
    // Select exactly one shape by its discriminators. No coercion of model output.
    let choice;
    if (rule === schema) {
      const index = has(value, "question") ? 0 : has(value, "unsupported") ? 6 : value.family === "graph" ? 3 :
        value.family === "space" ? (has(value, "template") ? 4 : 5) : has(value, "template") ? 1 : 2;
      choice = rule.oneOf[index];
    } else {
      const key = rule.oneOf === templates || rule.oneOf === spaceTemplates ? "kind" : "type";
      const candidates = rule.oneOf.filter(v => !v.$ref && v.properties[key].const === value[key]);
      if (!candidates.length && rule.oneOf[0].$ref) return check(rule.oneOf[0], value, path);
      ok(candidates.length, "Không hỗ trợ " + key + ". Xem danh sách trong hướng dẫn.");
      if (candidates.length === 1) choice = candidates[0];
      else if (value.type === "circle") choice = candidates[has(value, "radius") ? 0 : 1];
      else choice = candidates[value.choice === "other" ? 1 : 0];
    }
    return check(choice, value, path);
  }
  if (has(rule, "const")) return ok(value === rule.const, "Cần giá trị " + rule.const + ".");
  if (rule.enum) return ok(rule.enum.includes(value), "Chọn " + rule.enum.join(" / ") + ".");
  if (rule.type === "object") {
    ok(value && typeof value === "object" && !Array.isArray(value), "Cần một đối tượng JSON.");
    for (const key of rule.required) ok(has(value, key), "Thiếu trường " + key + ".");
    for (const [key, child] of Object.entries(value)) {
      ok(has(rule.properties, key), "Không hỗ trợ trường “" + key.slice(0, 48) + "”.");
      check(rule.properties[key], child, path + "." + key);
    }
  } else if (rule.type === "array") {
    ok(Array.isArray(value), "Cần một mảng.");
    const range = rule.minItems === rule.maxItems ? rule.minItems : rule.minItems + "–" + rule.maxItems;
    ok(value.length >= rule.minItems && value.length <= rule.maxItems, "Cần " + range + " phần tử.");
    for (let i = 0; i < value.length; i++) check(rule.items, value[i], path + "[" + i + "]");
  } else if (rule.type === "number" || rule.type === "integer") {
    if (rule.type === "integer") ok(Number.isInteger(value), "Cần số nguyên.");
    ok(Number.isFinite(value) && value >= rule.minimum && value <= rule.maximum,
      "Cần số từ " + rule.minimum + " đến " + rule.maximum + ".");
  } else if (rule.type === "boolean") {
    ok(typeof value === "boolean", "Chỉ nhận true hoặc false.");
  } else if (rule.type === "string") {
    ok(typeof value === "string", "Cần chuỗi ký tự.");
    if (rule.maxLength === 200) return ok(value.length >= 1 && value.length <= 200 &&
      new RegExp(rule.pattern).test(value), "Biểu thức chỉ nhận ký hiệu toán cho phép, tối đa 200 ký tự.");
    if (rule.maxLength) ok([...value].length >= rule.minLength && [...value].length <= rule.maxLength,
      "Thông báo cần 1–320 ký tự.");
    ok(new RegExp(rule.pattern).test(value), rule === schema.$defs.name
      ? "Tên dài 1–16 ký tự, bắt đầu bằng chữ Latin, sau đó chỉ dùng chữ, số hoặc dấu gạch dưới."
      : "Thông báo không được để trống.");
  } else throw new Error("Quy tắc schema chưa được hỗ trợ.");
}

export function validate(spec) {
  check(schema, spec, "$");
  return spec;
}

export const MAX_LENGTH = 40000;
export function unwrapSpec(raw) {
  requireThat(typeof raw === "string" && raw.length <= MAX_LENGTH, "SIZE", "$",
    "JSON tối đa 40.000 ký tự.");
  const source = raw.trim();
  const fence = source.match(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i);
  return fence ? fence[1] : source;
}

export function parseSpec(raw) {
  const source = unwrapSpec(raw);
  let value;
  try { value = JSON.parse(source); }
  catch (error) {
    const match = error.message.match(/position (\d+)/);
    const before = match && source.slice(0, Number(match[1])).split("\n");
    const where = before ? "dòng " + before.length + ", cột " + (before.at(-1).length + 1) : "$";
    throw new DiagramError("JSON", where, "JSON sai cú pháp. Kiểm tra dấu phẩy, dấu ngoặc và nháy kép.");
  }
  // JSON.parse accepts duplicate keys silently. Only scan already valid JSON, decoding
  // escaped key spellings too. Braces inside quoted strings have no structural effect.
  const stack = [];
  for (const token of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    const s = token[0];
    if (s === "{") stack.push(new Set());
    else if (s === "}") stack.pop();
    else if (/^\s*:/.test(source.slice(token.index + s.length))) {
      const key = JSON.parse(s);
      requireThat(!stack.at(-1).has(key), "DUPLICATE_KEY", "$", "Trùng trường “" + key.slice(0, 48) + "”.");
      stack.at(-1).add(key);
    }
  }
  return validate(value);
}
