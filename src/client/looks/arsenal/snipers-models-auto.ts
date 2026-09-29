/**
 * The auto-snipers' models (the model atlas, P7b; joined in snipers-models.ts):
 * the G3SG1 and the SCAR-20. Weapon frame and conventions as
 * snipers-models-bolt.ts; both lie on their left side, the ejection port up.
 *
 * - G3SG1: the classic lines — a long fixed stock with a cheek pad, a stamped
 *   parkerised receiver with the drum sight at its back, a scope on the claw
 *   mount, the slim vented handguard under the cocking tube (the cocking handle
 *   out to the left: the off hand slaps it at the end of a reload), the hooded
 *   front sight, a straight steel magazine canted forward, a slotted flash hider.
 * - SCAR-20: modern rails — a flat-dark-earth upper, one piece from the stock's
 *   hinge to the handguard's end, a rail the whole length of its top and rails
 *   down its sides and under it, the charging handle on the left, a folding
 *   black stock with a cheek riser, a straight magazine, a long free-floated
 *   barrel and its flash hider.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { barrel, grip, muzzle, rail, scope, stock } from "../model-kit";
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, RestPose } from "../model-types";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };
/** A part turned to stand across the gun (a disc's axis along y: a drum sight, a side turret). */
const ACROSS = { yaw: 0, pitch: 0, roll: Math.PI / 2 } as const;

// ------------------------------------------------------------------- G3SG1

export const G3SG1_ANCHORS: WeaponGeometry = {
  butt: -0.4,
  muzzle: 0.67,
  bore: 0.05,
  support: { x: 0.26, y: 0, z: 0.012 },
  port: { x: 0.04, y: 0.028, z: 0.055 },
  magWell: { x: 0.072, y: 0, z: -0.03 },
  // The cocking handle, folded forward on the left of the tube.
  handle: { x: 0.3, y: -0.046, z: 0.075 },
  travel: 0.065,
  kick: 0.085,
};

const G3SG1: ModelDef = {
  id: "g3sg1",
  anchors: G3SG1_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.065, color: [0.06, 0.063, 0.06] },
  parts: [
    ...stock(-0.39, -0.1, { z: 0.038, w0: 0.024, w1: 0.018, h0: 0.05, h1: 0.026, drop: 0.012, mat: "polymer", bevel: 0.009 }),
    box(-0.33, -0.16, { mat: "polymer", w: 0.0175, h: 0.008, z: 0.0765, bevel: 0.005, turn: { pitch: -0.041 } }),
    // The stamped receiver, its ejection port and the drum sight; the trigger group and grip under it.
    box(-0.1, 0.145, { mat: "parkerized", w: 0.0172, h: 0.021, z: 0.048, bevel: 0.004 }),
    box(0.018, 0.075, { mat: "paint-black", w: 0.0008, h: 0.0085, y: 0.0175, z: 0.058 }),
    { ...disc(P(-0.078, 0, 0.078), { mat: "parkerized", r: 0.012, h: 0.012, bevel: 0.003, detail: "ribs", n: 5 }), turn: ACROSS },
    box(-0.05, 0.07, { mat: "polymer", w: 0.0158, h: 0.012, z: 0.014, bevel: 0.004 }),
    ...grip(-0.004, { top: 0.012, len: 0.09, rake: 0.34, w: 0.013, depth: 0.016, mat: "polymer", detail: true }),
    box(0.002, 0.048, { mat: "polymer", w: 0.005, h: 0.0022, z: -0.004 }),
    // A straight steel magazine, canted forward (its foot ahead of its lips).
    box(0.06, 0.104, { mat: "parkerized", w: 0.0115, h: 0.057, z: -0.043, bevel: 0.003, anim: "mag", turn: { pitch: 0.14 } }),
    // The claw mount and the scope over the receiver.
    box(0.01, 0.16, { mat: "black", w: 0.013, h: 0.011, z: 0.078, bevel: 0.004 }),
    ...scope(-0.035, 0.29, { z: 0.113, r: 0.0162, eye: 0.0225, obj: 0.03 }),
    // The cocking tube over the slim vented handguard, the cocking handle out to the left, the hooded front sight.
    tube(0.145, 0.46, { mat: "parkerized", r: 0.0105, z: 0.074, solid: true, bevel: 0.003 }),
    tube(0.29, 0.31, { mat: "black", r: 0.0042, y: -0.03, z: 0.075, solid: true, turn: { yaw: Math.PI / 2 }, anim: "action", travel: 0.065 }),
    { ...ball(P(0.3, -0.046, 0.075), { mat: "black", r: 0.0065 }), anim: "action", travel: 0.065 },
    tube(0.145, 0.395, { mat: "polymer", r: 0.0205, r1: 0.0185, z: 0.042, solid: true, bevel: 0.005, detail: "holes", n: 9 }),
    box(0.44, 0.47, { mat: "parkerized", w: 0.011, h: 0.017, z: 0.082, bevel: 0.004 }),
    ...barrel(0.145, 0.615, { r: 0.0098, z: 0.05 }),
    ...muzzle("hider", 0.605, 0.67, { r: 0.012, z: 0.05 }),
  ],
};

// ----------------------------------------------------------------- SCAR-20

export const SCAR20_ANCHORS: WeaponGeometry = {
  butt: -0.365,
  muzzle: 0.71,
  bore: 0.05,
  support: { x: 0.25, y: 0, z: 0.014 },
  port: { x: 0.05, y: 0.028, z: 0.056 },
  magWell: { x: 0.08, y: 0, z: -0.03 },
  // The charging handle, forward on the upper's left.
  handle: { x: 0.14, y: -0.04, z: 0.066 },
  travel: 0.08,
  kick: 0.075,
};

const SCAR20: ModelDef = {
  id: "scar20",
  anchors: SCAR20_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.06, color: [0.03, 0.032, 0.035] },
  parts: [
    // The folding stock: a skeleton — the top bar under its cheek riser, the butt and its pad, a lower bar rising
    // to the hinge.
    box(-0.36, -0.335, { mat: "black", w: 0.022, h: 0.049, z: 0.037, bevel: 0.006 }),
    box(-0.367, -0.357, { mat: "rubber", w: 0.023, h: 0.05, z: 0.037, bevel: 0.003 }),
    box(-0.345, -0.13, { mat: "black", w: 0.019, h: 0.012, z: 0.07, bevel: 0.005 }),
    box(-0.32, -0.19, { mat: "black", w: 0.015, h: 0.007, z: 0.087, bevel: 0.004 }),
    box(-0.345, -0.13, { mat: "black", w: 0.016, h: 0.008, z: 0.017, bevel: 0.004, turn: { pitch: 0.12 } }),
    box(-0.15, -0.115, { mat: "black", w: 0.019, h: 0.024, z: 0.05, bevel: 0.004 }),
    // The upper: one piece from the hinge to the handguard's end, its rails, the port and the charging handle.
    box(-0.12, 0.35, { mat: "tan", w: 0.0205, h: 0.019, z: 0.061, bevel: 0.004 }),
    ...rail(-0.11, 0.345, { top: 0.0835, w: 0.0115, mat: "tan" }),
    box(0.17, 0.34, { mat: "tan", w: 0.0232, h: 0.0065, z: 0.057, bevel: 0.002, detail: "serrate", n: 17 }),
    box(0.17, 0.34, { mat: "tan", w: 0.0085, h: 0.004, z: 0.039, bevel: 0.0015, detail: "serrate", n: 17 }),
    box(0.028, 0.082, { mat: "paint-black", w: 0.0008, h: 0.009, y: 0.0208, z: 0.061 }),
    box(0.128, 0.152, { mat: "black", w: 0.013, h: 0.005, y: -0.027, z: 0.066, bevel: 0.002, anim: "action", travel: 0.08 }),
    // The lower: its grip, the trigger guard and a straight twenty-round box.
    box(-0.105, 0.13, { mat: "tan", w: 0.018, h: 0.013, z: 0.029, bevel: 0.004 }),
    ...grip(-0.004, { top: 0.016, len: 0.09, rake: 0.33, w: 0.0135, depth: 0.016, mat: "black", detail: true }),
    box(0.002, 0.05, { mat: "black", w: 0.005, h: 0.0022, z: -0.0 }),
    box(0.06, 0.106, { mat: "black", w: 0.0112, h: 0.06, z: -0.043, bevel: 0.003, anim: "mag", turn: { pitch: 0.06 } }),
    // The gas block at the handguard's end, the long barrel and its flash hider.
    box(0.35, 0.372, { mat: "black", w: 0.012, h: 0.013, z: 0.062, bevel: 0.003 }),
    ...barrel(0.35, 0.655, { r: 0.0105, r1: 0.0095, z: 0.05, mat: "black" }),
    ...muzzle("hider", 0.645, 0.71, { r: 0.0122, z: 0.05 }),
    // The scope in its rings on the top rail.
    box(-0.02, 0.0, { mat: "black", w: 0.02, h: 0.018, z: 0.1, bevel: 0.003 }),
    box(0.15, 0.17, { mat: "black", w: 0.02, h: 0.018, z: 0.1, bevel: 0.003 }),
    ...scope(-0.065, 0.27, { z: 0.121, r: 0.0162, eye: 0.0225, obj: 0.03 }),
  ],
};

export const AUTO_SNIPER_MODELS: readonly ModelDef[] = [G3SG1, SCAR20];
