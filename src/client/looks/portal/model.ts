/**
 * The portal gun's model (the model atlas, P7b): a lab device, not a gun —
 * a long shell of glossy white ceramic tapering to a dark waist band, a
 * gunmetal core ringed by three glowing coils, a glass chamber along its back
 * with the charge glowing in it, the emitter's black collar at the front and
 * its glowing core held in three white claws (top, left, right), a pistol
 * grip, a fore handle for the off hand, and an orange telltale at the tail —
 * blue and orange, the two ends it opens. Solid parts: it reads from above in
 * the hands and on its side on the floor. Anchors in the weapon frame (the
 * grip at the origin, the bore over it).
 */
import { grip } from "../model-kit";
import { ball, box, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

/** The body's axis over the grip (m): the bore of a rifle. */
const Z = 0.056;
const BLUE = "glow-portal-blue";

export const PORTAL_GUN_MODEL: ModelDef = {
  id: "portal-gun",
  anchors: {
    butt: -0.215,
    muzzle: 0.4,
    bore: Z,
    support: P(0.165, -0.004, 0.0),
    port: P(0.05, 0.03, Z),
    magWell: P(-0.05, 0, 0.0),
    handle: P(-0.02, 0, Z + 0.05),
    travel: 0,
    kick: 0.022,
  },
  rest: { roll: Math.PI / 2 },
  held: { len: 0.04, color: [0.6, 0.62, 0.64] },
  parts: [
    // The shell: a long white ellipsoid over the grip, its tail rounded off behind the hand.
    ball(P(-0.04, 0, Z), { mat: "ceramic", r: 0.172, ry: 0.044, rz: 0.047 }),
    // A dark band round its waist where the shell meets the core.
    tube(0.03, 0.048, { mat: "black", r: 0.041, z: Z, solid: true, bevel: 0.004 }),
    // The core, narrowing forward, and the three coils round it.
    tube(0.048, 0.255, { mat: "gunmetal", r: 0.027, r1: 0.023, z: Z, solid: true, bevel: 0.004 }),
    tube(0.075, 0.091, { mat: BLUE, r: 0.034, z: Z, solid: true, bevel: 0.004 }),
    tube(0.121, 0.137, { mat: BLUE, r: 0.032, z: Z, solid: true, bevel: 0.004 }),
    tube(0.167, 0.183, { mat: BLUE, r: 0.03, z: Z, solid: true, bevel: 0.004 }),
    // A white spine over the core, between the coils' tops.
    box(0.05, 0.235, { mat: "ceramic", w: 0.013, w1: 0.008, h: 0.006, z: Z + 0.032, bevel: 0.004 }),
    // The chamber along the back: its glass, then the charge glowing in it.
    tube(-0.125, 0.02, { mat: "glass", r: 0.012, z: Z + 0.047, solid: true, bevel: 0.004 }),
    tube(-0.115, 0.01, { mat: BLUE, r: 0.0055, z: Z + 0.055, solid: true }),
    // The emitter: its black collar, the glowing core in its mouth.
    tube(0.25, 0.272, { mat: "black", r: 0.034, r1: 0.03, z: Z, solid: true, bevel: 0.005 }),
    ball(P(0.284, 0, Z), { mat: BLUE, r: 0.019 }),
    // Three claws reaching forward round the core, tipped in: the top one, the left, the right.
    box(0.262, 0.4, { mat: "ceramic", w: 0.0075, w1: 0.004, h: 0.006, h1: 0.0035, z: Z + 0.032, bevel: 0.003, turn: { pitch: -0.12 } }),
    box(0.262, 0.395, { mat: "ceramic", w: 0.006, w1: 0.0035, h: 0.0075, h1: 0.004, y: 0.028, z: Z - 0.014, bevel: 0.003, turn: { yaw: -0.12 } }),
    box(0.262, 0.395, { mat: "ceramic", w: 0.006, w1: 0.0035, h: 0.0075, h1: 0.004, y: -0.028, z: Z - 0.014, bevel: 0.003, turn: { yaw: 0.12 } }),
    // The fore handle the off hand holds, under the core.
    box(0.13, 0.2, { mat: "polymer", w: 0.013, h: 0.022, z: Z - 0.05, bevel: 0.006 }),
    // The grip, and its trigger guard.
    ...grip(0, { top: 0.018, len: 0.092, rake: 0.3, w: 0.0135, depth: 0.017, mat: "polymer", detail: true }),
    box(0.004, 0.056, { mat: "black", w: 0.005, h: 0.0022, z: -0.004 }),
    // The telltale at the tail: the other end's colour.
    ball(P(-0.19, 0, Z + 0.034), { mat: "glow-portal-orange", r: 0.0075 }),
  ],
};

export const PORTAL_MODELS: readonly ModelDef[] = [PORTAL_GUN_MODEL];
