import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { catalog } from "../catalog.mjs";
import { sampleSchema } from "../prompt-schema.mjs";
import { compile, parseSpec, schema } from "../geometry.mjs";
import { formatSpec } from "../examples.mjs";

const load = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const files = Object.values(catalog).flatMap(entry => [entry.full, entry.mini]);
for (const name of ["SYSTEM_PROMPT.md", ...files]) test("Hợp đồng prompt • " + name, () => {
  const text = load(name);
  assert.ok(text.includes('"question"') && text.includes('"unsupported"'));
  for (const line of text.split("\n").filter(s => s.startsWith("{"))) {
    const spec = parseSpec(line);
    if (spec.question) assert.throws(() => compile(spec), { code: "CLARIFY" });
    else if (spec.unsupported) assert.throws(() => compile(spec), { code: "UNSUPPORTED" });
    else assert.ok(compile(spec).items.length);
  }
});

test("Mỗi mẫu có schema nhỏ độc lập khớp nhóm và chỉ cho phép kiểu sẵn có", () => {
  const before = JSON.stringify(schema);
  for (const { samples } of Object.values(catalog)) for (const { spec } of samples) {
    assert.deepEqual(parseSpec(formatSpec(spec)), spec);
    const compact = sampleSchema(spec);
    const root = compact.oneOf[0].properties;
    assert.equal(root.family.const, spec.family ?? "geometry");
    assert.equal(root.template?.properties.kind.const, spec.template?.kind);
    if (spec.objects?.length) {
      const choices = root.objects.items.oneOf ?? [root.objects.items];
      const kinds = new Set(choices.map(rule => rule.properties.type.const));
      assert.deepEqual(kinds, new Set(spec.objects.map(item => item.type)));
    }
    const serialized = JSON.stringify(compact);
    assert.ok(serialized.length < before.length / 3);
    for (const [, key] of serialized.matchAll(/"#\/\$defs\/(\w+)"/g)) {
      assert.ok(Object.hasOwn(compact.$defs, key), "Missing " + key);
    }
    compact.oneOf[1].required.length = 0;
    if (compact.$defs.name) compact.$defs.name.pattern = ".*";
  }
  assert.equal(JSON.stringify(schema), before);
});

test("Chế độ ngoài phạm vi không được trộn với hình hoặc câu hỏi", () => {
  const s = { version: 1, unsupported: "Chưa vẽ được mặt xuyến." };
  assert.throws(() => compile(parseSpec(JSON.stringify(s))), { code: "UNSUPPORTED" });
  for (const mix of [{ question: "?" }, { unsupported: "" }, { unsupported: " " },
    { unsupported: "x".repeat(321) }, { objects: [] }, { template: { kind: "triangle" } }]) {
    assert.throws(() => compile({ ...s, ...mix }), { code: "SCHEMA" });
  }
});

test("Ví dụ JSON trong tài liệu dựng được qua giao diện công khai", () => {
  const examples = [...load("README.md").matchAll(/\x60\x60\x60json\n([\s\S]*?)\n\x60\x60\x60/g)];
  assert.ok(examples.length >= 3);
  for (const [, data] of examples) assert.ok(compile(parseSpec(data)).items.length > 0);
});
