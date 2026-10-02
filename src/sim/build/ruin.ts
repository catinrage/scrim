/**
 * The `ruin` entity kind (sim/build/harm.ts): what a building leaves where it was wrecked — its wreck, where it
 * stood, turned as it was, as far built as it was (a site's is a smaller heap). It is rubble, not cover: no body,
 * nothing to walk round, and a new site may be laid over it (sim/build/place.ts clears it). It smoulders for its
 * definition's `wreck.burn` s (the client's smoke and embers) and is gone after `wreck.life`.
 */
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { PHASE, type EntityKindDef } from "../world/entity";
import { reachOf } from "./geometry";
import type { BuildingDef, BuildingEntity, RuinEntity } from "./types";
import type { Known } from "../known";

export const RUIN: EntityKindDef<RuinEntity> = {
  id: "ruin",
  phase: PHASE.Static,
  layers: 0,
  extent: (e) => reachOf(BUILDINGS.get(e.def)),
  interpolate: false,
  roundScoped: true,
  step: stepRuin,
};

/** It ages; past its definition's life it is cleared away. */
function stepRuin(ctx: SimContext, e: RuinEntity): void {
  e.age += TICK_DT;
  if (e.age >= BUILDINGS.get(e.def).wreck.life) ctx.world.remove(e, "cleared");
}

/** The ruin building `e` (of `def`) leaves where it stood. */
export function placeRuin(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, def: BuildingDef): RuinEntity {
  return ctx.world.spawn(RUIN, { x: e.x, y: e.y, z: 0, vx: 0, vy: 0, vz: 0, angle: e.angle, owner: -1, team: -1, def: def.id, progress: e.progress, age: 0 });
}
