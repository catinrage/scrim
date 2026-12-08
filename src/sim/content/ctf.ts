/**
 * Capture the Flag, as data (the rules are sim/ctf/, the mode sim/teams/mode-ctf.ts): its knobs — what a setup screen
 * or an address may change —, the flag, and what its carrier wears. Tune them here.
 *
 * - **A match**: first to 3 captures, or the most when the 10-minute clock runs out; level then, 3 minutes of
 *   overtime in which the next capture wins, and a draw if none comes. The dead wait 5 s (and Space does not cut it
 *   short: sim/teams/modes.ts `hurry`). 10 s between one match's end and the next.
 * - **The flag**: touched from 1 m (a body's centre to the flag's, nothing solid between); a dropped one goes home by
 *   itself after 20 s untouched; its carrier runs at 95 % of its speed (`flag-carrier`, below), keeps its weapons, and
 *   cannot let go of it on purpose (`droppable` false: G drops the gun in hand, never the flag).
 *
 * APPEND-ONLY, like every content list.
 */
import type { StatusDef } from "../damage/types";
import type { FlagDef } from "../ctf/types";
import type { ModeOptions } from "../teams/mode-registry";

/** The mode's knobs (its `options`): captures that win (0: none), the clock (s; 0: none), overtime (s), the pause between matches (s), the dead's wait (s). */
export const CTF_OPTIONS: ModeOptions = { scoreLimit: 3, timeLimit: 600, overtime: 180, intermission: 10, respawn: 5 };

/** The forms the menu's setup offers beside the standard one (client/looks/mode-huds.ts): a quick match and a long one. */
export const CTF_QUICK: ModeOptions = { scoreLimit: 1, timeLimit: 300 };
export const CTF_LONG: ModeOptions = { scoreLimit: 5, timeLimit: 1200 };

/** What a flag's carrier wears while it carries it: 95 % of its speed (a dose held for as long as it carries: sim/ctf/flag.ts). */
export const FLAG_BURDEN = "flag-carrier";

export const CTF_STATUSES: readonly StatusDef[] = [
  { id: FLAG_BURDEN, stack: "refresh", maxAmount: 1, hold: 1, decay: 0, mods: { speed: 0.95 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
];

/** The flag: a team's colours on a pole. */
export const FLAG: FlagDef = { id: "flag", name: "Flag", touch: 1, returnTime: 20, burden: FLAG_BURDEN, droppable: false };

/** The flag a match is played with (FLAGS). */
export const MATCH_FLAG = FLAG.id;

/** Every flag, in the registry's order. */
export const FLAG_DEFS: readonly FlagDef[] = [FLAG];
