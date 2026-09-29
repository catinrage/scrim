/**
 * The semi-automatic shotgun's model (the model atlas, P7b; joined in
 * shotguns-models.ts): the XM1014. Weapon frame and conventions as
 * shotguns-models-pump.ts.
 *
 * XM1014: all black — a telescoping stock on its buffer tube (a cheek rest on
 * top), a pistol grip, the receiver with its top rail and the ghost-ring rear
 * sight's ears, the bolt handle on the right, a ribbed forend ending at the
 * gas system — the two steel pistons that work it, one each side between the
 * barrel and the magazine tube —, the barrel with its ringed front sight, the
 * tube's cap and the band that holds them.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { barrel, grip, muzzle, rail } from "../model-kit";
import { box, tube } from "../model-parts";
import type { ModelDef, RestPose } from "../model-types";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };

export const XM1014_ANCHORS: WeaponGeometry = {
  butt: -0.305,
  muzzle: 0.605,
  bore: 0.05,
  support: { x: 0.26, y: 0, z: 0.006 },
  port: { x: 0.05, y: 0.03, z: 0.052 },
  magWell: { x: 0.09, y: 0, z: -0.018 },
  // The bolt handle, on the right of the receiver.
  handle: { x: 0.045, y: 0.03, z: 0.05 },
  travel: 0.05,
  kick: 0.085,
};

/** The gas pistons: a steel cylinder either side of the tube's top, at the forend's end. */
const piston = (side: number) =>
  tube(0.355, 0.445, { mat: "steel", r: 0.0052, y: side * 0.0112, z: 0.036, solid: true, bevel: 0.0015, detail: "ribs", n: 3 });

const XM1014: ModelDef = {
  id: "xm1014",
  anchors: XM1014_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.07, color: [0.03, 0.032, 0.035] },
  parts: [
    // The telescoping stock on its buffer tube: the butt, its pad, the cheek rest.
    tube(-0.24, -0.06, { mat: "black", r: 0.0128, z: 0.052, solid: true, bevel: 0.003 }),
    box(-0.3, -0.175, { mat: "polymer", w: 0.021, w1: 0.017, h: 0.047, h1: 0.03, z: 0.036, bevel: 0.008 }),
    box(-0.307, -0.297, { mat: "rubber", w: 0.0215, h: 0.048, z: 0.036, bevel: 0.003 }),
    box(-0.28, -0.165, { mat: "polymer", w: 0.0155, h: 0.0085, z: 0.077, bevel: 0.004 }),
    ...grip(0.0, { top: 0.014, len: 0.09, rake: 0.34, w: 0.0135, depth: 0.016, mat: "polymer", detail: true }),
    // The receiver: its rail, the rear sight's ears, the port and the bolt handle on the right, the guard.
    box(-0.065, 0.14, { mat: "black", w: 0.0172, h: 0.022, z: 0.05, bevel: 0.004 }),
    ...rail(-0.035, 0.13, { top: 0.0755, w: 0.0105 }),
    box(-0.058, -0.036, { mat: "black", w: 0.0135, h: 0.011, z: 0.084, bevel: 0.003 }),
    box(0.028, 0.085, { mat: "paint-black", w: 0.0008, h: 0.0095, y: 0.0176, z: 0.053 }),
    tube(0.034, 0.056, { mat: "steel", r: 0.0045, y: 0.024, z: 0.05, solid: true, turn: { yaw: Math.PI / 2 }, anim: "action", travel: 0.05 }),
    box(-0.045, 0.07, { mat: "black", w: 0.0158, h: 0.011, z: 0.02, bevel: 0.004 }),
    box(0.0, 0.056, { mat: "black", w: 0.0052, h: 0.0024, z: 0.002 }),
    // The ribbed forend, then the gas pistons, the barrel and the magazine tube under it, the band, the cap.
    box(0.14, 0.358, { mat: "polymer", w: 0.0235, w1: 0.0215, h: 0.0205, z: 0.036, bevel: 0.008, detail: "ribs", n: 9 }),
    piston(1),
    piston(-1),
    box(0.44, 0.458, { mat: "black", w: 0.0118, h: 0.021, z: 0.038, bevel: 0.003 }),
    tube(0.14, 0.5, { mat: "black", r: 0.0102, z: 0.025, solid: true, bevel: 0.002 }),
    tube(0.5, 0.528, { mat: "black", r: 0.0118, r1: 0.0105, z: 0.025, solid: true, bevel: 0.003, detail: "knurl", n: 5 }),
    ...barrel(0.14, 0.592, { r: 0.0108, z: 0.05, mat: "black" }),
    ...muzzle("crown", 0.59, 0.605, { r: 0.0108, z: 0.05, mat: "black" }),
    box(0.548, 0.572, { mat: "black", w: 0.0088, h: 0.012, z: 0.066, bevel: 0.0025 }),
  ],
};

export const AUTO_SHOTGUN_MODELS: readonly ModelDef[] = [XM1014];
