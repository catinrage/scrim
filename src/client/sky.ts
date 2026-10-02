/**
 * Time of day → sun, sky and environment (PLAN §3 "Light"). Owned by the
 * world+light track. Hours: 12 noon, 18 golden hour (the default), 0 night;
 * any hour in between is a blend of the keys below, so the sandbox slider is
 * continuous.
 *
 * Tuning notes (M1): the composite runs ACES then gamma, which bleaches any
 * colour pushed past ~1.0 linear. So sunlit sand is kept around 0.5–0.7
 * linear: golden hour stays a saturated orange, noon stays sand-coloured
 * rather than white, and shadows (lit only by the sky) read violet at golden
 * hour and cool grey at noon. Night is a dim cold moon; lamps carry it.
 * The sandbox's moonlight (settings.moonlight, 0..1) scales the moon and the
 * night sky's ambient: at 1 the night is as it always was, at 0 only a faint
 * starlight (STARLIGHT) is left and lamps, flashlights, fires and flashes
 * show the world. Only the night keys carry the moon (`moon`), so the day is
 * untouched and dusk and dawn blend into the darker night.
 * The ground term is the sunlit sand bouncing light back up: it is what makes
 * a wall face in shadow glow warm (floors facing the sky do not see it).
 *
 * Where the sun stands at each hour, how bright it is and how much of the
 * light is the moon's are the sim's (sim/daylight.ts DAY_KEYS: the darkness
 * and the gloom are its rules); this file adds each key's look and draws with
 * the sim's own blend, and passes the sim's `darkness`, `gloomAt` and
 * `moonShare` on to the systems that light by them.
 */
import type { RGB } from "../core/math";
import { lerp } from "../core/math";
import type { SkyView } from "../render/frame";
import { DAY_KEYS, darknessAt, daySpan, FULL_MOON, gloomAt, moonShareAt, wrapHours, type DayKey, type DaySpan } from "../sim/daylight";

export { FULL_MOON, gloomAt, wrapHours };

/** A key of the day as the sky draws it: the sim's (its hour, the sun's elevation and radiance, the moon's share) and its look. */
interface SkyKey extends DayKey {
  /** Sun azimuth (radians): the world angle the light comes FROM, y down. */
  azimuth: number;
  /** Hemisphere ambient: from the sky above, and bounced off the ground below. */
  sky: RGB;
  ground: RGB;
  /** Fraction of sky light still reaching covered floors. */
  covered: number;
  /** Penumbra: tangent of the sun's apparent half-angle, widened for looks. */
  softness: number;
  /** Heat shimmer 0..1. */
  heat: number;
  /** Eye adaptation: the exposure the eye settles on out in the open. */
  exposure: number;
}

const DEG = Math.PI / 180;
/** Evening light from the upper left of the screen (north-west), so shadows fall toward the lower right. */
const AZ = -135 * DEG;

/** A key's look: what the sky adds to the sim's key. */
type Look = Omit<SkyKey, keyof DayKey>;

const NIGHT: Look = {
  azimuth: -70 * DEG,
  sky: [0.018, 0.026, 0.055],
  ground: [0.006, 0.007, 0.011],
  covered: 0.6,
  softness: 0.05,
  heat: 0,
  exposure: 1.35,
};
const GOLDEN: Look = {
  azimuth: AZ,
  sky: [0.15, 0.125, 0.235],
  ground: [0.26, 0.14, 0.05],
  covered: 0.42,
  softness: 0.035,
  heat: 0,
  exposure: 1.0,
};
const DUSK: Look = {
  ...GOLDEN,
  sky: [0.06, 0.045, 0.13],
  ground: [0.06, 0.03, 0.015],
  softness: 0.045,
  exposure: 1.2,
};
const NOON: Look = {
  azimuth: AZ + 10 * DEG,
  sky: [0.12, 0.135, 0.18],
  ground: [0.2, 0.155, 0.095],
  covered: 0.38,
  softness: 0.022,
  heat: 1,
  exposure: 0.88,
};

/** The looks of the day's keys, in the sim's order (each names its key's hour: checked as the keys are joined). */
const LOOKS: readonly (Look & { readonly hour: number })[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.8, ...NIGHT },
  { hour: 5.8, ...DUSK, azimuth: AZ + 180 * DEG },
  { hour: 7, ...GOLDEN, azimuth: AZ + 180 * DEG },
  { hour: 9.5, ...NOON, azimuth: AZ + 110 * DEG, heat: 0.3 },
  { hour: 12, ...NOON },
  { hour: 15.5, ...NOON, azimuth: AZ + 20 * DEG, heat: 0.5 },
  { hour: 18, ...GOLDEN },
  { hour: 19.2, ...DUSK },
  { hour: 20.2, ...NIGHT },
  { hour: 24, ...NIGHT },
];

const KEYS: readonly SkyKey[] = DAY_KEYS.map((day, i) => {
  const look = LOOKS[i];
  if (!look || look.hour !== day.hour || LOOKS.length !== DAY_KEYS.length) throw new Error(`The sky has no look for the day's key at ${day.hour} h (client/sky.ts LOOKS follows sim/daylight.ts DAY_KEYS)`);
  return { ...look, ...day };
});

export const TIME_PRESETS = { noon: 12, golden: 18, night: 0 } as const;
export type TimePreset = keyof typeof TIME_PRESETS;

/** a × ka → b × kb by t, written into `out` (the frame's sky is refilled in place: no garbage per frame). */
function mix3(out: [number, number, number], a: RGB, b: RGB, t: number, ka = 1, kb = 1): RGB {
  out[0] = lerp(a[0] * ka, b[0] * kb, t);
  out[1] = lerp(a[1] * ka, b[1] * kb, t);
  out[2] = lerp(a[2] * ka, b[2] * kb, t);
  return out;
}

/** What is left of the night's light with no moon at all: a faint starlight, so the world is not pure black. */
export const STARLIGHT = 0.07;

/** How strongly wall bases, corners and alleys darken the ambient (SkyView.aoStrength), at every hour. */
export const AO_STRENGTH = 0.6;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** The moon's light at the slider's `moonlight` (0..1): squared, so the slider reads evenly (half way looks half as bright). */
const moonCurve = (moonlight: number): number => clamp01(moonlight) ** 2;

/** The night's light at `moonlight` (0..1) as a share of the full moon's: STARLIGHT at 0, 1 at 1. */
export const nightLight = (moonlight: number): number => STARLIGHT + (1 - STARLIGHT) * moonCurve(moonlight);

/** The factor a key's light takes at `moonlight`: its moonlit share scaled, the rest (the sun's) untouched. */
const keyScale = (k: SkyKey, moonlight: number): number => 1 - k.moon * (1 - nightLight(moonlight));

/** The two keys around an hour and how far between them (one reused object: read it before the next call): the sim's blend. */
const at: DaySpan = { i: 0, t: 0, h: 0 };
const span: { a: SkyKey; b: SkyKey; t: number; h: number } = { a: KEYS[0]!, b: KEYS[1]!, t: 0, h: 0 };

function keysAt(hours: number): { a: SkyKey; b: SkyKey; t: number; h: number } {
  daySpan(hours, at);
  span.a = KEYS[at.i]!;
  span.b = KEYS[at.i + 1]!;
  span.t = at.t;
  span.h = at.h;
  return span;
}

/**
 * Sky for an hour of the day (wraps at 24). Writes into `out` when given. `moonlight` (0..1, the sandbox's: FULL_MOON
 * by default) scales the moon and the night sky's ambient; the day's keys are untouched.
 */
export function skyAt(hours: number, out?: SkyView, moonlight = FULL_MOON): SkyView {
  const { a, b, t, h } = keysAt(hours);
  const ka = keyScale(a, moonlight);
  const kb = keyScale(b, moonlight);
  const el = lerp(a.elevation, b.elevation, t);
  const az = a.azimuth + (((b.azimuth - a.azimuth + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * t;
  const c = Math.cos(el);
  const sky: SkyView = out ?? {
    sunDir: [0, 0, 1],
    sunColor: [1, 1, 1],
    sunSoftness: 0.03,
    skyColor: [0, 0, 0],
    groundColor: [0, 0, 0],
    coveredAmbient: 0.5,
    aoStrength: AO_STRENGTH,
    timeOfDay: h,
    windX: 0.6,
    windY: 0.25,
    gust: 0.3,
    heat: 0,
  };
  const dir = sky.sunDir as [number, number, number];
  dir[0] = Math.cos(az) * c;
  dir[1] = Math.sin(az) * c;
  dir[2] = Math.sin(el);
  sky.sunColor = mix3(sky.sunColor as [number, number, number], a.sun, b.sun, t, ka, kb);
  sky.skyColor = mix3(sky.skyColor as [number, number, number], a.sky, b.sky, t, ka, kb);
  sky.groundColor = mix3(sky.groundColor as [number, number, number], a.ground, b.ground, t, ka, kb);
  sky.coveredAmbient = lerp(a.covered, b.covered, t);
  // (Said every time, so a sky drawn for a night eye — client/night-eye.ts — is this hour's again the frame after.)
  sky.aoStrength = AO_STRENGTH;
  sky.sunSoftness = lerp(a.softness, b.softness, t);
  sky.heat = lerp(a.heat, b.heat, t);
  sky.timeOfDay = h;
  return sky;
}

/** The exposure the eye settles on out in the open at this hour (eye adaptation starts from it). */
export function skyExposure(hours: number): number {
  const { a, b, t } = keysAt(hours);
  return lerp(a.exposure, b.exposure, t);
}

/** How much of the light at this hour is the moon's (0 by day .. 1 at night; dusk and dawn between): the sim's. */
export const moonShare = moonShareAt;

/** The share of the full moon's light the scene has at this hour and moonlight (1 by day, or under a full moon). */
export function moonScale(hours: number, moonlight: number): number {
  return 1 - moonShare(hours) * (1 - nightLight(moonlight));
}

/**
 * 0 in daylight .. 1 at night: lamps glow, moths come out, floodlights switch on before it. The sim's rule
 * (sim/daylight.ts: `rules.dark` is it at the match's hour), so what is drawn and what the sim judges agree.
 */
export const darkness = darknessAt;

/** Scratch sky for sunElevation(). */
const scratchSky = skyAt(0);

/** Sun elevation (degrees) at an hour, without a new sky per call. */
export function sunElevation(hours: number): number {
  return (Math.asin(skyAt(hours, scratchSky).sunDir[2]) * 180) / Math.PI;
}
