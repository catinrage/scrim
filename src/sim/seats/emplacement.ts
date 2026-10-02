/**
 * The `emplacement` entity kind (docs/design/foundation.md §3.8; docs/tracks/emplacements.md): an MG nest or a mortar
 * pit where the map placed one (`SPAWNERS` "mg" and "mortar", sim/placements.ts), configured by its definition
 * (EMPLACEMENTS, content/emplacements.ts: its seats and mounts). The sandbags round it are the map's tiles — low
 * cover under the one line rule —; the entity is the gun and its crew.
 *
 * - E near it mans it (the first empty seat; its kind's InteractDef: within the definition's reach, a clear floor line
 *   to its centre, hands free); E again, death or leaving the game gets the soldier out (sim/seats/seats.ts).
 * - It steps in the control phase, after the soldiers: a seat whose soldier is gone empties; each mount's cycle runs
 *   out when nobody works it; and a mount not being fired — none this tick, its cycle over — cools, manned or not
 *   (sim/items/heat.ts: an overheated gun frees itself as it cools).
 * - It faces where the map turned it (`angle`: the centre of its mounts' arcs); what it belongs to is its placement's
 *   team (the bots man their own side's first), but anyone may man it.
 * - Soldiers walk round its footprint (the tripod, the tube: sim/soldier-step.ts `bodiesNear`); bullets pass it by (its gun is no body).
 */
import * as smath from "../../core/smath";
import { EMPLACEMENTS, ITEMS } from "../content";
import type { SimContext } from "../context";
import { coolDown } from "../items/heat";
import type { ItemUids } from "../items/inventory";
import { recoverAccuracy } from "../items/spread";
import type { EntityPlacement } from "../map-placements";
import { placementTeam } from "../map-placements";
import { teamOfGroup } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type EntityKindDef } from "../world/entity";
import { inFrame, newMount } from "./mount";
import { canSit, freeSeat, seatHeld, takeSeat } from "./seats";
import type { EmplacementDef, EmplacementEntity } from "./types";
import type { Known } from "../known";

/** The farthest any emplacement is manned from (m): the kind's reach; each definition's own is tested in `can`. */
const MAN_REACH = 2.4;

export const EMPLACEMENT: EntityKindDef<EmplacementEntity> = {
  id: "emplacement",
  phase: PHASE.Control,
  layers: LAYER.Interact,
  extent: (e) => EMPLACEMENTS.get(e.def).reach,
  interpolate: false,
  roundScoped: false,
  step: stepEmplacement,
  crew: (e) => EMPLACEMENTS.get(e.def),
  footprint: (e) => footprintOf(e),
  interact: {
    reach: MAN_REACH,
    hold: 0,
    prompt: "man",
    can: (_ctx, s, e) => canSit(s) && freeSeat(e) >= 0 && smath.hypot(e.x - s.x, e.y - s.y) <= EMPLACEMENTS.get(e.def).reach,
    use: (ctx, s, e) => void takeSeat(ctx, s, e, freeSeat(e)),
  },
};

/** One tick after the soldiers: seats held by nobody empty; each mount's cycle runs out unmanned, and what is not firing cools. */
function stepEmplacement(ctx: SimContext, e: EmplacementEntity): void {
  const def = EMPLACEMENTS.get(e.def);
  for (let i = 0; i < e.mounts.length; i++) {
    const m = e.mounts[i]!;
    const item = ITEMS.get(m.item.def);
    const gunner = gunnerOf(ctx, e, def, i);
    if (gunner < 0) {
      m.fireCooldown = Math.max(0, m.fireCooldown - TICK_DT);
      recoverAccuracy(m, item, TICK_DT, false, m.item);
    }
    // Firing this tick (its shot left `sinceShot` at 0) or still cycling: it keeps its heat.
    if (m.sinceShot > 0 && m.fireCooldown <= 0) coolDown(ctx, gunner, m.item, item, TICK_DT);
  }
}

/** Who works mount `index` of `e` (-1: nobody): the soldier in the first seat that fires it, a seat held by nobody emptied. */
function gunnerOf(ctx: SimContext, e: EmplacementEntity, def: EmplacementDef, index: number): number {
  for (let i = 0; i < def.seats.length; i++) {
    if (def.seats[i]!.mounts.includes(index) && seatHeld(ctx, e, i)) return e.seats[i]!;
  }
  return -1;
}

/**
 * An emplacement of definition `def` where placement `p` stands, facing its angle, for the team its spawn group is
 * (none: anyone's); its id from the map's range (`World.place`), its mounts' items from `uids`.
 */
export function placeEmplacement(ctx: SimContext, p: EntityPlacement, def: EmplacementDef, uids: ItemUids = ctx.state): EmplacementEntity {
  const group = placementTeam(p);
  return ctx.world.place(EMPLACEMENT, {
    x: p.x,
    y: p.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: p.angle,
    owner: -1,
    team: group === null ? -1 : teamOfGroup(ctx.state, group),
    def: def.id,
    seats: def.seats.map(() => -1),
    mounts: def.mounts.map((m) => newMount(uids, m, p.angle)),
  });
}

/** The emplacement definition a map placement kind stands for ("mg" → the M2 nest), if any. */
export const emplacementFor = (placement: string): EmplacementDef | undefined => EMPLACEMENTS.all.find((d) => d.placement === placement);

const foot = { x: 0, y: 0 };

/** Where an emplacement's footprint is (world) and how big: the circle soldiers walk round. */
export function footprintOf(e: Readonly<Known<EmplacementEntity>>): { x: number; y: number; r: number } {
  const def = EMPLACEMENTS.get(e.def);
  inFrame(e.x, e.y, e.angle, def.footprint, foot);
  return { x: foot.x, y: foot.y, r: def.footprint.r };
}
