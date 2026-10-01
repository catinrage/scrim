/**
 * The Floodlight Tower's models (the model atlas, P7b; life size; made of the materials there are): a site light as
 * a road crew or a film set has one — a yellow ballast box on skids with four outriggers out to the corners of its
 * footprint, a telescoping mast in three sections, and at its top a frame of four lamps tipped down along its
 * facing, black housings finned across their backs, the glass on their faces (lit by the draw's light: `anim`).
 * From the camera's height it reads by its base, the long lean of its mast and the bank of housings at its top; a
 * sliver of each lens shows over its housing and burns when the lamp does.
 *
 * Its parts are written in the order it goes up: skids, ballast, outriggers, the mast section by section, the head.
 * Frame: the origin on the floor under the mast, x along its facing (the way the lamps point), y right, z up (m).
 * The lamps' centre is at LAMP_AT: the sim's lamp (BuildingDef works: `z` 3.3, out along its facing).
 */
import { box, disc, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** How far below level the lamps point (rad), and how far ahead of the mast their housings sit (m). */
export const LAMP_TILT = 0.42;
const HEAD_X = 0.1;
/** The middle of the four lenses (the building's frame): where the glare is, and where the light leaves. */
export const LAMP_AT = P(HEAD_X + 0.09, 0, 3.24);

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** One lamp of the bank at (y, z): its housing, finned across its back, and the lens on its face. */
function lamp(y: number, z: number): PartDef[] {
  const fx = Math.cos(LAMP_TILT) * 0.078;
  const fz = -Math.sin(LAMP_TILT) * 0.078;
  return [
    turned(P(HEAD_X, y, z), 0.075, 0.16, 0.115, "paint-black", { pitch: -LAMP_TILT }, { bevel: 0.02, detail: "ribs", n: 5 }),
    { ...box(-0.008, 0.008, { mat: "light", w: 0.142, h: 0.124, bevel: 0.006, anim: "light", turn: { pitch: -LAMP_TILT } }), at: P(HEAD_X + fx, y, z + fz) },
  ];
}

export const FLOODLIGHT_MODEL: ModelDef = {
  id: "floodlight",
  vehicle: true,
  parts: [
    // The skids it stands on.
    box(-0.33, 0.33, { mat: "gunmetal", w: 0.035, y: -0.25, h: 0.035, z: 0.035, bevel: 0.012 }),
    box(-0.33, 0.33, { mat: "gunmetal", w: 0.035, y: 0.25, h: 0.035, z: 0.035, bevel: 0.012 }),
    // The ballast box: site yellow, a band in its side's colour round it.
    box(-0.27, 0.27, { mat: "paint-yellow", w: 0.24, h: 0.17, z: 0.24, bevel: 0.035 }),
    box(-0.276, 0.276, { mat: "livery", w: 0.246, h: 0.04, z: 0.31, bevel: 0.01 }),
    // On its top: the vent's louvres behind the mast, a panel in its side's colour ahead of it, the switch box and its lamp.
    box(-0.23, -0.07, { mat: "paint-black", w: 0.18, h: 0.006, z: 0.414, detail: "ribs", n: 7 }),
    box(0.07, 0.24, { mat: "livery", w: 0.19, h: 0.005, z: 0.413, bevel: 0.004 }),
    box(0.11, 0.21, { mat: "paint-grey", w: 0.07, y: 0.09, h: 0.022, z: 0.44, bevel: 0.008 }),
    disc(P(0.16, 0.09, 0.466), { mat: "led-red", r: 0.016, h: 0.005, anim: "light" }),
    // The outriggers, out and down to a pad at each corner.
    ...CORNERS.flatMap(([sx, sy]) => [rod(P(sx * 0.24, sy * 0.21, 0.16), P(sx * 0.325, sy * 0.325, 0.03), 0.016, "steel"), disc(P(sx * 0.325, sy * 0.325, 0.012), { mat: "gunmetal", r: 0.04, h: 0.012 })]),
    // The mast: three sections, a collar where each slides out of the last.
    post(0, 0, 0.4, 1.55, 0.055, "paint-grey"),
    disc(P(0, 0, 1.55), { mat: "steel", r: 0.066, h: 0.03, bevel: 0.008 }),
    post(0, 0, 1.55, 2.45, 0.043, "paint-grey"),
    disc(P(0, 0, 2.45), { mat: "steel", r: 0.053, h: 0.026, bevel: 0.008 }),
    post(0, 0, 2.45, 3.3, 0.032, "steel"),
    // The head's frame: two bars across the mast, an upright at each end.
    rod(P(0.02, -0.37, 3.1), P(0.02, 0.37, 3.1), 0.02, "gunmetal"),
    rod(P(0.02, -0.37, 3.42), P(0.02, 0.37, 3.42), 0.02, "gunmetal"),
    post(0.02, -0.37, 3.1, 3.42, 0.016, "gunmetal"),
    post(0.02, 0.37, 3.1, 3.42, 0.016, "gunmetal"),
    // The lamps, two over two.
    ...lamp(-0.19, 3.1),
    ...lamp(0.19, 3.1),
    ...lamp(-0.19, 3.42),
    ...lamp(0.19, 3.42),
  ],
};

/**
 * Its wreck: the ballast box burst and thrown on its side, the skids sprung, a stump of the mast still in it, the
 * rest of the mast down in three lengths across each other, the head's frame bent and the four housings where they
 * fell.
 */
export const FLOODLIGHT_WRECK: ModelDef = {
  id: "floodlight-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.06, 0.07, 0.2), 0.27, 0.24, 0.17, "paint-yellow", { yaw: 0.3, roll: 0.52 }, { bevel: 0.035 }),
    turned(P(0.12, -0.3, 0.035), 0.33, 0.035, 0.035, "gunmetal", { yaw: -0.35 }, { bevel: 0.012 }),
    turned(P(-0.28, 0.33, 0.035), 0.33, 0.035, 0.035, "gunmetal", { yaw: 0.6 }, { bevel: 0.012 }),
    rod(P(0.02, 0.0, 0.3), P(0.2, 0.1, 0.78), 0.055, "paint-grey"),
    rod(P(0.26, 0.08, 0.05), P(1.18, 0.36, 0.05), 0.05, "paint-grey"),
    rod(P(0.34, -0.52, 0.045), P(1.02, -0.12, 0.045), 0.04, "paint-grey"),
    rod(P(-0.66, 0.18, 0.032), P(-0.12, 0.6, 0.032), 0.03, "steel"),
    rod(P(0.98, 0.5, 0.03), P(1.42, -0.02, 0.03), 0.02, "gunmetal"),
    rod(P(-0.5, -0.42, 0.03), P(-0.08, -0.62, 0.03), 0.016, "steel"),
    turned(P(1.3, 0.34, 0.1), 0.075, 0.16, 0.115, "paint-black", { yaw: 0.9, roll: 0.3 }, { bevel: 0.02, detail: "ribs", n: 5 }),
    turned(P(1.12, -0.36, 0.09), 0.075, 0.16, 0.115, "paint-black", { yaw: -0.5, pitch: 0.4 }, { bevel: 0.02, detail: "ribs", n: 5 }),
    turned(P(-0.72, -0.2, 0.09), 0.075, 0.16, 0.115, "paint-black", { yaw: 2.2, roll: -0.5 }, { bevel: 0.02, detail: "ribs", n: 5 }),
    turned(P(0.56, 0.66, 0.08), 0.075, 0.16, 0.115, "paint-black", { yaw: 1.5, pitch: -0.3 }, { bevel: 0.02, detail: "ribs", n: 5 }),
  ],
};
