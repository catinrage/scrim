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
 *   is not — the map's racks, doors, switches, vehicles, a safe — stays (and
 *   is put back as the match began: sim/round-restore.ts). Never by a list of
 *   ids: a new kind says which it is as it is made.
 * - `standDown`: a living soldier lets go of everything it is in the middle
 *   of — its seat, a channel, a reload, its scope, a burst, a pin pulled, the
 *   plan it held up, the deck it stood on — so that it can be put elsewhere
 *   whole. (A death does the same for the dead: sim/death.ts.)
 * - `resetForRound`: the whole of it, the one way a mode begins a round (a
 *   new round of Strike, a deathmatch's next match), so that every mode that
 *   plays in rounds gets all of it — everyone stands down, what is
 *   round-scoped goes, the map is put back as its match began
 *   (sim/round-restore.ts), the mode puts each soldier where it wants it,
 *   and `roundReset` says it is done: a client forgets the round's marks.
 *
 * Called from a mode's tick (the mode's phase).
 */
import type { SimContext } from "./context";
import { cancelChannel } from "./items/channel";
import { wieldedDef } from "./items/inventory";
import { cancelReload } from "./items/reload";
import { releaseTrigger } from "./items/trigger";
import { ownHands } from "./items/wielder";
import { setScope } from "./loadout";
import { restoreMap } from "./round-restore";
import { leaveSeat } from "./seats/seats";
import { SINCE_SHOT_CAP, type Soldier } from "./state";
import { dismissSummons } from "./summons/summon";
import { gone } from "./world/entity";
import { kindOf } from "./world/kind-registry";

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
  s.sinceShot = SINCE_SHOT_CAP;
  s.fireCooldown = 0;
  s.drawTimer = 0;
  s.lastHit = null;
  s.noticedBy = [];
  s.veil = 0;
  s.stealth = 0;
  s.cloak = 0;
  delete s.trail;
  // The plan it held up and the line it was staking out (a builder's kit), the deck it stood on.
  s.plan = null;
  s.planFrom = null;
  s.perch = -1;
  s.lift = 0;
  s.hidden = false;
}

/**
 * The world reset for a round (see the header), in this order: everyone alive lets go of what it is in the middle of
 * (a charge let go of now flies into the clear below), what is round-scoped goes, the summons go, what the teams knew
 * of each other and their pings are forgotten, the map is put back as its match began; then `putBack` puts each
 * soldier where the mode wants it, its own way (a `spawn` each) — and the body it left lies there no more —, and the
 * `roundReset` event ends it.
 */
export function resetForRound(ctx: SimContext, putBack: (s: Soldier) => void): void {
  for (const s of ctx.state.soldiers) standDown(ctx, s);
  const cleared = clearRound(ctx);
  // The summons go: a new round brings the players back, nobody else (sim/summons/summon.ts).
  dismissSummons(ctx);
  ctx.state.sightings = [];
  ctx.state.pings = [];
  const restored = restoreMap(ctx);
  for (const s of ctx.state.soldiers) {
    putBack(s);
    // A return to a spawn is a jump: the world's hash follows at once (sim/world/world.ts).
    ctx.world.touch(s);
    // Its body of the round before lies nowhere now (sim/summons/remains.ts): nothing raises it, nobody is told of it.
    if (s.alive) s.fell = null;
  }
  ctx.emit("roundReset", { mode: ctx.state.mode.id, cleared, restored });
}
