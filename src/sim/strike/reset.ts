/**
 * A new round (docs/plan M6): the world is reset for it (sim/round-reset.ts
 * `resetForRound`: everything round-scoped — the thrown, the smoke and the
 * fire, the weapons lying about — goes, the map's doors, lamps and vehicles
 * are as the match began, the clients forget the round's marks), and everyone
 * is back at its side's spawns, alive and whole.
 *
 * - **A survivor** keeps what it carries — its guns with every round back in
 *   them, the grenades it did not throw —, its armour as the round left it,
 *   and its helmet.
 * - **Whoever died** — and everyone, when the sides have just swapped
 *   (`fresh`) — gets its side's kit (content/strike.ts STRIKE_KITS: a pistol
 *   and a knife) and no armour.
 * - Nobody holds a purchase of the round before; the bots think afresh; what
 *   each team knew of the other is forgotten.
 * - While the freeze lasts everyone stands by (`standBy`: the `standby`
 *   status — no step, no shot, hands free to buy and to ready).
 *
 * Emits a `spawn` for every soldier, as every return to a spawn does.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { applyStatus, endStatus } from "../damage/status";
import { restartHistory } from "../history";
import { bestItem, itemOf, NO_ITEM, onBelt } from "../items/inventory";
import { resetLoadout, restHands } from "../loadout";
import { resetForRound } from "../round-reset";
import { placeAtSpawn } from "../soldiers";
import { guardAtSpawn } from "../spawn-guard";
import { askSpawned } from "../hooks/life";
import { createBotBrain, type Soldier } from "../state";
import { loadoutFor, spawnFor } from "../teams/modes";
import { TICK_DT } from "../types";
import { STRIKE_PHASE, type StrikeState } from "./types";

/** The status everyone bears through a round's freeze (content/statuses.ts). */
export const STANDBY = "standby";

/**
 * Soldier `s` stands by until the freeze ends (nothing outside one, or with no time left of it). The status runs out
 * by itself on the tick the round goes live — one tick after its hold does (sim/damage/status-phase.ts) —, so a
 * client that predicts its own soldier lets it go on the very tick the server does.
 */
export function standBy(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier): void {
  if (st.phase !== STRIKE_PHASE.Freeze || !s.alive) return;
  const hold = st.phaseEnds - ctx.state.time - TICK_DT;
  if (hold > 0) applyStatus(ctx, s, STANDBY, 1, { source: "world", by: -1, hold });
}

/** The freeze is over: whoever still stands by is let go. */
export function standUp(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) endStatus(ctx, s, STANDBY, "faded");
}

/** What a survivor carries into the next round: every gun full again, what was used up gone, nothing hot or spinning. */
function rearm(ctx: SimContext, s: Soldier): void {
  s.items = s.items.filter((it) => !(onBelt(it.def) && it.count <= 0));
  for (const it of s.items) {
    const ammo = ITEMS.get(it.def).ammo;
    if (ammo) {
      it.mag = Math.max(it.mag, ammo.magazine);
      it.reserve = Math.max(it.reserve, ammo.reserve);
    }
    it.heat = 0;
    it.spin = 0;
    it.locked = false;
  }
  if (!itemOf(s, s.hand)) s.hand = bestItem(s, ctx.state.rules)?.uid ?? NO_ITEM;
  if (!itemOf(s, s.lastHand)) s.lastHand = s.hand;
}

/** Everyone back at its side's spawns for the round that begins, on a world reset for it (see the header). `fresh`: nobody keeps anything. */
export function resetRound(ctx: SimContext, st: Readonly<StrikeState>, fresh: boolean): void {
  resetForRound(ctx, (s) => {
    const survivor = s.alive && !fresh;
    const armour = s.armour;
    const helmet = s.helmet;
    const spot = spawnFor(ctx, s, false);
    if (!spot) return;
    s.spawnIndex = spot.index;
    placeAtSpawn(s, spot.spawn, false);
    // A new start has no past to go back along (sim/history.ts).
    if (s.history) restartHistory(s.history);
    guardAtSpawn(ctx, s);
    if (survivor) {
      s.armour = armour;
      s.helmet = helmet;
      rearm(ctx, s);
      restHands(s);
    } else resetLoadout(ctx.state, s, loadoutFor(ctx, s));
    s.bought = [];
    if (s.bot) Object.assign(s.bot, createBotBrain());
    askSpawned(ctx, ctx.hooks.spawn, s, "round");
    ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
    standBy(ctx, st, s);
  });
}
