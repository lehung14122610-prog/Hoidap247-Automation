// The renderer returns bytes, never code. Accept only the small, self-contained
// ZIP profile produced by GeoGebra Classic for GeoLab's own constructions.
import { requireThat } from "./contract.mjs";

function valid(ok, kind = "ggb") {
  requireThat(ok, "EXPORT", kind, "Tệp xuất thiếu dữ liệu hoặc không đúng định dạng.");
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function checkPngChunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8, image = false, count = 0;
  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos), type = view.getUint32(pos + 4);
    const end = pos + 8 + len;
    valid(++count <= 16384 && end + 4 <= bytes.length, "png");
    valid(crc32(bytes.subarray(pos + 4, end)) === view.getUint32(end), "png");
    if (pos === 8) valid(type === 0x49484452 && len === 13, "png"); // IHDR
    else valid(type !== 0x49484452, "png");
    if (type === 0x49444154 && len > 0) image = true; // IDAT
    if (type === 0x49454e44) { // IEND
      valid(image && len === 0 && end + 4 === bytes.length, "png");
      return;
    }
    pos = end + 4;
  }
  valid(false, "png");
}

const filenames = new Set([
  "geogebra.xml", "geogebra_defaults2d.xml", "geogebra_defaults3d.xml", "geogebra_javascript.js",
]);
const decoder = new TextDecoder("utf-8", { fatal: true });
const expandedLimit = 16 * 1024 * 1024;

export function archiveEntries(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = at => v.getUint16(at, true);
  const u32 = at => v.getUint32(at, true);
  const footer = bytes.length - 22;
  valid(footer >= 0 && u32(footer) === 0x06054b50 && u16(footer + 20) === 0);
  const count = u16(footer + 10), directory = u32(footer + 16);
  valid(u32(footer + 4) === 0 && u16(footer + 8) === count && count > 0 && count <= filenames.size);
  valid(directory + u32(footer + 12) === footer);
  let pos = directory, cursor = 0, total = 0;
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    valid(pos + 46 <= footer && u32(pos) === 0x02014b50);
    const flags = u16(pos + 8), method = u16(pos + 10), checksum = u32(pos + 16);
    const packed = u32(pos + 20), size = u32(pos + 24), length = u16(pos + 28);
    const local = u32(pos + 42);
    valid((flags & ~0x800) === 0 && (method === 8 || (method === 0 && size === packed)));
    valid(u16(pos + 30) === 0 && u16(pos + 32) === 0 && u16(pos + 34) === 0);
    valid(length <= 32 && pos + 46 + length <= footer && local === cursor);
    const name = String.fromCharCode(...bytes.subarray(pos + 46, pos + 46 + length));
    valid(filenames.has(name) && !entries.has(name) && (total += size) <= expandedLimit);
    valid(local + 30 + length + packed <= directory && u32(local) === 0x04034b50);
    valid(u16(local + 6) === flags && u16(local + 8) === method && u32(local + 14) === checksum &&
      u32(local + 18) === packed && u32(local + 22) === size &&
      u16(local + 26) === length && u16(local + 28) === 0);
    const start = local + 30 + length;
    valid(String.fromCharCode(...bytes.subarray(local + 30, start)) === name);
    cursor = start + packed;
    entries.set(name, { method, size, checksum, body: bytes.subarray(start, cursor) });
    pos += 46 + length;
  }
  valid(pos === footer && cursor === directory && entries.has("geogebra.xml"));
  return entries;
}

async function unpack({ method, size, checksum, body }) {
  let output = body;
  if (method === 8) {
    output = new Uint8Array(size);
    const reader = new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    let offset = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        valid(offset + value.length <= size);
        output.set(value, offset);
        offset += value.length;
      }
      valid(offset === size);
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
  valid(crc32(output) === checksum);
  return decoder.decode(output);
}

// A stale project may have exactly the same labels as the current drawing.
// The compiler writes Cartesian point literals. GeoGebra stores these as
// homogeneous (x, y, 1) or (x, y, z, 1) coordinates. Check hidden helpers too.
function checkPoints(xml, text, items) {
  const expected = new Map(items.filter(item => item.type === "point").map(item => [item.id, item.expected]));
  if (!expected.size) return;
  const seen = new Set();
  function verify(id, type, get) {
    const target = expected.get(id);
    if (!target) return;
    const space = target.length === 3;
    valid(type === (space ? "point3d" : "point"));
    const read = key => {
      const raw = get(key);
      valid(typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw)));
      return Number(raw);
    };
    valid(read(space ? "w" : "z") === 1);
    const error = target.map((n, i) => read("xyz"[i]) - n);
    valid(Math.hypot(...error) <= 1e-7);
    seen.add(id);
  }
  if (xml) {
    for (const node of xml.querySelectorAll("geogebra > construction > element[label]")) {
      const id = node.getAttribute("label");
      if (!expected.has(id)) continue;
      const coordinates = Array.from(node.children).filter(child => child.localName === "coords");
      valid(coordinates.length === 1);
      verify(id, node.getAttribute("type"), key => coordinates[0].getAttribute(key));
    }
  } else {
    // Node's test runtime has no DOMParser. Limit this fallback to the
    // canonical element/coords tags emitted by the reference applet.
    let id, type;
    for (const [tag, kind, attrs] of text.matchAll(/<(\/?element|coords)\b([^<>]*)>/g)) {
      const attr = name => new RegExp('\\s' + name + '="([^"]*)"').exec(attrs)?.[1];
      if (kind === "element") {
        id = attr("label");
        type = attr("type");
        if (tag.endsWith("/>")) id = null;
      } else if (kind === "/element") id = null;
      else if (id) verify(id, type, attr);
    }
  }
  valid(seen.size === expected.size);
}

// Compare the definitions in getXML() immediately before export with those
// in the resulting archive. A curve or radius can change without moving a
// single point. The two documents come from the same GeoGebra serializer.
// Keep XML and expressions inside the frame, send only this consistency
// check. It does not authenticate a compromised renderer or certify imports.
export async function definitionStamp(text) {
  valid(typeof text === "string" && text.length <= expandedLimit);
  const start = /<construction\b[^<>]*>/.exec(text);
  const end = text.indexOf("</construction>");
  valid(start && end > start.index + start[0].length);
  const body = text.slice(start.index + start[0].length, end);
  // Exclude volatile header, UI and view metadata. Include command operands,
  // outputs, object types and IDs as well as explicit function expressions.
  const tags = body.match(/<(?:expression|command|input|output|element)\b[^<>]*>/g);
  valid(tags?.length > 0);
  const data = new TextEncoder().encode(JSON.stringify(tags));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, x => x.toString(16).padStart(2, "0")).join("");
}

// Never insert XML in the editor DOM. GeoGebra emits an empty initialization
// stub by default. Scripted worksheets and arbitrary attached files are outside
// the scope of drawings created from this DSL.
export async function checkProject(bytes, items, stamp) {
  try {
    const entries = archiveEntries(bytes);
    for (const [name, entry] of entries) {
      const text = await unpack(entry);
      if (name === "geogebra_javascript.js") {
        valid(text.trim() === "" || /^\s*function\s+ggbOnInit\s*\(\s*\)\s*\{\s*\}\s*$/.test(text));
        continue;
      }
      valid(!/<!DOCTYPE|<!ENTITY|<([\w.-]+:)?(javascript|ggbscript|script)\b/i.test(text));
      valid(/<geogebra\b/.test(text) && /<\/geogebra>\s*$/.test(text));
      let xml;
      if (typeof DOMParser !== "undefined") {
        xml = new DOMParser().parseFromString(text, "application/xml");
        valid(xml.documentElement.localName === "geogebra" && !xml.querySelector("parsererror"));
      }
      if (name === "geogebra.xml") {
        valid(/<construction\b/.test(text));
        const labels = xml
          ? new Set(Array.from(xml.querySelectorAll("geogebra > construction > element[label]"), e => e.getAttribute("label")))
          : new Set(Array.from(text.matchAll(/<element\b[^>]*\blabel="([^"]+)"/g), m => m[1]));
        valid(labels.size > 0 && items.every(item => labels.has(item.id)));
        checkPoints(xml, text, items);
        if (stamp !== undefined) {
          valid(typeof stamp === "string" && /^[a-f0-9]{64}$/.test(stamp));
          valid(stamp === await definitionStamp(text));
        }
      }
    }
  } catch {
    valid(false);
  }
}
