/** Shipped custom games use the same isolated SDK as external scripts. Source is embedded in replays. */
import type { ScriptSource } from "../script/host/host";
import { DEADWATCH_SCRIPT, SHARDFALL_SCRIPT, WILDCARD_SCRIPT } from "./scripts.gen";
export const CUSTOM_GAMES: Readonly<Record<string, readonly ScriptSource[]>> = {
  deadwatch: [{ id: "deadwatch", file: "deadwatch.js", code: DEADWATCH_SCRIPT }],
  wildcard: [{ id: "wildcard", file: "wildcard.js", code: WILDCARD_SCRIPT }],
  shardfall: [{ id: "shardfall", file: "shardfall.js", code: SHARDFALL_SCRIPT }],
  // Its demo is the same game, told apart by the mode (sim/teams/mode-shardfall.ts).
  "shardfall-demo": [{ id: "shardfall", file: "shardfall.js", code: SHARDFALL_SCRIPT }],
};
export const customGameScripts = (mode: string): readonly ScriptSource[] => CUSTOM_GAMES[mode] ?? [];
