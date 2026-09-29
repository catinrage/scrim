/**
 * Today's three grenades rebuilt from parts (P7b.2), held along the aim as the
 * originals are (the grip at the body's middle, the fuze forward): the HE a
 * frag-grid body, the flashbang a vented steel tube, the smoke a green can
 * with a cream band — each with its steel fuze, the spoon along its top and
 * the pull ring. Drawn in the hand, and on the floor beside the originals in
 * the arsenal scenario.
 */
import { LEGACY_ANCHORS } from "./anchors-legacy";
import { ball, box, P, ring, tube } from "./model-parts";
import type { ModelDef, PartDef } from "./model-types";

/** The fuze on the +x end at x0, its spoon back along the top to (x1, z1), and the ring on the right. */
function fuze(x0: number, z0: number, x1: number, z1: number): PartDef[] {
  const pitch = -Math.atan2(z1 - z0, x0 - x1);
  const len = Math.hypot(z1 - z0, x0 - x1) / 2;
  return [
    tube(x0 - 0.002, x0 + 0.017, { mat: "steel", r: 0.0092, solid: true, bevel: 0.002 }),
    tube(x0 + 0.017, x0 + 0.021, { mat: "steel", r: 0.0078, solid: true, bevel: 0.0015 }),
    box((x0 + x1) / 2 - len, (x0 + x1) / 2 + len, { mat: "steel", w: 0.0056, h: 0.0012, z: (z0 + z1) / 2, bevel: 0.001, turn: { pitch } }),
    ring(P(x0 + 0.012, 0.0165, 0.004), { mat: "steel", r: 0.0085, tube: 0.0017 }),
  ];
}

const HE: ModelDef = {
  id: "he",
  anchors: LEGACY_ANCHORS.he,
  rest: { roll: 0 },
  parts: [ball(P(-0.004, 0, 0), { mat: "paint-olive", r: 0.035, ry: 0.032, rz: 0.032, detail: "grid", n: 8 }), ...fuze(0.028, 0.012, -0.014, 0.033)],
};

const FLASH: ModelDef = {
  id: "flash",
  anchors: LEGACY_ANCHORS.flash,
  rest: { roll: 0 },
  parts: [
    tube(-0.046, 0.03, { mat: "paint-grey", r: 0.0245, solid: true, bevel: 0.002, detail: "holes", n: 6 }),
    tube(-0.051, -0.046, { mat: "black", r: 0.025, solid: true, bevel: 0.002 }),
    tube(0.03, 0.037, { mat: "black", r: 0.025, solid: true, bevel: 0.002 }),
    ...fuze(0.037, 0.012, -0.02, 0.026),
  ],
};

const SMOKE: ModelDef = {
  id: "smoke",
  anchors: LEGACY_ANCHORS.smoke,
  rest: { roll: 0 },
  parts: [
    tube(-0.05, 0.034, { mat: "paint-green", r: 0.0305, solid: true, bevel: 0.003 }),
    tube(-0.004, 0.014, { mat: "paint-cream", r: 0.0309, solid: true, bevel: 0.001 }),
    box(-0.045, 0.03, { mat: "paint-yellow", w: 0.003, h: 0.0006, z: 0.0305 }),
    tube(0.034, 0.039, { mat: "gunmetal", r: 0.028, solid: true, bevel: 0.002 }),
    ...fuze(0.039, 0.012, -0.016, 0.032),
  ],
};

export const GRENADE_MODELS: readonly ModelDef[] = [HE, FLASH, SMOKE];
