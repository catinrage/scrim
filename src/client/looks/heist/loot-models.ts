/**
 * The loot lying about the depot besides the safe's bag (sim/content/heist.ts: the cash box, the jewel case, the gold
 * crate) — models in the loot bag's frame: the origin on the floor under the middle, the length along x. Each drawn a
 * little larger than life (client/looks/heist/looks.ts LOOT_LOOKS), so it reads from the camera's height.
 *
 * APPEND ONLY.
 */
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/**
 * A petty-cash box: grey pressed steel, its lid's seam round it a hand's width up, a black carry handle folded on top
 * between its two lugs, a brass lock at its front, and a corner of banknotes caught in the lid.
 */
const CASH_BOX: ModelDef = {
  id: "cash-box",
  rest: { roll: 0 },
  parts: [
    box(-0.15, 0.15, { mat: "paint-grey", w: 0.11, h: 0.055, z: 0.055, round: 0.012, bevel: 0.006 }),
    box(-0.152, 0.152, { mat: "gunmetal", w: 0.112, h: 0.004, z: 0.082, round: 0.012 }),
    disc(P(-0.06, 0, 0.111), { mat: "black", r: 0.009, h: 0.005 }),
    disc(P(0.06, 0, 0.111), { mat: "black", r: 0.009, h: 0.005 }),
    tube(-0.06, 0.06, { mat: "black", r: 0.007, z: 0.118, solid: true, caps: "round" }),
    disc(P(0.125, 0, 0.111), { mat: "brass", r: 0.014, h: 0.002 }),
    box(-0.02, 0.05, { mat: "paint-green", w: 0.02, h: 0.003, y: -0.105, z: 0.083, turn: { yaw: 0.25 } }),
  ],
};

/** A brass clasp on the jewel case's front (at x), a little proud of the leather. */
const clasp = (x: number): PartDef => box(x - 0.016, x + 0.016, { mat: "brass", w: 0.012, h: 0.012, y: 0.091, z: 0.062, round: 0.004, bevel: 0.002 });

/**
 * A jeweller's case: black leather over a rounded box, stitched round its lid, two brass clasps on its front and a
 * leather handle on top; set into the lid, a little window of glass with a glint of what lies on the velvet.
 */
const JEWEL_CASE: ModelDef = {
  id: "jewel-case",
  rest: { roll: 0 },
  parts: [
    box(-0.14, 0.14, { mat: "leather", w: 0.09, h: 0.045, z: 0.045, round: 0.022, bevel: 0.008 }),
    box(-0.142, 0.142, { mat: "black", w: 0.092, h: 0.003, z: 0.062, round: 0.022 }),
    clasp(-0.07),
    clasp(0.07),
    tube(-0.05, 0.05, { mat: "leather", r: 0.008, z: 0.098, solid: true, caps: "round" }),
    box(-0.07, 0.07, { mat: "glass", w: 0.042, z: 0.0905, round: 0.008 }),
    disc(P(-0.02, 0.01, 0.091), { mat: "brass", r: 0.01, h: 0.002 }),
    disc(P(0.025, -0.012, 0.091), { mat: "steel", r: 0.007, h: 0.002 }),
  ],
};

/** A slat across the crate's open top (at x), a rough board. */
const slat = (x: number): PartDef => box(x - 0.03, x + 0.03, { mat: "wood", w: 0.175, h: 0.008, z: 0.262, bevel: 0.003 });

/** A gold bar lying on the straw (at x, y), turned `yaw`: the trapezoid of a cast ingot. */
const bar = (x: number, y: number, yaw: number): PartDef => box(x - 0.055, x + 0.055, { mat: "brass", w: 0.026, w1: 0.026, h: 0.012, y, z: 0.248, round: 0.004, bevel: 0.006, turn: { yaw } });

/**
 * A crate of gold: rough boards nailed round it, two slats across its open top and between them, on the straw, the cast
 * bars — heavy: whoever carries it is slow, and heard.
 */
const GOLD_CRATE: ModelDef = {
  id: "gold-crate",
  rest: { roll: 0 },
  parts: [
    box(-0.25, 0.25, { mat: "wood", w: 0.17, h: 0.12, z: 0.12, bevel: 0.01 }),
    // The boards' seams round its sides, and its corner posts.
    box(-0.252, 0.252, { mat: "black", w: 0.172, h: 0.003, z: 0.08 }),
    box(-0.252, 0.252, { mat: "black", w: 0.172, h: 0.003, z: 0.16 }),
    ...[-1, 1].flatMap((i) => [-1, 1].map((j) => box(i * 0.235 - 0.018, i * 0.235 + 0.018, { mat: "wood", w: 0.018, h: 0.128, y: j * 0.155, z: 0.128, bevel: 0.004 }))),
    // Inside: the straw, and the bars on it.
    box(-0.23, 0.23, { mat: "sand", w: 0.15, h: 0.004, z: 0.238 }),
    bar(-0.08, -0.05, 0.08),
    bar(-0.08, 0.05, -0.05),
    bar(0.07, 0, 0.12),
    slat(-0.18),
    slat(0.18),
  ],
};

/** The loot's models, in the registry's order. */
export const LOOT_MODELS: readonly ModelDef[] = [CASH_BOX, JEWEL_CASE, GOLD_CRATE];
