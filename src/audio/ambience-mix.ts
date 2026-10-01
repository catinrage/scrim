/**
 * Which ambient beds play, and how loud (PLAN §3 "Idle world": wind; distant
 * birds by day and crickets by night; a lamp's hum near lit lanterns). Pure, so
 * the time-of-day choice is tested (tests/audio-ambience.test.ts).
 */
import { clamp01, smoothstep } from "../core/math";

export interface AmbienceMix {
  /** 0..1 each. */
  wind: number;
  birds: number;
  crickets: number;
  hum: number;
}

export const emptyMix = (): AmbienceMix => ({ wind: 0, birds: 0, crickets: 0, hum: 0 });

/** Wind under a covered roof (arcade, tunnel): sheltered, not silent. */
export const SHELTERED_WIND = 0.35;
/** A lamp hums within this reach (m): full at LAMP_NEAR, gone at LAMP_FAR. */
export const LAMP_NEAR = 1;
export const LAMP_FAR = 5;

/**
 * Daylight 0 (night) .. 1 (day) for an hour of the day (wraps at 24): dawn
 * 5:30–7:30, dusk 18:30–20:30, so golden hour (18) is still day.
 */
export function daylight(hours: number): number {
  const h = ((hours % 24) + 24) % 24;
  return smoothstep(5.5, 7.5, h) * (1 - smoothstep(18.5, 20.5, h));
}

/** Nearest lamp's hum (0..1) at (x, y); `burns(i)` false: lamp `i` is dark (switched off, its power cut) and hums no more. */
export function lampHum(x: number, y: number, lamps: readonly { readonly x: number; readonly y: number }[], burns?: (i: number) => boolean): number {
  let best = Infinity;
  for (let i = 0; i < lamps.length; i++) {
    if (burns && !burns(i)) continue;
    const l = lamps[i]!;
    best = Math.min(best, Math.hypot(l.x - x, l.y - y));
  }
  return 1 - smoothstep(LAMP_NEAR, LAMP_FAR, best);
}

/**
 * Fill `out`: wind always (less when sheltered), birds by day, crickets by
 * night (they overlap at dusk), and the nearest lamp's hum while lamps burn
 * (dusk to dawn: an unlit lantern is silent).
 */
export function ambienceMix(hours: number, sheltered: boolean, hum: number, out: AmbienceMix = emptyMix()): AmbienceMix {
  const day = daylight(hours);
  out.wind = sheltered ? SHELTERED_WIND : 1;
  out.birds = day;
  out.crickets = clamp01(1 - day * 1.25);
  out.hum = clamp01(hum) * (1 - day);
  return out;
}

/**
 * How loud the wind bed is for a wind of `speed` m/s (weather round): 1 in
 * the default breeze (2 m/s), rising as a gale howls (capped), nothing when
 * it is still.
 */
export function windLoudness(speed: number): number {
  return Math.min(3, Math.pow(Math.max(0, speed) / 2, 0.75));
}

/**
 * The weather's hand on the day's sounds (weather round): the wind bed
 * follows the wind; birds fall silent in rain and snow, crickets too.
 * `wet` 0..1 is how hard it rains or snows. Changes `mix` in place.
 */
export function weatherAmbience(mix: AmbienceMix, speed: number, wet: number): AmbienceMix {
  const w = clamp01(wet);
  mix.wind *= windLoudness(speed);
  mix.birds *= 1 - 0.95 * smoothstep(0, 0.5, w);
  mix.crickets *= 1 - smoothstep(0, 0.4, w);
  return mix;
}
