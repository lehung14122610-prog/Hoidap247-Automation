// Preserve the same 40,000-character contract when opening, editing and saving.
import { DiagramError, MAX_LENGTH, parseSpec, requireThat, unwrapSpec } from "./contract.mjs";
export { parseSpec };

export function decodeDocument(bytes) {
  requireThat(bytes instanceof Uint8Array && bytes.byteLength <= 4 * MAX_LENGTH,
    "SIZE", "$", "Tệp quá lớn. Chỉ nhận tối đa 40.000 ký tự.");
  let raw;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new DiagramError("ENCODING", "$", "Tệp không phải văn bản UTF-8 hợp lệ."); }
  parseSpec(raw);
  return raw;
}

export function prepareDocument(raw, format = spec => JSON.stringify(spec, null, 2) + "\n") {
  const spec = parseSpec(raw);
  const pretty = format(spec);
  if (pretty.length <= MAX_LENGTH) return pretty;
  const compact = JSON.stringify(spec);
  // Rewriting numbers in decimal notation can itself expand scientific notation.
  return compact.length <= MAX_LENGTH ? compact : unwrapSpec(raw);
}
