/**
 * Strike's bots play the bomb (docs/plan M6.6; sim/strike/bot-*.ts) on Dust Strike, through the commands a player
 * sends: a carrier takes it to a site and plants it; a dead carrier's bomb is fetched by a mate and planted; the
 * defenders retake a planted bomb and defuse it; a defender who could not finish a defuse before the blast never
 * starts one, and runs out of it instead. (A human soldier given no command stands where it is: the side kept alive,
 * and out of the way.)
 */
import { describe, expect, test } from "bun:test";
import { DUST_STRIKE, STRIKE_SPOTS } from "../src/maps/dust-strike";
import { parseMap } from "../src/sim/map-parser";
import { siteAt } from "../src/sim/strike/map";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { mapPlan } from "../src/sim/strike/bot-spots";
import { STRIKE_BRAIN_ID } from "../src/sim/strike/bot-types";
import { brainOf } from "../src/sim/brains";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";
import { runTicks, type Logged } from "./sim-fixtures";
import { bombOf, carrierOf, FUSE, plant, stand } from "./strike-bomb-fixtures";
import { goLive, kill, strike } from "./strike-fixtures";

const MAP = parseMap(DUST_STRIKE);

/** A match of Strike on Dust Strike: `att` attacking bots and `def` defending ones, a human on a side that has none (standing by), live. */
function match(att: number, def: number, seed: number, botsAi = true) {
  const sim = new Sim(MAP, { seed, mode: STRIKE_MODE, modeOptions: { freezeTime: 1, overTime: 2 }, rules: { botsAi } });
  const attackers: Soldier[] = [];
  const defenders: Soldier[] = [];
  for (let i = 0; i < Math.max(1, att); i++) attackers.push(sim.addSoldier({ name: `raider${i}`, team: 0, isBot: att > 0 }));
  for (let i = 0; i < Math.max(1, def); i++) defenders.push(sim.addSoldier({ name: `task${i}`, team: 1, isBot: def > 0 }));
  goLive(sim);
  return { sim, attackers, defenders };
}

/** Step until `until` says so or `seconds` pass: the events on the way. */
function play(sim: Sim, seconds: number, until: (log: readonly Logged[]) => boolean): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT) && !until(log); i++) log.push(...runTicks(sim, 1));
  return log;
}

const bombEvents = (log: readonly Logged[], what: string) => log.filter((e): e is Logged & { type: "bomb" } => e.type === "bomb" && e.what === what);
const roundOver = (sim: Sim) => (): boolean => strike(sim).phase !== STRIKE_PHASE.Live;

describe("Strike's bots and the bomb on Dust Strike", () => {
  test("the bots think with the strike brain", () => {
    const { sim, attackers } = match(2, 0, 3);
    expect(brainOf(sim, attackers[0]!).id).toBe(STRIKE_BRAIN_ID);
  });

  test("the map is read for them: both sites with ways in, a watch on each, plant spots inside, the free defender's post between", () => {
    const plan = mapPlan(new Sim(MAP, { mode: STRIKE_MODE }).map);
    expect(plan.sites.map((p) => p.region.name)).toEqual(["A", "B"]);
    for (const p of plan.sites) {
      expect(p.ways.length).toBeGreaterThanOrEqual(3);
      for (const side of p.holds) expect(side.spots.every((w) => w.length > 0)).toBe(true);
      expect(p.plants.every((q) => siteAt(MAP, q.x, q.y) === p.region)).toBe(true);
    }
    expect(plan.mid).not.toBeNull();
  });

  test("a carrier takes the bomb to a site and plants it there, with Fire held", () => {
    const { sim } = match(2, 0, 11);
    const carrier = carrierOf(sim);
    const log = play(sim, 60, (l) => bombEvents(l, "planted").length > 0);
    const [planted] = bombEvents(log, "planted");
    expect(planted?.by).toBe(carrier.id);
    const bomb = bombOf(sim);
    expect(siteAt(MAP, bomb.x, bomb.y)?.name).toBe(bomb.site);
  });

  test("the carrier killed on the way, the nearest mate fetches the bomb and plants it", () => {
    const { sim } = match(2, 0, 12);
    const carrier = carrierOf(sim);
    runTicks(sim, Math.round(4 / TICK_DT));
    kill(sim, carrier);
    const log = play(sim, 60, (l) => bombEvents(l, "planted").length > 0);
    const mate = sim.state.soldiers.find((s) => s.team === 0 && s.id !== carrier.id)!;
    expect(bombEvents(log, "taken").map((e) => e.by)).toEqual([mate.id]);
    expect(bombEvents(log, "planted").map((e) => e.by)).toEqual([mate.id]);
  });

  test("the bomb planted and its planter dead, the defenders retake the site and one defuses it", () => {
    const { sim, attackers, defenders } = match(0, 2, 13, false);
    const [planter] = attackers;
    stand(sim, planter!, STRIKE_SPOTS.siteA.x, STRIKE_SPOTS.siteA.y);
    plant(sim, planter!);
    expect(bombOf(sim).state).toBe("planted");
    kill(sim, planter!);
    sim.state.rules.botsAi = true;
    const log = play(sim, FUSE + 1, roundOver(sim));
    expect(strike(sim).reason).toBe("defused");
    expect(defenders.map((s) => s.id)).toContain(bombEvents(log, "defused")[0]?.by ?? -1);
  });

  test("a defender who could not finish before the blast never starts a defuse: it runs out of the blast", () => {
    const { sim, attackers, defenders } = match(0, 1, 14, false);
    const [planter] = attackers;
    const [defender] = defenders;
    stand(sim, planter!, STRIKE_SPOTS.siteA.x, STRIKE_SPOTS.siteA.y);
    plant(sim, planter!);
    kill(sim, planter!);
    const bomb = bombOf(sim);
    // Eight seconds left of the fuse — a bare-handed defuse takes ten —, the defender is put by the bomb and let think.
    runTicks(sim, Math.round((bomb.until - sim.state.time - 8) / TICK_DT));
    stand(sim, defender!, bomb.x - 1.5, bomb.y);
    sim.state.rules.botsAi = true;
    const log = play(sim, 10, roundOver(sim));
    expect(log.filter((e) => e.type === "busy" && e.soldierId === defender!.id && e.what === "defuse-bomb")).toEqual([]);
    expect(strike(sim).reason).toBe("exploded");
    expect(defender!.alive).toBe(true);
  });
});
