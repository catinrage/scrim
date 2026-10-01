/**
 * The models of what Heist's characters carry besides their items (P7b's parts; the atlas holds 64 materials, so each
 * is made of the ones there are): the guard's torch. In the weapon frame — the hand's grip at the origin, x forward
 * along it, y right, z up, m.
 *
 * APPEND ONLY.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

/** The torch's length ahead of the hand to its lens (m): where its light shines from (its anchors' muzzle). */
export const TORCH_LENS = 0.155;

/**
 * A watchman's torch: a long black aluminium flashlight held in the fist, the barrel knurled where the hand takes it,
 * a steel tail cap behind, the wider head ahead with its bezel and the lens in it — which glows while the light is on
 * (the draw's `light` channel) —, the rubber switch on top by the thumb.
 */
const TORCH: ModelDef = {
  id: "torch",
  anchors: { butt: -0.11, muzzle: TORCH_LENS, bore: 0, support: null, port: P(0, 0, 0.02), magWell: P(0, 0, 0), handle: P(0.03, 0, 0.02), travel: 0, kick: 0 } satisfies WeaponGeometry,
  rest: { roll: 0 },
  parts: [
    // The tail cap and the barrel, knurled along the grip.
    tube(-0.11, -0.092, { mat: "steel", r: 0.0165, solid: true, bevel: 0.003 }),
    tube(-0.092, 0.07, { mat: "black", r: 0.0152, solid: true, detail: "knurl", n: 22 }),
    // The head: a cone out to the bezel, the bezel's ring, the lens set in it.
    tube(0.07, 0.115, { mat: "black", r: 0.0152, r1: 0.027, solid: true, bevel: 0.002 }),
    tube(0.115, TORCH_LENS - 0.006, { mat: "gunmetal", r: 0.0285, solid: true, bevel: 0.003, detail: "ribs", n: 4 }),
    tube(TORCH_LENS - 0.009, TORCH_LENS, { mat: "light", r: 0.0245, solid: true, anim: "light" }),
    // The switch on top, by the thumb.
    box(0.04, 0.058, { mat: "rubber", w: 0.006, h: 0.0035, z: 0.0165, bevel: 0.002 }),
  ],
};

/** Heist's kit models, in the registry's order. */
export const HEIST_KIT_MODELS: readonly ModelDef[] = [TORCH];
