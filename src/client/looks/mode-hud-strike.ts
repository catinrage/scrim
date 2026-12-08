/**
 * Strike's HUD, the plain one (docs/plan M6: the finished HUD is another
 * track's): what the generic mode bar says of a match of rounds
 * (client/looks/mode-huds.ts `ModeHudModel`) — the round and its phase in the
 * caption, a tile a team with the rounds it has won, the side it plays and
 * how many of it are alive, the round's clock between them — and the banner
 * at the match's end. The round's own instruments — the player's money, the
 * buy list, where it stands, whom the dead watch — are the Strike system's
 * (client/systems/strike/, ui/strike-hud.ts): this is what every mode's bar
 * can print.
 *
 * Reads the sim's match (sim/strike/state.ts `strikeOf`) and the roster
 * (everyone's public row: who lives is everyone's to know), never a body.
 */
import { rosterOf } from "../../sim/interest/roster";
import { STRIKE_SIDE } from "../../sim/strike/map";
import { halfRounds, phaseLeft, sideOf, strikeOf } from "../../sim/strike/state";
import { STRIKE_END, STRIKE_PHASE, STRIKE_REASON, type StrikeState } from "../../sim/strike/types";
import { teamDef } from "../../sim/teams/teams";
import { PODIUM, ranks } from "./mode-hud-match";
import type { ModeBanner, ModeHudModel, ModeRoundMark, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

/** Compact win-reason cue for a round-history pip. */
export function roundMark(reason: string): string {
  switch (reason) {
    case STRIKE_REASON.Eliminated:
      return "×";
    case STRIKE_REASON.Time:
      return "◷";
    case "exploded":
      return "✹";
    case "defused":
      return "✓";
    default:
      return "•";
  }
}

/** The round's clock turns urgent in its last seconds. */
export const ROUND_URGENT = 10;

/** A side, in a word. */
export const sideWord = (side: number): string => (side === STRIKE_SIDE.Attackers ? "Attack" : side === STRIKE_SIDE.Defenders ? "Defend" : "");

/** The bomb's words (sim/strike/bomb.ts: what it says through the objective's hooks), in the HUD's: a word it is not given prints as it is. */
const OBJECTIVE_WORDS: Readonly<Record<string, string>> = { planted: "Bomb planted" };
const REASON_WORDS: Readonly<Record<string, string>> = { exploded: "the bomb went off", defused: "the bomb was defused" };

/** Why a round ended, in words: the round machine's own reasons, the bomb's (`REASON_WORDS`), else the objective's word as it gave it. */
export function reasonWords(reason: string): string {
  if (reason === STRIKE_REASON.Eliminated) return "the other side is down";
  if (reason === STRIKE_REASON.Time) return "time ran out";
  return REASON_WORDS[reason] ?? reason;
}

/** The caption's line: the round and what it is doing. */
export function phaseLine(v: ModeView, st: Readonly<StrikeState>): string {
  const round = `Round ${st.round}`;
  switch (st.phase) {
    case STRIKE_PHASE.Freeze:
      // The half's first round says so: the sides have just swapped.
      return st.half > 1 && st.round === halfRounds(st) + 1 ? `${round} · Sides swapped · Buy` : `${round} · Buy`;
    case STRIKE_PHASE.Live:
      return st.objective.side >= 0 && st.objective.what !== "" ? `${round} · ${OBJECTIVE_WORDS[st.objective.what] ?? st.objective.what}` : `${round} · First to ${st.scoreLimit}`;
    case STRIKE_PHASE.Over:
      return `${round} · ${teamDef(v, st.winner).name} take it · ${reasonWords(st.reason)}`;
    default:
      return `First to ${st.scoreLimit}`;
  }
}

/** The clock of the phase: the freeze's and the round's count down; planted bomb hides its exact clock from players (CS rules). */
function clockOf(v: ModeView, st: Readonly<StrikeState>, localId: number): ModeHudModel["clock"] {
  if (st.phase === STRIKE_PHASE.End) return null;
  // An objective holds the round: for a planted bomb, players read time from the beep tempo (spectators keep the clock).
  if (st.phase === STRIKE_PHASE.Live && st.objective.side >= 0) {
    if (st.objective.what === "planted" && localId >= 0) return null;
    return st.objective.until >= 0 ? { seconds: Math.max(0, st.objective.until - v.time), urgent: true } : null;
  }
  const seconds = phaseLeft(v.time, st);
  if (!Number.isFinite(seconds)) return null;
  return { seconds, urgent: st.phase === STRIKE_PHASE.Live && seconds <= ROUND_URGENT };
}

const alone = (value: number, values: readonly number[]): boolean => values.filter((o) => o >= value).length === 1;

/** The match's best by kills (then fewest deaths), for the end's podium. */
function podium(v: ModeView, localId: number): ModeScore[] {
  const list = [...rosterOf(v)].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, PODIUM);
  const kills = list.map((s) => s.kills);
  const places = ranks(kills);
  return list.map((s, i) => ({ label: s.id === localId ? "You" : s.name, value: s.kills, color: teamCss(v, s.team), mine: s.id === localId, lead: alone(s.kills, kills), rank: places[i]! }));
}

/** Strike: the round in the caption, a tile a team (rounds won; its side and who is alive beside its name), the clock; at the end, the winner. */
export function strikeHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = strikeOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const roster = rosterOf(v);
  const values = v.teams.map((t) => t.score);
  const places = ranks(values);
  const scores: ModeScore[] = v.teams.map((t, team) => {
    const of = roster.filter((r) => r.team === team);
    const alive = of.filter((r) => r.alive).length;
    return {
      label: teamDef(v, team).name,
      value: t.score,
      color: teamCss(v, team),
      mine: me?.team === team,
      lead: alone(t.score, values),
      rank: places[team]!,
      note: `${sideWord(sideOf(v, team))} · ${alive} of ${of.length}`,
    };
  });
  let banner: ModeBanner | null = null;
  if (st.phase === STRIKE_PHASE.End) {
    const won = st.champion >= 0 && st.champion < v.teams.length;
    banner = {
      eyebrow: "Match over",
      title: won ? `${teamDef(v, st.champion).name} win` : "Draw",
      color: won ? teamCss(v, st.champion) : null,
      outcome: !won ? "draw" : me?.team === st.champion ? "win" : "loss",
      detail: `${values.join(" – ")} · ${st.endedBy === STRIKE_END.Score ? `first to ${st.scoreLimit}` : `all ${st.rounds} rounds played`}`,
      next: null,
      podium: podium(v, localId),
      look: "kit",
    };
  }
  const half = halfRounds(st);
  const history: ModeRoundMark[] = st.history.map((r, i) => ({
    round: i + 1,
    color: teamCss(v, r.team),
    mine: me?.team === r.team,
    reason: r.reason,
    mark: roundMark(r.reason),
    label: `Round ${i + 1} · ${teamDef(v, r.team).name} · ${reasonWords(r.reason)}`,
    ...(half > 0 && i + 1 === half ? { halfBreak: true } : {}),
  }));
  const dress =
    st.phase === STRIKE_PHASE.Live && st.objective.side >= 0
      ? "planted"
      : st.phase === STRIKE_PHASE.Over
        ? "round-over"
        : st.phase === STRIKE_PHASE.Freeze
          ? "freeze"
          : undefined;
  return {
    title: st.freeMoney !== 0 ? "Strike · Practice" : "Strike",
    goal: phaseLine(v, st),
    clock: clockOf(v, st, localId),
    scores,
    board: [],
    banner,
    ...(history.length > 0 ? { history } : {}),
    ...(dress ? { dress } : {}),
  };
}
