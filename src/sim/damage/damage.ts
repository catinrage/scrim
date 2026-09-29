/**
 * Damage (PLAN §4): per-weapon falloff with distance, armour (0–100) absorbing
 * half of each hit while it lasts, god mode for human soldiers, and the `hit`
 * — then, at 0 hp, death (sim/death.ts: killer, weapon and direction — the
 * body falls along it; the kill feed shows it —, the score, and the weapon
 * dropped as a pickup). Grenades (sim track, part 2) deal their damage
 * through `damageTarget` too.
 */
import type { SimContext } from "../context";
import { killSoldier } from "../death";
import { damageDummy, DUMMY, type DummyEntity } from "../dummies";
import type { Target } from "../hitscan";
import type { Soldier } from "../state";
import type { DamageSource } from "../types";

/** Share of each hit armour takes while it lasts. */
export const ARMOUR_ABSORB = 0.5;

/** One blow: raw damage before armour, where it landed and which way it travelled. */
export interface DamageInfo {
  attackerId: number;
  source: DamageSource;
  damage: number;
  /** Direction the blow travelled (radians): a body falls along it. */
  angle: number;
  x: number;
  y: number;
  z: number;
  /** How far the blow travelled (m). */
  distance?: number;
  headshot?: boolean;
}

/** A round's damage and how it falls off with distance (a hitscan action's). */
export interface Falloff {
  readonly damage: number;
  readonly falloff: number;
  /** Metres of full damage (0 when absent). */
  readonly falloffStart?: number;
}

/**
 * Whole-point damage of one bullet or pellet after `distance` metres: full
 * within `falloffStart`, then damage × falloff^((distance − falloffStart) / 10 m), at least 1.
 */
export function falloffDamage(def: Falloff, distance: number): number {
  const past = Math.max(0, distance - (def.falloffStart ?? 0));
  return Math.max(1, Math.round(def.damage * Math.pow(def.falloff, past / 10)));
}

/** Split a hit between health and armour: armour takes half (rounded down) while it lasts. */
export function absorbArmour(damage: number, armour: number): { hp: number; armour: number } {
  const toArmour = Math.min(Math.max(0, armour), Math.floor(damage * ARMOUR_ABSORB));
  return { hp: damage - toArmour, armour: toArmour };
}

/** Damage a soldier or a dummy. */
export function damageTarget(ctx: SimContext, target: Target, info: DamageInfo): void {
  if (target.kind === "soldier") {
    const s = ctx.state.soldiers.find((o) => o.id === target.id);
    if (s) damageSoldier(ctx, s, info);
    return;
  }
  const d = ctx.world.get(target.id);
  if (d?.kind === DUMMY.id) damageDummy(ctx, d as DummyEntity, info);
}

export function damageSoldier(ctx: SimContext, victim: Soldier, info: DamageInfo): void {
  if (!victim.alive) return;
  const spared = ctx.state.rules.godMode && !victim.isBot;
  const split = absorbArmour(spared ? 0 : Math.max(0, info.damage), victim.armour);
  victim.armour -= split.armour;
  victim.hp = Math.max(0, victim.hp - split.hp);
  const headshot = info.headshot ?? false;
  victim.lastHit = { attackerId: info.attackerId, source: info.source, angle: info.angle, damage: split.hp, tick: ctx.state.tick, headshot };
  ctx.emit("hit", {
    targetId: victim.id,
    targetKind: "soldier",
    attackerId: info.attackerId,
    source: info.source,
    damage: split.hp,
    armourDamage: split.armour,
    hpLeft: victim.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    headshot,
    ...(info.distance !== undefined ? { distance: info.distance } : {}),
  });
  if (victim.hp <= 0) killSoldier(ctx, victim, info);
}
