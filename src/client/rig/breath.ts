/**
 * The idle (the playtest round, docs/ROADMAP.md Phase 0b, and the owner again on 2026-10-07: "characters standing
 * still should have a subtle idle animation, very minimal"): a soldier standing still — not moving, turning its aim,
 * looking through a scope, firing, reloading or otherwise busy with its hands — breathes, sways and now and then
 * shifts its weight or glances aside.
 *
 * Drawn from overhead, so what shows is what moves across the floor (at play zoom a centimetre is under a pixel):
 * with each breath (12–16 a minute) the chest heaves forward and the shoulders rise and widen; the upper body sways a
 * centimetre in a slow wander, the gun riding it; every 8–12 s the weight goes over the other foot, the hips a couple
 * of centimetres across and the chest half that; once in 7–11 s the head glances aside and back. Seen when looked
 * for, never more than a pixel or so at play zoom.
 *
 * - The aim stays exact: the gun moves with the body but keeps pointing where the soldier aims (rig-arms.ts turns it
 *   onto the aim point from wherever its grip is); only its muzzle lifts a hair with each breath, which does not
 *   turn it on the floor. The sim's aim, the crosshair and the scope never move.
 * - Out of step between soldiers: the phase, the rate and the rhythm of the sway, the shifts and the glances come
 *   from the soldier's seed (its id).
 * - Crouched: slower and quieter. For a few seconds after a run: faster and deeper. A bearing breathes its own way
 *   (rig/bearing.ts `breath`: the Hollow's slow heave).
 * - It fades in after BREATH.after of standing still, over a couple of seconds, and out at once (within a fifth of a
 *   second) when the soldier moves, aims, fires or reloads.
 *
 * Cosmetic: only the rig's pose moves (client-side, the sim untouched). Allocation-free: a soldier's `Breath` and its
 * `BreathPose` are kept and written in place (rig/rig.ts).
 */
import { clamp01, lerp, smoothstep } from "../../core/math";
import { REDRAW_TIME } from "../../sim/content/items-legacy";
import type { ActionState } from "./actions";

export const BREATH = {
  /** Seconds of standing still before it fades in; how fast it fades in, and out (1/s). */
  after: 0.5,
  fadeIn: 1.4,
  fadeOut: 16,
  /** The aim turning faster than this (rad/s, eased) is aiming: no idle. */
  turn: 0.5,
  /** Breaths a minute: the slowest soldier's and the fastest's (by its seed). */
  rateMin: 12,
  rateMax: 16,
  /**
   * At the top of a breath (m): the chest's rise (the head and the gun ride it), the shoulders' more, the chest's
   * heave forward (the shoulders and arms ride it), each shoulder out to its side.
   */
  chest: 0.006,
  shoulders: 0.005,
  swell: 0.007,
  spread: 0.004,
  /** The muzzle up with each breath (rad: ~3 mm at the muzzle; it does not turn the gun on the floor). */
  swayPitch: 0.004,
  /** The upper body's sway (m, the gun riding it): a slow wander fore and aft and side to side, over 8–14 s (by its seed). */
  sway: 0.009,
  swayCycle: [8, 14],
  /** A weight shift: the hips over one foot (m; the chest half as far), a stance lasting about half a cycle of 16–24 s. */
  shift: 0.024,
  shiftCycle: [16, 24],
  /** A glance aside: how far the head turns (rad), for how long (s), once in 7–11 s (by its seed). */
  glance: 0.18,
  glanceTime: 1.6,
  glanceEvery: [7, 11],
  /** Crouched: its rate and its size by these. */
  crouchRate: 0.8,
  crouchSize: 0.6,
  /** A run (0..1) builds exertion over `build` s, which eases off over `recover` s: up to this much faster and deeper. */
  build: 3,
  recover: 6,
  exertRate: 0.5,
  exertSize: 0.8,
} as const;

/** A soldier's breathing: kept by its rig. */
export interface Breath {
  /** Seconds it has stood still and idle. */
  still: number;
  /** How much it shows (0..1): eased in after BREATH.after, out at once. */
  weight: number;
  /** Out of breath after a run (0..1). */
  exertion: number;
  /** Where in a breath it is (rad), advancing at its rate: NaN until its seed places it. */
  phase: number;
}

export const createBreath = (): Breath => ({ still: 0, weight: 0, exertion: 0, phase: Number.NaN });

/** What the idle adds to the pose this frame (metres in the soldier's frame — forward along the aim, right across it —, radians). */
export interface BreathPose {
  /** Up: the chest (the head and the hands ride it). */
  lift: number;
  /** Up: the shoulders, on top of the chest's lift. */
  shoulders: number;
  /** Forward: the chest's heave. */
  swell: number;
  /** Out: each shoulder, along the shoulders' line. */
  spread: number;
  /** The gun's pitch (muzzle up +). */
  gunPitch: number;
  /** The upper body's sway (the gun riding it): forward, and right. */
  swayFwd: number;
  swaySide: number;
  /** Sideways (+ right): the hips over one foot. */
  hipShift: number;
  /** The head's turn (+ toward +y from the aim). */
  glance: number;
}

export const breathPose = (): BreathPose => ({ lift: 0, shoulders: 0, swell: 0, spread: 0, gunPitch: 0, swayFwd: 0, swaySide: 0, hipShift: 0, glance: 0 });

/** What the rig says of the soldier this frame. */
export interface BreathInput {
  dt: number;
  /** Interpolated sim time (s): the sway's, the shifts' and the glances' clock. */
  time: number;
  /** Standing still, its aim still, with idle hands (not moving, aiming, firing, reloading, switching …). */
  idle: boolean;
  /** How much of a run it is at (0..1: rig.ts's `run`). */
  run: number;
  /** How far down it is (0..1, eased: crouch.ts). */
  crouch: number;
  /** The soldier's seed (0..1: SoldierRig.seed). */
  seed: number;
  /** Its bearing's own breath (rig/bearing.ts `breath`): its rate and its size by these (absent: 1). */
  rate?: number;
  size?: number;
}

const TAU = Math.PI * 2;
/** Another stable 0..1 from a seed (the rate, the sway's, the shifts', the glances'). */
const reseed = (seed: number, k: number): number => {
  const h = Math.sin(seed * 91.7 + k * 17.3) * 43758.5453;
  return h - Math.floor(h);
};

/** Move a soldier's breathing on by `inp.dt` and write what it adds to the pose into `out` (returned). */
export function stepBreath(b: Breath, inp: BreathInput, out: BreathPose): BreathPose {
  const dt = Math.max(0, inp.dt);
  if (Number.isNaN(b.phase)) b.phase = inp.seed * TAU;
  b.still = inp.idle ? b.still + dt : 0;
  const target = inp.idle && b.still >= BREATH.after ? 1 : 0;
  b.weight += (target - b.weight) * (1 - Math.exp(-(target > b.weight ? BREATH.fadeIn : BREATH.fadeOut) * dt));
  if (target === 0 && b.weight < 1e-4) b.weight = 0;
  const run = clamp01(inp.run);
  b.exertion = run > 0.5 ? Math.min(1, b.exertion + (run * dt) / BREATH.build) : Math.max(0, b.exertion - dt / BREATH.recover);
  const c = clamp01(inp.crouch);
  const rate = lerp(BREATH.rateMin, BREATH.rateMax, reseed(inp.seed, 1)) * (1 + (BREATH.crouchRate - 1) * c) * (1 + BREATH.exertRate * b.exertion) * (inp.rate ?? 1);
  b.phase = (b.phase + (TAU * rate * dt) / 60) % TAU;
  return breathAt(b, inp.time, inp.seed, c, out, inp.size ?? 1);
}

/** What `b`'s idle adds to the pose at `time` (s), for a soldier of `seed`, `crouch` down (0..1), its bearing's `scale`. */
export function breathAt(b: Readonly<Breath>, time: number, seed: number, crouch: number, out: BreathPose, scale = 1): BreathPose {
  const w = b.weight;
  if (w <= 0) {
    out.lift = out.shoulders = out.swell = out.spread = out.gunPitch = out.swayFwd = out.swaySide = out.hipShift = out.glance = 0;
    return out;
  }
  const quiet = 1 + (BREATH.crouchSize - 1) * clamp01(crouch);
  const size = w * quiet * (1 + BREATH.exertSize * b.exertion) * scale;
  const breath = Math.sin(Number.isNaN(b.phase) ? seed * TAU : b.phase);
  out.lift = BREATH.chest * breath * size;
  out.shoulders = BREATH.shoulders * breath * size;
  out.swell = BREATH.swell * breath * size;
  out.spread = BREATH.spread * breath * size;
  const s2 = reseed(seed, 3) * TAU;
  out.gunPitch = BREATH.swayPitch * size * (0.8 * breath + 0.2 * Math.sin(TAU * 0.23 * time + s2));
  // The upper body wanders slowly (two waves out of step on each axis, their periods its own), quieter crouched.
  const cycle = lerp(BREATH.swayCycle[0], BREATH.swayCycle[1], reseed(seed, 2));
  const sway = BREATH.sway * w * quiet * scale;
  const s1 = reseed(seed, 9) * TAU;
  out.swayFwd = sway * (0.7 * Math.sin((TAU * time) / cycle + s1) + 0.3 * Math.sin((TAU * time * 2.3) / cycle + s2));
  out.swaySide = sway * (0.7 * Math.cos((TAU * time * 0.83) / cycle + s2) + 0.3 * Math.sin((TAU * time * 1.9) / cycle + s1));
  // The weight on one foot, then the other: a stance holds, a shift takes about a second.
  const shiftCycle = lerp(BREATH.shiftCycle[0], BREATH.shiftCycle[1], reseed(seed, 4));
  const side = smoothstep(-0.15, 0.15, Math.sin((TAU * time) / shiftCycle + reseed(seed, 5) * TAU)) * 2 - 1;
  out.hipShift = BREATH.shift * side * w * quiet;
  // Now and then a glance aside and back (a smooth bump), to one side or the other.
  const every = lerp(BREATH.glanceEvery[0], BREATH.glanceEvery[1], reseed(seed, 6));
  const t = time + reseed(seed, 7) * every;
  const n = Math.floor(t / every);
  const u = (t - n * every) / BREATH.glanceTime;
  const bump = u < 1 ? Math.sin(Math.PI * u) ** 2 : 0;
  out.glance = BREATH.glance * bump * (reseed(seed + n, 8) < 0.5 ? -1 : 1) * w;
  return out;
}

/** How long after a shot, and a swing, the hands still count as busy (s): a burst's next round comes sooner. */
const BUSY_AFTER = { shot: 0.12, melee: 0.6 } as const;

/**
 * The hands are at something — a reload, a switch, a round just fired, a
 * swing, a grenade pinned or thrown, a charge, a toggle — so it does not
 * breathe idly.
 */
export function handsBusy(a: Readonly<ActionState>, time: number, grenadeHold: number): boolean {
  if (a.reload || a.pin || a.charge || grenadeHold > 0) return true;
  if (a.draw && time < a.draw.at + a.draw.dur) return true;
  if (a.toggle && time < a.toggle.at + a.toggle.dur) return true;
  if (a.kit && time < a.kit.at + a.kit.dur) return true;
  if (a.shot && time - a.shot.at < BUSY_AFTER.shot) return true;
  if (a.melee && time - a.melee.at < BUSY_AFTER.melee) return true;
  return a.thrown !== null && time - a.thrown.at < REDRAW_TIME;
}
