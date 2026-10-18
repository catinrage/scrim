/**
 * The match modes' HUDs (P6b; client/looks/mode-huds.ts): Team Deathmatch —
 * a tile per team in its colour with its score, the clock between them; the
 * banner names the winning team — and Deathmatch — the local player's kills
 * and place beside the leader's, a short leaderboard (the top three, and the
 * player if lower); the banner names the winner and shows the podium. Both
 * read the sim's match (sim/teams/match.ts `matchOf`), never compare two
 * sides' teams, and take colours from the team looks.
 */
import { rosterOf, rosterRow } from "../../sim/interest/roster";
import { MATCH, matchOf, nextMatchIn, timeLeft, type MatchState } from "../../sim/teams/match";
import { teamDef } from "../../sim/teams/teams";
import type { ModeBanner, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss, teamLook } from "./team-looks";

/** The clock turns urgent in its last seconds. */
export const CLOCK_URGENT = 30;
/** How many make the podium and the head of a deathmatch's leaderboard. */
export const PODIUM = 3;

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
  const tens = n % 100;
  const unit = n % 10;
  const suffix = tens >= 11 && tens <= 13 ? "th" : unit === 1 ? "st" : unit === 2 ? "nd" : unit === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** Places for scores (the highest first): ties share one, the next skips (1, 1, 3). */
export function ranks(values: readonly number[]): number[] {
  return values.map((v) => 1 + values.filter((o) => o > v).length);
}

/** "1 kill", "25 kills". */
export const kills = (n: number): string => `${n} kill${n === 1 ? "" : "s"}`;

/** What wins: "First to 25 kills", "Most kills when time runs out", "No limit". */
export function goalText(st: MatchState): string {
  if (st.scoreLimit > 0) return `First to ${kills(st.scoreLimit)}`;
  return st.timeLimit > 0 ? "Most kills when time runs out" : "No limit";
}

/** How it was won: "the score limit", "time's up". */
const endedBy = (st: MatchState): string => (st.endedBy === "time" ? "time's up" : "the score limit");

/** The match's clock: the time left — or, with no time limit, one that never runs out (Infinity: the bar's ∞). */
function clockOf(v: ModeView, st: MatchState): ModeHudModel["clock"] {
  if (st.timeLimit <= 0) return { seconds: Number.POSITIVE_INFINITY, urgent: false };
  const seconds = timeLeft(v.time, st);
  return { seconds, urgent: st.phase === MATCH.Play && seconds <= CLOCK_URGENT };
}

/** Is `value` alone at the top of `values`? */
const alone = (value: number, values: readonly number[]): boolean => values.filter((o) => o >= value).length === 1;

/** The soldiers by kills (then fewest deaths, then roster order), as scores: everyone in the match (its roster). */
function players(v: ModeView, localId: number): ModeScore[] {
  // (The players — the match's roster: a summon is in no standing, and has no row.)
  const list = [...rosterOf(v)].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  const kills = list.map((s) => s.kills);
  const places = ranks(kills);
  return list.map((s, i) => ({
    label: s.id === localId ? "You" : s.name,
    value: s.kills,
    color: teamCss(v, s.team),
    mine: s.id === localId,
    lead: alone(s.kills, kills),
    rank: places[i]!,
  }));
}

function banner(v: ModeView, st: MatchState, title: string, color: string | null, outcome: ModeBanner["outcome"], detail: string, localId: number): ModeBanner {
  if (v.rules?.playAfterEnd) return {
    eyebrow: "Round complete", title, color, outcome,
    detail: st.intermission > 0 ? `Next round in ${Math.ceil(nextMatchIn(v.time, st))} s · Swap weapons now` : "Swap weapons now",
    next: null, podium: [], look: "announcement",
  };
  return {
    eyebrow: st.match > 1 ? `Match ${st.match} over` : "Match over",
    title,
    color,
    outcome,
    detail,
    next: st.intermission > 0 ? nextMatchIn(v.time, st) : null,
    podium: players(v, localId).slice(0, PODIUM),
    // The result in the kit's print, as every game's is (ui/css/mode-kit.css).
    look: "kit",
  };
}

/** Team Deathmatch: a tile per team (its score), the clock; at the end, the winning team. */
export function tdmHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = matchOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const values = v.teams.map((t) => t.score);
  const places = ranks(values);
  const scores = v.teams.map((t, i) => ({ label: teamDef(v, i).name, value: t.score, color: teamCss(v, i), mine: me?.team === i, lead: alone(t.score, values), rank: places[i]! }));
  let top: ModeBanner | null = null;
  if (st.phase === MATCH.Over) {
    const won = st.winner >= 0 && st.winner < v.teams.length;
    const outcome = !won ? "draw" : me?.team === st.winner ? "win" : "loss";
    const title = won ? `${teamDef(v, st.winner).name} win` : "Draw";
    top = { ...banner(v, st, title, won ? teamCss(v, st.winner) : null, outcome, `${values.join(" – ")} · ${endedBy(st)}`, localId), sound: won ? teamLook(v, st.winner)?.victory : undefined };
  }
  return { title: "Team Deathmatch", goal: goalText(st), clock: clockOf(v, st), scores, board: [], banner: top };
}

/** Deathmatch: the player's kills and place beside the leader's, the top of the leaderboard; at the end, the winner. */
export function dmHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = matchOf(v);
  if (!st) return null;
  const all = players(v, localId);
  const mine = all.find((p) => p.mine);
  const best = all.find((p) => !p.mine);
  const you = mine ? [{ ...mine, note: ordinal(mine.rank) }] : [];
  const scores = [...you, ...(best ? [best] : [])];
  const board = all.slice(0, PODIUM);
  if (mine && mine.rank > PODIUM) board.push(mine);
  let top: ModeBanner | null = null;
  if (st.phase === MATCH.Over) {
    const winner = rosterRow(v, st.winner);
    const outcome = !winner ? "draw" : winner.id === localId ? "win" : "loss";
    const title = !winner ? "Draw" : winner.id === localId ? "You win" : `${winner.name} wins`;
    const tally = winner ? kills(winner.kills) : `${kills(all[0]?.value ?? 0)} each`;
    top = banner(v, st, title, winner ? teamCss(v, winner.team) : null, outcome, `${tally} · ${endedBy(st)}`, localId);
  }
  return { title: "Deathmatch", goal: goalText(st), clock: clockOf(v, st), scores, board, banner: top };
}
