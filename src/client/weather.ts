/**
 * The weather as the client presents it (weather round). What a preset
 * brings, how the sky blends toward it, what builds up on the ground and the
 * rules that follow are the sim's (sim/weather-mix.ts: pure, deterministic,
 * eased tick by tick in sim/environment.ts); this file passes those names on
 * to the client's modules and adds what only the picture needs:
 *
 * - `PRECIP_BUDGET`: how many drops, splashes and flakes the weather pass
 *   draws, by graphics quality;
 * - `WeatherState` (ClientContext.weather): the mix and the ground the
 *   systems draw, the roofs' drain and the lightning.
 */
import { CLEAR_VISIBILITY, DEFAULT_WIND } from "../sim/weather";
import {
  emptyMix,
  extinctionOf,
  blowingSnowOf,
  dustOf,
  mixSettled,
  rulesOf,
  stepGround,
  stepMix,
  weatherTarget,
  windBearing,
  type GroundState,
  type WeatherMix,
  type WeatherRules,
  type WeatherSettings,
} from "../sim/weather-mix";
import { Lightning } from "./lightning";
import type { GraphicsQuality } from "./quality";

export {
  BLEND,
  blowingSnowOf,
  CONTRAST_CUT,
  dustOf,
  emptyMix,
  EXTINCTION,
  extinctionOf,
  GROUND,
  MAX_WIND,
  MIN_VISIBILITY,
  PRESET_WIND,
  rulesOf,
  stepGround,
  stepHearingOf,
  stepMix,
  visibilityOf,
  WEATHER_KINDS,
  WEATHER_LOOK,
  weatherTarget,
  windBearing,
  windSpeed,
  windVector,
  type GroundState,
  type WeatherKind,
  type WeatherLook,
  type WeatherMix,
  type WeatherRules,
  type WeatherSettings,
} from "../sim/weather-mix";

/**
 * Raindrops, splashes and snowflakes drawn at full rain / snow, by graphics
 * quality (the renderer's weather pass: render/weather.ts); fewer as it eases.
 */
export const PRECIP_BUDGET: Readonly<Record<GraphicsQuality, { drops: number; splashes: number; flakes: number }>> = {
  low: { drops: 1600, splashes: 420, flakes: 1800 },
  medium: { drops: 3200, splashes: 820, flakes: 3500 },
  high: { drops: 5200, splashes: 1300, flakes: 6000 },
};

/** The default wind's bearing (degrees it comes from): the sim's default breeze (sim/weather.ts DEFAULT_WIND), from the west-north-west. */
export const DEFAULT_WIND_FROM = Math.round(windBearing(DEFAULT_WIND.x, DEFAULT_WIND.y));

/** Seconds the roofs keep running after the rain stops. */
export const ROOF_DRAIN = 40;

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
    return mixSettled(this.mix, this.target);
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
