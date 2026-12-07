/**
 * A match's setup in the main menu (shell.md SH.2: "setup — map, bots,
 * difficulty, time of day, weather — then start"): what the player has
 * chosen, the rows the menu prints for it, how a row steps, and the match it
 * starts.
 *
 * Every choice comes from a registry: the maps (src/maps; a test's own are
 * left out, and a game is offered those that suit it: `MapDef.modes`), the
 * bot difficulties (BOT_DIFFICULTIES), the weather presets, the game's own
 * teams. Start makes the match inside the page: `setupPlan`
 * is the plan the session builds its game from (client/session), with no
 * address in between; `matchUrl` is the address that opens the same match by
 * itself (a bookmark, the console) — the two agree, and a test holds them to
 * it.
 *
 * Pure and immutable: a step returns a new setup.
 */
import { MAX_BOTS_PER_TEAM } from "../../client/game";
import { capRoster, MAX_BOTS } from "../../sim/recipe";
import type { MatchPlan } from "../../client/session/spec";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../../client/settings";
import { PRESET_WIND, WEATHER_KINDS, type WeatherKind } from "../../client/weather";
import { mapById, MAPS, mapSuits } from "../../maps";
import { BOT_DIFFICULTIES } from "../../sim/content";
import { TEST_PREFIX } from "../../sim/registry";
import { clockText, dayPart } from "../format";
import { WEATHER_NAME } from "../weather-format";
import { modeOf, type GameEntry } from "./games";
import { MENU_OPTION } from "./gate";
import { adjustRule, changedOf, ruleRows, RULES_FIELD, type RuleField } from "./rules";
import { fieldSetting } from "../../client/config";
import { rulesPlan, rulesText, settingOfRule } from "../../client/match-rules";
import { MATCH_RULES, type RuleValue, type RuleValues } from "../../sim/match-rules";

/** What the player has chosen for a match. */
export interface MatchSetup {
  /** The game (a mode id). */
  readonly mode: string;
  /** The map (a MAPS id). */
  readonly map: string;
  /** Bots per team in play (index 0: the player's side). */
  readonly bots: readonly number[];
  /** How well they fight (a BOT_DIFFICULTIES id). */
  readonly difficulty: string;
  /** The hour it opens at (0..24). */
  readonly hour: number;
  readonly weather: WeatherKind;
  /** The form of the game it is played in (a `GameEntry.variants` id); absent: the game's own (its first, where it has several). */
  readonly variant?: string;
  // appended (match rules: ui/shell/rules.ts)
  /** The match rules the player stepped (by id), over the game's own; absent: none. */
  readonly rules?: RuleValues;
  /** Its Rules are open (their rows listed under the header). */
  readonly rulesOpen?: boolean;
  // appended (M10 SC3: scripts — the desktop app's addons/ folder, client/addons.ts)
  /** The scripts it is played with: addons, by file name; absent: none. */
  readonly scripts?: readonly string[];
}

/** What a page opens with when its address names nothing: where a setup starts, and what its address may leave out. */
export type SetupBaseline = Pick<MatchSetup, "difficulty" | "hour" | "weather"> & {
  /** The match rules that are settings the page remembers (the fog of war, sound pings): a local match starts with them. */
  readonly rules?: RuleValues;
};

/** The match rules of a baseline: those that are settings too, and kept by the page (client/config: `remembered`). */
function keptRules(s: Partial<SandboxSettings>): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  for (const def of MATCH_RULES.all) {
    const field = settingOfRule(def.id);
    const v = field ? s[field] : undefined;
    if (field && fieldSetting(field)?.remembered && (typeof v === "boolean" || typeof v === "number")) out[def.id] = v;
  }
  return out;
}

/** The baseline of the player's own settings (the defaults under what the page remembers). */
export const baselineOf = (s: Pick<SandboxSettings, "botDifficulty" | "timeOfDay" | "weather"> & Partial<SandboxSettings> = DEFAULT_SETTINGS): SetupBaseline => ({
  difficulty: s.botDifficulty,
  hour: s.timeOfDay,
  weather: s.weather,
  rules: keptRules(s),
});

interface Named<T extends string = string> {
  readonly id: T;
  readonly name: string;
}

/** A map to choose: with the modes it suits when it names them (`MapDef.modes`; none: every mode). */
export interface MapChoice extends Named {
  readonly modes?: readonly string[];
}

/** What the rows choose among. */
export interface SetupChoices {
  /** Every map; a game is offered those that suit it (`mapsOf`). */
  readonly maps: readonly MapChoice[];
  readonly difficulties: readonly Named[];
  readonly weathers: readonly Named<WeatherKind>[];
  /** Most bots a team takes. */
  readonly maxBots: number;
  /** Most bots in all, every team's (absent: no more than `maxBots` a team). */
  readonly maxTotal?: number;
  // appended (M10 SC3)
  /** The scripts there are to play with (the desktop app's addons/ folder, by file name); absent or none: no Scripts row. */
  readonly scripts?: readonly string[];
}

/** The game's own choices: its maps (not a test's), its difficulties, the weather presets. */
export const setupChoices = (): SetupChoices => ({
  // An empty mode list is a scripted-only map: its server preset supplies the game, not the ordinary Play menu.
  maps: MAPS.filter((m) => !m.id.startsWith(TEST_PREFIX) && m.modes?.length !== 0).map((m) => ({ id: m.id, name: m.name, ...(m.modes ? { modes: m.modes } : {}) })),
  difficulties: BOT_DIFFICULTIES.all.filter((d) => !d.id.startsWith(TEST_PREFIX)).map((d) => ({ id: d.id, name: d.name })),
  weathers: WEATHER_KINDS.map((k) => ({ id: k, name: WEATHER_NAME[k] })),
  maxBots: MAX_BOTS_PER_TEAM,
  maxTotal: MAX_BOTS,
});

/** How many more bots `bots` takes on any one team under `c`'s limit of them in all. */
export const totalRoom = (bots: readonly number[], c: Pick<SetupChoices, "maxTotal">): number => (c.maxTotal === undefined ? Number.POSITIVE_INFINITY : c.maxTotal - bots.reduce((a, n) => a + n, 0));

/** The maps game mode `mode` is offered: those that suit it, in the choices' order. */
export const mapsOf = (c: Pick<SetupChoices, "maps">, mode: string): readonly MapChoice[] => c.maps.filter((m) => mapSuits(m, mode));

/**
 * A row of the setup: `variant` (the form of a game that has several), `map`, `difficulty`, `hour`, `weather`,
 * `bots:<team index>`, or the Rules — their header (`rules`) and a rule's (`rule:<id>`: ui/shell/rules.ts).
 */
export type SetupField = "variant" | "map" | "difficulty" | "hour" | "weather" | `bots:${number}` | RuleField | "scripts";

export interface SetupRow {
  readonly field: SetupField;
  /** The small label in front: "Map", "Raiders". */
  readonly label: string;
  /** Smaller still, beside it: "your side"; empty: none. */
  readonly note: string;
  /** What is chosen: "Dust Yard", "2 bots", "19:30 · Dusk". */
  readonly value: string;
  /** A step back and a step on are possible (a list that goes round always; a count at its end not). */
  readonly less: boolean;
  readonly more: boolean;
}

/** The hours step by half an hour. */
export const HOUR_STEP = 0.5;

/** The hour game `game` opens at by itself: its own when it has one (a heist's night), else the baseline's. */
export const ownHour = (game: Pick<GameEntry, "hour">, base: SetupBaseline): number => game.hour ?? base.hour;

/**
 * A game's setup as the page would open it by itself: its own map and bots, the baseline's difficulty and weather, and
 * the hour — the game's own when it has one, else the baseline's.
 */
export function defaultSetup(game: GameEntry, base: SetupBaseline = baselineOf()): MatchSetup {
  const first = game.variants?.[0];
  return {
    mode: game.id,
    map: game.map,
    bots: [...game.bots],
    difficulty: base.difficulty,
    hour: ownHour(game, base),
    weather: game.defaultWeather ?? base.weather,
    ...(first ? { variant: first.id } : {}),
    ...(game.script ? { scripts: [game.script] } : {}),
  };
}

/** The form `setup` is played in: the one it names among the game's, else the game's first (none: a game of one form). */
export function variantOf(setup: Pick<MatchSetup, "variant">, game: Pick<GameEntry, "variants">): NonNullable<GameEntry["variants"]>[number] | undefined {
  const forms = game.variants ?? [];
  return forms.find((f) => f.id === setup.variant) ?? forms[0];
}

const botsText = (n: number): string => (n === 0 ? "No bots" : `${n} bot${n === 1 ? "" : "s"}`);
const nameOf = (list: readonly Named[], id: string): string => list.find((x) => x.id === id)?.name ?? id;

/**
 * The rows the menu prints for a setup, in order: the map, a row of bots per team, the difficulty, the hour, the
 * weather, then the Rules (`base`: the baseline the rules' defaults read — the player's kept fog of war).
 */
export function setupRows(setup: MatchSetup, game: GameEntry, c: SetupChoices = setupChoices(), base?: SetupBaseline): SetupRow[] {
  const teams = game.teams;
  const difficulty = c.difficulties.findIndex((d) => d.id === setup.difficulty);
  // The maps this game is played on: one alone has nothing to step to.
  const maps = mapsOf(c, modeOf(game));
  // The game's forms, where it has several (a match, a short one, practice): the first row.
  const forms = game.variants ?? [];
  const form: SetupRow[] = forms.length > 1 ? [{ field: "variant", label: "Match", note: "", value: variantOf(setup, game)?.name ?? "", less: true, more: true }] : [];
  return [
    ...form,
    { field: "map", label: "Map", note: "", value: nameOf(c.maps, setup.map), less: maps.length > 1, more: maps.length > 1 },
    ...(game.scriptedRoster ? [] : teams).map((team, t): SetupRow => {
      const n = setup.bots[t] ?? 0;
      // One team (a free-for-all): simply the bots; several: each side's, the player's first.
      const single = teams.length === 1;
      return { field: `bots:${t}`, label: single ? "Bots" : team.name, note: single ? "" : t === 0 ? "your side" : "against you", value: botsText(n), less: n > 0, more: n < c.maxBots && totalRoom(setup.bots, c) > 0 };
    }),
    { field: "difficulty", label: "Difficulty", note: "", value: nameOf(c.difficulties, setup.difficulty), less: difficulty > 0, more: difficulty >= 0 && difficulty < c.difficulties.length - 1 },
    { field: "hour", label: "Time", note: "", value: `${clockText(setup.hour)} · ${dayPart(setup.hour)}`, less: true, more: true },
    { field: "weather", label: "Weather", note: "", value: nameOf(c.weathers, setup.weather), less: c.weathers.length > 1, more: c.weathers.length > 1 },
    ...(game.script ? [] : scriptsRows(setup, c)),
    ...ruleRows(setup, game, false, base),
  ];
}

/** What the Scripts row steps through: none, each addon alone, then all of them (one alone: none, it). */
export function scriptChoices(c: Pick<SetupChoices, "scripts">): (readonly string[])[] {
  const all = c.scripts ?? [];
  return [[], ...all.map((f) => [f]), ...(all.length > 1 ? [all] : [])];
}

/** The Scripts row (M10 SC3), where there are addons to play with: what is chosen — none, one by its name, "All (n)". */
export function scriptsRows(setup: Pick<MatchSetup, "scripts">, c: Pick<SetupChoices, "scripts">): SetupRow[] {
  const all = c.scripts ?? [];
  if (all.length === 0) return [];
  const chosen = (setup.scripts ?? []).filter((f) => all.includes(f));
  const value = chosen.length === 0 ? "None" : chosen.length === 1 ? chosen[0]!.replace(/\.(m?[jt]s)$/i, "") : chosen.length === all.length ? `All (${all.length})` : `${chosen.length} scripts`;
  return [{ field: "scripts", label: "Scripts", note: "addons", value, less: true, more: true }];
}

/** `setup` with its Scripts stepped by `dir` (round `scriptChoices`). */
function stepScripts(setup: MatchSetup, dir: 1 | -1, c: Pick<SetupChoices, "scripts">): MatchSetup {
  const list = scriptChoices(c);
  if (list.length < 2) return setup;
  const now = (setup.scripts ?? []).join("\n");
  const at = list.findIndex((l) => l.join("\n") === now);
  const next = list[((at < 0 ? 0 : at) + dir + list.length) % list.length]!;
  if (next.length === 0) {
    const { scripts: _gone, ...rest } = setup;
    return rest;
  }
  return { ...setup, scripts: [...next] };
}

/** The id `dir` steps on from `id` in `list`: round the list (`wrap`), or held at its ends. An unknown id starts at the first. */
function stepIn<T extends string>(list: readonly Named<T>[], id: string, dir: 1 | -1, wrap: boolean): T | null {
  if (list.length === 0) return null;
  const at = list.findIndex((x) => x.id === id);
  if (at < 0) return list[0]!.id;
  const next = wrap ? (at + dir + list.length) % list.length : Math.min(list.length - 1, Math.max(0, at + dir));
  return list[next]!.id;
}

/**
 * `setup` with row `field` stepped by `dir` (back or on). The same object when the step changes nothing (a count at its
 * end). `game`: the game being set up — its forms are what the `variant` row steps through (without it, that row stays).
 */
export function adjustSetup(setup: MatchSetup, field: SetupField, dir: 1 | -1, c: SetupChoices = setupChoices(), game?: Pick<GameEntry, "variants" | "baseMode">, base?: SetupBaseline): MatchSetup {
  if (field === RULES_FIELD || field.startsWith("rule:")) return adjustRule(setup, field, dir, game ?? {}, base);
  if (field === "scripts") return stepScripts(setup, dir, c);
  if (field === "variant") {
    // Round the game's forms.
    const forms = (game?.variants ?? []).map((f) => ({ id: f.id, name: f.name }));
    const variant = stepIn(forms, variantOf(setup, game ?? {})?.id ?? "", dir, true);
    return variant === null || variant === setup.variant ? setup : { ...setup, variant };
  }
  if (field === "map") {
    // Round the maps the setup's game is played on.
    const map = stepIn(mapsOf(c, game?.baseMode ?? setup.mode), setup.map, dir, true);
    return map === null || map === setup.map ? setup : { ...setup, map };
  }
  if (field === "difficulty") {
    const difficulty = stepIn(c.difficulties, setup.difficulty, dir, false);
    return difficulty === null || difficulty === setup.difficulty ? setup : { ...setup, difficulty };
  }
  if (field === "weather") {
    const weather = stepIn(c.weathers, setup.weather, dir, true);
    return weather === null || weather === setup.weather ? setup : { ...setup, weather };
  }
  if (field === "hour") {
    // Round the clock, on the half hours.
    const hour = (((Math.round(setup.hour / HOUR_STEP) + dir) * HOUR_STEP) % 24 + 24) % 24;
    return { ...setup, hour };
  }
  const team = Number(field.slice("bots:".length));
  if (!Number.isInteger(team) || team < 0 || team >= setup.bots.length) return setup;
  const now = setup.bots[team]!;
  const next = Math.min(c.maxBots, now + Math.max(0, totalRoom(setup.bots, c)), Math.max(0, now + dir));
  return next === now ? setup : { ...setup, bots: setup.bots.map((n, t) => (t === team ? next : n)) };
}

/** The options of an address a setup decides, or that belonged to the page left behind: cleared before the setup's are written. */
export const SETUP_OPTIONS = [MENU_OPTION, "mode", "map", "bots", "teams", "ffa", "limit", "minutes", "difficulty", "time", "weather", "join", "name", "admin", "side", "rules", "scripts"] as const;

const sameRoster = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

/**
 * The address that starts the match `setup` describes, from the page's own `href` (client/url-options.ts reads it):
 * always its `mode` — so the address opens a match, never the menu — and only what differs from what the page would
 * open by itself: the game's own map, bots and hour (the baseline's, when the game has none of its own), the
 * baseline's difficulty and weather. The menu's own option and the options of any match before it go; the rest of the
 * address (`?live`, `?boot=1` …) stays.
 */
export function matchUrl(href: string, setup: MatchSetup, game: GameEntry, base: SetupBaseline = baselineOf()): string {
  const url = new URL(href);
  const q = url.searchParams;
  for (const key of SETUP_OPTIONS) q.delete(key);
  // The form it is played in: another mode of the registry in the game's place, or the game's own with other knobs.
  const form = variantOf(setup, game);
  q.set("mode", form?.mode ?? modeOf(game));
  if (form?.options?.scoreLimit !== undefined) q.set("limit", String(form.options.scoreLimit));
  if (form?.options?.timeLimit !== undefined) q.set("minutes", String(form.options.timeLimit / 60));
  if (setup.map !== game.map || game.baseMode !== undefined) q.set("map", setup.map);
  if (!sameRoster(setup.bots, game.bots) || game.customBots === true) q.set("bots", setup.bots.join("v"));
  if (setup.difficulty !== base.difficulty) q.set("difficulty", setup.difficulty);
  if (setup.hour !== ownHour(game, base)) q.set("time", String(setup.hour));
  if (setup.weather !== base.weather) q.set("weather", setup.weather);
  // The match rules that differ from the game's own (client/match-rules.ts: as the server's flags write them).
  const rules = changedOf(setup, game, base);
  if (Object.keys(rules).length > 0) q.set("rules", rulesText(rules));
  // The scripts it is played with (client/addons.ts).
  if (setup.scripts && setup.scripts.length > 0) q.set("scripts", setup.scripts.join(","));
  return url.toString();
}

/** `params` without the options a setup decides (SETUP_OPTIONS): what of the page's address a match started from the menu keeps. */
export function withoutSetup(params: URLSearchParams): URLSearchParams {
  const rest = new URLSearchParams(params);
  for (const key of SETUP_OPTIONS) rest.delete(key);
  return rest;
}

/**
 * The plan of the match `setup` describes (client/session/spec.ts: what its game is built with), over `page` — the
 * options of the page's own address that are not a setup's (`?ai=0`, `?solid=0` …: client/url-options.ts read of
 * `withoutSetup`). As `matchUrl`: always its mode, and only what differs from what the game opens by itself — its
 * own map, bots and hour, the baseline's difficulty and weather (so a mode's own hour stays its own: the row shows
 * it, and only moving the row says another).
 */
export function setupPlan(setup: MatchSetup, game: GameEntry, base: SetupBaseline = baselineOf(), page: MatchPlan = {}): MatchPlan {
  const settings: Partial<SandboxSettings> = { ...page.settings };
  if (setup.difficulty !== base.difficulty && BOT_DIFFICULTIES.has(setup.difficulty)) settings.botDifficulty = setup.difficulty;
  if (setup.hour !== ownHour(game, base) || (game.baseMode !== undefined && game.hour !== undefined)) settings.timeOfDay = setup.hour;
  if (setup.weather !== base.weather) {
    // A preset brings its own wind, as picking it in the sandbox panel does.
    settings.weather = setup.weather;
    settings.windStrength = PRESET_WIND[setup.weather];
  }
  const form = variantOf(setup, game);
  // The match rules that differ from the game's own: those that are settings too into its settings, the rest its rules.
  const ruled = rulesPlan(changedOf(setup, game, base));
  Object.assign(settings, ruled.settings);
  const pkgRules = { ...(game.packageData?.attributes?.rules ?? {}), ...(game.packageRules ?? {}) };
  const pkgModeOptions = { ...(game.packageData?.attributes?.modeOptions ?? {}), ...(game.packageModeOptions ?? {}), ...(form?.options ?? {}) };
  const useCustomMap = game.customMapDef !== undefined && setup.map === game.map;
  return {
    ...page,
    ...(Object.keys(ruled.rules).length > 0 ? { rules: { ...page.rules, ...ruled.rules } } : {}),
    ...(Object.keys(pkgRules).length > 0 ? { packageRules: pkgRules } : {}),
    ...(game.packageData ? { packageData: game.packageData } : {}),
    ...(game.packageUi ? { packageUi: game.packageUi } : {}),
    ...(game.packageShaders ? { packageShaders: game.packageShaders } : {}),
    mode: form?.mode ?? modeOf(game),
    ...(Object.keys(pkgModeOptions).length > 0 ? { modeOptions: pkgModeOptions } : {}),
    ...(useCustomMap ? { map: game.customMapDef } : setup.map !== game.map || game.baseMode !== undefined ? { map: mapById(setup.map) } : {}),
    ...(!sameRoster(setup.bots, game.bots) || game.customBots === true ? { bots: capRoster(setup.bots) } : {}),
    ...(setup.scripts && setup.scripts.length > 0 ? { scripts: [...setup.scripts] } : {}),
    settings,
  };
}
