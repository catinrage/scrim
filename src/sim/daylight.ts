/**
 * The day's light as the sim knows it (sim-side since the sim boundary, M3.2):
 * where the sun or the moon stands at each hour and how bright it is, and the
 * rules that follow — how dark it is (`darknessAt`: what a flare shows, when
 * lamps and bots' flashlights come on), how much of the light is the moon's
 * (`moonShareAt`) and how dark the night is past the lights (`gloomAt`: who
 * is seen in the dark, sim/dark-sight.ts).
 *
 * `DAY_KEYS` are the hours the day is drawn between: 12 noon, 18 golden hour,
 * 0 night; any hour in between is an eased blend of the two keys round it.
 * The client's sky (client/sky.ts) adds each key's look — the sky's and the
 * ground's colours, the shadows' softness, the heat, the exposure — and
 * draws with the same blend (`daySpan`), so the picture and the rules agree.
 *
 * Pure and deterministic (smath): the same numbers in every engine.
 */
import { lerp } from "../core/math";
import * as smath from "../core/smath";

/** One hour the day is drawn between. */
export interface DayKey {
  readonly hour: number;
  /** The sun's (at night the moon's) elevation (radians). */
  readonly elevation: number;
  /** Its radiance, HDR (r, g, b). */
  readonly sun: readonly [number, number, number];
  /** How much of this key's light is the moon's (1 at night, 0 by day): what the moonlight scales. */
  readonly moon: number;
}

const DEG = Math.PI / 180;

const NIGHT = { elevation: 50 * DEG, sun: [0.042, 0.064, 0.13], moon: 1 } as const;
const GOLDEN = { elevation: 22 * DEG, sun: [2.1, 1.0, 0.22], moon: 0 } as const;
const DUSK = { elevation: 9 * DEG, sun: [0.55, 0.16, 0.07], moon: 0 } as const;
const NOON = { elevation: 72 * DEG, sun: [0.74, 0.63, 0.42], moon: 0 } as const;

export const DAY_KEYS: readonly DayKey[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.8, ...NIGHT },
  { hour: 5.8, ...DUSK },
  { hour: 7, ...GOLDEN },
  { hour: 9.5, ...NOON, elevation: 50 * DEG },
  { hour: 12, ...NOON },
  { hour: 15.5, ...NOON, elevation: 45 * DEG },
  { hour: 18, ...GOLDEN },
  { hour: 19.2, ...DUSK },
  { hour: 20.2, ...NIGHT },
  { hour: 24, ...NIGHT },
];

/** The hour a match opens at when nobody says: golden hour. */
export const DEFAULT_HOUR = 18;
/** The moon's light when nobody says: a full moon, the night as it always was. */
export const FULL_MOON = 1;

/** Wrap hours into [0, 24). */
export const wrapHours = (h: number): number => ((h % 24) + 24) % 24;

/** The hours from `from` to `to` the short way round the clock (−12..12). */
export const hoursBetween = (from: number, to: number): number => ((((to - from) % 24) + 36) % 24) - 12;

/** Where an hour falls among the keys: the index of the key before it, how far toward the next (eased), the hour wrapped. */
export interface DaySpan {
  /** The key before the hour (the one after it is `i + 1`). */
  i: number;
  /** 0..1 between the two, eased so the light never changes speed abruptly at a key. */
  t: number;
  /** The hour, wrapped into [0, 24). */
  h: number;
}

/** The two keys round an hour and how far between them. Writes into `out` when given. */
export function daySpan(hours: number, out: DaySpan = { i: 0, t: 0, h: 0 }): DaySpan {
  const h = wrapHours(hours);
  let i = 0;
  while (i < DAY_KEYS.length - 2 && DAY_KEYS[i + 1]!.hour <= h) i++;
  const a = DAY_KEYS[i]!;
  const b = DAY_KEYS[i + 1]!;
  const t = b.hour > a.hour ? (h - a.hour) / (b.hour - a.hour) : 0;
  out.i = i;
  out.t = t * t * (3 - 2 * t);
  out.h = h;
  return out;
}

const span: DaySpan = { i: 0, t: 0, h: 0 };

/** The last hour `darknessAt` was asked for and its answer (many ask every tick and every frame, for the same hour). */
let darkHours = Number.NaN;
let darkValue = 0;

/** 0 in daylight .. 1 at night: the light the sun (or the moon) still throws on the ground, turned round. */
export function darknessAt(hours: number): number {
  if (hours === darkHours) return darkValue;
  const { i, t } = daySpan(hours, span);
  const a = DAY_KEYS[i]!;
  const b = DAY_KEYS[i + 1]!;
  const lum = lerp(a.sun[0], b.sun[0], t) * 0.3 + lerp(a.sun[1], b.sun[1], t) * 0.59 + lerp(a.sun[2], b.sun[2], t) * 0.11;
  const up = smath.sin(lerp(a.elevation, b.elevation, t));
  darkHours = hours;
  darkValue = Math.min(1, Math.max(0, 1 - (lum * Math.max(up, 0) - 0.06) / 0.3));
  return darkValue;
}

/** How much of the light at this hour is the moon's (0 by day .. 1 at night; dusk and dawn between). */
export function moonShareAt(hours: number): number {
  const { i, t } = daySpan(hours, span);
  return lerp(DAY_KEYS[i]!.moon, DAY_KEYS[i + 1]!.moon, t);
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * How dark the night is beyond what the lamps show (0 by day or under a full moon .. 1 on a moonless night): the
 * sim's `rules.gloom` (sim/dark-sight.ts: a soldier is seen only as far as the light on it shows it). Linear in the
 * moonlight, gentler than the light's curve: a half moon still shows a soldier 10 m off, the darkest night 5 m.
 */
export function gloomAt(hours: number, moonlight: number): number {
  return moonShareAt(hours) * (1 - clamp01(moonlight));
}

/** Darkness from which bots carry their flashlights on: dusk to dawn. */
export const FLASHLIGHT_DARKNESS = 0.7;

/** Bots carry their flashlights on at this hour (the sim's `rules.botFlashlights`). */
export const flashlightsAt = (hours: number): boolean => darknessAt(hours) >= FLASHLIGHT_DARKNESS;
