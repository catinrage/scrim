/**
 * Weather as the sim sees it (weather round): three rules — written by the
 * sim's environment as its weather blends, tick by tick (sim/environment.ts,
 * sim/weather-mix.ts), or given as they are to a sim without one; rules live
 * in the state, so the hash and snapshots cover them — and the one wind
 * everything moves on.
 *
 * - **Wind** (`rules.windX`, `rules.windY`: m/s, the way it blows): the base
 *   wind; slow gusts and a little veer ride on it, from deterministic noise
 *   of the sim's own time (`windAt`). Smoke clouds drift on it here, and the
 *   client draws with the very same function — palms, rain and snow, blowing
 *   sand, the smoke's frayed rim — so sight, the veil and the look agree.
 * - **Visibility** (`rules.visibility`, m): how far anyone sees. Mist, rain
 *   and snow shorten it for everyone alike: a bot sees no enemy farther
 *   (sim/bot-senses.ts), and neither does the player's fog of war
 *   (client/visibility.ts, the GPU eye row). CLEAR_VISIBILITY: no limit.
 * - **Step hearing** (`rules.stepHearing`): the share of their usual range at
 *   which bots hear running footsteps; rain and wind mask them (the player's
 *   own ears are masked by the rain they hear).
 *
 * Pure: integer hashing only (no Math.random, no clocks), the same numbers in
 * every engine.
 */
import * as smath from "../core/smath";
import type { SimRules } from "./state";

/** "No limit": farther than anyone ever sees on a map. */
export const CLEAR_VISIBILITY = 1000;

/** The sandbox's default wind: a light breeze (m/s) blowing east-south-east (from the west-north-west). */
export const DEFAULT_WIND_SPEED = 2;
const DEFAULT_DIR = smath.atan2(0.37, 0.93);
export const DEFAULT_WIND = { x: smath.cos(DEFAULT_DIR) * DEFAULT_WIND_SPEED, y: smath.sin(DEFAULT_DIR) * DEFAULT_WIND_SPEED } as const;

export const WIND = {
  /** Gusts swing the speed by up to this share of the base wind. */
  gustiness: 0.42,
  /** The direction wanders by up to this much (rad) either way. */
  veer: 0.16,
  /** Noise frequencies (Hz): the slow swell of gusts, the quicker buffets on it, the veer. */
  swell: 0.09,
  buffet: 0.41,
  wander: 0.045,
} as const;

/** The wind right now: velocity (m/s), speed, and how far above (> 0) or below its base it gusts (-1..1). */
export interface WindNow {
  x: number;
  y: number;
  speed: number;
  gust: number;
}

/** A well-mixed 32-bit hash of an integer, as a number in [-1, 1]. */
function hash(i: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ 0x165667b1;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Smooth 1D gradient noise in about [-1, 1] (the same in every engine). */
export function simNoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hash(i * 3 + seed * 7919) * f;
  const b = hash((i + 1) * 3 + seed * 7919) * (f - 1);
  return Math.max(-1, Math.min(1, (a + (b - a) * u) * 2));
}

/** How hard it gusts at `time` (s), -1 (a lull) .. 1 (a gust): a slow swell with quicker buffets on it. */
export function gustAt(time: number): number {
  const swell = simNoise(time * WIND.swell, 11);
  const buffet = simNoise(time * WIND.buffet, 23);
  // Gusts come on sharply and ease off slowly: bend the swell's upper half up.
  const s = swell > 0 ? Math.sqrt(swell) : swell * 0.8;
  return Math.max(-1, Math.min(1, s * 0.75 + buffet * 0.3));
}

/**
 * The wind at sim time `time` (s): the rules' base wind, its speed swung by
 * the gusts, its direction wandering a little. Writes into `out` when given.
 */
export function windAt(rules: Readonly<Pick<SimRules, "windX" | "windY">>, time: number, out: WindNow = { x: 0, y: 0, speed: 0, gust: 0 }): WindNow {
  const base = smath.hypot(rules.windX, rules.windY);
  const gust = gustAt(time);
  out.gust = gust;
  if (base < 1e-6) {
    out.x = out.y = out.speed = 0;
    return out;
  }
  const speed = Math.max(0, base * (1 + WIND.gustiness * gust));
  const angle = smath.atan2(rules.windY, rules.windX) + WIND.veer * simNoise(time * WIND.wander, 37);
  out.x = smath.cos(angle) * speed;
  out.y = smath.sin(angle) * speed;
  out.speed = speed;
  return out;
}

/** True when (dx, dy) is within the rules' visibility: the same test for bots and the player's eye. */
export function withinVisibility(rules: Readonly<Pick<SimRules, "visibility">>, dx: number, dy: number): boolean {
  const v = rules.visibility;
  return v >= CLEAR_VISIBILITY || dx * dx + dy * dy <= v * v;
}
