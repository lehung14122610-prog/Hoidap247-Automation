// All coordinates, lengths and plane equations are in world units, before projection.
import { requireThat } from "./contract.mjs";
import { EPS, bounded, near, compareDistance } from "./euclid.mjs";
export const add = (a, b) => a.map((x, i) => x + b[i]);
export const sub = (a, b) => a.map((x, i) => x - b[i]);
export const mul = (a, s) => a.map(x => x * s);
export const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);
export const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
export const norm = v => Math.hypot(...v);
export const distance = (a, b) => norm(sub(a, b));
export const mean = points => mul(points.reduce(add), 1 / points.length);
export const isLine = o => ["line", "segment", "ray"].includes(o.type);
export const isPlane = o => o.type === "plane";
export const degrees = angle => angle * 180 / Math.PI;
export const radians = angle => angle * Math.PI / 180;
export function unit(v, path) {
  const n = norm(v);
  requireThat(n > EPS && Number.isFinite(n), "DEGENERATE", path,
    "Hướng không xác định. Kiểm tra điểm trùng, thẳng hàng hoặc mặt phẳng suy biến.");
  return mul(v, 1 / n);
}
export function basis(normal) {
  const u = unit(cross(normal, Math.abs(normal[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0]));
  return [u, unit(cross(normal, u))];
}
export function rotate(point, line, angle) {
  const v = sub(point, line.a), n = line.unit, c = Math.cos(angle);
  return add(line.a, add(add(mul(v, c), mul(cross(n, v), Math.sin(angle))), mul(n, dot(n, v) * (1 - c))));
}

export function straight(type, a, b, path) {
  const d = sub(b, a);
  return { type, a, b, unit: unit(d, path), length: norm(d), extent: [a, b] };
}
export function plane(a, normal, path, vertices) {
  const n = unit(normal, path);
  const [u, v] = basis(n);
  const points = vertices ?? [a, add(a, u), add(a, v)];
  return { type: "plane", a, n, points, extent: points };
}
export const through = ([a, b, c], path) =>
  plane(a, cross(unit(sub(b, a), path), unit(sub(c, a), path)), path, [a, b, c]);
export const signed = (p, face) => dot(sub(p, face.a), face.n);
export const planeFoot = (p, face) => sub(p, mul(face.n, signed(p, face)));
export const lineFoot = (p, line) => add(line.a, mul(line.unit, dot(sub(p, line.a), line.unit)));
export function onLine(p, line) {
  const offset = sub(p, line.a), t = dot(offset, line.unit);
  return norm(cross(offset, line.unit)) <= EPS && (line.type === "line" ||
    (t >= -EPS && (line.type === "ray" || t <= line.length + EPS)));
}
export const edgesOf = points => points.map((p, i) => [p, points[(i + 1) % points.length]]);

// Require strictly convex, ordered faces. Checking every vertex against every
// edge rejects self-crossing star polygons that a local turn test can miss.
export function face(points, path) {
  const check = (ok, message) => requireThat(ok, "FACE", path, message);
  check(points.every((p, i) => points.slice(0, i).every(q => distance(p, q) > EPS)),
    "Mỗi đỉnh của mặt đa giác chỉ xuất hiện một lần. Không lặp đỉnh đầu để khép kín.");
  const { a, n } = through(points, path);
  const edges = edgesOf(points);
  check(points.every(p => Math.abs(dot(n, sub(p, a))) <= EPS), "Các đỉnh phải cùng một mặt phẳng.");
  let area = 0;
  for (const [p, q] of edges) {
    const u = unit(sub(q, p), path);
    for (const r of points) if (r !== p && r !== q) {
      check(dot(cross(u, sub(r, p)), n) > EPS, "Cần đa giác lồi, không lặp đỉnh, theo thứ tự đường biên.");
    }
    area += dot(cross(sub(p, a), sub(q, a)), n) / 2;
  }
  check(area > 1e-10, "Mặt đa giác suy biến.");
  return { type: "polygon", a, n, area, vertices: points, extent: points, edges };
}

export function polyhedron(type, base, top, path) {
  requireThat(base.type === "polygon", "REF_TYPE", path, "Đáy cần là một đa giác lồi.");
  const h = Math.abs(signed(top, base));
  requireThat(h > EPS, "DEGENERATE", path, "Đỉnh trên phải nằm ngoài mặt đáy.");
  const prism = type === "prism", lower = base.vertices;
  const upper = prism ? lower.map(p => add(p, sub(top, lower[0]))) : [top];
  const vertices = [...lower, ...upper];
  requireThat(vertices.flat().every(bounded), "RANGE", path, "Đỉnh khối vượt giới hạn tọa độ.");
  const sides = lower.map((p, i) => [p, prism ? upper[i] : top]);
  return { type, base, top, vertices, extent: vertices, height: h, volume: base.area * h / (prism ? 1 : 3),
    edges: [...base.edges, ...(prism ? edgesOf(upper) : []), ...sides] };
}

// Deterministic convex hull of a small set of explicitly supplied extreme
// vertices. Coplanar supporting triples are merged into one native polygon.
// Interior/edge points and non-convex input cannot silently change the solid.
export function convexPolyhedron(vertices, path) {
  const check = (ok, message) => requireThat(ok, "SOLID", path, message);
  const n = vertices.length;
  check(n >= 4 && n <= 24, "Khối lồi cần 4–24 đỉnh.");
  check(vertices.every((p, i) => vertices.slice(0, i).every(q => distance(p, q) > EPS)),
    "Các đỉnh của khối không được trùng.");
  const center = mean(vertices), faces = [], used = new Set(), faceKeys = new Set(), edgeMap = new Map();
  let volume = 0, area = 0;
  for(let i=0;i<n-2;i++) for(let j=i+1;j<n-1;j++) for(let k=j+1;k<n;k++) {
    const a=vertices[i], b=vertices[j], c=vertices[k];
    const normal=cross(unit(sub(b,a),path),unit(sub(c,a),path));
    if(norm(normal)<=EPS) continue;
    let u=unit(normal,path);
    let d=vertices.map(p=>dot(sub(p,a),u));
    if(d.every(x=>x>=-EPS)) { u=mul(u,-1); d=d.map(x=>-x); }
    if(!d.every(x=>x<=EPS)||!d.some(x=>x< -EPS)) continue;
    const ids=d.map((x,h)=>Math.abs(x)<=EPS?h:-1).filter(h=>h>=0);
    const key=ids.join(",");
    if(faceKeys.has(key)) continue;
    const middle=mean(ids.map(h=>vertices[h]));
    const [r,s]=basis(u);
    const angle=h=>Math.atan2(dot(sub(vertices[h],middle),s),dot(sub(vertices[h],middle),r));
    ids.sort((a,b)=>angle(a)-angle(b));
    const f=face(ids.map(h=>vertices[h]),path);
    check(dot(f.n,u)>1-EPS,"Không xác định được chiều mặt của khối lồi.");
    faceKeys.add(key);
    for(let q=0;q<ids.length;q++){
      const x=ids[q],y=ids[(q+1)%ids.length], key=[x,y].sort((a,b)=>a-b).join(",");
      if(!edgeMap.has(key)) edgeMap.set(key,{edge:[vertices[x],vertices[y]],count:0});
      edgeMap.get(key).count++;
      used.add(x);
    }
    const h=-signed(center,f);
    check(h>EPS,"Khối không có thể tích dương hoặc quá gần suy biến.");
    volume+=f.area*h/3;
    area+=f.area;
    faces.push(f);
  }
  check(faces.length>=4 && used.size===n && [...edgeMap.values()].every(e=>e.count===2) &&
    n-edgeMap.size+faces.length===2 && volume>EPS && Number.isFinite(area+volume),
    "Cần các đỉnh biên của một khối lồi kín, không có đỉnh phụ, không đồng phẳng.");
  return {type:"polyhedron", vertices, extent:vertices, faces, edges:[...edgeMap.values()].map(e=>e.edge), area,volume};
}

export function round(type, c, r, normal, top) {
  const sphere = type === "sphere", circle = type === "circle";
  const height = top ? distance(c, top) : undefined;
  const volume = circle ? undefined : Math.PI * r ** 2 *
    (sphere ? 4 * r / 3 : type === "cylinder" ? height : height / 3);
  const extent = top ? [c, top] : [c];
  return { type, c, r, n: normal, top, extent, height, volume, area: circle ? Math.PI * r ** 2 : undefined };
}

// A finite cylinder/cone may be clipped by an end cap. Only emit a whole
// ellipse if the cutting plane strictly separates both ends of the solid.
// Work in the local axial frame, also for solids tilted relative to Oxyz.
function roundSection(solid, cutting, path) {
  const check = (ok, message) => requireThat(ok, "SECTION", path, message);
  const { c, n, top, r, height: h } = solid;
  const cone = solid.type === "cone";
  const d = signed(c, cutting), e = signed(top, cutting);
  const alpha = dot(n, cutting.n);
  const lateral = sub(cutting.n, mul(n, alpha)), beta = norm(lateral);
  if (beta <= 1e-12) {
    const z = -d / alpha;
    check(z > EPS && z < h - EPS, "Thiết diện cần nằm giữa hai đầu trục.");
    return round("circle", add(c, mul(n, z)), cone ? r * (1 - z / h) : r, n);
  }
  check(beta > EPS, "Mặt cắt quá sát phương song song với đáy.");
  const u = unit(lateral, path), v = unit(cross(n, u), path);
  const axisPoint = z => add(c, mul(n, z));
  if (cone ? Math.abs(e) <= EPS : Math.abs(alpha) <= 1e-12) {
    // A plane through the cone apex or parallel to the cylinder axis
    // contains one chord of the base. Its endpoints generate all vertices.
    const x = -d / beta;
    check(Math.abs(x) < r - EPS, "Mặt cắt phải đi qua phần trong đáy, không chỉ chạm đường sinh.");
    const midpoint = add(c, mul(u, x));
    const delta = mul(v, Math.sqrt((r - x) * (r + x)));
    const p = sub(midpoint, delta), q = add(midpoint, delta);
    const vertices = cone ? [p, q, top] : [p, q, add(q, mul(n, h)), add(p, mul(n, h))];
    check(vertices.every(p => Math.abs(signed(p, cutting)) <= EPS), "Không xác nhận được mặt cắt dọc.");
    return face(vertices, path);
  }
  check(d * e < 0 && Math.abs(d) > beta * r + EPS && Math.abs(e) > (cone ? 0 : beta * r) + EPS,
    "Cần elip trọn vẹn bên trong khối. Chưa hỗ trợ cung cắt qua vành đáy hoặc mặt chỉ tiếp xúc.");
  // In the (u,n) meridian plane the two side generators have abscissa
  // ±(r - k*z). Their intersections with the cutting plane are the poles
  // of the major axis. At their midpoint the minor radius is sqrt(r1*r2).
  const k = cone ? r / h : 0;
  const z1 = -(d + beta * r) / (alpha - beta * k);
  const z2 = -(d - beta * r) / (alpha + beta * k);
  check([z1, z2].every(z => z > EPS && z < h - EPS), "Đầu trục elip nằm ngoài khối.");
  const r1 = r - k * z1, r2 = r - k * z2;
  const p = add(axisPoint(z1), mul(u, r1)), q = sub(axisPoint(z2), mul(u, r2));
  const center = mean([p, q]), major = unit(sub(p, q), path);
  const a = distance(p, q) / 2, b = Math.sqrt(r1 * r2);
  const focal = Math.abs(z1 - z2) * Math.hypot(1, k) / 2;
  check(b > EPS && focal > EPS && near(Math.hypot(b, focal), a), "Elip quá gần trường hợp suy biến.");
  const foci = [add(center, mul(major, focal)), sub(center, mul(major, focal))];
  const through = add(center, mul(v, b));
  const extent = [p, q, through, sub(center, mul(v, b))];
  check(extent.every(w => Math.abs(signed(w, cutting)) <= EPS &&
    near(distance(w, foci[0]) + distance(w, foci[1]), 2 * a)), "Không xác nhận được tiêu điểm elip.");
  return { type: "ellipse", c: center, a, b, major, minor: v, n: cutting.n,
    area: Math.PI * a * b, foci, through, extent };
}

export function section(solid, cutting, path) {
  const check = (ok, message) => requireThat(ok, "SECTION", path, message);
  check(isPlane(cutting), "Đối tượng thứ hai phải là mặt phẳng cắt.");
  if (solid.type === "sphere") {
    const d = Math.abs(signed(solid.c, cutting));
    check(d < solid.r - EPS, "Mặt phẳng không cắt mặt cầu theo một đường tròn.");
    return round("circle", planeFoot(solid.c, cutting),
      Math.sqrt((solid.r - d) * (solid.r + d)), cutting.n);
  }
  if (["cone", "cylinder"].includes(solid.type)) return roundSection(solid, cutting, path);
  check(["prism", "pyramid", "polyhedron"].includes(solid.type), "Chỉ cắt đa diện lồi, cầu, trụ hoặc nón.");
  const distances = solid.vertices.map(p => signed(p, cutting));
  check(Math.min(...distances) < -EPS && Math.max(...distances) > EPS,
    "Mặt cắt phải đi qua phần trong khối, không chỉ chạm đỉnh, cạnh hoặc trùng mặt.");
  const points = [];
  function take(p) {
    if (!points.some(q => distance(p, q) <= EPS)) points.push(p);
  }
  for (const [a, b] of solid.edges) {
    const x = signed(a, cutting), y = signed(b, cutting);
    if (Math.abs(x) <= EPS) take(a);
    if (Math.abs(y) <= EPS) take(b);
    if ((x < -EPS && y > EPS) || (x > EPS && y < -EPS)) take(add(a, mul(sub(b, a), x / (x - y))));
  }
  check(points.length >= 3 && points.every(p => Math.abs(signed(p, cutting)) <= EPS),
    "Không xác minh được đa giác thiết diện.");
  const center = mean(points), [u, v] = basis(cutting.n);
  const angle = p => Math.atan2(dot(sub(p, center), v), dot(sub(p, center), u));
  points.sort((a, b) => angle(a) - angle(b));
  return face(points, path);
}

export function intersectPlanes(a, b, path) {
  const d = cross(a.n, b.n), t = norm(d);
  requireThat(t > EPS, "INTERSECTION", path, "Hai mặt song song hoặc trùng nhau.");
  const anchor = add(a.a, mul(cross(d, a.n), -signed(a.a, b) / (t * t)));
  requireThat(Math.abs(signed(anchor, a)) <= EPS && Math.abs(signed(anchor, b)) <= EPS,
    "INTERSECTION", path, "Giao tuyến không ổn định.");
  return straight("line", anchor, add(anchor, unit(d)), path);
}

export function intersectSpheres(a, b, path) {
  const u = sub(b.c, a.c), d = norm(u);
  requireThat(d > Math.abs(a.r - b.r) + EPS && d < a.r + b.r - EPS, "INTERSECTION", path,
    "Hai mặt cầu phải cắt nhau theo một đường tròn.");
  const x = ((a.r - b.r) * (a.r + b.r) + d * d) / (2 * d);
  const n = unit(u), r = Math.sqrt((a.r - x) * (a.r + x));
  requireThat(near(Math.hypot(d - x, r), b.r), "INTERSECTION", path, "Không xác nhận được giao hai mặt cầu.");
  return round("circle", add(a.c, mul(n, x)), r, n);
}

export function intersect(a, b, choice, path) {
  return intersectionPoint(a, b, choice, path).p;
}

export function intersectionPoint(a, b, choice = "unique", path) {
  const check = (ok, msg) => requireThat(ok, "INTERSECTION", path, msg);
  if (!isLine(a) && isLine(b)) return intersectionPoint(b, a, choice, path);
  check(isLine(a), "Cần ít nhất một đường thẳng, đoạn hoặc tia.");
  let hits;
  if (isPlane(b)) {
    const denom = dot(a.unit, b.n);
    check(Math.abs(denom) > EPS, "Đường song song hoặc nằm trong mặt phẳng.");
    const p = add(a.a, mul(a.unit, -signed(a.a, b) / denom));
    check(Math.abs(signed(p, b)) <= EPS, "Giao đường với mặt không ổn định.");
    hits = [p];
  } else if (isLine(b)) {
    const n = cross(a.unit, b.unit);
    check(norm(n) > EPS, "Hai đường song song hoặc trùng nhau.");
    const t = dot(cross(sub(b.a, a.a), b.unit), n) / dot(n, n);
    const p = add(a.a, mul(a.unit, t));
    check(onLine(p, b), "Hai đường chéo nhau hoặc giao ngoài đoạn hay tia.");
    hits = [p];
  } else {
    check(b.type === "sphere", "Đường chỉ có thể cắt đường, mặt phẳng hoặc mặt cầu.");
    const foot = lineFoot(b.c, a), d = distance(foot, b.c);
    const side = compareDistance(d, b.r, b.c, foot, a.a);
    check(side <= 0, "Đường không cắt mặt cầu.");
    if (side === 0) hits = [foot];
    else {
      const step = mul(a.unit, Math.sqrt((b.r - d) * (b.r + d)));
      hits = [sub(foot, step), add(foot, step)];
    }
    check(hits.every(p => near(distance(p, b.c), b.r)), "Sai số giao với mặt cầu quá lớn.");
  }
  hits = hits.filter(p => onLine(p, a));
  check(hits.length, "Giao điểm nằm ngoài đoạn hoặc tia.");
  requireThat(hits.length === 2 ? choice === "first" || choice === "last" : choice === "unique",
    "CHOICE", path, "Hai giao điểm cần first hoặc last theo chiều đường. Một giao điểm hãy bỏ choice.");
  if (hits.length === 1) return { p: hits[0] };
  const index = choice === "last" ? 1 : 0;
  return { p: hits[index], otherRoot: hits[1 - index] };
}
