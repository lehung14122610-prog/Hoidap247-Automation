import { labelMetrics, lengthText } from "./contract.mjs";

// Describe only predicates the solver actually verified. Do not infer new givens.
export function describeChecks(plan) {
  const line = id => plan.shapes.find(s => s.id === id)?.points?.join("") ?? id;
  const side = (a, b) => a.length === 1 && b.length === 1 ? a + b : a + "–" + b;
  function describe({ type, args, value, unit }) {
    const [a, b, c, d] = args;
    switch (type) {
      case "equal_length": return side(a, b) + " = " + side(c, d);
      case "length": return side(a, b) + " = " + value + (unit ? " " + unit : "");
      case "radius": return "Bán kính " + a + " = " + value;
      case "volume": return "Thể tích " + a + " = " + value;
      case "angle_between": return "Góc giữa " + a + " và " + b + " bằng " + value + "°";
      case "on_plane": return a + " thuộc mặt phẳng " + b;
      case "on_sphere": return a + " thuộc mặt cầu " + b;
      case "area": return "Diện tích " + a + " = " + value;
      case "tangent": return line(a) + " tiếp xúc với " + b;
      case "equal_angle": return "∠" + args.slice(0, 3).join("") + " = ∠" + args.slice(3).join("");
      case "parallel": return line(a) + " ∥ " + line(b);
      case "perpendicular": return line(a) + " ⟂ " + line(b);
      case "right_angle": case "angle":
        return "∠" + [a, b, c].join("") + " = " + (value ?? 90) + "°";
      case "collinear": return args.join(", ") + " thẳng hàng";
      case "midpoint": return a + " là trung điểm của " + side(b, c);
      case "on_graph": return a + " thuộc đồ thị " + b;
      case "in_region": return a + " thuộc miền " + b;
      case "outside_region": return a + " nằm ngoài miền " + b;
      case "on_parametric": return a + " thuộc đường tham số " + b;
      case "on_conic": return a + " thuộc đường conic " + b;
      case "on_circle": return a + " thuộc đường tròn " + b;
      case "on_segment": return a + " thuộc đoạn " + line(b);
      case "on_line": return a + " thuộc " + line(b);
      default: throw Error("Không nhận diện được điều kiện.");
    }
  }
  return [
    ...plan.checks.map(c => "Điều kiện · " + describe(c)),
    ...plan.symbols.map(c => "Ký hiệu · " + describe(c)),
  ];
}

// Fast local draft. This canvas is never used as an exported image.
import { pixels, clip } from "./layout.mjs";
import { plotColors } from "./expression.mjs";

export function draft(canvas, plan) {
  const v = plan.view;
  canvas.width = v.w * 2;
  canvas.height = v.h * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, v.w, v.h);
  const ink = "#1b2737", aux = "#5d6f84";
  const px = p => pixels(v, p);
  const drawLine = (a, b) => {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  };
  if (plan.family === "graph" && (plan.axes || plan.grid)) {
    const step = 10 ** Math.floor(Math.log10(65 / v.scale));
    const delta = (step * v.scale < 13 ? 5 : step * v.scale < 32 ? 2 : 1) * step;
    const [ox, oy] = px([0, 0]);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = "#647585";
    ctx.strokeStyle = "#e5ecf0";
    ctx.textAlign = "center";
    for (let i = Math.ceil(v.xmin / delta); i <= Math.floor(v.xmax / delta); i++) {
      const x = px([i * delta, 0])[0];
      if (plan.grid) drawLine([x, 0], [x, v.h]);
      if (plan.axes && i) ctx.fillText(String(+(i * delta).toPrecision(8)), x, oy + 17);
    }
    ctx.textAlign = "right";
    for (let i = Math.ceil(v.ymin / delta); i <= Math.floor(v.ymax / delta); i++) {
      const y = px([0, i * delta])[1];
      if (plan.grid) drawLine([0, y], [v.w, y]);
      if (plan.axes) ctx.fillText(String(+(i * delta).toPrecision(8)), ox - 6, y + (i ? 5 : 17));
    }
  }
  if (plan.axes && plan.family !== "space") {
    const [x, y] = px([0, 0]);
    ctx.strokeStyle = "#9ba8b3";
    drawLine([0, y], [v.w, y]);
    drawLine([x, 0], [x, v.h]);
  }
  for (const s of plan.shapes) {
    ctx.strokeStyle = s.section ? "#ba4d28" : (s.type === "function" || s.type === "piecewise" || s.type === "parametric") ? "rgb(" + plotColors[s.color].join(",") + ")" : s.aux ? aux : ink;
    ctx.setLineDash(s.aux ? [7, 5] : []);
    ctx.lineWidth = s.aux ? 1.35 : s.mark ? 1.7 : 2.1;
    if (s.paths) {
      for (const path of s.paths) {
        if (!path.length) continue;
        ctx.beginPath();
        ctx.moveTo(...px(path[0]));
        for (const p of path.slice(1)) ctx.lineTo(...px(p));
        if (s.fill && s.type !== "arc") {
          ctx.save();
          ctx.globalAlpha = s.fill;
          ctx.fillStyle = s.section ? "#eb8845" : "#137f94";
          ctx.fill();
          ctx.restore();
        }
        if (s.type !== "shade" && s.type !== "inequality") ctx.stroke();
      }
      if (s.type === "inequality") {
        ctx.strokeStyle = "#137f94";
        for (const line of s.lines) {
          const ends = clip(line, [v.xmin, v.ymin, v.xmax, v.ymax]);
          ctx.setLineDash(line.strict ? [7, 5] : []);
          if (ends) drawLine(...ends.map(px));
        }
      }
      if (s.type === "vector") {
        const [a, b] = s.paths[0].map(px);
        const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
        for (const angle of [t - 0.42, t + 0.42]) {
          drawLine(b, [b[0] - Math.cos(angle) * 13, b[1] - Math.sin(angle) * 13]);
        }
      }
    } else if (s.type === "circle") {
      ctx.beginPath();
      ctx.arc(...px(s.c), s.r * v.scale, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const endpoints = clip(s, [v.xmin, v.ymin, v.xmax, v.ymax]);
      if (endpoints) drawLine(...endpoints.map(px));
    }
  }
  for(const s of plan.shapes.filter(s=>s.type==="piecewise")) for(const e of s.ends){
    const color="rgb("+plotColors[s.color].join(",")+")";
    ctx.setLineDash([]);ctx.lineWidth=1.8;ctx.strokeStyle=color;ctx.fillStyle=e.open?"#fff":color;
    ctx.beginPath();ctx.arc(...px(e.xy),4.5,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
  for (const p of plan.points) {
    ctx.fillStyle = p.aux ? aux : ink;
    ctx.beginPath();
    ctx.arc(...px(p.p), 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = ink;
  ctx.font = 'italic 21px "Times New Roman", serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const label of plan.labels) {
    ctx.fillStyle = label.color === undefined ? ink : "rgb(" + plotColors[label.color].join(",") + ")";
    ctx.font = 'italic ' + labelMetrics(label.id, v.w).font + 'px "Times New Roman", serif';
    ctx.fillText(label.id, ...px(label.at));
  }
  ctx.fillStyle = ink;
  ctx.font = 'italic 21px "Times New Roman", serif';
  for (const label of plan.lengths) ctx.fillText(lengthText(label.distance, label.unit), ...px(label.at));
  for (const s of plan.shapes) if (s.measure) ctx.fillText(s.measure.value + "°", ...px(s.measure.at));
}
