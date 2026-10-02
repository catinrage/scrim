/**
 * Matches (foundation P6b): the clock, limits and ends of the modes that play
 * to a score — Team Deathmatch (sim/teams/mode-tdm.ts) and Deathmatch
 * (mode-dm.ts); later capture the flag, zombies' waves, defusal's rounds.
 *
 * A match plays (`phase` "play") until a side reaches the score limit or the
 * time limit runs out; then it is over ("over"): the winner — the side
 * ahead, or nobody on a tie (a draw) — is in the state and a `mode` event
 * ("end"), play is frozen (sim/sim.ts: everyone stands where they are, bots
 * wait, the dead stay down) and kills no longer score. After the
 * intermission the next match begins ("start"): every score back to 0,
 * everyone back at a spawn point with a fresh loadout.
 *
 * What a side and its score are is the mode's (`Standings`): a team and its
 * `TeamState.score` in TDM, a soldier and its `kills` in DM. Everything here
 * is plain state (`MatchState`, `state.mode.state`) and sim time: a match
 * replays exactly.
 */
import type { SimContext } from "../context";
import { respawn } from "../respawn";
import { clearRound, standDown } from "../round-reset";
import { dismissSummons } from "../summons/summon";
import type { ModeOptions, ModeState } from "./modes";

/** A match's phases. */
export const MATCH = { Play: "play", Over: "over" } as const;

/** The match modes' knobs (their `options`): the score that wins (0: none), the time limit (s; 0: none), the pause between matches (s). */
export const MATCH_OPTIONS = { scoreLimit: 0, timeLimit: 0, intermission: 10 } as const;

/** A match mode's state (`state.mode.state`). Every field is always present. */
export type MatchState = {
  /** MATCH.Play while it runs, MATCH.Over from its end until the next match begins. */
  phase: string;
  /** Matches begun since the sim was made or reset (1: the first). */
  match: number;
  /** Sim time (s) it began, and ended (-1 while it runs). */
  startedAt: number;
  endedAt: number;
  /** The score that wins (0: none), the time limit (s; 0: none), and the pause (s) from an end to the next match. */
  scoreLimit: number;
  timeLimit: number;
  intermission: number;
  /** Who won: a team index (TDM) or a soldier id (DM); -1 while it runs, or a draw. */
  winner: number;
  /** How it ended: "score" (the limit reached), "time" (the clock ran out); "" while it runs. */
  endedBy: string;
};

/** Who is ahead: the side on top (a team index or a soldier id; -1: nobody), its score, and whether another side has as much. */
export interface Standing {
  readonly leader: number;
  readonly score: number;
  readonly tied: boolean;
}

/** What a match mode says of its sides. */
export interface Standings {
  /** Who is ahead now. */
  lead(ctx: SimContext): Standing;
  /** Every score back to 0 for a new match (the teams', the soldiers' kills and deaths). */
  clear(ctx: SimContext): void;
}

/** Every score back to 0: the teams', the soldiers' kills, assists and deaths (a new match's `Standings.clear`). */
export function clearScores(ctx: SimContext): void {
  for (const t of ctx.state.teams) t.score = 0;
  for (const s of ctx.state.soldiers) {
    s.kills = 0;
    s.assists = 0;
    s.deaths = 0;
  }
}

/** A match's state as it begins, with the mode's knobs over MATCH_OPTIONS. */
export function startMatch(ctx: SimContext, o: ModeOptions, match = 1): MatchState {
  const knob = (k: keyof typeof MATCH_OPTIONS): number => Math.max(0, o[k] ?? MATCH_OPTIONS[k]);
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
  };
}

/** The match of a match mode in play (its state), or null: another mode (the sandbox). For the HUD, tests, a server. */
export function matchOf(state: { readonly mode: { readonly state: ModeState } }): MatchState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.match === "number" && typeof st.scoreLimit === "number" ? (st as MatchState) : null;
}

/** Is the match on (kills score)? */
export const playing = (st: MatchState): boolean => st.phase === MATCH.Play;

/** Is it over (play frozen until the next match)? */
export const matchOver = (st: MatchState): boolean => st.phase === MATCH.Over;

/** Seconds of the match played (to its end, once over). */
export const matchElapsed = (now: number, st: MatchState): number => (st.endedAt >= 0 ? st.endedAt : now) - st.startedAt;

/** Seconds left on the clock (Infinity with no time limit). */
export const timeLeft = (now: number, st: MatchState): number => (st.timeLimit > 0 ? Math.max(0, st.timeLimit - matchElapsed(now, st)) : Number.POSITIVE_INFINITY);

/** Seconds until the next match (0 while one runs). */
export const nextMatchIn = (now: number, st: MatchState): number => (matchOver(st) ? Math.max(0, st.intermission - (now - st.endedAt)) : 0);

/** One tick of a match (the mode's `tick`): its end when a limit is reached, the next match after the intermission. */
export function tickMatch(ctx: SimContext, st: MatchState, sides: Standings): void {
  const now = ctx.state.time;
  if (matchOver(st)) {
    if (now - st.endedAt >= st.intermission) nextMatch(ctx, st, sides);
    return;
  }
  const lead = sides.lead(ctx);
  if (st.scoreLimit > 0 && lead.leader >= 0 && lead.score >= st.scoreLimit) endMatch(ctx, st, lead, "score");
  else if (st.timeLimit > 0 && now - st.startedAt >= st.timeLimit) endMatch(ctx, st, lead, "time");
}

/** The match ends: the side ahead wins (nobody on a tie), play freezes. Emits `mode` ("end"). */
export function endMatch(ctx: SimContext, st: MatchState, lead: Standing, by: string): void {
  st.phase = MATCH.Over;
  st.endedAt = ctx.state.time;
  st.winner = lead.tied ? -1 : lead.leader;
  st.endedBy = by;
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "end", winner: st.winner, match: st.match });
}

/**
 * The next match: every score back to 0, what the teams knew of their enemies forgotten (a new start), what the last
 * one left in the world gone (sim/round-reset.ts: the thrown, the smoke and the fire, the mines, the guns lying
 * about — everything round-scoped), and everyone — dead or alive, in roster order — out of whatever it was in the
 * middle of and back where the mode spawns them with a fresh loadout. Emits a `spawn` per soldier, then `mode`
 * ("start").
 */
export function nextMatch(ctx: SimContext, st: MatchState, sides: Standings): void {
  Object.assign(st, startMatch(ctx, { scoreLimit: st.scoreLimit, timeLimit: st.timeLimit, intermission: st.intermission }, st.match + 1));
  sides.clear(ctx);
  ctx.state.sightings = [];
  // The summons go: a new match brings the players back, nobody else (sim/summons/summon.ts).
  dismissSummons(ctx);
  clearRound(ctx);
  for (const s of ctx.state.soldiers) {
    standDown(ctx, s);
    respawn(ctx, s);
    // A respawn is a jump: the world's hash follows at once (sim/world/world.ts).
    ctx.world.touch(s);
  }
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "start", winner: -1, match: st.match });
}
