/**
 * Does the local eye make a soldier out (client/visibility.ts)? Itself always; anyone else — friend or foe: the world
 * under the fog of war shows what the player's own eyes see, and a friend is known on the radar — by the sight rule,
 * the dark's and the veil's tests in it. What a body, and an effect that belongs to one, asks before it draws.
 */
import { eyeHeight } from "../sim/stance";
import type { ClientContext } from "./system";
import type { KnownSoldier } from "../sim/known";

export function seenByLocal(ctx: Pick<ClientContext, "localId" | "visibility">, s: Readonly<KnownSoldier>): boolean {
  return s.id === ctx.localId || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}
