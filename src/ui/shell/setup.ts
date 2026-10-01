/**
 * A match's setup in the main menu (shell.md SH.2: "setup — map, bots,
 * difficulty, time of day, weather — then start"): what the player has
 * chosen, the rows the menu prints for it, how a row steps, and the address
 * the page opens to start it.
 *
 * Every choice comes from a registry: the maps (src/maps; a test's own are
 * left out), the bot difficulties (BOT_DIFFICULTIES), the weather presets,
 * the game's own teams. Start goes by address for now, as the sandbox panel's
 * mode picker does (ui/mode-picker.ts): `matchUrl` — starting a match inside
 * the page is SH.3's.
 *
 * Pure and immutable: a step returns a new setup.
 */
import { MAX_BOTS_PER_TEAM } from "../../client/game";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../../client/settings";
import { WEATHER_KINDS, type WeatherKind } from "../../client/weather";
import { MAPS } from "../../maps";
import { BOT_DIFFICULTIES } from "../../sim/content";
import { TEST_PREFIX } from "../../sim/registry";
import { clockText, dayPart } from "../format";
import { WEATHER_NAME } from "../weather-format";
import type { GameEntry } from "./games";
import { MENU_OPTION } from "./gate";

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
}

/** What a page opens with when its address names nothing: where a setup starts, and what its address may leave out. */
export type SetupBaseline = Pick<MatchSetup, "difficulty" | "hour" | "weather">;

/** The baseline of the player's own settings (the defaults under what the page remembers). */
export const baselineOf = (s: Pick<SandboxSettings, "botDifficulty" | "timeOfDay" | "weather"> = DEFAULT_SETTINGS): SetupBaseline => ({
  difficulty: s.botDifficulty,
  hour: s.timeOfDay,
  weather: s.weather,
});

interface Named<T extends string = string> {
  readonly id: T;
  readonly name: string;
}

/** What the rows choose among. */
export interface SetupChoices {
  readonly maps: readonly Named[];
  readonly difficulties: readonly Named[];
  readonly weathers: readonly Named<WeatherKind>[];
  /** Most bots a team takes. */
  readonly maxBots: number;
}

/** The game's own choices: its maps (not a test's), its difficulties, the weather presets. */
export const setupChoices = (): SetupChoices => ({
  maps: MAPS.filter((m) => !m.id.startsWith(TEST_PREFIX)).map((m) => ({ id: m.id, name: m.name })),
  difficulties: BOT_DIFFICULTIES.all.filter((d) => !d.id.startsWith(TEST_PREFIX)).map((d) => ({ id: d.id, name: d.name })),
  weathers: WEATHER_KINDS.map((k) => ({ id: k, name: WEATHER_NAME[k] })),
  maxBots: MAX_BOTS_PER_TEAM,
});

/** A row of the setup: `map`, `difficulty`, `hour`, `weather`, or `bots:<team index>`. */
export type SetupField = "map" | "difficulty" | "hour" | "weather" | `bots:${number}`;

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

/** A game's setup as the page would open it by itself: its own map and bots, the baseline's difficulty, hour and weather. */
export function defaultSetup(game: GameEntry, base: SetupBaseline = baselineOf()): MatchSetup {
  return { mode: game.id, map: game.map, bots: [...game.bots], difficulty: base.difficulty, hour: base.hour, weather: base.weather };
}

const botsText = (n: number): string => (n === 0 ? "No bots" : `${n} bot${n === 1 ? "" : "s"}`);
const nameOf = (list: readonly Named[], id: string): string => list.find((x) => x.id === id)?.name ?? id;

/** The rows the menu prints for a setup, in order: the map, a row of bots per team, the difficulty, the hour, the weather. */
export function setupRows(setup: MatchSetup, game: GameEntry, c: SetupChoices = setupChoices()): SetupRow[] {
  const teams = game.teams;
  const difficulty = c.difficulties.findIndex((d) => d.id === setup.difficulty);
  return [
    { field: "map", label: "Map", note: "", value: nameOf(c.maps, setup.map), less: c.maps.length > 1, more: c.maps.length > 1 },
    ...teams.map((team, t): SetupRow => {
      const n = setup.bots[t] ?? 0;
      // One team (a free-for-all): simply the bots; several: each side's, the player's first.
      const single = teams.length === 1;
      return { field: `bots:${t}`, label: single ? "Bots" : team.name, note: single ? "" : t === 0 ? "your side" : "against you", value: botsText(n), less: n > 0, more: n < c.maxBots };
    }),
    { field: "difficulty", label: "Difficulty", note: "", value: nameOf(c.difficulties, setup.difficulty), less: difficulty > 0, more: difficulty >= 0 && difficulty < c.difficulties.length - 1 },
    { field: "hour", label: "Time", note: "", value: `${clockText(setup.hour)} · ${dayPart(setup.hour)}`, less: true, more: true },
    { field: "weather", label: "Weather", note: "", value: nameOf(c.weathers, setup.weather), less: c.weathers.length > 1, more: c.weathers.length > 1 },
  ];
}

/** The id `dir` steps on from `id` in `list`: round the list (`wrap`), or held at its ends. An unknown id starts at the first. */
function stepIn<T extends string>(list: readonly Named<T>[], id: string, dir: 1 | -1, wrap: boolean): T | null {
  if (list.length === 0) return null;
  const at = list.findIndex((x) => x.id === id);
  if (at < 0) return list[0]!.id;
  const next = wrap ? (at + dir + list.length) % list.length : Math.min(list.length - 1, Math.max(0, at + dir));
  return list[next]!.id;
}

/** `setup` with row `field` stepped by `dir` (back or on). The same object when the step changes nothing (a count at its end). */
export function adjustSetup(setup: MatchSetup, field: SetupField, dir: 1 | -1, c: SetupChoices = setupChoices()): MatchSetup {
  if (field === "map") {
    const map = stepIn(c.maps, setup.map, dir, true);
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
  const next = Math.min(c.maxBots, Math.max(0, now + dir));
  return next === now ? setup : { ...setup, bots: setup.bots.map((n, t) => (t === team ? next : n)) };
}

/** The options of an address a setup decides, or that belonged to the page left behind: cleared before the setup's are written. */
export const SETUP_OPTIONS = [MENU_OPTION, "mode", "map", "bots", "teams", "ffa", "limit", "minutes", "difficulty", "time", "weather"] as const;

const sameRoster = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

/**
 * The address that starts the match `setup` describes, from the page's own `href` (client/url-options.ts reads it):
 * always its `mode` — so the address opens a match, never the menu — and only what differs from what the page would
 * open by itself: the game's own map and bots, the baseline's difficulty, hour and weather. The menu's own option and
 * the options of any match before it go; the rest of the address (`?live`, `?boot=1` …) stays.
 */
export function matchUrl(href: string, setup: MatchSetup, game: GameEntry, base: SetupBaseline = baselineOf()): string {
  const url = new URL(href);
  const q = url.searchParams;
  for (const key of SETUP_OPTIONS) q.delete(key);
  q.set("mode", setup.mode);
  if (setup.map !== game.map) q.set("map", setup.map);
  if (!sameRoster(setup.bots, game.bots)) q.set("bots", setup.bots.join("v"));
  if (setup.difficulty !== base.difficulty) q.set("difficulty", setup.difficulty);
  if (setup.hour !== base.hour) q.set("time", String(setup.hour));
  if (setup.weather !== base.weather) q.set("weather", setup.weather);
  return url.toString();
}
