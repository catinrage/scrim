/**
 * The Teleporter Pads' models (the model atlas, P7b; life size): a field device on a steel deck plate — a ring of
 * emitters round a lens in the floor, four pylons at its corners leaning in over it, a power box on one side with a
 * panel in its side's colour. The entrance's light is the blue of a pair's near end and its floor arrows point
 * inward; the exit's is the orange of the far end and its arrows point out. The ring, the lens and the pylons' tips
 * are lit by the draw's light (`anim` light: the drawer raises it as the pad counts, and flashes it as it sends).
 *
 * Its parts are written in the order it goes up: the plate, its feet, the power box, the emitter ring, the lens,
 * the arrows, the pylons and their tips. Frame: the origin on the floor under its middle, x along its facing, y
 * right, z up (m).
 */
import { box, disc, P, ring } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { rod, turned } from "./model-kit";

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
];

/** A pad lit with `glow` (a glowing material), its arrows pointing in (`inward`) or out. */
function pad(id: string, glow: string, inward: boolean): ModelDef {
  const arrows: PartDef[] = [0, 1, 2, 3].map((i) => {
    const a = (i / 4) * Math.PI * 2;
    // A wedge on the plate between the ring and the rim, its point toward the middle (or away from it).
    return { ...box(-0.05, 0.05, { mat: "paint-yellow", w: 0.05, w1: 0.004, h: 0.004, bevel: 0.004, turn: { yaw: inward ? a + Math.PI : a } }), at: P(Math.cos(a) * 0.415, Math.sin(a) * 0.415, 0.074) };
  });
  return {
    id,
    vehicle: true,
    parts: [
      // The deck plate, chequered, on four feet.
      box(-0.5, 0.5, { mat: "gunmetal", w: 0.5, h: 0.03, z: 0.04, bevel: 0.02, detail: "knurl", n: 18 }),
      ...CORNERS.map(([sx, sy]) => disc(P(sx * 0.43, sy * 0.43, 0.012), { mat: "black", r: 0.06, h: 0.012 })),
      // The power box on its left edge, a panel in its side's colour, a cable to the ring.
      box(-0.2, 0.2, { mat: "paint-grey", w: 0.055, y: -0.435, h: 0.07, z: 0.14, bevel: 0.015 }),
      box(-0.15, 0.15, { mat: "livery", w: 0.04, y: -0.435, h: 0.005, z: 0.213, bevel: 0.004 }),
      rod(P(0.2, -0.4, 0.09), P(0.3, -0.24, 0.085), 0.014, "rubber"),
      // The emitter ring: a steel collar, the light in it.
      disc(P(0, 0, 0.078), { mat: "steel", r: 0.335, h: 0.012, bevel: 0.01 }),
      disc(P(0, 0, 0.084), { mat: "black", r: 0.29, h: 0.01 }),
      ring(P(0, 0, 0.096), { mat: glow, r: 0.31, tube: 0.02, anim: "light" }),
      // The lens in the floor, and a second ring round it.
      disc(P(0, 0, 0.094), { mat: "glass", r: 0.165, h: 0.006, bevel: 0.01 }),
      ring(P(0, 0, 0.1), { mat: glow, r: 0.185, tube: 0.011, anim: "light" }),
      disc(P(0, 0, 0.102), { mat: glow, r: 0.05, h: 0.004, anim: "light" }),
      ...arrows,
      // Four pylons at the corners, leaning in; their tips lit.
      ...CORNERS.flatMap(([sx, sy]) => [
        rod(P(sx * 0.43, sy * 0.43, 0.07), P(sx * 0.37, sy * 0.37, 0.4), 0.025, "paint-grey"),
        turned(P(sx * 0.36, sy * 0.36, 0.43), 0.032, 0.032, 0.028, glow, { yaw: Math.atan2(sy, sx) }, { bevel: 0.012, anim: "light" }),
      ]),
    ],
  };
}

export const PAD_ENTRANCE_MODEL = pad("pad-entrance", "glow-portal-blue", true);
export const PAD_EXIT_MODEL = pad("pad-exit", "glow-portal-orange", false);

/** A pad's wreck: the plate buckled and split, the collar sprung off it, the pylons down, the power box burst. */
export const PAD_WRECK: ModelDef = {
  id: "pad-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.15, 0.07, 0.05), 0.35, 0.47, 0.03, "gunmetal", { yaw: 0.12, roll: 0.07 }, { bevel: 0.02, detail: "knurl", n: 12 }),
    turned(P(0.34, -0.08, 0.07), 0.17, 0.42, 0.03, "gunmetal", { yaw: -0.2, pitch: 0.22 }, { bevel: 0.02, detail: "knurl", n: 7 }),
    { ...ring(P(0.17, 0.35, 0.11), { mat: "steel", r: 0.32, tube: 0.018 }) },
    disc(P(-0.08, 0.02, 0.085), { mat: "black", r: 0.165, h: 0.006 }),
    rod(P(-0.6, -0.42, 0.03), P(-0.3, -0.6, 0.03), 0.025, "paint-grey"),
    rod(P(0.46, 0.52, 0.03), P(0.72, 0.3, 0.03), 0.025, "paint-grey"),
    rod(P(-0.52, 0.55, 0.03), P(-0.25, 0.65, 0.03), 0.025, "paint-grey"),
    turned(P(0.1, -0.62, 0.07), 0.2, 0.055, 0.07, "paint-grey", { yaw: 0.5, roll: 0.6 }, { bevel: 0.015 }),
    turned(P(0.38, -0.72, 0.01), 0.15, 0.04, 0.005, "livery", { yaw: -0.4 }, { bevel: 0.004 }),
  ],
};
