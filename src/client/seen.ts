/**
 * Does the local eye make a soldier out (client/visibility.ts)? Itself and its friends always; anyone else by the
 * sight rule — the dark's and the veil's tests in it. What an effect that belongs to a body asks before it draws.
 */
import { eyeHeight } from "../sim/stance";
import type { Soldier } from "../sim/state";
import { friendly } from "../sim/teams/teams";
import type { ClientContext } from "./system";

export function seenByLocal(ctx: Pick<ClientContext, "sim" | "localId" | "visibility">, s: Readonly<Soldier>): boolean {
  if (s.id === ctx.localId) return true;
  const me = ctx.sim.soldier(ctx.localId);
  return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}
