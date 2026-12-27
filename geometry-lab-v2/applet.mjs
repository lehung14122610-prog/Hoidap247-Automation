import { renderPlan, validateRenderRequest } from "./commands.mjs";
import { constructionFile, fitView, fitSpace } from "./export.mjs";
import { definitionStamp } from "./file-checks.mjs";
import { protocol, acceptsHello } from "./origins.mjs";

function start(width, height, space) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.geogebra.org/apps/deployggb.js";
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.onerror = () => reject(new Error("Không tải được thư viện GeoGebra. Hãy kiểm tra kết nối."));
    script.onload = () => {
      try {
        const applet = new window.GGBApplet({
          id: "geometryLab", appName: "classic", perspective: space ? "T" : "G", width, height,
          language: "en", borderColor: "#ffffff", transparentGraphics: false,
          enableRightClick: false, enableLabelDrags: false, enableShiftDragZoom: false,
          showMenuBar: false, showToolBar: false, showAlgebraInput: false,
          showZoomButtons: false, showFullscreenButton: false, showResetIcon: false,
          showStartTooltip: false, showAnimationButton: false, allowStyleBar: false,
          enableFileFeatures: false, enableUndoRedo: false, errorDialogsActive: false,
          enable3d: space, enableCAS: false, appletOnLoad: resolve,
        }, true);
        applet.inject("drawing");
      } catch {
        reject(new Error("Không thể khởi động GeoGebra Classic."));
      }
    };
    document.head.append(script);
  });
}

async function receive(event) {
  if (!acceptsHello(event, parent, Number(location.port))) return;
  window.removeEventListener("message", receive);
  const channel = event.ports[0];
  let api;
  // The editor may close the frame while a render is still in flight.
  // Release Classic explicitly instead of waiting for browser collection.
  function release() {
    const active = api;
    api = null;
    try { active?.remove?.(); } catch { /* Frame teardown still closes the channel. */ }
  }
  window.addEventListener("pagehide", release, { once: true });
  try {
    // No diagram data is transferred until both endpoints agree on the protocol.
    const request = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Thiếu bản dựng.")), 5000);
      channel.onmessage = ({ data }) => {
        clearTimeout(timer);
        channel.onmessage = null;
        resolve(data);
      };
      channel.postMessage({ ready: protocol });
    });
    const { space } = validateRenderRequest(request);
    const { plan, scale } = request;
    const { w, h } = plan.view;
    if (space) {
      const probe = document.createElement("canvas").getContext("webgl");
      if (!probe) throw new Error("GeoGebra 3D cần WebGL. Hãy bật tăng tốc đồ họa hoặc dùng trình duyệt hỗ trợ.");
      // This is the tiny preflight canvas only, never the actual 3D view.
      probe.getExtension("WEBGL_lose_context")?.loseContext();
    }
    api = await start(space ? w * scale + 2 : w, space ? h * scale + 2 : h, space);
    await renderPlan(api, plan, { pixelRatio: scale });
    let png;
    if (space) png = await fitSpace(api, plan.view, scale);
    else {
      await fitView(api, plan.view);
      png = api.getPNGBase64(scale, false, undefined);
    }
    let ggb = null, stamp = null;
    try {
      stamp = await definitionStamp(api.getXML());
      ggb = await constructionFile(api);
    } catch { /* PNG stays available when the project cannot be verified. */ }
    channel.postMessage({ png, ggb, stamp, version: String(api.getVersion?.() ?? "") });
  } catch (error) {
    channel.postMessage({ error: error?.message || "GeoGebra không thể kết xuất hình này." });
  } finally {
    window.removeEventListener("pagehide", release);
    release();
    channel.close();
  }
}

if (parent !== window) window.addEventListener("message", receive);
