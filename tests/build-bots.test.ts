/**
 * Bots and buildings (sim/bot-buildings.ts): they path round what is built — sites too —, plan again when a
 * building goes up across their way, and shoot a building that shoots them. They need not build.
 */
import { describe, expect, test } from "bun:test";
import { buildingGrid, buildingsClear, GRUDGE, struckBy } from "../src/sim/bot-buildings";
import { botGrid } from "../src/sim/bot-nav";
import { applyDamage } from "../src/sim/damage/damage";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { toBox } from "../src/sim/build/geometry";
import { BUILDINGS } from "../src/sim/content";
import { heardAt } from "./bot-fixtures";
import { buildSim, built, putUp, ticks } from "./build-fixtures";
import { blow } from "./damage-fixtures";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";

const bot = (sim: Sim, x: number, y: number, team = 1): Soldier => addAt(sim, x, y, { team, isBot: true, primary: "carbine" });

/** Step until `done` or `seconds` have passed; the events, and how long it took (s). */
function until(sim: Sim, seconds: number, done: () => boolean): { log: Logged[]; took: number } {
  const log: Logged[] = [];
  for (let i = 0; i < ticks(seconds); i++) {
    log.push(...runTicks(sim, 1));
    if (done()) return { log, took: (i + 1) / 64 };
  }
  return { log, took: seconds };
}

describe("bots path round what is built", () => {
  test("the walk grid loses the tiles a body cannot stand on beside a solid building — a site as much; a tent takes none", () => {
    const sim = buildSim();
    const owner = addAt(sim, 3.5, 3.5, { team: 0 });
    const base = botGrid(sim.map);
    // Nothing built: the grid itself.
    expect(buildingGrid(sim, base)).toBe(base);
    putUp(sim, "supply-depot", owner, 13, 6.5, 0, 0.2);
    const grid = buildingGrid(sim, base);
    expect(grid).not.toBe(base);
    expect([12, 13].map((tx) => grid.isWalkable(tx, 6))).toEqual([false, false]);
    expect([11, 14].map((tx) => grid.isWalkable(tx, 6))).toEqual([true, true]);
    expect([5, 7].map((ty) => grid.isWalkable(12, ty))).toEqual([true, true]);
    // A tent is walked through: with only a tent up, nothing is taken.
    const walk = buildSim();
    putUp(walk, "med-tent", addAt(walk, 3.5, 3.5, { team: 0 }), 16, 12.5);
    expect(buildingGrid(walk, botGrid(walk.map))).toBe(botGrid(walk.map));
  });

  test("a straight line through a building's box is no short cut; past it, or away from it, is clear", () => {
    const sim = buildSim();
    const owner = addAt(sim, 3.5, 3.5, { team: 0 });
    expect(buildingsClear(sim, 8.5, 6.5, 18.5, 6.5)).toBe(true);
    putUp(sim, "supply-depot", owner, 13, 6.5);
    expect(buildingsClear(sim, 8.5, 6.5, 18.5, 6.5)).toBe(false);
    expect(buildingsClear(sim, 8.5, 8.5, 18.5, 8.5)).toBe(true);
    // Close past its corner: a body would catch on it.
    expect(buildingsClear(sim, 8.5, 7.2, 18.5, 7.2)).toBe(false);
    // Short of it.
    expect(buildingsClear(sim, 8.5, 6.5, 11, 6.5)).toBe(true);
    // Pressed against it and walking away from it.
    expect(buildingsClear(sim, 11.9, 6.5, 8.5, 6.5)).toBe(true);
  });

  test("a bot going to look at a sound walks round a building standing across its way, without stalling against it", () => {
    const sim = buildSim();
    const owner = addAt(sim, 3.5, 22.5, { team: 0 });
    // A depot turned across the way (two tiles of it, y 6–8) between the bot and the sound.
    const depot = putUp(sim, "supply-depot", owner, 13.5, 7, 1);
    const def = BUILDINGS.get(depot.def);
    const b = bot(sim, 8.5, 7);
    heardAt(sim, b, 18.5, 7);
    let nearest = Infinity;
    let stall = 0;
    let longest = 0;
    let last = { x: b.x, y: b.y };
    const { took } = until(sim, 10, () => {
      nearest = Math.min(nearest, toBox(def, depot, b.x, b.y));
      const moved = Math.hypot(b.x - last.x, b.y - last.y);
      stall = moved < 0.01 ? stall + 1 : 0;
      longest = Math.max(longest, stall);
      last = { x: b.x, y: b.y };
      return Math.hypot(b.x - 18.5, b.y - 7) < 1;
    });
    // Ten metres and a detour, at a bot's pace: it never stood still against the box.
    expect(took).toBeLessThan(6);
    expect(longest).toBeLessThan(ticks(0.5));
    // It went round: never through (a body's radius off the box at the nearest).
    expect(nearest).toBeGreaterThan(0.29);
    // Its path was planned over tiles clear of it.
    expect(b.bot!.path.some((p) => Math.floor(p.x) === 13 && (Math.floor(p.y) === 6 || Math.floor(p.y) === 7))).toBe(false);
  });

  test("a building that goes up across a path already planned: the bot plans again, round it", () => {
    const sim = buildSim();
    const owner = addAt(sim, 3.5, 22.5, { team: 0 });
    const b = bot(sim, 6.5, 13);
    heardAt(sim, b, 20.5, 13);
    runTicks(sim, ticks(0.6));
    const before = b.bot!.path.map((p) => `${p.x},${p.y}`).join(" ");
    expect(before.length).toBeGreaterThan(0);
    // Up it goes, right across the straight line it is walking.
    putUp(sim, "supply-depot", owner, 14.5, 13, 1);
    const { took } = until(sim, 8, () => Math.hypot(b.x - 20.5, b.y - 13) < 1);
    expect(took).toBeLessThan(6);
    expect(b.bot!.path.map((p) => `${p.x},${p.y}`).join(" ")).not.toBe(before);
  });
});

describe("bots shoot a building that shoots them", () => {
  /** A bot of team 1 in the open, a mast of team 0's 9 m east of it; its owner out of sight behind the tall wall. */
  function scene() {
    const sim = buildSim();
    const owner = addAt(sim, 30.5, 6.5, { team: 0 });
    const b = bot(sim, 6.5, 13.5);
    const mast = putUp(sim, "floodlight", owner, 15.5, 13.5);
    return { sim, owner, b, mast };
  }

  test("a building it has no quarrel with is left alone", () => {
    const { sim, mast } = scene();
    const log = runTicks(sim, ticks(4));
    expect(of(log, "buildingHit")).toHaveLength(0);
    expect(mast.hp).toBe(BUILDINGS.get("floodlight").hp);
  });

  test("hurt by a blow the building dealt, it holds it against it: it turns on it and fires until its grudge wears off", () => {
    const { sim, owner, b, mast } = scene();
    applyDamage(sim, b.id, blow({ damage: 5, attackerId: owner.id, byId: mast.id, source: "floodlight" }));
    expect(b.bot).toMatchObject({ structure: mast.id, structureTimer: GRUDGE.time });
    const log = runTicks(sim, ticks(3));
    const hits = of(log, "buildingHit").filter((h) => h.attackerId === b.id && h.entityId === mast.id);
    expect(hits.length).toBeGreaterThan(3);
    expect(mast.hp).toBeLessThan(BUILDINGS.get("floodlight").hp);
    expect(b.bot).toMatchObject({ mode: "engage", targetId: mast.id });
    // With nothing new from it, the grudge runs out and it goes back to its own business.
    const hp = mast.hp;
    runTicks(sim, ticks(GRUDGE.time));
    expect(b.bot!.structure).toBe(-1);
    const quiet = runTicks(sim, ticks(2));
    expect(of(quiet, "buildingHit")).toHaveLength(0);
    expect(mast.hp).toBeLessThanOrEqual(hp);
  });

  test("only a thing of a kind that fights on its own, and only a hostile one", () => {
    const { sim, owner, b, mast } = scene();
    // A friend's building.
    const own = putUp(sim, "floodlight", b, 6.5, 18.5);
    struckBy(sim, b, own.id);
    expect(b.bot!.structure).toBe(-1);
    // A blow by a soldier's own hands (no entity behind it).
    applyDamage(sim, b.id, blow({ damage: 5, attackerId: owner.id }));
    expect(b.bot!.structure).toBe(-1);
    struckBy(sim, b, mast.id);
    expect(b.bot!.structure).toBe(mast.id);
    // The building gone, so is the grudge.
    sim.dispatch({ type: "debug", op: "build.clear", args: [] });
    runTicks(sim, 4);
    expect(b.bot!.structure).toBe(-1);
    expect(built(sim)).toHaveLength(0);
  });

  test("a low site is shot at where it lies: the bot aims down at it", () => {
    const sim = buildSim();
    const owner = addAt(sim, 30.5, 6.5, { team: 0 });
    const b = bot(sim, 6.5, 13.5);
    const site = putUp(sim, "supply-depot", owner, 14, 13.5, 0, 0.3);
    struckBy(sim, b, site.id);
    const log = runTicks(sim, ticks(3));
    expect(of(log, "buildingHit").filter((h) => h.entityId === site.id).length).toBeGreaterThan(2);
  });
});
