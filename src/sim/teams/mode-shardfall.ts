/**
 * Shardfall (examples/shardfall/, its DESIGN.md): a 5v5 hero shooter of short rounds, built on Elimination
 * (sim/teams/mode-elimination.ts) — one life a round, the last team standing takes it, everyone back for the next.
 * Its every rule beyond that — the heroes and their abilities, the hero select, the shop, the shard that falls each
 * round and wins it when charged — is its script's, through the public scripting SDK. Without its script it is still a
 * game of rounds on Meridian: the freeze ends by the mode's clock, a round by its last team standing or its backstop.
 */
import { elimination } from "./mode-elimination";
import type { RoundsMode } from "../rounds/types";

/** First to 7 rounds of at most 13; 12 s to prepare (the script holds the first for its hero select), a 130 s backstop. */
export const SHARDFALL_OPTIONS = { scoreLimit: 7, rounds: 13, freezeTime: 12, roundTime: 130, overTime: 5 } as const;

export const SHARDFALL_MODE: RoundsMode = elimination({
  id: "shardfall", name: "Shardfall", map: "meridian", bots: [4, 5], bombs: false,
  options: SHARDFALL_OPTIONS, tools: false, scriptedContent: true,
  rules: { infiniteAmmo: false, friendlyFire: false, armour: false, fogOfWar: true, building: false, vehicles: false,
    tools: false, regen: false, spectate: 1 },
});
