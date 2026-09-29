/**
 * The weather (weather round): what the sandbox panel picks, how the sky
 * gets there without a pop, what builds up on the ground, and the rules it
 * hands the sim. Pure (no DOM, no GL), so the blend, the accumulation and
 * the rules are tested (tests/weather-state.test.ts).
 *
 * - **Presets** (`WEATHER_LOOK`): clear, windy, mist, rain, storm (rain,
 *   thunder and a strong wind), snow and blizzard (snow, a strong wind,
 *   little to see), each scaled by the panel's intensity; the wind has its
 *   own strength and direction (picking a preset sets the strength to the
 *   preset's own, `PRESET_WIND`).
 * - **Blending** (`WeatherState.update`): every part eases toward its target
 *   at its own pace (mist rolls in slowly, rain starts in a few seconds), so
 *   changing the weather never pops.
 * - **The ground** keeps a memory: rain wets it over half a minute, puddles
 *   gather in low spots over a couple of minutes and dry slowly after; snow
 *   builds up and melts (rain melts it fast). Covered tiles are the shader's
 *   business: they stay dry.
 * - **Rules** (`rulesOf`): the wind, the visibility (Koschmieder: the
 *   distance at which the air's extinction leaves 2 % of a thing's contrast,
 *   3.912 / σ) and how far bots hear running footsteps — pushed into the sim
 *   by the Game as they change (client/game.ts), the same numbers the GPU's
 *   eye row and the fog of war use.
 */
import { clamp01, damp, smoothstep } from "../core/math";
import type { SimRules } from "../sim/state";
import { Lightning } from "./lightning";
import type { GraphicsQuality } from "./quality";
import { CLEAR_VISIBILITY, DEFAULT_WIND, DEFAULT_WIND_SPEED } from "../sim/weather";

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

/**
 * Raindrops, splashes and snowflakes drawn at full rain / snow, by graphics
 * quality (the renderer's weather pass: render/weather.ts); fewer as it eases.
 */
export const PRECIP_BUDGET: Readonly<Record<GraphicsQuality, { drops: number; splashes: number; flakes: number }>> = {
  low: { drops: 1600, splashes: 420, flakes: 1800 },
  medium: { drops: 3200, splashes: 820, flakes: 3500 },
  high: { drops: 5200, splashes: 1300, flakes: 6000 },
};

/** The strongest wind the panel offers (m/s): a full gale. */
export const MAX_WIND = 18;

/** The default wind's bearing (degrees it comes from): the sim's default breeze (sim/weather.ts DEFAULT_WIND), from the west-north-west. */
export const DEFAULT_WIND_FROM = Math.round(windBearing(DEFAULT_WIND.x, DEFAULT_WIND.y));

/** What the panel holds (client/settings.ts). */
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

/** Seconds the roofs keep running after the rain stops. */
export const ROOF_DRAIN = 40;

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
  out.x = -Math.sin(b) * speed;
  out.y = Math.cos(b) * speed;
  return out;
}

/** The bearing the wind (vx, vy) comes from, 0..360 degrees. */
export function windBearing(vx: number, vy: number): number {
  const deg = (Math.atan2(-vx, vy) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

const blowing = { x: 0, y: 0 };

/** The mix a panel setting is heading for. */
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
export const windSpeed = (m: Readonly<WeatherMix>): number => Math.hypot(m.windX, m.windY);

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

/** The sim's weather rules for a mix and ground (written into `out`). */
export function rulesOf(m: Readonly<WeatherMix>, g: Readonly<GroundState>, out: WeatherRules): typeof out {
  out.windX = m.windX;
  out.windY = m.windY;
  out.visibility = visibilityOf(extinctionOf(m, g));
  out.stepHearing = stepHearingOf(m);
  // What damps a fire (foundation P5, sim/areas/): the rain falling, the ground's wetness (snow lying counts).
  out.rain = m.rain;
  out.wet = Math.max(g.wet, g.snowCover);
  return out;
}

/** The sim rules the weather hands the sim (pushed as they change: client/game.ts followWeather). */
export type WeatherRules = Pick<SimRules, "windX" | "windY" | "visibility" | "stepHearing" | "rain" | "wet">;

/** One step of the ground's memory (dt game seconds; `sun` 0..1 how much sun reaches it: faster drying). */
export function stepGround(g: GroundState, m: Readonly<WeatherMix>, dt: number, sun = 0): GroundState {
  if (dt <= 0) return g;
  const G = GROUND;
  // Snow settles while it snows; it melts slowly by itself, fast in rain, and the melt wets the ground.
  const melt = m.snow < 0.05 ? (G.melting + G.meltingRain * m.rain) * dt : 0;
  const melted = Math.min(g.snowCover, melt);
  g.snowCover = clamp01(g.snowCover + m.snow * G.settling * (1 - g.snowCover) * dt - melted);
  // Rain wets toward full; dry weather dries it (faster under the sun), slower while snow lies melting.
  if (m.rain > 0.02) g.wet += (1 - g.wet) * (1 - Math.exp(-G.wetting * m.rain * dt));
  else g.wet -= (G.drying + G.dryingSun * sun) * dt * (g.snowCover > 0.05 ? 0.3 : 1);
  g.wet = clamp01(g.wet + melted * 2);
  // Puddles gather once the ground is soaked and it pours; they shrink after, never wetter than the ground.
  const pour = Math.max(0, m.rain - 0.2) * smoothstep(0.35, 0.8, g.wet);
  if (pour > 0) g.puddles += (1 - g.puddles) * (1 - Math.exp(-G.flooding * pour * dt));
  else g.puddles -= G.receding * dt;
  g.puddles = clamp01(Math.min(g.puddles, g.wet));
  return g;
}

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
  // Close enough is there: no endless tail of tiny changes (and rule pushes) after a change.
  for (const k of ["rain", "snow", "mist", "storm", "overcast"] as const) if (Math.abs(m[k] - target[k]) < 1e-4) m[k] = target[k];
  if (Math.abs(m.windX - target.windX) < 1e-4) m.windX = target.windX;
  if (Math.abs(m.windY - target.windY) < 1e-4) m.windY = target.windY;
  return m;
}

/**
 * The weather the game is in: the mix easing toward what the panel asks, and
 * the ground's memory. The Game owns one (ClientContext.weather), steps it
 * once a frame on game time (slow motion slows it, a pause stops it) and
 * pushes `rules` into the sim.
 */
export class WeatherState {
  /** Lightning while it storms (client/lightning.ts): the flash and the thunder read its strikes. */
  readonly lightning: Lightning;
  readonly mix: WeatherMix = emptyMix();
  readonly target: WeatherMix = emptyMix();
  readonly ground: GroundState = { wet: 0, puddles: 0, snowCover: 0 };
  /** The sim rules for the current mix (read after update). */
  readonly rules: WeatherRules = { windX: 0, windY: 0, visibility: CLEAR_VISIBILITY, stepHearing: 1, rain: 0, wet: 0 };
  /** How hard the roofs run (0..1): with the rain, then easing off over ROOF_DRAIN seconds after it (drips, their sound). */
  drain = 0;
  private started = false;

  /** `random` drives the lightning (Math.random in the game; seeded in tests). */
  constructor(random: () => number = Math.random) {
    this.lightning = new Lightning(random);
  }

  /** Ease toward the settings' weather over dt game seconds; `sun` 0..1 dries the ground faster. */
  update(s: Readonly<WeatherSettings>, dt: number, sun = 0): void {
    weatherTarget(s, this.target);
    if (!this.started) {
      // The first frame starts in the weather asked for (a page load with a remembered storm is already raining).
      this.started = true;
      Object.assign(this.mix, this.target);
    } else stepMix(this.mix, this.target, dt);
    stepGround(this.ground, this.mix, dt, sun);
    this.drain = Math.max(this.mix.rain, this.drain - Math.max(0, dt) / ROOF_DRAIN);
    this.lightning.update(dt, this.mix.storm);
    rulesOf(this.mix, this.ground, this.rules);
  }

  /** Jump straight to the target, and optionally set the ground (debug, scenarios). */
  settle(s: Readonly<WeatherSettings>, ground?: Partial<GroundState>): void {
    weatherTarget(s, this.target);
    Object.assign(this.mix, this.target);
    if (ground) Object.assign(this.ground, ground);
    this.drain = this.mix.rain;
    this.started = true;
    rulesOf(this.mix, this.ground, this.rules);
  }

  /** The sky has reached what the panel asks (the ground may still be wetting or drying). */
  get settled(): boolean {
    const m = this.mix;
    const t = this.target;
    return m.rain === t.rain && m.snow === t.snow && m.mist === t.mist && m.storm === t.storm && m.overcast === t.overcast && m.windX === t.windX && m.windY === t.windY;
  }

  /** Blowing sand, blowing snow and extinction of the current mix. */
  get dust(): number {
    return dustOf(this.mix, this.ground);
  }

  get blowingSnow(): number {
    return blowingSnowOf(this.mix, this.ground);
  }

  get extinction(): number {
    return extinctionOf(this.mix, this.ground);
  }
}
