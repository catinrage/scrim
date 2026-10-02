/**
 * A force that stands by itself (the `force` entity kind): something left one in the world for a moment — a horn's
 * scream, its cone of driven air still there after the breath that made it — and it holds where it was made, facing
 * the way it was made (the header's `angle`), for its `time`. While it holds it is one of the forces that hold
 * (sim/forces/forces.ts `openFields`: beside the fields projectiles carry), under the same rules: soldiers carried,
 * loose things driven, walls in the way. It holds from its first step on — the control phase of the tick it was
 * left in —: what is loose is driven by it that very tick, every soldier from the next.
 *
 * `holdForce` is its one factory: `field` announces it (as a projectile's field is announced), `fieldEnd` its end.
 * Its record carries its force's own numbers (a `ForceDef`), so nothing here names what made it.
 */
import type { SimContext } from "../context";
import type { ItemId } from "../items/types";
import { TICK_DT } from "../types";
import { PHASE, type Entity, type EntityKindDef } from "../world/entity";
import type { ForceDef } from "./types";

/** A force standing in the world: where its point is (x, y, z), which way it faces (`angle`), whose it is (`owner`, `team`). */
export interface ForceEntity extends Entity {
  /** What made it (an item: its look). */
  item: ItemId;
  /** The force it holds: its maker's definition's own numbers. */
  force: ForceDef;
  /** s it has held, and holds for. */
  age: number;
  time: number;
}

/** What leaves a force standing: where, facing which way, whose, made by what, which force and for how long. */
export interface ForceStart {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  readonly force: ForceDef;
  readonly time: number;
}

export const FORCE_KIND: EntityKindDef<ForceEntity> = {
  id: "force",
  // First of the world's phases: it has aged before the loose things and the projectiles are driven by it this tick.
  phase: PHASE.Control,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  roundScoped: true,
  step: stepForce,
  clear: (ctx, e) => endForce(ctx, e, "round"),
};

/** A force holds at `at` from now, for its time: its entity (its one factory), announced by `field`. */
export function holdForce(ctx: SimContext, at: ForceStart): ForceEntity {
  const e = ctx.world.spawn(FORCE_KIND, { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, angle: at.angle, owner: at.owner, team: at.team, item: at.item, force: { ...at.force }, age: 0, time: at.time });
  ctx.emit("field", { sourceId: e.id, ownerId: e.owner, item: e.item, def: "", kind: e.force.kind, x: e.x, y: e.y, z: e.z, radius: e.force.radius, time: e.time });
  return e;
}

/** One tick of a standing force: it ages, and is over at its time (`fieldEnd`, then gone: "spent"). */
function stepForce(ctx: SimContext, e: ForceEntity): void {
  e.age += TICK_DT;
  if (e.age >= e.time) endForce(ctx, e, "spent");
}

/** The force is over now (`fieldEnd`), and gone (`reason`: "spent" — its time ran out —, "round"). */
function endForce(ctx: SimContext, e: ForceEntity, reason: string): void {
  ctx.emit("fieldEnd", { sourceId: e.id, ownerId: e.owner, item: e.item, x: e.x, y: e.y, z: e.z });
  ctx.world.remove(e, reason);
}
