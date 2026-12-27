// Deliberately small output alphabet. Neither JSON object IDs nor untrusted
// command strings are ever used as GeoGebra variable names.
import { requireThat, lengthText, labelMetrics } from "./contract.mjs";
import { formula, parameterFormula, sampleAt, plotColors, valueAt, piecewiseValue } from "./expression.mjs";

function safe(ok) {
  requireThat(ok, "COMMAND", "", "Dữ liệu lệnh nội bộ không hợp lệ.");
}
function number(n) {
  safe(Number.isFinite(n) && Math.abs(n) < 1e7);
  const text = n.toFixed(12).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
}
function coord(p, space = false) {
  safe(Array.isArray(p) && p.length === (space ? 3 : 2));
  return "(" + Array.from(p, number).join(",") + ")";
}
function vector3(n) {
  const point = coord(n, true);
  safe(Math.abs(Math.hypot(...n) - 1) < 1e-7);
  return "Vector(" + point + ")";
}
export function viewCommand(camera) {
  safe(Array.isArray(camera) && camera.length === 3 && camera.every(Number.isFinite));
  return "SetViewDirection(" + vector3(camera.map(x => -x)) + ",false)";
}
function reference(name) {
  safe(typeof name === "string" && /^P[1-9][0-9]{0,3}$/.test(name));
  return name;
}

function curveRef(id) {
  safe(typeof id === "string" && /^f[1-9][0-9]{0,3}$/.test(id));
  return id;
}
function objectRef(id) {
  safe(typeof id === "string" && /^G[1-9][0-9]{0,3}$/.test(id));
  return id;
}
function endpoints(range) {
  safe(Array.isArray(range) && range.length === 2 && range[0] < range[1]);
  return range.map(number);
}

export function toCommand(item) {
  const { id, type } = item;
  const space = item.space === true;
  if (space) safe(["point", "line", "segment", "ray", "vector", "plane", "polygon", "text",
    "prism", "pyramid", "sphere", "cylinder", "cone", "circle", "ellipse"].includes(type));
  if (item.quantity !== undefined) safe(space && Number.isFinite(item.quantity) && item.quantity > 0);
  let body;
  if(type==="piecewise") {
    safe(Array.isArray(item.pieces)&&item.pieces.length>=2&&item.pieces.length<=12&&
      Number.isInteger(item.color)&&item.color>=0&&item.color<plotColors.length);
    for(let i=0;i<item.pieces.length;i++){
      const p=item.pieces[i];safe(p&&typeof p.leftClosed==="boolean"&&typeof p.rightClosed==="boolean");
      endpoints(p.interval);safe(p.interval.every(x=>Math.abs(x)<=10000));
      if(i){const a=item.pieces[i-1];safe(a.interval[1]<p.interval[0]||
        (a.interval[1]===p.interval[0]&&!(a.rightClosed&&p.leftClosed)));}
    }
    let body = "";
    for(const p of item.pieces.slice().reverse()){
      const [lo,hi]=endpoints(p.interval);
      const cond="(x"+(p.leftClosed?">=":">")+"("+lo+"))&&(x"+(p.rightClosed?"<=":"<")+"("+hi+"))";
      body="If("+cond+","+formula(p.tree,number)+(body?","+body:"")+")";
    }
    return curveRef(id)+"(x)="+body;
  }
  if (type === "function") {
    safe(Number.isInteger(item.color) && item.color >= 0 && item.color < plotColors.length);
    body = formula(item.tree, number);
    if (item.domain !== undefined) {
      const [lo, hi] = endpoints(item.domain);
      body = "If((x>=(" + lo + "))&&(x<=(" + hi + "))," + body + ")";
    }
    return curveRef(id) + "(x)=" + body;
  }
  if (type === "point") {
    reference(id);
    if(item.endpoint!==undefined||item.open!==undefined) {
      safe(!space&&item.endpoint===true&&typeof item.open==="boolean"&&
        Number.isInteger(item.color)&&item.color>=0&&item.color<plotColors.length);
    }
    body = coord(item.expected, space);
  } else {
    objectRef(id);
    if (type === "parametric") {
      safe(Array.isArray(item.trees) && item.trees.length === 2 &&
        Number.isInteger(item.color) && item.color >= 0 && item.color < plotColors.length);
      const components = item.trees.map(tree => parameterFormula(tree, number));
      const [lo, hi] = endpoints(item.interval);
      safe(Math.abs(item.interval[0]) <= 10000 && Math.abs(item.interval[1]) <= 10000);
      body = "Curve(" + components.join(",") + ",t," + lo + "," + hi + ")";
    } else if (type === "inequality") {
      safe(Array.isArray(item.bounds) && item.bounds.length >= 1 && item.bounds.length <= 12);
      const clauses = Array.from(item.bounds, row => {
        safe(Array.isArray(row) && row.length === 4 && typeof row[3] === "boolean");
        const [a, b, c, strict] = row;
        safe((a !== 0 || b !== 0) && [a, b, c].every(n => Number.isFinite(n) && Math.abs(n) <= 10000 &&
          (n === 0 || (Math.abs(n) >= 1e-6 && +n.toFixed(9) === n))));
        return "((" + number(a) + ")*x+(" + number(b) + ")*y" + (strict ? "<" : "<=") + "(" + number(c) + "))";
      });
      safe(Array.isArray(item.probes) && item.probes.length >= 2 && item.probes.length <= 5);
      for (const p of item.probes) {
        safe(Array.isArray(p) && p.length === 3 && typeof p[2] === "boolean");
        coord([p[0], p[1]]);
      }
      safe(Number.isFinite(item.fill) && item.fill >= 0.02 && item.fill <= 0.65);
      return id + "(x,y)=" + clauses.join("&&");
    } else if (space && type === "plane") {
      safe(Array.isArray(item.vertices) && item.vertices.length === 3);
      body = "Plane(" + item.vertices.map(reference).join(",") + ")";
    } else if (space && (type === "prism" || type === "pyramid")) {
      body = (type === "prism" ? "Prism(" : "Pyramid(") + objectRef(item.base) + "," + reference(item.top) + ")";
    } else if (space && type === "sphere") {
      safe(item.radius > 0);
      body = "Sphere(" + reference(item.center) + "," + number(item.radius) + ")";
    } else if (space && (type === "cylinder" || type === "cone")) {
      safe(item.radius > 0);
      body = (type === "cone" ? "Cone(" : "Cylinder(") + reference(item.center) + "," +
        reference(item.top) + "," + number(item.radius) + ")";
    } else if (space && type === "ellipse") {
      safe(Array.isArray(item.foci) && item.foci.length === 2);
      body = "Ellipse(" + [...item.foci, item.through].map(reference).join(",") + ")";
    } else if (type === "ellipse" || type === "hyperbola") {
      safe(Array.isArray(item.foci) && item.foci.length === 2 && item.a > 0);
      body = (type === "ellipse" ? "Ellipse(" : "Hyperbola(") +
        item.foci.map(reference).join(",") + "," + number(item.a) + ")";
    } else if (type === "parabola") {
      body = "Parabola(" + reference(item.focus) + "," + objectRef(item.directrix) + ")";
    } else if (type === "shade") {
      safe(Array.isArray(item.functions) && item.functions.length === 2);
      body = "IntegralBetween(" + item.functions.map(curveRef).join(",") + "," +
        endpoints(item.interval).join(",") + ",false)";
    } else if (type === "circle") {
      safe(item.radius > 0);
      body = "Circle(" + reference(item.center) + "," + number(item.radius) +
        (space ? "," + vector3(item.normal) : "") + ")";
    } else if (type === "polygon" || type === "polyline") {
      safe(Array.isArray(item.vertices) && item.vertices.length >= (type === "polygon" ? 3 : 2) &&
        item.vertices.length <= 24);
      body = (type === "polygon" ? "Polygon(" : "Polyline(") + item.vertices.map(reference).join(",") + ")";
    } else if (type === "arc" || type === "sector") {
      body = (type === "arc" ? "CircularArc(" : "CircularSector(") +
        [item.center, item.start, item.end].map(reference).join(",") + ")";
    } else if (type === "text") {
      if (item.color !== undefined) safe(Number.isInteger(item.color) && item.color >= 0 && item.color < plotColors.length);
      let label = item.label;
      if (item.distance !== undefined) {
        safe(item.value === undefined && label === undefined);
        label = lengthText(item.distance, item.unit);
      } else if (item.value !== undefined) {
        safe(item.value > 0 && item.value < 180 && label === undefined);
        label = number(item.value) + "°";
      } else safe(typeof label === "string" && /^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(label));
      body = 'Text("' + label + '",' + coord(item.at, space) + ",true,false,0,0)";
    } else {
      safe(["line", "segment", "ray", "vector"].includes(type));
      const name = { line: "Line", segment: "Segment", ray: "Ray", vector: "Vector" }[type];
      body = name + "(" + reference(item.start) + "," + reference(item.end) + ")";
    }
  }
  if (item.fill !== undefined) safe(Number.isFinite(item.fill) && item.fill >= 0 && item.fill <= 0.65);
  return id + "=" + body;
}

const polygonTypes = new Set(["triangle", "quadrilateral", "pentagon", "hexagon", "heptagon",
  "octagon", "nonagon", "decagon", "polygon"]);

function matchesType(expected, actual) {
  if (expected === "shade") return actual === "numeric";
  if (expected === "parametric") return actual === "curvecartesian";
  if (expected === "piecewise") return actual === "function";
  if (expected === "polygon") return polygonTypes.has(actual);
  return actual === expected;
}

function verifyCurve(api, item, view) {
  requireThat(typeof api.getValue === "function", "API", "GeoGebra", "Thiếu API kiểm tra giá trị hàm.");
  let lo = Math.max(view.xmin, item.domain?.[0] ?? -Infinity);
  let hi = Math.min(view.xmax, item.domain?.[1] ?? Infinity);
  // A hidden helper function can lie entirely outside the plot window.
  // Probe its own interval instead of querying the gap between the two.
  if (lo >= hi) [lo, hi] = item.domain;
  for (let k = 1; k <= 7; k++) {
    const t = number(sampleAt(lo, hi, k, 8));
    const expected = valueAt(item.tree, Number(t));
    if (!Number.isFinite(expected) || Math.abs(expected) > 10000) continue;
    const actual = api.getValue(curveRef(item.id) + "(" + t + ")");
    requireThat(Number.isFinite(actual) && Math.abs(expected - actual) <= 1e-7 * Math.max(1, Math.abs(expected)),
      "MISMATCH", item.id, "Kết quả hàm trong GeoGebra khác bộ kiểm tra. Hãy kiểm tra lại biểu thức.");
  }
}

function verifyPiecewise(api,item) {
  const tests=[];
  for(const p of item.pieces) tests.push(p.interval[0],(p.interval[0]+p.interval[1])/2,p.interval[1]);
  for(let i=1;i<item.pieces.length;i++) tests.push((item.pieces[i-1].interval[1]+item.pieces[i].interval[0])/2);
  tests.push(item.pieces[0].interval[0]-1,item.pieces.at(-1).interval[1]+1);
  for(const x of tests){
    const t=number(x), expected=piecewiseValue(item.pieces,Number(t)), actual=api.getValue(curveRef(item.id)+"("+t+")");
    requireThat(Number.isFinite(expected) ? Number.isFinite(actual)&&
      Math.abs(expected-actual)<1e-7*Math.max(1,Math.abs(expected)) : !Number.isFinite(actual),
      "MISMATCH",item.id,"Hàm từng đoạn hoặc biên trong GeoGebra không khớp.");
  }
}

function verifyParametric(api, item) {
  const [lo, hi] = item.interval;
  for (let k = 0; k <= 8; k++) {
    const t = number(sampleAt(lo, hi, k, 8));
    const ref = objectRef(item.id) + "(" + t + ")";
    for (const [i, axis] of ["x", "y"].entries()) {
      const expected = valueAt(item.trees[i], Number(t));
      const actual = api.getValue(axis + "(" + ref + ")");
      requireThat(Number.isFinite(expected) && Number.isFinite(actual) &&
        Math.abs(expected - actual) <= 1e-7 * Math.max(1, Math.abs(expected)),
        "MISMATCH", item.id, "Tọa độ đường tham số trong GeoGebra không khớp.");
    }
  }
}

async function createObject(api, item, command, ratio) {
  // GeoGebra gives native solids additional faces, edges and vertices.
  // Keep the edges, hide automatic names, and use our verified points for labels.
  if (["polygon", "prism", "pyramid", "cylinder", "cone"].includes(item.type) && api.asyncEvalCommandGetLabels) {
    const names = String(await api.asyncEvalCommandGetLabels(command)).split(",");
    for (const child of names.slice(1)) {
      api.setLabelVisible(child, false);
      if (item.space) {
        const kind = api.getObjectType(child);
        if (kind === "point") api.setVisible(child, false);
        else if (polygonTypes.has(kind) || kind === "surface") api.setFilling?.(child, item.fill ?? 0.1);
      }
      api.setColor(child, ...(item.section ? [180, 67, 21] : item.space ? [27, 65, 94] : [27, 39, 55]));
      api.setLineThickness(child, ratio * (item.aux ? 2 : item.space ? 3 : 4));
      if (item.aux) api.setLineStyle?.(child, 1);
      api.setFixed(child, true, false);
    }
    return names[0] === item.id;
  }
  return api.asyncEvalCommand ? api.asyncEvalCommand(command) : api.evalCommand(command);
}

// Shared by the compiler, the frame before it loads GeoGebra, and the final
// renderer. No caller-supplied string is ever used as an executable command.
export function validateRenderPlan(plan, pixelRatio = 1) {
  safe(plan && ["geometry", "graph", "space"].includes(plan.family));
  const { items, view, axes } = plan;
  safe(Array.isArray(items) && items.length > 0 && items.length <= 1100);
  // Validate the entire message again at the applet boundary before touching its state.
  const space = plan.family === "space";
  // 2D scales the entire PNG internally. 3D draws into a larger physical canvas.
  safe(pixelRatio === 1 || pixelRatio === 2);
  const ratio = space ? pixelRatio : 1;
  safe(new Set(Array.from(items, item => item?.id)).size === items.length);
  safe(Array.from(items).every(item => item && (item.space === true) === space));
  safe(typeof axes === "boolean" && view && Number.isFinite(view.scale) && view.scale > 0 &&
    [view.xmin, view.xmax, view.ymin, view.ymax].every(Number.isFinite) &&
    view.xmin < view.xmax && view.ymin < view.ymax);
  const cameraCommand = space && viewCommand(view.camera);
  if (space) coord(view.center, true);
  const commands = items.map(toCommand);
  return { commands, space, cameraCommand, ratio };
}

// The wire format is narrower than renderPlan's internal input. Reject
// metadata, source text and pre-built commands before loading the applet.
const lineKeys = ["start", "end"];
const shapeKeys = {
  point: ["expected", "color", "open", "endpoint"],
  line: lineKeys, segment: lineKeys, ray: lineKeys, vector: lineKeys,
  plane: ["vertices"], polygon: ["vertices", "quantity"], polyline: ["vertices"],
  circle: ["center", "radius", "normal"], arc: ["center", ...lineKeys], sector: ["center", ...lineKeys],
  ellipse: ["a", "foci", "through", "quantity"], hyperbola: ["a", "foci"], parabola: ["focus", "directrix"],
  text: ["label", "value", "distance", "unit", "at", "color"],
  function: ["tree", "domain", "color"], parametric: ["trees", "interval", "color"],
  piecewise: ["pieces", "color"], inequality: ["bounds", "probes"], shade: ["functions", "interval"],
  prism: ["base", "top", "quantity"], pyramid: ["base", "top", "quantity"],
  cylinder: ["center", "radius", "top", "quantity"], cone: ["center", "radius", "top", "quantity"],
  sphere: ["center", "radius"],
};
const switches = ["space", "hidden", "aux", "mark", "section", "endpoint", "open"];
const commonKeys = ["type", "id", "fill", ...switches];
function fields(value, keys) {
  safe(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).every(key => keys.includes(key)));
}

export function validateRenderRequest(request) {
  fields(request, ["plan", "scale"]);
  const { plan, scale } = request;
  safe(scale === 1 || scale === 2);
  fields(plan, ["family", "axes", "grid", "items", "view"]);
  safe(typeof plan.grid === "boolean");
  const { view, items, family } = plan;
  const dimensions = ["w", "h", "xmin", "xmax", "ymin", "ymax", "scale"];
  fields(view, family === "space" ? [...dimensions, "camera", "center"] : dimensions);
  safe([view.w, view.h].every(x => Number.isInteger(x) && x >= 320 && x <= 2048));
  safe(dimensions.every(k => Number.isFinite(view[k])));
  safe(Math.abs((view.xmax - view.xmin) * view.scale - view.w) < 0.1 &&
    Math.abs((view.ymax - view.ymin) * view.scale - view.h) < 0.1);
  safe(Array.isArray(items) && items.length <= 1100);
  const defined = new Map();
  for (const item of items) {
    safe(typeof item?.type === "string" && Object.hasOwn(shapeKeys, item.type));
    fields(item, [...commonKeys, ...shapeKeys[item.type]]);
    for (const key of switches) safe(item[key] === undefined || typeof item[key] === "boolean");
    if (["function", "parametric", "piecewise", "inequality", "shade"].includes(item.type))
      safe(family === "graph");
    if (item.type === "piecewise") {
      safe(Array.isArray(item.pieces) && item.pieces.length <= 12);
      for (const part of item.pieces) fields(part, ["interval", "tree", "leftClosed", "rightClosed"]);
    }
    // The compiler sorts dependencies first. A reference must resolve to
    // the right object type, not merely look like a generated variable.
    for (const key of ["start", "end", "through", "focus", "center", "top"]) {
      if (item[key] !== undefined) safe(defined.get(item[key]) === "point");
    }
    if (item.base !== undefined) safe(defined.get(item.base) === "polygon");
    if (item.directrix !== undefined) safe(defined.get(item.directrix) === "line");
    for (const key of ["vertices", "foci", "functions"]) {
      if (item[key] === undefined) continue;
      const expected = key === "functions" ? "function" : "point";
      safe(Array.isArray(item[key]) && item[key].length <= 24);
      for (const id of item[key]) safe(defined.get(id) === expected);
    }
    defined.set(item.id, item.type);
  }
  return validateRenderPlan(plan, scale);
}

export async function renderPlan(api, plan, { pixelRatio = 1 } = {}) {
  const { commands, space, cameraCommand, ratio } = validateRenderPlan(plan, pixelRatio);
  const { items, view, axes } = plan;
  const methods = ["newConstruction", "exists", "isDefined", "getXcoord", "getYcoord",
    "setVisible", "setLabelVisible", "setColor", "setFixed", "setPointSize",
    "setLineThickness", "setCoordSystem", "setAxesVisible", "setGridVisible"];
  if (items.some(o => o.type === "inequality")) methods.push("getValue", "setFilling");
  if (items.some(o => o.type === "parametric" || o.type === "piecewise")) methods.push("getValue", "getObjectType");
  if (items.some(o=>o.endpoint)) methods.push("setPointStyle");
  if (space) methods.push("getZcoord", "getValue", "getObjectType", "setPerspective",
    "asyncEvalCommand", "asyncEvalCommandGetLabels");
  if (typeof api?.asyncEvalCommand !== "function") methods.push("evalCommand");
  for (const method of methods) {
    requireThat(typeof api?.[method] === "function", "API", "GeoGebra", "Thiếu API " + method + ".");
  }
  api.setErrorDialogsActive?.(false);
  api.newConstruction();
  api.setRepaintingActive?.(false);
  try {
    api.setGlobalOptions?.({ fontSize: ratio === 2 ? 32 : 18 });
    if (space) {
      api.setPerspective("T");
      api.setAxesVisible(3, axes, axes, axes);
      api.setGridVisible(3, false);
      api.setVisible("xOyPlane", false);
      // View commands may return no label or boolean. fitSpace reads back
      // the active projection, camera and scale before permitting export.
      await api.asyncEvalCommand("SetActiveView(-1)");
    }
    for (const [i, item] of items.entries()) {
      const { id, type } = item;
      const result = await createObject(api, item, commands[i], ratio);
      requireThat(result !== false && api.exists(id) && api.isDefined(id),
        "REJECTED", id, "GeoGebra không dựng được đối tượng.");
      if (typeof api.getObjectType === "function") {
        requireThat(matchesType(type, api.getObjectType(id)), "MISMATCH", id, "GeoGebra trả sai loại đối tượng.");
      }
      if (type === "point") {
        const error = Math.hypot(api.getXcoord(id) - item.expected[0], api.getYcoord(id) - item.expected[1],
          space ? api.getZcoord(id) - item.expected[2] : 0);
        requireThat(error <= 1e-7, "MISMATCH", id, "Tọa độ GeoGebra không khớp với kết quả kiểm tra.");
      }
      if (item.quantity !== undefined) {
        const actual = api.getValue(type === "ellipse" ? "Area(" + id + ")" : id);
        // These quantities are strictly positive. A unit-sized floor would accept zero for small solids.
        requireThat(Number.isFinite(actual) && Math.abs(item.quantity - actual) <= 1e-7 * item.quantity,
          "MISMATCH", id, "Diện tích hoặc thể tích trong GeoGebra không khớp với kết quả kiểm tra.");
      }
      api.setVisible(id, !item.hidden);
      api.setLabelVisible(id, false);
      api.setColor(id, ...(item.aux ? [93, 111, 132] : [27, 39, 55]));
      if (type === "function") verifyCurve(api, item, view);
      if (type === "parametric") verifyParametric(api, item);
      if (type === "piecewise") verifyPiecewise(api,item);
      if (type === "inequality") {
        for (const [x, y, inside] of item.probes) {
          requireThat(api.getValue(id + coord([x, y])) === Number(inside), "MISMATCH", id,
            "Miền nghiệm trong GeoGebra không khớp với các điểm kiểm tra.");
        }
      }
      if (type === "function" || type === "piecewise" || type === "parametric" || item.endpoint || (type === "text" && item.color !== undefined)) api.setColor(id, ...plotColors[item.color]);
      if (space) {
        api.setColor(id, ...(item.section ? [196, 69, 18] : item.aux ? [99, 113, 126] : [24, 56, 85]));
        if (item.fill !== undefined) api.setFilling?.(id, item.fill);
      } else if (type === "polygon" || type === "sector" || type === "shade" || type === "inequality") {
        api.setFilling?.(id, item.fill ?? 0);
        if (item.fill) api.setColor(id, 19, 127, 148);
      }
      if (type === "point") {
        api.setPointSize(id, (item.endpoint ? 5 : 3) * ratio);
        if(item.endpoint)api.setPointStyle(id,item.open?2:0);
      }
      else if (type === "text") {
        const size = item.label === undefined ? 20 : labelMetrics(item.label, view.w).font;
        api.setFont?.(id, size * ratio, false, true, true);
      }
      else {
        api.setLineThickness(id, ratio * (item.aux ? 2 : item.mark || space ? 3 : 4));
        if (item.aux) api.setLineStyle?.(id, 1);
      }
      api.setFixed(id, true, false);
    }
    if (space) {
      await api.asyncEvalCommand(cameraCommand);
      await api.asyncEvalCommand("SetActiveView(-1)");
    } else {
      api.setCoordSystem(view.xmin, view.xmax, view.ymin, view.ymax);
      api.setAxesVisible(axes, axes);
      api.setGridVisible(plan.grid === true);
    }
  } catch (error) {
    api.newConstruction();
    throw error;
  } finally {
    api.setRepaintingActive?.(true);
  }
  return plan;
}
