/**
 * Dust Valley's ground before anything is built on it: the rocky ridges that
 * wall the valley in (deeper along the north and south), spurs of rock
 * reaching out from them, hardpan (packed earth) and stony patches across the
 * sand, and the wadi — a dry riverbed of cracked mud winding down from the
 * south ridge across the south desert. Rock outcrops in the open desert come last
 * (desert.ts), once the districts have taken their ground.
 */
import * as smath from "../../core/smath";
import { outcrop, patch, ridges, type MapBuilder } from "../builder";

/** The wadi's centre line (tiles), from the south ridge up toward the base's south-east corner. */
export const WADI: readonly (readonly [number, number])[] = [
  [66, 126],
  [63, 118],
  [58, 111],
  [57, 104],
  [60, 96],
  [58, 88],
  [54, 82],
];

export function terrain(b: MapBuilder): void {
  ridges(b, { n: 5.5, s: 5.5, w: 4, e: 4 }, 2.6, 11, "rock");
  // Spurs: the ridges reach into the valley here and there.
  const spurs: readonly [number, number, number, number][] = [
    [84, 5, 6, 1.6],
    [110, 4, 5, 1.2],
    [40, 124, 5, 1.8],
    [138, 125, 6, 1.4],
    [3, 20, 5, 0.7],
    [189, 40, 4, 0.8],
    [3, 110, 5, 0.8],
  ];
  spurs.forEach(([x, y, r, aspect], i) => outcrop(b, x, y, { radius: r, aspect, tall: 0.5, wall: 0.75, material: "rock", lobes: 3, ragged: 0.6 }, 200 + i));
  // Hardpan and grit across the sand: broad patches of packed earth, the odd stony flat.
  const sandy = (x: number, y: number) => b.floorAt(x, y) === "sand";
  const flats: readonly [number, number, number, number][] = [
    [70, 36, 7, 1.8],
    [48, 50, 5, 1],
    [82, 104, 6, 1.4],
    [118, 60, 4, 1],
    [36, 18, 6, 2],
    [100, 12, 5, 1.6],
    [74, 84, 4, 1.2],
  ];
  flats.forEach(([x, y, r, aspect], i) => patch(b, x, y, r, "earth", 300 + i, sandy, aspect));
  // The wadi: a bed of dried, cracked mud winding between sandy banks.
  for (let k = 0; k + 1 < WADI.length; k++) {
    const [ax, ay] = WADI[k]!;
    const [bx, by] = WADI[k + 1]!;
    const n = Math.ceil(smath.hypot(bx - ax, by - ay));
    for (let s = 0; s <= n; s++) patch(b, ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n, 2.6, "earth", 400 + k);
  }
}
