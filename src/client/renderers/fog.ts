/**
 * The fog of war for the world's entities (the rule the effects keep for
 * theirs, effects-core.ts FxEnv.hidden): an enemy's thing the local eye
 * cannot see at its height is not drawn; the player's own team's, and what
 * belongs to nobody (team -1: a dummy, a weapon on the floor), always are —
 * the GPU's fog still dims them where the eye does not reach.
 */
import type { ClientContext } from "../system";

/** Is a thing of `team` at (x, y), `z` up, drawn for the local player? */
export function seenByEye(ctx: ClientContext, team: number, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled || team < 0) return true;
  const me = ctx.sim.soldier(ctx.localId);
  if (!me || me.team === team) return true;
  return vis.canSee(x, y, z);
}
