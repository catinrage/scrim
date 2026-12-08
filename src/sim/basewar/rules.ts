/**
 * Base war's match (sim/basewar/; the mode sim/teams/mode-basewar.ts): two sides, each with an HQ on the map's `hq`
 * spot and its lanes; it ends when an HQ is wrecked — its side has lost — and the next match begins after the
 * intermission, with fresh bases.
 *
 * Each tick, in the mode's phase: a side with no player gets a bot commander (bench.ts), what orders put up rises (orders.ts), riders who died or went let go (possess.ts), the drip is paid (economy.ts), the pads are
 * held or taken (pads.ts), wrecks are counted and the shields kept to the rule (shield.ts), the units counted, the bot
 * commanders think (bot.ts), and an HQ that has fallen ends the match.
 */
import { AGE_COSTS, BASEWAR_OPTIONS } from "../content/basewar";
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { spawnBuilding } from "../build/building";
import { snapSpot } from "../build/geometry";
import type { Soldier } from "../state";
import { clearScores, endMatch, matchOver, nextMatch, playing, startMatch, type Standings } from "../teams/match";
import type { ModeOptions } from "../teams/mode-registry";
import { hostile, REL, spawnGroupOf, teamRelation } from "../teams/teams";
import { bench, fillSides } from "./bench";
import { stepBots } from "./bot";
import { payBounty, stepDrip } from "./economy";
import { hqSpot, laneFrom, lanePaths } from "./map";
import { stepSites } from "./orders";
import { stepRiders } from "./possess";
import { freshPads, stepPads } from "./pads";
import { countLosses, stepShields } from "./shield";
import { bountyOf, LANE, spawnLane, UNIT, unitCount } from "../units";
import { gone } from "../world/entity";
import type { BaseWarSide, BaseWarState } from "./types";

/** The building every side's HQ is. */
export const HQ_DEF = "basewar-hq";

/** A side as a match begins: no HQ yet, its shield up, nothing lost, the first age. */
const freshSide = (): BaseWarSide => ({ hq: -1, shield: true, lost: 0, age: 1, ageCost: AGE_COSTS[0] ?? 0, toward: 0, pads: 0, units: 0, standing: [] });

/** Base war's state as a match begins (its knobs over BASEWAR_OPTIONS), its HQs up and its lanes in. */
export function startBaseWar(ctx: SimContext, o: ModeOptions): BaseWarState {
  const knob = (k: keyof typeof BASEWAR_OPTIONS): number => Math.max(0, o[k] ?? BASEWAR_OPTIONS[k]);
  const st: BaseWarState = {
    ...startMatch(ctx, { scoreLimit: 0, timeLimit: knob("timeLimit"), intermission: knob("intermission") }),
    cap: knob("cap"),
    startMoney: knob("startMoney"),
    maxMoney: knob("maxMoney"),
    drip: knob("drip"),
    dripPerAge: knob("dripPerAge"),
    soldierBounty: knob("soldierBounty"),
    shieldLosses: knob("shieldLosses"),
    padTime: knob("padTime"),
    botEvery: Math.max(1, knob("botEvery")),
    nextDrip: 0,
    nextBot: 0,
    sides: [],
    pads: [],
    riders: [],
  };
  raiseBases(ctx, st);
  return st;
}

/** Fresh sides and pads, the clocks from now, each side's HQ up on its spot and its lanes in. */
function raiseBases(ctx: SimContext, st: BaseWarState): void {
  st.nextDrip = ctx.state.time + 1;
  st.nextBot = ctx.state.time + st.botEvery;
  st.sides = ctx.state.teams.map(freshSide);
  st.pads = freshPads(ctx);
  // (Nobody rides what is cleared: everyone is home again as the new match begins.)
  st.riders = [];
  // The last match's units and lanes go (they are the match's, not a round's: nothing else clears them).
  for (const e of [...ctx.world.all(UNIT), ...ctx.world.all(LANE)]) ctx.world.remove(e, "cleared");
  const def = BUILDINGS.get(HQ_DEF);
  const spots = st.sides.map((_, team) => hqSpot(ctx.map.data, spawnGroupOf(ctx.state, team)));
  st.sides.forEach((side, team) => {
    const at = spots[team];
    if (!at) return;
    const turn = Math.round(at.angle / ((Math.PI * 2) / def.turns));
    side.hq = spawnBuilding(ctx, def, snapSpot(def, turn, at.x, at.y), { id: -1, team }, 1).id;
    // Each lane runs on to the enemy's HQ: a lane's squads under Attack go all the way, not to its base's edge.
    const foe = spots.find((s, t) => s !== null && teamRelation(ctx.state, team, t) === REL.Enemy);
    lanePaths(ctx.map.data).forEach((_, index) => {
      const path = laneFrom(ctx.map.data, index, at);
      if (path.length >= 2) spawnLane(ctx, { team, index, path: foe ? [...path, { x: foe.x, y: foe.y }] : path });
    });
  });
}

/** A soldier joins (and each new match): its first money, and the bench — a commander has no body (bench.ts). */
export function joinBaseWar(ctx: SimContext, st: BaseWarState, s: Soldier): void {
  if (s.summon !== null) return;
  s.money = Math.min(st.maxMoney, st.startMoney);
  bench(ctx, s);
}

/** A soldier died: its killer's side is paid a soldier's bounty, and the killer counts it. */
export function soldierKilled(ctx: SimContext, st: BaseWarState, victim: Soldier, info: DamageInfo): void {
  if (!playing(st)) return;
  const killer = ctx.state.soldiers.find((o) => o.id === info.attackerId);
  if (killer && hostile(ctx.state, killer, victim)) payBounty(ctx, st, killer.team, st.soldierBounty);
}

/** A unit died (the units' death, the mode's `onUnitDeath`): its bounty to the side that killed it. */
export function unitKilled(ctx: SimContext, st: BaseWarState, d: { readonly unit: string; readonly team: number; readonly killerTeam: number }): void {
  if (playing(st) && d.killerTeam >= 0 && d.killerTeam !== d.team) payBounty(ctx, st, d.killerTeam, bountyOf(d.unit));
}

/** Who is ahead: nobody, while both HQs stand (the match ends at a wreck, never at a score). */
const SIDES: Standings = { lead: () => ({ leader: -1, score: 0, tied: true }), clear: clearScores };

/** One tick of base war (see the header). */
export function tickBaseWar(ctx: SimContext, st: BaseWarState): void {
  if (matchOver(st)) {
    if (ctx.state.time - st.endedAt < st.intermission) return;
    nextMatch(ctx, st, SIDES);
    raiseBases(ctx, st);
    for (const s of ctx.state.soldiers) joinBaseWar(ctx, st, s);
    return;
  }
  fillSides(ctx, st.sides.length);
  stepSites(ctx, st);
  stepRiders(ctx, st);
  stepDrip(ctx, st);
  stepPads(ctx, st);
  countLosses(ctx, st);
  stepShields(ctx, st);
  st.sides.forEach((side, team) => (side.units = unitCount(ctx, team)));
  stepBots(ctx, st);
  const fallen = st.sides.findIndex((side) => {
    const hq = side.hq >= 0 ? ctx.world.get(side.hq) : undefined;
    return side.hq >= 0 && (!hq || gone(hq));
  });
  if (fallen >= 0) endMatch(ctx, st, { leader: st.sides.length === 2 ? 1 - fallen : -1, score: 0, tied: st.sides.length !== 2 }, "hq");
  else if (st.timeLimit > 0 && ctx.state.time - st.startedAt >= st.timeLimit) endMatch(ctx, st, { leader: -1, score: 0, tied: true }, "time");
}

