/**
 * The HUD of a game of rounds (Elimination, sim/teams/mode-elimination.ts; the base Wildcard's is built on): what the
 * generic mode bar says of it (client/looks/mode-huds.ts `ModeHudModel`) — the round and its phase in the caption, a
 * tile a team with the rounds it has won and how many of it are alive, the phase's clock between them — a round's
 * result announced over the arena, and the banner at the match's end.
 *
 * Reads the sim's match (sim/rounds/state.ts `roundsOf`) and the roster (everyone's public row: who lives is
 * everyone's to know), never a body.
 */
import { rosterOf } from "../../sim/interest/roster";
import { roundLeft, roundsOf } from "../../sim/rounds/state";
import { ROUND_PHASE, ROUND_REASON, ROUNDS_END, type RoundsState } from "../../sim/rounds/types";
import { teamDef } from "../../sim/teams/teams";
import { PODIUM, ranks } from "./mode-hud-match";
import type { ModeBanner, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss, teamLook } from "./team-looks";

/** The round's clock turns urgent in its last seconds. */
export const ROUNDS_URGENT = 10;

/** Why a round ended, in words: the machine's own reasons, else the word it was given. */
export function roundReason(reason: string): string {
  if (reason === ROUND_REASON.Eliminated) return "the other team is down";
  if (reason === ROUND_REASON.Time) return "more of them standing";
  return reason;
}

/** What wins the match: "First to 8", or "No limit". */
const goal = (st: Readonly<RoundsState>): string => (st.scoreLimit > 0 ? `First to ${st.scoreLimit}` : st.rounds > 0 ? `${st.rounds} rounds` : "No limit");

/** The caption's line: the round and what it is doing. */
export function roundLine(v: ModeView, st: Readonly<RoundsState>): string {
  const round = `Round ${st.round}`;
  switch (st.phase) {
    case ROUND_PHASE.Freeze:
      return `${round} · Get ready`;
    case ROUND_PHASE.Live:
      return `${round} · ${goal(st)}`;
    case ROUND_PHASE.Over:
      if (st.winner < 0 || st.winner >= v.teams.length) return `${round} · Drawn`;
      return `${round} · ${teamDef(v, st.winner).name} take it · ${roundReason(st.reason)}`;
    default:
      return goal(st);
  }
}

/** The clock of the phase: the freeze's and the round's count down; the round's is urgent at its end; none where no clock runs. */
function clockOf(v: ModeView, st: Readonly<RoundsState>): ModeHudModel["clock"] {
  if (st.phase === ROUND_PHASE.End) return null;
  const seconds = roundLeft(v.time, st);
  if (!Number.isFinite(seconds)) return null;
  return { seconds, urgent: st.phase === ROUND_PHASE.Live && seconds <= ROUNDS_URGENT };
}

const alone = (value: number, values: readonly number[]): boolean => values.filter((o) => o >= value).length === 1;

/** The match's best by kills (then fewest deaths), for the end's podium. */
function podium(v: ModeView, localId: number): ModeScore[] {
  const list = [...rosterOf(v)].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, PODIUM);
  const kills = list.map((s) => s.kills);
  const places = ranks(kills);
  return list.map((s, i) => ({ label: s.id === localId ? "You" : s.name, value: s.kills, color: teamCss(v, s.team), mine: s.id === localId, lead: alone(s.kills, kills), rank: places[i]! }));
}

/** A team's tiles: the rounds it has won, and how many of it are alive beside its name. */
export function roundScores(v: ModeView, localId: number): ModeScore[] {
  const me = v.soldiers.find((s) => s.id === localId);
  const roster = rosterOf(v);
  const values = v.teams.map((t) => t.score);
  const places = ranks(values);
  return v.teams.map((t, team) => {
    const of = roster.filter((r) => r.team === team);
    const alive = of.filter((r) => r.alive).length;
    return { label: teamDef(v, team).name, value: t.score, color: teamCss(v, team), mine: me?.team === team, lead: alone(t.score, values), rank: places[team]!, note: `${alive} of ${of.length}` };
  });
}

/** A game of rounds, titled `title`: the round in the caption, a tile a team, the clock; at the end, the winner. */
export function roundsHud(v: ModeView, localId: number, title = "Elimination"): ModeHudModel | null {
  const st = roundsOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const scores = roundScores(v, localId);
  let banner: ModeBanner | null = null;
  if (st.phase === ROUND_PHASE.Over) {
    // The round's end: who took it, over the arena, and the next round's countdown — no results card.
    const won = st.winner >= 0 && st.winner < v.teams.length;
    banner = {
      eyebrow: `Round ${st.round}`,
      title: won ? `${teamDef(v, st.winner).name} win` : "Round drawn",
      color: won ? teamCss(v, st.winner) : null,
      outcome: !won ? "draw" : me?.team === st.winner ? "win" : "loss",
      detail: `Next round in ${Math.ceil(roundLeft(v.time, st))} s`,
      next: null,
      podium: [],
      sound: won ? teamLook(v, st.winner)?.victory : undefined,
      look: "announcement",
    };
  } else if (st.phase === ROUND_PHASE.End) {
    const won = st.champion >= 0 && st.champion < v.teams.length;
    banner = {
      eyebrow: "Match over",
      title: won ? `${teamDef(v, st.champion).name} win` : "Draw",
      color: won ? teamCss(v, st.champion) : null,
      outcome: !won ? "draw" : me?.team === st.champion ? "win" : "loss",
      detail: `${v.teams.map((t) => t.score).join(" – ")} · ${st.endedBy === ROUNDS_END.Score ? `first to ${st.scoreLimit}` : st.endedBy === ROUNDS_END.Rounds ? `all ${st.rounds} rounds played` : st.endedBy}`,
      next: null,
      podium: podium(v, localId),
      sound: won ? teamLook(v, st.champion)?.victory : undefined,
      look: "kit",
    };
  }
  return { title, goal: roundLine(v, st), clock: clockOf(v, st), scores, board: [], banner };
}

/** Elimination's HUD (the mode's own title). */
export const eliminationHud = (v: ModeView, localId: number): ModeHudModel | null => roundsHud(v, localId);
