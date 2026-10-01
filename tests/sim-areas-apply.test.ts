/**
 * The areas of P5.2 (docs/design/foundation.md §3.7): a burning pool doses
 * `burning` on whoever stands in it (never through a wall, friendly fire
 * deciding as for a blast), smoke puts it out (CS2), rain shortens and lowers
 * it, on planks it creeps; gas doses `gassed` unless a gas mask is on and
 * rolls on the wind; a flare shows its thrower's enemies near it by night; a
 * zone lasts until removed and says who is in it; a bottle whose payload is
 * the fire starts one where it breaks.
 */
import { describe, expect, test } from "bun:test";
import { AREA, startArea, type AreaEntity } from "../src/sim/areas/area";
import { discCover, inArea, soldiersIn, wetness } from "../src/sim/areas/apply";
import { AREAS, ITEMS, PROJECTILES } from "../src/sim/content";
import { FIRE_AREA, GAS_AREA } from "../src/sim/content/areas";
import { statusAmount, statusOf } from "../src/sim/damage/status";
import type { ItemDef } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { SimRules } from "../src/sim/state";
import { bodyTop } from "../src/sim/stance";
import { TICK_DT } from "../src/sim/types";
import { BOTTLE } from "./projectile-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { addCloud, addGrenade, areas } from "./world-fixtures";

/**
 * Two corridors (y 1–3, 5–7) either side of a 2.2 m wall (y 4) with a
 * doorway at x 10; planks at x 14–18 of the north corridor; a roof over
 * x 1–4 of the south one.
 */
const YARD = parseMap({
  id: "test-area-yard",
  name: "Area yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHH",
    "HA............=====..H",
    "H.............=====..H",
    "H.............=====..H",
    "H#########.##########H",
    "H;;;;................H",
    "H;;;;................H",
    "H;;;;...............BH",
    "HHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const make = (rules: Partial<SimRules> = {}, opts: SimOptions = {}): Sim => new Sim(YARD, { seed: 5, ...opts, rules: { botsAi: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const at = (x: number, y: number, owner = -1, team = -1, item = "test-area") => ({ x, y, owner, team, item, source: -1 });
const fire = (sim: Sim, x: number, y: number, owner = -1, team = -1): AreaEntity => startArea(sim, "fire", at(x, y, owner, team));
const idle = (sim: Sim, seconds: number) => runTicks(sim, ticks(seconds));

/** A bottle whose payload is the fire (the fixtures' bottle, which breaks where it lands). */
const MOLOTOV: ProjectileDef = { ...BOTTLE, id: "test-area-molotov", payload: { kind: "area", area: "fire" } };
withTestDefs(PROJECTILES, MOLOTOV);

describe("fire", () => {
  test("whoever stands in it burns (60 a second, as fire, credited to its owner); not past the wall, nor outside it", () => {
    const sim = make();
    const owner = addAt(sim, 18.5, 2.5, { team: 0 });
    const inIt = addAt(sim, 5.5, 2.5, { team: 1 });
    inIt.hp = 1000; // lives through 2 s of it (60 a second)
    const pastWall = addAt(sim, 5.5, 5.5, { team: 1 });
    const beyond = addAt(sim, 9.5, 2.5, { team: 1 });
    fire(sim, 5.5, 3.2, owner.id, owner.team);
    const log = idle(sim, 2);
    expect(statusAmount(inIt, "burning")).toBeCloseTo(7.5, 6);
    expect(statusOf(inIt, "burning")!.by).toBe(owner.id);
    expect(statusOf(pastWall, "burning")).toBeUndefined();
    expect(statusOf(beyond, "burning")).toBeUndefined();
    const burns = of(log, "hit").filter((h) => h.targetId === inIt.id);
    expect(burns.length).toBeGreaterThan(4);
    expect(burns.every((h) => h.attackerId === owner.id && h.damageType === "fire" && h.source === "test-area")).toBe(true);
    expect(1000 - inIt.hp).toBeGreaterThanOrEqual(90);
    expect(pastWall.hp).toBe(100);
    expect(beyond.hp).toBe(100);
  });

  test("leaving it, a soldier burns half a second more, then it ends", () => {
    const sim = make();
    const s = addAt(sim, 5.5, 2.5, { team: 1 });
    fire(sim, 5.5, 2.5);
    idle(sim, 1);
    expect(statusOf(s, "burning")).toBeDefined();
    s.x = 12.5;
    idle(sim, 0.9);
    expect(statusOf(s, "burning")).toBeUndefined();
  });

  test("friendly fire as a blast's: the thrower burns in his own fire; his teammate only with friendly fire on; enemies always", () => {
    for (const ff of [false, true]) {
      const sim = make({ friendlyFire: ff });
      const owner = addAt(sim, 4.5, 2.5, { team: 0 });
      const mate = addAt(sim, 5.5, 2.2, { team: 0 });
      const enemy = addAt(sim, 6.5, 2.5, { team: 1 });
      fire(sim, 5.5, 2.5, owner.id, owner.team);
      idle(sim, 0.6);
      expect(statusOf(owner, "burning")).toBeDefined();
      expect(statusOf(enemy, "burning")).toBeDefined();
      expect(statusOf(mate, "burning") !== undefined).toBe(ff);
    }
  });

  test("smoke puts it out, fast, where it reaches the fire's heart; smoke past a wall does not", () => {
    const sim = make();
    const smothered = fire(sim, 5.5, 2.5);
    const kept = fire(sim, 5.5, 6.5);
    const ends: string[] = [];
    sim.events.on("areaEnd", (e) => ends.push(`${e.areaId} ${e.reason}`));
    addCloud(sim, { x: 5.5, y: 2.2, age: 5 });
    idle(sim, 0.5);
    expect(ends).toEqual([`${smothered.id} smothered`]);
    expect(kept.dead).toBe(false);
    expect(kept.strength).toBe(1);
  });

  test("a smoke over part of it only lowers it, slower", () => {
    expect(discCover(0, 0, 2.5, 0, 0, 3.5)).toBe(1);
    expect(discCover(0, 0, 2.5, 10, 0, 3.5)).toBe(0);
    const half = discCover(0, 0, 1, 1, 0, 1);
    expect(half).toBeGreaterThan(0.35);
    expect(half).toBeLessThan(0.45);
    const sim = make();
    const f = fire(sim, 7.5, 2.5);
    addCloud(sim, { x: 4.2, y: 2.5, age: 5 });
    idle(sim, 0.25);
    expect(f.strength).toBeLessThan(1);
    expect(f.strength).toBeGreaterThan(0.2);
  });

  test("rain in the open shortens and lowers it; under a roof it burns as in the dry", () => {
    const sim = make({ rain: 1, wet: 0.8 });
    const open = fire(sim, 12.5, 6.5);
    const roofed = fire(sim, 2.5, 6.5);
    expect(wetness(sim, open)).toBe(1);
    expect(wetness(sim, roofed)).toBe(0);
    idle(sim, 1);
    expect(open.strength).toBeCloseTo(1 - FIRE_AREA.damp.strength, 9);
    expect(roofed.strength).toBe(1);
    idle(sim, 2.2);
    // 7 s at 2.5 × the pace: gone before 3 s; the one under the roof burns on.
    expect(open.dead || !areas(sim).includes(open)).toBe(true);
    expect(areas(sim)).toContain(roofed);
  });

  test("on planks it creeps outward while it burns (to 1.3 × its radius); on sand it does not; wet, not at all", () => {
    const sim = make();
    const planks = fire(sim, 16.5, 2.5);
    const sand = fire(sim, 16.5, 6.5);
    idle(sim, 4);
    expect(planks.radius).toBeGreaterThan(FIRE_AREA.radius + 0.4);
    expect(planks.radius).toBeLessThanOrEqual(FIRE_AREA.radius * FIRE_AREA.spread.reach + 1e-9);
    expect(sand.radius).toBe(FIRE_AREA.radius);
    const wet = make({ wet: 1 });
    const soaked = fire(wet, 16.5, 2.5);
    idle(wet, 2);
    expect(soaked.radius).toBe(FIRE_AREA.radius);
  });

  test("a bottle whose payload is the fire starts one where it breaks, owned by its thrower", () => {
    const sim = make();
    const s = addAt(sim, 2.5, 2.5, { team: 0 });
    addGrenade(sim, MOLOTOV.id, 6.5, 2.5, { z: 1, vx: 3, owner: s.id, team: 0, fuse: -1, item: "test-area-molotov" });
    const log = idle(sim, 1);
    const started = of(log, "area")[0]!;
    expect(started).toMatchObject({ def: "fire", owner: s.id, item: "test-area-molotov" });
    expect(started.x).toBeGreaterThan(6.5);
    expect(of(log, "smoke")).toHaveLength(0);
  });
});

describe("gas", () => {
  const mask: ItemDef = {
    id: "test-area-mask",
    name: "Test gas mask",
    category: "equipment",
    tags: [],
    weight: 0.8,
    runSpeed: 5,
    drawTime: 0,
    stack: 1,
    droppable: false,
    aim: "chest",
    worn: { slot: "face", toggle: 0.5, passive: { immune: ["gas-mask"] } },
  };
  withTestDefs(ITEMS, mask);

  test("whoever breathes it is gassed (6 a second, as gas); a gas mask on keeps it off", () => {
    const sim = make();
    const bare = addAt(sim, 5.5, 2.5, { team: 1 });
    const masked = addAt(sim, 6.5, 2.5, { team: 1 });
    sim.give(masked.id, mask.id);
    runTicks(sim, ticks(0.6), (i) => new Map([[masked.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    startArea(sim, "gas", at(6, 2.5));
    const log = idle(sim, 3);
    expect(statusAmount(bare, "gassed")).toBeGreaterThan(0.9);
    expect(statusOf(masked, "gassed")).toBeUndefined();
    expect(of(log, "hit").filter((h) => h.targetId === bare.id).every((h) => h.damageType === "gas")).toBe(true);
    expect(bare.hp).toBeLessThan(100 - 10);
    expect(masked.hp).toBe(100);
  });

  test("it rolls on the wind (a quarter of it, never faster than 1 m/s) and never past the wall", () => {
    const sim = make({ windX: 2, windY: 0 });
    const g = startArea(sim, "gas", at(4.5, 2.5));
    idle(sim, 4);
    expect(g.x - 4.5).toBeGreaterThan(1);
    expect(g.x - 4.5).toBeLessThanOrEqual(GAS_AREA.drift.max * 4 + 1e-9);
    const gale = make({ windX: 18, windY: 0 });
    const h = startArea(gale, "gas", at(4.5, 2.5));
    idle(gale, 2);
    expect(h.x - 4.5).toBeCloseTo(2, 1);
    expect(inArea(sim, g, g.x, 5.5, 1.8)).toBe(false);
  });

  test("it hides nothing and is not carved", () => {
    const sim = make();
    startArea(sim, "gas", at(6, 2.5));
    expect(sim.world.sightBlockers()).toHaveLength(0);
    expect(AREAS.get("gas").carve).toBeUndefined();
  });
});

describe("flare", () => {
  test("by night it shows its thrower's enemies within 7 m of it to his team; not by day, not his friends, not past a wall", () => {
    const sim = make({ dark: 1 });
    const thrower = addAt(sim, 2.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 9.5, 2.5, { team: 1 });
    const far = addAt(sim, 14.5, 3.5, { team: 1 });
    const hidden = addAt(sim, 5.5, 5.5, { team: 1 });
    const friend = addAt(sim, 6.5, 1.5, { team: 0 });
    startArea(sim, "flare", at(4.5, 2.5, thrower.id, thrower.team));
    idle(sim, 1);
    expect(statusOf(enemy, "spotted")?.by).toBe(thrower.id);
    expect(statusOf(far, "spotted")).toBeUndefined();
    expect(statusOf(hidden, "spotted")).toBeUndefined();
    expect(statusOf(friend, "spotted")).toBeUndefined();
    const day = make({ dark: 0 });
    const t2 = addAt(day, 2.5, 2.5, { team: 0 });
    const e2 = addAt(day, 9.5, 2.5, { team: 1 });
    startArea(day, "flare", at(4.5, 2.5, t2.id, t2.team));
    idle(day, 1);
    expect(statusOf(e2, "spotted")).toBeUndefined();
  });
});

describe("zone", () => {
  test("it lasts until removed, and says who is in it", () => {
    const sim = make();
    const inside = addAt(sim, 12.5, 6.5, { team: 0 });
    addAt(sim, 18.5, 6.5, { team: 1 });
    const z = startArea(sim, "zone", at(12.5, 6.5));
    idle(sim, 60);
    expect(areas(sim)).toContain(z);
    expect(soldiersIn(sim, z).map((s) => s.id)).toEqual([inside.id]);
    expect(inArea(sim, z, 12.5, 2.5, bodyTop(inside))).toBe(false);
    expect(sim.world.all(AREA).filter((a) => a.def === "zone")).toHaveLength(1);
  });
});

describe("determinism", () => {
  test("fire, gas, a flare and smoke together: two sims hash the same every tick; the state stays plain data", () => {
    const run = () => {
      const sim = make({ windX: 3, windY: 1, dark: 1, rain: 0.3 });
      const a = addAt(sim, 5.5, 2.5, { team: 0 });
      addAt(sim, 7.5, 6.5, { team: 1 });
      fire(sim, 5.5, 2.5, a.id, a.team);
      startArea(sim, "gas", at(8.5, 6.5, a.id, a.team));
      startArea(sim, "flare", at(12.5, 2.5, a.id, a.team));
      startArea(sim, "smoke", at(16.5, 6.5));
      const hashes: number[] = [];
      for (let i = 0; i < ticks(3); i++) {
        sim.step(new Map());
        hashes.push(sim.stateHash());
      }
      expect(JSON.parse(JSON.stringify(sim.state))).toEqual(sim.state);
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});
