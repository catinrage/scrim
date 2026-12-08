/**
 * A match of Beacon (sim/beacon/types.ts): its state as it begins, its tick — the light's clock (cycle.ts), the ring
 * (score.ts), the end — and the next match after the intermission.
 *
 * - **The end**: a team reaches the score limit ("score"); or the clock runs out with a team ahead ("time"); or it runs
 *   out level, and the next point wins ("sudden": `beacon` "sudden" says it began) — unless `overtime` s of that pass
 *   still level ("level": a draw). Then play is frozen (the mode's `frozen`), the light stays as it was and nothing
 *   scores; a `mode` "end" says who won.
 * - **The next match** (after `intermission` s): every score back to 0, the world reset for it as for a round
 *   (sim/round-reset.ts: everyone back where the mode spawns them, fresh; what was thrown and dropped gone — the
 *   lanterns too, put out afresh), the first light announced anew; a `mode` "start".
 */
import { BEACON_OPTIONS } from "../content/beacon";
import type { SimContext } from "../context";
import { respawn } from "../respawn";
import { resetForRound } from "../round-reset";
import { clearScores, endMatch, MATCH } from "../teams/match";
import type { ModeOptions } from "../teams/mode-registry";
import { teamLead } from "../teams/mode-tdm";
import { darkenAll, firstLight, putOutLanterns, stepLight } from "./cycle";
import { darkRing, stepRing } from "./score";
import { say } from "./state";
import { BEACON_END, RING, type BeaconState } from "./types";

type Knob = keyof typeof BEACON_OPTIONS;

/** A match's state as it begins, with the mode's knobs over BEACON_OPTIONS (no light yet: `firstLight` announces it). */
export function freshState(ctx: SimContext, o: ModeOptions, match = 1): BeaconState {
  const knob = (k: Knob): number => Math.max(0, o[k] ?? BEACON_OPTIONS[k]);
  const teams = ctx.state.teams.length;
  return {
    phase: MATCH.Play,
    match,
    startedAt: ctx.state.time,
    endedAt: -1,
    scoreLimit: knob("scoreLimit"),
    timeLimit: knob("timeLimit"),
    intermission: knob("intermission"),
    winner: -1,
    endedBy: "",
    // (A light burns at least a second; a warning never reaches back past its lighting.)
    moveEvery: Math.max(1, knob("moveEvery")),
    warn: Math.min(knob("warn"), Math.max(1, knob("moveEvery"))),
    gap: knob("gap"),
    overtime: knob("overtime"),
    spot: -1,
    litAt: -1,
    movesAt: -1,
    next: -1,
    nextAt: -1,
    last: -1,
    lights: 0,
    ring: RING.Dark,
    holder: -1,
    inRing: Array.from({ length: teams }, () => 0),
    pointAt: -1,
    held: Array.from({ length: teams }, () => 0),
    contests: 0,
    sudden: 0,
  };
}

/** The mode's `setup`: a lantern on every spot, the match's state, its first light announced. */
export function startBeacon(ctx: SimContext, o: ModeOptions): BeaconState {
  putOutLanterns(ctx);
  const st = freshState(ctx, o);
  firstLight(ctx, st);
  return st;
}

/** The match ends `by` (BEACON_END): the team ahead wins (nobody, level); the light and the ring stand still. */
function end(ctx: SimContext, st: BeaconState, by: string): void {
  darkRing(st);
  endMatch(ctx, st, teamLead(ctx), by);
}

/** Has the match come to its end this tick (see the header)? Ends it if so. */
function judgeEnd(ctx: SimContext, st: BeaconState): void {
  const now = ctx.state.time;
  const lead = teamLead(ctx);
  if (st.scoreLimit > 0 && lead.leader >= 0 && lead.score >= st.scoreLimit) return end(ctx, st, BEACON_END.Score);
  if (st.sudden !== 0) {
    if (!lead.tied) return end(ctx, st, BEACON_END.Sudden);
    if (st.overtime > 0 && now - st.startedAt >= st.timeLimit + st.overtime) end(ctx, st, BEACON_END.Level);
    return;
  }
  if (st.timeLimit <= 0 || now - st.startedAt < st.timeLimit) return;
  if (!lead.tied) return end(ctx, st, BEACON_END.Time);
  st.sudden = 1;
  say(ctx, st, "sudden", { value: st.overtime });
}

/** The mode's `tick` (see the header). */
export function tickBeacon(ctx: SimContext, st: BeaconState): void {
  if (st.phase === MATCH.Over) {
    if (ctx.state.time - st.endedAt >= st.intermission) nextBeaconMatch(ctx, st);
    return;
  }
  stepLight(ctx, st);
  stepRing(ctx, st);
  judgeEnd(ctx, st);
}

/** The next match (see the header). Emits a `spawn` per soldier, `roundReset`, the first light's `beacon` "warn", then `mode` "start". */
export function nextBeaconMatch(ctx: SimContext, st: BeaconState): void {
  darkenAll(ctx);
  const knobs: ModeOptions = { scoreLimit: st.scoreLimit, timeLimit: st.timeLimit, intermission: st.intermission, moveEvery: st.moveEvery, warn: st.warn, gap: st.gap, overtime: st.overtime };
  clearScores(ctx);
  resetForRound(ctx, (s) => respawn(ctx, s));
  Object.assign(st, freshState(ctx, knobs, st.match + 1));
  putOutLanterns(ctx);
  firstLight(ctx, st);
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "start", winner: -1, match: st.match });
}
