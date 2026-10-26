/**
 * Base war (sim/basewar/, sim/teams/mode-basewar.ts): the HQs and lanes a match begins with; the money — a first
 * purse, the drip, the bounties —; the orders — a building bought and rising by itself, refused for its ground, its
 * money, its tier or its age; an upgrade, an age —; the spawners and the cap; the pads; the shield; the HQ's fall and
 * the next match; and the level 1 bot commander.
 */
import { describe, expect, test } from "bun:test";
import { AGE_COSTS, BASEWAR_OPTIONS } from "../src/sim/content/basewar";
import { BUILDINGS, UNITS } from "../src/sim/content";
import { BUILDING } from "../src/sim/build/building";
import { MATCH } from "../src/sim/teams/match";
import { unitDiedFor } from "../src/sim/teams/modes";
import { laneOf, unitCount, unitsIn } from "../src/sim/units";
import { baseWarSim, building, order, play, player, stand, strike, war } from "./basewar-fixtures";
import { of } from "./sim-fixtures";
import { OLD_TOWN } from "../src/maps/old-town";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { BASEWAR_MODE } from "../src/sim/basewar/types";

const OLD_TOWN_PARSED = parseMap(OLD_TOWN);

const O = BASEWAR_OPTIONS;
const price = (id: string) => BUILDINGS.get(id).price;

describe("a match begins", () => {
  test("an HQ a side on its spot, its shield up; each side's lane laid from its own base; a first purse each", () => {
    const sim = baseWarSim();
    const st = war(sim);
    const [a, b] = [player(sim, 0), player(sim, 1)];
    expect(st.sides.map((s) => [building(sim, s.hq)?.def, s.shield, s.age, s.ageCost])).toEqual([
      ["basewar-hq", true, 1, AGE_COSTS[0]],
      ["basewar-hq", true, 1, AGE_COSTS[0]],
    ]);
    expect(building(sim, st.sides[0]!.hq)!.x).toBeLessThan(20);
    expect(building(sim, st.sides[1]!.hq)!.x).toBeGreaterThan(60);
    const lanes = [laneOf(sim, 0, 0)!, laneOf(sim, 1, 0)!];
    expect(lanes[0]!.path[0]).toBe(12);
    expect(lanes[1]!.path[0]).toBe(68);
    expect([a.money, b.money]).toEqual([O.startMoney, O.startMoney]);
    expect(st.pads).toHaveLength(1);
    expect(st.phase).toBe(MATCH.Play);
  });
});

describe("money", () => {
  test("the drip: each second, each player its side's rate", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 10);
    expect(a.money).toBe(O.startMoney + 10 * O.drip);
  });

  test("a unit's bounty is split among the killing side's players; a soldier's too; nothing for its own side", () => {
    const sim = baseWarSim();
    const [a1, a2, b] = [player(sim, 0, "a1"), player(sim, 0, "a2"), player(sim, 1)];
    const bounty = 2 * Math.round(UNITS.get("rifleman").bounty / 2);
    unitDiedFor(sim, { unit: "rifleman", team: 1, killerTeam: 0, killerOwner: a1.id });
    expect([a1.money, a2.money, b.money]).toEqual([O.startMoney + bounty / 2, O.startMoney + bounty / 2, O.startMoney]);
    unitDiedFor(sim, { unit: "rifleman", team: 1, killerTeam: 1, killerOwner: b.id });
    expect(b.money).toBe(O.startMoney);
  });
});

describe("orders", () => {
  test("a building on its side's ground: paid for, rising by itself over its build time, then whole", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    expect(order(sim, a, "build", "barracks", 18, 10, 0)).toBe("");
    expect(a.money).toBe(O.startMoney - price("barracks"));
    const b = sim.world.all(BUILDING).find((e) => e.def === "barracks")!;
    expect(b.progress).toBeLessThan(1);
    play(sim, BUILDINGS.get("barracks").buildTime + 0.1);
    expect(b.progress).toBe(1);
    expect(b.hp).toBeCloseTo(BUILDINGS.get("barracks").hp, 3);
  });

  test("refused: off its ground, with too little money, a tier 2 straight off, what needs an age it has not, an order nobody knows", () => {
    const sim = baseWarSim({ startMoney: 300 });
    const a = player(sim, 0);
    expect(order(sim, a, "build", "barracks", 62, 10, 0)).toBe("ground");
    expect(order(sim, a, "build", "motor-pool", 18, 10, 0)).toBe("money");
    expect(order(sim, a, "build", "barracks-assault", 18, 10, 0)).toBe("tier");
    a.money = 5000;
    expect(order(sim, a, "build", "airfield", 18, 10, 0)).toBe("age");
    expect(order(sim, a, "build", "basewar-hq", 18, 10, 0)).toBe("off");
    expect(order(sim, a, "dance")).toBe("order");
    expect(sim.world.all(BUILDING).filter((e) => e.team === 0)).toHaveLength(1);
  });

  test("an age: chipped in for, then reached — the drip rises, and the Airfield and tier 2 open", () => {
    const sim = baseWarSim();
    const [a1, a2] = [player(sim, 0, "a1"), player(sim, 0, "a2")];
    a1.money = 1000;
    a2.money = 5000;
    expect(order(sim, a1, "age")).toBe("");
    expect([a1.money, war(sim).sides[0]!.toward]).toEqual([0, 1000]);
    expect(order(sim, a2, "age")).toBe("");
    expect(war(sim).sides[0]!.age).toBe(2);
    expect(a2.money).toBe(5000 - (AGE_COSTS[0]! - 1000));
    expect(order(sim, a2, "build", "airfield", 18, 6, 0)).toBe("");
    const before = a1.money;
    play(sim, 1);
    expect(a1.money - before).toBe(O.drip + O.dripPerAge);
  });

  test("an upgrade: a whole spawner a tier up in place, its lane and its hurt kept, once its side has the age", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    a.money = 10000;
    order(sim, a, "build", "barracks", 18, 10, 0);
    const b = sim.world.all(BUILDING).find((e) => e.def === "barracks")!;
    expect(order(sim, a, "upgrade", b.id, 0)).toBe("args");
    play(sim, BUILDINGS.get("barracks").buildTime + 0.1);
    expect(order(sim, a, "upgrade", b.id, 0)).toBe("age");
    order(sim, a, "age");
    const money = a.money;
    b.hp = BUILDINGS.get("barracks").hp / 2;
    expect(order(sim, a, "upgrade", b.id, 1)).toBe("");
    expect([b.def, a.money, b.hp]).toEqual(["barracks-marksmen", money - price("barracks-marksmen"), BUILDINGS.get("barracks-marksmen").hp / 2]);
  });

  test("a rally point and a stance set on its own side's lane", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    expect(order(sim, a, "rally", 0, 40, 18)).toBe("");
    expect(laneOf(sim, 0, 0)!.rally).toBeCloseTo(0.5, 2);
    expect(order(sim, a, "stance", 0, "hold")).toBe("");
    expect(laneOf(sim, 0, 0)!.stance).toBe("hold");
    expect(order(sim, a, "stance", 0, "dance")).toBe("args");
    expect(laneOf(sim, 1, 0)!.stance).toBe("attack");
  });
});

describe("spawners and the cap", () => {
  test("a whole Barracks sends a squad down its lane each time its clock runs out; at the cap its side's spawners wait", () => {
    const sim = baseWarSim({ cap: 5 });
    const a = player(sim, 0);
    order(sim, a, "build", "barracks", 18, 10, 0);
    const every = (BUILDINGS.get("barracks").works[0] as { every: number }).every;
    play(sim, BUILDINGS.get("barracks").buildTime + every + 0.1);
    const squad = UNITS.get("rifleman").squad;
    expect(unitCount(sim, 0)).toBe(Math.min(5, squad));
    expect(unitsIn(sim).every((u) => u.team === 0 && u.owner === a.id)).toBe(true);
    play(sim, 2 * every);
    expect(unitCount(sim, 0)).toBe(5);
    expect(war(sim).sides[0]!.units).toBe(5);
  });
});

describe("the pads and the shield", () => {
  test("a pad is taken by standing on it alone; the HQ's shield turns every blow until its side holds no pad and has lost three buildings", () => {
    const sim = baseWarSim({ shieldLosses: 1 });
    const [a, b] = [player(sim, 0), player(sim, 1)];
    const st = war(sim);
    const hq = st.sides[1]!.hq;
    expect(strike(sim, hq, 500, a.id)).toBe(0);
    // Team 1 takes the pad: its soldier stands on it alone.
    stand(sim, b, 40, 15);
    const log = play(sim, O.padTime + 0.1);
    expect(of(log, "basewar").filter((e) => e.what === "pad").map((e) => e.team)).toEqual([1]);
    expect(st.sides[1]!.pads).toBe(1);
    // A building of team 1's wrecked: one lost; the pad still holds the shield up.
    b.money = 5000;
    expect(order(sim, b, "build", "barracks", 62, 10, Math.PI)).toBe("");
    play(sim, BUILDINGS.get("barracks").buildTime + 0.1);
    strike(sim, sim.world.all(BUILDING).find((e) => e.def === "barracks")!.id, 1e6, a.id);
    play(sim, 0.1);
    expect([st.sides[1]!.lost, st.sides[1]!.shield]).toEqual([1, true]);
    // Team 0 takes the pad back: team 1's shield drops, and a blow lands.
    b.x = 70;
    b.y = 5;
    stand(sim, a, 40, 15);
    const down = play(sim, O.padTime + 0.1);
    expect(of(down, "basewar").map((e) => e.what)).toEqual(["pad", "shield-down"]);
    expect(st.sides[1]!.shield).toBe(false);
    expect(strike(sim, hq, 500, a.id)).toBeGreaterThan(0);
  });

  test("the HQ wrecked: its side has lost, the match is over; after the intermission a fresh match, its bases up again", () => {
    const sim = baseWarSim({ shieldLosses: 0, intermission: 2 });
    const [a] = [player(sim, 0), player(sim, 1)];
    a.money = 9000;
    play(sim, 0.1);
    const hq = war(sim).sides[1]!.hq;
    strike(sim, hq, 1e9, a.id);
    const log = play(sim, 0.1);
    expect(of(log, "mode").map((e) => [e.what, e.winner])).toEqual([["end", 0]]);
    expect(war(sim).phase).toBe(MATCH.Over);
    play(sim, 2.1);
    const st = war(sim);
    expect(st.phase).toBe(MATCH.Play);
    expect(building(sim, st.sides[1]!.hq)?.def).toBe("basewar-hq");
    expect(a.money).toBe(O.startMoney);
    expect(sim.world.all(BUILDING).length).toBe(2);
  });
});

describe("the level 1 bot commander", () => {
  test("a bot player spends its money on spawners of its side's ground, by the same orders", () => {
    const sim = baseWarSim();
    player(sim, 1, "bot", true);
    const log = play(sim, 30);
    const built = sim.world.all(BUILDING).filter((e) => e.team === 1 && e.def !== "basewar-hq");
    expect(built.length).toBeGreaterThan(0);
    expect(built.every((e) => e.x > 55)).toBe(true);
    expect(of(log, "basewar").some((e) => e.what === "built" && e.team === 1)).toBe(true);
  });
});

describe("on Old Town", () => {
  test("its own map: an HQ in each walled base, three lanes a side, nine pads, and the bots' squads on the lanes", () => {
    const sim = new Sim(OLD_TOWN_PARSED, { seed: 11, mode: BASEWAR_MODE, rules: { spawnProtection: 0 } });
    const st = war(sim);
    for (let i = 0; i < 2; i++) player(sim, i, `bot${i}`, true);
    expect(st.sides.map((s) => building(sim, s.hq)!.x < 104)).toEqual([true, false]);
    expect([0, 1, 2].map((i) => [laneOf(sim, 0, i) !== undefined, laneOf(sim, 1, i) !== undefined])).toEqual([[true, true], [true, true], [true, true]]);
    expect(st.pads).toHaveLength(9);
    play(sim, 60);
    expect([unitCount(sim, 0) > 0, unitCount(sim, 1) > 0]).toEqual([true, true]);
  });
});
