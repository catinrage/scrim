/**
 * The noise maker's model (P7b's parts; Heist's world pieces): a wind-up tin clacker held in the right hand, its
 * bell forward — a red enamel drum with a cream band, a brass dome on its back and a brass bell rim on its front with
 * the steel striker in it, and the wind-up key's brass loop standing on top. From the atlas's existing materials (it
 * holds its 64).
 *
 * The weapon frame: x forward along the tin from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

const NOISE_MAKER: ModelDef = {
  id: "noise-maker",
  anchors: { butt: -0.06, muzzle: 0.055, bore: 0, support: null, port: P(0, 0, 0.04), magWell: P(0, 0, 0), handle: P(0, -0.02, 0.04), travel: 0, kick: 0 } satisfies WeaponGeometry,
  rest: { roll: 0 },
  parts: [
    // The dome on its back, the drum and its band.
    ball(P(-0.046, 0, 0), { mat: "brass", r: 0.014, ry: 0.027, rz: 0.027 }),
    tube(-0.046, 0.03, { mat: "paint-red", r: 0.03, solid: true, bevel: 0.003 }),
    tube(-0.02, 0.002, { mat: "paint-cream", r: 0.0306, solid: true, bevel: 0.001 }),
    // The bell's rim on its front, its mouth dark, and the striker in it.
    tube(0.03, 0.04, { mat: "brass", r: 0.0325, solid: true, bevel: 0.002, detail: "bore", param: 0.024 }),
    ball(P(0.045, 0, 0), { mat: "steel", r: 0.009 }),
    // The wind-up key: its stem out of the drum's top, and its loop.
    box(-0.014, -0.006, { mat: "steel", w: 0.003, h: 0.008, z: 0.037, bevel: 0.001 }),
    ring(P(-0.01, 0, 0.047), { mat: "brass", r: 0.011, tube: 0.0028 }),
  ],
};

export const NOISE_MODELS: readonly ModelDef[] = [NOISE_MAKER];
