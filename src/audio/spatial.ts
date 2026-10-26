/**
 * Where a sound is, as the ear hears it: distance delay (sound travels at
 * ~343 m/s), attenuation, air absorption (far sounds lose their top end), a
 * muffle through walls, and a stereo pan by screen x (the camera never
 * rotates, so left on screen is left in the ears) — and which way the source
 * lies on the floor (`dirX`, `dirY`), for a voice placed all round the head
 * (audio/around.ts: a footstep ahead or behind). Pure math: no Web Audio,
 * tested in tests/audio-spatial.test.ts.
 */
import { clamp, smoothstep } from "../core/math";

/** Metres per second. */
export const SPEED_OF_SOUND = 343;
/** Top of the audible band a nearby sound keeps (Hz). */
export const NEAR_CUTOFF = 18000;
/** Air absorption: the low-pass cutoff halves every this many metres (roughly). */
const AIR_HALF_DISTANCE = 9;
/** Far sounds never lose more than this (Hz): a distant shot is still a thud, not silence. */
const FAR_CUTOFF_MIN = 450;
/** Cutoff through a wall (Hz) and the gain it leaves. */
export const WALL_CUTOFF = 750;
export const WALL_GAIN = 0.42;

/** How a wall between muffles a sound: the low-pass it caps the sound at (Hz), and the gain it leaves. */
export interface Muffle {
  cutoff: number;
  gain: number;
}

/** The one muffle of any wall (a sound with none of its own: CUE_INFO `through`). */
export const WALL_MUFFLE: Readonly<Muffle> = { cutoff: WALL_CUTOFF, gain: WALL_GAIN };
/** Pan at the edge of the screen (a source half a screen width to the side). */
const PAN_AT_EDGE = 0.8;
const PAN_MAX = 0.9;

/** Seconds a sound takes to reach an ear `distance` metres away. */
export const distanceDelay = (distance: number): number => Math.max(0, distance) / SPEED_OF_SOUND;

/**
 * Loudness left after `distance` metres, for a sound that is half as loud at
 * `half` metres, fading smoothly to nothing between 70 % and 100 % of `max`.
 */
export function distanceGain(distance: number, half: number, max: number): number {
  const d = Math.max(0, distance);
  if (d >= max) return 0;
  return (1 / (1 + d / Math.max(1e-3, half))) * (1 - smoothstep(max * 0.7, max, d));
}

/** Low-pass cutoff (Hz) after `distance` metres of air. */
export const distanceCutoff = (distance: number): number =>
  clamp(NEAR_CUTOFF / (1 + Math.max(0, distance) / AIR_HALF_DISTANCE), FAR_CUTOFF_MIN, NEAR_CUTOFF);

/**
 * Stereo pan (-1 left .. 1 right) of a source `dx` metres right of the
 * listener, when the screen shows `viewWidth` metres across.
 */
export function panFor(dx: number, viewWidth: number): number {
  const half = Math.max(1, viewWidth / 2);
  return clamp((dx / half) * PAN_AT_EDGE, -PAN_MAX, PAN_MAX);
}

/** How a sound reaches the listener: when, how loud, how dark, from which side. */
export interface Placement {
  /** Seconds from now (the event's own delay plus the distance delay). */
  delay: number;
  /** Linear gain (distance and walls; the cue's own level is applied by the recipe). */
  gain: number;
  /** Low-pass cutoff (Hz). */
  cutoff: number;
  pan: number;
  distance: number;
  /** A wall stands between the source and the ear. */
  muffled: boolean;
  // appended (footsteps heard all round the head: audio/around.ts)
  /**
   * Which way the source lies from the ear, a unit vector on the floor: `dirX` toward the screen's right, `dirY`
   * toward its bottom (the world's +y). (0, 0): at the ear. `place` sets them; absent: a placement that never says.
   */
  dirX?: number;
  dirY?: number;
}

export const emptyPlacement = (): Placement => ({ delay: 0, gain: 1, cutoff: NEAR_CUTOFF, pan: 0, distance: 0, muffled: false, dirX: 0, dirY: 0 });

/** Reach of a sound: half as loud at `half` m, gone at `max` m. */
export interface Reach {
  readonly half: number;
  readonly max: number;
}

/**
 * An ear over the world rather than on it (base war's commander view: client/commander/zoom.ts `earOver`): what lies
 * `d` m off is heard as if `d / spread + lift` m off — the fight the view shows, however wide, as one heard from the
 * sky over it.
 */
export interface Spread {
  readonly spread: number;
  readonly lift: number;
}

/** A soldier's ear: every distance as it is. */
export const ON_THE_GROUND: Readonly<Spread> = { spread: 1, lift: 0 };

/**
 * Fill `out` for a source at (x, y) heard at (lx, ly). `blocked` says a wall
 * stands in between (the caller asks the sim's line-of-sight helpers), and
 * `wall` how it muffles this sound (the one muffle of any wall unless given);
 * `ear`, how far the ear's hearing spreads (an ear over the world: `Spread`).
 * Returns false when the sound is out of earshot (nothing to play).
 */
export function place(
  out: Placement,
  x: number,
  y: number,
  lx: number,
  ly: number,
  viewWidth: number,
  reach: Reach,
  blocked: boolean,
  extraDelay = 0,
  wall: Readonly<Muffle> = WALL_MUFFLE,
  ear: Readonly<Spread> = ON_THE_GROUND,
): boolean {
  const dx = x - lx;
  const dy = y - ly;
  const flat = Math.hypot(dx, dy);
  const d = flat / Math.max(1, ear.spread) + ear.lift;
  const g = distanceGain(d, reach.half, reach.max);
  if (g <= 1e-4) return false;
  out.distance = d;
  out.dirX = flat > 1e-6 ? dx / flat : 0;
  out.dirY = flat > 1e-6 ? dy / flat : 0;
  out.delay = extraDelay + distanceDelay(d);
  out.gain = blocked ? g * wall.gain : g;
  out.cutoff = blocked ? Math.min(wall.cutoff, distanceCutoff(d)) : distanceCutoff(d);
  out.pan = panFor(dx, viewWidth);
  out.muffled = blocked;
  return true;
}

/** A sound heard inside the head (the local player's own UI-like cues): no distance, centred. */
export function placeDirect(out: Placement, extraDelay = 0, pan = 0): Placement {
  out.distance = 0;
  out.delay = extraDelay;
  out.gain = 1;
  out.cutoff = NEAR_CUTOFF;
  out.pan = clamp(pan, -PAN_MAX, PAN_MAX);
  out.muffled = false;
  out.dirX = 0;
  out.dirY = 0;
  return out;
}

/**
 * How far a sound with `reach` is still heard at `threshold` linear gain or
 * more (through a wall when `blocked`): the sound pings' hearing range
 * (ui/ui-events.ts), so a ring appears where the audio still plays.
 */
export function hearingRange(reach: Reach, threshold: number, blocked: boolean): number {
  const k = blocked ? WALL_GAIN : 1;
  let lo = 0;
  let hi = reach.max;
  if (distanceGain(0, reach.half, reach.max) * k < threshold) return 0;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (distanceGain(mid, reach.half, reach.max) * k >= threshold) lo = mid;
    else hi = mid;
  }
  return lo;
}
