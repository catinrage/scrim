/**
 * The builder's kit in the hand (the model atlas, P7b; made of the materials there are — the atlas holds its 64): a
 * big adjustable wrench, in the weapon frame (the hand's grip at the origin, x along it toward its jaws, y right, z
 * up, m). A red dipped grip with its hang hole, a bare steel shank widening to the head, the fixed jaw and the
 * sliding one with the knurled worm between them: it reads as a wrench from the camera's height.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

/** A tool held in the right hand (no support hand, no muzzle): its grip at the hand, `back` to `front` along x. */
const TOOL: WeaponGeometry = { butt: -0.11, muzzle: 0.31, bore: 0, support: null, port: P(0.2, 0, 0.012), magWell: P(0, 0, 0), handle: P(0, -0.01, 0.012), travel: 0, kick: 0 };

export const BUILDER_KIT_MODEL: ModelDef = {
  id: "builder-kit",
  anchors: TOOL,
  rest: { roll: 0 },
  parts: [
    // The grip, dipped red, and the hole it hangs by.
    box(-0.11, 0.06, { mat: "paint-red", w: 0.014, h: 0.008, round: 0.006, bevel: 0.004 }),
    ring(P(-0.097, 0, 0.009), { mat: "gunmetal", r: 0.0058, tube: 0.0018 }),
    // The shank, bare steel, widening to the head.
    box(0.05, 0.2, { mat: "steel", w: 0.0115, w1: 0.016, h: 0.006, bevel: 0.003 }),
    box(0.07, 0.17, { mat: "gunmetal", w: 0.004, h: 0.0064, bevel: 0.001 }),
    // The head, the fixed jaw on its right and the sliding jaw on its left, the worm that moves it.
    box(0.19, 0.265, { mat: "steel", w: 0.03, w1: 0.027, h: 0.008, y: 0.005, round: 0.008, bevel: 0.004 }),
    box(0.25, 0.31, { mat: "steel", w: 0.011, h: 0.008, y: 0.023, bevel: 0.003 }),
    box(0.25, 0.304, { mat: "steel", w: 0.009, h: 0.0078, y: -0.013, bevel: 0.003 }),
    tube(0.2, 0.236, { mat: "gunmetal", r: 0.0082, y: -0.012, z: 0.0015, solid: true, detail: "knurl", n: 8 }),
  ],
};
