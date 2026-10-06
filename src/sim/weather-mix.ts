/**
 * The weather's mix (weather round; sim-side since the sim boundary, M3.2):
 * what a preset brings, how the sky gets there without a pop, what builds up
 * on the ground, and the rules that follow. Pure and deterministic (smath):
 * the sim eases its own weather with these, tick by tick
 * (sim/environment.ts), and the client draws what the sim holds
 * (client/weather.ts presents it; it re-exports these names).
 *
 * - **Presets** (`WEATHER_LOOK`): clear, windy, mist, rain, storm (rain,
 *   thunder and a strong wind), snow and blizzard (snow, a strong wind,
 *   little to see), each scaled by an intensity; the wind has its own
 *   strength and direction (a preset's own is `PRESET_WIND`).
 * - **Blending** (`stepMix`): every part eases toward its target at its own
 *   pace (mist rolls in slowly, rain starts in a few seconds), so changing
 *   the weather never pops.
 * - **The ground** (`stepGround`) keeps a memory: rain wets it over half a
 *   minute, puddles gather in low spots over a couple of minutes and dry
 *   slowly after; snow builds up and melts (rain melts it fast).
 * - **Rules** (`rulesOf`): the wind, the visibility (Koschmieder: the
 *   distance at which the air's extinction leaves 2 % of a thing's contrast,
 *   3.912 / σ), how far bots hear running footsteps, and what damps a fire —
 *   the same numbers the GPU's eye row and the fog of war use.
 */
import { clamp01, damp, smoothstep } from "../core/math";
import * as smath from "../core/smath";
import type { SimRules } from "./state";
import { CLEAR_VISIBILITY, DEFAULT_WIND, DEFAULT_WIND_SPEED } from "./weather";

export type WeatherKind = "clear" | "windy" | "mist" | "rain" | "storm" | "snow" | "blizzard";
export const WEATHER_KINDS: readonly WeatherKind[] = ["clear", "windy", "mist", "rain", "storm", "snow", "blizzard"];

/** What a preset brings at full intensity, each 0..1. */
export interface WeatherLook {
  /** How hard it rains / snows. */
  rain: number;
  snow: number;
  /** Ground mist and fog. */
  mist: number;
  /** Thunder and lightning. */
  storm: number;
  /** Cloud cover: the sun dims, shadows soften, the light cools. */
  overcast: number;
}

export const WEATHER_LOOK: Readonly<Record<WeatherKind, WeatherLook>> = {
  clear: { rain: 0, snow: 0, mist: 0, storm: 0, overcast: 0 },
  windy: { rain: 0, snow: 0, mist: 0, storm: 0, overcast: 0.2 },
  mist: { rain: 0, snow: 0, mist: 1, storm: 0, overcast: 0.38 },
  rain: { rain: 1, snow: 0, mist: 0.15, storm: 0, overcast: 1 },
  storm: { rain: 1, snow: 0, mist: 0.22, storm: 1, overcast: 1 },
  snow: { rain: 0, snow: 1, mist: 0.1, storm: 0, overcast: 1 },
  blizzard: { rain: 0, snow: 1, mist: 0.35, storm: 0, overcast: 1 },
};

/** The wind each preset brings (m/s): picking a preset moves the wind slider here. */
export const PRESET_WIND: Readonly<Record<WeatherKind, number>> = {
  clear: DEFAULT_WIND_SPEED,
  windy: 9,
  mist: 0.8,
  rain: 3.5,
  storm: 11,
  snow: 2.5,
  blizzard: 14,
};

/** The strongest wind the panel offers (m/s): a full gale. */
export const MAX_WIND = 18;
/** The strongest wind the sim takes (m/s; an action's target is held to it). */
export const WIND_LIMIT = 60;

/** What a weather is asked for with (the sandbox panel's four knobs, a match's options). */
export interface WeatherSettings {
  weather: WeatherKind;
  /** 0..1: how much of the preset. */
  weatherIntensity: number;
  /** m/s. */
  windStrength: number;
  /** Compass bearing the wind comes FROM (degrees, 0 = from the top of the screen, 90 = from the right). */
  windFrom: number;
}

/** The sky as it is now (or as it is heading): each part 0..1 but the wind (m/s, the way it blows). */
export interface WeatherMix {
  rain: number;
  snow: number;
  mist: number;
  storm: number;
  overcast: number;
  windX: number;
  windY: number;
}

export const emptyMix = (): WeatherMix => ({ rain: 0, snow: 0, mist: 0, storm: 0, overcast: 0, windX: 0, windY: 0 });

/** What the weather left on the ground, each 0..1. */
export interface GroundState {
  /** Damp surfaces: darker, a sheen. */
  wet: number;
  /** Standing water in low spots. */
  puddles: number;
  /** Snow lying on open floors and tops. */
  snowCover: number;
}

/** How fast each part of the sky eases toward its target (1/s): about 3 / rate seconds to get there. */
export const BLEND = { rain: 0.42, snow: 0.36, mist: 0.24, storm: 0.5, overcast: 0.26, wind: 0.55 } as const;

/** How fast the ground wets, floods, dries, whitens and melts (per second, at full rain / snow). */
export const GROUND = {
  /** Wetting toward 1 while it rains, and drying afterwards (faster under the sun). */
  wetting: 0.055,
  drying: 0.0035,
  dryingSun: 0.006,
  /** Puddles gather once it is wet and pouring, and shrink slowly after. */
  flooding: 0.014,
  receding: 0.0022,
  /** Snow settles toward full cover; it melts slowly by itself and fast in rain. */
  settling: 0.011,
  melting: 0.0018,
  meltingRain: 0.03,
} as const;

/** Bearing (degrees the wind comes from) → the unit vector it blows along (world axes, y down). */
export function windVector(from: number, speed: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const b = (from * Math.PI) / 180;
  out.x = -smath.sin(b) * speed;
  out.y = smath.cos(b) * speed;
  return out;
}

/** The bearing the wind (vx, vy) comes from, 0..360 degrees. */
export function windBearing(vx: number, vy: number): number {
  const deg = (smath.atan2(-vx, vy) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/** The default wind's bearing (degrees it comes from): the sim's default breeze (sim/weather.ts DEFAULT_WIND), from the west-north-west. */
export const DEFAULT_WIND_FROM = Math.round(windBearing(DEFAULT_WIND.x, DEFAULT_WIND.y));

/** The weather nobody chose: clear, in the default breeze. */
export const DEFAULT_WEATHER: Readonly<WeatherSettings> = { weather: "clear", weatherIntensity: 0.8, windStrength: PRESET_WIND.clear, windFrom: DEFAULT_WIND_FROM };

const numberOr = (v: unknown, or: number): number => (typeof v === "number" && Number.isFinite(v) ? v : or);

/** A weather asked for in part (a match's options): what is left out is the default's, the wind its preset's own. */
export function weatherSettings(w: Partial<WeatherSettings> = {}): WeatherSettings {
  const kind = w.weather !== undefined && WEATHER_KINDS.includes(w.weather) ? w.weather : DEFAULT_WEATHER.weather;
  return {
    weather: kind,
    weatherIntensity: numberOr(w.weatherIntensity, DEFAULT_WEATHER.weatherIntensity),
    windStrength: numberOr(w.windStrength, PRESET_WIND[kind]),
    windFrom: numberOr(w.windFrom, DEFAULT_WEATHER.windFrom),
  };
}

const blowing = { x: 0, y: 0 };

/** The mix a weather setting is heading for. */
export function weatherTarget(s: Readonly<WeatherSettings>, out: WeatherMix = emptyMix()): WeatherMix {
  const look = WEATHER_LOOK[s.weather] ?? WEATHER_LOOK.clear;
  const k = clamp01(s.weatherIntensity);
  out.rain = look.rain * k;
  out.snow = look.snow * k;
  out.mist = look.mist * k;
  out.storm = look.storm * Math.min(1, k * 1.6);
  // Rain and snow fall from a deck of cloud however light they are; a windy day or a mist is as cloudy as it is strong.
  out.overcast = look.rain + look.snow > 0 ? look.overcast * (0.85 + 0.15 * k) : look.overcast * (0.6 + 0.4 * k);
  windVector(s.windFrom, Math.max(0, s.windStrength), blowing);
  out.windX = blowing.x;
  out.windY = blowing.y;
  return out;
}

/** Wind speed of a mix (m/s). */
export const windSpeed = (m: Readonly<WeatherMix>): number => smath.hypot(m.windX, m.windY);

/** Blowing sand and dust 0..1: a strong wind over dry, bare ground. */
export function dustOf(m: Readonly<WeatherMix>, g: Readonly<GroundState>): number {
  return smoothstep(4.5, 11, windSpeed(m)) * (1 - g.wet) * (1 - g.snowCover) * (1 - m.rain);
}

/** Blowing snow 0..1: a strong wind lifting the snow that falls and lies. */
export function blowingSnowOf(m: Readonly<WeatherMix>, g: Readonly<GroundState>): number {
  return smoothstep(5, 12, windSpeed(m)) * Math.max(g.snowCover, m.snow);
}

/** Extinction (1/m) of each part at full strength: the renderer's mist knows the mist's own share (glsl/weather-mist.ts). */
export const EXTINCTION = { mist: 0.39, rain: 0.12, snow: 0.1, blowingSnow: 0.12, dust: 0.1 } as const;

/** How much the air hides (extinction, 1/m): mist most, then blowing snow, rain, snow and dust. */
export function extinctionOf(m: Readonly<WeatherMix>, g: Readonly<GroundState>): number {
  const E = EXTINCTION;
  return E.mist * m.mist + E.rain * m.rain + E.snow * m.snow + E.blowingSnow * blowingSnowOf(m, g) + E.dust * dustOf(m, g);
}

/** Never closer than this (m): a blizzard in fog still leaves the soldier's own surroundings. */
export const MIN_VISIBILITY = 8;
/** 2 % contrast left (Koschmieder's constant, −ln 0.02). */
export const CONTRAST_CUT = 3.912;

/** How far anyone sees in air of extinction σ (m); CLEAR_VISIBILITY when it hides nothing worth a limit. */
export function visibilityOf(sigma: number): number {
  if (sigma <= CONTRAST_CUT / CLEAR_VISIBILITY) return CLEAR_VISIBILITY;
  return Math.max(MIN_VISIBILITY, Math.min(CLEAR_VISIBILITY, CONTRAST_CUT / sigma));
}

/** Share of their range bots hear running footsteps at: rain drums them out, wind and snow soften them. */
export function stepHearingOf(m: Readonly<WeatherMix>): number {
  const masked = 0.55 * m.rain + 0.15 * m.storm + 0.15 * m.snow + 0.35 * smoothstep(5, 14, windSpeed(m));
  return Math.max(0.3, Math.min(1, 1 - masked));
}

/**
 * What the weather does to a radio link (a drone's: sim/drone/link.ts), as data: the share of its reach each part takes
 * off at its full strength — a storm's lightning, rain, falling snow —, and a gale (its speed from `gale[0]` to
 * `gale[1]` m/s) `wind` more, as much again where snow is driven on it (a blizzard). Never more than `most` together.
 * A full storm or blizzard leaves about half the reach; heavy rain or snow a tenth less; a windy day a little less.
 */
export const RADIO = { storm: 0.3, rain: 0.1, snow: 0.1, gale: [6, 16], wind: 0.25, most: 0.6 } as const;

/** The share of a radio link's reach the weather leaves (1 − RADIO's cut): 1 in clear air, RADIO.most less at worst. */
export function radioReachOf(m: Readonly<WeatherMix>): number {
  const gale = smoothstep(RADIO.gale[0], RADIO.gale[1], windSpeed(m));
  const cut = RADIO.storm * m.storm + RADIO.rain * m.rain + RADIO.snow * m.snow + RADIO.wind * gale * (1 + m.snow);
  return 1 - Math.min(RADIO.most, cut);
}

/** The rules that follow from the weather: the wind, how far anyone sees and hears, what damps a fire. */
export type WeatherRules = Pick<SimRules, "windX" | "windY" | "visibility" | "stepHearing" | "rain" | "wet">;

/** The sim's weather rules for a mix and ground (written into `out`). */
export function rulesOf<T extends WeatherRules>(m: Readonly<WeatherMix>, g: Readonly<GroundState>, out: T): T {
  out.windX = m.windX;
  out.windY = m.windY;
  out.visibility = visibilityOf(extinctionOf(m, g));
  out.stepHearing = stepHearingOf(m);
  // What damps a fire (foundation P5, sim/areas/): the rain falling, the ground's wetness (snow lying counts).
  out.rain = m.rain;
  out.wet = Math.max(g.wet, g.snowCover);
  return out;
}

/** One step of the ground's memory (dt game seconds; `sun` 0..1 how much sun reaches it: faster drying). */
export function stepGround(g: GroundState, m: Readonly<WeatherMix>, dt: number, sun = 0): GroundState {
  if (dt <= 0) return g;
  const G = GROUND;
  // Snow settles while it snows; it melts slowly by itself, fast in rain, and the melt wets the ground.
  const melt = m.snow < 0.05 ? (G.melting + G.meltingRain * m.rain) * dt : 0;
  const melted = Math.min(g.snowCover, melt);
  g.snowCover = clamp01(g.snowCover + m.snow * G.settling * (1 - g.snowCover) * dt - melted);
  // Rain wets toward full; dry weather dries it (faster under the sun), slower while snow lies melting.
  if (m.rain > 0.02) g.wet += (1 - g.wet) * (1 - smath.exp(-G.wetting * m.rain * dt));
  else g.wet -= (G.drying + G.dryingSun * sun) * dt * (g.snowCover > 0.05 ? 0.3 : 1);
  g.wet = clamp01(g.wet + melted * 2);
  // Puddles gather once the ground is soaked and it pours; they shrink after, never wetter than the ground.
  const pour = Math.max(0, m.rain - 0.2) * smoothstep(0.35, 0.8, g.wet);
  if (pour > 0) g.puddles += (1 - g.puddles) * (1 - smath.exp(-G.flooding * pour * dt));
  else g.puddles -= G.receding * dt;
  g.puddles = clamp01(Math.min(g.puddles, g.wet));
  return g;
}

const PARTS = ["rain", "snow", "mist", "storm", "overcast"] as const;

/** A mix eased toward `target` over dt seconds, each part at its own pace. */
export function stepMix(m: WeatherMix, target: Readonly<WeatherMix>, dt: number): WeatherMix {
  if (dt <= 0) return m;
  m.rain = damp(m.rain, target.rain, BLEND.rain, dt);
  m.snow = damp(m.snow, target.snow, BLEND.snow, dt);
  m.mist = damp(m.mist, target.mist, BLEND.mist, dt);
  m.storm = damp(m.storm, target.storm, BLEND.storm, dt);
  m.overcast = damp(m.overcast, target.overcast, BLEND.overcast, dt);
  m.windX = damp(m.windX, target.windX, BLEND.wind, dt);
  m.windY = damp(m.windY, target.windY, BLEND.wind, dt);
  // Close enough is there: no endless tail of tiny changes after a change.
  for (const k of PARTS) if (Math.abs(m[k] - target[k]) < 1e-4) m[k] = target[k];
  if (Math.abs(m.windX - target.windX) < 1e-4) m.windX = target.windX;
  if (Math.abs(m.windY - target.windY) < 1e-4) m.windY = target.windY;
  return m;
}

/** The mix has reached its target (the ground may still be wetting or drying). */
export function mixSettled(m: Readonly<WeatherMix>, t: Readonly<WeatherMix>): boolean {
  return m.rain === t.rain && m.snow === t.snow && m.mist === t.mist && m.storm === t.storm && m.overcast === t.overcast && m.windX === t.windX && m.windY === t.windY;
}

// ------------------------------------------------------------------ checked input (actions: sim/actions.ts)

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A mix as an action may give it: every part a number, held to 0..1, the wind to WIND_LIMIT. Null: not a mix. */
export function cleanMix(raw: unknown): WeatherMix | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out = emptyMix();
  for (const k of PARTS) {
    const v = r[k];
    if (!finite(v)) return null;
    out[k] = clamp01(v);
  }
  if (!finite(r.windX) || !finite(r.windY)) return null;
  const speed = smath.hypot(r.windX, r.windY);
  // (Past the limit by more than rounding: a wind held to it once is not scaled again — an action cleaned twice, as a
  // replayed one is, is the action cleaned once.)
  const k = speed > WIND_LIMIT * (1 + 1e-12) ? WIND_LIMIT / speed : 1;
  out.windX = r.windX * k;
  out.windY = r.windY * k;
  return out;
}

/** The parts of a ground an action gives, each held to 0..1 (a part that is no number: null, not a ground). */
export function cleanGround(raw: unknown): Partial<GroundState> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: Partial<GroundState> = {};
  for (const k of ["wet", "puddles", "snowCover"] as const) {
    const v = r[k];
    if (v === undefined) continue;
    if (!finite(v)) return null;
    out[k] = clamp01(v);
  }
  return out;
}
