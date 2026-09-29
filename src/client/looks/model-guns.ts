/**
 * Today's five weapons rebuilt from parts (P7b.2), to the rig's anchors
 * (client/rig/holds.ts WEAPON_GEOMETRY: the grip at the origin, the bore over
 * it, butt and muzzle where the hands and the effects expect them), shown
 * beside the hand-written originals (model-legacy.ts) in the arsenal
 * scenario. Solid parts, so they read from above in the hands and from the
 * side lying on the floor (on their left side, right side up).
 */
import { WEAPON_GEOMETRY } from "../rig/holds";
import { bead, barrel, grip, light, magazine, muzzle, rail, redDot, scope, slide, stock } from "./model-kit";
import { box, tube } from "./model-parts";
import type { ModelDef, RestPose } from "./model-types";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };
const f32 = Math.fround;

/** M4-style carbine: tan furniture, a red dot on the rail, a weapon light on the left of the handguard. */
const CARBINE: ModelDef = {
  id: "carbine",
  anchors: WEAPON_GEOMETRY.carbine,
  rest: ON_SIDE,
  held: { len: 0.07, color: [f32(0.36 * 0.8), f32(0.28 * 0.8), f32(0.17 * 0.8)] },
  parts: [
    ...stock(-0.302, -0.17, { z: 0.035, w0: 0.026, w1: 0.021, h0: 0.041, h1: 0.03, drop: 0.01, mat: "tan" }),
    tube(-0.21, -0.085, { mat: "black", r: 0.0145, z: 0.05, solid: true, bevel: 0.002 }),
    box(-0.085, 0.12, { mat: "black", w: 0.014, h: 0.0125, z: 0.0225, bevel: 0.003 }),
    box(-0.1, 0.135, { mat: "black", w: 0.0155, h: 0.0215, z: 0.0565, bevel: 0.003 }),
    ...rail(-0.09, 0.13, { top: 0.0885, w: 0.012 }),
    box(-0.109, -0.089, { mat: "black", w: 0.021, h: 0.004, z: 0.079, bevel: 0.002, anim: "action", travel: 0.06 }),
    tube(-0.035, -0.006, { mat: "black", r: 0.0055, y: 0.0185, z: 0.061, solid: true, bevel: 0.0015 }),
    box(0.02, 0.085, { mat: "paint-black", w: 0.0008, h: 0.0075, y: 0.0162, z: 0.057, bevel: 0.001 }),
    ...grip(-0.004, { top: 0.012, len: 0.095, rake: 0.35, w: 0.0135, depth: 0.016, mat: "polymer", detail: true }),
    box(0.002, 0.056, { mat: "black", w: 0.0045, h: 0.002, z: -0.004 }),
    ...magazine(0.088, { top: 0.004, len: 0.17, depth: 0.05, w: 0.012, curve: 0.3, mat: "tan" }),
    tube(0.128, 0.14, { mat: "black", r: 0.026, z: 0.05, solid: true, bevel: 0.002 }),
    tube(0.14, 0.345, { mat: "tan", r: 0.0235, r1: 0.022, z: 0.05, solid: true, bevel: 0.004, detail: "holes", n: 6 }),
    tube(0.345, 0.352, { mat: "black", r: 0.0205, z: 0.05, solid: true, bevel: 0.0015 }),
    box(0.356, 0.384, { mat: "black", w: 0.0085, w1: 0.007, h: 0.018, z: 0.062, bevel: 0.003 }),
    box(0.366, 0.374, { mat: "black", w: 0.006, h: 0.008, z: 0.087, bevel: 0.0015 }),
    ...barrel(0.35, 0.492, { r: 0.0092, z: 0.05 }),
    ...muzzle("hider", 0.49, 0.53, { r: 0.0118, z: 0.05 }),
    ...redDot(-0.03, 0.05, { z: 0.108, r: 0.0185, base: 0.0885 }),
    ...light(0.28, 0.345, { y: -0.038, z: 0.056, r: 0.012 }),
  ],
};

/** A pump shotgun: walnut stock and ribbed pump, blued receiver, a vent rib and a brass bead down the barrel. */
const SCATTERGUN: ModelDef = {
  id: "scattergun",
  anchors: WEAPON_GEOMETRY.scattergun,
  rest: ON_SIDE,
  held: { len: 0.07, color: [0.03, 0.032, 0.035] },
  parts: [
    ...stock(-0.332, -0.105, { z: 0.04, w0: 0.026, w1: 0.02, h0: 0.047, h1: 0.027, drop: 0.022, mat: "wood", bevel: 0.012 }),
    box(-0.108, 0.12, { mat: "gunmetal", w: 0.0175, h: 0.024, z: 0.043, bevel: 0.004 }),
    box(-0.08, 0.02, { mat: "black", w: 0.0125, h: 0.008, z: 0.012, bevel: 0.003 }),
    box(0.004, 0.07, { mat: "polymer", w: 0.0008, h: 0.0095, y: 0.0178, z: 0.052 }),
    box(0.012, 0.06, { mat: "steel", w: 0.0005, h: 0.0055, y: 0.0183, z: 0.052, anim: "action", travel: 0.09 }),
    box(-0.062, -0.002, { mat: "black", w: 0.0055, h: 0.0022, z: -0.003 }),
    ...barrel(0.12, 0.624, { r: 0.0112, z: 0.05 }),
    ...muzzle("crown", 0.622, 0.63, { r: 0.0112, z: 0.05 }),
    box(0.13, 0.62, { mat: "gunmetal", w: 0.0036, h: 0.0022, z: 0.0625, detail: "ribs", n: 30 }),
    bead(0.618, 0, 0.066, 0.0028, "brass"),
    tube(0.12, 0.595, { mat: "gunmetal", r: 0.0095, z: 0.029, solid: true, bevel: 0.002 }),
    tube(0.595, 0.612, { mat: "black", r: 0.0105, z: 0.029, solid: true, bevel: 0.003 }),
    box(0.574, 0.588, { mat: "gunmetal", w: 0.011, h: 0.019, z: 0.04, bevel: 0.003 }),
    box(0.18, 0.37, { mat: "wood", w: 0.0265, h: 0.0185, z: 0.034, bevel: 0.012, detail: "ribs", n: 11, anim: "action", travel: 0.09 }),
  ],
};

/** A bolt-action rifle: olive composite stock, a big scope on rings, the bolt knob out to the right, a ported brake. */
const LONGSHOT: ModelDef = {
  id: "longshot",
  anchors: WEAPON_GEOMETRY.longshot,
  rest: ON_SIDE,
  held: { len: 0.05, color: [0.03, 0.032, 0.035] },
  parts: [
    ...stock(-0.362, -0.075, { z: 0.036, w0: 0.027, w1: 0.022, h0: 0.052, h1: 0.03, drop: 0.018, mat: "olive", bevel: 0.01 }),
    box(-0.29, -0.14, { mat: "olive", w: 0.017, h: 0.006, z: 0.07, bevel: 0.004 }),
    ...grip(-0.015, { top: 0.02, len: 0.09, rake: 0.45, w: 0.012, depth: 0.017, mat: "olive", detail: true }),
    box(-0.075, 0.13, { mat: "olive", w: 0.021, h: 0.017, z: 0.03, bevel: 0.006 }),
    tube(-0.085, 0.135, { mat: "gunmetal", r: 0.0155, z: 0.05, solid: true, bevel: 0.003 }),
    tube(-0.106, -0.085, { mat: "gunmetal", r: 0.011, z: 0.05, solid: true, bevel: 0.003, anim: "action", travel: 0.09 }),
    tube(0.006, 0.034, { mat: "steel", r: 0.0038, y: 0.042, z: 0.058, solid: true, turn: { yaw: Math.PI / 2 }, anim: "action", travel: 0.09 }),
    { ...bead(0.02, 0.075, 0.058, 0.0105, "black"), anim: "action", travel: 0.09 },
    box(0.055, 0.12, { mat: "black", w: 0.0115, h: 0.018, z: -0.004, bevel: 0.003, anim: "mag" }),
    box(-0.004, 0.05, { mat: "black", w: 0.0055, h: 0.0022, z: 0.004 }),
    box(0.13, 0.35, { mat: "olive", w: 0.024, w1: 0.02, h: 0.02, h1: 0.017, z: 0.033, bevel: 0.009 }),
    box(0.2, 0.34, { mat: "black", w: 0.012, h: 0.004, z: 0.011, bevel: 0.002 }),
    ...barrel(0.135, 0.757, { r: 0.0145, r1: 0.0112, z: 0.05 }),
    ...muzzle("brake", 0.755, 0.8, { r: 0.016, z: 0.05 }),
    ...scope(-0.11, 0.29, { z: 0.109, r: 0.017, eye: 0.023, obj: 0.031 }),
    box(-0.03, -0.012, { mat: "black", w: 0.019, h: 0.018, z: 0.084, bevel: 0.003 }),
    box(0.11, 0.128, { mat: "black", w: 0.019, h: 0.018, z: 0.084, bevel: 0.003 }),
    ...light(0.27, 0.32, { y: -0.033, z: 0.036, r: 0.011 }),
  ],
};

/** A polymer pistol: the slide with its rear serrations and sights, a light on the frame's rail. */
const SIDEARM: ModelDef = {
  id: "sidearm",
  anchors: WEAPON_GEOMETRY.sidearm,
  rest: ON_SIDE,
  held: { len: 0.035, color: [0.03, 0.032, 0.035] },
  parts: [
    ...slide(-0.035, 0.165, { w: 0.0145, h: 0.014, z: 0.05, travel: 0.045 }),
    box(0.035, 0.07, { mat: "gunmetal", w: 0.0055, h: 0.0012, y: 0.004, z: 0.0645, anim: "action", travel: 0.045 }),
    box(0.151, 0.158, { mat: "black", w: 0.0018, h: 0.0025, z: 0.066, anim: "action", travel: 0.045 }),
    box(-0.031, -0.021, { mat: "black", w: 0.0075, h: 0.0025, z: 0.066, anim: "action", travel: 0.045 }),
    box(-0.03, 0.155, { mat: "polymer", w: 0.013, h: 0.0085, z: 0.0275, bevel: 0.003 }),
    ...grip(0.0, { top: 0.022, len: 0.095, rake: 0.28, w: 0.0135, depth: 0.016, mat: "polymer", detail: true }),
    box(0.008, 0.048, { mat: "polymer", w: 0.0055, h: 0.0025, z: 0.006 }),
    ...light(0.07, 0.152, { y: 0, z: 0.012, r: 0.0105 }),
  ],
};

/** A clip-point fighting knife: the blade laid flat (a fuller down it), a steel guard and pommel, a ribbed grip. */
const KNIFE: ModelDef = {
  id: "knife",
  anchors: WEAPON_GEOMETRY.knife,
  rest: { roll: 0 },
  parts: [
    box(-0.114, -0.1, { mat: "steel", w: 0.0135, h: 0.0105, bevel: 0.004 }),
    box(-0.101, -0.011, { mat: "rubber", w: 0.012, w1: 0.0135, h: 0.0095, bevel: 0.007, detail: "ribs", n: 7 }),
    box(-0.013, -0.004, { mat: "steel", w: 0.025, h: 0.0065, bevel: 0.002 }),
    box(-0.005, 0.2, { mat: "steel", w: 0.0175, w1: 0, z: 0.0018, bevel: 0.004, curve: true }),
    box(0.012, 0.105, { mat: "gunmetal", w: 0.0021, y: -0.0035, z: 0.0022, bevel: 0.0015 }),
  ],
};

export const GUN_MODELS: readonly ModelDef[] = [CARBINE, SCATTERGUN, LONGSHOT, SIDEARM, KNIFE];
