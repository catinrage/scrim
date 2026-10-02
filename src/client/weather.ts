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
 *   systems draw — the sim's own, presented — the roofs' drain and the
 *   lightning.
 */
import { CLEAR_VISIBILITY } from "../sim/weather";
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
  type GroundState,
  type WeatherMix,
  type WeatherRules,
  type WeatherSettings,
} from "../sim/weather-mix";
import type { SimAction } from "../sim/actions";
import { Lightning } from "./lightning";
import type { Detail } from "./settings";

export {
  BLEND,
  blowingSnowOf,
  CONTRAST_CUT,
  DEFAULT_WIND_FROM,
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
 * Raindrops, splashes and snowflakes drawn at full rain / snow, by the weather's
 * detail (the settings' Video tab; the renderer's weather pass: render/weather.ts); fewer as it eases.
 */
export const PRECIP_BUDGET: Readonly<Record<Detail, { drops: number; splashes: number; flakes: number }>> = {
  low: { drops: 1600, splashes: 420, flakes: 1800 },
  medium: { drops: 3200, splashes: 820, flakes: 3500 },
  high: { drops: 5200, splashes: 1300, flakes: 6000 },
};

/** Seconds the roofs keep running after the rain stops. */
export const ROOF_DRAIN = 40;

/** The sim a `WeatherState` presents: its environment now (null: it has none), and the way to ask it for a weather. */
export interface WeatherLink {
  env(): { readonly target: Readonly<WeatherMix>; readonly mix: Readonly<WeatherMix>; readonly ground: Readonly<GroundState> } | null;
  dispatch(action: SimAction): unknown;
}

const sameWeather = (a: Readonly<WeatherSettings>, b: Readonly<WeatherSettings>): boolean =>
  a.weather === b.weather && a.weatherIntensity === b.weatherIntensity && a.windStrength === b.windStrength && a.windFrom === b.windFrom;

/**
 * The weather as the client shows it (ClientContext.weather): the mix, its target and the ground the systems draw,
 * the roofs' drain and the lightning.
 *
 * In the game it presents the sim's (`bind`): `mix`, `target` and `ground` are the sim's environment
 * (sim/environment.ts), eased by the sim tick by tick; `update` only asks the sim for the panel's weather when it
 * changed (a `setWeatherTarget` action) and moves what is the picture's alone — the drain, the lightning — and
 * `settle` (debug, scenarios, the menu's backdrop) asks it to jump there (`settleWeather`).
 *
 * On its own (tests, a bare context) it holds a weather of its own and eases it with the sim's functions.
 */
export class WeatherState {
  /** Lightning while it storms (client/lightning.ts): the flash and the thunder read its strikes. */
  readonly lightning: Lightning;
  /** Its own weather, while it presents no sim's. */
  private readonly own = { target: emptyMix(), mix: emptyMix(), ground: { wet: 0, puddles: 0, snowCover: 0 } as GroundState };
  /** The sim it presents (null: its own weather). */
  private link: WeatherLink | null = null;
  /** The weather last asked of the sim (null: none yet). */
  private asked: WeatherSettings | null = null;
  /** The rules that follow from the mix and the ground shown (the sim writes its own: sim/environment.ts). */
  readonly rules: WeatherRules = { windX: 0, windY: 0, visibility: CLEAR_VISIBILITY, stepHearing: 1, rain: 0, wet: 0 };
  /** How hard the roofs run (0..1): with the rain, then easing off over ROOF_DRAIN seconds after it (drips, their sound). */
  drain = 0;
  private started = false;

  /** `random` drives the lightning (Math.random in the game; seeded in tests). */
  constructor(random: () => number = Math.random) {
    this.lightning = new Lightning(random);
  }

  /** Present a sim's weather from now on; `asked` is the weather it was made with (so it is not asked for again). */
  bind(link: WeatherLink, asked?: Readonly<WeatherSettings>): void {
    this.link = link;
    this.asked = asked ? { weather: asked.weather, weatherIntensity: asked.weatherIntensity, windStrength: asked.windStrength, windFrom: asked.windFrom } : null;
    this.drain = this.mix.rain;
    rulesOf(this.mix, this.ground, this.rules);
  }

  /** The sim's weather while it presents one that has an environment, else its own. */
  private get shown(): { readonly target: Readonly<WeatherMix>; readonly mix: Readonly<WeatherMix>; readonly ground: Readonly<GroundState> } {
    return this.link?.env() ?? this.own;
  }

  /** The sky as it is now, what it is heading for, and what the weather left on the ground. */
  get mix(): Readonly<WeatherMix> {
    return this.shown.mix;
  }

  get target(): Readonly<WeatherMix> {
    return this.shown.target;
  }

  get ground(): Readonly<GroundState> {
    return this.shown.ground;
  }

  /**
   * Presenting a sim: the weather `s` is asked of it — a `setWeatherTarget` action — when it is not the one last
   * asked (the panel changed it: Game.applySettings; someone wrote the settings: each frame's `update`). Nothing on
   * its own.
   */
  request(s: Readonly<WeatherSettings>): void {
    if (!this.link?.env() || (this.asked && sameWeather(this.asked, s))) return;
    this.asked = { weather: s.weather, weatherIntensity: s.weatherIntensity, windStrength: s.windStrength, windFrom: s.windFrom };
    this.link.dispatch({ type: "setWeatherTarget", target: weatherTarget(s) });
  }

  /**
   * Once a frame, dt game seconds on. Presenting a sim: the settings' weather is asked of it when it changed (the sim
   * eases toward it by itself). On its own: it eases toward the settings' weather (`sun` 0..1 dries the ground
   * faster). Either way the drain and the lightning move on.
   */
  update(s: Readonly<WeatherSettings>, dt: number, sun = 0): void {
    if (this.link?.env()) this.request(s);
    else {
      weatherTarget(s, this.own.target);
      if (!this.started) {
        // The first frame starts in the weather asked for (a page load with a remembered storm is already raining).
        this.started = true;
        Object.assign(this.own.mix, this.own.target);
      } else stepMix(this.own.mix, this.own.target, dt);
      stepGround(this.own.ground, this.own.mix, dt, sun);
    }
    this.drain = Math.max(this.mix.rain, this.drain - Math.max(0, dt) / ROOF_DRAIN);
    this.lightning.update(dt, this.mix.storm);
    rulesOf(this.mix, this.ground, this.rules);
  }

  /** Jump straight to the settings' weather, and optionally set the ground (debug, scenarios, the menu's backdrop). */
  settle(s: Readonly<WeatherSettings>, ground?: Partial<GroundState>): void {
    if (this.link?.env()) {
      this.asked = null;
      this.request(s);
      this.link.dispatch({ type: "settleWeather", ...(ground ? { ground } : {}) });
    } else {
      weatherTarget(s, this.own.target);
      Object.assign(this.own.mix, this.own.target);
      if (ground) Object.assign(this.own.ground, ground);
      this.started = true;
    }
    this.drain = this.mix.rain;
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
