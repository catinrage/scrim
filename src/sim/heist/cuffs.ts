/**
 * The `cuffs` entity kind (docs/plan M14): a restraint locked on a soldier
 * (sim/items/restrain.ts: the `restrain` behaviour of the item a guard
 * carries). It is where he is, for as long as the status that holds him
 * lasts (`cuffed`: for good); when he is gone — he left the game, a restart
 * — or the status is, the cuffs go too ("freed"). It does nothing itself:
 * the status holds him (sim/damage/status.ts `isHeld`), and the cuffs are
 * what is seen on him, and whom to ask who caught whom (`owner`, `on`).
 */
import type { SimContext, SimRead } from "../context";
import { statusAmount } from "../damage/status";
import type { StatusId } from "../items/types";
import type { Soldier } from "../state";
import { PHASE, type EntityKindDef } from "../world/entity";
import type { CuffsEntity } from "./types";

export const CUFFS: EntityKindDef<CuffsEntity> = {
  id: "cuffs",
  // After the soldiers have moved: they are where he is.
  phase: PHASE.Loose,
  layers: 0,
  extent: () => 0.3,
  interpolate: false,
  roundScoped: true,
  step: stepCuffs,
};

/** Cuffs of item `item` locked on `on` by `by`, who wears `status` under them — the kind's one factory. */
export function lockCuffs(ctx: SimContext, by: Soldier, on: Soldier, item: string, status: StatusId): CuffsEntity {
  return ctx.world.spawn(CUFFS, { x: on.x, y: on.y, z: 0, vx: 0, vy: 0, vz: 0, angle: on.aim, owner: by.id, team: by.team, item, on: on.id, holds: status });
}

/** The cuffs soldier `id` wears, if any. */
export function cuffsOn(ctx: Pick<SimRead, "world">, id: number): CuffsEntity | null {
  for (const e of ctx.world.all(CUFFS)) if (e.on === id) return e;
  return null;
}

/** One tick: they ride with whom they hold; he gone, or free of their status, they go. */
function stepCuffs(ctx: SimContext, e: CuffsEntity): void {
  const s = ctx.world.soldier(e.on);
  if (!s || !s.alive || statusAmount(s, e.holds) <= 0) return ctx.world.remove(e, "freed");
  e.x = s.x;
  e.y = s.y;
  e.angle = s.aim;
}
