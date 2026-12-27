// Development entry point. Only the original non-commercial applet smoke
// fixtures use this module. The packaged kit starts in local draft mode.
import { pathToFileURL } from "node:url";
import { createLocalServers as make, start as listen } from "./local-servers.mjs";
export { editorFiles } from "./local-servers.mjs";

export const createLocalServers = (port = 4173) => make(port, "geogebra-test");
export const start = (port = 4173) => listen(port, "geogebra-test");

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length > 3) throw Error("Chỉ nhập một cổng cục bộ.");
    const { editorOrigin } = await start(Number(process.argv[2] ?? 4173));
    console.log("Mở " + editorOrigin + "/ để vẽ hình. Dừng bằng Ctrl+C.");
  } catch (error) {
    console.error(error.code === "EADDRINUSE"
      ? "Một trong hai cổng đang bận. Chọn cặp khác, ví dụ node serve.mjs 5173." : error.message);
    process.exitCode = 1;
  }
}
