import type { SimContext } from "../context";
import type { SimRules } from "../state";
import { cleanRules } from "../rules-check";
import { control } from "./control";
export function ruleChanges(ctx: SimContext, rules: Partial<SimRules>): Partial<SimRules> {
  if (!ctx.hooks.ruleChange.size) return rules;
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(rules)) {
    const p = control(ctx, "ruleChange", { name, value: JSON.stringify(value) });
    if (!p) continue;
    try { Object.assign(out, cleanRules({ [name]: JSON.parse(p.value) })); } catch { /* Invalid replacements leave the rule unchanged. */ }
  }
  return out as Partial<SimRules>;
}
