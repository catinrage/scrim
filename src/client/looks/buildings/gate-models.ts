/**
 * The Team Gate's models (the model atlas, P7b; life size). Shut, its tile is a solid block of the wall (the scene
 * draws it: steel sheet, lit, shadowed and fogged as wall — what a round striking it meets); this is the frame that
 * stands round that block and the leaves that ride on it: a post at each corner of the doorway, proud of the wall's
 * faces, lintels across them and ties over the top; two leaves — a skin on each face of the block and a deck over
 * each half of its top, striped black and yellow, a panel in its side's colour — which slide apart along the wall
 * as it opens (the model's `action`: client/build/draw-gate.ts), and a warning lamp on each post (its `light`).
 *
 * Its frame is turned a quarter from the building's (its look's `yaw`): x along the WALL (the way the leaves slide),
 * y through the doorway, z up (m); the origin on the floor under the doorway's middle. Parts in the order it goes
 * up: posts, lintels, ties, the leaves' skins, their decks, the stripes, the lamps.
 */
import { box, P } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The wall's height, how far the posts stand out of its faces, how far a leaf slides (m). */
export const GATE = { top: 2.2, proud: 0.56, slide: 0.47, head: 2.5 } as const;

/** One leaf: the half of the doorway from x0 to x1, sliding `dir` (−1 toward −x, 1 toward +x) as the gate opens. */
function leaf(x0: number, x1: number, dir: 1 | -1): PartDef[] {
  // (`action` slides a part back along −x by its travel: the other leaf's is negative.)
  const travel = -dir * GATE.slide;
  const mid = (x0 + x1) / 2;
  const slide = (mat: MaterialId, o: Partial<Parameters<typeof box>[2]>): PartDef => box(x0 + 0.005, x1 - 0.005, { mat, w: 0.012, h: 1.06, z: 1.1, bevel: 0.006, anim: "action", travel, ...o });
  return [
    // A skin on each face of the block, ribbed; a warning band across each at chest height.
    slide("galvanised", { y: -0.513, detail: "ribs", n: 6 }),
    slide("galvanised", { y: 0.513, detail: "ribs", n: 6 }),
    slide("paint-yellow", { y: -0.527, h: 0.07, z: 1.25, w: 0.004 }),
    slide("paint-yellow", { y: 0.527, h: 0.07, z: 1.25, w: 0.004 }),
    // Its deck over the block's top, and what is painted on it: two black bars on yellow, a panel in its side's colour.
    box(x0 + 0.005, x1 - 0.005, { mat: "galvanised", w: 0.5, h: 0.008, z: GATE.top + 0.008, bevel: 0.006, anim: "action", travel }),
    box(x0 + 0.03, x1 - 0.03, { mat: "paint-yellow", w: 0.16, h: 0.003, z: GATE.top + 0.019, bevel: 0.003, anim: "action", travel }),
    { ...box(-0.19, 0.19, { mat: "paint-black", w: 0.035, h: 0.003, bevel: 0.003, anim: "action", travel, turn: { yaw: dir * 0.78 } }), at: P(mid - dir * 0.09, 0, GATE.top + 0.022) },
    { ...box(-0.19, 0.19, { mat: "paint-black", w: 0.035, h: 0.003, bevel: 0.003, anim: "action", travel, turn: { yaw: dir * 0.78 } }), at: P(mid + dir * 0.11, 0, GATE.top + 0.022) },
    box(mid - 0.14, mid + 0.14, { mat: "livery", w: 0.1, y: 0.34, h: 0.003, z: GATE.top + 0.019, bevel: 0.003, anim: "action", travel }),
    box(mid - 0.14, mid + 0.14, { mat: "livery", w: 0.1, y: -0.34, h: 0.003, z: GATE.top + 0.019, bevel: 0.003, anim: "action", travel }),
  ];
}

const CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export const GATE_MODEL: ModelDef = {
  id: "team-gate",
  vehicle: true,
  parts: [
    // A post at each corner of the doorway, proud of the wall's faces; a base plate under each.
    ...CORNERS.map(([sx, sy]) => post(sx * 0.5, sy * GATE.proud, 0, GATE.head, 0.045, "paint-grey")),
    ...CORNERS.map(([sx, sy]) => box(sx * 0.5 - 0.09, sx * 0.5 + 0.09, { mat: "gunmetal", w: 0.09, y: sy * (GATE.proud + 0.01), h: 0.012, z: 0.012, bevel: 0.006 })),
    // The lintels across each face, the leaves' track; ties over the wall's top at each side.
    box(-0.56, 0.56, { mat: "gunmetal", w: 0.035, y: -GATE.proud, h: 0.05, z: GATE.head - 0.08, bevel: 0.012 }),
    box(-0.56, 0.56, { mat: "gunmetal", w: 0.035, y: GATE.proud, h: 0.05, z: GATE.head - 0.08, bevel: 0.012 }),
    rod(P(-0.5, -GATE.proud, GATE.head - 0.06), P(-0.5, GATE.proud, GATE.head - 0.06), 0.03, "paint-grey"),
    rod(P(0.5, -GATE.proud, GATE.head - 0.06), P(0.5, GATE.proud, GATE.head - 0.06), 0.03, "paint-grey"),
    // The two leaves.
    ...leaf(-0.5, 0, -1),
    ...leaf(0, 0.5, 1),
    // A warning lamp on each post's head: its cage, and the lamp in it.
    ...CORNERS.flatMap(([sx, sy]) => [
      turned(P(sx * 0.5, sy * GATE.proud, GATE.head + 0.03), 0.04, 0.04, 0.03, "black", {}, { bevel: 0.01 }),
      turned(P(sx * 0.5, sy * GATE.proud, GATE.head + 0.085), 0.03, 0.03, 0.03, "glow-amber", {}, { bevel: 0.012, anim: "light" }),
    ]),
  ],
};

/** Its wreck: the posts thrown down, a leaf lying buckled where the doorway was and the other leaning on a stump of post. */
export const GATE_WRECK: ModelDef = {
  id: "team-gate-wreck",
  vehicle: true,
  parts: [
    post(-0.5, -GATE.proud, 0, 0.7, 0.045, "paint-grey"),
    rod(P(-0.44, 0.5, 0.05), P(0.7, 1.1, 0.05), 0.045, "paint-grey"),
    rod(P(0.5, -0.6, 0.05), P(1.2, -0.2, 0.05), 0.045, "paint-grey"),
    rod(P(0.46, 0.56, 0.05), P(-0.1, -0.96, 0.05), 0.045, "paint-grey"),
    turned(P(0.06, 0.1, 0.06), 0.52, 0.26, 0.012, "galvanised", { yaw: 0.5, roll: 0.14, pitch: 0.05 }, { bevel: 0.006, detail: "ribs", n: 6 }),
    turned(P(-0.5, -0.3, 0.36), 0.5, 0.25, 0.012, "galvanised", { yaw: -0.4, roll: 1.0 }, { bevel: 0.006, detail: "ribs", n: 6 }),
    turned(P(0.34, -0.5, 0.03), 0.3, 0.16, 0.004, "paint-yellow", { yaw: 1.1 }, { bevel: 0.003 }),
    turned(P(-0.2, 0.7, 0.03), 0.56, 0.035, 0.05, "gunmetal", { yaw: 0.2 }, { bevel: 0.012 }),
    turned(P(0.7, 0.36, 0.035), 0.04, 0.04, 0.03, "black", { yaw: 0.6 }, { bevel: 0.01 }),
    turned(P(-0.78, 0.4, 0.035), 0.04, 0.04, 0.03, "black", { yaw: 0.2 }, { bevel: 0.01 }),
    turned(P(0.16, 0.16, 0.08), 0.14, 0.1, 0.003, "livery", { yaw: 0.5, roll: 0.14 }, { bevel: 0.003 }),
  ],
};

export const GATE_MODELS: readonly ModelDef[] = [GATE_MODEL, GATE_WRECK];
