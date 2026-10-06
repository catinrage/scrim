/**
 * What holds every tick of a match of Capture the Flag (docs/plan principle 8: invariants are tests): `ctfProblems`
 * says, in words, what of it does not (an empty list: nothing) — the soaks hold every tick of whole bot matches to it.
 *
 * - **The flags**: one for each team at the most, each in exactly one state — home (on its stand, nobody's), carried (by
 *   a soldier of the match who is its team's enemy, and who wears its burden while he lives), dropped (nobody's, its
 *   clock set to the flag's return time and not yet run out by more than a tick); no soldier carries two.
 * - **Nobody wears a flag's burden** who carries no flag.
 * - **The score is the captures**: each team's score is its captures, and the captures are what the tally credits.
 * - **The clock**: overtime begins after the match does; a match that is over has an end, and one that is played none.
 */
import { FLAGS } from "../content";
import type { SimState } from "../state";
import { MATCH } from "../teams/match";
import { hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { ctfOf } from "./state";
import { FLAG_KIND, FLAG_STATE, type FlagEntity } from "./types";

const STATES: readonly string[] = Object.values(FLAG_STATE);
/** A clock may be a tick late: what is done at the end of one is seen at the next. */
const LATE = TICK_DT * 1.5;

/** Flag `e`'s problems. */
function flagProblems(state: Readonly<SimState>, e: Readonly<FlagEntity>, out: string[]): void {
  const at = `flag ${e.id} (team ${e.team})`;
  const def = FLAGS.find(e.def);
  if (!def) out.push(`${at}: no flag is called "${e.def}"`);
  if (!STATES.includes(e.state)) out.push(`${at}: its state "${e.state}" is none of ${STATES.join(", ")}`);
  if (e.team < 0 || e.team >= state.teams.length) out.push(`${at}: its team is not in play`);
  if (e.state === FLAG_STATE.Home) {
    if (e.carrier !== -1) out.push(`${at}: home, and carried by ${e.carrier}`);
    if (e.x !== e.homeX || e.y !== e.homeY) out.push(`${at}: home, and away from its stand`);
    if (e.until !== -1) out.push(`${at}: home, and its clock runs`);
  } else if (e.state === FLAG_STATE.Carried) {
    const s = state.soldiers.find((o) => o.id === e.carrier);
    if (!s) out.push(`${at}: carried by ${e.carrier}, who is not in the match`);
    else {
      if (!hostile(state, s, e)) out.push(`${at}: carried by ${s.name}, who is no enemy of its team`);
      if (s.alive && def && !s.status.some((i) => i.id === def.burden)) out.push(`${at}: carried by ${s.name}, who does not wear its burden`);
    }
  } else if (e.state === FLAG_STATE.Dropped) {
    if (e.carrier !== -1) out.push(`${at}: dropped, and carried by ${e.carrier}`);
    if (def && Math.abs(e.until - e.since - def.returnTime) > 1e-9) out.push(`${at}: dropped, its clock not its return time`);
    if (state.time > e.until + LATE) out.push(`${at}: dropped, its clock ran out ${(state.time - e.until).toFixed(2)} s ago`);
  }
}

/** What of the match in `state` does not hold (see the header); an empty list: everything. Not a match of it: nothing to say. */
export function ctfProblems(state: Readonly<SimState>): string[] {
  const st = ctfOf(state);
  if (!st) return [];
  const out: string[] = [];
  const flags = state.entities.filter((e) => e.kind === FLAG_KIND && !e.dead) as FlagEntity[];
  const teams = new Set<number>();
  for (const e of flags) {
    if (teams.has(e.team)) out.push(`team ${e.team} has two flags`);
    teams.add(e.team);
    flagProblems(state, e, out);
  }
  const carriers = flags.filter((e) => e.state === FLAG_STATE.Carried).map((e) => e.carrier);
  if (new Set(carriers).size !== carriers.length) out.push("a soldier carries two flags");
  const burdens = new Set(flags.map((e) => FLAGS.find(e.def)?.burden).filter((b): b is string => b !== undefined));
  for (const s of state.soldiers) {
    if (s.alive && s.status.some((i) => burdens.has(i.id)) && !carriers.includes(s.id)) out.push(`${s.name} wears a flag's burden and carries none`);
  }
  state.teams.forEach((t, i) => {
    if (t.score !== (st.captures[i] ?? 0)) out.push(`team ${i}'s score ${t.score} is not its captures (${st.captures[i] ?? 0})`);
  });
  const credited = st.tally.reduce((n, r) => n + r.captures, 0);
  const captured = st.captures.reduce((n, c) => n + c, 0);
  if (credited !== captured) out.push(`the tally credits ${credited} captures, the teams have ${captured}`);
  if (st.overtimeAt >= 0 && st.overtimeAt < st.startedAt) out.push("overtime began before the match");
  if ((st.phase === MATCH.Over) !== st.endedAt >= 0) out.push(`a match in phase "${st.phase}" with its end at ${st.endedAt}`);
  return out;
}
