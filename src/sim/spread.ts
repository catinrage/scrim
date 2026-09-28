/**
 * Accuracy (PLAN §4 "Spread and recoil"). Two separate things move a shot off
 * the crosshair:
 *
 * - **Recoil**: a fixed, learnable pattern per weapon (`WeaponDef.recoil`,
 *   indexed by the shot's place in the burst) plus a small seeded jitter. The
 *   burst ends — and the pattern starts over — once the trigger has rested
 *   for one cycle plus BURST_RESET_EXTRA.
 * - **Spread**: a random cone around that direction. Its half-angle is the
 *   weapon's base (or scoped) spread, plus moving inaccuracy scaled by speed
 *   (walking pace and slower is accurate), plus `Soldier.spread`, which grows
 *   per shot up to a cap and recovers while the gun is not cycling.
 *
 * All randomness comes from `shotJitter(soldier, shotIndex)`: a shot is
 * reproducible from who fired it and how many shots they had fired before.
 */
import { clamp01 } from "../core/math";
import { shotJitter } from "./random";
import { activeWeapon } from "./soldiers";
import { SINCE_SHOT_CAP, type Soldier } from "./state";
import { fireInterval, WEAPONS, type WeaponDef } from "./weapons-data";

/**
 * Below this fraction of the weapon's run speed there is no moving penalty
 * (walking is half speed: accurate); above it the penalty grows linearly to
 * the full `spread.moving` at run speed.
 */
export const ACCURATE_SPEED_FRACTION = 0.55;
/** A burst is over once the trigger has rested this long beyond the weapon's cycle time (s). */
export const BURST_RESET_EXTRA = 0.15;
/** Entries at the end of a recoil pattern that repeat during long bursts. */
export const RECOIL_TAIL = 4;
/** `shotJitter` salts (per soldier and shot; pellets use pellet + index). */
export const JITTER_SALT = { recoil: 1, spreadA: 2, spreadB: 3, pellet: 16 } as const;

/** 0 at walking pace and below, 1 at full run speed. */
export function movingFactor(speed: number, runSpeed: number): number {
  if (runSpeed <= 0) return 0;
  return clamp01((speed / runSpeed - ACCURATE_SPEED_FRACTION) / (1 - ACCURATE_SPEED_FRACTION));
}

/** Standing spread of a weapon, scoped or not. */
export const baseSpread = (def: WeaponDef, scoped: boolean): number =>
  scoped && def.spread.scoped !== undefined ? def.spread.scoped : def.spread.base;

/** Current spread cone half-angle (radians) of the weapon in hand: what the crosshair shows. */
export function spreadCone(s: Soldier): number {
  const def = WEAPONS[activeWeapon(s)];
  const speed = Math.hypot(s.vx, s.vy);
  return baseSpread(def, s.scope > 0) + def.spread.moving * movingFactor(speed, def.runSpeed) + s.spread;
}

/**
 * Recoil offset (radians) of the `burst`-th shot of a burst; long bursts loop
 * the pattern's tail — its last RECOIL_TAIL entries, never the first shot's
 * (a short pattern such as the Sidearm's would snap back to the crosshair).
 */
export function recoilAt(def: WeaponDef, burst: number): number {
  const p = def.recoil;
  const n = p.length;
  if (n === 0) return 0;
  if (burst < n) return p[burst]!;
  const tail = Math.min(RECOIL_TAIL, Math.max(1, n - 1));
  return p[n - tail + ((burst - n) % tail)]!;
}

/** Seconds of rest after which the next shot starts a new burst. */
export const burstResetTime = (def: WeaponDef): number => fireInterval(def) + BURST_RESET_EXTRA;

/** Largest recoil offset of a weapon (how far the kick has to settle back). */
const recoilPeak = (def: WeaponDef): number => def.recoil.reduce((m, v) => Math.max(m, Math.abs(v)), 0) + def.recoilJitter;

export interface ShotDirections {
  /** Aim after recoil: where the shot as a whole points (the `shot` event angle). */
  center: number;
  /** One direction per bullet or pellet, inside the cone around `center`. */
  rays: number[];
}

/**
 * Directions of one trigger pull. Single bullets fall in the cone with a
 * triangular distribution (most near the middle); pellets are spread evenly
 * across it, each jittered within its own slice.
 */
export function shotDirections(s: Soldier, def: WeaponDef, aim: number, shotIndex: number, cone: number): ShotDirections {
  const jitter = (salt: number): number => shotJitter(s.id, shotIndex, salt);
  const center = aim + recoilAt(def, s.burst) + def.recoilJitter * jitter(JITTER_SALT.recoil);
  const rays: number[] = [];
  if (def.pellets > 1) {
    for (let p = 0; p < def.pellets; p++) {
      const u = (p + 0.5 + 0.5 * jitter(JITTER_SALT.pellet + p)) / def.pellets;
      rays.push(center + cone * (u * 2 - 1));
    }
  } else {
    rays.push(center + (cone * (jitter(JITTER_SALT.spreadA) + jitter(JITTER_SALT.spreadB))) / 2);
  }
  return { center, rays };
}

/** Book-keeping after a shot: the burst goes on, the cone opens, the kick is at the pattern's offset. */
export function afterShot(s: Soldier, def: WeaponDef): void {
  s.recoil = recoilAt(def, s.burst);
  s.burst++;
  s.spread = Math.min(def.spread.max, s.spread + def.spread.perShot);
  s.sinceShot = 0;
}

/**
 * Whether the extra spread may settle this tick. Automatic and semi-automatic
 * guns recover only once they stop cycling, so sustained fire never
 * recovers; a bolt-action's cycle is working the bolt, not firing, so it
 * settles meanwhile — a scoped, still Longshot is perfect on every shot
 * (PLAN §4), not only the first.
 */
const settles = (s: Soldier, def: WeaponDef): boolean => s.fireCooldown <= 0 || def.mode === "bolt";

/**
 * Per-tick recovery on ticks without a shot: the extra spread shrinks while
 * the gun is not cycling (bolt-actions: also while the bolt is worked), the
 * kick settles back, and a rested trigger ends the burst.
 */
export function recoverAccuracy(s: Soldier, def: WeaponDef, dt: number, fired: boolean): void {
  if (fired) return;
  s.sinceShot = Math.min(SINCE_SHOT_CAP, s.sinceShot + dt);
  if (settles(s, def) && s.spread > 0) s.spread = Math.max(0, s.spread - def.spread.recovery * dt);
  const reset = burstResetTime(def);
  if (s.recoil !== 0) {
    const settle = (recoilPeak(def) / reset) * dt;
    s.recoil = Math.abs(s.recoil) <= settle ? 0 : s.recoil - Math.sign(s.recoil) * settle;
  }
  if (s.sinceShot >= reset) s.burst = 0;
}
