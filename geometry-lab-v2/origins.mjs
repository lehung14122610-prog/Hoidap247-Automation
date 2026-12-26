// Only the packaged editor and its separate manual test build can use the
// default renderer. Custom web ports stay paired with their local editor.
export const protocol = "geolab-render-v1";
export const packageOrigins = Object.freeze([
  "chrome-extension://jgljbhknailihdkogggcakbagbnbhhfg",
  "chrome-extension://kkopfjhnjgohcbchcpkkkodaihkaojpp",
]);

export function allowedEditors(port) {
  if (!Number.isInteger(port) || port < 1025 || port > 65535) return [];
  const web = "http://127.0.0.1:" + (port - 1);
  return port === 4174 ? [web, ...packageOrigins] : [web];
}

export function rendererOrigin(location) {
  const port = location.protocol === "chrome-extension:" ? 4174 : Number(location.port) + 1;
  if (!allowedEditors(port).includes(location.origin)) {
    throw new Error("Nguồn trình biên tập không hợp lệ. Hãy mở bản GeoLab cục bộ.");
  }
  return "http://127.0.0.1:" + port;
}

export function acceptsHello(event, caller, port) {
  return Boolean(caller && event.source === caller && allowedEditors(port).includes(event.origin) &&
    event.ports?.length === 1 && event.data?.hello === protocol && Object.keys(event.data).length === 1);
}
