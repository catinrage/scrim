/**
 * How the weather sounds where the listener stands (weather round): which of
 * the rain's layers play and how loud, how often the roofs drip nearby, how
 * the rain outside is muffled from under a roof, and how much a blanket of
 * snow hushes the world. Pure (tests/weather-audio.test.ts); the graph that
 * plays it is audio/weather-sound.ts.
 */
import { clamp01, smoothstep } from "../core/math";

export interface WeatherSoundMix {
  /** The hiss of rain falling all round (0..1). */
  hiss: number;
  /** Drops pattering on the ground close by (0..1). */
  patter: number;
  /** Rain drumming on the roof overhead, heard from under it (0..1). */
  roof: number;
  /** Rain on the canvas of an awning close by (0..1). */
  canvas: number;
  /** Drips off a roof's edge close by: plinks per second. */
  drips: number;
  /** The rain outside as heard from where one stands: a low-pass (Hz). */
  cutoff: number;
  /** Snow lying and falling: how muffled the world is (0..1). */
  hush: number;
}

export const emptyWeatherMix = (): WeatherSoundMix => ({ hiss: 0, patter: 0, roof: 0, canvas: 0, drips: 0, cutoff: 16000, hush: 0 });

/** The rain outside, heard from under a roof, keeps this much of its top end (Hz). */
export const SHELTER_CUTOFF = 1300;
/** Drips per second at a roof's edge in full flow. */
export const DRIPS_AT_EDGE = 5;

/**
 * The mix at a spot: `rain` and `snow` how hard it falls (0..1), `drain` how
 * hard the roofs still run after it (0..1), `sheltered` how roofed the spot
 * is (0..1), `awning` and `edge` the distances (m) to the nearest awning and
 * roof edge, `snowCover` the snow lying (0..1). Writes into `out`.
 */
export function weatherSoundMix(
  rain: number,
  snow: number,
  drain: number,
  sheltered: number,
  awning: number,
  edge: number,
  snowCover: number,
  out: WeatherSoundMix = emptyWeatherMix(),
): WeatherSoundMix {
  const r = clamp01(rain);
  const under = clamp01(sheltered);
  out.hiss = Math.pow(r, 0.7) * (1 - 0.45 * under);
  out.patter = r * (1 - 0.85 * under);
  out.roof = r * under;
  out.canvas = r * (1 - smoothstep(1, 4.5, awning));
  out.drips = DRIPS_AT_EDGE * Math.max(r, clamp01(drain) * 0.45) * (1 - smoothstep(0.6, 4.5, edge));
  out.cutoff = 16000 * Math.pow(SHELTER_CUTOFF / 16000, under);
  out.hush = clamp01(snowCover * 0.65 + clamp01(snow) * 0.35);
  return out;
}

/** How loud a running footstep's splash is on ground this wet (0..1), louder in the puddles. */
export function splashLevel(wet: number, puddles: number): number {
  return clamp01(smoothstep(0.15, 0.7, wet) * 0.7 + clamp01(puddles) * 0.4);
}
