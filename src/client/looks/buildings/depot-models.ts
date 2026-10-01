/**
 * The Supply Depot's models (the model atlas, P7b; life size; made of the materials there are): a forward dump of
 * ammunition on two pallets — on the left a long olive crate and another on it under a canvas tarp lashed down with
 * two ropes, a patch in its side's colour and three stencilled rounds on the cloth; on the right two timber crates
 * with what is being handed out on them: a case of belts open to the brass, three ammunition cans in a row, a tray
 * of grenades, and a tall crate whose lid is knocked up each time the depot hands something out (`anim` action).
 *
 * Its parts are written in the order it goes up: pallets, the bottom crates, what stands on them, the tarp, its
 * ropes and its marks. Frame: the origin on the floor under its middle, x along its length, y right, z up (m).
 */
import { ball, box, P } from "../model-parts";
import type { ModelDef } from "../model-types";
import { slab, turned } from "./model-kit";

export const DEPOT_MODEL: ModelDef = {
  id: "supply-depot",
  vehicle: true,
  parts: [
    // Two pallets.
    box(-0.94, -0.02, { mat: "wood", w: 0.46, h: 0.04, z: 0.04, bevel: 0.008, detail: "ribs", n: 6 }),
    box(0.02, 0.94, { mat: "birch", w: 0.46, h: 0.04, z: 0.04, bevel: 0.008, detail: "ribs", n: 6 }),
    // The left stack: a long crate, a second on it laid a little askew.
    box(-0.9, -0.08, { mat: "paint-olive", w: 0.41, h: 0.2, z: 0.28, bevel: 0.02 }),
    turned(P(-0.5, 0.02, 0.65), 0.36, 0.33, 0.17, "paint-green", { yaw: 0.07 }, { bevel: 0.02 }),
    // The right stack: two timber crates side by side.
    box(0.06, 0.9, { mat: "wood", w: 0.2, y: -0.22, h: 0.2, z: 0.28, bevel: 0.015 }),
    box(0.06, 0.9, { mat: "birch", w: 0.2, y: 0.22, h: 0.2, z: 0.28, bevel: 0.015 }),
    // On them, in front: a case of belts open to the brass, three ammunition cans and their handles.
    box(0.5, 0.88, { mat: "paint-olive", w: 0.17, y: 0.23, h: 0.08, z: 0.56, bevel: 0.012 }),
    box(0.53, 0.85, { mat: "brass", w: 0.14, y: 0.23, h: 0.012, z: 0.645, detail: "ribs", n: 16 }),
    ...[0, 1, 2].map((i) => box(0.09 + i * 0.13, 0.2 + i * 0.13, { mat: "paint-green", w: 0.15, y: 0.23, h: 0.1, z: 0.58, bevel: 0.012 })),
    ...[0, 1, 2].map((i) => box(0.13 + i * 0.13, 0.16 + i * 0.13, { mat: "steel", w: 0.05, y: 0.23, h: 0.008, z: 0.688, bevel: 0.004 })),
    // Behind them: a tray of grenades, and two crates stacked, the top one's lid loose over its brass.
    box(0.62, 0.9, { mat: "paint-olive", w: 0.13, y: -0.24, h: 0.045, z: 0.525, bevel: 0.01 }),
    ...[0, 1, 2, 3].map((i) => ball(P(0.69 + (i % 2) * 0.14, -0.29 + Math.floor(i / 2) * 0.11, 0.6), { mat: "paint-olive", r: 0.042, detail: "grid", n: 6 })),
    box(0.1, 0.56, { mat: "paint-olive", w: 0.19, y: -0.22, h: 0.18, z: 0.66, bevel: 0.015 }),
    box(0.14, 0.52, { mat: "wood", w: 0.16, y: -0.22, h: 0.16, z: 1.0, bevel: 0.012 }),
    box(0.17, 0.49, { mat: "brass", w: 0.13, y: -0.22, h: 0.01, z: 1.155, detail: "ribs", n: 12 }),
    box(0.14, 0.52, { mat: "wood", w: 0.165, y: -0.22, h: 0.012, z: 1.176, bevel: 0.006, anim: "lid", travel: 1.0 }),
    // The tarp over the left stack: its sheet, the end and the two sides hanging.
    box(-0.97, -0.1, { mat: "canvas", w: 0.44, h: 0.02, z: 0.845, bevel: 0.02 }),
    slab(P(-0.97, 0, 0.85), P(-1.01, 0, 0.14), 0.43, 0.012, "canvas-dark"),
    turned(P(-0.54, -0.455, 0.5), 0.43, 0.012, 0.345, "canvas-dark", { roll: 0.06 }, { bevel: 0.008 }),
    turned(P(-0.54, 0.455, 0.5), 0.43, 0.012, 0.345, "canvas-dark", { roll: -0.06 }, { bevel: 0.008 }),
    // The ropes over it, a patch in its side's colour, three rounds stencilled on the cloth.
    box(-0.8, -0.775, { mat: "tan", w: 0.455, h: 0.006, z: 0.868 }),
    box(-0.3, -0.275, { mat: "tan", w: 0.455, h: 0.006, z: 0.868 }),
    box(-0.7, -0.38, { mat: "livery", w: 0.22, h: 0.003, z: 0.867 }),
    ...[0, 1, 2].map((i) => box(-0.625 + i * 0.075, -0.595 + i * 0.075, { mat: "stencil", w: 0.12, h: 0.002, z: 0.871 })),
  ],
};

/**
 * Its wreck: the pallets burnt through and thrown apart, what is left of the crates — split, on their sides —, cans
 * scattered round them, the tarp down in two charred sheets.
 */
export const DEPOT_WRECK: ModelDef = {
  id: "supply-depot-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.5, 0.05, 0.035), 0.46, 0.44, 0.035, "wood", { yaw: 0.16 }, { bevel: 0.008, detail: "ribs", n: 6 }),
    turned(P(0.56, -0.08, 0.035), 0.44, 0.42, 0.035, "birch", { yaw: -0.3 }, { bevel: 0.008, detail: "ribs", n: 6 }),
    turned(P(-0.52, -0.06, 0.2), 0.38, 0.3, 0.13, "paint-olive", { yaw: 0.28, roll: 0.14 }, { bevel: 0.02 }),
    turned(P(0.42, 0.14, 0.19), 0.3, 0.19, 0.12, "wood", { yaw: -0.5, roll: -0.22 }, { bevel: 0.015 }),
    turned(P(0.7, -0.4, 0.15), 0.24, 0.17, 0.09, "birch", { yaw: 0.9, pitch: 0.2 }, { bevel: 0.015 }),
    turned(P(-0.06, 0.52, 0.11), 0.2, 0.16, 0.1, "paint-green", { yaw: 1.3, roll: 0.5 }, { bevel: 0.015 }),
    turned(P(-1.0, -0.2, 0.02), 0.5, 0.36, 0.014, "canvas", { yaw: -0.2 }, { bevel: 0.01 }),
    turned(P(-0.28, -0.56, 0.018), 0.34, 0.22, 0.012, "canvas-dark", { yaw: 0.5 }, { bevel: 0.01 }),
    ...(
      [
        [1.08, 0.34, 0.4],
        [0.2, -0.74, 2.1],
        [-0.94, 0.56, 1.1],
        [1.2, -0.16, -0.7],
        [-0.32, 0.86, 0.2],
      ] as const
    ).map(([x, y, yaw]) => turned(P(x, y, 0.055), 0.14, 0.055, 0.055, "paint-green", { yaw, roll: 1.5 }, { bevel: 0.01 })),
    turned(P(0.14, -0.3, 0.3), 0.36, 0.035, 0.012, "wood", { yaw: 0.7, pitch: 0.35 }, { bevel: 0.004 }),
    turned(P(-0.76, 0.3, 0.26), 0.3, 0.035, 0.012, "birch", { yaw: -1.0, pitch: -0.3 }, { bevel: 0.004 }),
  ],
};
