/**
 * The pump shotguns' models (the model atlas, P7b; joined in
 * shotguns-models.ts): the Nova, the Sawed-Off and the MAG-7. Weapon frame:
 * the firing hand's grip at the origin, x along the barrel, y right, z up, the
 * bore 5 cm over the grip; the pump slides back by the anchors' travel (anim
 * "action": the rig racks it after each shot and at the end of a reload). They
 * lie on their left side, the ejection port up.
 *
 * - Nova: one piece of black polymer from the butt to the tall receiver, a
 *   long plain barrel with its bead, the magazine tube under it to a big cap,
 *   a long grooved pump.
 * - Sawed-Off: stubby and blued — a walnut bird's-head grip and pump, the
 *   barrel and the magazine tube cut off flush and banded together, so its
 *   muzzle reads as a double's two bores; three shells in a saddle on the
 *   receiver's left.
 * - MAG-7: boxy — a grey steel receiver, the box magazine in the fat pistol
 *   grip (its floorplate under it), an oversized square pump with a hand stop,
 *   a short barrel under a top rail, a folding tube stock.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { bead, barrel, grip, muzzle, stock } from "../model-kit";
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef, RestPose } from "../model-types";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };

/** A pump: a grooved forend sliding back by `travel`. */
const pump = (x0: number, x1: number, o: { w: number; h: number; z: number; travel: number; mat: string; n: number }): PartDef =>
  box(x0, x1, { mat: o.mat, w: o.w, h: o.h, z: o.z, bevel: Math.min(o.w, o.h) * 0.45, detail: "ribs", n: o.n, anim: "action", travel: o.travel });

// -------------------------------------------------------------------- Nova

export const NOVA_ANCHORS: WeaponGeometry = {
  butt: -0.35,
  muzzle: 0.665,
  bore: 0.05,
  support: { x: 0.31, y: 0, z: 0.0 },
  port: { x: 0.06, y: 0.03, z: 0.052 },
  magWell: { x: 0.095, y: 0, z: -0.018 },
  handle: { x: 0.31, y: 0, z: 0.0 },
  travel: 0.09,
  kick: 0.11,
};

const NOVA: ModelDef = {
  id: "nova",
  anchors: NOVA_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.07, color: [0.03, 0.032, 0.035] },
  parts: [
    // Stock, grip and receiver moulded as one: a sporter stock dropping to its wrist, the grip, the tall receiver.
    // The stock runs on under the receiver, its belly meeting the pistol grip moulded into it.
    ...stock(-0.345, -0.04, { z: 0.034, w0: 0.026, w1: 0.019, h0: 0.05, h1: 0.026, drop: 0.03, mat: "polymer", bevel: 0.011 }),
    ...grip(-0.018, { top: 0.03, len: 0.082, rake: 0.5, w: 0.0148, depth: 0.025, mat: "polymer", detail: true }),
    box(-0.14, -0.07, { mat: "polymer", w: 0.019, h: 0.013, z: 0.059, bevel: 0.006, turn: { pitch: 0.13 } }),
    box(-0.095, 0.135, { mat: "polymer", w: 0.0192, h: 0.0265, z: 0.045, bevel: 0.007 }),
    box(-0.07, 0.13, { mat: "polymer", w: 0.0075, h: 0.004, z: 0.0725, bevel: 0.002 }),
    box(0.03, 0.09, { mat: "paint-black", w: 0.0008, h: 0.0105, y: 0.019, z: 0.052 }),
    box(-0.052, 0.012, { mat: "polymer", w: 0.0062, h: 0.0035, z: 0.013, bevel: 0.002 }),
    // A long plain barrel, its crown and bead; the magazine tube and its cap, the band that holds them.
    ...barrel(0.13, 0.65, { r: 0.0115, z: 0.05 }),
    ...muzzle("crown", 0.648, 0.665, { r: 0.0115, z: 0.05 }),
    bead(0.655, 0, 0.0635, 0.0028, "brass"),
    tube(0.13, 0.52, { mat: "gunmetal", r: 0.0102, z: 0.027, solid: true, bevel: 0.002 }),
    tube(0.52, 0.556, { mat: "polymer", r: 0.0122, r1: 0.011, z: 0.027, solid: true, bevel: 0.004, detail: "knurl", n: 6 }),
    box(0.492, 0.512, { mat: "gunmetal", w: 0.0112, h: 0.021, z: 0.039, bevel: 0.003 }),
    pump(0.2, 0.43, { mat: "polymer", w: 0.0255, h: 0.0185, z: 0.031, travel: 0.09, n: 10 }),
  ],
};

// --------------------------------------------------------------- Sawed-Off

export const SAWED_OFF_ANCHORS: WeaponGeometry = {
  butt: -0.14,
  muzzle: 0.445,
  bore: 0.05,
  support: { x: 0.25, y: 0, z: 0.0 },
  port: { x: 0.06, y: 0.03, z: 0.052 },
  magWell: { x: 0.09, y: 0, z: -0.02 },
  handle: { x: 0.25, y: 0, z: 0.0 },
  travel: 0.07,
  kick: 0.14,
};

/** A shell standing in the side saddle at x: its red hull, its brass head up. */
const saddleShell = (x: number): PartDef[] => [
  tube(x - 0.0115, x + 0.0115, { mat: "hull-red", r: 0.0082, y: -0.0275, z: 0.046, solid: true, bevel: 0.002, turn: { pitch: Math.PI / 2 } }),
  disc(P(x, -0.0275, 0.0585), { mat: "brass", r: 0.0084, h: 0.0012, bevel: 0.001 }),
];

const SAWED_OFF: ModelDef = {
  id: "sawedoff",
  anchors: SAWED_OFF_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.07, color: [0.03, 0.032, 0.035] },
  parts: [
    // The walnut bird's-head grip, swept back and down to its round head.
    ...grip(-0.018, { top: 0.036, len: 0.095, rake: 0.66, w: 0.0155, depth: 0.024, mat: "wood", detail: true }),
    ball(P(-0.09, 0, -0.03), { mat: "wood", r: 0.034, ry: 0.0162, rz: 0.024, turn: { pitch: 0.35 } }),
    // The blued receiver, its port, the guard, and the shell saddle on its left.
    box(-0.055, 0.14, { mat: "gunmetal", w: 0.0178, h: 0.025, z: 0.045, bevel: 0.005 }),
    box(-0.035, 0.14, { mat: "gunmetal", w: 0.0062, h: 0.003, z: 0.0715, bevel: 0.0015, detail: "serrate", n: 14 }),
    box(0.03, 0.09, { mat: "paint-black", w: 0.0008, h: 0.0105, y: 0.018, z: 0.052 }),
    box(-0.03, 0.03, { mat: "gunmetal", w: 0.0055, h: 0.003, z: 0.011, bevel: 0.0015 }),
    box(0.005, 0.1, { mat: "black", w: 0.004, h: 0.016, y: -0.021, z: 0.046, bevel: 0.002 }),
    ...saddleShell(0.022),
    ...saddleShell(0.052),
    ...saddleShell(0.082),
    // The barrel and the tube cut off flush: two bores side by side at the muzzle, banded together.
    ...barrel(0.14, 0.432, { r: 0.0128, z: 0.05 }),
    ...muzzle("crown", 0.43, 0.445, { r: 0.0128, z: 0.05 }),
    tube(0.14, 0.445, { mat: "gunmetal", r: 0.0118, z: 0.0235, solid: true, bevel: 0.002, detail: "bore", param: 0.0075 }),
    box(0.402, 0.424, { mat: "gunmetal", w: 0.0138, h: 0.0245, z: 0.0368, bevel: 0.004 }),
    bead(0.437, 0, 0.0645, 0.003, "brass"),
    pump(0.17, 0.33, { mat: "wood", w: 0.025, h: 0.018, z: 0.029, travel: 0.07, n: 8 }),
  ],
};

// ------------------------------------------------------------------- MAG-7

export const MAG7_ANCHORS: WeaponGeometry = {
  butt: -0.33,
  muzzle: 0.455,
  bore: 0.052,
  support: { x: 0.23, y: 0, z: -0.002 },
  port: { x: 0.08, y: 0.03, z: 0.058 },
  // The magazine goes up into the pistol grip.
  magWell: { x: -0.012, y: 0, z: -0.075 },
  handle: { x: 0.23, y: 0, z: -0.002 },
  travel: 0.08,
  kick: 0.12,
};

const MAG7: ModelDef = {
  id: "mag7",
  anchors: MAG7_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.05, color: [0.03, 0.032, 0.035] },
  parts: [
    // The folding stock: two steel tubes, the hinge and the butt plate.
    tube(-0.32, -0.095, { mat: "steel", r: 0.0068, z: 0.062, solid: true, bevel: 0.002 }),
    tube(-0.32, -0.095, { mat: "steel", r: 0.0062, z: 0.01, solid: true, bevel: 0.002, turn: { pitch: 0.13 } }),
    box(-0.335, -0.318, { mat: "rubber", w: 0.019, h: 0.042, z: 0.032, bevel: 0.004 }),
    box(-0.1, -0.078, { mat: "black", w: 0.017, h: 0.024, z: 0.045, bevel: 0.004 }),
    // The boxy steel receiver, the rail along its top and its port; the front sight post on the barrel.
    box(-0.08, 0.15, { mat: "grey", w: 0.0215, h: 0.0285, z: 0.046, bevel: 0.004 }),
    box(-0.065, 0.14, { mat: "black", w: 0.0085, h: 0.0035, z: 0.078, bevel: 0.0015, detail: "serrate", n: 20 }),
    box(0.05, 0.11, { mat: "paint-black", w: 0.0008, h: 0.0105, y: 0.0218, z: 0.056 }),
    box(0.418, 0.432, { mat: "black", w: 0.0045, h: 0.009, z: 0.071, bevel: 0.0015 }),
    // The fat pistol grip with the magazine in it (its floorplate below), the trigger guard ahead of it.
    ...grip(0.0, { top: 0.02, len: 0.1, rake: 0.18, w: 0.0172, depth: 0.023, mat: "polymer", detail: true }),
    box(-0.044, 0.004, { mat: "black", w: 0.0165, h: 0.0065, z: -0.086, bevel: 0.003, anim: "mag", turn: { pitch: -0.18 } }),
    box(0.024, 0.078, { mat: "black", w: 0.006, h: 0.003, z: -0.006, bevel: 0.0015 }),
    box(0.07, 0.08, { mat: "black", w: 0.006, h: 0.012, z: 0.006, bevel: 0.0015 }),
    // The short barrel and its crown; the oversized pump with its hand stop.
    ...barrel(0.15, 0.442, { r: 0.0125, z: 0.052 }),
    ...muzzle("crown", 0.44, 0.455, { r: 0.0125, z: 0.052 }),
    pump(0.14, 0.31, { mat: "polymer", w: 0.0285, h: 0.03, z: 0.026, travel: 0.08, n: 7 }),
    box(0.305, 0.325, { mat: "polymer", w: 0.029, h: 0.041, z: 0.017, bevel: 0.006, anim: "action", travel: 0.08 }),
  ],
};

export const PUMP_SHOTGUN_MODELS: readonly ModelDef[] = [NOVA, SAWED_OFF, MAG7];
