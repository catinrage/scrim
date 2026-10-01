/**
 * The Med Tent's models (the model atlas, P7b; life size; made of the materials there are): what stands under its
 * canvas — the canvas itself is the tent shader's (render/glsl/entity-tent.ts), over this frame. A groundsheet; six
 * poles to the eaves and two to the ridge, the ridge pole and the two eave poles along them; two field cots with a
 * pillow and a folded blanket each; a white chest with the red cross on its lid, an IV stand beside a cot, a lantern
 * hung under the ridge; four guy ropes out to their pegs past the corners, and a pennant in its side's colour at the
 * ridge's end.
 *
 * Its parts are written in the order it goes up: the sheet, the poles, the beams, what is carried in, the ropes.
 * Frame: the origin on the floor under its middle, x along its ridge, y right, z up (m). 4 × 3 m; eaves 1.65 m,
 * ridge 2.35 m (TENT: the canvas's look reads the same numbers).
 */
import { ball, box, disc, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The frame the canvas lies on (m): half its length and width, the eaves' and the ridge's height. */
export const TENT = { hl: 1.92, hw: 1.42, eave: 1.65, ridge: 2.35 } as const;

/** A field cot along x from `x0`, its head at that end, at `y`: its legs, the bed, a pillow and a folded blanket. */
function cot(x0: number, y: number): PartDef[] {
  return [
    box(x0 + 0.18, x0 + 0.23, { mat: "steel", w: 0.34, y, h: 0.17, z: 0.18, bevel: 0.01 }),
    box(x0 + 1.57, x0 + 1.62, { mat: "steel", w: 0.34, y, h: 0.17, z: 0.18, bevel: 0.01 }),
    box(x0, x0 + 1.8, { mat: "cloth", w: 0.36, y, h: 0.03, z: 0.38, bevel: 0.02 }),
    box(x0 + 0.06, x0 + 0.44, { mat: "paint-white", w: 0.25, y, h: 0.04, z: 0.44, bevel: 0.035 }),
    box(x0 + 1.1, x0 + 1.72, { mat: "od-green", w: 0.33, y, h: 0.035, z: 0.44, bevel: 0.025 }),
  ];
}

export const TENT_MODEL: ModelDef = {
  id: "med-tent",
  vehicle: true,
  parts: [
    // The groundsheet.
    box(-TENT.hl, TENT.hl, { mat: "canvas-dark", w: TENT.hw, h: 0.008, z: 0.01 }),
    // The poles: the corners and the middle of each side to the eaves, the two ends to the ridge.
    ...[-1, 1].flatMap((sy) => [-1, 0, 1].map((sx) => post(sx * (TENT.hl - 0.04), sy * (TENT.hw - 0.04), 0, TENT.eave, 0.03, "wood"))),
    post(-TENT.hl + 0.04, 0, 0, TENT.ridge, 0.035, "wood"),
    post(TENT.hl - 0.04, 0, 0, TENT.ridge, 0.035, "wood"),
    // The ridge pole and the eave poles.
    rod(P(-TENT.hl, 0, TENT.ridge), P(TENT.hl, 0, TENT.ridge), 0.035, "birch"),
    rod(P(-TENT.hl, -TENT.hw + 0.04, TENT.eave), P(TENT.hl, -TENT.hw + 0.04, TENT.eave), 0.028, "birch"),
    rod(P(-TENT.hl, TENT.hw - 0.04, TENT.eave), P(TENT.hl, TENT.hw - 0.04, TENT.eave), 0.028, "birch"),
    // Two cots, one either side of the way through.
    ...cot(-1.55, 0.86),
    ...cot(-0.25, -0.86),
    // The chest with the cross on its lid, the IV stand and its bag, the lantern under the ridge.
    box(1.12, 1.66, { mat: "paint-white", w: 0.29, y: 0.9, h: 0.19, z: 0.2, bevel: 0.02 }),
    box(1.33, 1.45, { mat: "paint-red", w: 0.18, y: 0.9, h: 0.004, z: 0.392 }),
    box(1.21, 1.57, { mat: "paint-red", w: 0.06, y: 0.9, h: 0.004, z: 0.393 }),
    post(-1.72, -0.5, 0, 1.5, 0.014, "steel"),
    box(-1.76, -1.68, { mat: "polycarb", w: 0.035, y: -0.5, h: 0.09, z: 1.36, bevel: 0.02 }),
    disc(P(0.3, 0, TENT.ridge - 0.28), { mat: "gunmetal", r: 0.06, h: 0.03, bevel: 0.01 }),
    ball(P(0.3, 0, TENT.ridge - 0.37), { mat: "glow-amber", r: 0.05 }),
    // The guy ropes from the corners out to their pegs.
    ...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [rod(P(sx * (TENT.hl - 0.04), sy * (TENT.hw - 0.04), TENT.eave), P(sx * (TENT.hl + 0.42), sy * (TENT.hw + 0.5), 0.04), 0.011, "tan"), rod(P(sx * (TENT.hl + 0.4), sy * (TENT.hw + 0.48), 0), P(sx * (TENT.hl + 0.46), sy * (TENT.hw + 0.55), 0.14), 0.014, "steel")])),
    // The pennant at the ridge's end, in its side's colour.
    post(TENT.hl - 0.04, 0, TENT.ridge, TENT.ridge + 0.5, 0.012, "steel"),
    turned(P(TENT.hl + 0.16, 0.02, TENT.ridge + 0.38), 0.2, 0.004, 0.09, "livery", { roll: 1.15 }, { bevel: 0.003 }),
  ],
};

/**
 * Its wreck: the canvas down over what was under it in charred sheets, the poles fallen across them, the cots'
 * frames bent, the chest on its side.
 */
export const TENT_WRECK: ModelDef = {
  id: "med-tent-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.7, -0.5, 0.03), 1.25, 0.95, 0.012, "cloth", { yaw: 0.1, roll: 0.03 }, { bevel: 0.01 }),
    turned(P(0.8, 0.45, 0.05), 1.1, 0.9, 0.012, "cloth", { yaw: -0.16, pitch: 0.03 }, { bevel: 0.01 }),
    turned(P(0.2, -0.95, 0.07), 0.85, 0.5, 0.012, "cloth", { yaw: 0.5, roll: -0.06 }, { bevel: 0.01 }),
    turned(P(-1.2, 0.7, 0.09), 0.6, 0.55, 0.012, "cloth", { yaw: -0.7, pitch: -0.05 }, { bevel: 0.01 }),
    turned(P(-0.85, 0.82, 0.2), 0.9, 0.36, 0.03, "cloth", { yaw: 0.2, roll: 0.3 }, { bevel: 0.02 }),
    turned(P(0.55, -0.8, 0.16), 0.9, 0.36, 0.03, "cloth", { yaw: -0.3, roll: -0.2 }, { bevel: 0.02 }),
    turned(P(1.35, 0.95, 0.17), 0.27, 0.29, 0.19, "paint-white", { yaw: 0.6, roll: 1.2 }, { bevel: 0.02 }),
    rod(P(-1.7, -0.2, 0.12), P(1.6, 0.35, 0.16), 0.035, "birch"),
    rod(P(-1.5, 1.1, 0.1), P(0.4, 1.35, 0.08), 0.028, "birch"),
    rod(P(-0.6, -1.3, 0.1), P(1.7, -1.0, 0.12), 0.028, "birch"),
    rod(P(-1.85, -1.3, 0.05), P(-1.2, -0.3, 0.6), 0.03, "wood"),
    rod(P(1.8, 1.3, 0.05), P(1.5, 0.5, 0.5), 0.03, "wood"),
    rod(P(1.85, -1.35, 0.04), P(0.9, -1.5, 0.05), 0.03, "wood"),
    rod(P(-1.9, 1.38, 0.04), P(-1.75, 0.4, 0.05), 0.03, "wood"),
  ],
};
