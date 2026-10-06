/**
 * The environment (the sim boundary, M3.2): the hour, the moon and the
 * weather as sim state — `state.env` — set by actions (sim/actions.ts:
 * `setTimeOfDay`, `setWeatherTarget`, the debug `settleWeather`) and moved by
 * the sim itself, once a tick: the weather's mix eases toward its target
 * (sim/weather-mix.ts `stepMix`), the hour turns toward the one it was asked
 * to head for (`setTimeOfDay` with `ease`: one action for a sky that turns,
 * not one a frame), the ground wets, floods, whitens and dries
 * (`stepGround`), and the rules that follow are written — the same at 60 and
 * at 144 frames a second, on a server and in a replay.
 *
 * While there is an environment these nine rules are its own (`ENV_RULES`: a
 * `setRules` action leaves them alone):
 *
 * - from the hour and the moon (sim/daylight.ts): `dark`, `gloom`,
 *   `botFlashlights`;
 * - from the weather and the ground: `windX`, `windY`, `visibility`,
 *   `stepHearing`, `rain`, `wet`.
 *
 * A sim made without one (`state.env` null: a bare sim, most tests) has no
 * hour and no weather: its rules stay as they were given. A match has one
 * from the start (`SimOptions.env`, a mode's own `env`: sim/recipe.ts); an
 * action that sets the hour or the weather makes one where there was none —
 * at golden hour under a full moon, in clear weather on the rules' wind,
 * unless it says otherwise.
 *
 * The client presents it: the sky draws `env.hour` and `env.moonlight`, the
 * weather pass `env.mix` and `env.ground` (client/weather.ts).
 */
import { DEFAULT_HOUR, FULL_MOON, darknessAt, flashlightsAt, gloomAt, hoursBetween, wrapHours } from "./daylight";
import type { SimRules, SimState } from "./state";
import { emptyMix, mixSettled, rulesOf, stepGround, stepMix, weatherSettings, weatherTarget, type GroundState, type WeatherMix, type WeatherSettings } from "./weather-mix";

/** The environment in the state. Plain data, every field always present. */
export interface EnvState {
  /** The hour, 0..24 (12 noon, 18 golden hour, 0 night). */
  hour: number;
  /** The moon's light at night, 0..1 (1: a full moon; 0: none — only what is lit is seen far off). */
  moonlight: number;
  /** The weather it is heading for, where it is now, and what it left on the ground. */
  target: WeatherMix;
  mix: WeatherMix;
  ground: GroundState;
  // appended (the hour eased: `setTimeOfDay` with `ease`)
  /** The hour it is heading for (`hour` itself at rest), the short way round the clock. */
  hourTarget: number;
  /** The share of what is left to it that the hour covers a second while it turns (0: at rest). */
  hourEase: number;
}

/** Closer to its target than this (hours: a quarter of a minute), the hour is there. */
export const HOUR_SNAP = 0.004;

/** What an environment starts as (a match's options, a mode's own): each part optional. */
export interface EnvSetup {
  readonly hour?: number;
  readonly moonlight?: number;
  /** The weather it starts in, already there: a preset and its knobs (what is left out: sim/weather-mix.ts `weatherSettings`). Absent: clear air on the rules' wind. */
  readonly weather?: Partial<WeatherSettings>;
  /** What lies on the ground at the start (dry and bare by default). */
  readonly ground?: Partial<GroundState>;
  // appended (Nightfall: a night that runs from dusk to dawn)
  /** The mode moves the hour and the moon itself as a match goes on: what they are is its own, never the sandbox's doing. */
  readonly moves?: boolean;
}

/** The rules an environment writes (see the header). */
export const ENV_RULES = ["dark", "gloom", "botFlashlights", "windX", "windY", "visibility", "stepHearing", "rain", "wet"] as const satisfies readonly (keyof SimRules)[];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** `rules` without the environment's own (what a `setRules` action may still change while there is one). */
export function withoutEnvRules(rules: Partial<SimRules>): Partial<SimRules> {
  const out: Partial<SimRules> = { ...rules };
  for (const k of ENV_RULES) delete out[k];
  return out;
}

/** The mix a setup's weather asks for: its preset (what it leaves out is the default's: `weatherSettings`), else clear air on the rules' wind. */
function setupMix(weather: Partial<WeatherSettings> | undefined, rules: Readonly<SimRules>): WeatherMix {
  if (weather) return weatherTarget(weatherSettings(weather));
  return { ...emptyMix(), windX: rules.windX, windY: rules.windY };
}

/** A fresh environment: what `setup` says, the rest at its defaults; its weather already there. */
export function createEnv(setup: EnvSetup, rules: Readonly<SimRules>): EnvState {
  const mix = setupMix(setup.weather, rules);
  const g = setup.ground ?? {};
  const hour = wrapHours(Number.isFinite(setup.hour) ? setup.hour! : DEFAULT_HOUR);
  return {
    hour,
    moonlight: clamp01(Number.isFinite(setup.moonlight) ? setup.moonlight! : FULL_MOON),
    target: { ...mix },
    mix,
    ground: { wet: clamp01(g.wet ?? 0), puddles: clamp01(g.puddles ?? 0), snowCover: clamp01(g.snowCover ?? 0) },
    hourTarget: hour,
    hourEase: 0,
  };
}

/** The state's environment, made now if there was none. */
function envOf(st: SimState): EnvState {
  st.env ??= createEnv({}, st.rules);
  return st.env;
}

/** Write the rules that follow from the environment as it is now (nothing without one). */
export function applyEnvRules(st: SimState): void {
  const env = st.env;
  if (!env) return;
  const r = st.rules;
  r.dark = darknessAt(env.hour);
  r.gloom = gloomAt(env.hour, env.moonlight);
  r.botFlashlights = flashlightsAt(env.hour);
  rulesOf(env.mix, env.ground, r);
}

/** One tick of the environment (dt seconds): the sky eases toward its target, the ground remembers, the rules follow. */
export function stepEnv(st: SimState, dt: number): void {
  const env = st.env;
  if (!env) return;
  // (A sky that has reached its target stays there: nothing to ease.)
  if (!mixSettled(env.mix, env.target)) stepMix(env.mix, env.target, dt);
  if (env.hourEase > 0) stepHour(env, dt);
  // The sun dries the ground: as much of it as the hour leaves.
  stepGround(env.ground, env.mix, dt, 1 - darknessAt(env.hour));
  applyEnvRules(st);
}

/**
 * A tick of an hour that is turning: a share of what is left to its target, the short way round the clock (plain
 * arithmetic: the same on every engine), and there once it is within HOUR_SNAP.
 */
function stepHour(env: EnvState, dt: number): void {
  const gap = hoursBetween(env.hour, env.hourTarget);
  if (Math.abs(gap) < HOUR_SNAP) {
    env.hour = env.hourTarget;
    env.hourEase = 0;
    return;
  }
  env.hour = wrapHours(env.hour + gap * Math.min(1, env.hourEase * dt));
}

/**
 * The `setTimeOfDay` action: the hour (wrapped into the day) and, when given, the moon's light. With `ease` (a share
 * of what is left, per second) the hour is where the sky heads from the next tick on (`stepEnv`); without, it is the
 * hour now — and whatever turn was under way ends.
 */
export function setTimeOfDay(st: SimState, hour: number, moonlight?: number, ease?: number): void {
  const env = envOf(st);
  env.hourTarget = wrapHours(hour);
  if (ease !== undefined && ease > 0) env.hourEase = ease;
  else {
    env.hour = env.hourTarget;
    env.hourEase = 0;
  }
  if (moonlight !== undefined) env.moonlight = clamp01(moonlight);
  applyEnvRules(st);
}

/** The `setWeatherTarget` action: what the sky heads for from the next tick on (a checked mix: sim/weather-mix.ts `cleanMix`). */
export function setWeatherTarget(st: SimState, target: Readonly<WeatherMix>): void {
  Object.assign(envOf(st).target, target);
}

/** The debug `settleWeather` action: the sky is at its target now, and the ground as given. */
export function settleWeather(st: SimState, ground?: Partial<GroundState>): void {
  const env = envOf(st);
  Object.assign(env.mix, env.target);
  if (ground) Object.assign(env.ground, ground);
  applyEnvRules(st);
}
