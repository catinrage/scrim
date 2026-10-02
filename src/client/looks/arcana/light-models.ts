/**
 * Arcana, batch 4 — light and shadow: the models (P7b's parts) and the materials they bring (the atlas holds more than
 * its first 64 since M4.7): black glass with a little of what is inside it showing through, and the glow of that.
 *
 * - **Dusk Lantern**: a small storm lantern held by its body, its top forward — a foot and a hood of blackened iron,
 *   four brass ribs between them over a chimney of black glass, a brass cap with its vent and the ring it hangs by;
 *   and through the glass, the dark it holds: a heart of violet so deep it is nearly black.
 * - **Sunlance**: a long gun in ivory ceramic and brass (the rifles' frame: the firing hand's grip at the origin, x
 *   along the bore, the bore 5.6 cm over the grip). A stock with a rubber pad; on top of it, in two brass clamps, its
 *   CELL — a glass tube of bottled daylight, brass-capped (anim "mag": lifted off from above in a reload); the
 *   receiver, a brass band inlaid down each flank; a leather grip; the lance itself — a slender brass tube with three
 *   ribbed collars that glow as it heats (anim "heat") and a leather fore grip under it; and at its end the DISH: a
 *   flared brass mirror, six vanes round its rim like a child's drawing of the sun, the lens blazing in its mouth.
 * - **Nightveil**: a mantle worn down the back (a worn pack's frame: the back's plane a little ahead of x 0, behind
 *   it −x, z up): cloth so dark a violet it is black, falling in three deep folds from a hood rolled at the nape to a
 *   hem below the belt, caught at the throat by a crescent of dull silver with a bead of black glass in it.
 * - **Will-o'-Wisp**: the orb itself, cupped in the hand and in the air: a ball of pale sea-green light inside two
 *   thin silver hoops crossed over it, a third round its waist.
 *
 * The weapon frame: x forward from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { heldMag, ON_SIDE, pistolGrip, trigger, W } from "../arsenal/rifles-kit";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { MaterialDef, ModelDef, PartDef } from "../model-types";

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];

/** A material, the atlas's fields all given. */
function mat(id: string, albedo: readonly [number, number, number], o: Partial<Omit<MaterialDef, "id" | "albedo">> = {}): MaterialDef {
  return {
    id,
    albedo,
    spec: o.spec ?? 0.3,
    gloss: o.gloss ?? 20,
    finish: o.finish ?? "plain",
    wear: o.wear ?? 0,
    wearTo: o.wearTo ?? albedo,
    glow: o.glow ?? rgb(0, 0, 0),
    grain: o.grain ?? 0,
    ...(o.clear !== undefined ? { clear: o.clear } : {}),
  };
}

/** Black glass: all but opaque, a hard glint, the faintest violet in its depth. */
const OBSIDIAN = "obsidian";
/** The dark a lantern holds, glowing as darkness does: a violet nearly black. */
const DUSK_GLOW = "glow-dusk";

/** Sunlight held: a pale gold that blazes (a lens, a conduit). */
const SUN_GLOW = "glow-sun";
/** A cell of bottled daylight: glass, the gold glowing in it. */
const SUN_CELL = "sun-cell";
/** A veil's cloth: a violet so dark it is black, matt, its folds' edges a shade paler. */
const VEIL_CLOTH = "veil-cloth";

/** A spirit's light: a pale sea-green that glows. */
const WISP_GLOW = "glow-wisp";

/** The batch's materials, in the atlas's order (append only). */
export const LIGHT_MATERIALS: readonly MaterialDef[] = [
  mat(OBSIDIAN, rgb(0.012, 0.01, 0.02), { spec: 2.4, gloss: 170, finish: "glass", glow: rgb(0.02, 0.008, 0.045), clear: 0.34 }),
  mat(DUSK_GLOW, rgb(0.07, 0.015, 0.14), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.5, 0.11, 1.15) }),
  mat(SUN_GLOW, rgb(0.5, 0.4, 0.16), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(3.6, 2.9, 1.3) }),
  mat(SUN_CELL, rgb(0.3, 0.22, 0.06), { spec: 1.8, gloss: 130, finish: "glass", glow: rgb(1.5, 1.15, 0.42) }),
  mat(VEIL_CLOTH, rgb(0.03, 0.026, 0.05), { spec: 0.05, gloss: 6, finish: "polymer", wear: 0.3, wearTo: rgb(0.075, 0.065, 0.12) }),
  mat(WISP_GLOW, rgb(0.1, 0.3, 0.26), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(1.0, 2.9, 2.4) }),
];

/** A thrown thing's anchors: held in the right hand, `front` its tip. */
function thrownGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 };
}

/** The lantern along x: its foot, where its glass starts and ends, its hood's top, its vent's, and the ring's middle; the glass's radius. */
const DL = { foot: -0.046, glass0: -0.032, glass1: 0.04, hood: 0.054, vent: 0.066, ring: 0.078, r: 0.026 } as const;

/** A rib of the lantern's cage at angle `a` round its axis. */
const rib = (a: number): PartDef => box(DL.glass0 - 0.002, DL.glass1 + 0.002, { mat: "brass", w: 0.0024, h: 0.0024, y: Math.cos(a) * (DL.r + 0.0012), z: Math.sin(a) * (DL.r + 0.0012), bevel: 0.001 });

const DUSK_LANTERN: ModelDef = {
  id: "dusk-lantern",
  anchors: thrownGeometry(DL.foot, DL.ring + 0.012, 0.034),
  rest: { roll: 0 },
  parts: [
    // The dark it holds, and the glass round it.
    ball(P(0.004, 0, 0), { mat: DUSK_GLOW, r: 0.024, ry: 0.017, rz: 0.017 }),
    tube(DL.glass0, DL.glass1, { mat: OBSIDIAN, r: DL.r, r1: DL.r - 0.002, solid: true, bevel: 0.003 }),
    // Its foot and its hood: blackened iron.
    tube(DL.foot, DL.glass0, { mat: "blade-black", r: 0.031, r1: 0.029, solid: true, bevel: 0.003 }),
    tube(DL.glass1, DL.hood, { mat: "blade-black", r: 0.03, r1: 0.016, solid: true, bevel: 0.0025 }),
    // The cage: four brass ribs over the glass, a band at its middle.
    ...[0.6, 2.2, 3.75, 5.3].map(rib),
    tube(0.001, 0.007, { mat: "brass", r: DL.r + 0.0014, solid: true, bevel: 0.001 }),
    // The cap's vent and the ring it hangs by.
    tube(DL.hood, DL.vent, { mat: "brass", r: 0.0105, r1: 0.0085, solid: true, bevel: 0.0015, detail: "ribs", n: 3 }),
    ring(P(DL.ring, 0, 0.001), { mat: "brass", r: 0.0115, tube: 0.0021 }),
  ],
};

/** The lance: its bore over the grip, its cell's axis on top of the stock, and where its dish stands. */
const SL = { z: 0.056, cell: 0.086, tube0: 0.2, tube1: 0.565, dish: 0.604, rim: 0.05 } as const;

/** A collar round the lance at x: ribbed, glowing as it heats. */
const collar = (x: number): PartDef => tube(x, x + 0.03, { mat: "gunmetal", r: 0.0235, r1: 0.022, z: SL.z, solid: true, bevel: 0.003, detail: "ribs", n: 4, anim: "heat" });

/** A vane of the dish's rim at angle `a` round the bore: a ray of the sun it is drawn as. */
const vane = (a: number): PartDef =>
  box(SL.dish - 0.012, SL.dish - 0.002, { mat: "brass", w: 0.0036, h: 0.011, y: Math.cos(a) * (SL.rim + 0.012), z: SL.z + Math.sin(a) * (SL.rim + 0.012), bevel: 0.0015, turn: { roll: a - Math.PI / 2 } });

const SUNLANCE: ModelDef = {
  id: "sunlance",
  anchors: {
    butt: -0.283,
    muzzle: SL.dish + 0.006,
    bore: SL.z,
    // The off hand on the fore grip; the vent on the right; the cell's well on top of the stock (lifted off and set
    // down from above); the cell's catch on the left.
    support: W(0.272, -0.003, -0.012),
    port: W(0.11, 0.034, SL.z),
    magWell: W(-0.155, 0, SL.cell + 0.004),
    handle: W(0.035, -0.032, SL.z + 0.012),
    travel: 0.012,
    kick: 0.002,
  },
  rest: ON_SIDE,
  // The cell in the off hand: a glass tube, the daylight in it.
  held: heldMag(0.07, [0.62, 0.47, 0.16]),
  parts: [
    // The stock: ivory ceramic, a rubber pad, a brass plate before it.
    box(-0.27, -0.025, { mat: "ceramic", w: 0.024, w1: 0.03, h: 0.019, h1: 0.022, z: 0.062, bevel: 0.009 }),
    box(-0.268, -0.03, { mat: "ceramic", w: 0.02, w1: 0.025, h: 0.014, h1: 0.017, z: 0.0, bevel: 0.008, turn: { pitch: 0.1 } }),
    box(-0.286, -0.262, { mat: "rubber", w: 0.025, h: 0.052, z: 0.03, bevel: 0.006 }),
    box(-0.262, -0.246, { mat: "brass", w: 0.0235, h: 0.049, z: 0.03, bevel: 0.006 }),
    // The cell on top of the stock, in its two brass clamps: the glass, its caps.
    box(-0.222, -0.206, { mat: "brass", w: 0.02, h: 0.011, z: SL.cell - 0.006, bevel: 0.004 }),
    box(-0.1, -0.084, { mat: "brass", w: 0.02, h: 0.011, z: SL.cell - 0.006, bevel: 0.004 }),
    tube(-0.232, -0.074, { mat: SUN_CELL, r: 0.0132, z: SL.cell, solid: true, bevel: 0.004, anim: "mag" }),
    tube(-0.24, -0.228, { mat: "brass", r: 0.0142, z: SL.cell, solid: true, bevel: 0.003, anim: "mag" }),
    tube(-0.078, -0.066, { mat: "brass", r: 0.0142, z: SL.cell, solid: true, bevel: 0.003, anim: "mag" }),
    // The receiver, a brass band down each flank, and the conduit along its spine carrying the light forward.
    box(-0.03, 0.205, { mat: "ceramic", w: 0.031, w1: 0.028, h: 0.034, h1: 0.03, z: SL.z, bevel: 0.014 }),
    box(0.012, 0.19, { mat: "brass", w: 0.0318, w1: 0.0288, h: 0.0085, h1: 0.007, z: SL.z - 0.008, bevel: 0.003 }),
    box(-0.05, 0.2, { mat: SUN_GLOW, w: 0.0032, h: 0.0024, z: SL.z + 0.033, bevel: 0.0012 }),
    // The grip, its guard and the trigger.
    ...pistolGrip(0, { top: 0.024, len: 0.09, rake: 0.28, w: 0.0138, depth: 0.018, mat: "leather", stipple: true }),
    box(0.004, 0.064, { mat: "brass", w: 0.0052, h: 0.0024, z: -0.007, bevel: 0.0012 }),
    trigger(0.03, 0.006),
    // The side vent on the right: its louvres glow when hot.
    box(0.07, 0.16, { mat: "gunmetal", w: 0.0045, h: 0.019, y: 0.0315, z: SL.z, bevel: 0.002, detail: "ribs", n: 9, anim: "heat" }),
    // The lance: a slender brass tube, its three collars, the fore grip under it.
    tube(SL.tube0, SL.tube1, { mat: "brass", r: 0.017, r1: 0.0125, z: SL.z, solid: true, bevel: 0.003 }),
    collar(0.225),
    collar(0.335),
    collar(0.445),
    box(0.255, 0.29, { mat: "leather", w: 0.0118, h: 0.036, z: SL.z - 0.068, bevel: 0.009, turn: { pitch: 0.12 } }),
    // The dish: the flared mirror, its rim, six vanes round it, the lens in its mouth.
    tube(SL.tube1 - 0.004, SL.dish - 0.004, { mat: "brass", r: 0.0135, r1: SL.rim, z: SL.z, solid: true, bevel: 0.003 }),
    tube(SL.dish - 0.006, SL.dish, { mat: "brass", r: SL.rim + 0.003, z: SL.z, solid: true, bevel: 0.002 }),
    ...[0, 1, 2, 3, 4, 5].map((i) => vane((i * Math.PI) / 3 + Math.PI / 6)),
    ball(P(SL.dish - 0.002, 0, SL.z), { mat: SUN_GLOW, r: 0.009, ry: SL.rim - 0.008, rz: SL.rim - 0.008 }),
    // The cell's telltale on the left of the receiver.
    ball(P(0.02, -0.0315, SL.z + 0.012), { mat: SUN_GLOW, r: 0.0042 }),
  ],
};

/** The mantle down the back: where its cloth lies (x), its half width, its top and its hem (z), and its folds' depth. */
const NV = { x0: 0.04, x1: 0.078, half: 0.165, top: 0.17, hem: -0.36, fold: 0.024 } as const;

/** One of the mantle's folds: a roll of cloth down it at `y`, `r` deep. */
const fold = (y: number, r: number): PartDef => disc(P(NV.x0 - r * 0.35, y, (NV.top + NV.hem) / 2 - 0.02), { mat: VEIL_CLOTH, r, h: NV.top - NV.hem - 0.07, bevel: r * 0.6 });

const NIGHTVEIL: ModelDef = {
  id: "nightveil",
  anchors: thrownGeometry(-0.1, 0.1, 0.03),
  rest: { roll: 0 },
  parts: [
    // The cloth's fall down the back, and its hem — narrower, hanging free.
    box(NV.x0, NV.x1, { mat: VEIL_CLOTH, w: NV.half * 2, h: NV.top - NV.hem - 0.1, z: (NV.top + NV.hem) / 2 + 0.05, bevel: 0.014 }),
    box(NV.x0 - 0.012, NV.x1 - 0.016, { mat: VEIL_CLOTH, w: NV.half * 1.62, h: 0.13, z: NV.hem + 0.055, bevel: 0.02 }),
    // Its three folds.
    fold(-0.098, NV.fold),
    fold(0, NV.fold * 1.25),
    fold(0.098, NV.fold),
    // The hood rolled at the nape, and the cloth over each shoulder.
    ball(P(0.022, 0, NV.top + 0.035), { mat: VEIL_CLOTH, r: 0.07, ry: 0.13, rz: 0.05 }),
    ball(P(0.066, -0.142, NV.top + 0.012), { mat: VEIL_CLOTH, r: 0.05, ry: 0.058, rz: 0.03 }),
    ball(P(0.066, 0.142, NV.top + 0.012), { mat: VEIL_CLOTH, r: 0.05, ry: 0.058, rz: 0.03 }),
    // The clasp at the throat of the hood: a crescent of dull silver, a bead of black glass in it.
    ring(P(-0.036, 0, NV.top + 0.04), { mat: "steel", r: 0.024, tube: 0.0045, turn: { pitch: Math.PI / 2 } }),
    ball(P(-0.04, 0.007, NV.top + 0.04), { mat: OBSIDIAN, r: 0.011 }),
  ],
};

/** The orb: its ball's radius and its hoops'. */
const WO = { r: 0.027, hoop: 0.034, wire: 0.0022 } as const;

const WILL_O_WISP: ModelDef = {
  id: "will-o-wisp",
  anchors: thrownGeometry(-WO.hoop, WO.hoop, 0.03),
  rest: { roll: 0 },
  parts: [
    ball(P(0, 0, 0), { mat: WISP_GLOW, r: WO.r }),
    // Two hoops crossed over it, one round its waist.
    ring(P(0, 0, 0), { mat: "steel", r: WO.hoop, tube: WO.wire }),
    ring(P(0, 0, 0), { mat: "steel", r: WO.hoop, tube: WO.wire, turn: { pitch: Math.PI / 2 } }),
    ring(P(0, 0, 0), { mat: "steel", r: WO.hoop, tube: WO.wire, turn: { roll: Math.PI / 2 } }),
  ],
};

/** The batch's models, in the atlas's order (append only). */
export const LIGHT_MODELS: readonly ModelDef[] = [DUSK_LANTERN, SUNLANCE, NIGHTVEIL, WILL_O_WISP];
