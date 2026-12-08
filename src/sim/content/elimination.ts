/**
 * Elimination, as data (the round machine is sim/rounds/, the mode sim/teams/mode-elimination.ts): its knobs — what a
 * setup screen, an address or a server may change. Tune them here.
 *
 * - **A round**: 5 s of freeze, then 2 minutes of play. The last team with anyone alive takes it; the clock out, the
 *   team with more alive does (level: a draw), and so is a round both teams lose on the same tick. 5 s of its end.
 * - **A match**: first to 8 rounds of at most 15 (level at the end: a draw).
 *
 * APPEND-ONLY, like every content list.
 */
import type { ModeOptions } from "../teams/mode-registry";

/** The mode's knobs (its `options`): rounds that win (0: none), the most played (0: no end), and a round's freeze, play (0: no clock) and end (s). */
export const ELIMINATION_OPTIONS = { scoreLimit: 8, rounds: 15, freezeTime: 5, roundTime: 120, overTime: 5 } as const satisfies ModeOptions;

/** The short match a setup may offer: first to 4 of 7. */
export const ELIMINATION_SHORT: ModeOptions = { scoreLimit: 4, rounds: 7 };
