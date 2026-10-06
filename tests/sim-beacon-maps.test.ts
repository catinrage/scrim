/**
 * The maps Beacon is played on mark out what it asks (sim/beacon/map.ts): five to seven beacon spots each, on open
 * floor under open sky, out of the spawn yards, apart, reached from both sides — and they name the mode, so the menu
 * offers them for it. Taken together they are fair — what one spot gives a side, another gives the other — and some
 * are as far from either side's spawns.
 */
import { describe, expect, test } from "bun:test";
import { DUST_STRIKE } from "../src/maps/dust-strike";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { mapSuits } from "../src/maps";
import { beaconMapProblems, beaconSpots, spotWays, unfairness } from "../src/sim/beacon/map";
import { BEACON_MODE } from "../src/sim/beacon/types";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { BEACON_ARENA } from "./beacon-fixtures";

const MAPS = [DUST_YARD, DUST_STRIKE, DUST_VALLEY];

describe("Beacon's maps", () => {
  for (const def of MAPS) {
    test(`${def.name}: its beacon spots are sound, and it names the mode`, () => {
      const map = new GameMap(parseMap(def));
      expect(beaconMapProblems(map)).toEqual([]);
      expect(mapSuits(def, BEACON_MODE)).toBe(true);
      const spots = beaconSpots(map.data);
      // Every spot has a name for the HUD; two at least are fair (within 8 m either way), and all of them together
      // lean to neither side by more than 8 m on average.
      expect(spots.every((s) => s.name !== "")).toBe(true);
      expect(spots.filter((s) => unfairness(map, s.index) <= 8).length).toBeGreaterThanOrEqual(2);
      const ways = spotWays(map);
      const lean = spots.reduce((n, s) => n + ways.fromA[s.index]! - ways.fromB[s.index]!, 0) / spots.length;
      expect(Math.abs(lean)).toBeLessThanOrEqual(8);
    });
  }

  test("a map with too few spots, one in a spawn yard and two too close is told so", () => {
    const bad = parseMap({
      ...BEACON_ARENA.def,
      id: "test-beacon-bad",
      entities: [
        { kind: "beacon", x: 4.5, y: 12.5, angle: 0, params: { name: "Spawn" } },
        { kind: "beacon", x: 30.5, y: 15.5, angle: 0, params: { name: "A" } },
        { kind: "beacon", x: 33.5, y: 15.5, angle: 0, params: { name: "B" } },
      ],
    });
    const problems = beaconMapProblems(new GameMap(bad));
    expect(problems.some((p) => p.includes("3 beacon spots"))).toBe(true);
    expect(problems.some((p) => p.includes("spawn yard"))).toBe(true);
    expect(problems.some((p) => p.includes("nearer than"))).toBe(true);
  });

  test("the test arena is sound", () => {
    expect(beaconMapProblems(new GameMap(BEACON_ARENA))).toEqual([]);
  });
});
