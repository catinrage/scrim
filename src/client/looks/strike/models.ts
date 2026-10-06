/**
 * Strike's models (P7b's parts; docs/plan M6.4): the bomb — lying on the floor, planted with its light blinking, and
 * slung on its carrier's back — and the defenders' defuse kit, in the weapon frame (x forward from the hand, y right,
 * z up, m) like every small thing a hand holds.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A small thing held in the right hand (no support, no muzzle): its grip at the hand, `back` to `front` along x. */
function handGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.01, top), travel: 0, kick: 0 };
}

/** The bomb's size (m, half extents: long along x, wide, tall), and the height of its top: what the timer, the wires and the light stand on. */
export const BOMB_BOX = { len: 0.17, wid: 0.1, hgt: 0.036 } as const;
const TOP = 2 * BOMB_BOX.hgt;

/** Where the bomb's light is (the model's frame, m): the renderer's light stands here, and the glow on the floor round it. */
export const BOMB_LIGHT = P(0.1, 0.055, TOP + 0.03);

/** A wire laid from the timer to the charge: along x at `y`, bowed out by `yaw`. */
function wire(y: number, yaw: number, mat: "hull-red" | "paint-yellow" | "paint-black" | "paint-green"): PartDef {
  return tube(0.085, 0.165, { mat, r: 0.0042, y, z: TOP + 0.013, solid: true, caps: "round", turn: { yaw } });
}

/**
 * The bomb: a slab of plastic explosive, 34 cm long, olive-drab, bound with two black straps; on top a grey timer
 * housing with its red digits behind a black window, a battery pack, a little antenna, three wires (red, yellow, black)
 * running off to the detonator's steel pencil in the slab's end — and, at the corner of the housing, its light: a lens
 * that glows when the `light` channel is on (the renderer blinks it with the beeps). Its origin is on the floor under
 * its middle.
 */
const BOMB: ModelDef = {
  id: "bomb",
  anchors: handGeometry(-BOMB_BOX.len, BOMB_BOX.len, TOP),
  rest: { roll: 0 },
  parts: [
    box(-BOMB_BOX.len, BOMB_BOX.len, { mat: "od-green", w: BOMB_BOX.wid, h: BOMB_BOX.hgt, z: BOMB_BOX.hgt, round: 0.014, bevel: 0.01 }),
    // The straps, and the stencil on the slab between them.
    box(-0.115, -0.097, { mat: "black", w: BOMB_BOX.wid + 0.003, h: BOMB_BOX.hgt + 0.002, z: BOMB_BOX.hgt, bevel: 0.003 }),
    box(0.1, 0.118, { mat: "black", w: BOMB_BOX.wid + 0.003, h: BOMB_BOX.hgt + 0.002, z: BOMB_BOX.hgt, bevel: 0.003 }),
    box(-0.08, 0.075, { mat: "paint-cream", w: 0.012, z: TOP + 0.0006, y: -0.074 }),
    // The detonator's pencil, set in the slab's end.
    tube(BOMB_BOX.len - 0.004, BOMB_BOX.len + 0.036, { mat: "steel", r: 0.0105, z: BOMB_BOX.hgt, solid: true, caps: "round" }),
    tube(BOMB_BOX.len + 0.016, BOMB_BOX.len + 0.022, { mat: "brass", r: 0.0112, z: BOMB_BOX.hgt, solid: true }),
    // The timer housing, its black window and the red digits behind it.
    box(-0.095, 0.115, { mat: "grey", w: 0.072, h: 0.013, z: TOP + 0.013, round: 0.008, bevel: 0.005 }),
    box(-0.07, 0.04, { mat: "black", w: 0.034, h: 0.003, z: TOP + 0.0275, bevel: 0.002 }),
    ...[-0.056, -0.031, -0.006, 0.019].map((x) => box(x, x + 0.018, { mat: "glow-red", w: 0.022, z: TOP + 0.0309 })),
    // Its buttons, its light's base, and the light.
    ...[-0.075, -0.052, -0.029].map((x) => disc(P(x, -0.055, TOP + 0.028), { mat: "gunmetal", r: 0.0065, h: 0.0035, bevel: 0.0015 })),
    disc(P(BOMB_LIGHT.x, BOMB_LIGHT.y, TOP + 0.0285), { mat: "black", r: 0.0165, h: 0.003, bevel: 0.002 }),
    ball(BOMB_LIGHT, { mat: "led-red", r: 0.0135, anim: "light" }),
    // The battery pack and the antenna.
    box(-0.15, -0.105, { mat: "black", w: 0.05, h: 0.0095, z: TOP + 0.0095, round: 0.004, bevel: 0.003 }),
    tube(-0.14, -0.135, { mat: "brass", r: 0.0045, y: 0.03, z: TOP + 0.022, solid: true }),
    tube(-0.138, -0.07, { mat: "steel", r: 0.0015, y: 0.03, z: TOP + 0.0235, solid: true, caps: "round" }),
    // Three wires from the housing to the detonator.
    wire(-0.03, 0.12, "hull-red"),
    wire(0.004, 0, "paint-yellow"),
    wire(0.036, -0.12, "paint-black"),
  ],
};

/**
 * The defuse kit: an olive canvas pouch, its flap strapped down by a black tab, with a pair of side cutters standing
 * out of the front of it — red grips, steel jaws — and a coil of tape on the flap.
 */
const DEFUSE_KIT: ModelDef = {
  id: "defuse-kit",
  anchors: handGeometry(-0.07, 0.11, 0.05),
  rest: { roll: 0 },
  parts: [
    box(-0.07, 0.05, { mat: "od-green", w: 0.048, h: 0.027, z: 0.027, round: 0.012, bevel: 0.008 }),
    box(-0.07, 0.044, { mat: "forest", w: 0.05, h: 0.004, z: 0.058, round: 0.01, bevel: 0.004 }),
    box(0.008, 0.026, { mat: "black", w: 0.03, h: 0.0045, z: 0.0615, bevel: 0.002 }),
    disc(P(0.017, 0, 0.0675), { mat: "brass", r: 0.007, h: 0.0025, bevel: 0.0015 }),
    ring(P(-0.035, -0.02, 0.063), { mat: "paint-yellow", r: 0.013, tube: 0.005 }),
    // The cutters: two grips, crossed at the pivot, jaws to the front.
    tube(0.045, 0.1, { mat: "hull-red", r: 0.0065, y: -0.007, z: 0.038, solid: true, caps: "round", turn: { yaw: 0.07 } }),
    tube(0.045, 0.1, { mat: "hull-red", r: 0.0065, y: 0.007, z: 0.038, solid: true, caps: "round", turn: { yaw: -0.07 } }),
    ball(P(0.1, 0, 0.038), { mat: "steel", r: 0.007, ry: 0.011, rz: 0.006 }),
    disc(P(0.1, 0, 0.0445), { mat: "steel", r: 0.004, h: 0.0015 }),
  ],
};

/** Strike's models, in the registry's order. */
export const STRIKE_MODELS: readonly ModelDef[] = [BOMB, DEFUSE_KIT];
