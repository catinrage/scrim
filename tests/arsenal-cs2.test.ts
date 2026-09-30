/**
 * One CS2 conversion for every family of the Phase 3 arsenal (content/arsenal/cs2.ts, the lead's decision): a gun's
 * run speed from CS2's units a second (5 − 0.012 × (250 − u)) and its falloff per 10 m from CS2's range modifier
 * (r^1.34, the rifles' scale). Each gun below is held to CS2's numbers through it — the shotguns' run speeds too
 * (their falloff is their own model: full damage to a falloff start, then gone fast). Today's guns (the Carbine,
 * the Longshot, the Sidearm, the Scattergun) keep their own numbers: the golden master is theirs.
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { falloff, speed } from "../src/sim/content/arsenal/cs2";
import { fireOf } from "../src/sim/items/modes";
import type { HitscanAction } from "../src/sim/items/types";

/** CS2's movement speed (units/s) and range modifier of each gun (null: its falloff is not CS2's). */
const CS2: Readonly<Record<string, readonly [number, number | null]>> = {
  // Pistols.
  "glock-18": [240, 0.85],
  "usp-s": [240, 0.99],
  p2000: [240, 0.91],
  p250: [240, 0.85],
  "five-seven": [240, 0.81],
  "tec-9": [240, 0.831],
  "cz75-auto": [240, 0.85],
  deagle: [230, 0.81],
  "r8-revolver": [220, 0.94],
  // SMGs.
  mac10: [240, 0.8],
  mp9: [240, 0.87],
  mp7: [220, 0.85],
  mp5sd: [235, 0.85],
  ump45: [230, 0.75],
  p90: [230, 0.86],
  bizon: [240, 0.8],
  // Rifles.
  ak47: [215, 0.98],
  m4a4: [225, 0.97],
  m4a1s: [225, 0.99],
  galil: [215, 0.98],
  famas: [220, 0.96],
  sg553: [210, 0.98],
  aug: [220, 0.98],
  f2000: [225, 0.97],
  // Snipers.
  ssg08: [230, 0.98],
  awp: [200, 0.99],
  g3sg1: [215, 0.98],
  scar20: [215, 0.98],
  // Shotguns: CS2's speeds; their falloff is their own.
  nova: [220, null],
  xm1014: [215, null],
  sawedoff: [210, null],
  mag7: [225, null],
  // Heavies.
  m249: [195, 0.97],
  negev: [150, 0.97],
};

describe("one CS2 conversion for every family", () => {
  test("the formulas: 250 u/s is the knife's 5 m/s, 0.012 m/s a unit; a range modifier to the 1.34th per 10 m", () => {
    expect([speed(250), speed(240), speed(230), speed(225), speed(220), speed(215), speed(200)]).toEqual([5, 4.88, 4.76, 4.7, 4.64, 4.58, 4.4]);
    expect([falloff(0.99), falloff(0.98), falloff(0.97), falloff(0.94), falloff(0.91), falloff(0.85), falloff(0.81)]).toEqual([0.987, 0.973, 0.96, 0.92, 0.881, 0.804, 0.754]);
  });

  test("every gun's run speed and falloff are CS2's through it", () => {
    for (const [id, [units, range]] of Object.entries(CS2)) {
      const def = ITEMS.get(id);
      const f = def.fire as HitscanAction;
      expect({ id, speed: def.runSpeed }).toEqual({ id, speed: speed(units) });
      if (range !== null) expect({ id, falloff: f.falloff }).toEqual({ id, falloff: falloff(range) });
    }
  });

  test("by family: the pistols 4.88 (the Desert Eagle 4.76, the R8 4.64), the AWP 4.4, the shotguns 4.52–4.7", () => {
    const run = (id: string) => ITEMS.get(id).runSpeed;
    expect(["glock-18", "usp-s", "p2000", "p250", "five-seven", "tec-9", "cz75-auto", "deagle", "r8-revolver"].map(run)).toEqual([4.88, 4.88, 4.88, 4.88, 4.88, 4.88, 4.88, 4.76, 4.64]);
    expect(["ssg08", "awp", "g3sg1", "scar20"].map(run)).toEqual([4.76, 4.4, 4.58, 4.58]);
    expect(["nova", "xm1014", "sawedoff", "mag7"].map(run)).toEqual([4.64, 4.58, 4.52, 4.7]);
  });

  test("a mode's own falloff is converted too: the USP-S bare (0.95) and the M4A1-S bare (0.97)", () => {
    const bare = (id: string) => (fireOf(ITEMS.get(id), { mode: 1 }) as HitscanAction).falloff;
    expect(bare("usp-s")).toBe(falloff(0.95));
    expect(bare("m4a1s")).toBe(falloff(0.97));
  });

  test("the shotguns keep their own falloff (a falloff start, then gone fast)", () => {
    for (const id of ["nova", "xm1014", "sawedoff", "mag7"]) {
      const f = ITEMS.get(id).fire as HitscanAction;
      expect({ id, start: f.falloffStart > 0, steep: f.falloff < 0.5 }).toEqual({ id, start: true, steep: true });
    }
  });

  test("today's guns keep their own numbers", () => {
    const own = (id: string) => [ITEMS.get(id).runSpeed, (ITEMS.get(id).fire as HitscanAction).falloff];
    expect([own("carbine"), own("longshot"), own("sidearm"), own("scattergun")]).toEqual([
      [4.7, 0.96],
      [4.4, 0.99],
      [4.9, 0.9],
      [4.6, 0.35],
    ]);
  });
});
