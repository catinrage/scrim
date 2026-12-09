/**
 * The games the main menu offers (Play & Host a game):
 * - **Modes** (`"mode"`): core Scrim tactical shooter modes from `MODE_HUDS`
 * - **Scenarios** (`"scenario"`): shipped first-party experiences (`Deadwatch`, `Wildcard`, `Heist`, `Nightfall`, `Beacon`,
 *   plus experimental `Shardfall` and `Base War` in Dev builds: `core/dev-gate.ts`)
 * - **Custom** (`"custom"`): community `.ts`/`.js` scripts from `%APPDATA%\Scrim\addons\` alongside shipped starter
 *   examples (`Gun Game`, `One in the Chamber`: `custom-games/catalog.ts`)
 *
 * Tutorial (`mainMenu: true`) is exposed via `tutorialGame()` directly on the Main Menu instead of inside Play's tabs.
 */
import type { AddonMeta } from "../../client/addon-meta";
import { addonPackageBundle, type LocalAddonPackageData } from "../../client/addons";
import { MODE_HUDS, type ModeHud, type ModeVariant } from "../../client/looks/mode-huds";
import type { WeatherKind } from "../../client/weather";
import { DEV } from "../../core/dev-gate";
import { STARTER_CUSTOM_GAMES } from "../../custom-games/catalog";
import { DEFAULT_MAP_ID, MAPS } from "../../maps";
import type { PackageDataBundle } from "../../packages/data";
import type { ValidatedPackageShader } from "../../packages/shaders";
import type { PackageUiBundle } from "../../packages/ui";
import { TEAMS } from "../../sim/content";
import type { MapDef } from "../../sim/map-types";
import type { SimRules } from "../../sim/state";
import { modes, type GameModeDef } from "../../sim/teams/modes";
import { SCRIPTED_MODE } from "../../sim/teams/mode-scripted";
import { TUTORIAL_MODE } from "../../sim/tutorial/types";

/** The three Play / Host tabs. */
export type GameCategory = "mode" | "scenario" | "custom";

export const PLAY_TABS: readonly { readonly id: GameCategory; readonly label: string }[] = [
  { id: "mode", label: "Modes" },
  { id: "scenario", label: "Scenarios" },
  { id: "custom", label: "Custom" },
];

/** A team in play in a game: its id (TEAMS) and the name the menu prints. */
export interface GameTeam {
  readonly id: string;
  readonly name: string;
}

/** A game in the menu's list. */
export interface GameEntry {
  /** Unique entry id in the menu: the sim mode id for modes/scenarios, or `"custom:<file>"` for custom script games. */
  readonly id: string;
  /** Underlying sim mode id (when `id` is a custom game wrapper such as `"custom:gun-game.ts"`). */
  readonly baseMode?: string;
  /** Which Play / Host tab lists this entry. */
  readonly category: GameCategory;
  /** Script filename automatically hosted when this custom game starts (e.g. `"gun-game.ts"`). */
  readonly script?: string;
  readonly title: string;
  readonly blurb: string;
  /** The view behind the menu while it is picked (a BACKDROPS id). */
  readonly backdrop: string;
  /** Short facts, as print: "2 teams", "First to 25", "10 min", "Dust Yard". */
  readonly facts: readonly string[];
  /** The teams in play, in index order: the player is on the first. */
  readonly teams: readonly GameTeam[];
  /** The map (MAPS id) and the bots per team a match of it opens with, unless the setup says otherwise. */
  readonly map: string;
  readonly bots: readonly number[];
  /** The hour it opens at when it has one of its own (the mode's environment: a heist's night); absent: the page's. */
  readonly hour?: number;
  // appended (M9: Host a game — ui/shell/host.ts)
  /** It can be played over a link (`GameModeDef.link`): Host a game offers it. */
  readonly link: boolean;
  // appended (Strike: a game played in more than one form — ui/shell/setup.ts, the "Match" row)
  /** The forms its setup offers, the first its own; absent: it has one. */
  readonly variants?: readonly ModeVariant[];
  readonly scriptedRoster?: boolean;
  // appended (badges & direct-start entries)
  /** A short word beside its title ("Start here", "Example", "Addon"); absent: none. */
  readonly mark?: string;
  /** Picked, it starts at once with its default setup (no setup screen). */
  readonly direct?: boolean;
  /** True when a custom addon manifest explicitly specified its default bot counts. */
  readonly customBots?: boolean;
  // appended (Dota-style self-contained Custom Game addon packages)
  /** True when backed by a folder package (`addons/<folder>/scrim.json`). */
  readonly isPackage?: boolean;
  /** True when the folder package includes its own `.scrimmap.json` custom map. */
  readonly hasCustomMap?: boolean;
  /** Parsed custom `MapDef` from a local folder package (for single-player local Play). */
  readonly customMapDef?: MapDef;
  /** Package author declared in `scrim.json`. */
  readonly author?: string;
  /** Default weather preset declared in `scrim.json`. */
  readonly defaultWeather?: WeatherKind;
  /** Default max players declared in `scrim.json`. */
  readonly maxPlayers?: number;
  /** Direct sim rule overrides declared in `scrim.json`. */
  readonly packageRules?: Partial<SimRules>;
  /** Mode option overrides declared in `scrim.json`. */
  readonly packageModeOptions?: Readonly<Record<string, number>>;
  /** Parsed static package data (`data/attributes.json`, `data/teams.json`). */
  readonly packageData?: PackageDataBundle;
  readonly packageUi?: PackageUiBundle;
  readonly packageShaders?: ReadonlyMap<string, ValidatedPackageShader>;
}

/** The sim mode id that runs for `game` (`baseMode` for custom script games, `id` for modes & scenarios). */
export const modeOf = (game: Pick<GameEntry, "id" | "baseMode">): string => game.baseMode ?? game.id;

/** What the list is read from. */
export interface GameSources {
  /** The modes' presentation data, by mode id (their order is the list's). */
  readonly huds: Readonly<Record<string, ModeHud>>;
  /** The sim's modes, by id. */
  readonly modes: Readonly<Record<string, GameModeDef>>;
  readonly maps: readonly MapDef[];
  /** A team's name by its id (undefined: its id is printed). */
  teamName(id: string): string | undefined;
  /** The map a mode without one of its own opens on. */
  readonly defaultMap: string;
}

/** The game's own registries. */
export const gameSources = (): GameSources => ({
  huds: MODE_HUDS,
  modes: modes(),
  maps: MAPS,
  teamName: (id) => TEAMS.find(id)?.name,
  defaultMap: DEFAULT_MAP_ID,
});

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What a mode plays to, from its own knobs: "First to 25", "10 min"; neither: "Open-ended". */
export function goalFacts(mode: Pick<GameModeDef, "options">): string[] {
  const score = mode.options?.scoreLimit ?? 0;
  const time = mode.options?.timeLimit ?? 0;
  const out: string[] = [];
  if (score > 0) out.push(`First to ${score}`);
  if (time > 0) out.push(`${Math.round(time / 60)} min`);
  return out.length > 0 ? out : ["Open-ended"];
}

/** The bots per team a mode opens with, one count per team in play (none where its roster names none). */
const rosterOf = (hud: ModeHud, teams: number): number[] => Array.from({ length: teams }, (_, t) => Math.max(0, Math.floor(hud.bots[t] ?? 0)));

/** Build one `GameEntry` from a mode registry entry and its `ModeHud`. */
function buildEntry(id: string, hud: ModeHud, mode: GameModeDef, src: GameSources): GameEntry {
  const teams = mode.teams.map((t) => ({ id: t, name: src.teamName(t) ?? t }));
  const map = hud.map ?? src.defaultMap;
  const bots = rosterOf(hud, teams.length);
  const facts = hud.menu!.facts ?? [teams.length === 1 ? teams[0]!.name : plural(teams.length, "team"), ...goalFacts(mode)];
  return {
    id,
    category: hud.menu!.category ?? "mode",
    title: hud.menu!.title,
    blurb: hud.menu!.blurb,
    backdrop: hud.menu!.backdrop,
    facts: [...facts, src.maps.find((m) => m.id === map)?.name ?? map],
    teams,
    map,
    bots,
    ...(mode.env?.hour !== undefined ? { hour: mode.env.hour } : {}),
    link: mode.link === true,
    ...(mode.scriptedRoster ? { scriptedRoster: true } : {}),
    ...(hud.menu!.mark ? { mark: hud.menu!.mark } : {}),
    ...(hud.menu!.direct ? { direct: true } : {}),
    ...(hud.menu!.variants ? { variants: hud.menu!.variants.filter((f) => f.mode === undefined || src.modes[f.mode] !== undefined) } : {}),
  };
}

/** Build one `"custom"` tab `GameEntry` backed by a script file or folder package and a base sim mode. */
function buildCustomEntry(
  file: string,
  title: string,
  blurb: string,
  rawMode: string,
  rawMap: string | undefined,
  mark: string,
  src: GameSources,
  extra?: {
    readonly bots?: readonly number[];
    readonly version?: string;
    readonly author?: string;
    readonly isPackage?: boolean;
    readonly hasCustomMap?: boolean;
    readonly defaultHour?: number;
    readonly defaultWeather?: WeatherKind;
    readonly maxPlayers?: number;
    readonly rules?: Partial<SimRules>;
    readonly modeOptions?: Readonly<Record<string, number>>;
    readonly pkgBundle?: LocalAddonPackageData | null;
  },
): GameEntry | null {
  const modeId = rawMode && src.modes[rawMode]
    ? rawMode
    : extra?.isPackage && src.modes[SCRIPTED_MODE]
      ? SCRIPTED_MODE
      : src.modes.dm
        ? "dm"
        : Object.keys(src.modes)[0];
  if (!modeId) return null;
  const mode = src.modes[modeId]!;
  const hud = src.huds[modeId] ?? Object.values(src.huds)[0];
  if (!hud) return null;
  const teams = mode.teams.map((t) => ({ id: t, name: src.teamName(t) ?? t }));
  const customMapDef = extra?.pkgBundle?.customMap;
  const map = rawMap && src.maps.some((m) => m.id === rawMap) ? rawMap : hud.map ?? src.defaultMap;
  const hasCustomBots = Array.isArray(extra?.bots) && extra.bots.length > 0;
  const bots = hasCustomBots
    ? Array.from({ length: teams.length }, (_, t) => Math.max(0, Math.floor(extra!.bots![t] ?? extra!.bots![extra!.bots!.length - 1] ?? 0)))
    : rosterOf(hud, teams.length);
  const mapName = customMapDef ? customMapDef.name : (src.maps.find((m) => m.id === map)?.name ?? map);
  const modeLabel = hud.menu?.title ?? modeId;
  const hour = extra?.defaultHour ?? mode.env?.hour;
  return {
    id: `custom:${file}`,
    baseMode: modeId,
    category: "custom",
    script: file,
    title,
    blurb,
    backdrop: hud.menu?.backdrop ?? "yard-square",
    facts: [
      modeLabel,
      ...(extra?.version ? [`v${extra.version}`] : []),
      ...(extra?.author ? [`by ${extra.author}`] : []),
      ...(extra?.hasCustomMap ? ["Custom Map"] : []),
      mapName,
    ],
    teams,
    map,
    bots,
    ...(hour !== undefined ? { hour } : {}),
    link: mode.link === true,
    mark,
    ...(hasCustomBots ? { customBots: true } : {}),
    ...(extra?.isPackage ? { isPackage: true } : {}),
    ...(extra?.hasCustomMap ? { hasCustomMap: true } : {}),
    ...(customMapDef ? { customMapDef } : {}),
    ...(extra?.author ? { author: extra.author } : {}),
    ...(extra?.defaultWeather ? { defaultWeather: extra.defaultWeather } : {}),
    ...(extra?.maxPlayers !== undefined ? { maxPlayers: extra.maxPlayers } : {}),
    ...(extra?.rules ? { packageRules: extra.rules } : {}),
    ...(extra?.modeOptions ? { packageModeOptions: extra.modeOptions } : {}),
    ...(extra?.pkgBundle?.data ? { packageData: extra.pkgBundle.data } : {}),
    ...(extra?.pkgBundle?.ui ? { packageUi: extra.pkgBundle.ui } : {}),
    ...(extra?.pkgBundle?.shaders ? { packageShaders: extra.pkgBundle.shaders } : {}),
  };
}

/** The Tutorial entry (shown directly on the Main Menu rather than inside Play's mode/scenario tabs). */
export function tutorialGame(src: GameSources = gameSources()): GameEntry | undefined {
  const hud = src.huds[TUTORIAL_MODE];
  const mode = src.modes[TUTORIAL_MODE];
  if (!hud?.menu || !mode) return undefined;
  return buildEntry(TUTORIAL_MODE, hud, mode, src);
}

/** Community addons (`%APPDATA%\Scrim\addons\`) plus shipped starter examples for the Custom tab. */
export function customGames(
  addons: readonly AddonMeta[] = [],
  src: GameSources = gameSources(),
  pkgLookup: (name: string) => LocalAddonPackageData | null = addonPackageBundle,
): GameEntry[] {
  const out: GameEntry[] = [];
  const seen = new Set<string>();
  for (const a of addons) {
    if (seen.has(a.file)) continue;
    seen.add(a.file);
    const entry = buildCustomEntry(a.file, a.title, a.blurb, a.mode, a.map, a.isPackage ? "Package" : "Addon", src, {
      bots: a.bots,
      version: a.version,
      author: a.author,
      isPackage: a.isPackage,
      hasCustomMap: a.hasCustomMap,
      defaultHour: a.defaultHour,
      defaultWeather: a.defaultWeather,
      maxPlayers: a.maxPlayers,
      rules: a.rules,
      modeOptions: a.modeOptions,
      pkgBundle: a.isPackage ? pkgLookup(a.file) : null,
    });
    if (entry) out.push(entry);
  }
  for (const s of STARTER_CUSTOM_GAMES) {
    if (seen.has(s.file)) continue;
    seen.add(s.file);
    const entry = buildCustomEntry(s.file, s.title, s.blurb, s.mode, s.map, "Example", src);
    if (entry) out.push(entry);
  }
  return out;
}

/**
 * The Modes & Scenarios the Play menu lists (excluding Tutorial, which lives on the Main Menu, and excluding `devOnly`
 * experimental games in Main releases). Pass `addons` to include the Custom tab entries too.
 */
export function menuGames(src: GameSources = gameSources(), dev = DEV, addons?: readonly AddonMeta[]): GameEntry[] {
  const out: GameEntry[] = [];
  for (const [id, hud] of Object.entries(src.huds)) {
    const mode = src.modes[id];
    if (!mode || !hud.menu) continue;
    if (hud.menu.mainMenu) continue;
    if (hud.menu.devOnly && !dev) continue;
    out.push(buildEntry(id, hud, mode, src));
  }
  if (addons !== undefined) out.push(...customGames(addons, src));
  return out;
}

/** What Main public releases allow in the sandbox panel's Mode and Map pickers (everything except `devOnly` experimental modes). */
export function mainPlay(src: GameSources = gameSources()): { readonly modes: ReadonlySet<string>; readonly maps: ReadonlySet<string> } {
  const allowedModes = new Set<string>();
  const allowedMaps = new Set<string>();
  for (const [id, hud] of Object.entries(src.huds)) {
    if (!src.modes[id]) continue;
    if (hud.menu?.devOnly) continue;
    // Also exclude variant-only modes owned by a devOnly parent (e.g. shardfall-demo).
    const devParent = Object.values(src.huds).some((parent) => parent.menu?.devOnly && parent.menu.variants?.some((v) => v.mode === id));
    if (devParent) continue;
    allowedModes.add(id);
    if (hud.map) allowedMaps.add(hud.map);
    else allowedMaps.add(src.defaultMap);
  }
  // Include any map that suits at least one Main mode.
  for (const m of src.maps) {
    if (!m.modes || m.modes.some((id) => allowedModes.has(id))) allowedMaps.add(m.id);
  }
  return { modes: allowedModes, maps: allowedMaps };
}
