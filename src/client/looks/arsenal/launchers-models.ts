/**
 * The launchers' models (the model atlas, P7b; Phase 5): the RPG-7 and the
 * M32 MGL in the hands and on the floor, and what they fire in flight — the
 * PG-7V rocket (its fins folded as it leaves the tube, then out) and the
 * 40 mm HE round. Weapon frame: the firing hand's grip at the origin, x along
 * the bore, y right, z up. Solid parts, so each reads from above in the hands
 * and from its side lying on the floor.
 *
 * - RPG-7: the long dark tube over the shoulder, its flared venturi at the back,
 *   two varnished birch heat shields, bakelite grips, the PGO-7 optic on the
 *   left on its bracket, and the PG-7V's olive arrowhead of a warhead sitting in
 *   its mouth — gone once fired (anim mag; the look's `showsLoad`), pushed back
 *   in by the reload.
 * - M32 MGL: the fat six-shot cylinder (parkerised, dark flutes between its
 *   chambers) between the frame's plates, the railed handguard round the short
 *   40 mm barrel, a reflex sight on the top rail, a flat-dark-earth pistol grip,
 *   vertical foregrip and telescoping stock.
 * - The rocket in flight: the fuze, the long cone and band of its warhead, the
 *   motor with its ring of nozzles, the boom with four fins (folded along it for
 *   its first metre, the `-folded` model).
 * - The 40 mm round: an olive body with its copper driving band and yellow HE
 *   band, the gilded fuze of its ogive.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { bead, grip, rail, stock } from "../model-kit";
import { box, cluster, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef, RestPose } from "../model-types";

/** A gun lying on its side: the M32 on its left (its right side up), the RPG on its right (the optic up). */
const ON_LEFT: RestPose = { roll: Math.PI / 2 };
const ON_RIGHT: RestPose = { roll: -Math.PI / 2 };

// ------------------------------------------------------------------- RPG-7

/** The tube's axis over the grip (m). */
const RPG_BORE = 0.06;
/** The PGO-7's axis: left of the tube, over it. */
const OPTIC = { y: -0.052, z: 0.086 } as const;

export const RPG7_ANCHORS: WeaponGeometry = {
  butt: -0.5,
  // The tube's mouth (the flash, the round leaving); the warhead in it reaches to its fuze (`tip`).
  muzzle: 0.45,
  tip: 0.91,
  bore: RPG_BORE,
  // The off hand on the front grip under the front heat shield.
  support: { x: 0.2, y: 0, z: -0.012 },
  port: { x: -0.2, y: 0.03, z: RPG_BORE },
  // A rocket goes in at the mouth.
  magWell: { x: 0.45, y: 0, z: RPG_BORE },
  // The hammer, cocked at the reload's end.
  handle: { x: -0.042, y: 0.012, z: 0.036 },
  travel: 0.012,
  kick: 0.05,
};

const band = (x: number): PartDef => tube(x - 0.0075, x + 0.0075, { mat: "black", r: 0.0365, z: RPG_BORE, solid: true, bevel: 0.002 });

const RPG7: ModelDef = {
  id: "rpg7",
  anchors: RPG7_ANCHORS,
  rest: ON_RIGHT,
  // A PG-7V in the off hand on its way to the muzzle.
  held: { len: 0.22, color: [0.16, 0.19, 0.09] },
  parts: [
    // The venturi's flared bell at the back; the tube forward to its mouth.
    tube(-0.5, -0.4, { mat: "gunmetal", r: 0.047, r1: 0.024, z: RPG_BORE, solid: true, bevel: 0.004 }),
    tube(-0.41, 0.44, { mat: "gunmetal", r: 0.021, z: RPG_BORE, solid: true, bevel: 0.002 }),
    // The heat shields: the rear one on the shoulder, the front one before the off hand; the bands clamping them.
    tube(-0.3, -0.05, { mat: "birch", r: 0.034, z: RPG_BORE, solid: true, bevel: 0.007 }),
    tube(0.075, 0.305, { mat: "birch", r: 0.033, z: RPG_BORE, solid: true, bevel: 0.007 }),
    band(-0.3),
    band(-0.05),
    band(0.075),
    band(0.305),
    // The mouth's lip, its dark bore showing once the rocket has gone.
    tube(0.43, 0.45, { mat: "gunmetal", r: 0.0235, z: RPG_BORE, solid: true, bevel: 0.002, detail: "bore", param: 0.019 }),
    // The trigger group under the tube, the guard, the bakelite pistol grip; the hammer behind it (cocked: anim action).
    box(-0.035, 0.07, { mat: "gunmetal", w: 0.0115, h: 0.017, z: 0.028, bevel: 0.003 }),
    ...grip(0.0, { top: 0.014, len: 0.1, rake: 0.3, w: 0.0145, depth: 0.0185, mat: "bakelite", detail: true }),
    box(0.014, 0.064, { mat: "gunmetal", w: 0.0045, h: 0.0022, z: -0.004, bevel: 0.001 }),
    box(-0.05, -0.034, { mat: "steel", w: 0.0055, h: 0.009, z: 0.036, bevel: 0.002, anim: "action", travel: 0.012 }),
    // The front grip under the front shield (the off hand's).
    ...grip(0.2, { top: 0.026, len: 0.085, rake: 0.08, w: 0.013, depth: 0.017, mat: "bakelite" }),
    // The PGO-7 on its bracket, to the left: its body, the sunshade forward and its lens, the rubber eyecup back, a knob.
    box(-0.07, 0.05, { mat: "black", w: 0.013, h: 0.007, y: -0.03, z: 0.074, bevel: 0.002 }),
    tube(-0.115, 0.065, { mat: "black", r: 0.0175, y: OPTIC.y, z: OPTIC.z, solid: true, bevel: 0.003 }),
    tube(0.06, 0.105, { mat: "black", r: 0.019, r1: 0.0215, y: OPTIC.y, z: OPTIC.z, solid: true, bevel: 0.002 }),
    { ...disc(P(0.103, OPTIC.y, OPTIC.z + 0.004), { mat: "glass", r: 0.017, h: 0.0012 }), turn: { yaw: 0, pitch: -1.15, roll: 0 } },
    tube(-0.16, -0.11, { mat: "rubber", r: 0.0215, r1: 0.017, y: OPTIC.y, z: OPTIC.z, solid: true, bevel: 0.005 }),
    disc(P(-0.02, OPTIC.y, OPTIC.z + 0.019), { mat: "black", r: 0.0085, h: 0.004, bevel: 0.0015, detail: "knurl", n: 10 }),
    // The iron sights: the rear leaf over the grip, the front post by the mouth.
    box(0.008, 0.022, { mat: "black", w: 0.008, h: 0.012, z: 0.088, bevel: 0.0015 }),
    box(0.365, 0.375, { mat: "black", w: 0.0028, h: 0.014, z: 0.092, bevel: 0.001 }),
    // The PG-7V's warhead in the mouth (anim mag: gone once fired): the taper out of the tube, the band at its widest,
    // the long cone, the fuze.
    tube(0.44, 0.5, { mat: "paint-olive", r: 0.021, r1: 0.0425, z: RPG_BORE, solid: true, bevel: 0.003, anim: "mag" }),
    tube(0.5, 0.57, { mat: "paint-olive", r: 0.0425, z: RPG_BORE, solid: true, bevel: 0.004, anim: "mag" }),
    tube(0.57, 0.86, { mat: "paint-olive", r: 0.0425, r1: 0.0125, z: RPG_BORE, solid: true, bevel: 0.003, anim: "mag" }),
    tube(0.86, 0.91, { mat: "steel", r: 0.0125, r1: 0.005, z: RPG_BORE, solid: true, bevel: 0.002, anim: "mag" }),
  ],
};

// --------------------------------------------------------------------- M32

/** The bore over the grip; the cylinder's axis under it by its chambers' circle (the barrel lines up with the top one). */
const M32_BORE = 0.075;
const CHAMBERS = 0.048;
const M32_AXIS = M32_BORE - CHAMBERS;
/** The cylinder's rear and front faces. */
const CYL = [0.03, 0.155] as const;

export const M32_ANCHORS: WeaponGeometry = {
  butt: -0.37,
  muzzle: 0.475,
  bore: M32_BORE,
  // The off hand on the vertical foregrip.
  support: { x: 0.3, y: 0, z: -0.012 },
  // The empties fall from the cylinder's right side as it swings open; the rounds go in at its back.
  port: { x: 0.09, y: 0.075, z: M32_AXIS },
  magWell: { x: 0.05, y: 0.06, z: M32_AXIS + 0.04 },
  handle: { x: 0.14, y: -0.07, z: M32_AXIS },
  travel: 0.01,
  kick: 0.09,
};

const M32: ModelDef = {
  id: "m32",
  anchors: M32_ANCHORS,
  rest: ON_LEFT,
  // A 40 mm round in the off hand.
  held: { len: 0.05, color: [0.2, 0.23, 0.12] },
  parts: [
    // The telescoping stock: its buffer tube, the flat-dark-earth stock and pad.
    tube(-0.28, -0.05, { mat: "black", r: 0.014, z: 0.05, solid: true, bevel: 0.002 }),
    ...stock(-0.37, -0.2, { z: 0.052, w0: 0.02, w1: 0.018, h0: 0.052, h1: 0.03, drop: 0.012, mat: "tan", bevel: 0.009 }),
    // The rear frame over the grip, the pistol grip and its guard.
    box(-0.06, CYL[0], { mat: "tan", w: 0.021, h: 0.032, z: 0.048, bevel: 0.006 }),
    ...grip(0.0, { top: 0.02, len: 0.095, rake: 0.32, w: 0.0155, depth: 0.019, mat: "tan", detail: true }),
    box(0.012, 0.062, { mat: "black", w: 0.0045, h: 0.0022, z: -0.004, bevel: 0.001 }),
    // The cylinder between its plates, dark flutes between the six chambers; the axis pin's cap on the front plate.
    box(CYL[0] - 0.012, CYL[0], { mat: "tan", w: 0.05, h: 0.045, z: M32_AXIS + 0.01, bevel: 0.006 }),
    tube(CYL[0], CYL[1], { mat: "parkerized", r: 0.073, z: M32_AXIS, solid: true, bevel: 0.009 }),
    cluster(CYL[0] + 0.012, CYL[1] - 0.012, { mat: "black", count: 6, r: 0.011, radius: 0.069, z: M32_AXIS, solid: true }),
    box(CYL[1], CYL[1] + 0.02, { mat: "tan", w: 0.045, h: 0.048, z: M32_AXIS + 0.012, bevel: 0.006 }),
    disc(P(CYL[1] + 0.021, 0, M32_AXIS), { mat: "gunmetal", r: 0.012, h: 0.003, bevel: 0.001 }),
    // The railed handguard round the barrel, the barrel's end and its wide dark bore.
    box(CYL[1] + 0.02, 0.405, { mat: "black", w: 0.034, h: 0.033, z: M32_BORE, bevel: 0.006, detail: "ribs", n: 9 }),
    ...rail(CYL[1] + 0.03, 0.4, { top: M32_BORE + 0.036, w: 0.009, y: 0.0 }),
    tube(0.4, 0.475, { mat: "black", r: 0.029, z: M32_BORE, solid: true, bevel: 0.003, detail: "bore", param: 0.021 }),
    // The top rail from the rear frame over the cylinder, and the reflex sight on it: its housing and window.
    ...rail(-0.05, CYL[1] + 0.02, { top: M32_AXIS + 0.087, w: 0.011 }),
    box(-0.03, 0.06, { mat: "black", w: 0.022, h: 0.024, z: M32_AXIS + 0.112, bevel: 0.004 }),
    { ...disc(P(0.058, 0, M32_AXIS + 0.116), { mat: "glass", r: 0.016, h: 0.0012 }), turn: { yaw: 0, pitch: -1.2, roll: 0 } },
    disc(P(0.0, 0, M32_AXIS + 0.1375), { mat: "lens-red", r: 0.004, h: 0.0006 }),
    // The vertical foregrip under the handguard.
    ...grip(0.3, { top: M32_BORE - 0.033, len: 0.09, rake: -0.06, w: 0.014, depth: 0.017, mat: "tan" }),
    // The cylinder release, a small lever on the left of the front plate.
    bead(CYL[1] + 0.01, -0.05, M32_AXIS - 0.01, 0.007, "black"),
  ],
};

// ------------------------------------------------------------ in flight

/** The PG-7V as it flies: its nose forward (+x), centred on its length. */
const ROCKET_BODY: readonly PartDef[] = [
  tube(0.42, 0.47, { mat: "steel", r: 0.0125, r1: 0.005, solid: true, bevel: 0.002 }),
  tube(0.13, 0.42, { mat: "paint-olive", r: 0.0425, r1: 0.0125, solid: true, bevel: 0.003 }),
  tube(0.06, 0.13, { mat: "paint-olive", r: 0.0425, solid: true, bevel: 0.004 }),
  tube(0.0, 0.06, { mat: "paint-olive", r: 0.022, r1: 0.0425, solid: true, bevel: 0.003 }),
  // The sustainer motor and the ring of its nozzles.
  tube(-0.34, 0.0, { mat: "gunmetal", r: 0.021, solid: true, bevel: 0.002 }),
  tube(-0.07, -0.03, { mat: "black", r: 0.0235, solid: true, bevel: 0.002, detail: "holes", n: 8 }),
  // The stabiliser's boom and its tail cap.
  tube(-0.46, -0.34, { mat: "paint-olive", r: 0.019, r1: 0.021, solid: true, bevel: 0.002 }),
  tube(-0.49, -0.46, { mat: "black", r: 0.015, r1: 0.019, solid: true, bevel: 0.002 }),
];

/** Its four fins, sprung out: swept steel blades round the boom. */
const FINS: readonly PartDef[] = [
  box(-0.47, -0.37, { mat: "steel", w: 0.034, w1: 0.012, h: 0.0012, y: 0.053, bevel: 0.0008 }),
  box(-0.47, -0.37, { mat: "steel", w: 0.034, w1: 0.012, h: 0.0012, y: -0.053, bevel: 0.0008 }),
  box(-0.47, -0.37, { mat: "steel", w: 0.0012, h: 0.034, h1: 0.012, z: 0.053, bevel: 0.0008 }),
  box(-0.47, -0.37, { mat: "steel", w: 0.0012, h: 0.034, h1: 0.012, z: -0.053, bevel: 0.0008 }),
];

const ROCKET: ModelDef = { id: "rpg-rocket", parts: [...ROCKET_BODY, ...FINS] };

/** Leaving the tube: the fins still folded flat along the boom. */
const ROCKET_FOLDED: ModelDef = {
  id: "rpg-rocket-folded",
  parts: [...ROCKET_BODY, tube(-0.47, -0.32, { mat: "steel", r: 0.0235, solid: true, bevel: 0.002, detail: "ribs", n: 4 })],
};

/** The 40 mm HE round as it flies: base, body, driving band, HE band, ogive and fuze. */
const ROUND_40MM: ModelDef = {
  id: "40mm-round",
  parts: [
    tube(-0.03, -0.025, { mat: "gunmetal", r: 0.018, solid: true, bevel: 0.002 }),
    tube(-0.025, 0.012, { mat: "paint-olive", r: 0.02, solid: true, bevel: 0.002 }),
    tube(-0.017, -0.011, { mat: "brass", r: 0.0206, solid: true, bevel: 0.001 }),
    tube(0.003, 0.009, { mat: "paint-yellow", r: 0.0203, solid: true, bevel: 0.001 }),
    tube(0.012, 0.034, { mat: "paint-olive", r: 0.02, r1: 0.009, solid: true, bevel: 0.002 }),
    tube(0.034, 0.045, { mat: "brass", r: 0.009, r1: 0.0035, solid: true, bevel: 0.0015 }),
  ],
};

export const LAUNCHERS_MODELS: readonly ModelDef[] = [RPG7, M32, ROCKET, ROCKET_FOLDED, ROUND_40MM];
