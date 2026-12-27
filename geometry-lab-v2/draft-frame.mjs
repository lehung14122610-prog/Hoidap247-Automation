// No CDN, editor source, plan or credential is needed to explain draft mode.
import { acceptsHello, protocol } from "./origins.mjs";

function receive(event) {
  if (!acceptsHello(event, parent, Number(location.port))) return;
  window.removeEventListener("message", receive);
  const [channel] = event.ports;
  channel.postMessage({ ready: protocol, mode: "draft" });
  channel.close();
}
if (parent !== window) window.addEventListener("message", receive);
