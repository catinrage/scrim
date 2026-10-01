/**
 * Helpers for the damage-model tests (foundation P2, sim/damage/): a blow
 * with every field filled, and a test entity kind that is a body with hp of
 * its own under a resistance profile the test names (registered for the test
 * file that calls `useDamageKinds()`: tests/test-kinds.ts).
 */
import { BODY_ZONES } from "../src/sim/content/profiles";
import type { SimContext } from "../src/sim/context";
import { BLINDED } from "../src/sim/damage/status";
import type { DamageInfo } from "../src/sim/damage/types";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { LAYER, type Entity, type EntityKindDef } from "../src/sim/world/entity";
import { withTestKind } from "./test-kinds";

/** A blow from the world: 10 points of `bullet` at (0, 0), travelling east, unless the test says otherwise. */
export const blow = (p: Partial<DamageInfo> = {}): DamageInfo => ({
  attackerId: -1,
  source: "world",
  damage: 10,
  angle: 0,
  x: 0,
  y: 0,
  z: 1,
  type: "bullet",
  penetration: 0,
  byId: -1,
  fromAbove: false,
  ...p,
});

/** A test body: a circle with hp, its profile named per entity, recording the blows that reach it. */
export interface TargetEntity extends Entity {
  hp: number;
  profile: string;
  /** The damage of each blow that reached it (after the hooks and its profile). */
  took: number[];
}

export const TARGET: EntityKindDef<TargetEntity> = {
  id: "test-damage-target",
  layers: LAYER.Body,
  extent: () => 0.5,
  interpolate: false,
  roundScoped: false,
  body: (e) => (e.hp > 0 ? { shape: "circle", r: 0.5, hw: 0, z0: 0, z1: 1.8, profile: e.profile } : null),
  damage(_ctx: SimContext, e, info) {
    e.took.push(info.damage);
    e.hp = Math.max(0, e.hp - info.damage);
    return info.damage;
  },
};

/** A body that takes no blows at all (no `damage`). */
export const INERT: EntityKindDef<Entity> = {
  id: "test-damage-inert",
  layers: LAYER.Body,
  extent: () => 0.5,
  interpolate: false,
  roundScoped: false,
  body: () => ({ shape: "circle", r: 0.5, hw: 0, z0: 0, z1: 1.8, profile: "dummy" }),
};

/** Register TARGET and INERT for the test file that calls this (at its top level); they are removed when it is done. */
export function useDamageKinds(): void {
  withTestKind(TARGET);
  withTestKind(INERT);
}

/** A test target at (x, y), heading `angle`, with `hp` and the profile `profile`. */
export function addTarget(sim: Sim, x: number, y: number, o: { hp?: number; profile?: string; angle?: number } = {}): TargetEntity {
  return sim.world.spawn(TARGET, { x, y, z: 0, vx: 0, vy: 0, vz: 0, angle: o.angle ?? 0, owner: -1, team: -1, hp: o.hp ?? 100, profile: o.profile ?? "dummy", took: [] });
}

/** Set a soldier's flash whiteout by hand (the `blinded` status): `amount`, held `hold` s before it fades; 0 takes it off. */
export function setBlind(s: Soldier, amount: number, hold = 0): void {
  s.status = s.status.filter((i) => i.id !== BLINDED);
  if (amount > 0) s.status.push({ id: BLINDED, amount, hold, source: "flash", by: -1, pulse: 0, carry: 0 });
}

/** What a round of `damage` deals in hit zone `zone` (a hit event's `zone`; absent: as it is): the body zones' scale, whole points. */
export function zoned(damage: number, zone: string | undefined): number {
  const z = BODY_ZONES.find((b) => b.id === zone);
  return z ? Math.round(damage * z.scale) : damage;
}
