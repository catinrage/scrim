import type { SimContext, SimRead } from "../context";
import { control } from "./control";
/** Client views have no hooks. Re-entrant visibility queries use the base result to prevent recursive sees(). */
const asking = new WeakSet<object>();
export function visible(ctx: SimRead, viewerId: number, targetId: number, value: boolean): boolean {
  const sim = ctx as SimContext;
  if (!sim.hooks?.visibilityCheck.size || asking.has(ctx)) return value;
  asking.add(ctx);
  try { return control(sim, "visibilityCheck", { viewerId, targetId, visible: value })?.visible ?? false; }
  finally { asking.delete(ctx); }
}
