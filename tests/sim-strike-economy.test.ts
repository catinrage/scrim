/**
 * Strike's economy (sim/strike/economy.ts; content/strike.ts; docs/plan M6.2): the start money, what a kill pays by
 * the class of what killed, what a round pays its winners and its losers — the loss ladder —, the cap, the half's new
 * start, and each team's total.
 */
import { describe, expect, test } from "bun:test";
import { BUYS } from "../src/sim/content";
import { STRIKE_ECONOMY } from "../src/sim/content/strike";
import type { SimEventMap } from "../src/sim/events";
import type { Sim } from "../src/sim/sim";
import { killClass, killPay, lossPay, winPay } from "../src/sim/strike/economy";
import { STRIKE_SIDE } from "../src/sim/strike/map";
import { objectiveBonus, objectiveEnds } from "../src/sim/strike/objective";
import { STRIKE_PHASE, STRIKE_PRACTICE_MODE, STRIKE_REASON } from "../src/sim/strike/types";
import { runTicks } from "./sim-fixtures";
import { goLive, kill, playRounds, QUICK, sides, strike, strikeSim, ticks, until, winRound } from "./strike-fixtures";

const money = (sim: Sim): number[] => sim.state.soldiers.map((s) => s.money);

/** What soldier `id` was told of its money since the last call. */
function told(sim: Sim): { of(id: number): Pick<SimEventMap["money"], "amount" | "why" | "item">[] } {
  const all: SimEventMap["money"][] = [];
  sim.events.on("money", (e) => void all.push(e));
  return { of: (id) => all.splice(0).filter((e) => e.soldierId === id).map(({ amount, why, item }) => ({ amount, why, item })) };
}

describe("what a kill pays", () => {
  test("by the class of what killed: the catalogue's, a blade's, a grenade's; an entry's own reward over its class's", () => {
    expect(STRIKE_ECONOMY.kill).toEqual({ "": 300, smg: 600, shotgun: 900, melee: 1500, grenade: 300 });
    const pays = (source: string): [string, number] => [killClass(source), killPay(source)];
    expect(pays("ak47")).toEqual(["rifle", 300]);
    expect(pays("glock-18")).toEqual(["pistol", 300]);
    expect(pays("mp9")).toEqual(["smg", 600]);
    expect(pays("nova")).toEqual(["shotgun", 900]);
    expect(pays("ssg08")).toEqual(["sniper", 300]);
    expect(pays("m249")).toEqual(["heavy", 300]);
    expect(pays("knife")).toEqual(["melee", 1500]);
    expect(pays("he")).toEqual(["grenade", 300]);
    expect(pays("molotov")).toEqual(["grenade", 300]);
    // The AWP, the CZ75 and the P90 pay their own.
    expect([killPay("awp"), killPay("cz75-auto"), killPay("p90")]).toEqual([100, 100, 300]);
    // What is not sold and is neither blade nor grenade — the sandbox's carbine, the world — pays the plain rate.
    expect([pays("carbine"), pays("world")]).toEqual([
      ["", 300],
      ["", 300],
    ]);
    // Every sub-machine gun but the P90 pays the class's, every shotgun too.
    for (const b of BUYS.all) {
      if (b.class === "smg" && b.id !== "p90") expect([b.id, killPay(b.id)]).toEqual([b.id, 600]);
      if (b.class === "shotgun") expect([b.id, killPay(b.id)]).toEqual([b.id, 900]);
    }
  });

  test("the killer of an enemy is paid at once, and told; a kill by nobody, or of a friend, pays nothing", () => {
    const sim = strikeSim();
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    const news = told(sim);
    goLive(sim);
    kill(sim, b0!, a0!, "mp9");
    expect([a0!.money, a0!.kills, news.of(a0!.id)]).toEqual([1400, 1, [{ amount: 600, why: "kill", item: "mp9" }]]);
    kill(sim, b1!, null, "world");
    kill(sim, a1!, a0!, "knife");
    expect([money(sim), a0!.kills]).toEqual([[1400, 800, 800, 800], 1]);
  });
});

describe("what a round pays", () => {
  test("the table: a round won by kills or the clock 3,250, by an objective 3,500; the ladder 1,400 to 3,400", () => {
    expect([winPay(STRIKE_REASON.Eliminated), winPay(STRIKE_REASON.Time), winPay("exploded"), winPay("defused")]).toEqual([3250, 3250, 3500, 3500]);
    expect([0, 1, 2, 3, 4, 5, 9].map(lossPay)).toEqual([1400, 1900, 2400, 2900, 3400, 3400, 3400]);
    expect(STRIKE_ECONOMY.lossStart).toBe(1);
  });

  test("the winners the win, the losers their ladder's rung — which climbs with each loss in a row and steps back one with a win", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 9 });
    const [[a], [b]] = sides(sim);
    const news = told(sim);
    // (No kill is credited to anyone: the pay below is the round's alone.)
    const lose = (team: number): void => {
      goLive(sim);
      kill(sim, team === 0 ? a! : b!);
      runTicks(sim, 1);
      until(sim, STRIKE_PHASE.Freeze);
    };
    lose(0);
    expect(news.of(a!.id)).toContainEqual({ amount: 1900, why: "lost", item: STRIKE_REASON.Eliminated });
    expect([money(sim), strike(sim).losses]).toEqual([[800 + 1900, 800 + 3250], [2, 0]]);
    lose(0);
    lose(0);
    lose(0);
    lose(0);
    // 1,900 then 2,400, 2,900, 3,400 and 3,400 again: the ladder's top.
    expect(a!.money).toBe(800 + 1900 + 2400 + 2900 + 3400 + 3400);
    expect(strike(sim).losses).toEqual([4, 0]);
    // The winners: 3,250 a round, held at the cap.
    expect(b!.money).toBe(16000);
    // A win steps the loser's ladder back one rung: the next loss pays the rung below the top.
    a!.money = 1000;
    lose(1);
    expect([a!.money, strike(sim).losses]).toEqual([1000 + 3250, [3, 1]]);
    lose(0);
    expect([a!.money, strike(sim).losses]).toEqual([1000 + 3250 + 2900, [4, 0]]);
  });

  test("the clock: the defenders the win's pay; an attacker who lived it out gets nothing, one who died the ladder's", () => {
    const sim = strikeSim({ ...QUICK, roundTime: 2 });
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    goLive(sim);
    kill(sim, a1!);
    until(sim, STRIKE_PHASE.Over);
    expect(strike(sim).reason).toBe(STRIKE_REASON.Time);
    expect([a0!.money, a1!.money, b0!.money, b1!.money]).toEqual([800, 800 + 1900, 800 + 3250, 800 + 3250]);
  });

  test("an objective's reason pays the objective's rate", () => {
    const sim = strikeSim();
    const [[a], [b]] = sides(sim);
    goLive(sim);
    objectiveEnds(sim, STRIKE_SIDE.Attackers, "exploded", a!.id);
    expect([a!.money, b!.money]).toEqual([800 + 3500, 800 + 1900]);
  });

  test("an objective's own bonus is paid by its name from the same table, to whoever it names — also after the round it ended", () => {
    // (The bomb's rows — "planted", "defused" — are tested with the bomb: a test's own stands in here, and is taken out again.)
    const table = STRIKE_ECONOMY.bonus as Record<string, number>;
    table["test-planted"] = 300;
    try {
      const sim = strikeSim();
      const [[a], [b]] = sides(sim);
      const news = told(sim);
      goLive(sim);
      news.of(a!.id);
      expect(objectiveBonus(sim, a!.id, "test-planted")).toBe(300);
      expect([a!.money, news.of(a!.id)]).toEqual([1100, [{ amount: 300, why: "test-planted", item: "" }]]);
      // A name the table does not have, a soldier that is not there: nothing.
      expect([objectiveBonus(sim, a!.id, "test-no-such"), objectiveBonus(sim, 99, "test-planted"), a!.money]).toEqual([0, 0, 1100]);
      // The round over (the objective ended it): its bonus is still paid — and held to the cap.
      objectiveEnds(sim, STRIKE_SIDE.Defenders, "defused", b!.id);
      expect(strike(sim).phase).toBe(STRIKE_PHASE.Over);
      expect(objectiveBonus(sim, b!.id, "test-planted")).toBe(300);
      expect(b!.money).toBe(800 + 3500 + 300);
      b!.money = 15900;
      expect([objectiveBonus(sim, b!.id, "test-planted"), b!.money]).toEqual([100, 16000]);
    } finally {
      delete table["test-planted"];
    }
    expect(STRIKE_ECONOMY.bonus).toEqual({ planted: 300, defused: 300 });
  });

  test("nobody holds more than the cap", () => {
    const sim = strikeSim();
    const [[a], [b]] = sides(sim);
    goLive(sim);
    a!.money = 15900;
    kill(sim, b!, a!, "knife");
    expect(a!.money).toBe(16000);
    runTicks(sim, 1);
    expect(a!.money).toBe(16000);
  });
});

describe("the half, and each team's total", () => {
  test("after the swap money and the loss ladder start again", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 3 });
    const [[a], [b]] = sides(sim);
    const news = told(sim);
    playRounds(sim, 2, () => 0);
    expect(strike(sim)).toMatchObject({ half: 2, losses: [1, 1] });
    expect(money(sim)).toEqual([800, 800]);
    expect(news.of(a!.id).at(-1)).toEqual({ amount: 800 - (800 + 3250 + 3250 + 300 + 300), why: "start", item: "" });
    expect(b!.bought).toEqual([]);
  });

  test("each team's money, all told, is in the state as each tick ends", () => {
    const sim = strikeSim();
    const [[a0], [b0, b1]] = [sides(sim, 2)[0], sides(sim, 0)[1].concat(sim.state.soldiers.filter((s) => s.team === 1))];
    runTicks(sim, 1);
    expect(strike(sim).funds).toEqual([1600, 1600]);
    goLive(sim);
    kill(sim, b0!, a0!, "nova");
    runTicks(sim, 1);
    expect(strike(sim).funds).toEqual([2500, 1600]);
    expect(b1!.money).toBe(800);
  });

  test("practice: everyone holds the cap from the start", () => {
    const sim = strikeSim({}, { mode: STRIKE_PRACTICE_MODE });
    const [[a]] = sides(sim);
    expect([a!.money, strike(sim).freeMoney]).toEqual([16000, 1]);
    runTicks(sim, ticks(1));
    expect(a!.money).toBe(16000);
  });
});
