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
 * The ground term is the sunlit sand bouncing light back up: it is what makes
 * a wall face in shadow glow warm (floors facing the sky do not see it).
 */
import type { RGB } from "../core/math";
import { lerp } from "../core/math";
import type { SkyView } from "../render/frame";

interface SkyKey {
  hour: number;
  /** Sun elevation and azimuth (radians; azimuth is the world angle the light comes FROM, y down). */
  elevation: number;
  azimuth: number;
  /** Sun (or moon) radiance, HDR. */
  sun: RGB;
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

type Key = Omit<SkyKey, "hour">;

const NIGHT: Key = {
  elevation: 50 * DEG,
  azimuth: -70 * DEG,
  sun: [0.042, 0.064, 0.13],
  sky: [0.018, 0.026, 0.055],
  ground: [0.006, 0.007, 0.011],
  covered: 0.6,
  softness: 0.05,
  heat: 0,
  exposure: 1.35,
};
const GOLDEN: Key = {
  elevation: 22 * DEG,
  azimuth: AZ,
  sun: [2.1, 1.0, 0.22],
  sky: [0.15, 0.125, 0.235],
  ground: [0.26, 0.14, 0.05],
  covered: 0.42,
  softness: 0.035,
  heat: 0,
  exposure: 1.0,
};
const DUSK: Key = {
  ...GOLDEN,
  elevation: 9 * DEG,
  sun: [0.55, 0.16, 0.07],
  sky: [0.06, 0.045, 0.13],
  ground: [0.06, 0.03, 0.015],
  softness: 0.045,
  exposure: 1.2,
};
const NOON: Key = {
  elevation: 72 * DEG,
  azimuth: AZ + 10 * DEG,
  sun: [0.74, 0.63, 0.42],
  sky: [0.12, 0.135, 0.18],
  ground: [0.2, 0.155, 0.095],
  covered: 0.38,
  softness: 0.022,
  heat: 1,
  exposure: 0.88,
};

const KEYS: readonly SkyKey[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.8, ...NIGHT },
  { hour: 5.8, ...DUSK, azimuth: AZ + 180 * DEG },
  { hour: 7, ...GOLDEN, azimuth: AZ + 180 * DEG },
  { hour: 9.5, ...NOON, elevation: 50 * DEG, azimuth: AZ + 110 * DEG, heat: 0.3 },
  { hour: 12, ...NOON },
  { hour: 15.5, ...NOON, elevation: 45 * DEG, azimuth: AZ + 20 * DEG, heat: 0.5 },
  { hour: 18, ...GOLDEN },
  { hour: 19.2, ...DUSK },
  { hour: 20.2, ...NIGHT },
  { hour: 24, ...NIGHT },
];

export const TIME_PRESETS = { noon: 12, golden: 18, night: 0 } as const;
export type TimePreset = keyof typeof TIME_PRESETS;

/** a → b by t, written into `out` (the frame's sky is refilled in place: no garbage per frame). */
function mix3(out: [number, number, number], a: RGB, b: RGB, t: number): RGB {
  out[0] = lerp(a[0], b[0], t);
  out[1] = lerp(a[1], b[1], t);
  out[2] = lerp(a[2], b[2], t);
  return out;
}

/** Wrap hours into [0, 24). */
export const wrapHours = (h: number): number => ((h % 24) + 24) % 24;

/** The two keys around an hour and how far between them (one reused object: read it before the next call). */
const span: { a: SkyKey; b: SkyKey; t: number; h: number } = { a: KEYS[0]!, b: KEYS[1]!, t: 0, h: 0 };

function keysAt(hours: number): { a: SkyKey; b: SkyKey; t: number; h: number } {
  const h = wrapHours(hours);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]!.hour <= h) i++;
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const t = b.hour > a.hour ? (h - a.hour) / (b.hour - a.hour) : 0;
  span.a = a;
  span.b = b;
  // Ease between keys so the light never changes speed abruptly at a key.
  span.t = t * t * (3 - 2 * t);
  span.h = h;
  return span;
}

/** Sky for an hour of the day (wraps at 24). Writes into `out` when given. */
export function skyAt(hours: number, out?: SkyView): SkyView {
  const { a, b, t, h } = keysAt(hours);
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
    aoStrength: 0.6,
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
  sky.sunColor = mix3(sky.sunColor as [number, number, number], a.sun, b.sun, t);
  sky.skyColor = mix3(sky.skyColor as [number, number, number], a.sky, b.sky, t);
  sky.groundColor = mix3(sky.groundColor as [number, number, number], a.ground, b.ground, t);
  sky.coveredAmbient = lerp(a.covered, b.covered, t);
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

/** Scratch sky for darkness() and the last hour it was asked for (several systems ask every frame, for the same hour). */
const darkSky = skyAt(0);
let darkHours = Number.NaN;
let darkValue = 0;

/** 0 in daylight .. 1 at night: lamps glow, moths come out, floodlights switch on before it. */
export function darkness(hours: number): number {
  if (hours === darkHours) return darkValue;
  const s = skyAt(hours, darkSky);
  const lum = s.sunColor[0] * 0.3 + s.sunColor[1] * 0.59 + s.sunColor[2] * 0.11;
  darkHours = hours;
  darkValue = Math.min(1, Math.max(0, 1 - (lum * Math.max(s.sunDir[2], 0) - 0.06) / 0.3));
  return darkValue;
}

/** Sun elevation (degrees) at an hour, without a new sky per call. */
export function sunElevation(hours: number): number {
  return (Math.asin(skyAt(hours, darkSky).sunDir[2]) * 180) / Math.PI;
}
