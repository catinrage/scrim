/**
 * The second kind of geometry and the power field (sim/build/tiles.ts, sim/build/power.ts), which no shipped
 * building uses yet: a tile building raises the map's own tiles through the tile-change path — the path walls and
 * sandbags will be built on — and a building that needs power works only near one that gives it. Proved with the
 * test's own definitions.
 */
import { describe, expect, test } from "bun:test";
import { botGrid } from "../src/sim/bot-nav";
import { snapSpot } from "../src/sim/build/geometry";
import { wreck } from "../src/sim/build/harm";
import { planRefusal } from "../src/sim/build/place";
import { powered } from "../src/sim/build/power";
import { raisedAt, TILE_STEP } from "../src/sim/build/tiles";
import type { BuildingDef } from "../src/sim/build/types";
import type { LightState } from "../src/sim/build/work-light";
import { BUTTON } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { FLOODLIGHT } from "../src/sim/content/buildings/base";
import { debugAction } from "../src/sim/debug-ops";
import { clearLine } from "../src/sim/los";
import { SOLID, WALL } from "../src/sim/map-types";
import { EYE_HEIGHT } from "../src/sim/types";
import { kindOf } from "../src/sim/world/kinds";
import { solidBox } from "../src/sim/world/blockers";
import { obb } from "../src/sim/world/obb";
import { buildSim, builder, built, holdPlan, pressPlan, putUp, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const base = { blurb: "a test's own", hp: 300, profile: "structure", buildTime: 4, dismantle: 1, cap: 0, price: 0, turns: 4, spacing: 0, damaged: 0.5, wreck: { life: 10, burn: 1 } } as const;
/** Three tiles of wall-high concrete. */
const WALL_DEF: BuildingDef = { ...base, id: "test-wall", name: "Test wall", geometry: { kind: "tile", length: 3, width: 1, height: 2.2, wall: "concrete" }, works: [] };
/** A box that gives power 6 m round it. */
const GENERATOR: BuildingDef = { ...base, id: "test-generator", name: "Test generator", geometry: { kind: "object", length: 0.9, width: 0.9, height: 1 }, spacing: 0.6, power: { gives: 6 }, works: [] };
/** A floodlight that needs power. */
const POWERED: BuildingDef = { ...FLOODLIGHT, id: "test-powered-lamp", name: "Test lamp", cap: 0, power: { needs: true } };
withTestDefs(BUILDINGS, WALL_DEF, GENERATOR, POWERED);

const tiles = (sim: ReturnType<typeof buildSim>, y = 6) => [12, 13, 14].map((tx) => ({ solid: sim.map.solidAt(tx, y), height: sim.map.heightAt(tx, y), wall: sim.map.wallAt(tx, y) }));
/** A height as the map keeps it (its layer holds 32-bit floats). */
const f = Math.fround;

describe("a tile building changes the map's height grid", () => {
  test("its site is solid tiles from the first moment, as low as it is built; it has no body of its own", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const log = pressPlan(sim, s, "test-wall", 0, 2.6);
    const e = built(sim)[0]!;
    expect(e).toMatchObject({ def: "test-wall", x: 13.5, y: 6.5 });
    expect(of(log, "tile")).toHaveLength(3);
    for (const t of tiles(sim)) expect(t).toEqual({ solid: SOLID.Low, height: f(e.raised), wall: WALL.concrete });
    expect(e.raised).toBeGreaterThan(0);
    expect(e.raised).toBeLessThanOrEqual(2 * TILE_STEP + 1e-9);
    expect(sim.state.tiles.map((t) => t.i)).toEqual([12, 13, 14].map((tx) => sim.map.index(tx, 6)));
    // Its tiles are what stands there: no body, no box.
    expect(kindOf(e).body!(e)).toBeNull();
    expect(solidBox(e, obb())).toBe(false);
    // A soldier cannot walk through even the first course of it.
    const walker = addAt(sim, 13.5, 4.5, { team: 0 });
    runTicks(sim, 96, () => new Map([[walker.id, cmd({ moveY: 1 })]]));
    expect(walker.y).toBeLessThan(6 - 0.29);
    // Eyes still see over it.
    expect(clearLine(sim.map, 13.5, 4.5, EYE_HEIGHT, 13.5, 8.5, EYE_HEIGHT)).toBe(true);
  });

  test("it rises as it is built — it blocks as much as is built — and stands a wall when whole", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const sight = () => clearLine(sim.map, 13.5, 4.5, EYE_HEIGHT, 13.5, 8.5, EYE_HEIGHT);
    let last = 0;
    let changes = 0;
    for (let i = 0; i < ticks(WALL_DEF.buildTime); i++) {
      sim.step(new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2.6, buttons: BUTTON.Fire, build: { def: BUILDINGS.index("test-wall"), turn: 0 } })]]));
      const e = built(sim)[0]!;
      // Never lower than before, never above its share (to the next step), every tile the same.
      expect(e.raised).toBeGreaterThanOrEqual(last);
      expect(e.raised).toBeCloseTo(raisedAt(WALL_DEF, e.progress), 9);
      if (e.raised !== last) changes++;
      last = e.raised;
      for (const t of tiles(sim)) expect(t.height).toBe(f(e.raised));
      // The line of sight over it holds exactly while it stands under eye height.
      expect(sight()).toBe(f(e.raised) <= EYE_HEIGHT);
    }
    const e = built(sim)[0]!;
    expect(e.progress).toBe(1);
    expect(tiles(sim)).toEqual([0, 1, 2].map(() => ({ solid: SOLID.Wall, height: f(2.2), wall: WALL.concrete })));
    // A tile change a step, not a tick: a couple of dozen for the whole wall.
    expect(changes).toBeLessThanOrEqual(Math.ceil(2.2 / TILE_STEP) + 1);
    expect(changes).toBeGreaterThan(10);
    // The bots' grid reads the map: its tiles are not walkable.
    expect(botGrid(sim.map).isWalkable(13, 6)).toBe(false);
  });

  test("turned a quarter it runs the other way; walls with no spacing stand side by side", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "test-wall", s, 13.5, 6.5, 1);
    expect(e).toMatchObject({ x: 13.5, y: 6.5 });
    expect([5, 6, 7].map((ty) => sim.map.heightAt(13, ty))).toEqual([f(2.2), f(2.2), f(2.2)]);
    expect(sim.map.heightAt(12, 6)).toBe(0);
    // Next to it: allowed (their spacing is none), but not over it.
    expect(planRefusal(sim, s, WALL_DEF, snapSpot(WALL_DEF, 1, 14.5, 6.5))).toBeNull();
    expect(planRefusal(sim, s, WALL_DEF, snapSpot(WALL_DEF, 1, 13.5, 7.5))).toBe("no-room");
  });

  test("taken down or wrecked, its tiles are the map's floor again", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    holdPlan(sim, s, "test-wall", 1.5, 0, 2.6);
    runTicks(sim, 4);
    const log = runTicks(sim, ticks(1) + 4, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2.6, buttons: BUTTON.Use })]]));
    expect(of(log, "building").map((x) => x.what)).toEqual(["dismantled"]);
    expect(tiles(sim)).toEqual([0, 1, 2].map(() => ({ solid: SOLID.Floor, height: 0, wall: sim.map.data.wall[sim.map.index(12, 6)]! })));
    const e = putUp(sim, "test-wall", s, 13.5, 12.5);
    expect(sim.map.heightAt(13, 12)).toBe(f(2.2));
    wreck(sim, e, WALL_DEF);
    expect(sim.map.heightAt(13, 12)).toBe(0);
    expect(sim.map.isWalkable(13, 12)).toBe(true);
    expect(built(sim)).toHaveLength(0);
  });
});

describe("power", () => {
  const lampOf = (e: { work: unknown[] }): LightState => e.work[0] as LightState;

  test("a building that needs none always has it; one that needs it has it only near a giver of its side that stands whole", () => {
    const sim = buildSim();
    const s = builder(sim, 6.5, 12.5);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    const plain = putUp(sim, "floodlight", s, 8.5, 18.5);
    expect(powered(sim, plain, FLOODLIGHT)).toBe(true);
    const lamp = putUp(sim, "test-powered-lamp", s, 8.5, 12.5);
    expect(powered(sim, lamp, POWERED)).toBe(false);
    // Unpowered, its works step but its lamp stays dark.
    runTicks(sim, ticks(3));
    expect(lampOf(lamp).warm).toBe(0);
    // A generator still being built, an enemy's, one too far: none of them.
    putUp(sim, "test-generator", s, 10.5, 12.5, 0, 0.5);
    putUp(sim, "test-generator", foe, 8.5, 10.5);
    putUp(sim, "test-generator", s, 16.5, 12.5);
    expect(powered(sim, lamp, POWERED)).toBe(false);
    expect(sim.dispatch(debugAction("build.clear"))).toBe(5);
  });

  test("the generator up, the lamp warms; the generator wrecked, it dies", () => {
    const sim = buildSim();
    const s = builder(sim, 6.5, 12.5);
    const lamp = putUp(sim, "test-powered-lamp", s, 8.5, 12.5);
    const gen = putUp(sim, "test-generator", s, 10.5, 12.5);
    expect(powered(sim, lamp, POWERED)).toBe(true);
    const up = runTicks(sim, ticks(3));
    expect(of(up, "building").map((x) => x.what)).toEqual(["lit"]);
    sim.dispatch(debugAction("build.hurt", gen.id, 5000));
    const down = runTicks(sim, ticks(1));
    expect(of(down, "building").map((x) => x.what)).toEqual(["dark"]);
    expect(lampOf(lamp).warm).toBe(0);
    expect(lampOf(lamp).on).toBe(true);
  });
});
