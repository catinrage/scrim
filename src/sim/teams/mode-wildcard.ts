/**
 * Wildcard: a game of rounds built on Elimination (sim/teams/mode-elimination.ts) — the last team standing takes a
 * round, nobody comes back inside one, and the next round brings everyone back. Its every rule beyond that — the
 * game dealt each round, the kit, the arena, the countdown, overtime — is its script's, through the public scripting
 * SDK (examples/wildcard/): the script holds the freeze for its countdown and ends a round its own clock runs out on.
 * Without its script the mode is still a game of rounds: the freeze ends by the mode's clock, and a round nobody wins
 * ends by its backstop (`roundTime`: longer than any of the script's games with its overtime).
 */
import { elimination } from "./mode-elimination";
import type { RoundsMode } from "../rounds/types";

/** Its knobs: an endless series (no rounds that win, no last round), a 4 s freeze and round end, a 5-minute backstop. */
export const WILDCARD_OPTIONS = { scoreLimit: 0, rounds: 0, freezeTime: 4, roundTime: 300, overTime: 4 } as const;

export const WILDCARD_MODE: RoundsMode = elimination({
  id: "wildcard", name: "Wildcard", map: "wildcard", bots: [7, 8], bombs: false,
  options: WILDCARD_OPTIONS, tools: false,
  // Its script sets the hour and the moon of every game it deals: the moon is the game's, never the sandbox's (no chip).
  env: { moves: true },
  rules: { infiniteAmmo: true, noReloads: false, friendlyFire: false, armour: false, fogOfWar: false,
    freeCamera: true, spectate: 0, building: false, vehicles: false, tools: false, regen: false },
});
