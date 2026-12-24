// Public entry point. Plain data in, a deterministic diagram plan out.
// Source coordinates are a verified snapshot, not draggable constraints.
import { solve, add } from "./construction.mjs";
import { layout } from "./layout.mjs";
import { compileSpace } from "./space-layout.mjs";
import { renderPlan, toCommand } from "./commands.mjs";

export { solve };
export { parseSpec, schema, DiagramError } from "./contract.mjs";

export function compile(spec, options = {}) {
  const scene = solve(spec);
  if (scene.family === "space") return compileSpace(scene, options);
  const { view, labels, lengths, shapes, warnings } = layout(scene, options);
  const items = [], pointIds = new Map(), positions = new Map();

  function emit(type, data) {
    const id = (type === "point" ? "P" : (type === "function" || type === "piecewise") ? "f" : "G") + (items.length + 1);
    const item = { id, type, ...data };
    items.push({ ...item, command: toCommand(item) });
    return id;
  }

  function point(coord, hidden, aux = false) {
    const id = emit("point", { expected: coord, hidden, aux });
    positions.set(coord.join(","), id);
    return id;
  }

  const helper = p => positions.get(p.join(",")) ?? point(p, true);
  for (const o of scene.objects.filter(o => o.p)) pointIds.set(o.id, point(o.p, o.hidden, o.aux));
  const functions = new Map();
  for (const o of scene.objects.filter(o => o.type === "function")) {
    functions.set(o.id, emit("function", { tree: o.tree, domain: o.domain, color: o.color, hidden: o.hidden, aux: o.aux }));
  }
  for (const s of shapes) {
    if (s.type === "function") continue;
    if(s.type==="piecewise") {
      emit("piecewise",{pieces:s.pieces.map(({tree,interval,leftClosed,rightClosed})=>({tree,interval,leftClosed,rightClosed})),color:s.color});
      for(const end of s.ends) {
        const [x,y]=end.xy;
        if(x>=view.xmin&&x<=view.xmax&&y>=view.ymin&&y<=view.ymax) {
          // Do not duplicate a visible labelled point on a closed endpoint.
          if(!end.open&&scene.objects.some(o=>!o.hidden&&o.p&&Math.hypot(o.p[0]-x,o.p[1]-y)<1e-8)) continue;
          emit("point",{expected:end.xy,endpoint:true,open:end.open,color:s.color});
        }
      }
      continue;
    }
    if (s.type === "parametric") {
      emit("parametric", { trees: s.trees, interval: s.interval, color: s.color, aux: s.aux });
    } else if (s.type === "inequality") {
      emit("inequality", { bounds: s.bounds, probes: s.probes, fill: s.fill });
    } else if (s.type === "shade") {
      emit("shade", { functions: s.curves.map(f => functions.get(f.id)), interval: s.interval, fill: s.fill });
    } else if (s.type === "ellipse" || s.type === "hyperbola") {
      emit(s.type, { foci: s.foci.map(helper), a: s.a, aux: s.aux });
    } else if (s.type === "parabola") {
      const [start, end] = s.directrix.map(helper);
      const directrix = emit("line", { start, end, hidden: true });
      emit("parabola", { focus: helper(s.foci[0]), directrix, aux: s.aux });
    } else if (s.type === "circle") {
      emit("circle", { center: pointIds.get(s.center) ?? helper(s.c), radius: s.r, aux: s.aux });
    } else if (s.type === "arc" || s.type === "sector") {
      emit(s.type, { center: helper(s.center), start: helper(s.start), end: helper(s.end),
        aux: !!s.aux, mark: !!s.mark, fill: s.fill });
      if (s.measure) emit("text", s.measure);
    } else if (s.vertices) {
      emit(s.type, { vertices: s.vertices.map(helper), aux: s.aux, fill: s.fill });
    } else {
      const [start, end] = s.points ? s.points.map(id => pointIds.get(id))
        : [helper(s.a), helper(add(s.a, s.d))];
      emit(s.type, { start, end, aux: !!s.aux, mark: !!s.mark });
    }
  }
  for (const { distance, unit, at } of lengths) emit("text", { distance, unit, at });
  for (const label of labels) emit("text", { label: label.id, at: label.at, color: label.color });
  return {
    items, view, labels, lengths, shapes, family: scene.family, axes: scene.axes, grid: scene.grid, warnings,
    points: scene.objects.filter(o => o.p && !o.hidden), pointIds: Object.fromEntries(pointIds),
    verified: scene.assertions.length, marks: scene.marks.length, mode: scene.mode, assumed: scene.assumed,
    checks: scene.assertions, symbols: scene.marks,
  };
}

// The applet frame only needs numerical objects, safe labels and viewport values.
// It rebuilds each command from its typed fields, ignoring any arbitrary command string.
export function forApplet({ items, view, axes, family, grid }) {
  return { items: items.map(({ command, ...fields }) => fields), view, axes, family, grid };
}

export async function render(api, spec, options = {}) {
  const plan = compile(spec, options);
  await renderPlan(api, forApplet(plan));
  return plan;
}
