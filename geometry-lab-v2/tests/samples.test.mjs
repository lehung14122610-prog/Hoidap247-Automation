import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseSpec, compile } from "../geometry.mjs";
import { catalog } from "../catalog.mjs";
import { decodeFile } from "../export.mjs";

for (const [group, index, name, size] of [
  ["basic", 1, "duong-cao", [1800, 1200]],
  ["advanced", 1, "tiep-tuyen", [1800, 1200]],
  ["graph", 10, "mien-to", [900, 600]],
  ["graph", 19, "mien-nghiem", [1800, 1200]],
  ["space", 10, "thiet-dien", [900, 600]],
  ["space", 22, "elip-cat-non", [900, 600]],
  ["advanced", 17, "ghi-do-dai", [1440,1440]],
  ["graph", 22, "hoa-thi", [900,600]],
  ["graph", 23, "ham-tung-doan", [1440,1440]],
  ["space", 25, "chop-cut", [1800,1200]],
]) test("Tệp đã xuất • " + name, () => {
  const read = ext => readFileSync(new URL("../samples/" + name + "." + ext, import.meta.url));
  const spec = parseSpec(read("json").toString("utf8"));
  assert.deepEqual(spec, catalog[group].samples[index - 1].spec);
  assert.ok(compile(spec).items.length > 0);
  for (const ext of ["png", "ggb"]) {
    const raw = read(ext);
    assert.equal(decodeFile(raw.toString("base64"), ext, size).length, raw.length);
  }
});
