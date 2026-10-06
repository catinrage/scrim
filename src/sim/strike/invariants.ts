/**
 * What must hold of a match of Strike after every tick (docs/plan M6
 * "acceptance": "no invariant violations — money ≥ 0, round state
 * consistent"): `strikeProblems` says what does not, in words; an empty list
 * is a sound match. The tests and the soaks (tests/sim-dust-strike-soak.test.ts, tests/sim-strike-bomb-soak.test.ts) hold
 * every tick of whole matches to it — the bomb's too (`bombProblems`).
 */
import { TEAMS } from "../content";
import type { SimState } from "../state";
import { TICK_DT } from "../types";
import { bombOfItem } from "./bomb-read";
import { BOMB_KIND, BOMB_STATE, type BombEntity } from "./bomb-types";
import { STRIKE_SIDE } from "./map";
import { halfRounds, sideOf, strikeOf } from "./state";
import { STRIKE_PHASE, type StrikeState } from "./types";

const PHASES: readonly string[] = Object.values(STRIKE_PHASE);

/**
 * What is wrong with the bomb (docs/plan M6 "acceptance": "one bomb"): never more than one in play — carried (its item,
 * in one inventory, one of it) or lying in the world; one from a round's first tick while an attacker lives to carry
 * it, until it goes off (a round that is over may have none); none once the match is over; a planted one exactly when
 * the objective says "planted", its fuse never overrun; one defused only in a round that is over; a carried one an
 * attacker's.
 */
function bombProblems(state: Readonly<SimState>, st: Readonly<StrikeState>): string[] {
  const out: string[] = [];
  const bombs = state.entities.filter((e) => e.kind === BOMB_KIND && e.dead !== true) as BombEntity[];
  const carried = state.soldiers.flatMap((s) => s.items.filter((it) => bombOfItem(it.def) !== undefined).map((it) => ({ s, it })));
  const count = bombs.length + carried.length;
  if (count > 1) out.push(`${count} bombs are in play (${carried.length} carried, ${bombs.length} lying)`);
  const attackers = state.soldiers.filter((s) => s.summon === null && sideOf(state, s.team) === STRIKE_SIDE.Attackers);
  const living = attackers.some((s) => s.alive);
  const playing = st.phase === STRIKE_PHASE.Freeze || st.phase === STRIKE_PHASE.Live;
  if (state.tick > 0 && playing && living && count === 0) out.push(`no bomb in "${st.phase}", with an attacker alive to carry it`);
  if (st.phase === STRIKE_PHASE.End && count > 0) out.push("a bomb is left in a match that is over");
  for (const { s, it } of carried) {
    if (sideOf(state, s.team) !== STRIKE_SIDE.Attackers) out.push(`${s.name} carries the bomb, and is not an attacker`);
    if (!s.alive) out.push(`${s.name} carries the bomb, and is dead`);
    if (it.count !== 1) out.push(`${s.name} carries ${it.count} of the bomb`);
  }
  const planted = bombs.filter((b) => b.state === BOMB_STATE.Planted);
  const said = st.objective.what === "planted";
  if (planted.length !== (said ? 1 : 0)) out.push(`${planted.length} bombs are planted, and the objective says "${st.objective.what}"`);
  for (const b of bombs) {
    if (![b.x, b.y, b.z].every(Number.isFinite)) out.push(`the bomb is at (${b.x}, ${b.y}, ${b.z})`);
    if (b.state === BOMB_STATE.Planted) {
      if (!(b.until > b.plantedAt) || b.plantedAt < 0 || b.by < 0) out.push(`a planted bomb with its fuse at ${b.until} (planted at ${b.plantedAt} by ${b.by})`);
      if (st.phase === STRIKE_PHASE.Live && state.time > b.until + TICK_DT) out.push(`the fuse should have run out at ${b.until} (it is ${state.time})`);
    }
    if (b.state === BOMB_STATE.Defused && st.phase !== STRIKE_PHASE.Over) out.push(`a defused bomb in "${st.phase}"`);
  }
  return out;
}

/** What is wrong with the match in `state` (an empty list: nothing; one line: it is no match of Strike). */
export function strikeProblems(state: Readonly<SimState>): string[] {
  const st = strikeOf(state);
  if (!st) return ["the mode's state is not Strike's"];
  const out: string[] = [];
  const now = state.time;
  const players = state.soldiers.filter((s) => s.summon === null);
  // Money: a whole number between nothing and the cap, and each team's total the sum of its players'.
  const sums = state.teams.map(() => 0);
  for (const s of players) {
    if (!Number.isInteger(s.money) || s.money < 0 || s.money > st.maxMoney) out.push(`${s.name} holds ${s.money}`);
    if (s.team >= 0 && s.team < sums.length) sums[s.team]! += s.money;
    if (!Number.isFinite(s.armour) || s.armour < 0 || s.armour > 100) out.push(`${s.name}'s armour is ${s.armour}`);
    for (const it of s.items) if (!(it.count >= 0)) out.push(`${s.name} carries ${it.count} of ${it.def}`);
  }
  if (state.tick > 0 && st.funds.join() !== sums.join()) out.push(`the teams' funds are ${st.funds.join()}, their players hold ${sums.join()}`);
  // The round's fields agree with each other.
  if (!PHASES.includes(st.phase)) out.push(`no such phase: "${st.phase}"`);
  if (!Number.isInteger(st.round) || st.round < 1 || st.round > st.rounds) out.push(`round ${st.round} of ${st.rounds}`);
  const half = halfRounds(st);
  const wantHalf = half > 0 && st.round > half ? 2 : 1;
  if (st.half !== wantHalf) out.push(`round ${st.round} is played in half ${st.half}`);
  const done = st.phase === STRIKE_PHASE.Over || st.phase === STRIKE_PHASE.End;
  if (st.history.length !== (done ? st.round : st.round - 1)) out.push(`${st.history.length} rounds are written down in round ${st.round} (${st.phase})`);
  if (done !== (st.winner >= 0)) out.push(`the round's winner is ${st.winner} in "${st.phase}"`);
  if (done !== (st.reason !== "")) out.push(`the round's reason is "${st.reason}" in "${st.phase}"`);
  const won = state.teams.map((_, team) => st.history.filter((h) => h.team === team).length);
  const scores = state.teams.map((t) => t.score);
  if (won.join() !== scores.join()) out.push(`the teams have ${scores.join()} rounds, the history ${won.join()}`);
  if (scores.some((n) => n > st.scoreLimit)) out.push(`a team has ${Math.max(...scores)} rounds of ${st.scoreLimit}`);
  if ((st.phase === STRIKE_PHASE.End) !== (st.endedBy !== "")) out.push(`the match ended by "${st.endedBy}" in "${st.phase}"`);
  if (st.phase !== STRIKE_PHASE.End && st.champion !== -1) out.push(`team ${st.champion} is champion of a match that is played`);
  if (st.phase !== STRIKE_PHASE.Live && st.phase !== STRIKE_PHASE.Over && st.objective.side !== -1) out.push(`an objective is live in "${st.phase}"`);
  // No clock is overrun: a phase with one ends on it (the round's own, unless an objective holds it).
  const held = st.phase === STRIKE_PHASE.Live && st.objective.side >= 0;
  if (st.phaseEnds >= 0 && !held && now > st.phaseEnds + TICK_DT) out.push(`"${st.phase}" should have ended at ${st.phaseEnds} (it is ${now})`);
  if (st.phaseEnds >= 0 && st.phaseEnds < st.phaseAt) out.push(`"${st.phase}" ends before it began`);
  // The two sides: one attacks, one defends, each what its side is.
  const [a, b] = [state.teams[0], state.teams[1]];
  if (!a || !b) out.push("a match of Strike has two teams");
  else {
    const sides = [a.spawns, b.spawns].sort().join();
    if (sides !== [STRIKE_SIDE.Attackers, STRIKE_SIDE.Defenders].join()) out.push(`the teams play sides ${a.spawns} and ${b.spawns}`);
    for (const t of [a, b]) if (TEAMS.get(t.def).spawns !== t.spawns) out.push(`${t.def} plays side ${t.spawns}`);
  }
  // As a round begins everyone is there: alive and whole (nobody is left out of it).
  if (st.phase === STRIKE_PHASE.Freeze && now === st.phaseAt) for (const s of players) if (!s.alive || s.hp <= 0) out.push(`${s.name} is not alive as round ${st.round} begins`);
  out.push(...bombProblems(state, st));
  return out;
}
