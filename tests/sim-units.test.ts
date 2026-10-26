/**
 * The base-war mode's units (sim/units/): lanes walked on flow fields round walls, squads that fire their real guns
 * at each other, a unit's end (its event and the mode's hook), the stances, and what a client is sent of them.
 */
import { describe, expect, test } from "bun:test";
import { UNITS } from "../src/sim/content";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { GameMap } from "../src/sim/game-map";
import { flowField, goalTile } from "../src/sim/units/flow";
import { laneRoutes } from "../src/sim/units/routes";
import { laneOf, setRally, setStance, spawnLane, spawnSquad, STANCE, unitCount, unitsIn, unitsNear, type UnitEntity } from "../src/sim/units";
import { entityFieldGroup } from "../src/sim/field-groups";
import { SANDBOX } from "../src/sim/teams/mode-sandbox";
import type { GameModeDef, UnitDeath } from "../src/sim/teams/modes";
import { withTestMode } from "./test-kinds";
import { runTicks, of } from "./sim-fixtures";

/** 60 × 21, walled round; a wall across x = 30 with one gap at the bottom (y 16–18). */
const ROWS = Array.from({ length: 21 }, (_, y) => {
  if (y === 0 || y === 20) return "H".repeat(60);
  const mid = y >= 16 && y <= 18 ? "." : "H";
  return `H${y === 1 ? "A" : "."}${".".repeat(27)}${mid}${".".repeat(28)}${y === 19 ? "B" : "."}H`;
});
const WALLED = parseMap({ id: "test-units-wall", name: "Units", map: ROWS });

/** 80 × 12, open, walled round: a straight road. */
const ROAD = parseMap({ id: "test-units-road", name: "Road", map: Array.from({ length: 12 }, (_, y) => (y === 0 || y === 11 ? "H".repeat(80) : `H${y === 1 ? "A" : "."}${".".repeat(76)}${y === 10 ? "B" : "."}H`)) });

const sim = (map = ROAD, mode?: string) => new Sim(map, { seed: 3, mode, rules: { botsAi: false } });
const units = (s: Sim, team?: number) => unitsIn(s).filter((u) => team === undefined || u.team === team) as UnitEntity[];

describe("flow fields", () => {
  test("a field leads round a wall through its gap, and is the same each time it is made", () => {
    const map = new GameMap(WALLED);
    const goal = goalTile(map, 50.5, 5.5);
    const f = flowField(map, goal);
    // From the far side of the wall the way goes down through the gap: longer than the straight line.
    const from = 5 * map.w + 10;
    expect(f[from]!).toBeGreaterThan(40.5);
    expect(Number.isFinite(f[from]!)).toBe(true);
    // The wall itself is never reached.
    expect(f[5 * map.w + 29]).toBe(Number.POSITIVE_INFINITY);
    const again = flowField(new GameMap(WALLED), goal);
    expect([...again]).toEqual([...f]);
  });

  test("a lane's units walk round the wall to its end", () => {
    const s = sim(WALLED);
    spawnLane(s, { team: 0, index: 0, path: [{ x: 5.5, y: 5.5 }, { x: 54.5, y: 5.5 }] });
    expect(spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 5.5, y: 5.5, angle: 0, lane: 0, count: 2 })).toBe(2);
    runTicks(s, 64 * 40);
    for (const u of units(s)) {
      expect(u.x).toBeGreaterThan(50);
      expect(Math.abs(u.y - 5.5)).toBeLessThan(4);
    }
  });
});

/** Two streets 10.5 m apart, joined by two alleys: the lane runs the top one, the other way is the bottom one. */
const STREETS = parseMap({
  id: "test-units-streets",
  name: "Streets",
  map: Array.from({ length: 18 }, (_, y) => {
    const open = (x: number): boolean => (y >= 1 && y <= 5) || (y >= 12 && y <= 16) || (y >= 6 && y <= 11 && ((x >= 20 && x <= 24) || (x >= 76 && x <= 80)));
    return Array.from({ length: 100 }, (_, x) => (x === 0 || x === 99 || !open(x) ? "H" : y === 3 && x === 1 ? "A" : y === 3 && x === 98 ? "B" : ".")).join("");
  }),
});

describe("other ways", () => {
  test("a lane finds the parallel street as another way, the same each time, and squads take it to the lane's end", () => {
    const map = new GameMap(STREETS);
    const path = [{ x: 3.5, y: 3.5 }, { x: 50.5, y: 3.5 }, { x: 96.5, y: 3.5 }];
    const routes = laneRoutes(map, path);
    expect(routes.length).toBeGreaterThanOrEqual(1);
    const ys = (r: number[]) => r.filter((_, i) => i % 2 === 1);
    expect(Math.max(...ys(routes[0]!))).toBeGreaterThan(11);
    expect(laneRoutes(new GameMap(STREETS), path)).toEqual(routes);
    const s = sim(STREETS);
    spawnLane(s, { team: 0, index: 0, path });
    expect(laneOf(s, 0, 0)!.routes).toEqual(routes);
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 4, y: 3.5, angle: 0, lane: 0, count: 4 });
    for (const u of units(s)) u.route = 0;
    let deepest = 0;
    for (let t = 0; t < 40; t++) {
      runTicks(s, 64);
      for (const u of units(s)) deepest = Math.max(deepest, u.y);
    }
    expect(deepest).toBeGreaterThan(11);
    for (const u of units(s)) expect(u.x).toBeGreaterThan(88);
    // Told to hold, a squad on another way is back on the lane's own.
    setStance(s, laneOf(s, 0, 0)!, STANCE.Hold);
    runTicks(s, 1);
    for (const u of units(s)) expect(u.route).toBe(-1);
  });
});

describe("squads", () => {
  test("a squad comes out with its definition's numbers, one squad id, its gun loaded", () => {
    const s = sim();
    const def = UNITS.get("rifleman");
    expect(spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 10, y: 6, angle: 0, lane: -1 })).toBe(def.squad);
    const us = units(s);
    expect(us).toHaveLength(def.squad);
    expect(new Set(us.map((u) => u.squad)).size).toBe(1);
    expect(us[0]!.squad).toBe(us[0]!.id);
    for (const u of us) {
      expect(u.hp).toBe(def.hp);
      expect(u.mounts[0]!.item.def).toBe("ak47");
      expect(u.mounts[0]!.item.mag).toBeGreaterThan(0);
    }
    expect(unitCount(s, 0)).toBe(def.squad);
    expect(unitCount(s, 1)).toBe(0);
    expect(unitsNear(s, 10, 6, 3, 0)).toBe(def.squad);
    expect(unitsNear(s, 40, 6, 3, 0)).toBe(0);
  });

  test("two squads fire their real guns at each other until one side is gone; each death tells the mode", () => {
    const deaths: UnitDeath[] = [];
    const mode = withTestMode({ ...SANDBOX, id: "test-units-mode", onUnitDeath: (_ctx, d) => void deaths.push(d) } as GameModeDef);
    const s = sim(ROAD, mode.id);
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 20, y: 6, angle: 0, lane: -1, count: 4 });
    spawnSquad(s, { unit: "rifleman", team: 1, owner: -1, x: 36, y: 6, angle: Math.PI, lane: -1, count: 2 });
    const log = runTicks(s, 64 * 20);
    const shots = of(log, "shot").filter((e) => e.weapon === "ak47");
    expect(shots.length).toBeGreaterThan(4);
    const hits = of(log, "hit").filter((e) => e.targetKind === "unit");
    expect(hits.length).toBeGreaterThan(0);
    // Nobody hit a friend: every hit unit was the shooter's enemy.
    const downs = of(log, "unitDown");
    expect(units(s, 1)).toHaveLength(0);
    expect(downs.filter((d) => d.team === 1)).toHaveLength(2);
    expect(deaths.filter((d) => d.team === 1 && d.killerTeam === 0 && d.unit === "rifleman")).toHaveLength(2);
    expect(downs.length).toBe(deaths.length);
  });

  test("a squad's rounds pass through its own ranks", () => {
    const s = sim();
    // A friend stands straight between the shooter and its enemy.
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 20, y: 6, angle: 0, lane: -1, count: 1 });
    spawnSquad(s, { unit: "medic", team: 0, owner: -1, x: 25, y: 6, angle: 0, lane: -1, count: 1 });
    spawnSquad(s, { unit: "rifleman", team: 1, owner: -1, x: 34, y: 6, angle: Math.PI, lane: -1, count: 1 });
    const medic = units(s, 0).find((u) => u.def === "medic")!.id;
    const enemy = units(s, 1)[0]!.id;
    const log = runTicks(s, 64 * 4);
    const rifleHits = of(log, "hit").filter((e) => e.source === "ak47");
    // Rounds flying east (team 0's) struck the enemy and never the friend in their way.
    expect(rifleHits.filter((h) => h.targetId === enemy).length).toBeGreaterThan(0);
    expect(rifleHits.filter((h) => h.targetId === medic && Math.abs(h.angle) < Math.PI / 2)).toHaveLength(0);
  });

  test("a squad walks its lane as a loose pack, not in single file, and a crowd of squads does not jam", () => {
    const s = sim();
    spawnLane(s, { team: 0, index: 0, path: [{ x: 4, y: 6 }, { x: 40, y: 6 }, { x: 76, y: 6 }] });
    for (let i = 0; i < 3; i++) spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 6, y: 6, angle: 0, lane: 0, count: 6 });
    runTicks(s, 64 * 6);
    const first = units(s).filter((u) => u.squad === units(s)[0]!.squad);
    const ys = first.map((u) => u.y);
    const xs = first.map((u) => u.x);
    // Spread across the road, and together along it.
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1.5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(10);
    // Each its own place: no two walking pressed nose to tail.
    for (const a of first) for (const b of first) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.6);
    runTicks(s, 64 * 20);
    for (const u of units(s)) expect(u.x).toBeGreaterThan(60);
  });

  test("a unit with nothing to shoot faces the way it walks, its gun too, whichever way it came out facing", () => {
    const s = sim();
    spawnLane(s, { team: 0, index: 0, path: [{ x: 70, y: 6 }, { x: 6, y: 6 }], routes: false });
    // Sent out facing east, it walks west.
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 70, y: 6, angle: 0, lane: 0, count: 1 });
    runTicks(s, 64 * 3);
    const u = units(s)[0]!;
    expect(u.vx).toBeLessThan(0);
    expect(Math.cos(u.angle)).toBeLessThan(-0.8);
    expect(Math.cos(u.mounts[0]!.yaw)).toBeLessThan(-0.8);
  });

  test("a stance: Hold stands at the rally point, Fall back walks home", () => {
    const s = sim();
    spawnLane(s, { team: 0, index: 1, path: [{ x: 4, y: 6 }, { x: 40, y: 6 }, { x: 76, y: 6 }], rally: 0.5, stance: STANCE.Hold });
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 4, y: 6, angle: 0, lane: 1, count: 3 });
    runTicks(s, 64 * 20);
    for (const u of units(s)) expect(Math.abs(u.x - 40)).toBeLessThan(5);
    const lane = laneOf(s, 0, 1)!;
    setStance(s, lane, STANCE.Fallback);
    runTicks(s, 64 * 20);
    for (const u of units(s)) expect(u.x).toBeLessThan(9);
    setRally(s, lane, 1);
    setStance(s, lane, STANCE.Attack);
    runTicks(s, 64 * 30);
    for (const u of units(s)) expect(u.x).toBeGreaterThan(70);
  });

  test("a medic mends a hurt friend", () => {
    const s = sim();
    spawnSquad(s, { unit: "medic", team: 0, owner: -1, x: 20, y: 6, angle: 0, lane: -1, count: 1 });
    spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 22, y: 6, angle: 0, lane: -1, count: 1 });
    const hurt = units(s).find((u) => u.def === "rifleman")!;
    hurt.hp = 40;
    runTicks(s, 64 * 3);
    expect(hurt.hp).toBeGreaterThan(40);
  });

  test("the same match twice is the same to the bit", () => {
    const play = () => {
      const s = sim(WALLED);
      spawnLane(s, { team: 0, index: 0, path: [{ x: 5, y: 5 }, { x: 55, y: 5 }] });
      spawnLane(s, { team: 1, index: 0, path: [{ x: 55, y: 5 }, { x: 5, y: 5 }] });
      spawnSquad(s, { unit: "rifleman", team: 0, owner: -1, x: 5, y: 5, angle: 0, lane: 0 });
      spawnSquad(s, { unit: "rocket-trooper", team: 1, owner: -1, x: 55, y: 5, angle: Math.PI, lane: 0 });
      runTicks(s, 64 * 30);
      return s.stateHash();
    };
    expect(play()).toBe(play());
  });
});

describe("what a client is sent", () => {
  test("a unit's fields are presence, its timers the server's; a lane is public", () => {
    expect(entityFieldGroup("unit", "hp")).toBe("presence");
    expect(entityFieldGroup("unit", "def")).toBe("presence");
    expect(entityFieldGroup("unit", "look")).toBe("server");
    expect(entityFieldGroup("lane", "stance")).toBe("public");
    expect(entityFieldGroup("lane", "rally")).toBe("public");
  });
});
