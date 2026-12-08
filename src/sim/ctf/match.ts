/**
 * A match of Capture the Flag (sim/teams/mode-ctf.ts): a match as sim/teams/match.ts plays one — its clock, its end,
 * the intermission, the next — with the flags' own on top:
 *
 * - **its start** (`startCtf`, the mode's `setup`): a flag for each team in play whose spawn group has a base on the
 *   map, on its stand (sim/ctf/flag.ts); every count at nought;
 * - **its end**: a team reaches the captures that win (`scoreLimit`), or the clock runs out — the team with more
 *   captures wins; level, **overtime** (`overtime` s, the clock's own) in which the next capture wins, and a draw if
 *   none comes (a match without overtime is a draw at once). The end holds play (the mode's `frozen`), and a `mode`
 *   event says it ("end"; "overtime" as overtime begins);
 * - **the next match**, after the intermission: scores, captures and the tally back to nought, the world reset as for a
 *   round (sim/round-reset.ts — the flags back on their stands, as every piece of the map that stood there as the
 *   match began), everyone back at its spawns.
 *
 * Plain state and sim time: a match replays exactly.
 */
import { FLAGS } from "../content";
import { MATCH_FLAG } from "../content/ctf";
import type { SimContext } from "../context";
import { respawn } from "../respawn";
import { resetForRound } from "../round-reset";
import { clearScores, endMatch, matchOver, startMatch } from "../teams/match";
import { teamLead } from "../teams/mode-tdm";
import type { ModeOptions } from "../teams/mode-registry";
import { spawnFlag } from "./flag";
import { baseOfTeam } from "./map";
import { inOvertime } from "./state";
import { CTF_END, type CtfState } from "./types";

/** The knobs a match keeps from one to the next (and reads from the mode's options, over these). */
const KNOBS = { overtime: 0, respawn: 5 } as const;

/** A match's state as it begins (`match`: which one), with the mode's knobs over the defaults. */
export function ctfState(ctx: SimContext, o: ModeOptions, match = 1): CtfState {
  const knob = (k: keyof typeof KNOBS): number => Math.max(0, o[k] ?? KNOBS[k]);
  const teams = ctx.state.teams.length;
  return { ...startMatch(ctx, o, match), overtime: knob("overtime"), overtimeAt: -1, respawn: knob("respawn"), captures: new Array<number>(teams).fill(0), returns: new Array<number>(teams).fill(0), tally: [] };
}

/** The mode's `setup`: the match's state, and every team's flag on its stand. */
export function startCtf(ctx: SimContext, o: ModeOptions): CtfState {
  const st = ctfState(ctx, o);
  const def = FLAGS.get(MATCH_FLAG);
  ctx.state.teams.forEach((_, team) => {
    const base = baseOfTeam(ctx.map.data, ctx.state, team);
    if (base) spawnFlag(ctx, def, base, team);
  });
  return st;
}

/** The mode's `tick` (see the header). */
export function tickCtf(ctx: SimContext, st: CtfState): void {
  const now = ctx.state.time;
  if (matchOver(st)) {
    if (now - st.endedAt >= st.intermission) nextCtf(ctx, st);
    return;
  }
  const lead = teamLead(ctx);
  if (st.scoreLimit > 0 && lead.leader >= 0 && lead.score >= st.scoreLimit) return endMatch(ctx, st, lead, CTF_END.Score);
  if (inOvertime(st)) {
    if (!lead.tied) endMatch(ctx, st, lead, CTF_END.Overtime);
    else if (st.overtime > 0 && now - st.overtimeAt >= st.overtime) endMatch(ctx, st, lead, CTF_END.Time);
    return;
  }
  if (st.timeLimit <= 0 || now - st.startedAt < st.timeLimit) return;
  if (!lead.tied || st.overtime <= 0) return endMatch(ctx, st, lead, CTF_END.Time);
  st.overtimeAt = now;
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "overtime", winner: -1, match: st.match });
}

/** The next match (see the header). Emits a `spawn` per soldier, `roundReset`, then `mode` ("start"). */
export function nextCtf(ctx: SimContext, st: CtfState): void {
  Object.assign(st, ctfState(ctx, { scoreLimit: st.scoreLimit, timeLimit: st.timeLimit, intermission: st.intermission, overtime: st.overtime, respawn: st.respawn }, st.match + 1));
  clearScores(ctx);
  resetForRound(ctx, (s) => respawn(ctx, s));
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "start", winner: -1, match: st.match });
}
