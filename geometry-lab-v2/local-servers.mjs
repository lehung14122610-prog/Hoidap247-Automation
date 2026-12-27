// Loopback workers shared by the development server and the separate internal kit.
// Importing the module never opens a socket. Only the launcher chooses a mode.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { allowedEditors } from "./origins.mjs";

const host = "127.0.0.1";
export const editorFiles = Object.freeze([
  "index.html", "origins.mjs",
  "style.css", "app.mjs", "document.mjs", "manual.mjs", "draft.mjs", "examples.mjs", "geometry.mjs",
  "commands.mjs", "file-checks.mjs", "contract.mjs", "construction.mjs", "layout.mjs", "export.mjs", "euclid.mjs", "plane.mjs",
  "dependencies.mjs", "space-templates.mjs", "space-math.mjs", "space-model.mjs", "space-layout.mjs",
  "space-examples.mjs", "SPACE_PROMPT.md", "SPACE_MINI.md",
  "graph.mjs", "region.mjs", "conic.mjs", "analysis.mjs", "expression.mjs", "graph-examples.mjs", "GRAPH_PROMPT.md", "GRAPH_MINI.md",
  "catalog.mjs", "prompt-schema.mjs", "BASIC_PROMPT.md", "plane-examples.mjs", "PLANE_PROMPT.md", "PLANE_MINI.md", "ROUTER.md", "COVERAGE.md",
  "schema.json", "SYSTEM_PROMPT.md", "MINI_PROMPT.md", "README.md",
]);
export const appletFiles = Object.freeze(["applet.html", "applet.mjs", "origins.mjs", "commands.mjs", "contract.mjs", "export.mjs", "file-checks.mjs", "expression.mjs"]);
const draftFiles = Object.freeze(["applet.html", "draft-frame.mjs", "origins.mjs"]);
const draftFrame = '<!doctype html><html lang="vi"><head><meta charset="utf-8">' +
  '<title>GeoLab · Nháp cục bộ</title><script type="module" src="./draft-frame.mjs"></script></head><body></body></html>';
const types = {
  mjs: "text/javascript", html: "text/html", css: "text/css", json: "application/json", md: "text/plain",
};

export function createLocalServers(port = 4173, mode = "draft") {
  if (process.env.NODE_ENV === "production" || !["draft", "geogebra-test"].includes(mode)) {
    throw Error("Bản nội bộ không hỗ trợ phát hành thương mại.");
  }
  const offline = mode === "draft";
  if (!Number.isInteger(port) || port < 1024 || port > 65534) throw Error("Chọn cổng 1024–65534.");
  const editorOrigin = "http://" + host + ":" + port;
  const frameOrigin = "http://" + host + ":" + (port + 1);
  const common = "default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; ";
  const editorPolicy = common + "script-src 'self'; style-src 'self'; img-src 'self' blob: data:; " +
    "connect-src 'self'; frame-ancestors 'none'; frame-src " + frameOrigin;
  // GeoGebra's compiled web runtime injects scripts and styles into its own document.
  // This separate origin gets no access to the editor DOM or its raw input.
  const cdn = "https://www.geogebra.org/apps/";
  const frameRoot = common + "frame-ancestors " + allowedEditors(port + 1).join(" ") + "; ";
  const framePolicy = offline ? frameRoot + "script-src 'self'; connect-src 'none';" : frameRoot +
    "script-src 'self' 'unsafe-inline' " + cdn + "; " +
    "style-src 'self' 'unsafe-inline' " + cdn + "; " +
    "connect-src " + cdn + "; img-src 'self' data: blob: " + cdn + "; " +
    "font-src data: " + cdn + "; worker-src 'self' blob:; frame-src 'self' blob:;";

  function server(number, files, policy) {
    return http.createServer(async (req, res) => {
      const name = req.url === "/" ? files[0] : req.url.slice(1);
      res.setHeader("Content-Security-Policy", policy);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
      if (req.headers.host !== host + ":" + number || !["GET", "HEAD"].includes(req.method) ||
          !files.includes(name)) {
        res.writeHead(404).end();
        return;
      }
      try {
        let bytes = files === draftFiles && name === "applet.html"
          ? draftFrame : await readFile(new URL(name, import.meta.url));
        if (files === editorFiles && name === "index.html" && bytes.includes('data-geolab-kit="test"')) {
          const note = offline
            ? "Nháp ngoại tuyến · Lưu và mở JSON. Xuất PNG và GGB đang tắt."
            : "Thử nghiệm có mạng · Chỉ bấm Dựng nếu được phép tải GeoGebra. Không dùng dữ liệu nhạy cảm.";
          bytes = bytes.toString("utf8").replace("Chế độ thử nội bộ.", note);
        }
        res.writeHead(200, { "Content-Type": types[name.split(".").pop()] + "; charset=utf-8" });
        res.end(req.method === "HEAD" ? undefined : bytes);
      } catch {
        res.writeHead(500).end("Thiếu tệp trong thư mục Geometry Lab.");
      }
    });
  }
  return {
    editorOrigin, frameOrigin,
    editor: server(port, editorFiles, editorPolicy),
    renderer: server(port + 1, offline ? draftFiles : appletFiles, framePolicy),
  };
}

export async function start(port = 4173, mode = "draft") {
  const { editorOrigin, frameOrigin, editor, renderer } = createLocalServers(port, mode);
  const both = [editor, renderer];
  function close() {
    for (const s of both) {
      s.close();
      s.closeAllConnections();
    }
  }
  try {
    for (const [i, s] of both.entries()) {
      await new Promise((resolve, reject) => {
        s.once("error", reject);
        s.listen(port + i, host, resolve);
      });
    }
  } catch (error) {
    close();
    throw error;
  }
  return { editorOrigin, frameOrigin, close };
}
