/**
 * The Sandbag Line's models (the model atlas, P7b; life size). Its tiles are the level's own sandbags (the scene's
 * material: courses of bags in a running bond, joining from tile to tile); these are what makes a tile of them a
 * thing somebody stacked by hand, and they join along the line as the tiles do: the bottom course pushed out at the
 * foot by the weight on it, a crest of bags laid along the top — three dressings, so a line does not repeat: two in
 * line, one laid across them, one slumped off to the side —, what shows as it is shot up (bags split, the sand run
 * out of them, bags knocked off the crest, empty sacks), and the heap it leaves.
 *
 * Frame: the origin on the floor under the tile's middle, x along the line, y across it, z up (m); the tile's top
 * is at 0.95. Parts in the order they are laid: the crest first (it rises with the tile), the foot last.
 */
import { ball, box, P } from "../model-parts";
import type { MaterialId, ModelDef, PartDef, Point3, Turn } from "../model-types";
import { turned } from "./model-kit";

/** The berm's top (the sim's: its definition's height), and a bag's half sizes: along it, across, up (m). */
const TOP = 0.95;
const BAG = { l: 0.25, w: 0.155, h: 0.07 } as const;
/** Where a bag on the crest lies: sunk a little into the bags under it. */
const CREST = TOP + BAG.h - 0.02;

/**
 * A filled bag lying with its middle at `at`, turned by `turn`: a pillow — its outline a rounded rectangle, as the
 * level's own bags are, its filling domed over that —, the stitched seam along one side and its gathered neck.
 */
export function bag(at: Point3, mat: MaterialId, turn: Partial<Turn>, neck: 1 | -1 = 1): PartDef[] {
  const yaw = turn.yaw ?? 0;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const end = BAG.l - 0.02;
  return [
    // (The slab shows at its corners only: the filling's dome covers the rest of it.)
    turned(P(at.x, at.y, at.z - BAG.h * 0.45), BAG.l, BAG.w, BAG.h * 0.55, mat, turn, { round: 0.12, bevel: 0.05 }),
    ball(P(at.x, at.y, at.z - BAG.h * 0.25), { mat, r: BAG.l * 0.99, ry: BAG.w * 0.98, rz: BAG.h * 1.25, turn }),
    ball(P(at.x - n * 0.075, at.y + c * 0.075, at.z + BAG.h * 0.72), { mat: "burlap-torn", r: BAG.l * 0.7, ry: 0.006, rz: 0.01, turn: { yaw } }),
    ball(P(at.x + c * end * neck, at.y + n * end * neck, at.z + 0.01), { mat: "burlap-torn", r: 0.034, ry: 0.05, rz: 0.036, turn: { yaw } }),
  ];
}

/** The dark of the crease a bag at (x, y) lies in on the berm's top: what makes it sit on the bags under it, not float over them. */
const crease = (x: number, y: number, yaw: number): PartDef => turned(P(x, y, TOP + 0.004), BAG.l + 0.03, BAG.w + 0.03, 0, "burlap-torn", { yaw }, { round: 0.13, bevel: 0.03 });

/** A bag laid on the crest at (x, y), turned `yaw`, `up` m above the first of them: itself and its crease. */
const laid = (x: number, y: number, mat: MaterialId, yaw: number, neck: 1 | -1 = 1, up = 0, lean: Partial<Turn> = {}): PartDef[] => {
  const at = P(x, y, CREST + up);
  return [...(up > 0 ? [] : [crease(x, y, yaw)]), ...bag(at, mat, { ...lean, yaw }, neck)];
};

/**
 * The bottom course at `x` along the berm's long side `side` (±1), pushed out past its face by the weight on it: a
 * bag half out of the wall. (One part: its outline is what shows.)
 */
const foot = (x: number, side: number, mat: MaterialId, out = 0.09): PartDef => turned(P(x, side * (0.5 - BAG.w + out), BAG.h), BAG.l - 0.01, BAG.w, BAG.h, mat, {}, { round: 0.11, bevel: 0.07 });

/** A bag bulging out of the berm's long side `side` at `x` along it, `z` up: sagging between its neighbours. */
const bulge = (x: number, side: number, z: number, mat: MaterialId, out = 0.05): PartDef => ball(P(x, side * (0.5 - BAG.w + out), z), { mat, r: BAG.l, ry: BAG.w, rz: BAG.h });

/** The foot of a tile, both sides: two bags a side in the colours `mats` (the line's own bond: they meet end to end). */
const feet = (mats: readonly [MaterialId, MaterialId, MaterialId, MaterialId]): PartDef[] => [foot(-0.25, 1, mats[0]), foot(0.25, 1, mats[1], 0.075), foot(-0.25, -1, mats[2], 0.08), foot(0.25, -1, mats[3])];

/** A fan of sand run out on the floor at (x, y), `r` across, toward `yaw`. */
const spill = (x: number, y: number, r: number, yaw: number): PartDef => ball(P(x, y, 0.004), { mat: "loose-sand", r: r * 1.3, ry: r * 0.85, rz: 0.045, turn: { yaw } });

/**
 * A bag split open on the crest at (x, y), the split running `yaw`: the dark of the tear, and the sand that has run
 * out of it down the berm's side `side` (±1).
 */
const tear = (x: number, y: number, yaw: number, len: number, side: number): PartDef[] => [
  ball(P(x + 0.02, y + side * 0.2, TOP + 0.012), { mat: "loose-sand", r: len * 1.1, ry: 0.2, rz: 0.03, turn: { yaw: yaw * 0.3 } }),
  ball(P(x, y, CREST + BAG.h * 0.85), { mat: "burlap-torn", r: len, ry: 0.035, rz: 0.02, turn: { yaw } }),
];

/** An emptied sack: cloth lying crumpled at `at`, turned `turn`. */
const sack = (at: Point3, turn: Partial<Turn>, mat: MaterialId = "burlap"): PartDef => ball(at, { mat, r: 0.19, ry: 0.12, rz: 0.022, turn });

/** Two on the crest in line, a little out of true; one bulging from the side. */
export const SANDBAG_TOP_A: ModelDef = {
  id: "sandbags-top-a",
  vehicle: true,
  parts: [
    ...laid(-0.25, 0.02, "burlap", 0.05),
    ...laid(0.26, -0.03, "burlap-olive", -0.09, -1),
    bulge(-0.05, -1, 0.5, "burlap-pale"),
    ...feet(["burlap", "burlap-pale", "burlap-olive", "burlap"]),
  ],
};

/** Two on the crest and a third laid across them, riding up; a bulge on the other side. */
export const SANDBAG_TOP_B: ModelDef = {
  id: "sandbags-top-b",
  vehicle: true,
  parts: [
    ...laid(-0.26, -0.02, "burlap-pale", -0.04, -1),
    ...laid(0.25, 0.03, "burlap", 0.07),
    ...laid(0.02, 0.0, "burlap", 1.42, 1, BAG.h * 1.7, { roll: 0.06 }),
    bulge(0.18, 1, 0.34, "burlap"),
    ...feet(["burlap-pale", "burlap", "burlap", "burlap-olive"]),
  ],
};

/** One on the crest in line, its neighbour slumped half off it toward the side; a bulge. */
export const SANDBAG_TOP_C: ModelDef = {
  id: "sandbags-top-c",
  vehicle: true,
  parts: [
    ...laid(-0.24, 0.0, "burlap", 0.03),
    ...laid(0.24, 0.17, "burlap-pale", 0.32, 1, 0, { roll: 0.22 }),
    bulge(-0.2, -1, 0.62, "burlap"),
    bulge(0.22, 1, 0.3, "burlap-olive", 0.06),
    ...feet(["burlap", "burlap-olive", "burlap-pale", "burlap"]),
  ],
};

/**
 * What shows as it is shot up, in the order it comes: a bag split on the crest and its sand run down the side; a fan
 * of that sand at the foot; a bag knocked off the crest lying at the foot; a second split and its fan; an emptied
 * sack hanging off the top; a second bag down, on the other side, in its own sand.
 */
export const SANDBAG_DAMAGE: ModelDef = {
  id: "sandbags-damage",
  vehicle: true,
  parts: [
    ...tear(-0.22, 0.03, 0.35, 0.15, 1),
    spill(-0.24, 0.8, 0.26, 0.2),
    ...bag(P(0.18, 0.93, BAG.h - 0.01), "burlap", { yaw: -0.6, roll: 0.1 }),
    ...tear(0.24, -0.04, -0.5, 0.13, -1),
    spill(0.3, -0.82, 0.25, -0.5),
    sack(P(-0.36, 0.47, TOP - 0.04), { yaw: 0.3, roll: 0.9 }),
    spill(0.34, 1.16, 0.2, 1.1),
    ...bag(P(-0.26, -0.98, BAG.h - 0.01), "burlap-olive", { yaw: 0.8 }, -1),
    spill(-0.3, -1.2, 0.24, 2.6),
    sack(P(0.4, -0.45, TOP - 0.03), { yaw: -0.5, roll: -0.8 }, "burlap-olive"),
  ],
};

/** The heap it leaves: bags burst and thrown down across each other in a wide fan of their sand, empty sacks among them. */
export const SANDBAG_WRECK: ModelDef = {
  id: "sandbags-wreck",
  vehicle: true,
  parts: [
    // The sand of them, run together: three lobes of it, and fans out from under.
    ball(P(-0.12, 0.06, 0), { mat: "loose-sand", r: 0.5, ry: 0.42, rz: 0.17, turn: { yaw: 0.4 } }),
    ball(P(0.3, -0.16, 0), { mat: "loose-sand", r: 0.4, ry: 0.3, rz: 0.12, turn: { yaw: -0.5 } }),
    ball(P(0.1, 0.38, 0), { mat: "loose-sand", r: 0.34, ry: 0.26, rz: 0.1, turn: { yaw: 1.2 } }),
    spill(0.56, 0.36, 0.2, 0.6),
    spill(-0.56, -0.3, 0.22, 3.5),
    ...bag(P(-0.22, 0.1, 0.18), "burlap", { yaw: 0.4, roll: 0.15 }),
    ...bag(P(0.22, -0.16, 0.17), "burlap-pale", { yaw: -0.9, pitch: 0.1 }),
    ...bag(P(0.04, 0.2, 0.29), "burlap-olive", { yaw: 1.5, roll: -0.2 }, -1),
    ...bag(P(0.5, 0.38, 0.07), "burlap", { yaw: 2.3 }),
    ...bag(P(-0.54, -0.4, 0.07), "burlap-pale", { yaw: 0.2 }, -1),
    // Sacks split and empty: flat cloth; the dark of a tear on the one on top.
    sack(P(-0.42, 0.56, 0.02), { yaw: 1.1 }),
    sack(P(0.36, -0.62, 0.02), { yaw: -0.3 }, "burlap-olive"),
    ball(P(0.04, 0.2, 0.355), { mat: "burlap-torn", r: 0.12, ry: 0.03, rz: 0.02, turn: { yaw: 1.2 } }),
  ],
};

/** A plan's bulk: seven courses of bags, as a tile of the berm stands when whole. */
export const SANDBAG_GHOST: ModelDef = {
  id: "sandbags-ghost",
  vehicle: true,
  parts: [0, 1, 2, 3, 4, 5, 6].flatMap((course) => [-0.25, 0.25].map((x) => box(x - 0.24, x + 0.24, { mat: "burlap", w: 0.47, h: 0.066, z: 0.068 + course * 0.136, round: 0.06, bevel: 0.05 }))),
};

export const SANDBAG_MODELS: readonly ModelDef[] = [SANDBAG_TOP_A, SANDBAG_TOP_B, SANDBAG_TOP_C, SANDBAG_DAMAGE, SANDBAG_WRECK, SANDBAG_GHOST];
