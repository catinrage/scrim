/**
 * The Sandbag Line's models (the model atlas, P7b; life size). Its tiles are the level's own sandbags (the scene's
 * material: courses of bags in a running bond, joining from tile to tile); these are what makes a tile of them a
 * thing somebody stacked by hand: a bag or two laid on top out of line, one slumped against its foot — three
 * dressings, so a line does not repeat —, what shows as it is shot up (bags torn open, the sand run out of them in
 * fans at its foot, one knocked off the top), and the heap it leaves.
 *
 * Frame: the origin on the floor under the tile's middle, x along the line, y across it, z up (m); the tile's top
 * is at 0.95.
 */
import { ball, box, P } from "../model-parts";
import type { MaterialId, ModelDef, PartDef, Point3, Turn } from "../model-types";

/** The berm's top (the sim's: its definition's height), and a bag's half sizes: along it, across, up (m). */
const TOP = 0.95;
const BAG = { l: 0.25, w: 0.15, h: 0.068 } as const;

/**
 * A filled bag lying with its middle at `at`, turned by `turn`: a stuffed pillow (rounder than a box: it sags), and
 * its gathered neck at one end.
 */
export function bag(at: Point3, mat: MaterialId, turn: Partial<Turn>, neck: 1 | -1 = 1): PartDef[] {
  const yaw = turn.yaw ?? 0;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const end = BAG.l - 0.015;
  return [
    ball(at, { mat, r: BAG.l + 0.012, ry: BAG.w + 0.018, rz: BAG.h + 0.004, turn }),
    // Its stitched seam along one side, and the neck where it is tied off.
    ball(P(at.x - n * 0.075, at.y + c * 0.075, at.z + BAG.h * 0.72), { mat: "burlap-torn", r: BAG.l * 0.74, ry: 0.007, rz: 0.01, turn: { yaw } }),
    ball(P(at.x + c * end * neck, at.y + n * end * neck, at.z + 0.012), { mat: "burlap-torn", r: 0.036, ry: 0.052, rz: 0.04, turn: { yaw } }),
  ];
}

/** A bag bulging out of the berm's long side `side` (±1) at `x` along it, `z` up: half of it shows past the face. */
const bulge = (x: number, side: number, z: number, mat: MaterialId, out = 0.07): PartDef => ball(P(x, side * (0.5 - BAG.w + out), z), { mat, r: BAG.l, ry: BAG.w, rz: BAG.h });

/** A fan of sand run out on the floor at (x, y), `r` across, toward `yaw`. */
const spill = (x: number, y: number, r: number, yaw: number): PartDef => ball(P(x, y, 0.004), { mat: "loose-sand", r: r * 1.3, ry: r * 0.85, rz: 0.05, turn: { yaw } });

/**
 * A bag split open on the berm's top at `at`, the split running `yaw`: the dark of the tear, and the sand that has
 * run out of it across the bags toward the side `side` (±1) and over the edge.
 */
const tear = (at: Point3, yaw: number, len: number, side = 1): PartDef[] => [
  ball(P(at.x + 0.03, at.y + side * 0.14, at.z + 0.004), { mat: "loose-sand", r: len * 1.15, ry: 0.19, rz: 0.022, turn: { yaw: yaw * 0.3 } }),
  ball(P(at.x, at.y, at.z + 0.012), { mat: "burlap-torn", r: len, ry: 0.05, rz: 0.016, turn: { yaw } }),
];

/** One laid across the top out of line; bags bulging out of both sides; one slumped against the foot. */
export const SANDBAG_TOP_A: ModelDef = {
  id: "sandbags-top-a",
  vehicle: true,
  parts: [
    bulge(-0.22, 1, 0.34, "burlap"),
    bulge(0.26, -1, 0.61, "burlap-pale", 0.05),
    bulge(-0.05, -1, 0.2, "burlap", 0.09),
    ...bag(P(0.06, -0.03, TOP + BAG.h - 0.02), "burlap-pale", { yaw: 1.32, roll: 0.05 }),
    ...bag(P(-0.2, 0.62, 0.1), "burlap", { yaw: 0.1, roll: -0.5 }, -1),
  ],
};

/** Two on top along the line, the second riding up on the first; the sides bulging; a spill of sand at the foot. */
export const SANDBAG_TOP_B: ModelDef = {
  id: "sandbags-top-b",
  vehicle: true,
  parts: [
    bulge(0.2, 1, 0.47, "burlap-olive", 0.06),
    bulge(-0.26, 1, 0.2, "burlap-pale", 0.1),
    bulge(-0.18, -1, 0.74, "burlap", 0.04),
    ...bag(P(-0.2, 0.1, TOP + BAG.h - 0.02), "burlap", { yaw: 0.08, roll: 0.04 }),
    ...bag(P(0.2, 0.04, TOP + BAG.h + 0.035), "burlap-olive", { yaw: -0.2, pitch: 0.2 }, -1),
    spill(0.22, -0.62, 0.15, 0.4),
  ],
};

/** One on top askew at the end, one fallen flat beside the foot, one leaning on the other side. */
export const SANDBAG_TOP_C: ModelDef = {
  id: "sandbags-top-c",
  vehicle: true,
  parts: [
    bulge(0.24, 1, 0.61, "burlap", 0.05),
    bulge(-0.2, -1, 0.34, "burlap-pale", 0.08),
    bulge(0.22, -1, 0.2, "burlap-olive", 0.1),
    ...bag(P(-0.08, -0.12, TOP + BAG.h - 0.02), "burlap", { yaw: -0.35 }),
    ...bag(P(0.2, -0.7, BAG.h - 0.01), "burlap-pale", { yaw: 0.5 }),
    ...bag(P(-0.24, 0.62, 0.1), "burlap-olive", { yaw: -0.08, roll: -0.55 }),
  ],
};

/**
 * What shows as it is shot up, in the order it comes: a bag split on top, the sand run out of it in a fan at the
 * foot; a second split and its fan; a bag knocked off the top lying in its own sand; a third fan on the other side,
 * a last split, an empty sack hanging off the top.
 */
export const SANDBAG_DAMAGE: ModelDef = {
  id: "sandbags-damage",
  vehicle: true,
  parts: [
    ...tear(P(-0.2, 0.18, TOP), 0.3, 0.13, 1),
    spill(-0.22, 0.78, 0.26, 0.2),
    ...tear(P(0.24, -0.16, TOP), -0.5, 0.11, -1),
    spill(0.3, -0.8, 0.24, -0.5),
    ...bag(P(0.14, 0.92, BAG.h - 0.015), "burlap-pale", { yaw: -0.7 }),
    spill(0.34, 1.12, 0.24, 1.1),
    ...tear(P(0.02, 0.0, TOP), 1.3, 0.15, -1),
    spill(-0.2, -0.9, 0.3, 2.6),
    ...bag(P(-0.3, -1.02, BAG.h - 0.015), "burlap", { yaw: 0.9 }, -1),
    ball(P(-0.4, 0.46, TOP - 0.04), { mat: "burlap-torn", r: 0.14, ry: 0.12, rz: 0.03, turn: { roll: 0.5 } }),
  ],
};

/** The heap it leaves: bags burst and thrown down across each other in a wide fan of their sand, empty sacks among them. */
export const SANDBAG_WRECK: ModelDef = {
  id: "sandbags-wreck",
  vehicle: true,
  parts: [
    ball(P(0, 0, 0.0), { mat: "loose-sand", r: 0.66, ry: 0.58, rz: 0.15 }),
    spill(0.5, 0.32, 0.22, 0.6),
    spill(-0.52, -0.26, 0.24, 3.5),
    ...bag(P(-0.2, 0.1, 0.17), "burlap", { yaw: 0.4, roll: 0.15 }),
    ...bag(P(0.22, -0.16, 0.16), "burlap-pale", { yaw: -0.9, pitch: 0.1 }),
    ...bag(P(0.04, 0.2, 0.27), "burlap-olive", { yaw: 1.5, roll: -0.2 }, -1),
    ...bag(P(0.48, 0.36, 0.07), "burlap", { yaw: 2.3 }),
    ...bag(P(-0.52, -0.38, 0.07), "burlap-pale", { yaw: 0.2 }, -1),
    // Sacks split and empty: flat cloth.
    ball(P(-0.38, 0.52, 0.012), { mat: "burlap", r: 0.24, ry: 0.16, rz: 0.02, turn: { yaw: 1.1 } }),
    ball(P(0.32, -0.58, 0.012), { mat: "burlap-torn", r: 0.22, ry: 0.15, rz: 0.02, turn: { yaw: -0.3 } }),
    ...tear(P(-0.2, 0.1, 0.25), 0.5, 0.1),
  ],
};

/** A plan's bulk: three courses of bags, as a tile of the berm stands when whole. */
export const SANDBAG_GHOST: ModelDef = {
  id: "sandbags-ghost",
  vehicle: true,
  parts: [0, 1, 2, 3, 4, 5, 6].flatMap((course) => [-0.25, 0.25].map((x) => box(x - 0.24, x + 0.24, { mat: "burlap", w: 0.47, h: 0.066, z: 0.068 + course * 0.136, round: 0.06, bevel: 0.05 }))),
};

export const SANDBAG_MODELS: readonly ModelDef[] = [SANDBAG_TOP_A, SANDBAG_TOP_B, SANDBAG_TOP_C, SANDBAG_DAMAGE, SANDBAG_WRECK, SANDBAG_GHOST];
