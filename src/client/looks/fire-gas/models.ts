/**
 * Fire and gas's models (P7b's parts; Phases 4–5): the Molotov, the gas grenade, the flamethrower and its tanks.
 *
 * - **Molotov**: a green glass bottle (night vision's green lens glass: the atlas holds 64 materials) held in the right hand, neck forward — its fuel amber through the glass up to
 *   the shoulder, a torn paper label, the glass lip, and a grimy rag stuffed in the neck and hanging out of it (its
 *   tip is where the wick's flame burns: the look's `wick.at`).
 * - **Gas grenade**: a stubby olive-grey canister, a yellow band and its vent holes round the top, the fuze, spoon and
 *   ring as the grenades have.
 * - **Flamethrower**: the gun — a long steel wand held at the hip: the valve body over the rear grip and its trigger,
 *   the fuel hose's coupling under its back, the barrel with a perforated heat shield over its front half, the front
 *   grip under it, and at the muzzle the nozzle in its shroud, with the igniter's housing beneath it and the pilot
 *   light's glowing element in its mouth (anim "heat": the shown pilot) —; and the tanks its bearer wears (the soldier
 *   shader draws them on the back while it is carried, the hose from the tanks' outlet to the gun's coupling:
 *   `ModelDef.hose`): two tall fuel tanks side by side on a frame, their domed tops and filler caps, the pressure
 *   bottle between them, its valve and gauge, the carrying straps, and the outlet at the bottom right.
 *
 * The weapon frame (x forward from the hand, y right, z up); the tanks' frame is the wearer's (x toward its front,
 * y to its right, z up, the pack's middle at the origin).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { strut, pistolGrip, trigger, W } from "../arsenal/heavy-kit";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A thrown thing's anchors: held in the right hand, `muzzle` its front (a Molotov's: the rag's tip). */
function thrownGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 };
}

/** The rag's tip in the Molotov's frame: where its flame burns. */
export const RAG_TIP = P(0.235, 0, -0.028);

/**
 * The bottle: its body (the fuel's amber up to the shoulder, dark green glass above), a paper label round it, the
 * shoulder and neck, the lip, and the rag out of the neck, drooping forward.
 */
const MOLOTOV: ModelDef = {
  id: "molotov",
  anchors: thrownGeometry(-0.1, RAG_TIP.x, 0.04),
  rest: { roll: 0 },
  parts: [
    tube(-0.105, 0.045, { mat: "amber", r: 0.034, solid: true, bevel: 0.006 }),
    tube(0.045, 0.07, { mat: "lens-nv", r: 0.034, solid: true, bevel: 0.004 }),
    // The label: torn paper round the body, a little proud of the glass.
    tube(-0.07, 0.0, { mat: "paint-cream", r: 0.0346, solid: true, bevel: 0.002 }),
    box(-0.06, -0.01, { mat: "paint-red", w: 0.012, z: 0.0348 }),
    // The shoulder narrowing to the neck, the neck and its lip.
    tube(0.07, 0.105, { mat: "lens-nv", r: 0.034, r1: 0.014, solid: true, bevel: 0.004 }),
    tube(0.105, 0.16, { mat: "lens-nv", r: 0.0135, solid: true, bevel: 0.002 }),
    tube(0.156, 0.165, { mat: "lens-nv", r: 0.0158, solid: true, bevel: 0.002 }),
    // The rag: a wad in the neck, its tail hanging out and drooping forward, a torn end.
    tube(0.15, 0.185, { mat: "tan", r: 0.012, solid: true, bevel: 0.005 }),
    box(0.17, 0.225, { mat: "tan", w: 0.016, w1: 0.012, h: 0.006, z: -0.012, bevel: 0.004, turn: { pitch: -0.45 } }),
    box(0.212, 0.245, { mat: "tan", w: 0.011, w1: 0.007, h: 0.004, z: -0.027, bevel: 0.003, turn: { pitch: -0.8, yaw: 0.3 } }),
  ],
};

/** The fuze on the +x end at x0, its spoon back along the top to (x1, z1), and the ring on the right (the grenades' own). */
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

/** The gas canister: olive-grey, a yellow band, the vent holes round its top ring, the fuze. */
const GAS_GRENADE: ModelDef = {
  id: "gas-grenade",
  anchors: thrownGeometry(-0.05, 0.05, 0.04),
  rest: { roll: 0 },
  parts: [
    tube(-0.048, 0.03, { mat: "paint-grey", r: 0.032, solid: true, bevel: 0.003 }),
    tube(-0.012, 0.004, { mat: "paint-yellow", r: 0.0325, solid: true, bevel: 0.001 }),
    tube(-0.036, -0.026, { mat: "paint-yellow", r: 0.0325, solid: true, bevel: 0.001 }),
    // The vent ring at its top: the holes the gas jets out of.
    tube(0.03, 0.042, { mat: "gunmetal", r: 0.029, solid: true, bevel: 0.002, detail: "holes", n: 8 }),
    ...fuze(0.042, 0.012, -0.014, 0.034),
  ],
};

/** The barrel's axis over the grip (m): the wand sits low over the hand. */
const AXIS = 0.03;

const FLAMETHROWER_ANCHORS: WeaponGeometry = {
  butt: -0.24,
  muzzle: 0.8,
  bore: AXIS,
  // The off hand on the front grip under the barrel.
  support: W(0.44, 0, -0.035),
  port: W(0.2, 0.03, AXIS),
  magWell: W(-0.2, 0, -0.03),
  handle: W(-0.2, 0.03, 0.0),
  travel: 0,
  kick: 0.002,
};

/**
 * The gun: the valve body and the hose coupling at the back, the rear grip and trigger, the barrel and its heat
 * shield, the front grip, the nozzle's shroud and tip, the igniter's housing under it and the pilot's element.
 */
const FLAMETHROWER: ModelDef = {
  id: "flamethrower",
  anchors: FLAMETHROWER_ANCHORS,
  rest: { roll: Math.PI / 2 },
  // The hose from the tanks meets it at the coupling under the valve body.
  hose: P(-0.215, 0.0, -0.035),
  parts: [
    // The valve body: a block over the grip, its handwheel on the left, the coupling hanging under its back.
    box(-0.23, 0.06, { mat: "gunmetal", w: 0.03, h: 0.032, z: AXIS, bevel: 0.006 }),
    disc(P(-0.1, -0.036, AXIS + 0.004), { mat: "black", r: 0.022, h: 0.004, turn: { roll: Math.PI / 2 }, detail: "knurl", n: 10 }),
    tube(-0.24, -0.19, { mat: "brass", r: 0.016, z: -0.03, solid: true, bevel: 0.003, detail: "ribs", n: 4 }),
    // The barrel from the valve to the nozzle, and the perforated heat shield over its front half.
    tube(0.06, 0.7, { mat: "gunmetal", r: 0.016, z: AXIS, solid: true, bevel: 0.002 }),
    tube(0.3, 0.66, { mat: "black", r: 0.027, z: AXIS, solid: true, bevel: 0.003, detail: "holes", n: 10 }),
    tube(0.29, 0.31, { mat: "steel", r: 0.029, z: AXIS, solid: true, bevel: 0.002 }),
    tube(0.65, 0.67, { mat: "steel", r: 0.029, z: AXIS, solid: true, bevel: 0.002 }),
    // The nozzle: its flared shroud and the tip in its mouth.
    tube(0.7, 0.785, { mat: "black", r: 0.022, r1: 0.027, z: AXIS, solid: true, bevel: 0.003, detail: "slots", n: 6 }),
    tube(0.765, 0.8, { mat: "steel", r: 0.009, r1: 0.007, z: AXIS, solid: true, bevel: 0.002, detail: "bore", param: 0.004 }),
    // The igniter under the nozzle: its housing, the cable back along the barrel, and the pilot's glowing element.
    box(0.66, 0.77, { mat: "black", w: 0.014, h: 0.013, z: AXIS - 0.034, bevel: 0.004 }),
    box(0.3, 0.66, { mat: "rubber", w: 0.004, h: 0.004, y: 0.012, z: AXIS - 0.026, bevel: 0.002 }),
    ball(P(0.778, 0, AXIS - 0.034), { mat: "steel", r: 0.009, anim: "heat" }),
    // The front grip under the barrel (the off hand's), on its clamp.
    tube(0.42, 0.46, { mat: "steel", r: 0.02, z: AXIS, solid: true, bevel: 0.002 }),
    strut([0.44, 0, AXIS - 0.015], [0.43, 0, -0.1], 0.013, "wood"),
    // The rear grip under the valve body, its guard and trigger (the fuel valve's lever).
    ...pistolGrip(-0.02, { top: 0.005, len: 0.105, rake: 0.2, w: 0.016, depth: 0.02, mat: "wood" }),
    strut([-0.04, 0, -0.075], [0.05, 0, -0.002], 0.005, "black"),
    trigger(0.02, 0.0),
  ],
};

/** A fuel tank on the frame: a tall olive cylinder at (x, y), its domed top, a band round it, the filler cap. */
function tank(x: number, y: number): PartDef[] {
  return [
    disc(P(x, y, -0.02), { mat: "paint-olive", r: 0.086, h: 0.2, bevel: 0.012 }),
    ball(P(x, y, 0.18), { mat: "paint-olive", r: 0.086, rz: 0.04 }),
    disc(P(x, y, -0.13), { mat: "black", r: 0.0875, h: 0.014, bevel: 0.003 }),
    disc(P(x, y, 0.215), { mat: "steel", r: 0.02, h: 0.014, bevel: 0.003, detail: "knurl", n: 8 }),
  ];
}

/**
 * The tanks: the frame against the back, two fuel tanks side by side, the pressure bottle between them (behind),
 * its valve and gauge, the straps over the shoulders, the manifold across the bottom and the outlet at its right.
 */
const FLAMETHROWER_TANKS: ModelDef = {
  id: "flamethrower-tanks",
  hose: P(-0.02, 0.13, -0.225),
  parts: [
    // The frame against the back.
    box(0.065, 0.085, { mat: "black", w: 0.15, h: 0.2, z: -0.02, bevel: 0.004 }),
    ...tank(-0.07, -0.095),
    ...tank(-0.07, 0.095),
    // The pressure bottle between them, set back; its valve and the gauge's face.
    disc(P(-0.17, 0, -0.03), { mat: "steel", r: 0.05, h: 0.17, bevel: 0.008 }),
    ball(P(-0.17, 0, 0.14), { mat: "steel", r: 0.05, rz: 0.026 }),
    disc(P(-0.17, 0, 0.178), { mat: "brass", r: 0.013, h: 0.015, bevel: 0.002 }),
    disc(P(-0.215, 0.0, 0.1), { mat: "paint-white", r: 0.017, h: 0.004, turn: { pitch: Math.PI / 2 } }),
    // The straps over the shoulders.
    box(0.07, 0.09, { mat: "leather", w: 0.02, h: 0.004, y: -0.07, z: 0.19, bevel: 0.003 }),
    box(0.07, 0.09, { mat: "leather", w: 0.02, h: 0.004, y: 0.07, z: 0.19, bevel: 0.003 }),
    // The manifold across the tanks' feet, and the outlet elbow at its right the hose leaves by.
    tube(-0.13, 0.05, { mat: "brass", r: 0.012, y: 0.0, z: -0.215, solid: true, bevel: 0.002, turn: { yaw: Math.PI / 2 } }),
    tube(-0.06, 0.0, { mat: "gunmetal", r: 0.018, y: 0.13, z: -0.225, solid: true, bevel: 0.003, detail: "ribs", n: 3 }),
  ],
};

export const FIRE_GAS_MODELS: readonly ModelDef[] = [MOLOTOV, GAS_GRENADE, FLAMETHROWER, FLAMETHROWER_TANKS];
