/**
 * A round's reset (docs/plan defect A5; docs/plan/architecture.md §5.9
 * "Round-scoped cleanup"): what a mode that plays in rounds — or begins a new
 * match — does to the world, and to whoever is still standing, before it puts
 * everyone back at their spawns.
 *
 * - `clearRound`: everything in the world whose kind says it is
 *   `roundScoped` (sim/world/entity.ts) goes — what was thrown, the smoke and
 *   the fire, weapons lying loose, mines, portals, what was built —, each by
 *   its kind's own way out (`EntityKindDef.clear`: an area ends as areas end,
 *   a rack's gun stays) or, with none, taken out of the world ("round"). What
 *   is not — the map's racks, doors, switches, vehicles, a safe — stays as it
 *   is. Never by a list of ids: a new kind says which it is as it is made.
 * - `standDown`: a living soldier lets go of everything it is in the middle
 *   of — its seat, a channel, a reload, its scope, a burst, a pin pulled, the
 *   plan it held up, the deck it stood on — so that it can be put elsewhere
 *   whole. (A death does the same for the dead: sim/death.ts.)
 *
 * Called from a mode's tick (the mode's phase: the tiles of what went are
 * the map's again as the tick ends — sim/damage/owned-tiles.ts).
 */
import type { SimContext } from "./context";
import { cancelChannel } from "./items/channel";
import { wieldedDef } from "./items/inventory";
import { cancelReload } from "./items/reload";
import { releaseTrigger } from "./items/trigger";
import { ownHands } from "./items/wielder";
import { setScope } from "./loadout";
import { leaveSeat } from "./seats/seats";
import type { Soldier } from "./state";
import { gone } from "./world/entity";
import { kindOf } from "./world/kinds";

/** Everything round-scoped leaves the world (see the header). How many things went. */
export function clearRound(ctx: SimContext): number {
  let n = 0;
  // (A copy: what goes is taken out of the list — at once, outside a tick.)
  for (const e of [...ctx.state.entities]) {
    if (gone(e)) continue;
    const kind = kindOf(e);
    if (!kind.roundScoped) continue;
    if (kind.clear) kind.clear(ctx, e);
    else ctx.world.remove(e, "round");
    if (gone(e)) n++;
  }
  return n;
}

/** Soldier `s`, alive, lets go of whatever it is in the middle of (see the header): it can be put anywhere, whole. */
export function standDown(ctx: SimContext, s: Soldier): void {
  if (!s.alive) return;
  // Out of what it mans (a gun's nest, a vehicle, a drone's controls): its own item is back in its hand.
  leaveSeat(ctx, s, "gone");
  cancelChannel(ctx, s);
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), wieldedDef(s));
  // A pin pulled goes back in; the swing or the throw under way is over.
  s.grenadeHold = 0;
  s.actionTimer = 0;
  s.triggerArmed = false;
  // The plan it held up and the line it was staking out (a builder's kit), the deck it stood on.
  s.plan = null;
  s.planFrom = null;
  s.perch = -1;
  s.lift = 0;
  s.hidden = false;
}
