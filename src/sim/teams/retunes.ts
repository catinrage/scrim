/**
 * When a mode takes its knobs changed in play (a server's `mp.*`: the `setModeOptions` action; `GameModeDef.retunes`),
 * as plain tables the modes' definitions name. A leaf module: the modes' own modules import each other through the
 * sim, and a definition reads what it names as it is made.
 */

/**
 * The match modes' (sim/teams/match.ts): their limits at once — `tickMatch` reads them off the state every tick, and
 * the next match carries them on.
 */
export const MATCH_RETUNES = { scoreLimit: "now", timeLimit: "now" } as const;

/** Strike's (sim/strike/round.ts): every knob is taken as the next round begins. */
export const STRIKE_RETUNES = {
  scoreLimit: "round",
  rounds: "round",
  freezeTime: "round",
  roundTime: "round",
  overTime: "round",
  buyTime: "round",
  startMoney: "round",
  maxMoney: "round",
  freeMoney: "round",
  buyAnywhere: "round",
} as const;

/** A game of rounds' (sim/rounds/machine.ts: Elimination, Wildcard): every knob is taken as the next round begins. */
export const ROUNDS_RETUNES = { scoreLimit: "round", rounds: "round", freezeTime: "round", roundTime: "round", overTime: "round" } as const;
