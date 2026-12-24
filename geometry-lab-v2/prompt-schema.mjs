// Project the same draft-2020-12 schema used by the compiler onto one
// bundled example. The export never reads the user's editor or prompt.
import { schema, validate, requireThat } from "./contract.mjs";

function variants(rule) {
  if (rule.$ref) return variants(schema.$defs[rule.$ref.slice(8)]);
  return rule.oneOf ? rule.oneOf.flatMap(variants) : [rule];
}

export function sampleSchema(sample) {
  validate(sample);
  const family = sample.family ?? "geometry";
  const template = !!sample.template;
  const source = schema.oneOf.find(rule => rule.properties.family?.const === family &&
    rule.required.includes("template") === template);
  requireThat(source && !sample.question && !sample.unsupported, "SCHEMA", "", "Cần một mẫu dựng hình.");
  const root = structuredClone(source);
  const fields = root.properties;
  if (template) fields.template = variants(fields.template).find(r => r.properties.kind.const === sample.template.kind);
  for (const key of ["objects", "assertions", "marks"]) {
    if (!sample[key]?.length) {
      if (sample[key]) fields[key] = { type: "array", maxItems: 0 };
      else delete fields[key];
      continue;
    }
    const used = new Set(sample[key].map(item => item.type));
    const options = variants(fields[key].items).filter(v => used.has(v.properties.type.const));
    requireThat(options.length, "SCHEMA", key, "Không có loại phù hợp cho mẫu.");
    fields[key].items = options.length === 1 ? options[0] : { oneOf: options };
  }
  const oneOf = [root, ...schema.oneOf.filter(r => r.properties.question || r.properties.unsupported)];
  const defs = {};
  function include(node) {
    if (!node || typeof node !== "object") return;
    if (node.$ref) {
      const key = node.$ref.slice(8);
      if (Object.hasOwn(defs, key)) return;
      defs[key] = schema.$defs[key];
      include(defs[key]);
    } else Object.values(node).forEach(include);
  }
  include(oneOf);
  return structuredClone({ $schema: schema.$schema, title: "GeoLab · " + family, $defs: defs, oneOf });
}
