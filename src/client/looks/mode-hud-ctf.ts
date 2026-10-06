/**
 * Capture the Flag's HUD model (client/looks/mode-huds.ts `ModeHudModel`): the generic mode bar — the mode and what
 * wins it ("First to 3 captures"; in overtime, that the next capture wins), a tile a team with its captures, the clock
 * (overtime's own once it has begun, urgent all through it) — and the banner at a match's end: who won, the captures
 * and how it ended, the podium by captures (then returns, then kills), the match's facts line by line. Each flag's state
 * and its clock are the cards under the bar (ui/ctf-hud.ts), in the kit's print; `flagWord` says it in a few words.
 *
 * Reads the sim's match (sim/ctf/state.ts `ctfOf`), both flags (everyone knows them: sim/interest/kinds.ts) and the
 * roster (everyone's public row), never a body. The flags' own instruments — their states and clocks in the kit's
 * print, the news as it comes, the carrier's line — are the Capture the Flag system's (client/systems/ctf/).
 */
import { CTF_END, FLAG_KIND, FLAG_STATE, type CtfState, type FlagEntity } from "../../sim/ctf/types";
import { clockLeft, ctfOf, inOvertime } from "../../sim/ctf/state";
import { rosterOf } from "../../sim/interest/roster";
import type { Known } from "../../sim/known";
import { MATCH, nextMatchIn } from "../../sim/teams/match";
import { teamDef } from "../../sim/teams/teams";
import { CLOCK_URGENT, PODIUM, ranks } from "./mode-hud-match";
import type { ModeBanner, ModeFact, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

/** "1 capture", "3 captures". */
export const captures = (n: number): string => `${n} capture${n === 1 ? "" : "s"}`;

/** Team `team`'s flag as `v` knows it (both flags are everyone's). */
export function flagOf(v: Pick<ModeView, "entities">, team: number): Known<FlagEntity> | undefined {
  return v.entities.find((e) => e.kind === FLAG_KIND && e.team === team) as Known<FlagEntity> | undefined;
}

/** A flag's state in a few words, its clock with it: "Flag home", "Flag taken", "Flag down · 14". */
export function flagWord(e: Readonly<Known<FlagEntity>> | undefined, now: number): string {
  if (!e) return "";
  if (e.state === FLAG_STATE.Carried) return "Flag taken";
  if (e.state === FLAG_STATE.Dropped) return `Flag down · ${Math.max(0, Math.ceil(e.until - now))}`;
  return "Flag home";
}

/** What wins: "First to 3 captures", "Most captures when time runs out"; overtime's: "Overtime · next capture wins". */
export function ctfGoal(st: Readonly<CtfState>): string {
  if (inOvertime(st) && st.phase === MATCH.Play) return "Overtime · next capture wins";
  if (st.scoreLimit > 0) return `First to ${captures(st.scoreLimit)}`;
  return st.timeLimit > 0 ? "Most captures when time runs out" : "No limit";
}

/** How it was won, in words. */
const howWon = (st: Readonly<CtfState>): string => (st.endedBy === CTF_END.Overtime ? "in overtime" : st.endedBy === CTF_END.Score ? `first to ${st.scoreLimit}` : "time's up");

/** Is `value` alone at the top of `values`? */
const alone = (value: number, values: readonly number[]): boolean => values.filter((o) => o >= value).length === 1;

/** The match's best: by captures, then returns, then kills — what each brought home. */
function podium(v: ModeView, st: Readonly<CtfState>, localId: number): ModeScore[] {
  const tally = (id: number) => st.tally.find((t) => t.id === id);
  const list = [...rosterOf(v)].sort((a, b) => (tally(b.id)?.captures ?? 0) - (tally(a.id)?.captures ?? 0) || (tally(b.id)?.returns ?? 0) - (tally(a.id)?.returns ?? 0) || b.kills - a.kills || a.deaths - b.deaths).slice(0, PODIUM);
  const values = list.map((s) => tally(s.id)?.captures ?? 0);
  const places = ranks(values);
  return list.map((s, i) => {
    const t = tally(s.id);
    const note = [t && t.returns > 0 ? `${t.returns} returned` : "", `${s.kills} kills`].filter((x) => x !== "").join(" · ");
    return { label: s.id === localId ? "You" : s.name, value: values[i]!, color: teamCss(v, s.team), mine: s.id === localId, lead: alone(values[i]!, values), rank: places[i]!, note };
  });
}

/** The match's facts at its end, team by team: captures, flags taken, flags returned. */
function facts(v: ModeView, st: Readonly<CtfState>): ModeFact[] {
  const roster = rosterOf(v);
  const taken = v.teams.map((_, team) => st.tally.reduce((n, t) => n + (roster.find((r) => r.id === t.id)?.team === team ? t.takes : 0), 0));
  return [
    { label: "Captures", value: st.captures.join(" – ") },
    { label: "Flags taken", value: taken.join(" – ") },
    { label: "Flags returned", value: st.returns.join(" – ") },
  ];
}

/** The banner at a match's end. */
function banner(v: ModeView, st: Readonly<CtfState>, localId: number, mine: number | undefined): ModeBanner {
  const won = st.winner >= 0 && st.winner < v.teams.length;
  return {
    eyebrow: st.match > 1 ? `Match ${st.match} over` : "Match over",
    title: won ? `${teamDef(v, st.winner).name} win` : "Draw",
    color: won ? teamCss(v, st.winner) : null,
    outcome: !won ? "draw" : mine === st.winner ? "win" : "loss",
    detail: `${st.captures.join(" – ")} captures · ${howWon(st)}`,
    next: st.intermission > 0 ? nextMatchIn(v.time, st) : null,
    podium: podium(v, st, localId),
    facts: facts(v, st),
    look: "kit",
  };
}

/** Capture the Flag: a tile a team (its captures), the clock; at the end, the winner. */
export function ctfHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = ctfOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const values = v.teams.map((_, team) => st.captures[team] ?? 0);
  const places = ranks(values);
  const scores: ModeScore[] = v.teams.map((_, team) => ({
    label: teamDef(v, team).name,
    value: values[team]!,
    color: teamCss(v, team),
    mine: me?.team === team,
    lead: alone(values[team]!, values),
    rank: places[team]!,
  }));
  const left = clockLeft(v.time, st);
  const overtime = inOvertime(st);
  const clock = Number.isFinite(left) ? { seconds: left, urgent: st.phase === MATCH.Play && (overtime || left <= CLOCK_URGENT) } : null;
  const top = st.phase === MATCH.Over ? banner(v, st, localId, me?.team) : null;
  return { title: "Capture the Flag", goal: ctfGoal(st), clock, scores, board: [], banner: top };
}
