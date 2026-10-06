/**
 * What must hold of a night after every tick (`nightfallProblems`: what does not, in words; an empty list is a sound
 * night). The tests and the soaks hold every tick of whole bot matches to it (tests/sim-nightfall-soak.test.ts).
 *
 * - every player is on one of the night's two sides, in its side's body (the survivors soldiers, the Hollow Hollow);
 * - the Hollow carry their claws and nothing else, and no light;
 * - the counts agree with the roster;
 * - the hour is within dusk .. dawn, and is the hour the night's clock says;
 * - the phase, the result and the winner agree; a night that is over has an end;
 * - while the night is on, every player that is down waits to come back, once, and the waiting are in order of when;
 *   a survivor never waits to come back as anything but Hollow.
 */
import { HOLLOW_KIT } from "../content/nightfall";
import { hoursBetween } from "../daylight";
import type { SimState } from "../state";
import { hourAt, hoursForward, nightShare } from "./night";
import { isHollow, isSurvivor, nightCounts, nightfallOf, nightOn } from "./state";
import { NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, type NightfallState } from "./types";
import { teamDef } from "../teams/teams";

const PHASES: readonly string[] = Object.values(NIGHTFALL_PHASE);
const RESULTS: readonly string[] = Object.values(NIGHTFALL_RESULT);
/** The hour is judged to within this (h: a fraction of a second of the night). */
const HOUR_EPS = 1e-6;

/** What is wrong with the sides and bodies of the players. */
function sideProblems(state: Readonly<SimState>): string[] {
  const out: string[] = [];
  const claws = HOLLOW_KIT.map((e) => e.item).join();
  for (const s of state.soldiers) {
    if (s.summon !== null) continue;
    if (!isSurvivor(s) && !isHollow(s)) {
      out.push(`${s.name} is on team ${s.team}, no side of the night`);
      continue;
    }
    const actor = teamDef(state, s.team).actor;
    if (s.actor !== actor) out.push(`${s.name} is on team ${s.team} in a ${s.actor}'s body (its side's is ${actor})`);
    if (isHollow(s)) {
      if (s.flashlight) out.push(`${s.name} is Hollow with a flashlight on`);
      if (s.alive && s.items.map((it) => it.def).join() !== claws) out.push(`${s.name} is Hollow and carries ${s.items.map((it) => it.def).join() || "nothing"}`);
    }
  }
  return out;
}

/** What is wrong with the clock: the hour off the night's, or outside dusk .. dawn. */
function clockProblems(state: Readonly<SimState>, st: Readonly<NightfallState>): string[] {
  const env = state.env;
  if (!env) return ["the night has no environment (no hour)"];
  const out: string[] = [];
  const into = hoursForward(st.duskHour, env.hour);
  const span = hoursForward(st.duskHour, st.dawnHour);
  if (into > span + HOUR_EPS && 24 - into > HOUR_EPS) out.push(`the hour is ${env.hour.toFixed(3)}, outside ${st.duskHour} .. ${st.dawnHour}`);
  // (A tick runs the mode after the environment: the hour is the clock's of the tick it was written in.)
  const want = hourAt(st, nightShare(state.time, st));
  if (state.tick > 0 && Math.abs(hoursBetween(want, env.hour)) > HOUR_EPS) {
    out.push(`the hour is ${env.hour.toFixed(4)}, the night's clock says ${want.toFixed(4)}`);
  }
  return out;
}

/** What is wrong with who waits to come back. */
function waitProblems(state: Readonly<SimState>, st: Readonly<NightfallState>): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  let last = -Infinity;
  for (const w of st.waiting) {
    const s = state.soldiers.find((o) => o.id === w.id);
    if (!s) out.push(`soldier ${w.id} waits to come back, and is not in the match`);
    else if (s.alive) out.push(`${s.name} waits to come back, and is alive`);
    else if (w.rise && !isSurvivor(s)) out.push(`${s.name} waits to rise, and is no survivor`);
    if (seen.has(w.id)) out.push(`soldier ${w.id} waits twice`);
    seen.add(w.id);
    if (w.at < last) out.push("the waiting are out of order");
    last = w.at;
  }
  if (nightOn(st)) {
    for (const s of state.soldiers) if (s.summon === null && !s.alive && !seen.has(s.id)) out.push(`${s.name} is down and waits for nothing`);
  } else if (st.waiting.length > 0) out.push(`${st.waiting.length} wait to come back in a night that is over`);
  return out;
}

/** What is wrong with the night in `state` (an empty list: nothing; one line: it is no night of Nightfall). */
export function nightfallProblems(state: Readonly<SimState>): string[] {
  const st = nightfallOf(state);
  if (!st) return ["the mode's state is not Nightfall's"];
  const out = [...sideProblems(state), ...clockProblems(state, st), ...waitProblems(state, st)];
  if (!PHASES.includes(st.phase)) out.push(`no such phase: "${st.phase}"`);
  if (!RESULTS.includes(st.result)) out.push(`no such result: "${st.result}"`);
  const over = st.phase === NIGHTFALL_PHASE.Over;
  if (over !== !nightOn(st)) out.push(`the night is "${st.phase}" with the result "${st.result}"`);
  if (over && st.endedAt < st.startedAt) out.push(`the night is over and ended at ${st.endedAt}`);
  if (!over && st.endedAt !== -1) out.push(`the night is on and ended at ${st.endedAt}`);
  const won = st.result === NIGHTFALL_RESULT.Dawn ? NIGHTFALL_SIDE.Survivors : st.result === NIGHTFALL_RESULT.Fallen ? NIGHTFALL_SIDE.Hollow : -1;
  if (st.winner !== won) out.push(`the winner is ${st.winner} with the result "${st.result}"`);
  if (st.phase === NIGHTFALL_PHASE.Evening && st.turns.some((t) => t.how === "wake")) out.push("someone woke Hollow at dusk");
  if (nightOn(st)) {
    const n = nightCounts(state);
    if (n.survivors !== st.survivors || n.hollow !== st.hollow) out.push(`the counts say ${st.survivors} survivors and ${st.hollow} Hollow, the roster ${n.survivors} and ${n.hollow}`);
  }
  return out;
}
