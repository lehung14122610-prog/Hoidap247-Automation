// Shared reference resolver for all families. Each operation is expanded once.
import { requireThat } from "./contract.mjs";

export function resolveObjects(base, spec, build) {
  const ops = [...base.ops, ...(spec.objects ?? [])];
  requireThat(ops.length <= 100, "COUNT", "$.objects", "Tối đa 100 đối tượng kể cả mẫu.");
  const definitions = new Map(), by = new Map(), pending = new Set();
  for (const [i, op] of ops.entries()) {
    const path = i < base.ops.length ? "$.template" : "$.objects[" + (i - base.ops.length) + "]";
    requireThat(!definitions.has(op.id), "DUPLICATE_ID", path, "Trùng tên " + op.id + ".");
    definitions.set(op.id, { op, path });
  }
  function visit(id, from) {
    if (by.has(id)) return;
    requireThat(definitions.has(id), "MISSING_REF", from, "Thiếu tham chiếu " + id + ".");
    requireThat(!pending.has(id), "CYCLE", from, "Tham chiếu vòng qua " + id + ".");
    const { op, path } = definitions.get(id);
    pending.add(id);
    for (const key of op.args ?? []) visit(key, path);
    if (op.except) visit(op.except, path);
    by.set(id, build(op, by, path));
    pending.delete(id);
  }
  for (const id of definitions.keys()) visit(id, "$.objects");
  return by;
}
