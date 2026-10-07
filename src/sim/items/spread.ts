/**
 * Accuracy (PLAN §4 "Spread and recoil") of an aimed action — a gun's Fire:
 * its trigger, cone and kick (`Aimed`, sim/items/types.ts) — in a pair of
 * hands (`HandState`: a soldier's own, later a mount's). Two separate things
 * move a shot off the crosshair:
 *
 * - **Recoil**: a fixed, learnable pattern per weapon (`recoil`, indexed by
 *   the shot's place in the burst) plus a small seeded jitter. The burst
 *   ends — and the pattern starts over — once the trigger has rested for one
 *   cycle plus BURST_RESET_EXTRA.
 * - **Spread**: a random cone around that direction. Its half-angle is the
 *   action's base (or scoped) spread, plus moving inaccuracy scaled by speed
 *   (walking pace and slower is accurate), plus `HandState.spread`, which
 *   grows per shot up to a cap and recovers while the gun is not cycling.
 *
 * All randomness comes from `spreadJitter(key, jitterId, shotIndex)`: a shot
 * is reproducible from who fired it and how many shots they had fired before
 * — and the match's salt (`SimState.salt`), which only its server knows.
 */
import { clamp01 } from "../../core/math";
import * as smath from "../../core/smath";
import type { Aimed, ItemDef, SpreadDef, TriggerDef } from "./types";
import type { HandState } from "./wielder";
import { spreadJitter } from "../random";
import { statusMod } from "../damage/status";
import { wielded, wieldedDef, type ItemInstance } from "./inventory";
import { fireOf } from "./modes";
import { runSpeedOf } from "./scoped-speed";
import { steadiness } from "../stance";
import { SINCE_SHOT_CAP } from "../state";
import type { OwnSoldier } from "../known";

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
/** `spreadJitter` salts (per soldier and shot; pellets use pellet + index). */
export const JITTER_SALT = { recoil: 1, spreadA: 2, spreadB: 3, pellet: 16 } as const;

/** 0 at walking pace and below, 1 at full run speed. */
export function movingFactor(speed: number, runSpeed: number): number {
  if (runSpeed <= 0) return 0;
  return clamp01((speed / runSpeed - ACCURATE_SPEED_FRACTION) / (1 - ACCURATE_SPEED_FRACTION));
}

/** What an item's Fire aims with, if it aims (a gun) — in `item`'s mode (sim/items/modes.ts); a blade or a grenade has no cone or kick. */
export function aimedOf(def: ItemDef, item: Pick<ItemInstance, "mode"> | null = null): Aimed | null {
  const fire = fireOf(def, item);
  return fire && "spread" in fire ? fire : null;
}

/**
 * Standing spread, scoped or not; unscoped, a hip spread (`SpreadDef.hip`) grows with the pointer's distance
 * `aimDist` (m), capped.
 */
export function baseSpread(spread: SpreadDef, scoped: boolean, aimDist = 0): number {
  if (scoped && spread.scoped !== undefined) return spread.scoped;
  const hip = spread.hip;
  return hip && !scoped ? Math.min(hip.max, spread.base + hip.perMetre * Math.max(0, aimDist)) : spread.base;
}

/**
 * The cone half-angle (radians) the next round of `aimed` leaves these hands
 * with, moving at `speed` m/s holding an item that runs at `runSpeed`, at
 * `steady` of the standing base and bloom (crouched: sim/stance.ts
 * `steadiness`; 1 standing, which multiplies nothing away), the pointer
 * `aimDist` m away (a hip spread widens with it).
 */
export function coneOf(h: Readonly<Pick<HandState, "burst" | "scope" | "spread">>, aimed: Aimed, speed: number, runSpeed: number, steady = 1, aimDist = 0): number {
  // (Summed in this order, × 1 for a cone that never tightens: every other gun's cone to the last bit as before.)
  const k = steady * tightness(aimed.spread, h.burst);
  return baseSpread(aimed.spread, h.scope > 0, aimDist) * k + aimed.spread.moving * movingFactor(speed, runSpeed) + h.spread * k;
}

/**
 * How far a held-on burst has tightened a cone that tightens (`SpreadDef.tighten`: the Negev), at the burst's
 * `burst`-th round: 1 for its first `after` rounds, then down to `to` over the next `over`; 1 for any other cone.
 */
export function tightness(spread: SpreadDef, burst: number): number {
  const t = spread.tighten;
  if (!t) return 1;
  return 1 - (1 - t.to) * clamp01((burst - t.after) / Math.max(1, t.over));
}

/** Current spread cone half-angle (radians) of what a soldier holds: what the crosshair shows (its own: the bloom and the burst are its bearer's to know). */
export function spreadCone(s: Readonly<OwnSoldier>): number {
  // What the hands fire (a pistol held with a riot shield: sim/items/inventory.ts `wielded`).
  const def = wieldedDef(s);
  const aimed = aimedOf(def, wielded(s));
  // As the round will leave (sim/items/wielder.ts `steady`): the stance's steadiness and the statuses' accuracy.
  return aimed ? coneOf(s, aimed, smath.hypot(s.vx, s.vy), runSpeedOf(def, s.scope), steadiness(s) * statusMod(s, "accuracy"), s.aimDist) : s.spread;
}

/**
 * Recoil offset (radians) of the `burst`-th shot of a burst; long bursts loop
 * the pattern's tail — its last RECOIL_TAIL entries, never the first shot's
 * (a short pattern such as the Sidearm's would snap back to the crosshair).
 */
export function recoilAt(aimed: { readonly recoil: readonly number[] }, burst: number): number {
  const p = aimed.recoil;
  const n = p.length;
  if (n === 0) return 0;
  if (burst < n) return p[burst]!;
  const tail = Math.min(RECOIL_TAIL, Math.max(1, n - 1));
  return p[n - tail + ((burst - n) % tail)]!;
}

/** Seconds of rest after which the next shot starts a new burst. */
export const burstResetTime = (trigger: TriggerDef): number => 60 / trigger.rpm + BURST_RESET_EXTRA;

/** Largest recoil offset of a weapon (how far the kick has to settle back). */
const recoilPeak = (aimed: Aimed): number => aimed.recoil.reduce((m, v) => Math.max(m, Math.abs(v)), 0) + aimed.recoilJitter;

export interface ShotDirections {
  /** Aim after recoil: where the shot as a whole points (the `shot` event angle). */
  center: number;
  /** One direction per bullet or pellet, inside the cone around `center`. */
  rays: number[];
}

/**
 * Directions of one trigger pull from hands at burst `h.burst`, aimed at
 * `aim`, seeded by `jitterId` and the match's salt `key`. Single bullets fall in the cone with a
 * triangular distribution (most near the middle); pellets are spread evenly
 * across it, each jittered within its own slice.
 */
export function shotDirections(key: readonly number[] | undefined, jitterId: number, h: HandState, action: Aimed & { readonly pellets?: number }, aim: number, shotIndex: number, cone: number): ShotDirections {
  const jitter = (salt: number): number => spreadJitter(key, jitterId, shotIndex, salt);
  const center = aim + recoilAt(action, h.burst) + action.recoilJitter * jitter(JITTER_SALT.recoil);
  const rays: number[] = [];
  const pellets = action.pellets ?? 1;
  if (pellets > 1) {
    for (let p = 0; p < pellets; p++) {
      const u = (p + 0.5 + 0.5 * jitter(JITTER_SALT.pellet + p)) / pellets;
      rays.push(center + cone * (u * 2 - 1));
    }
  } else {
    rays.push(center + (cone * (jitter(JITTER_SALT.spreadA) + jitter(JITTER_SALT.spreadB))) / 2);
  }
  return { center, rays };
}

/** Book-keeping after a shot: the burst goes on, the cone opens, the kick is at the pattern's offset. */
export function afterShot(h: HandState, aimed: Aimed): void {
  h.recoil = recoilAt(aimed, h.burst);
  h.burst++;
  h.spread = Math.min(aimed.spread.max, h.spread + aimed.spread.perShot);
  h.sinceShot = 0;
}

/**
 * Whether the extra spread may settle this tick. Automatic and semi-automatic
 * guns recover only once they stop cycling, so sustained fire never
 * recovers; a bolt-action's cycle is working the bolt, not firing, so it
 * settles meanwhile (`TriggerDef.settles`) — a scoped, still Longshot is
 * perfect on every shot (PLAN §4), not only the first.
 */
const settles = (h: HandState, trigger: TriggerDef): boolean => h.fireCooldown <= 0 || trigger.settles === true;

/**
 * Per-tick recovery on ticks without a shot: the extra spread shrinks while
 * the gun is not cycling (bolt-actions: also while the bolt is worked), the
 * kick settles back, and a rested trigger ends the burst. An item that does
 * not aim (a blade, a grenade) never opened the cone or kicked: only the
 * time since the last shot counts.
 */
export function recoverAccuracy(h: HandState, def: ItemDef, dt: number, fired: boolean, item: Pick<ItemInstance, "mode"> | null = null): void {
  if (fired) return;
  h.sinceShot = Math.min(SINCE_SHOT_CAP, h.sinceShot + dt);
  const aimed = aimedOf(def, item);
  if (!aimed) return;
  if (settles(h, aimed.trigger) && h.spread > 0) h.spread = Math.max(0, h.spread - aimed.spread.recovery * dt);
  const reset = burstResetTime(aimed.trigger);
  if (h.recoil !== 0) {
    const settle = (recoilPeak(aimed) / reset) * dt;
    h.recoil = Math.abs(h.recoil) <= settle ? 0 : h.recoil - Math.sign(h.recoil) * settle;
  }
  if (h.sinceShot >= reset) h.burst = 0;
}
