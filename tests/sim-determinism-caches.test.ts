/**
 * Regression tests for derived WeakMap caches keyed on `GameMap` (missing `map.version` checks) and `units/pack.ts`'s
 * `middles` cache (keyed only on `(state, tick)` without invalidating across `Sim.loadState`): when tiles change
 * mid-match or a different snapshot is loaded at the same tick, live and freshly loaded sims must agree.
 */
import { describe, expect, test } from "bun:test";
import { DEPOT } from "../src/maps/depot";
import { DUST_STRIKE } from "../src/maps/dust-strike";
import { DUST_YARD } from "../src/maps/dust-yard";
import { ringPlans } from "../src/sim/beacon/bot-spots";
import { guardOf, viasFor } from "../src/sim/ctf/bot-map";
import { basesOf } from "../src/sim/ctf/map";
import { legTo, wayTo } from "../src/sim/ctf/ways";
import { GameMap } from "../src/sim/game-map";
import { searchSpots } from "../src/sim/guards/search";
import { parseMap } from "../src/sim/map-parser";
import { SOLID, SOLID_HEIGHT, WALL } from "../src/sim/map-types";
import { holdouts } from "../src/sim/nightfall/bots/holdouts";
import { Sim } from "../src/sim/sim";
import { mapPlan } from "../src/sim/strike/bot-spots";
import { spawnFloor } from "../src/sim/teams/dm-spawns";
import { packPace } from "../src/sim/units/pack";
import { spawnSquad } from "../src/sim/units/squad";
import { UNIT } from "../src/sim/units/unit";

const wall = (map: GameMap, tx: number, ty: number) => ({
  i: map.index(tx, ty),
  hp: 0,
  solid: SOLID.Tall,
  height: SOLID_HEIGHT[SOLID.Tall]!,
  wall: WALL.concrete,
  flags: 0,
});

describe("GameMap caches invalidate when map.version changes", () => {
  test("ctf/ways.ts WAYS and PLACES rebuild when tiles change", () => {
    const data = parseMap(DUST_YARD);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const base = basesOf(data)[0]!;
    const fromX = Math.floor(base.x) + 4.5;
    const fromY = Math.floor(base.y) + 0.5;
    const goalX = Math.floor(base.x) + 2.5;
    const goalY = Math.floor(base.y) + 0.5;
    // Warm both WAYS and PLACES before mutating tiles.
    wayTo(live, 0, fromX, fromY);
    legTo(live, goalX, goalY, fromX, fromY, 3);
    // Wall off a 3x3 ring around (fromX, fromY) so it becomes unreachable.
    const cx = Math.floor(fromX);
    const cy = Math.floor(fromY);
    const changes = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (live.inBounds(cx + dx, cy + dy)) changes.push(wall(live, cx + dx, cy + dy));
      }
    }
    for (const c of changes) {
      live.setTile(c);
      fresh.setTile(c);
    }
    expect(wayTo(live, 0, fromX, fromY)).toBe(wayTo(fresh, 0, fromX, fromY));
    expect(wayTo(live, 0, fromX, fromY)).toBe(Number.POSITIVE_INFINITY);
    expect(legTo(live, goalX, goalY, fromX, fromY, 3)).toEqual(legTo(fresh, goalX, goalY, fromX, fromY, 3));
    expect(legTo(live, goalX, goalY, fromX, fromY, 3)).toBeNull();
  });

  test("ctf/bot-map.ts PLANS rebuilds when guard tiles become solid", () => {
    const data = parseMap(DUST_YARD);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = guardOf(live, 0)!;
    expect(before.spots.length).toBeGreaterThan(0);
    // Block every original guard spot tile so the plan must pick different spots.
    for (const s of before.spots) {
      const c = wall(live, Math.floor(s.x), Math.floor(s.y));
      live.setTile(c);
      fresh.setTile(c);
    }
    expect(guardOf(live, 0)).toEqual(guardOf(fresh, 0));
    expect(viasFor(live, 0, 1)).toEqual(viasFor(fresh, 0, 1));
    expect(guardOf(live, 0)!.spots).not.toEqual(before.spots);
  });

  test("strike/bot-spots.ts PLANS rebuilds when site plant/watch tiles become solid", () => {
    const data = parseMap(DUST_STRIKE);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = mapPlan(live);
    const spot = before.sites[0]!.plants[0]!;
    const c = wall(live, Math.floor(spot.x), Math.floor(spot.y));
    live.setTile(c);
    fresh.setTile(c);
    const after = mapPlan(live);
    const expected = mapPlan(fresh);
    expect(after.sites[0]!.plants).toEqual(expected.sites[0]!.plants);
    expect(after.sites[0]!.plants[0]).not.toEqual(spot);
  });

  test("beacon/bot-spots.ts PLANS rebuilds when ring spots become solid", () => {
    const data = parseMap(DUST_YARD);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = ringPlans(live);
    const spot = before[0]!.inside[0]!;
    const c = wall(live, Math.floor(spot.x), Math.floor(spot.y));
    live.setTile(c);
    fresh.setTile(c);
    const after = ringPlans(live);
    const expected = ringPlans(fresh);
    expect(after[0]!.inside).toEqual(expected[0]!.inside);
    expect(after[0]!.inside.some((s) => s.x === spot.x && s.y === spot.y)).toBe(false);
  });

  test("nightfall/bots/holdouts.ts cache rebuilds when holdout tile becomes solid", () => {
    const data = parseMap(DEPOT);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = holdouts(live);
    expect(before.length).toBeGreaterThan(0);
    const spot = before[0]!;
    const c = wall(live, Math.floor(spot.x), Math.floor(spot.y));
    live.setTile(c);
    fresh.setTile(c);
    const after = holdouts(live);
    const expected = holdouts(fresh);
    expect(after).toEqual(expected);
    expect(after.some((h) => h.x === spot.x && h.y === spot.y)).toBe(false);
  });

  test("teams/dm-spawns.ts floorCache rebuilds when a walkable tile becomes solid", () => {
    const data = parseMap(DUST_YARD);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = spawnFloor(live);
    expect(before.length).toBeGreaterThan(0);
    const idx = before[Math.floor(before.length / 2)]!;
    const tx = idx % live.w;
    const ty = Math.floor(idx / live.w);
    const c = wall(live, tx, ty);
    live.setTile(c);
    fresh.setTile(c);
    const after = spawnFloor(live);
    const expected = spawnFloor(fresh);
    expect(Array.from(after)).toEqual(Array.from(expected));
    expect(after.includes(idx)).toBe(false);
  });

  test("guards/search.ts SPOTS rebuilds when a search spot tile becomes solid", () => {
    const data = parseMap(DEPOT);
    const live = new GameMap(data);
    const fresh = new GameMap(data);
    const before = searchSpots(live);
    expect(before.length).toBeGreaterThan(0);
    const spot = before[0]!;
    const c = wall(live, Math.floor(spot.x), Math.floor(spot.y));
    live.setTile(c);
    fresh.setTile(c);
    const after = searchSpots(live);
    const expected = searchSpots(fresh);
    expect(after).toEqual(expected);
    expect(after.some((s) => s.x === spot.x && s.y === spot.y)).toBe(false);
  });
});

describe("units/pack.ts middles cache invalidates across Sim.loadState at the same tick", () => {
  test("loading a different snapshot at the same tick recomputes squad centroids", () => {
    const data = parseMap(DUST_YARD);
    const sim = new Sim(data, { seed: 42 });
    spawnSquad(sim, { unit: "rifleman", team: 0, owner: -1, x: 10.5, y: 10.5, angle: 0, lane: -1, count: 2 });
    const [u0, u1] = sim.world.all(UNIT);
    expect(u0 && u1).toBeTruthy();
    // Snapshot A: u0 is far AHEAD of u1 along +x (ahead > STRAY -> slows).
    u0!.x = 18;
    u0!.y = 10.5;
    u1!.x = 10;
    u1!.y = 10.5;
    const snapA = sim.snapshot();
    // Snapshot B (same tick!, u0 still at x = 18): u1 moved to x = 26 so the true centroid is 22 (u0 is BEHIND -> hurries),
    // while a stale cached centroid of 14 from snapA still thinks u0 is AHEAD -> slows.
    u0!.x = 18;
    u1!.x = 26;
    const snapB = sim.snapshot();
    expect(snapA.state.tick).toBe(snapB.state.tick);

    const dir = { x: 1, y: 0 };
    // Warm middles cache on snapA at tick 0.
    sim.loadState(snapA);
    const paceA = packPace(sim, sim.world.all(UNIT)[0]!, dir);
    // Load snapB at the SAME tick 0 and compare against a fresh sim loaded with snapB.
    sim.loadState(snapB);
    const paceB = packPace(sim, sim.world.all(UNIT)[0]!, dir);

    const fresh = new Sim(data, { seed: 42 });
    fresh.loadState(snapB);
    const expectedB = packPace(fresh, fresh.world.all(UNIT)[0]!, dir);

    expect(paceB).toBe(expectedB);
    expect(paceB).toBeGreaterThan(paceA);
  });
});
