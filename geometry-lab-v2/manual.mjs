// Shared manual entry point. Never accept an old command list or executable payload.
import { parseSpec, compile, forApplet } from "./geometry.mjs";
import { requireThat } from "./contract.mjs";
import { validateRenderRequest } from "./commands.mjs";

export function prepareManual(raw, options = {}) {
  const spec = parseSpec(raw);
  const plan = compile(spec, options);
  // Check that the subset crossing the iframe boundary still describes exactly
  // the objects validated in the editor, without relying on any command text.
  const payload = forApplet(plan);
  const { commands } = validateRenderRequest({ plan: payload, scale: options.scale ?? 1 });
  requireThat(commands.every((command, i) =>
    command === plan.items[i].command), "COMMAND", "$", "Không xác minh được dữ liệu kết xuất.");
  return plan;
}

export function manualSummary(plan) {
  return {
    ok: true, version: 1, family: plan.family, mode: plan.mode,
    points: plan.points.length, checks: plan.verified, marks: plan.marks,
    warnings: plan.warnings.length, assumptions: plan.assumed.length,
    frame: [plan.view.w, plan.view.h],
  };
}
