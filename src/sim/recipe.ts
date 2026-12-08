/**
 * The match recipe: a match built from what whoever hosts it knows — its
 * mode, its map, its bots, how well they fight, its options and its seed —
 * by one function with no client code behind it. The page builds its local
 * match with it (client/game.ts) and a headless server builds the same one
 * (the network spike had to import the client to do it: docs/plan/spikes/net.md).
 *
 * What it settles, in order:
 *
 * 1. the rules: the defaults, the mode's, the spawn protection a game gives
 *    (the mode's own, else SPAWN_PROTECTION), then `options.rules` and the
 *    bots' `difficulty` — checked like a `setRules` action (sim/rules-check.ts);
 * 2. the teams (the mode's unless `options.teams` names others; `freeForAll`
 *    turns everyone on everyone) and the mode's knobs (`options.modeOptions`);
 * 3. the environment (sim/environment.ts): the hour, the moon and the
 *    weather — `options` over the mode's own (`GameModeDef.env`) over the
 *    defaults (golden hour, a full moon, clear in the default breeze); a
 *    match always has one, its weather already there;
 * 4. the sim, then who is in it from the start: `options.players` in the
 *    order given (the page's local player; a server's join later, by
 *    `addSoldier` actions), then the bots — `bots` per team, else the mode's
 *    own (`GameModeDef.bots`) — a round at a time (`addBots`).
 *
 * The map is a definition (or one already parsed): a mode names the map it
 * opens on by id (`GameModeDef.map`) and the map registry resolves it
 * (src/maps `mapForMode`), since the sim imports no maps.
 */
import { cleanRules } from "./rules-check";
import type { JoinInit } from "./actions";
import { DEFAULT_HOUR, FULL_MOON } from "./daylight";
import type { EnvSetup } from "./environment";
import { parseMap } from "./map-parser";
import type { MapData, MapDef } from "./map-types";
import { DEFAULT_SEED, Sim } from "./sim";
import { gameSpawnProtection } from "./spawn-guard";
import type { SimRules } from "./state";
import { DEFAULT_MODE, modeById, type ModeOptions } from "./teams/mode-registry";
import { freeForAll, teamDef, type TeamsView } from "./teams/teams";
import type { TeamId } from "./types";
import { weatherSettings, type GroundState, type WeatherSettings } from "./weather-mix";

/** Bots per team in play (index = the team; team 0 is the first player's): [friends, enemies …]. */
export type BotRoster = readonly number[];

/** Most soldiers a match holds, people and bots (a server's most players too: server/config.ts). */
export const MAX_PLAYERS = 64;

/** Most bots a match takes: a full match with one person in it. */
export const MAX_BOTS = MAX_PLAYERS - 1;

/** Most bots a side a match takes (a free-for-all's one side: all of them). */
export const MAX_BOTS_PER_TEAM = MAX_BOTS;

/** Soldiers that count against MAX_PLAYERS: every one but a summon (sim/summons/: no player). */
export const playersIn = (state: { readonly soldiers: readonly { readonly summon: unknown }[] }): number => state.soldiers.filter((s) => !s.summon).length;

/** How many more soldiers a match takes before it holds MAX_PLAYERS. */
export const roomLeft = (state: { readonly soldiers: readonly { readonly summon: unknown }[] }): number => Math.max(0, MAX_PLAYERS - playersIn(state));

/** `bots` held to what a match takes: whole, none below 0, MAX_BOTS_PER_TEAM a side, and MAX_BOTS in all (the later sides give way). */
export function capRoster(bots: BotRoster, most: number = MAX_BOTS): number[] {
  let left = most;
  return bots.map((n) => {
    const take = Math.min(left, MAX_BOTS_PER_TEAM, Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)));
    left -= take;
    return take;
  });
}

/** A human in the match from its start: a soldier that is not a bot, joining its team's spawn. */
export type PlayerInit = Omit<JoinInit, "isBot" | "x" | "y" | "aim">;

/** What a match is played with besides its mode, map and bots. Every part optional. */
export interface MatchOptions {
  /** The teams in play, by index (TEAMS ids); default: the mode's. */
  readonly teams?: readonly string[];
  /** Everyone hostile, each team to itself too: a free-for-all. */
  readonly freeForAll?: boolean;
  /** The mode's knobs over its defaults (a score limit, a time limit …). */
  readonly modeOptions?: ModeOptions;
  /** Rules over the mode's (checked: sim/rules-check.ts). The rules the environment writes are its own (ENV_RULES). */
  readonly rules?: Partial<SimRules>;
  /** Seconds each spawn is protected (0: none); default: the mode's, else SPAWN_PROTECTION. */
  readonly spawnProtection?: number;
  /** The hour it opens at (0..24) and the moon's light (0..1); default: the mode's, else golden hour under a full moon. */
  readonly hour?: number;
  readonly moonlight?: number;
  /** The weather it opens in, already there (what is left out: `weatherSettings`); default: the mode's, else clear. */
  readonly weather?: Partial<WeatherSettings>;
  /** What lies on the ground as it opens (dry and bare by default). */
  readonly ground?: Partial<GroundState>;
  /** The humans in it from the start, in the order they join (before the bots). */
  readonly players?: readonly PlayerInit[];
}

/** A match to build. */
export interface MatchRecipe {
  /** The game mode (MODES id); default: the sandbox. */
  readonly mode?: string;
  /** The map: a definition, or one parsed already (src/maps `mapForMode` gives a mode's own). */
  readonly map: MapDef | MapData;
  /** Bots per team in play; default: the mode's own (`GameModeDef.bots`), else none. */
  readonly bots?: BotRoster;
  /** How well bots fight (a BOT_DIFFICULTIES id); default: the rules' ("normal"). */
  readonly difficulty?: string;
  readonly options?: MatchOptions;
  /** The seed (default: the sandbox's). */
  readonly seed?: number;
  // appended (M8b hardening)
  /** The spread's key (sim/random.ts `spreadJitter`: its server's dice; default: none). A replay of the match has it. */
  readonly salt?: readonly number[];
}

/** A match built: its sim, and the ids of the players it was built with, in their order. */
export interface Match {
  readonly sim: Sim;
  readonly players: readonly number[];
}

const isParsed = (map: MapDef | MapData): map is MapData => (map as MapData).def !== undefined;

/** Bot `i` of team `team`'s roster as it joins (its definition's: names in the order they join, primaries dealt in turn). */
export function rosterBot(st: TeamsView, team: TeamId, i: number): JoinInit {
  const { names, primaries } = teamDef(st, team).roster;
  const name = names[i] ?? `${names[i % names.length] ?? "Bot"} ${Math.floor(i / Math.max(1, names.length)) + 1}`;
  const primary = primaries[i % Math.max(1, primaries.length)];
  return { name, team, isBot: true, ...(primary ? { primary } : {}) };
}

/**
 * Add the roster's bots to the sim, a round at a time — each other team's next bot, then team 0's — so the first
 * enemy comes right after the first player and stays the first bot in the roster.
 */
export function addBots(sim: Sim, bots: BotRoster): void {
  const teams = sim.state.teams.map((_, t) => t);
  const order = [...teams.filter((t) => t !== 0), ...teams.filter((t) => t === 0)];
  // (No more soldiers than a match holds: those in it already count.)
  const capped = capRoster(teams.map((t) => bots[t] ?? 0), roomLeft(sim.state));
  const count = (t: TeamId): number => capped[t] ?? 0;
  const rounds = Math.max(0, ...order.map(count));
  for (let i = 0; i < rounds; i++) for (const t of order) if (i < count(t)) sim.addSoldier(rosterBot(sim.state, t, i));
}

/** The environment a match opens in: the options over the mode's own over the defaults (see the header). */
export function matchEnv(mode: { readonly env?: EnvSetup }, o: MatchOptions): EnvSetup {
  const own = mode.env ?? {};
  const ground = o.ground ?? own.ground;
  return {
    hour: o.hour ?? own.hour ?? DEFAULT_HOUR,
    moonlight: o.moonlight ?? own.moonlight ?? FULL_MOON,
    weather: weatherSettings({ ...own.weather, ...o.weather }),
    ...(ground ? { ground } : {}),
  };
}

/** Build a match (see the header). Throws for a mode or a team the content does not have. */
export function createMatch(recipe: MatchRecipe): Match {
  const o = recipe.options ?? {};
  const mode = modeById(recipe.mode ?? DEFAULT_MODE);
  const data = isParsed(recipe.map) ? recipe.map : parseMap(recipe.map);
  const rules = cleanRules({
    // Every spawn protected a while (sim/spawn-guard.ts): the mode's time, else the game's.
    spawnProtection: o.spawnProtection ?? gameSpawnProtection(mode),
    ...o.rules,
    ...(recipe.difficulty !== undefined ? { botDifficulty: recipe.difficulty } : {}),
  });
  const sim = new Sim(data, {
    seed: recipe.seed ?? DEFAULT_SEED,
    rules,
    mode: mode.id,
    ...(o.teams ? { teams: o.teams } : {}),
    ...(o.freeForAll ? { relations: freeForAll(o.teams?.length ?? mode.teams.length) } : {}),
    ...(o.modeOptions ? { modeOptions: o.modeOptions } : {}),
    env: matchEnv(mode, o),
    ...(recipe.salt !== undefined ? { salt: recipe.salt } : {}),
  });
  const players = (o.players ?? []).map((p) => sim.addSoldier(p).id);
  addBots(sim, mode.scriptedRoster ? [] : recipe.bots ?? mode.bots ?? []);
  return { sim, players };
}
