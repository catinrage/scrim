/**
 * The match a dedicated server plays (server/dedicated.ts), as a recipe (sim/recipe.ts): its mode and map, the seats a
 * side, the rules — the configuration's, and every `mp.*` its console has set since (server/admin/), as the mode takes
 * them (sim/match-rules/ `ruleParts`: a rule the mode does not offer is left out) —, the bots' difficulty, the hour and
 * the weather. The first match is the configuration's; a `changelevel` makes the next from the same, on its own map
 * and mode. Pure.
 */
import { firstPartyGame } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import type { MapDef } from "../src/sim/map-types";
import { ruleParts, type RuleValue } from "../src/sim/match-rules";
import type { MatchRecipe } from "../src/sim/recipe";
import type { SimRules } from "../src/sim/state";
import { SCRIPTED_MODE } from "../src/sim/teams/mode-scripted";
import { modeById } from "../src/sim/teams/modes";
import { PRESET_WIND } from "../src/sim/weather-mix";
import type { ServerConfig } from "./config";

/** What a server's next match is made of besides its configuration. */
export interface MatchMaking {
  readonly mode: string;
  readonly map: string;
  readonly seats: readonly number[];
  /** The match rules as they stand, by id (the configuration's and the console's since). */
  readonly rules: Readonly<Record<string, RuleValue>>;
  /** How well the bots fight (a BOT_DIFFICULTIES id). */
  readonly difficulty: string;
  readonly seed: number | undefined;
  /** Optional custom map definition loaded from an addon package (overrides built-in map lookup). */
  readonly customMap?: MapDef;
}

/** The keys of `o` that mode `mode` has among its knobs (or every numeric knob for the open `"scripted"` mode). */
function knobsOf(mode: string, o: Readonly<Record<string, number>>): Record<string, number> {
  if (mode === SCRIPTED_MODE) return { ...o };
  const own = modeById(mode).options ?? {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) if (Object.hasOwn(own, k)) out[k] = v;
  return out;
}

/** The recipe of the match `m` describes on a server started with `config` (see the header). */
export function recipeOf(config: ServerConfig, m: MatchMaking): MatchRecipe {
  const parts = ruleParts(m.mode, m.rules);
  const modeOptions = { ...knobsOf(m.mode, config.modeOptions), ...parts.modeOptions };
  const gameManifest = config.game ? firstPartyGame(config.game)?.manifest : undefined;
  return {
    mode: m.mode,
    map: m.customMap ?? mapById(m.map),
    bots: m.seats,
    difficulty: m.difficulty,
    ...(m.seed !== undefined ? { seed: m.seed } : {}),
    options: {
      players: [],
      rules: { ...configRules(config), ...parts.rules },
      ...(gameManifest?.teams && gameManifest.teams.length > 0 ? { teams: [...gameManifest.teams] } : {}),
      ...(gameManifest?.relations === "ffa" ? { freeForAll: true } : {}),
      ...(Object.keys(modeOptions).length > 0 ? { modeOptions } : {}),
      ...(config.hour !== null ? { hour: config.hour } : {}),
      // (A preset brings its own wind, as picking it in the game does.)
      ...(config.weather !== null ? { weather: { weather: config.weather, windStrength: PRESET_WIND[config.weather] } } : {}),
    },
  };
}

/** The configuration's rules that are no match rule's (a field of the sim's rules it named as it is). */
function configRules(config: ServerConfig): Partial<SimRules> {
  const parts = ruleParts(config.mode, config.matchRules).rules as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config.rules)) if (!Object.hasOwn(parts, k)) out[k] = v;
  return out as Partial<SimRules>;
}

/** The seats a side of a match of `mode`: `seats` where it has as many sides, else its own roster's. */
export function seatsFor(mode: string, seats: readonly number[]): number[] {
  const def = modeById(mode);
  const teams = def.teams.length;
  return seats.length === teams ? [...seats] : Array.from({ length: teams }, (_, t) => def.bots?.[t] ?? 0);
}
