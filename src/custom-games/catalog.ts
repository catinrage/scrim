/** Shipped scenarios and starter custom game scripts run in the same isolated SDK sandbox as community scripts. Source is embedded in replays. */
import type { ScriptSource } from "../script/host/host";
import { FIRST_PARTY_GAMES, type FirstPartyGameBundle } from "./first-party.gen";
import {
  DEADWATCH_SCRIPT,
  GUN_GAME_SCRIPT,
  KNIFE_ARENA_SCRIPT,
  LOW_GRAVITY_SCRIPT,
  ONE_IN_THE_CHAMBER_SCRIPT,
  SHARDFALL_SCRIPT,
  VIP_ESCORT_SCRIPT,
  WILDCARD_SCRIPT,
  ZOMBIE_INFECTION_SCRIPT,
} from "./scripts.gen";

/** Bundled scenarios bound directly to their own mode ids. */
export const CUSTOM_GAMES: Readonly<Record<string, readonly ScriptSource[]>> = {
  deadwatch: [{ id: "deadwatch", file: "deadwatch.js", code: DEADWATCH_SCRIPT }],
  wildcard: [{ id: "wildcard", file: "wildcard.js", code: WILDCARD_SCRIPT }],
  shardfall: [{ id: "shardfall", file: "shardfall.js", code: SHARDFALL_SCRIPT }],
  // Its demo is the same game, told apart by the mode (sim/teams/mode-shardfall.ts).
  "shardfall-demo": [{ id: "shardfall", file: "shardfall.js", code: SHARDFALL_SCRIPT }],
};

export const customGameScripts = (mode: string): readonly ScriptSource[] => CUSTOM_GAMES[mode] ?? [];

export { FIRST_PARTY_GAMES, type FirstPartyGameBundle };

/** Look up a first-party pure-scripted game bundle ("tdm", "dm", "elimination", "sandbox"). */
export const firstPartyGame = (id: string): FirstPartyGameBundle | undefined => FIRST_PARTY_GAMES[id];

/** Return the ScriptSource for a first-party pure-scripted game running on the blank `"scripted"` runtime. */
export function firstPartyScript(id: string): ScriptSource | null {
  const g = FIRST_PARTY_GAMES[id];
  return g ? { id: g.manifest.id, file: `games/${g.id}/scripts/game.ts`, code: g.code } : null;
}

/** Shipped starter custom game example shown in Play → Custom (and Host → Custom) alongside user files in `addons/`. */
export interface StarterCustomGame {
  readonly id: string;
  /** Script filename (e.g. `"gun-game.ts"`) used when launching or overriding from `%APPDATA%\Scrim\addons\`. */
  readonly file: string;
  readonly title: string;
  readonly blurb: string;
  readonly mode: string;
  readonly map: string;
  readonly code: string;
}

export const STARTER_CUSTOM_GAMES: readonly StarterCustomGame[] = [
  {
    id: "gun-game",
    file: "gun-game.ts",
    title: "Gun Game",
    blurb: "Climb through every weapon — one kill per tier, finish with the knife.",
    mode: "dm",
    map: "dust-yard",
    code: GUN_GAME_SCRIPT,
  },
  {
    id: "one-in-the-chamber",
    file: "one-in-the-chamber.ts",
    title: "One in the Chamber",
    blurb: "One Deagle round, one knife, three lives — every bullet kills and earns a round back.",
    mode: "dm",
    map: "dust-yard",
    code: ONE_IN_THE_CHAMBER_SCRIPT,
  },
  {
    id: "knife-arena",
    file: "knife-arena.ts",
    title: "Knife Arena",
    blurb: "Knives and flashbangs only — boosted movement speed, fast respawns, and kill-streak callouts.",
    mode: "dm",
    map: "dust-yard",
    code: KNIFE_ARENA_SCRIPT,
  },
  {
    id: "zombie-infection",
    file: "zombie-infection.ts",
    title: "Infection",
    blurb: "One patient zero with claws and high HP hunts survivors — every kill spreads the infection.",
    mode: "tdm",
    map: "dust-yard",
    code: ZOMBIE_INFECTION_SCRIPT,
  },
  {
    id: "vip-escort",
    file: "vip-escort.ts",
    title: "VIP Escort",
    blurb: "Team 0 protects a heavily armoured VIP to extraction or timeout while Team 1 hunts them down.",
    mode: "tdm",
    map: "dust-yard",
    code: VIP_ESCORT_SCRIPT,
  },
  {
    id: "low-gravity",
    file: "low-gravity.ts",
    title: "Hyper Arena",
    blurb: "Fast-paced low-gravity chaos — boosted speed, rapid reloads, soaring grenades, leap dashes, and streak bonuses.",
    mode: "dm",
    map: "dust-yard",
    code: LOW_GRAVITY_SCRIPT,
  },
];

/** Resolve a shipped starter custom game script by its bare filename or id (or null if none matches). */
export function starterCustomScript(name: string): ScriptSource | null {
  const hit = STARTER_CUSTOM_GAMES.find((g) => g.file === name || g.id === name);
  return hit ? { id: hit.id, file: hit.file, code: hit.code } : null;
}
