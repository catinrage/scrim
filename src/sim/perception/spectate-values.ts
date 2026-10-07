/**
 * The values of the match rule `spectate` (sim/perception/watch.ts) — CS2's `mp_forcecamera` numbers — on their own,
 * with nothing imported: a mode's rules name them (sim/teams/mode-strike.ts), and the modes are read by the rule.
 */
export const SPECTATE = { Everyone: 0, Team: 1, None: 2 } as const;
export type SpectateRule = (typeof SPECTATE)[keyof typeof SPECTATE];
