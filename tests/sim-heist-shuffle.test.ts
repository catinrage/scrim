/**
 * Each heist run its own (the owner, 2026-10-24: "a seeded shuffle each run"; sim/heist/shuffle.ts): the mode's
 * `shuffle` option keys which of the Depot's safes is kept and where its loot lies; 0 is the level as drawn. A page
 * draws a fresh key for each match it opens (client/match-recipe.ts), unless it names one (`?shuffle=`).
 */
import { describe, expect, test } from "bun:test";
import { recipeOf } from "../src/client/match-recipe";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { DEPOT, LOOT_SPOTS, SAFE_SPOTS } from "../src/maps/depot";
import { LOOT } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { dealt, NEAR_SAFE } from "../src/sim/heist/shuffle";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import { runTicks } from "./sim-fixtures";

const MAP = parseMap(DEPOT);

function heist(shuffle?: number): Sim {
  const modeOptions = { guardsAi: 0, ...(shuffle === undefined ? {} : { shuffle }) };
  return createMatch({ mode: "heist", map: MAP, seed: 5, options: { modeOptions, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } }).sim;
}

/** Where the safe stands and what lies where. */
function layout(sim: Sim): { safe: number[][]; loot: (string | number)[][] } {
  return {
    safe: sim.world.all(SAFE).map((e) => [e.x, e.y]),
    loot: sim.world
      .all(LOOT)
      .map((e) => [e.def, e.x, e.y])
      .sort((a, b) => String(a).localeCompare(String(b))),
  };
}

const PIECES = LOOT_SPOTS.filter((l) => l.def).map((l) => l.def!).sort();

describe("the heist's shuffle", () => {
  test("0 — and no key at all — is the level as drawn: the first safe, each piece on its own spot", () => {
    for (const sim of [heist(0), heist()]) {
      expect(layout(sim).safe).toEqual([[SAFE_SPOTS[0]!.x, SAFE_SPOTS[0]!.y]]);
      expect(sim.world.all(LOOT).map((e) => [e.def, e.x, e.y])).toEqual(LOOT_SPOTS.filter((l) => l.def).map((l) => [l.def!, l.x, l.y]));
    }
  });

  test("a key keeps one safe and lays every piece out on a spot of the level's, none in the safe's mouth — the same each time it is dealt", () => {
    const safes = new Set<string>();
    const layouts = new Set<string>();
    for (let key = 1; key <= 40; key++) {
      const sim = heist(key);
      const { safe, loot } = layout(sim);
      expect(safe.length).toBe(1);
      safes.add(String(safe[0]));
      layouts.add(JSON.stringify(loot));
      expect(loot.map((l) => l[0]).sort()).toEqual(PIECES);
      for (const [, x, y] of loot) {
        expect(LOOT_SPOTS.some((l) => l.x === x && l.y === y)).toBe(true);
        expect(Math.hypot((x as number) - safe[0]![0]!, (y as number) - safe[0]![1]!)).toBeGreaterThanOrEqual(NEAR_SAFE);
      }
      expect(new Set(loot.map(([, x, y]) => `${x},${y}`)).size).toBe(loot.length);
      expect(layout(heist(key))).toEqual({ safe, loot });
    }
    // Every safe spot comes up, and the loot lies differently from run to run.
    expect(safes.size).toBe(SAFE_SPOTS.length);
    expect(layouts.size).toBeGreaterThan(30);
  });

  test("a restart of the match keeps its run's layout", () => {
    const sim = heist(17);
    const before = layout(sim);
    runTicks(sim, 20);
    sim.reset();
    runTicks(sim, 1);
    expect(layout(sim)).toEqual(before);
  });

  test("its deal is a shuffle: every index once", () => {
    for (const key of [1, 2, 99, 123456789]) expect(dealt(9, key, 7).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("a page's heist", () => {
  test("draws a fresh key for each match it opens — unless the page names one", () => {
    const keys = new Set<number>();
    for (let i = 0; i < 8; i++) {
      const r = recipeOf({}, "heist", MAP, DEFAULT_SETTINGS, false);
      const key = r.options?.modeOptions?.shuffle;
      expect(typeof key === "number" && key > 0 && Number.isInteger(key)).toBe(true);
      keys.add(key!);
    }
    expect(keys.size).toBeGreaterThan(1);
    const named = optionsFromQuery(new URLSearchParams("mode=heist&shuffle=0"));
    expect(named.modeOptions).toEqual({ shuffle: 0 });
    expect(recipeOf(named, "heist", MAP, DEFAULT_SETTINGS, false).options?.modeOptions?.shuffle).toBe(0);
    // Another mode draws nothing.
    expect(recipeOf({}, "tdm", MAP, DEFAULT_SETTINGS, false).options?.modeOptions?.shuffle).toBeUndefined();
  });
});
