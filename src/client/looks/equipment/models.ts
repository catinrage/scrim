/**
 * Phase 6's models (P7b's parts): what the equipment looks like in the hand,
 * on the floor and — the ammo box's crate — put down in the world. Each is
 * read from above first: the bandage a white roll with its tail loose and an
 * olive paper band, the medkit a red case with a white cross, the ammo box an
 * olive can with its yellow stencil and a carrying handle; its crate the same
 * can opened, the lid back on its hinge and the belts of brass inside (empty:
 * dark inside, the lid down flat beside it); the gas mask a grey-olive face
 * piece, its two glass eyes and the filter canister on its cheek; the night
 * vision a black binocular on its mount with green-tinted lenses; thermal
 * goggles a boxy housing with one wide dark objective.
 *
 * The weapon frame (x forward from the hand, y right, z up). The consumables
 * and the ammo box sit in the right hand as a grenade does (`grenade` hold):
 * their anchors are a grenade's, sized to them.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A thing held in the right hand (no support, no muzzle): its grip at the hand, `back` to `front` along x. */
function handGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 };
}

/** A rolled field dressing: a white roll across the hand, its tail hanging loose forward, an olive paper band round it. */
const BANDAGE: ModelDef = {
  id: "bandage",
  anchors: handGeometry(-0.03, 0.09, 0.03),
  rest: { roll: 0 },
  parts: [
    tube(-0.045, 0.045, { mat: "cloth", r: 0.031, solid: true, bevel: 0.009, detail: "ribs", n: 10, turn: { yaw: Math.PI / 2 } }),
    // The paper band round its middle, and the roll's hollow core showing at its ends.
    tube(-0.01, 0.01, { mat: "paint-olive", r: 0.0315, solid: true, bevel: 0.002, turn: { yaw: Math.PI / 2 } }),
    disc(P(0, 0.0455, 0), { mat: "rubber", r: 0.008, turn: { roll: Math.PI / 2 } }),
    disc(P(0, -0.0455, 0), { mat: "rubber", r: 0.008, turn: { roll: Math.PI / 2 } }),
    // The loose tail: a strip unrolled forward over the hand, its end frayed a little narrower.
    box(0.014, 0.13, { mat: "cloth", w: 0.026, w1: 0.022, z: 0.026, detail: "ribs", n: 6, turn: { pitch: -0.24 } }),
  ],
};

/** A hard red case, its white cross on the lid, a black carrying handle and two latches; held by the handle. */
const MEDKIT: ModelDef = {
  id: "medkit",
  anchors: handGeometry(-0.06, 0.16, 0.055),
  rest: { roll: 0 },
  parts: [
    box(-0.06, 0.16, { mat: "paint-red", w: 0.07, h: 0.04, z: -0.005, round: 0.014, bevel: 0.008 }),
    // The lid's seam round the case, a little proud of it.
    box(-0.062, 0.162, { mat: "black", w: 0.0715, h: 0.0035, z: 0.012, round: 0.014, bevel: 0.002 }),
    // The cross on the lid (flat: laid on its top).
    box(0.02, 0.08, { mat: "paint-white", w: 0.011, z: 0.0355 }),
    box(0.039, 0.061, { mat: "paint-white", w: 0.041, z: 0.0356 }),
    // Handle over the hand, and the latches at the front.
    box(-0.03, 0.03, { mat: "black", w: 0.008, h: 0.006, z: 0.043, round: 0.004, bevel: 0.003 }),
    box(0.155, 0.168, { mat: "steel", w: 0.012, h: 0.012, y: 0.035, z: 0.012, bevel: 0.002 }),
    box(0.155, 0.168, { mat: "steel", w: 0.012, h: 0.012, y: -0.035, z: 0.012, bevel: 0.002 }),
  ],
};

/** Stencilled lines on a can's lid (flat, yellow), across its length at height z. */
function stencil(x0: number, x1: number, z: number): PartDef[] {
  return [box(x0, x1, { mat: "paint-yellow", w: 0.0045, y: 0.012, z }), box(x0 + 0.02, x1 - 0.03, { mat: "paint-yellow", w: 0.0035, y: -0.01, z })];
}

/** An olive-drab ammo can carried by its handle: it hangs from the hand, lid shut, its stencil on top. */
const AMMO_BOX: ModelDef = {
  id: "ammo-box",
  anchors: handGeometry(-0.14, 0.14, 0.02),
  rest: { roll: 0 },
  parts: [
    box(-0.14, 0.14, { mat: "paint-olive", w: 0.052, h: 0.085, z: -0.095, round: 0.006, bevel: 0.006 }),
    box(-0.146, 0.146, { mat: "paint-olive", w: 0.057, h: 0.011, z: -0.004, round: 0.006, bevel: 0.004 }),
    ...stencil(-0.1, 0.07, 0.0075),
    box(-0.045, 0.045, { mat: "black", w: 0.011, h: 0.006, z: 0.013, round: 0.004, bevel: 0.003 }),
    box(0.13, 0.155, { mat: "steel", w: 0.03, h: 0.022, z: -0.02, bevel: 0.003 }),
  ],
};

/** The crate as it stands on the floor, 36 × 20 cm and 20 cm tall: its body and handles, the yellow band round it. */
function crateBody(): PartDef[] {
  return [
    box(-0.18, 0.18, { mat: "paint-olive", w: 0.1, h: 0.1, z: 0.1, round: 0.008, bevel: 0.008 }),
    // A yellow band stencilled round it, and the handles on its ends.
    box(-0.1805, 0.1805, { mat: "paint-yellow", w: 0.1005, h: 0.009, z: 0.155, bevel: 0.001 }),
    box(-0.205, -0.18, { mat: "black", w: 0.04, h: 0.008, z: 0.16, round: 0.006, bevel: 0.004 }),
    box(0.18, 0.205, { mat: "black", w: 0.04, h: 0.008, z: 0.16, round: 0.006, bevel: 0.004 }),
    // The opening: dark inside, under the rim.
    box(-0.165, 0.165, { mat: "black", w: 0.085, z: 0.2008 }),
  ];
}

/** Open, full: belts of brass inside (their tips in rows), the lid hinged back past upright. */
const AMMO_CRATE: ModelDef = {
  id: "ammo-crate",
  anchors: handGeometry(-0.2, 0.2, 0.2),
  rest: { roll: 0 },
  parts: [
    ...crateBody(),
    box(-0.155, 0.155, { mat: "brass", w: 0.075, z: 0.2014, detail: "grid", n: 11 }),
    // A link belt across the rounds, and a loose end over the rim.
    box(-0.15, 0.15, { mat: "gunmetal", w: 0.006, y: -0.02, z: 0.2018 }),
    box(-0.15, 0.15, { mat: "gunmetal", w: 0.006, y: 0.03, z: 0.2018 }),
    box(0.1, 0.22, { mat: "brass", w: 0.014, y: 0.09, z: 0.195, detail: "grid", n: 4, turn: { yaw: 0.5, pitch: -0.4 } }),
    // The lid, open on its hinge along the back edge.
    box(-0.185, 0.185, { mat: "paint-olive", w: 0.105, h: 0.011, y: -0.19, z: 0.215, round: 0.006, bevel: 0.004, turn: { roll: -1.95 } }),
  ],
};

/** Empty: dark inside, the lid down flat on the floor behind it. */
const AMMO_CRATE_EMPTY: ModelDef = {
  id: "ammo-crate-empty",
  anchors: handGeometry(-0.2, 0.2, 0.2),
  rest: { roll: 0 },
  parts: [
    ...crateBody(),
    box(-0.155, 0.155, { mat: "rubber", w: 0.075, z: 0.2012 }),
    box(-0.185, 0.185, { mat: "paint-olive", w: 0.105, h: 0.011, y: -0.235, z: 0.012, round: 0.006, bevel: 0.004, turn: { roll: 0.05 } }),
  ],
};

/** A gas mask, facing +x: the rubber face piece, two glass eyes, the filter canister on its left cheek, the straps. */
const GAS_MASK: ModelDef = {
  id: "gas-mask",
  anchors: handGeometry(-0.08, 0.14, 0.09),
  rest: { roll: 0 },
  parts: [
    ball(P(0, 0, 0), { mat: "rubber-mask", r: 0.07, ry: 0.078, rz: 0.092 }),
    // The eyes: glass in a steel rim, looking forward.
    disc(P(0.058, 0.034, 0.028), { mat: "steel", r: 0.024, h: 0.004, turn: { pitch: Math.PI / 2 } }),
    disc(P(0.058, -0.034, 0.028), { mat: "steel", r: 0.024, h: 0.004, turn: { pitch: Math.PI / 2 } }),
    disc(P(0.063, 0.034, 0.028), { mat: "glass", r: 0.019, h: 0.002, turn: { pitch: Math.PI / 2 } }),
    disc(P(0.063, -0.034, 0.028), { mat: "glass", r: 0.019, h: 0.002, turn: { pitch: Math.PI / 2 } }),
    // The speaking diaphragm at the mouth, the filter screwed on the left cheek, pointing forward and down.
    disc(P(0.07, 0, -0.035), { mat: "black", r: 0.018, h: 0.008, turn: { pitch: Math.PI / 2 } }),
    tube(0.03, 0.115, { mat: "olive", r: 0.034, solid: true, bevel: 0.004, y: -0.052, z: -0.045, detail: "ribs", n: 4, turn: { yaw: -0.35, pitch: 0.35 } }),
    disc(P(0.108, -0.068, -0.063), { mat: "black", r: 0.03, h: 0.003, detail: "holes", n: 8, turn: { pitch: Math.PI / 2 - 0.35, yaw: -0.35 } }),
    // The head straps, back over the crown.
    ring(P(-0.03, 0, 0.03), { mat: "rubber", r: 0.075, tube: 0.006 }),
  ],
};

/** Night vision: a binocular on its mount — two tubes forward, eyecups behind, the lenses tinted green. */
const NIGHT_VISION: ModelDef = {
  id: "night-vision",
  anchors: handGeometry(-0.05, 0.1, 0.04),
  rest: { roll: 0 },
  parts: [
    box(-0.025, 0.025, { mat: "black", w: 0.05, h: 0.018, z: 0.0, round: 0.008, bevel: 0.004 }),
    tube(-0.01, 0.085, { mat: "black", r: 0.02, solid: true, bevel: 0.003, y: 0.032, detail: "knurl", n: 10 }),
    tube(-0.01, 0.085, { mat: "black", r: 0.02, solid: true, bevel: 0.003, y: -0.032, detail: "knurl", n: 10 }),
    disc(P(0.087, 0.032, 0), { mat: "lens-nv", r: 0.017, h: 0.002, turn: { pitch: Math.PI / 2 } }),
    disc(P(0.087, -0.032, 0), { mat: "lens-nv", r: 0.017, h: 0.002, turn: { pitch: Math.PI / 2 } }),
    tube(-0.04, -0.01, { mat: "rubber", r: 0.021, r1: 0.019, solid: true, bevel: 0.004, y: 0.032 }),
    tube(-0.04, -0.01, { mat: "rubber", r: 0.021, r1: 0.019, solid: true, bevel: 0.004, y: -0.032 }),
    // The mount's arm up to the helmet, and its battery pack.
    box(-0.03, 0.01, { mat: "gunmetal", w: 0.012, h: 0.02, z: 0.035, bevel: 0.003 }),
    box(-0.02, 0.02, { mat: "polymer", w: 0.022, h: 0.012, z: 0.026, round: 0.005, bevel: 0.003 }),
  ],
};

/**
 * Thermal goggles: night vision's mount and eyecups, but one boxy housing across both eyes and a single wide objective
 * in its hood — dark germanium glass with a violet sheen (the atlas's `glass`), not night vision's green.
 */
const THERMAL: ModelDef = {
  id: "thermal",
  anchors: handGeometry(-0.06, 0.11, 0.045),
  rest: { roll: 0 },
  parts: [
    box(-0.03, 0.06, { mat: "black", w: 0.1, h: 0.036, z: 0.0, round: 0.012, bevel: 0.004 }),
    box(0.0, 0.05, { mat: "polymer", w: 0.102, h: 0.004, z: 0.0, bevel: 0.001 }),
    tube(0.055, 0.098, { mat: "black", r: 0.025, r1: 0.029, solid: true, bevel: 0.003 }),
    disc(P(0.099, 0, 0), { mat: "glass", r: 0.025, h: 0.002, turn: { pitch: Math.PI / 2 } }),
    tube(-0.058, -0.03, { mat: "rubber", r: 0.019, r1: 0.017, solid: true, bevel: 0.004, y: 0.03 }),
    tube(-0.058, -0.03, { mat: "rubber", r: 0.019, r1: 0.017, solid: true, bevel: 0.004, y: -0.03 }),
    // The mount's arm up to the helmet, and the buttons on top.
    box(-0.03, 0.01, { mat: "gunmetal", w: 0.012, h: 0.02, z: 0.035, bevel: 0.003 }),
    box(0.015, 0.035, { mat: "polymer", w: 0.03, h: 0.008, z: 0.021, round: 0.003, bevel: 0.002 }),
  ],
};

export const EQUIPMENT_MODELS: readonly ModelDef[] = [BANDAGE, MEDKIT, AMMO_BOX, AMMO_CRATE, AMMO_CRATE_EMPTY, GAS_MASK, NIGHT_VISION, THERMAL];
