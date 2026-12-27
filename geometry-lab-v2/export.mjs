import { requireThat } from "./contract.mjs";
import { archiveEntries, checkPngChunks, checkProject } from "./file-checks.mjs";

// Validate bytes, not only the MIME type or extension, before allowing a download.
export function decodeFile(raw, kind, expected) {
  const ok = valid => requireThat(valid, "EXPORT", kind, "Dữ liệu xuất không đúng định dạng hoặc kích thước.");
  ok(typeof raw === "string" && raw.length > 0 && raw.length <= 32000000);
  let str;
  try { str = atob(raw); } catch { ok(false); }
  const bytes = Uint8Array.from(str, ch => ch.charCodeAt(0));
  if (kind === "png") {
    ok(bytes.length > 32 && str.startsWith("\x89PNG\r\n\x1a\n") && str.slice(12, 16) === "IHDR");
    const header = new DataView(bytes.buffer);
    ok(header.getUint32(16) === expected[0] && header.getUint32(20) === expected[1]);
    ok(str.slice(-8, -4) === "IEND");
  } else {
    ok(kind === "ggb");
    archiveEntries(bytes);
  }
  return bytes;
}

// The UI uses this stricter check before creating any downloadable object.
export async function checkedFile(raw, kind, expected, items = [], stamp) {
  const bytes = decodeFile(raw, kind, expected);
  if (kind === "png") checkPngChunks(bytes);
  else await checkProject(bytes, items, stamp);
  return bytes;
}

// A browser export must always carry the live applet's definition stamp.
// The standalone archive tests also inspect older files without an applet.
export function checkedPreviewProject(raw, items, stamp) {
  return checkedFile(raw, "ggb", undefined, items, stamp ?? null);
}

export function constructionFile(api, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("GeoGebra chưa trả tệp .ggb.")), timeoutMs);
    const finish = value => {
      clearTimeout(timer);
      resolve(value);
    };
    try {
      const result = api.getBase64(finish);
      if (typeof result === "string" && result.length > 0) finish(result);
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

const settle = () => new Promise(resolve => setTimeout(resolve, 80));

export async function fitView(api, view) {
  // The applet's outer dimensions include borders and, in some perspectives,
  // a side panel. Use the actual graphics view dimensions to avoid anisotropy.
  const properties = () => JSON.parse(api.getViewProperties(1));
  api.setPerspective("G");
  let w = view.w, h = view.h;
  api.setSize(w, h);
  for (let i = 0; i < 4; i++) {
    await settle();
    const actual = properties();
    if (actual.width === view.w && actual.height === view.h) break;
    w += view.w - actual.width;
    h += view.h - actual.height;
    api.setSize(w, h);
  }
  api.setCoordSystem(view.xmin, view.xmax, view.ymin, view.ymax);
  await settle();
  const { width, height, invXscale, invYscale, xMin, yMin } = properties();
  requireThat(width === view.w && height === view.h && Math.abs(invXscale * view.scale - 1) < 1e-6 &&
    Math.abs(invYscale * view.scale - 1) < 1e-6 && Math.abs(xMin - view.xmin) * view.scale < 0.1 &&
    Math.abs(yMin - view.ymin) * view.scale < 0.1, "VIEW", "GeoGebra",
    "Khung vẽ thực không đúng tỉ lệ. Hãy thử lại hoặc đổi kích thước.");
}


// Classic 3D returns its physical viewport at scale 1 even when a higher
// PNG multiplier is requested. Calibrate the real GPU viewport, never resize
// an existing PNG or rely on the unrelated, hidden 2D view properties.
export async function fitSpace(api, view, factor) {
  const w = view.w * factor, h = view.h * factor, target = view.scale * factor;
  const [x, y, z] = view.center, [cx, cy, cz] = view.camera;
  const check = ok => requireThat(ok, "VIEW", "GeoGebra 3D",
    "Không xác nhận được kích thước hoặc góc nhìn 3D. Hãy kiểm tra WebGL hoặc đổi độ phân giải.");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const settings = () => {
    const doc = new DOMParser().parseFromString(api.getXML(), "text/xml");
    const node = doc.querySelector("euclidianView3D coordSystem");
    check(node && doc.querySelector("euclidianView3D projection")?.getAttribute("type") === "0");
    return ["scale", "xZero", "yZero", "zZero", "xAngle", "zAngle"].map(key =>
      node.hasAttribute(key) ? Number(node.getAttribute(key)) : NaN);
  };
  const dimensions = png => {
    check(typeof png === "string" && png.startsWith("iVBORw0KGgo"));
    const head = Uint8Array.from(atob(png.slice(0, 32)), c => c.charCodeAt(0));
    const data = new DataView(head.buffer);
    return [data.getUint32(16), data.getUint32(20)];
  };
  let outerW = w + 2, outerH = h + 2;
  for (let i = 0; i < 3; i++) {
    api.setSize(outerW, outerH);
    await wait(290);
    await api.asyncEvalCommand("SetActiveView(-1)");
    const [aw, ah] = dimensions(api.getPNGBase64(1, false, undefined));
    if (aw === w && ah === h) break;
    outerW += w - aw;
    outerH += h - ah;
    check(outerW >= 320 && outerH >= 320 && outerW <= 4130 && outerH <= 4130);
  }
  const withinPixel = scale => Math.abs(scale / target - 1) * Math.max(w, h) * 0.5 < 0.1;
  let radius = Math.min(w, h) / (3 * target);
  for (let i = 0; i < 6; i++) {
    check(Number.isFinite(radius) && radius > 0);
    api.setCoordSystem(x - radius, x + radius, y - radius, y + radius, z - radius, z + radius, false);
    // On large WebGL scenes a view animation can span several frames.
    // Measure only after the projection settles. Bound variation in pixels.
    await wait(290);
    let [scale] = settings();
    for (let j = 0; j < 10; j++) {
      await wait(110);
      const [next] = settings();
      if (Math.abs(next - scale) < 1e-9) break;
      scale = next;
    }
    if (withinPixel(scale)) break;
    radius *= scale / target;
  }
  await wait(160);
  const [scale, x0, y0, z0, elevation, azimuth] = settings();
  const e = elevation * Math.PI / 180, a = azimuth * Math.PI / 180;
  check(withinPixel(scale) && Math.hypot(x0 + x, y0 + y, z0 + z) * target < 0.1);
  check(Math.hypot(cx - Math.cos(e) * Math.cos(a), cy - Math.cos(e) * Math.sin(a), cz - Math.sin(e)) < 1e-5);
  const png = api.getPNGBase64(1, false, undefined);
  const [width, height] = dimensions(png);
  check(width === w && height === h);
  return png;
}
