import { requireThat } from "./contract.mjs";
import { bounded, near, unit } from "./euclid.mjs";
import { parseExpression, parseParameter, sampleAt, valueAt, plotColors, piecewiseValue } from "./expression.mjs";
import { estimate, singleRoot, certifyBand } from "./analysis.mjs";

const inDomain = (f, x) => !f.domain || (f.domain[0] <= x && x <= f.domain[1]);

export const isFunction = f => ["function","piecewise"].includes(f.type);
export { piecewiseValue };
function graphValue(f,x) {
  return f.type === "piecewise" ? piecewiseValue(f.pieces,x) : inDomain(f,x) ? valueAt(f.tree,x) : NaN;
}
export function onGraph(f, p, path) {
  requireThat(isFunction(f), "REF_TYPE", path, "Cần tham chiếu hàm số.");
  return near(graphValue(f,p[0]), p[1]);
}

function checkedInterval([lo, hi], path) {
  requireThat(hi - lo >= 1e-7, "DOMAIN", path, "Khoảng đóng cần hai đầu tăng dần, cách nhau ít nhất 10⁻⁷.");
  return [lo, hi];
}

export function parameterPoint(q, t, path) {
  requireThat(q.type === "parametric", "REF_TYPE", path, "Cần tham chiếu đường tham số.");
  requireThat(t >= q.interval[0] && t <= q.interval[1], "DOMAIN", path, "Tham số nằm ngoài khoảng khai báo.");
  const p = q.trees.map(tree => valueAt(tree, t));
  requireThat(p.every(bounded), "DOMAIN", path, "Điểm tham số không xác định hoặc vượt miền tọa độ.");
  return p;
}

export function graphOp(op, by, path) {
  const { type, args, interval, x } = op;
  if (type === "piecewise") {
    const pieces=op.pieces.map((p,i)=>({...p,interval:checkedInterval(p.interval,path+".pieces"),
      tree:parseExpression(p.expr,path+".pieces["+i+"].expr")}));
    for(let i=1;i<pieces.length;i++) {
      const a=pieces[i-1], b=pieces[i];
      requireThat(a.interval[1]<b.interval[0] || (a.interval[1]===b.interval[0] &&
        !(a.rightClosed && b.leftClosed)), "DOMAIN",path,"Các đoạn phải xếp tăng dần và không chồng miền, kể cả tại biên.");
    }
    const color=[...by.values()].filter(o=>isFunction(o)||o.type==="parametric").length;
    requireThat(color<plotColors.length,"COUNT",path,"Tối đa 8 đồ thị hoặc đường tham số.");
    const ends=[];
    for(const p of pieces) for(const [i,closed] of [p.leftClosed,p.rightClosed].entries()){
      const x=p.interval[i],y=valueAt(p.tree,x);
      if(!bounded(y)) continue;
      const actual=piecewiseValue(pieces,x);
      const filled=Number.isFinite(actual)&&near(actual,y);
      if(!ends.some(e=>near(e.xy[0],x)&&near(e.xy[1],y))) ends.push({xy:[x,y],open:!filled});
    }
    return {pieces,color,ends};
  }
  if (type === "parametric") {
    const trees = [parseParameter(op.xexpr, path + ".xexpr"), parseParameter(op.yexpr, path + ".yexpr")];
    const range = checkedInterval(interval, path + ".interval");
    const color = [...by.values()].filter(o => isFunction(o) || o.type === "parametric").length;
    requireThat(color < plotColors.length, "COUNT", path, "Tối đa 8 đồ thị hoặc đường tham số.");
    // Require finite, continuous components on each interval before exporting.
    // Reject uncertifiable input rather than joining across an undefined point.
    const [lo, hi] = range;
    for (let k = 0; k < 128; k++) {
      const a = sampleAt(lo, hi, k, 128), b = sampleAt(lo, hi, k + 1, 128);
      requireThat(trees.every(tree => {
        const info = estimate(tree, [a, b]);
        return info && info.v?.every(bounded) && [a, b].every(t => bounded(valueAt(tree, t)));
      }), "DOMAIN", path, "Không xác nhận được hai thành phần liên tục và hữu hạn trên toàn khoảng t.");
    }
    const curve = { type, trees, interval: range };
    const points = Array.from({ length: 17 }, (_, i) => parameterPoint(curve, sampleAt(lo, hi, i, 16), path));
    requireThat(points.some(p => Math.hypot(p[0]-points[0][0],p[1]-points[0][1]) > 1e-7),
      "DEGENERATE", path, "Đường tham số phải không co thành một điểm; đổi khoảng t nếu lấy mẫu trùng.");
    return { trees, interval: range, color };
  }
  if (type === "point_at_parameter") return { p: parameterPoint(by.get(args[0]), op.t, path) };
  if (type === "function") {
    const tree = parseExpression(op.expr, path + ".expr");
    const domain = op.domain && checkedInterval(op.domain, path + ".domain");
    const color = [...by.values()].filter(o => isFunction(o) || o.type === "parametric").length;
    requireThat(color < plotColors.length, "COUNT", path, "Tối đa 8 đồ thị hàm số trên một khung.");
    return { tree, domain, color };
  }
  if (type === "point_at") {
    const f=by.get(args[0]);
    requireThat(isFunction(f),"REF_TYPE",path,"Cần tham chiếu hàm số.");
    const y=graphValue(f,x);
    requireThat(bounded(y),"DOMAIN",path,"Hàm không xác định tại hoành độ đã cho.");
    return {p:[x,y]};
  }
  if (!["zero", "crossing", "shade", "graph_tangent"].includes(type)) return null;
  const [f, g] = args.map(key => {
    const q = by.get(key);
    requireThat(q.type === "function", "REF_TYPE", path, key + " phải là hàm số.");
    requireThat((interval ?? [x]).every(t => inDomain(q, t)), "DOMAIN", path,
      "Hoành độ nằm ngoài khoảng khai báo của " + key + ".");
    return q;
  });
  if (type === "graph_tangent") {
    const y = valueAt(f.tree, x);
    requireThat(bounded(y), "DOMAIN", path, "Hàm không xác định hoặc tung độ vượt khoảng ±10.000.");
    const slope = estimate(f.tree, [x, x])?.d;
    requireThat(slope && near(slope[0], slope[1]) && Math.abs(slope[0]) <= 10000,
      "DOMAIN", path, "Chưa xác định được một hệ số góc hữu hạn tại điểm này.");
    return { type: "line", a: [x, y], d: unit([1, slope[0]]) };
  }
  checkedInterval(interval, path + ".interval");
  const delta = g ? ["-", f.tree, g.tree] : f.tree;
  if (type === "shade") {
    certifyBand(delta, interval, path);
    return { interval, curves: [f, g], fill: op.fill ?? 0.21 };
  }
  const root = singleRoot(delta, interval, path), y = valueAt(f.tree, root);
  requireThat(Number.isFinite(y) && near(y, g ? valueAt(g.tree, root) : 0),
    "INTERSECTION", path, "Sai số nghiệm quá lớn. Chọn một khoảng khác.");
  return { p: [root, g ? y : 0] };
}

// Raster drafts only. Actual exports use native functions and IntegralBetween.
// Do not connect samples across a pole or a gap in the real domain.
export function graphPaths(item, view) {
  if (item.type === "piecewise") return item.pieces.flatMap(p=>graphPaths(
    {type:"function",tree:p.tree,domain:p.interval},view));
  if (item.type === "parametric") {
    const [lo, hi] = item.interval;
    return [Array.from({ length: 801 }, (_, i) =>
      item.trees.map(tree => valueAt(tree, sampleAt(lo, hi, i, 800))))];
  }
  if (item.type === "shade") {
    const [lo, hi] = item.interval;
    const [a, b] = item.curves.map(f => Array.from({ length: 241 }, (_, k) => {
      const x = sampleAt(lo, hi, k, 240);
      return [x, valueAt(f.tree, x)];
    }));
    return [[...a, ...b.reverse(), a[0]]];
  }
  const lo = Math.max(view.xmin, item.domain?.[0] ?? -Infinity);
  const hi = Math.min(view.xmax, item.domain?.[1] ?? Infinity);
  const paths = [];
  let path = [];
  function stop() {
    if (path.length > 1) paths.push(path);
    path = [];
  }
  if (lo >= hi) return paths;
  const n = Math.max(400, Math.min(2000, Math.ceil(view.w * 1.5)));
  for (let i = 0; i <= n; i++) {
    const x = sampleAt(lo, hi, i, n), y = valueAt(item.tree, x);
    if (!Number.isFinite(y) || Math.abs(y) > 1e9) {
      stop();
      continue;
    }
    if (path.length && !estimate(item.tree, [path.at(-1)[0], x])) stop();
    path.push([x, y]);
  }
  stop();
  return paths;
}

export function graphWindow(window = [-6, 6, -4, 4]) {
  const [x0, x1, y0, y1] = window;
  requireThat(x1 - x0 >= 0.05 && y1 - y0 >= 0.05, "DOMAIN", "$.window",
    "Khung cần [xmin, xmax, ymin, ymax] tăng theo từng trục, rộng và cao ít nhất 0,05.");
  return [x0, x1, y0, y1];
}
