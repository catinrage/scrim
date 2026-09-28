/**
 * Helpers for tests that read or put world objects (foundation P1: they live
 * on the entity store, sim/world/): the dummies and the grenades in the
 * world, in id order, and a grenade put down by hand.
 */
import { DUMMY, type DummyEntity } from "../src/sim/dummies";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/grenades";
import type { Sim } from "../src/sim/sim";
import type { GrenadeKind, Team } from "../src/sim/types";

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
}

/** A live grenade of `kind` put straight into the world at (x, y), as a throw leaves one (next id). */
export function addGrenade(sim: Sim, kind: GrenadeKind, x: number, y: number, o: GrenadeOpts = {}): ProjectileEntity {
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
    item: kind,
    fuse: o.fuse ?? 0.05,
    spinRate: o.spinRate ?? 0,
    resting: o.resting ?? false,
    bounces: 0,
    travelled: 0,
    armed: true,
  });
}
