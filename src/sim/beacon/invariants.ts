/**
 * What must hold of a match of Beacon after every tick: `beaconProblems` says what does not, in words; an empty list
 * is a sound match. The tests and the soak (tests/sim-beacon-soak.test.ts) hold every tick of whole bot matches to it
 * — and there, too, that no score ever falls inside a match.
 *
 * - **The lanterns**: one on every spot of the map, and no more; at most one burns, and while the match is played it
 *   is the one on the spot the state names (none in the gap of a move); the one announced next is warming, and no
 *   other.
 * - **The clock**: a light burns no longer than its minute, a gap no longer than its seconds; it never lights on the
 *   spot it just left; the match runs no longer than its time limit (and its sudden death); sudden death only when the
 *   clock has run out level.
 * - **The ring**: its state agrees with its counts; a point falls due within a second of now, and only while it is
 *   held; no team has held it longer than the match has run.
 * - **The scores**: whole numbers, never past the limit; an end said with its winner and its reason.
 */
import { BEACONS } from "../content";
import { BEACON_SCORE } from "../content/beacon";
import type { SimState } from "../state";
import { MATCH } from "../teams/match";
import { TICK_DT } from "../types";
import { BEACON_KIND, BEACON_END, LANTERN, RING, type BeaconEntity, type BeaconState } from "./types";
import { beaconSpots } from "./map";
import { beaconOf } from "./state";
import type { MapData } from "../map-types";

const ENDS: readonly string[] = Object.values(BEACON_END);
const RINGS: readonly string[] = Object.values(RING);
/** A clock is overrun past this (s): a tick's slack. */
const SLACK = TICK_DT + 1e-9;

/** What is wrong with the lanterns (see the header). */
function lanternProblems(state: Readonly<SimState>, map: MapData, st: Readonly<BeaconState>): string[] {
  const out: string[] = [];
  const spots = beaconSpots(map);
  const all = state.entities.filter((e) => e.kind === BEACON_KIND && e.dead !== true) as BeaconEntity[];
  if (all.length !== spots.length) out.push(`${all.length} lanterns stand on a map of ${spots.length} spots`);
  for (const s of spots) {
    const on = all.filter((e) => e.spot === s.index);
    if (on.length !== 1) out.push(`${on.length} lanterns stand on spot ${s.index}`);
    else if (on[0]!.x !== s.x || on[0]!.y !== s.y) out.push(`spot ${s.index}'s lantern stands at (${on[0]!.x}, ${on[0]!.y})`);
  }
  for (const e of all) if (!BEACONS.has(e.def)) out.push(`a lantern of no definition ("${e.def}")`);
  const lit = all.filter((e) => e.state === LANTERN.Lit);
  if (lit.length > 1) out.push(`${lit.length} beacons burn`);
  const playing = st.phase === MATCH.Play;
  if (playing && st.spot >= 0 && (lit.length !== 1 || lit[0]!.spot !== st.spot)) out.push(`the light is on spot ${st.spot}, and the lanterns that burn are on ${lit.map((e) => e.spot).join(", ") || "none"}`);
  if (playing && st.spot < 0 && lit.length > 0) out.push(`a beacon burns in the gap (spot ${lit[0]!.spot})`);
  if (!playing && lit.some((e) => e.spot !== st.spot)) out.push(`a beacon burns on spot ${lit[0]!.spot} at the match's end, and the state names ${st.spot}`);
  const next = all.filter((e) => e.state === LANTERN.Next).map((e) => e.spot);
  const want = st.next >= 0 ? [st.next] : [];
  if (next.join() !== want.join()) out.push(`the lanterns warming are on ${next.join(", ") || "none"}, and the next spot is ${st.next}`);
  return out;
}

/** What is wrong with the light's clock and the match's (see the header). */
function clockProblems(state: Readonly<SimState>, map: MapData, st: Readonly<BeaconState>): string[] {
  const out: string[] = [];
  const now = state.time;
  const spots = beaconSpots(map).length;
  if (st.phase !== MATCH.Play) return out;
  if (st.spot >= 0) {
    if (st.spot >= spots) out.push(`the light is on spot ${st.spot} of ${spots}`);
    if (st.movesAt !== st.litAt + st.moveEvery) out.push(`a light lit at ${st.litAt} moves at ${st.movesAt}`);
    if (now > st.movesAt + SLACK) out.push(`the light should have moved at ${st.movesAt} (it is ${now})`);
    if (st.next >= 0 && now < st.movesAt - st.warn - SLACK) out.push(`the next spot is told ${st.movesAt - now} s before the move`);
    if (st.next === st.spot) out.push(`the next spot is the one that burns (${st.spot})`);
    if (st.spot === st.last && spots > 1) out.push(`the light burns again on the spot it just left (${st.spot})`);
    if (st.nextAt !== -1) out.push(`a light that burns has its next lighting at ${st.nextAt}`);
  } else if (spots > 0) {
    if (st.next < 0 || st.nextAt < 0) out.push(`no light burns and none is to come (next ${st.next} at ${st.nextAt})`);
    if (now > st.nextAt + SLACK) out.push(`the next light should have lit at ${st.nextAt} (it is ${now})`);
    if (st.nextAt - now > Math.max(st.gap, 0) + SLACK) out.push(`the gap runs ${st.nextAt - now} s more (it is ${st.gap})`);
  }
  const ran = now - st.startedAt;
  if (st.timeLimit > 0 && st.sudden === 0 && ran > st.timeLimit + SLACK) out.push(`the match has run ${ran} s of ${st.timeLimit}`);
  if (st.sudden !== 0) {
    if (st.timeLimit <= 0 || ran < st.timeLimit) out.push(`sudden death after ${ran} s of ${st.timeLimit}`);
    if (st.overtime > 0 && ran > st.timeLimit + st.overtime + SLACK) out.push(`sudden death has run past its ${st.overtime} s`);
    const scores = state.teams.map((t) => t.score);
    if (new Set(scores).size !== 1) out.push(`sudden death is played with the scores at ${scores.join(" – ")}`);
  }
  return out;
}

/** What is wrong with the ring (see the header). */
function ringProblems(state: Readonly<SimState>, st: Readonly<BeaconState>): string[] {
  const out: string[] = [];
  const now = state.time;
  if (!RINGS.includes(st.ring)) out.push(`no such ring: "${st.ring}"`);
  if (st.inRing.length !== state.teams.length || st.held.length !== state.teams.length) out.push(`the ring counts ${st.inRing.length} teams and holds ${st.held.length}, of ${state.teams.length}`);
  const teams = st.inRing.filter((n) => n > 0).length;
  if (st.phase !== MATCH.Play) {
    if (st.ring !== RING.Dark || st.holder !== -1 || teams > 0) out.push(`the ring is "${st.ring}" (held by ${st.holder}) at the match's end`);
  } else {
    const want = st.spot < 0 ? RING.Dark : teams === 0 ? RING.Empty : teams === 1 ? RING.Held : RING.Contested;
    if (st.ring !== want) out.push(`the ring is "${st.ring}" with ${st.inRing.join(", ")} in it (light on ${st.spot})`);
    if (st.ring === RING.Held && (st.holder < 0 || (st.inRing[st.holder] ?? 0) === 0)) out.push(`the ring is held by ${st.holder}, and it counts ${st.inRing.join(", ")}`);
    if (st.ring !== RING.Held && st.holder !== -1) out.push(`the ring is "${st.ring}" and held by ${st.holder}`);
  }
  if (st.ring === RING.Held && !(st.pointAt > now - SLACK && st.pointAt <= now + BEACON_SCORE.every + SLACK)) out.push(`a point falls due at ${st.pointAt} (it is ${now})`);
  if (st.ring !== RING.Held && st.pointAt !== -1) out.push(`a point falls due at ${st.pointAt} with nobody holding the ring`);
  const end = st.endedAt >= 0 ? st.endedAt : now;
  const sum = st.held.reduce((n, h) => n + h, 0);
  if (st.held.some((h) => h < 0) || sum > end - st.startedAt + SLACK) out.push(`the ring was held ${st.held.join(", ")} s in a match of ${end - st.startedAt} s`);
  return out;
}

/** What is wrong with the match in `state` on `map` (an empty list: nothing; one line: it is no match of Beacon). */
export function beaconProblems(state: Readonly<SimState>, map?: MapData): string[] {
  const st = beaconOf(state);
  if (!st) return ["the mode's state is not Beacon's"];
  const out: string[] = [];
  if (st.phase !== MATCH.Play && st.phase !== MATCH.Over) out.push(`no such phase: "${st.phase}"`);
  for (const t of state.teams) if (!Number.isInteger(t.score) || t.score < 0 || (st.scoreLimit > 0 && t.score > st.scoreLimit)) out.push(`a team has ${t.score} of ${st.scoreLimit}`);
  if (st.phase === MATCH.Over) {
    if (!ENDS.includes(st.endedBy)) out.push(`the match ended by "${st.endedBy}"`);
    if ((st.winner < 0) !== (st.endedBy === BEACON_END.Level)) out.push(`the match ended by "${st.endedBy}" with winner ${st.winner}`);
  } else if (st.endedBy !== "" || st.winner !== -1 || st.endedAt !== -1) out.push(`a match that is played has an end (${st.endedBy}, ${st.winner}, ${st.endedAt})`);
  if (map) out.push(...lanternProblems(state, map, st), ...clockProblems(state, map, st));
  out.push(...ringProblems(state, st));
  return out;
}
