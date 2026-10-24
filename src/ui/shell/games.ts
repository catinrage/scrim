/**
 * The games the main menu offers (shell.md SH.2: "Play → the games, from the
 * mode registry"): one entry per game mode that declares how the menu lists
 * it (client/looks/mode-huds.ts `ModeMenu`: its title, a one-line blurb, the
 * backdrop), in the registry's order — never a list kept here. What the entry
 * says beyond that is read off the mode itself: its teams (and their names),
 * what wins it, the map and the bots a match of it opens with, the hour when
 * it has one of its own.
 *
 * Pure: the registries are arguments (the game's by default), so tests hand
 * in their own. The demo (core/demo-gate.ts) lists only the games marked for
 * it, in the order they are marked with.
 */
import { MODE_HUDS, type ModeHud, type ModeVariant } from "../../client/looks/mode-huds";
import { DEMO } from "../../core/demo-gate";
import { DEFAULT_MAP_ID, MAPS } from "../../maps";
import { TEAMS } from "../../sim/content";
import type { MapDef } from "../../sim/map-types";
import { modes, type GameModeDef } from "../../sim/teams/modes";

/** A team in play in a game: its id (TEAMS) and the name the menu prints. */
export interface GameTeam {
  readonly id: string;
  readonly name: string;
}

/** A game in the menu's list. */
export interface GameEntry {
  /** Its mode (the sim's MODES id: what `?mode=` takes). */
  readonly id: string;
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
  // appended (the Tutorial: where a new player begins)
  /** A short word beside its title ("Start here"); absent: none. */
  readonly mark?: string;
  /** Picked, it starts at once with its default setup (no setup screen). */
  readonly direct?: boolean;
}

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

/** A mode's menu entries in the order the menu lists them: the registry's; in the demo, those marked for it, by their mark. */
function listed(huds: Readonly<Record<string, ModeHud>>, demo: boolean): [string, ModeHud][] {
  const all = Object.entries(huds);
  if (!demo) return all;
  return all.filter(([, hud]) => hud.menu?.demo !== undefined).sort(([, a], [, b]) => a.menu!.demo! - b.menu!.demo!);
}

/** The games the menu lists: every mode with a menu entry that the sim knows, in the registry's order (`demo`: see `listed`). */
export function menuGames(src: GameSources = gameSources(), demo = DEMO): GameEntry[] {
  const out: GameEntry[] = [];
  for (const [id, hud] of listed(src.huds, demo)) {
    const mode = src.modes[id];
    if (!mode || !hud.menu) continue;
    const teams = mode.teams.map((t) => ({ id: t, name: src.teamName(t) ?? t }));
    const map = hud.map ?? src.defaultMap;
    const bots = rosterOf(hud, teams.length);
    // Its facts: its own where it says them (a game that is not sides playing to a score), else read off the mode — and the map.
    const facts = hud.menu.facts ?? [teams.length === 1 ? teams[0]!.name : plural(teams.length, "team"), ...goalFacts(mode)];
    out.push({
      id,
      title: hud.menu.title,
      blurb: hud.menu.blurb,
      backdrop: hud.menu.backdrop,
      facts: [...facts, src.maps.find((m) => m.id === map)?.name ?? map],
      teams,
      map,
      bots,
      ...(mode.env?.hour !== undefined ? { hour: mode.env.hour } : {}),
      link: mode.link === true,
      ...(mode.scriptedRoster ? { scriptedRoster: true } : {}),
      ...(hud.menu.mark ? { mark: hud.menu.mark } : {}),
      ...(hud.menu.direct ? { direct: true } : {}),
      // (A form that names a mode the sim does not know is not offered.)
      ...(hud.menu.variants ? { variants: hud.menu.variants.filter((f) => f.mode === undefined || src.modes[f.mode] !== undefined) } : {}),
    });
  }
  return out;
}

/** What the demo lets a page start besides the menu (the sandbox panel's Mode and Map groups): its games' modes, and the maps they open on. */
export function demoPlay(src: GameSources = gameSources()): { readonly modes: ReadonlySet<string>; readonly maps: ReadonlySet<string> } {
  const games = menuGames(src, true);
  return { modes: new Set(games.map((g) => g.id)), maps: new Set(games.map((g) => g.map)) };
}
