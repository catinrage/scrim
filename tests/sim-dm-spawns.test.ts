/**
 * Deathmatch spawns (sim/teams/dm-spawns.ts — the owner, 2026-10-16: "it should be random location on map, not
 * predefined spawn points"): anywhere on the floor that joins the map's own points, out of every enemy's reach and
 * sight, drawn by the gameplay dice; the spawn points only where no such place is found.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { canSeePoint } from "../src/sim/perception/sight";
import { roomFor } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import { DM_SPAWN, randomSpawn, spawnFloor } from "../src/sim/teams/dm-spawns";
import { EYE_HEIGHT } from "../src/sim/types";
import { runTicks } from "./sim-fixtures";

/** A yard with a walled-off pocket of floor (x 17–18, y 2–3) that no point of the map reaches. */
const POCKET_DEF: MapDef = {
  id: "test-dm-pocket",
  name: "DM pocket",
  map: [
    "HHHHHHHHHHHHHHHHHHHH",
    "H.A.....w.....B.HHHH",
    "H...............H..H",
    "H...............H..H",
    "H.....w.........HHHH",
    "HHHHHHHHHHHHHHHHHHHH",
  ],
};

const dm = (seed = 3) => new Sim(parseMap(DUST_YARD), { mode: "dm", seed });
const key = (x: number, y: number): string => `${x},${y}`;

describe("Deathmatch spawns", () => {
  test("anywhere on the map's floor, drawn by the dice — not its spawn points", () => {
    const sim = dm();
    const s = sim.addSoldier({ name: "a", team: 0 });
    const points = new Set(sim.map.data.spawns.map((p) => key(p.x, p.y)));
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const spot = randomSpawn(sim, s)!;
      expect(spot).not.toBeNull();
      expect(roomFor(sim, spot.spawn.x, spot.spawn.y, s.id, s)).toBe(true);
      seen.add(key(spot.spawn.x, spot.spawn.y));
    }
    expect(seen.size).toBeGreaterThan(40);
    // (A spawn point's tile is floor like any other: drawn now and then, by chance alone.)
    expect([...seen].filter((k) => points.has(k)).length).toBeLessThan(4);
    // The same seed, the same places: a match replays.
    const draws = (): string[] => {
      const twin = dm();
      const me = twin.addSoldier({ name: "a", team: 0 });
      return [0, 1, 2, 3, 4].map(() => {
        const spot = randomSpawn(twin, me)!;
        return key(spot.spawn.x, spot.spawn.y);
      });
    };
    expect(draws()).toEqual(draws());
  });

  test("never within reach of a living enemy, never where one has it in sight", () => {
    const sim = dm(11);
    const me = sim.addSoldier({ name: "me", team: 0 });
    const foes = [0, 1, 2, 3].map((i) => sim.addSoldier({ name: `f${i}`, team: 0 }));
    runTicks(sim, 2);
    for (let i = 0; i < 40; i++) {
      const { x, y } = randomSpawn(sim, me)!.spawn;
      for (const o of foes) {
        expect(Math.hypot(o.x - x, o.y - y)).toBeGreaterThanOrEqual(DM_SPAWN.gap);
        expect(canSeePoint(sim, o, x, y, EYE_HEIGHT)).toBe(false);
      }
    }
  });

  test("the floor is the walkable floor that joins the map's points: a walled-off pocket is never drawn", () => {
    const sim = new Sim(parseMap(POCKET_DEF), { mode: "dm", seed: 5 });
    const floor = spawnFloor(sim.map);
    const w = sim.map.w;
    const tiles = new Set([...floor].map((t) => key(t % w, Math.floor(t / w))));
    expect([tiles.has(key(17, 2)), tiles.has(key(18, 3)), tiles.has(key(2, 1)), tiles.has(key(10, 3))]).toEqual([false, false, true, true]);
    for (const t of floor) expect(sim.map.isWalkable(t % w, Math.floor(t / w))).toBe(true);
    const s = sim.addSoldier({ name: "a", team: 0 });
    for (let i = 0; i < 30; i++) expect(randomSpawn(sim, s)!.spawn.x).toBeLessThan(16);
  });

  test("with nowhere out of an enemy's sight, the farthest place drawn; a match's soldiers come back across the map", () => {
    // The small yard is open: the enemy sees all of it, so the place drawn farthest from it is taken.
    const sim = new Sim(parseMap(POCKET_DEF), { mode: "dm", seed: 5 });
    const me = sim.addSoldier({ name: "me", team: 0 });
    const foe = sim.addSoldier({ name: "foe", team: 0 });
    [foe.x, foe.y] = [2.5, 2.5];
    const spot = randomSpawn(sim, me)!;
    expect(spot).not.toBeNull();
    expect(Math.hypot(spot.spawn.x - foe.x, spot.spawn.y - foe.y)).toBeGreaterThan(6);
    // In a match of bots, the dead come back all over the yard.
    const match = dm(21);
    for (let i = 0; i < 6; i++) match.addSoldier({ name: `b${i}`, team: 0, isBot: true });
    const back = new Set<string>();
    match.events.on("spawn", (e) => back.add(key(e.x, e.y)));
    runTicks(match, 64 * 90);
    expect(back.size).toBeGreaterThan(match.map.data.spawns.length);
  });
});
