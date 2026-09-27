/**
 * Time of day → sun, sky and environment (PLAN §3 "Light"). Owned by the
 * world+light track, which tunes these presets in M1. Hours: 12 noon,
 * 18 golden hour (the default), 0 night.
 */
import type { RGB } from "../core/math";
import { lerp } from "../core/math";
import type { SkyView } from "../render/frame";

interface SkyKey {
  hour: number;
  /** Sun elevation and azimuth (radians; azimuth is the world angle the light comes FROM). */
  elevation: number;
  azimuth: number;
  sun: RGB;
  sky: RGB;
  ground: RGB;
  covered: number;
  heat: number;
}

const DEG = Math.PI / 180;
/** Light from the upper-left of the screen (north-west), so shadows fall toward the lower right. */
const AZ = -135 * DEG;

const NIGHT: Omit<SkyKey, "hour"> = {
  elevation: 48 * DEG,
  azimuth: AZ + 30 * DEG,
  sun: [0.1, 0.14, 0.26],
  sky: [0.03, 0.045, 0.09],
  ground: [0.012, 0.012, 0.018],
  covered: 0.5,
  heat: 0,
};
const GOLDEN: Omit<SkyKey, "hour"> = {
  elevation: 22 * DEG,
  azimuth: AZ,
  sun: [1.7, 1.08, 0.58],
  sky: [0.16, 0.16, 0.27],
  ground: [0.17, 0.11, 0.06],
  covered: 0.45,
  heat: 0,
};
const NOON: Omit<SkyKey, "hour"> = {
  elevation: 72 * DEG,
  azimuth: AZ + 10 * DEG,
  sun: [0.92, 0.87, 0.78],
  sky: [0.15, 0.18, 0.25],
  ground: [0.15, 0.12, 0.08],
  covered: 0.4,
  heat: 0.35,
};

const KEYS: readonly SkyKey[] = [
  { hour: 0, ...NIGHT },
  { hour: 5, ...NIGHT },
  { hour: 7, ...GOLDEN, azimuth: AZ + 180 * DEG },
  { hour: 9.5, ...NOON, elevation: 50 * DEG, azimuth: AZ + 90 * DEG, heat: 0.1 },
  { hour: 12, ...NOON },
  { hour: 15.5, ...NOON, elevation: 45 * DEG, heat: 0.15 },
  { hour: 18, ...GOLDEN },
  { hour: 20, ...NIGHT },
  { hour: 24, ...NIGHT },
];

export const TIME_PRESETS = { noon: 12, golden: 18, night: 0 } as const;
export type TimePreset = keyof typeof TIME_PRESETS;

const mix3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Sky for an hour of the day (wraps at 24). */
export function skyAt(hours: number, out?: SkyView): SkyView {
  const h = ((hours % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]!.hour <= h) i++;
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const t = b.hour > a.hour ? (h - a.hour) / (b.hour - a.hour) : 0;
  const el = lerp(a.elevation, b.elevation, t);
  const az = a.azimuth + (((b.azimuth - a.azimuth + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * t;
  const c = Math.cos(el);
  const sky: SkyView = out ?? {
    sunDir: [0, 0, 1],
    sunColor: [1, 1, 1],
    sunSoftness: 1,
    skyColor: [0, 0, 0],
    groundColor: [0, 0, 0],
    coveredAmbient: 0.5,
    aoStrength: 0.55,
    timeOfDay: h,
    windX: 0.6,
    windY: 0.25,
    gust: 0.3,
    heat: 0,
  };
  sky.sunDir = [Math.cos(az) * c, Math.sin(az) * c, Math.sin(el)];
  sky.sunColor = mix3(a.sun, b.sun, t);
  sky.skyColor = mix3(a.sky, b.sky, t);
  sky.groundColor = mix3(a.ground, b.ground, t);
  sky.coveredAmbient = lerp(a.covered, b.covered, t);
  sky.heat = lerp(a.heat, b.heat, t);
  sky.timeOfDay = h;
  return sky;
}
