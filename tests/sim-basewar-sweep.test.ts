/**
 * Base war on its own map, every building of its palette through every step a commander takes: placed by order on its
 * side's ground, risen over its build time, working once whole (a spawner's squads, a gun's mount), upgraded, and the
 * second age's airfield after the age is bought. Then whole matches: bot commanders on both sides, and a player who
 * gives every order by hand, for minutes of play, the sim whole throughout.
 */
import { describe, expect, test } from "bun:test";
import { OLD_TOWN } from "../src/maps/old-town";
import { BUILDINGS } from "../src/sim/content";
import { BUILDING } from "../src/sim/build/building";
import type { BuildingEntity } from "../src/sim/build/types";
import { onBase } from "../src/sim/basewar/map";
import { spawnerOf } from "../src/sim/basewar/orders";
import { BASEWAR_MODE } from "../src/sim/basewar/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { BASEWAR_BUILDS } from "../src/sim/teams/mode-basewar";
import { spawnGroupOf } from "../src/sim/teams/teams";
import { laneOf, spawnSquad, unitCount, unitsIn } from "../src/sim/units";
import { building, order, play, player, war } from "./basewar-fixtures";

const TOWN = parseMap(OLD_TOWN);

const town = (botsAi = false): Sim => new Sim(TOWN, { seed: 5, mode: BASEWAR_MODE, rules: { botsAi, spawnProtection: 0 } });

/** Soldier `s` orders `id` up on the first spot of its side's ground that takes it: the building's id, or what refused. */
function buildAnywhere(sim: Sim, s: Soldier, id: string, lane = 1): number | string {
  const map = sim.map.data;
  const group = spawnGroupOf(sim.state, s.team);
  const angle = s.team === 0 ? 0 : Math.PI;
  let last = "ground";
  for (let y = 4; y < map.h - 4; y += 3) {
    for (let x = 4; x < map.w - 4; x += 3) {
      if (!onBase(map, group, x, y)) continue;
      const before = new Set(sim.world.all(BUILDING).map((e) => e.id));
      last = order(sim, s, "build", id, x, y, angle, lane) ?? "";
      if (last === "") return sim.world.all(BUILDING).find((e) => !before.has(e.id))!.id;
      if (last === "money" || last === "age" || last === "tier") return last;
    }
  }
  return last;
}

describe("every building of base war's palette, on Old Town", () => {
  test("each tier-1 one is ordered up, rises by itself over its build time and works once whole", () => {
    for (const id of BASEWAR_BUILDS) {
      const def = BUILDINGS.get(id);
      const w = spawnerOf(def);
      if (w && (w.tier !== 1 || (w.age ?? 1) > 1)) continue;
      const sim = town();
      const s = player(sim, 0);
      player(sim, 1);
      s.money = 50000;
      const got = buildAnywhere(sim, s, id);
      expect({ id, got: typeof got }).toEqual({ id, got: "number" });
      const e = building(sim, got as number)!;
      expect({ id, site: e.progress < 1 }).toEqual({ id, site: true });
      play(sim, def.buildTime + 1);
      expect({ id, whole: e.progress }).toEqual({ id, whole: 1 });
      expect({ id, hp: Math.round(e.hp) }).toEqual({ id, hp: def.hp });
      if (w) {
        play(sim, w.every + 1);
        expect({ id, units: unitCount(sim, 0) > 0 }).toEqual({ id, units: true });
      } else {
        // A gun: its mounts are its own, ready.
        expect({ id, mounts: (e as BuildingEntity).mounts.length > 0 || def.works.length > 0 }).toEqual({ id, mounts: true });
      }
    }
  });

  test("the ages are bought, the second age's airfield goes up, and each branch of a barracks is an upgrade away", () => {
    const sim = town();
    const s = player(sim, 0);
    player(sim, 1);
    s.money = 50000;
    expect(buildAnywhere(sim, s, "airfield")).toBe("age");
    expect(order(sim, s, "age")).toBe("");
    expect(war(sim).sides[0]!.age).toBe(2);
    expect(order(sim, s, "age")).toBe("");
    expect(war(sim).sides[0]!.age).toBe(3);
    const air = buildAnywhere(sim, s, "airfield");
    expect(typeof air).toBe("number");
    const barracks = [buildAnywhere(sim, s, "barracks", 0), buildAnywhere(sim, s, "barracks", 2)] as number[];
    play(sim, 30);
    expect([Number(air), ...barracks].map((id) => building(sim, id)!.progress)).toEqual([1, 1, 1]);
    const branches = spawnerOf(BUILDINGS.get("barracks"))!.branches!;
    expect([order(sim, s, "upgrade", barracks[0]!, 0), order(sim, s, "upgrade", barracks[1]!, 1)]).toEqual(["", ""]);
    expect(barracks.map((id) => building(sim, id)!.def)).toEqual([...branches]);
    play(sim, 30);
    expect(unitCount(sim, 0)).toBeGreaterThan(0);
  });
});

describe("the ground between a base and its lanes", () => {
  test("a squad walks round a spawner standing between it and its lane, and a side's streams cross in its base", () => {
    const sim = town();
    const s = player(sim, 0);
    player(sim, 1);
    s.money = 50000;
    // A barracks square across the way from a squad to the bottom lane's start (30, 94).
    expect(order(sim, s, "build", "barracks", 30, 84, 0, 2)).toBe("");
    play(sim, 30);
    const south = spawnSquad(sim, { unit: "rifleman", team: 0, owner: -1, x: 30, y: 80, angle: Math.PI / 2, lane: 2, count: 6 });
    // Two streams, bound down the top and the middle lanes, head on through each other.
    spawnSquad(sim, { unit: "rifleman", team: 0, owner: -1, x: 30, y: 40, angle: 0, lane: 1, count: 40 });
    spawnSquad(sim, { unit: "rifleman", team: 0, owner: -1, x: 30, y: 78, angle: 0, lane: 0, count: 40 });
    play(sim, 25);
    const units = unitsIn(sim).filter((u) => u.team === 0);
    expect(units.filter((u) => u.squad === south).every((u) => u.y > 90)).toBe(true);
    expect(units.filter((u) => u.lane === laneOf(sim, 0, 0)!.id).every((u) => u.y < 35)).toBe(true);
    expect(units.filter((u) => u.lane === laneOf(sim, 0, 1)!.id).every((u) => u.x > 40)).toBe(true);
  });
});

describe("whole matches on Old Town", () => {
  test("two bot commanders: minutes of play, both sides build and send squads, the sim whole", () => {
    const sim = town(true);
    player(sim, 0, "a", true);
    player(sim, 1, "b", true);
    play(sim, 300);
    // When a side has saved for its next age is the match's luck (its units' dice): a few minutes more, at most.
    for (let t = 0; t < 5 && war(sim).sides.every((d) => d.age < 2); t++) play(sim, 30);
    const st = war(sim);
    // The pads beside the lanes change hands; the commanders buy ages.
    expect(st.pads.some((p) => p.team >= 0)).toBe(true);
    expect(st.sides.some((d) => d.age >= 2)).toBe(true);
    const built = [0, 1].map((t) => sim.world.all(BUILDING).filter((e) => e.team === t && e.def !== "basewar-hq").length);
    expect(built.every((n) => n > 0)).toBe(true);
    expect([unitCount(sim, 0) + unitCount(sim, 1)].every((n) => n > 0)).toBe(true);
    for (const e of sim.world.all(BUILDING)) expect({ def: e.def, x: Number.isFinite(e.x) && Number.isFinite(e.hp) }).toEqual({ def: e.def, x: true });
    expect(st.sides.every((d) => d.hq >= 0 || st.winner >= 0)).toBe(true);
  }, 120_000);

  test("a player giving every order by hand against a bot commander", () => {
    const sim = town(true);
    const s = player(sim, 0, "me");
    player(sim, 1, "bot", true);
    play(sim, 20);
    const first = buildAnywhere(sim, s, "barracks", 1);
    expect(typeof first).toBe("number");
    expect(order(sim, s, "stance", 1, "hold")).toBe("");
    expect(order(sim, s, "rally", 1, 60, 60)).toBe("");
    expect(order(sim, s, "lane", Number(first), 0)).toBe("");
    play(sim, 60);
    s.money += 5000;
    expect(typeof buildAnywhere(sim, s, "spotter-mortar")).toBe("number");
    expect(typeof buildAnywhere(sim, s, "sentry-turret")).toBe("number");
    play(sim, 120);
    const mine = sim.world.all(BUILDING).filter((e) => e.team === 0 && e.def !== "basewar-hq");
    expect(mine.length).toBeGreaterThanOrEqual(3);
    expect(mine.every((e) => e.progress === 1)).toBe(true);
  }, 120_000);
});
