/**
 * The player's settings and the match (the sim boundary, M3.1–M3.3, M3.12).
 * What the sandbox panel holds is what the local player asks for; the rules,
 * the hour, the moon and the weather are the sim's to hold. This module is
 * the way from one to the other, and nothing in it is pushed per frame:
 *
 * - `rulesFrom`: the rules the panel's switches name (`RULE_SETTINGS`). Fog
 *   of war, sound pings and friendly fire are among them: rules of the match,
 *   not preferences of a client — a saved preference is only the value a
 *   local match is created with. What follows from the hour and the weather
 *   is not: the sim derives it (sim/environment.ts). Nor is the bots' view:
 *   it is a rule of the match, never the local camera's zoom.
 * - `startingSettings`, `matchOptions`: the settings a local match starts
 *   from (the defaults, what the page remembers, its mode's own rules, hour
 *   and weather, the page's address) and the options the recipe builds it
 *   with (sim/recipe.ts).
 * - `MatchRequests`: a change of the settings becomes an action, once
 *   (`apply`: the panel said so; `follow`: someone wrote a setting without
 *   saying — a scenario, the console, the menu's backdrop), and the sim's
 *   hour and moon are read back into the settings, so everything that lights
 *   by `settings.timeOfDay` shows what the sim holds.
 */
import type { ActionResult, SimAction } from "../sim/actions";
import { wrapHours } from "../sim/daylight";
import type { EnvState } from "../sim/environment";
import type { MatchOptions } from "../sim/recipe";
import type { SimRules } from "../sim/state";
import { DEFAULT_MODE, modeById } from "../sim/teams/modes";
import { weatherSettings } from "../sim/weather-mix";
import { DEFAULT_SETTINGS, type SandboxSettings } from "./settings";

/** The settings that are rules of the match, under the same names in both. */
export const RULE_SETTINGS = ["godMode", "infiniteAmmo", "armour", "friendlyFire", "noReloads", "botDifficulty", "solidSoldiers", "botsAi", "botsFire", "fogOfWar", "sharedVision", "soundPings", "buildCaps"] as const satisfies readonly (keyof SandboxSettings & keyof SimRules)[];
type RuleSetting = (typeof RULE_SETTINGS)[number];

/** The rules the panel's settings ask for. */
export function rulesFrom(s: Readonly<SandboxSettings>): Pick<SimRules, RuleSetting> {
  return {
    godMode: s.godMode,
    infiniteAmmo: s.infiniteAmmo,
    armour: s.armour,
    friendlyFire: s.friendlyFire,
    noReloads: s.noReloads,
    botDifficulty: s.botDifficulty,
    solidSoldiers: s.solidSoldiers,
    botsAi: s.botsAi,
    botsFire: s.botsFire,
    fogOfWar: s.fogOfWar,
    sharedVision: s.sharedVision,
    soundPings: s.soundPings,
    buildCaps: s.buildCaps,
  };
}

/** Those of a mode's own rules the panel's switches name (`GameModeDef.rules`: a heist's smoke that is one smoke), as settings. */
function modeRules(rules: Partial<SimRules> = {}): Partial<SandboxSettings> {
  const out: Partial<Record<RuleSetting, boolean | string>> = {};
  for (const key of RULE_SETTINGS) if (rules[key] !== undefined) out[key] = rules[key];
  return out as Partial<SandboxSettings>;
}

/**
 * What a mode brings (sim/teams/modes.ts), as the settings name it: its own rules among the panel's (`rules`), and the
 * hour, the moon and the weather of its environment (`env`).
 */
function modeSettings(mode: string): Partial<SandboxSettings> {
  const def = modeById(mode);
  const env = def.env;
  if (!env) return modeRules(def.rules);
  return {
    ...modeRules(def.rules),
    ...(env.hour !== undefined ? { timeOfDay: env.hour } : {}),
    ...(env.moonlight !== undefined ? { moonlight: env.moonlight } : {}),
    // A weather named in part comes whole: its preset's own wind, the default's knobs (sim/weather-mix.ts).
    ...(env.weather ? weatherSettings(env.weather) : {}),
  };
}

/** The sandbox panel's cheats, off: what every game but the sandbox starts with, whatever the sandbox was last left with. */
const NO_CHEATS: Partial<SandboxSettings> = { godMode: false, infiniteAmmo: false, noReloads: false };

/**
 * The settings a local match starts from: the defaults, under what the page remembers (`prefs`: client/config/store.ts), under
 * its mode's own rules, hour, moon and weather (a mode's night is not a preference, nor its finite ammunition), under
 * the page's own (`own`: its address's options, which win over everything). A game other than the sandbox starts
 * without the panel's cheats, saved or default — a game that wants one says so in its own rules (Wildcard's reserves).
 */
export function startingSettings(mode: string, prefs: Partial<SandboxSettings>, own: Partial<SandboxSettings> = {}): SandboxSettings {
  return { ...DEFAULT_SETTINGS, ...prefs, ...(mode === DEFAULT_MODE ? {} : NO_CHEATS), ...modeSettings(mode), ...own };
}

/** The part of a match's options the settings decide: its rules, its hour, its moon, its weather. */
export function matchOptions(s: Readonly<SandboxSettings>): Pick<MatchOptions, "rules" | "hour" | "moonlight" | "weather"> {
  return {
    rules: rulesFrom(s),
    hour: s.timeOfDay,
    moonlight: s.moonlight,
    weather: { weather: s.weather, weatherIntensity: s.weatherIntensity, windStrength: s.windStrength, windFrom: s.windFrom },
  };
}

/** What `MatchRequests` reads of the sim, and how it asks. */
export interface MatchLink {
  /** The sim's rules and environment now. */
  rules(): Readonly<SimRules>;
  env(): Readonly<EnvState> | null;
  dispatch<A extends SimAction>(action: A): ActionResult<A> | undefined;
  /**
   * The player does not run the match (a server's elsewhere): nothing is asked of it, and the settings that are rules
   * of the match follow what the match holds — what the HUD and the settings page print is the server's.
   */
  readonly guest?: boolean;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Turns changes of the settings into actions, and reads the sim's hour and moon back (see the header). */
export class MatchRequests {
  /** The rules, the hour and the moon last asked for (what the settings said then). */
  private readonly asked: Record<RuleSetting, boolean | string>;
  private hour: number;
  private moon: number;

  constructor(
    private readonly settings: SandboxSettings,
    private readonly link: MatchLink,
  ) {
    this.asked = { ...rulesFrom(settings) };
    this.hour = settings.timeOfDay;
    this.moon = settings.moonlight;
  }

  /** The panel changed (applySettings): every rule it names that the sim does not hold as named, the hour and the moon. */
  apply(): void {
    if (this.link.guest) this.mirror();
    else this.rules(true);
    this.environment();
  }

  /** Once a frame, before its ticks: what was written into the settings since they were last asked for. */
  follow(): void {
    if (this.link.guest) this.mirror();
    else this.rules(false);
    this.environment();
  }

  /** A guest's settings follow the match: each rule the panel names is as the match holds it (nothing is asked). */
  private mirror(): void {
    const rules = this.link.rules();
    const s = this.settings as unknown as Record<RuleSetting, boolean | string>;
    for (const key of RULE_SETTINGS) if (s[key] !== rules[key]) s[key] = this.asked[key] = rules[key];
  }

  /**
   * One `setRules` action for the settings that differ — from what the sim holds (`all`: the panel is the word, and a
   * rule changed behind its back goes back to it), or from what was last asked (a setting written since).
   */
  private rules(all: boolean): void {
    const s = this.settings;
    const now = all ? this.link.rules() : this.asked;
    let changed: Partial<Record<RuleSetting, boolean | string>> | null = null;
    for (const key of RULE_SETTINGS) {
      const want = s[key];
      if (now[key] !== want) (changed ??= {})[key] = want;
      this.asked[key] = want;
    }
    if (changed) this.link.dispatch({ type: "setRules", rules: changed as Partial<SimRules> });
  }

  /** The hour and the moon: asked for when the settings changed, then read back as the sim holds them. */
  private environment(): void {
    const s = this.settings;
    if (!this.link.guest && (s.timeOfDay !== this.hour || s.moonlight !== this.moon)) {
      this.hour = s.timeOfDay;
      this.moon = s.moonlight;
      this.link.dispatch({ type: "setTimeOfDay", hour: s.timeOfDay, moonlight: s.moonlight });
    }
    // What the sim holds is what is shown (another's action, a mode's own hour, later a server's word).
    const env = this.link.env();
    if (!env) return;
    if (env.hour !== wrapHours(s.timeOfDay)) this.hour = s.timeOfDay = env.hour;
    if (env.moonlight !== clamp01(s.moonlight)) this.moon = s.moonlight = env.moonlight;
  }
}
