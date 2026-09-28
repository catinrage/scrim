/**
 * Props throw shadows from lights (lead, M6; PLAN §3 "Point, cone and flash
 * lights, which all cast shadows", §8.1 "each flash throws the palm's
 * shadow"): the frame's casters cut each light's occlusion row — a prop at
 * least as tall as the light stops it, a lower one becomes its low run — and
 * the eye's row (the sim's line of sight) never sees them.
 */
import { describe, expect, test } from "bun:test";
import { casterCut, occlusionRows, type Reach, type RowCaster } from "../src/client/sight";
import { OCC_ANGLES } from "../src/render/occlusion-layout";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

const OPEN = new GameMap(
  parseMap({
    id: "open",
    name: "Open",
    map: ["HHHHHHHHHHHHHHHHHHHH", "HA................BH", "H..................H", "H..................H", "H..................H", "HHHHHHHHHHHHHHHHHHHH"],
  }),
);

const open = (hard: number): Reach => ({ hard, near: hard, far: hard, height: 0 });
const TRUNK: RowCaster = { x: 5, y: 0, top: 4.5, radius: 0.17 };
const BARREL: RowCaster = { x: 4, y: 0, top: 0.92, radius: 0.3 };

describe("props in the light rows", () => {
  test("a palm trunk taller than the light stops it where the ray meets the trunk", () => {
    const r = casterCut(open(10), 0, 0, 1, 0, 1.45, [TRUNK]);
    expect(r.hard).toBeCloseTo(5 - 0.17, 5);
    expect(r.height).toBe(0);
    // A ray that misses the trunk goes on.
    expect(casterCut(open(10), 0, 0, 0, 1, 1.45, [TRUNK]).hard).toBe(10);
  });

  test("a barrel lower than the light becomes the low run it throws its shadow beyond", () => {
    const r = casterCut(open(10), 0, 0, 1, 0, 1.45, [BARREL]);
    expect(r.hard).toBe(10);
    expect(r.near).toBeCloseTo(3.7, 5);
    expect(r.far).toBeCloseTo(4.3, 5);
    expect(r.height).toBeCloseTo(0.92, 5);
    // A crate's run nearer the light keeps its place; a barrel nearer than it takes it.
    const crate: Reach = { hard: 10, near: 2, far: 3, height: 0.95 };
    expect(casterCut({ ...crate }, 0, 0, 1, 0, 1.45, [BARREL])).toEqual(crate);
    expect(casterCut({ hard: 10, near: 6, far: 7, height: 0.95 }, 0, 0, 1, 0, 1.45, [BARREL]).near).toBeCloseTo(3.7, 5);
  });

  test("a trunk beyond the first wall changes nothing; a trunk before a low run ends the run", () => {
    expect(casterCut(open(3), 0, 0, 1, 0, 1.45, [TRUNK])).toEqual(open(3));
    const r = casterCut({ hard: 10, near: 4.9, far: 6, height: 0.95 }, 0, 0, 1, 0, 1.45, [TRUNK]);
    for (const v of [r.hard, r.near, r.far]) expect(v).toBeCloseTo(5 - 0.17, 9);
    expect(r.height).toBe(0);
  });

  test("a light inside a prop's circle ignores it", () => {
    expect(casterCut(open(10), 5, 0, 1, 0, 1.45, [TRUNK])).toEqual(open(10));
  });

  test("occlusionRows cuts the light rows with the casters, and the eye's row with the thin posts among them only", () => {
    const lamp = { x: 3.5, y: 2.5, z: 1.8, radius: 9, shadowRow: 1 };
    const palm: RowCaster = { x: 7.5, y: 2.5, top: 4.5, radius: 0.2 };
    const barrel: RowCaster = { x: 7.5, y: 2.5, top: 0.92, radius: 0.32 };
    const eye = { x: 3.5, y: 2.5 };
    const east = OCC_ANGLES / 2;
    const without = occlusionRows(OPEN, eye, [], [lamp]);
    const withPalm = occlusionRows(OPEN, eye, [], [lamp], [palm]);
    expect(without[(OCC_ANGLES + east) * 4]).toBeCloseTo(9, 3);
    expect(withPalm[(OCC_ANGLES + east) * 4]).toBeCloseTo(4 - 0.2, 1);
    // The palm's trunk stops sight as it stops the sim's line of sight (fix round: GameMap.stems); a barrel does not.
    expect(withPalm[east * 4]).toBeCloseTo(4 - 0.2, 1);
    expect(occlusionRows(OPEN, eye, [], [lamp], [barrel])[east * 4]).toBe(without[east * 4]!);
  });
});
