/**
 * WORKS "shelter" (sim/build/types.ts `ShelterWork`): a place to mend — the Med Tent's. Every tick, each living
 * friend of its side standing inside its box:
 *
 * - mends at the work's `heal` hit points a second: the `mending` status (a medkit's heal over time,
 *   sim/damage/status-phase.ts) dosed up to that rate and held while it stays — a moment after it steps out, it
 *   stops. A stronger dose it already carries (a medkit's) runs its own time first.
 * - loses what its `cleanse` tags end ("bandage": bleeding stops).
 *
 * Its roof is its geometry's (`ObjectGeometry.roof`: sim/build/tiles.ts), not this mechanic's.
 */
import type { SimContext } from "../context";
import { applyStatus, cleanse, statusOf } from "../damage/status";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { LAYER } from "../world/entity";
import { inBox, reachOf } from "./geometry";
import type { BuildingDef, BuildingEntity, ShelterWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

/** The status a shelter's care is: its amount is hit points a second (content/statuses.ts). */
const MENDING = "mending";
/** How long a dose holds once its bearer has stepped out (s): the shelter keeps it up tick by tick meanwhile. */
export const CARE_HOLD = 0.4;

const near: number[] = [];

export const SHELTER: WorkBehaviour<ShelterWork, WorkState> = {
  kind: "shelter",
  step(ctx, e, def, work, _st, powered) {
    if (!powered) return;
    const side = { id: e.owner, team: e.team };
    for (const id of ctx.world.near(e.x, e.y, reachOf(def), LAYER.Body, near)) {
      const s = ctx.world.soldier(id);
      if (!s || !s.alive || !friendly(ctx.state, side, s) || !inBox(def, e, s.x, s.y)) continue;
      tend(ctx, e, def, work, s);
    }
  },
};

/** One tick of care for soldier `s` inside shelter `e`. */
function tend(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: ShelterWork, s: Soldier): void {
  for (const tag of work.cleanse) cleanse(ctx, s, tag);
  const inst = statusOf(s, MENDING);
  // None yet, or less than its rate: dosed up to it (doses add). As much already: its own, kept up while it stays.
  if (!inst || inst.amount < work.heal) {
    applyStatus(ctx, s, MENDING, work.heal - (inst?.amount ?? 0), { source: def.id, by: e.owner, hold: CARE_HOLD });
    return;
  }
  if (inst.hold >= CARE_HOLD) return;
  // A stronger dose that has run its time (a medkit's): from here on the shelter's rate, in its name.
  inst.amount = work.heal;
  inst.hold = CARE_HOLD;
  inst.source = def.id;
  inst.by = e.owner;
}
