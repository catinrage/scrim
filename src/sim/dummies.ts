/**
 * Training dummies (PLAN §4 "Firing range"): range targets that take hits like
 * a soldier without armour, report every hit (the `hit` event carries the
 * damage number, the distance and the hp left), fall over at zero, stand back
 * up after DUMMY_DOWN_TIME, and heal to full when left alone.
 */
import type { SimContext } from "./context";
import type { DamageInfo } from "./damage";
import type { GameMap } from "./game-map";
import type { Dummy, SimState } from "./state";
import { MAX_HP, SOLDIER_RADIUS, TICK_DT } from "./types";

/** Seconds a knocked-down dummy stays down. */
export const DUMMY_DOWN_TIME = 3;
/** Seconds without a hit after which a dummy is back to full health. */
export const DUMMY_HEAL_DELAY = 2.5;

/** Stand a dummy on every dummy marker of the map. */
export function createDummies(state: SimState, map: GameMap): void {
  for (const d of map.data.dummies) {
    state.dummies.push({
      id: state.nextId++,
      x: d.x,
      y: d.y,
      facing: d.facing,
      radius: SOLDIER_RADIUS,
      hp: MAX_HP,
      maxHp: MAX_HP,
      lastHit: null,
      resetTimer: 0,
    });
  }
}

export function damageDummy(ctx: SimContext, d: Dummy, info: DamageInfo): void {
  if (d.resetTimer > 0) return;
  // The full blow is reported (damage numbers), even when it is more than the hp left.
  const damage = Math.max(0, info.damage);
  d.hp = Math.max(0, d.hp - damage);
  d.lastHit = { attackerId: info.attackerId, source: info.source, angle: info.angle, damage, tick: ctx.state.tick, headshot: false };
  ctx.emit("hit", {
    targetId: d.id,
    targetKind: "dummy",
    attackerId: info.attackerId,
    source: info.source,
    damage,
    armourDamage: 0,
    hpLeft: d.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    headshot: false,
    ...(info.distance !== undefined ? { distance: info.distance } : {}),
  });
  if (d.hp > 0) return;
  d.resetTimer = DUMMY_DOWN_TIME;
  ctx.emit("death", {
    victimId: d.id,
    victimKind: "dummy",
    killerId: info.attackerId,
    source: info.source,
    x: d.x,
    y: d.y,
    angle: info.angle,
    headshot: false,
  });
}

/** Stand fallen dummies back up and heal the ones left alone. */
export function stepDummies(ctx: SimContext): void {
  const st = ctx.state;
  for (const d of st.dummies) {
    if (d.resetTimer > 0) {
      d.resetTimer = Math.max(0, d.resetTimer - TICK_DT);
      if (d.resetTimer > 0) continue;
      d.hp = d.maxHp;
      d.lastHit = null;
      ctx.emit("dummyReset", { dummyId: d.id });
      continue;
    }
    if (d.hp < d.maxHp && d.lastHit && (st.tick - d.lastHit.tick) * TICK_DT >= DUMMY_HEAL_DELAY) d.hp = d.maxHp;
  }
}
