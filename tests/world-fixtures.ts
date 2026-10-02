/**
 * Helpers for tests that read or put world objects (foundation P1: they live
 * on the entity store, sim/world/): the dummies, grenades, weapons on the
 * floor, racks and areas in the world, in id order, and grenades, weapons,
 * smoke clouds and other areas put down by hand.
 */
import { AREA, spawnArea, type AreaEntity, type AreaFields } from "../src/sim/areas/area";
import { AREAS } from "../src/sim/content";
import { PICKUP, RACK, type PickupEntity, type RackEntity } from "../src/sim/drops";
import { DUMMY, type DummyEntity } from "../src/sim/dummies";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { newItem } from "../src/sim/items/inventory";
import type { ItemId, ProjectileId } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import type { Team } from "../src/sim/types";

/** Every weapon lying in the world (loose and racked), in id order. */
export const pickups = (sim: Sim): readonly PickupEntity[] => sim.world.all(PICKUP);

/** The weapons lying loose (not on a rack), in id order. */
export const loose = (sim: Sim): PickupEntity[] => pickups(sim).filter((d) => d.rack < 0);

/** The racks and item spawns, in id order (the map's order). */
export const racks = (sim: Sim): readonly RackEntity[] => sim.world.all(RACK);

/** A fresh item (a gun: a full magazine) lying loose at (x, y) (next id), as one let go of and settled. */
export function addPickup(sim: Sim, gun: ItemId, x: number, y: number, o: { z?: number; age?: number } = {}): PickupEntity {
  return sim.world.spawn(PICKUP, { x, y, z: o.z ?? 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, item: newItem(sim.state, gun), spin: 0, age: o.age ?? 0, rack: -1 });
}

/** The map's training dummies, in id order (the map's order). */
export const dummies = (sim: Sim): readonly DummyEntity[] => sim.world.all(DUMMY);

/** The grenades in the world, in id order (the order they were thrown). */
export const grenades = (sim: Sim): readonly ProjectileEntity[] => sim.world.all(PROJECTILE);

export interface GrenadeOpts {
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Seconds to go off (default: at once, a twentieth of a second). */
  fuse?: number;
  /** The thrower (-1: nobody) and its team. */
  owner?: number;
  team?: Team;
  resting?: boolean;
  /** Tumble angle and rate. */
  angle?: number;
  spinRate?: number;
  /** What launched it (default: the item of the projectile's own id, as today's grenades are). */
  item?: ItemId;
}

/** A live projectile of `kind` (a grenade's, by default) put straight into the world at (x, y), as a throw leaves one (next id). */
export function addGrenade(sim: Sim, kind: ProjectileId, x: number, y: number, o: GrenadeOpts = {}): ProjectileEntity {
  return sim.world.spawn(PROJECTILE, {
    x,
    y,
    z: o.z ?? 0,
    vx: o.vx ?? 0,
    vy: o.vy ?? 0,
    vz: o.vz ?? 0,
    angle: o.angle ?? 0,
    owner: o.owner ?? -1,
    team: o.team ?? 0,
    def: kind,
    item: o.item ?? kind,
    fuse: o.fuse ?? 0.05,
    spinRate: o.spinRate ?? 0,
    resting: o.resting ?? false,
    bounces: 0,
    travelled: 0,
    armed: true,
    age: 0,
    dudAt: -1,
    strike: -1,
    mirrored: 0,
  });
}

/** The areas in the world (smoke clouds, fires, gas …), in id order. */
export const areas = (sim: Sim): readonly AreaEntity[] => sim.world.all(AREA);

/** The smoke clouds (the world's sight blockers), in id order: what `state.smokes` was before foundation P5. */
export const clouds = (sim: Sim): readonly AreaEntity[] => sim.world.sightBlockers();

/** A cloud (or another area) put down by hand: where, and anything else its record should say (its age, life, radius, holes …). */
export interface CloudOpts extends AreaFields {
  readonly x: number;
  readonly y: number;
  /** Its definition (default: smoke). */
  readonly def?: string;
  readonly owner?: number;
  readonly team?: number;
  readonly item?: ItemId;
}

/**
 * A smoke cloud (or an area of `o.def`) put straight into the world (next id), as it would be `o.age` s after it
 * started: no events but the world's, no cap — what tests pushed onto `state.smokes` before foundation P5.
 */
export function addCloud(sim: Sim, o: CloudOpts): AreaEntity {
  const def = AREAS.get(o.def ?? "smoke");
  return spawnArea(sim, def, { x: o.x, y: o.y, owner: o.owner ?? -1, team: o.team ?? -1, item: o.item ?? def.id, source: -1 }, o);
}
