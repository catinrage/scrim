/**
 * The laser rifle's model (the model atlas, P7b): a sleek sci-fi rifle in graphite composite, drawn from parts in
 * the weapon frame (the firing hand's grip at the origin, x along the bore, y right, z up; the bore 5.6 cm over the
 * grip).
 *
 * From the back: a long stock with a rubber pad; on top of it, in two clamps, the ENERGY CELL — a thick glass tube,
 * steel-capped, the charge glowing emerald inside (anim "mag": lifted off from above in a reload, the P90's way:
 * its well is over the bore); the receiver, an emerald conduit running along its spine from the cell to the barrel;
 * the pistol grip, its guard and trigger; the SIDE VENT on the right (the `port` anchor: the steam of an overheat
 * leaves by it), its louvres glowing with heat; the barrel's heat sink — a finned shroud, a finned plate on top and
 * a radiator down each side, all glowing a dull red brightening to orange as it heats (anim "heat": the sim's heat,
 * client/barrels.ts); a vertical fore grip under it for the off hand; three emerald focusing coils round the core;
 * the flared EMITTER collar and its glowing LENS. Solid parts, so it reads from above in the hands and on its side
 * on the floor. What glows emerald glows in the beam's colour in its other modes (./colours.ts: a model a colour).
 */
import { heldMag, ON_SIDE, pistolGrip, trigger, W } from "../arsenal/rifles-kit";
import { ball, box, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { EMERALD, LASER_TINTS, type LaserColour } from "./colours";

/** The bore's axis over the grip (m). */
const Z = 0.056;
/** The cell's axis: along the top of the stock. */
const CELL_Z = 0.084;

/** A focusing coil round the core at x, glowing in `glow`. */
const coil = (x: number, glow: MaterialId): PartDef => tube(x, x + 0.011, { mat: glow, r: 0.0205, z: Z, solid: true, bevel: 0.003 });

/** The rifle in colour `c` (./colours.ts): its lens, coils, conduit and telltale in its glow, the charge in its cell. */
const laserRifle = (c: LaserColour): ModelDef => ({
  id: c.model,
  anchors: {
    butt: -0.283,
    muzzle: 0.582,
    bore: Z,
    // The off hand on the fore grip; the vent on the right (where an overheat's steam leaves); the cell's well on top
    // of the stock (over the bore: lifted off and set down from above); the charge's primer on the left.
    support: W(0.272, -0.003, -0.012),
    port: W(0.11, 0.034, Z),
    magWell: W(-0.155, 0, CELL_Z + 0.004),
    handle: W(0.035, -0.032, Z + 0.012),
    travel: 0.012,
    kick: 0.004,
  },
  rest: ON_SIDE,
  // The cell in the off hand: a glass tube, the charge glowing in it.
  held: heldMag(0.07, c.held),
  parts: [
    // The skeletal stock: a spine up to the cell's cradle, a frame raking down from the grip to the butt (the gap
    // between them its thumbhole), the rubber pad joining them.
    box(-0.27, -0.025, { mat: "graphite", w: 0.022, w1: 0.028, h: 0.017, h1: 0.02, z: 0.064, bevel: 0.009 }),
    box(-0.268, -0.03, { mat: "graphite", w: 0.019, w1: 0.024, h: 0.014, h1: 0.017, z: 0.0, bevel: 0.008, turn: { pitch: 0.1 } }),
    box(-0.286, -0.262, { mat: "rubber", w: 0.024, h: 0.052, z: 0.03, bevel: 0.006 }),
    box(-0.262, -0.24, { mat: "graphite", w: 0.022, h: 0.048, z: 0.03, bevel: 0.007 }),
    // The energy cell on top of the stock, in its two clamps: the glass, its steel caps.
    box(-0.222, -0.206, { mat: "black", w: 0.019, h: 0.01, z: CELL_Z - 0.006, bevel: 0.004 }),
    box(-0.1, -0.084, { mat: "black", w: 0.019, h: 0.01, z: CELL_Z - 0.006, bevel: 0.004 }),
    tube(-0.232, -0.074, { mat: c.cell, r: 0.0128, z: CELL_Z, solid: true, bevel: 0.004, anim: "mag" }),
    tube(-0.24, -0.228, { mat: "steel", r: 0.0138, z: CELL_Z, solid: true, bevel: 0.003, anim: "mag" }),
    tube(-0.078, -0.066, { mat: "steel", r: 0.0138, z: CELL_Z, solid: true, bevel: 0.003, anim: "mag" }),
    // The receiver, a pale alloy panel down each flank, and the conduit along its spine carrying the charge forward.
    box(-0.03, 0.205, { mat: "graphite", w: 0.03, w1: 0.027, h: 0.033, h1: 0.029, z: Z, bevel: 0.014 }),
    box(0.012, 0.19, { mat: "paint-grey", w: 0.0308, w1: 0.0278, h: 0.011, h1: 0.009, z: Z - 0.008, bevel: 0.004 }),
    box(-0.05, 0.2, { mat: c.glow, w: 0.0032, h: 0.0024, z: Z + 0.032, bevel: 0.0012 }),
    // The grip, its guard and the trigger.
    ...pistolGrip(0, { top: 0.024, len: 0.09, rake: 0.28, w: 0.0138, depth: 0.018, mat: "rubber", stipple: true }),
    box(0.004, 0.064, { mat: "black", w: 0.0052, h: 0.0024, z: -0.007, bevel: 0.0012 }),
    trigger(0.03, 0.006),
    // The side vent on the right: its louvres glow when hot.
    box(0.07, 0.16, { mat: "gunmetal", w: 0.0045, h: 0.019, y: 0.0305, z: Z, bevel: 0.002, detail: "ribs", n: 9, anim: "heat" }),
    // The heat sink round the barrel: the finned shroud, the finned plate on top, a radiator down each side.
    tube(0.195, 0.445, { mat: "gunmetal", r: 0.0262, r1: 0.0242, z: Z, solid: true, bevel: 0.003, detail: "ribs", n: 16, anim: "heat" }),
    box(0.21, 0.43, { mat: "gunmetal", w: 0.021, w1: 0.018, h: 0.0045, z: Z + 0.029, bevel: 0.0015, detail: "ribs", n: 12, anim: "heat" }),
    box(0.215, 0.425, { mat: "gunmetal", w: 0.0035, h: 0.021, y: 0.031, z: Z, bevel: 0.0012, detail: "ribs", n: 11, anim: "heat" }),
    box(0.215, 0.425, { mat: "gunmetal", w: 0.0035, h: 0.021, y: -0.031, z: Z, bevel: 0.0012, detail: "ribs", n: 11, anim: "heat" }),
    // The body under the heat sink, and the fore grip hanging from it.
    box(0.2, 0.42, { mat: "graphite", w: 0.02, w1: 0.017, h: 0.011, z: Z - 0.032, bevel: 0.007 }),
    box(0.255, 0.29, { mat: "rubber", w: 0.0118, h: 0.036, z: Z - 0.072, bevel: 0.009, turn: { pitch: 0.12 } }),
    // The core forward of the shroud, and its three focusing coils.
    tube(0.44, 0.54, { mat: "black", r: 0.0165, z: Z, solid: true, bevel: 0.003 }),
    coil(0.455, c.glow),
    coil(0.483, c.glow),
    coil(0.511, c.glow),
    // The emitter: its flared collar, and the lens glowing in its mouth.
    tube(0.535, 0.574, { mat: "black", r: 0.0245, r1: 0.029, z: Z, solid: true, bevel: 0.004 }),
    ball(P(0.572, 0, Z), { mat: c.glow, r: 0.011, ry: 0.0205, rz: 0.0205 }),
    // The charge's telltale on the left of the receiver.
    ball(P(0.02, -0.0305, Z + 0.012), { mat: c.glow, r: 0.0042 }),
  ],
});

export const LASER_RIFLE_MODEL: ModelDef = laserRifle(EMERALD);

export const LASER_MODELS: readonly ModelDef[] = [LASER_RIFLE_MODEL];

/** The rifle in each of its other colours (appended after the rest: client/looks/models.ts). */
export const LASER_COLOUR_MODELS: readonly ModelDef[] = LASER_TINTS.map(laserRifle);
