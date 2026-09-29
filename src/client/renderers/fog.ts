/**
 * The fog of war for the world's entities (the rule the effects keep for
 * theirs, effects-core.ts FxEnv.hidden): a thing the local eye cannot see at
 * its height is not drawn unless it is the local player's own or a friend's
 * (itself, its team, its allies: sim/teams/teams.ts `friendly`); what belongs
 * to no team (a dummy, a weapon on the floor) always is — the GPU's fog still
 * dims it where the eye does not reach.
 */
import { friendly } from "../../sim/teams/teams";
import type { ClientContext } from "../system";

const side = { id: -1, team: -1 };

/** Is a thing of soldier `owner` and `team` at (x, y), `z` up, drawn for the local player? */
export function seenByEye(ctx: ClientContext, owner: number, team: number, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled || team < 0) return true;
  const me = ctx.sim.soldier(ctx.localId);
  side.id = owner;
  side.team = team;
  if (!me || friendly(ctx.sim.state, me, side)) return true;
  return vis.canSee(x, y, z);
}
