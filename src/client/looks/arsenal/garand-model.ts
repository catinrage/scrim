/**
 * The M1 Garand's model (the model atlas, P7b; its look: garand.ts). Weapon frame: the firing hand's grip at the
 * origin (the wrist of the stock), x along the barrel, y right, z up, the bore 5 cm over the grip; life size (1.1 m,
 * the SSG 08's length), solid, so it reads from above in the hands and from its right side lying on the floor.
 *
 * What says "Garand" from above: the long one-piece walnut stock running from the butt nearly to the muzzle, with the
 * two wooden handguards over the barrel and the steel bands between them; the dark parkerised receiver with the
 * clip's brass showing in its open top (only while it is loaded: the look's `showsLoad`), the aperture sight's two
 * knobs at its heel and the operating rod's handle on the right; the bare barrel ahead of the stock, and the gas
 * cylinder at the muzzle with the front sight's ears on top and the bayonet lug under it.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { barrel, muzzle, stock } from "../model-kit";
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { heldMag, ON_SIDE, trigger, W } from "./rifles-kit";

/**
 * Where the hands and the effects find it: the off hand on the forend under the front handguard; the clip goes in from
 * above (a well over the bore: the rig's reload sets it down from the top), the casings fly up out of the open top,
 * the firing hand works the operating rod's handle on the right.
 */
export const GARAND_ANCHORS: WeaponGeometry = {
  butt: -0.36,
  muzzle: 0.75,
  bore: 0.05,
  support: W(0.34, -0.004, 0.022),
  port: W(0.085, 0.012, 0.07),
  magWell: W(0.075, 0, 0.074),
  handle: W(0.17, 0.026, 0.05),
  travel: 0.09,
  kick: 0.085,
};

/** The receiver's open top while the clip is in: the two rows of cartridge heads (hidden while it is out). */
const CLIP_TOP = { mat: "brass", h: 0.0035, z: 0.067, bevel: 0.0015, anim: "mag" } as const;
/** The bolt and the operating rod's handle run back as it fires. */
const ACTION = { anim: "action", travel: 0.09 } as const;

export const GARAND_MODEL: ModelDef = {
  id: "garand",
  anchors: GARAND_ANCHORS,
  rest: ON_SIDE,
  // The en-bloc clip of eight in the off hand: brass.
  held: heldMag(0.035, [0.5, 0.36, 0.12]),
  parts: [
    // The buttstock: tall at the butt, its comb dropping to the wrist; the steel butt plate (the kit's pad).
    ...stock(-0.36, -0.055, { z: 0.041, w0: 0.021, w1: 0.0165, h0: 0.054, h1: 0.023, drop: 0.052, mat: "wood", bevel: 0.009 }),
    // The stock's belly under the receiver, the wrist's swell behind the trigger guard, and the long forend.
    box(-0.07, 0.2, { mat: "wood", w: 0.018, h: 0.019, z: 0.027, bevel: 0.007 }),
    box(-0.06, 0.0, { mat: "wood", w: 0.0165, h: 0.017, h1: 0.025, z: 0.012, bevel: 0.008, turn: { pitch: -0.2 } }),
    box(0.2, 0.56, { mat: "wood", w: 0.0195, w1: 0.017, h: 0.0175, h1: 0.0145, z: 0.033, bevel: 0.007 }),
    // The trigger guard's steel bow under the stock (its bottom bar, its front and back), and the trigger.
    box(0.004, 0.084, { mat: "parkerized", w: 0.0058, h: 0.0024, z: -0.011, bevel: 0.0012 }),
    box(0.074, 0.086, { mat: "parkerized", w: 0.0058, h: 0.009, z: -0.002, bevel: 0.0015 }),
    box(0.002, 0.012, { mat: "parkerized", w: 0.0058, h: 0.009, z: -0.002, bevel: 0.0015 }),
    trigger(0.034, 0.014),
    // The receiver: parkerised, its heel with the aperture sight, the sight's two knobs either side.
    box(-0.025, 0.205, { mat: "parkerized", w: 0.0132, h: 0.0165, z: 0.051, bevel: 0.003 }),
    box(-0.03, 0.012, { mat: "parkerized", w: 0.0115, h: 0.012, z: 0.074, bevel: 0.003 }),
    { ...disc(P(-0.012, -0.016, 0.077), { mat: "parkerized", r: 0.0085, h: 0.003, bevel: 0.001, detail: "knurl", n: 10 }), turn: { yaw: 0, pitch: 0, roll: Math.PI / 2 } },
    { ...disc(P(-0.012, 0.016, 0.077), { mat: "parkerized", r: 0.0085, h: 0.003, bevel: 0.001, detail: "knurl", n: 10 }), turn: { yaw: 0, pitch: 0, roll: -Math.PI / 2 } },
    // The clip's cartridges in the open top, and the bolt at the back of it.
    box(0.03, 0.125, { ...CLIP_TOP, w: 0.0042, y: -0.0045 }),
    box(0.03, 0.125, { ...CLIP_TOP, w: 0.0042, y: 0.0045 }),
    box(0.012, 0.04, { mat: "steel", w: 0.0088, h: 0.0065, z: 0.066, bevel: 0.002, ...ACTION }),
    // The operating rod along the right of the forend, its handle out to the side at the front of the receiver.
    tube(0.15, 0.6, { mat: "parkerized", r: 0.0045, y: 0.0135, z: 0.041, solid: true, bevel: 0.0012, ...ACTION }),
    box(0.158, 0.184, { mat: "parkerized", w: 0.0065, h: 0.008, y: 0.021, z: 0.05, bevel: 0.002, ...ACTION }),
    // The handguards over the barrel, rear and front, and the steel bands.
    box(0.205, 0.33, { mat: "wood", w: 0.0142, h: 0.0088, z: 0.064, bevel: 0.006 }),
    box(0.334, 0.54, { mat: "wood", w: 0.0138, w1: 0.013, h: 0.0085, z: 0.063, bevel: 0.006 }),
    box(0.33, 0.338, { mat: "parkerized", w: 0.015, h: 0.0095, z: 0.064, bevel: 0.002 }),
    box(0.54, 0.562, { mat: "parkerized", w: 0.0172, h: 0.026, z: 0.047, bevel: 0.003 }),
    // The bare barrel ahead of the stock, the gas cylinder round its muzzle end, the lug under it.
    ...barrel(0.2, 0.735, { r: 0.0088, r1: 0.0078, z: 0.05, mat: "parkerized" }),
    tube(0.6, 0.735, { mat: "parkerized", r: 0.0138, z: 0.045, solid: true, bevel: 0.0025 }),
    box(0.62, 0.65, { mat: "parkerized", w: 0.0052, h: 0.0085, z: 0.027, bevel: 0.0015 }),
    // The front sight's blade between its two protective ears.
    box(0.71, 0.73, { mat: "parkerized", w: 0.003, h: 0.0145, z: 0.071, bevel: 0.001 }),
    box(0.706, 0.734, { mat: "parkerized", w: 0.0028, h: 0.0125, y: 0.0095, z: 0.068, bevel: 0.001 }),
    box(0.706, 0.734, { mat: "parkerized", w: 0.0028, h: 0.0125, y: -0.0095, z: 0.068, bevel: 0.001 }),
    ...muzzle("crown", 0.735, 0.75, { r: 0.0092, z: 0.05, mat: "parkerized" }),
    // The sling swivels: at the front band, and under the butt.
    box(0.546, 0.556, { mat: "steel", w: 0.006, h: 0.006, z: 0.016, bevel: 0.002 }),
    box(-0.25, -0.238, { mat: "steel", w: 0.006, h: 0.006, z: -0.022, bevel: 0.002 }),
  ],
};

export const GARAND_MODELS: readonly ModelDef[] = [GARAND_MODEL];
