/**
 * Training dummies (PLAN §4 "Firing range"): range targets that take hits like
 * a soldier without armour, report every hit (the `hit` event carries the
 * damage number, the distance and the hp left), fall over at zero, stand back
 * up after DUMMY_DOWN_TIME, and heal to full when left alone.
 *
 * A dummy is an entity of the `dummy` kind (sim/world/, foundation §3.3): a
 * body under LAYER.Body while it stands, stepping in the static phase.
 */
import type { SimContext } from "./context";
import type { DamageInfo } from "./damage/damage";
import type { GameMap } from "./game-map";
// (A standing body's top is a soldier's, whose shape the dummy has: its actor's, sim/stance.ts.)
import { BODY_TOP } from "./stance";
import type { HitInfo } from "./state";
import { MAX_HP, SOLDIER_RADIUS, TICK_DT } from "./types";
import { LAYER, PHASE, type BodyShape, type Entity, type EntityKindDef } from "./world/entity";
import type { World } from "./world/world";

/** Seconds a knocked-down dummy stays down. */
export const DUMMY_DOWN_TIME = 3;
/** Seconds without a hit after which a dummy is back to full health. */
export const DUMMY_HEAL_DELAY = 2.5;

/** A training dummy: the header's angle is its facing (kept as `facing` too). */
export interface DummyEntity extends Entity {
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  lastHit: HitInfo | null;
  /** Seconds until it stands back up after "dying" (0 = standing). */
  resetTimer: number;
}

export const DUMMY: EntityKindDef<DummyEntity> = {
  id: "dummy",
  phase: PHASE.Static,
  layers: LAYER.Body,
  extent: (d) => d.radius,
  interpolate: false,
  roundScoped: false,
  body: (d): BodyShape | null => (d.resetTimer <= 0 ? { shape: "circle", r: d.radius, hw: 0, z0: 0, z1: BODY_TOP, profile: "dummy" } : null),
  step: stepDummy,
  damage: damageDummy,
};

/** Stand a dummy on every dummy marker of the map, in the map's order (ids from state.nextId, as before the store). */
export function createDummies(world: World, map: GameMap): void {
  for (const d of map.data.dummies) {
    world.spawn(DUMMY, {
      x: d.x,
      y: d.y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: d.facing,
      owner: -1,
      team: -1,
      facing: d.facing,
      radius: SOLDIER_RADIUS,
      hp: MAX_HP,
      maxHp: MAX_HP,
      lastHit: null,
      resetTimer: 0,
    });
  }
}

/**
 * The dummy kind's `damage` (sim/damage/damage.ts applyDamage calls it while
 * it stands): the whole blow is reported (damage numbers), even when it is
 * more than the hp left; at 0 it falls over.
 */
function damageDummy(ctx: SimContext, d: DummyEntity, info: DamageInfo): number {
  if (d.resetTimer > 0) return 0;
  const damage = Math.max(0, info.damage);
  const source = info.source;
  d.hp = Math.max(0, d.hp - damage);
  d.lastHit = { attackerId: info.attackerId, source, angle: info.angle, damage, tick: ctx.state.tick, headshot: false };
  ctx.emit("hit", {
    targetId: d.id,
    targetKind: "dummy",
    attackerId: info.attackerId,
    source,
    damage,
    armourDamage: 0,
    hpLeft: d.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    headshot: false,
    ...(info.distance !== undefined ? { distance: info.distance } : {}),
    damageType: info.type,
    ...(info.zone !== undefined ? { zone: info.zone } : {}),
  });
  if (d.hp > 0) return damage;
  d.resetTimer = DUMMY_DOWN_TIME;
  ctx.emit("death", {
    victimId: d.id,
    victimKind: "dummy",
    killerId: info.attackerId,
    source,
    x: d.x,
    y: d.y,
    angle: info.angle,
    headshot: false,
    damageType: info.type,
  });
  return damage;
}

/** A fallen dummy stands back up; one left alone heals. */
function stepDummy(ctx: SimContext, d: DummyEntity): void {
  if (d.resetTimer > 0) {
    d.resetTimer = Math.max(0, d.resetTimer - TICK_DT);
    if (d.resetTimer > 0) return;
    d.hp = d.maxHp;
    d.lastHit = null;
    ctx.emit("dummyReset", { dummyId: d.id });
    return;
  }
  if (d.hp < d.maxHp && d.lastHit && (ctx.state.tick - d.lastHit.tick) * TICK_DT >= DUMMY_HEAL_DELAY) d.hp = d.maxHp;
}
