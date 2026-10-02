/**
 * Arcana, batch 4 — light and shadow: the models (P7b's parts) and the materials they bring (the atlas holds more than
 * its first 64 since M4.7): black glass with a little of what is inside it showing through, and the glow of that.
 *
 * - **Dusk Lantern**: a small storm lantern held by its body, its top forward — a foot and a hood of blackened iron,
 *   four brass ribs between them over a chimney of black glass, a brass cap with its vent and the ring it hangs by;
 *   and through the glass, the dark it holds: a heart of violet so deep it is nearly black.
 *
 * The weapon frame: x forward from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, P, ring, tube } from "../model-parts";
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


/** The batch's materials, in the atlas's order (append only). */
export const LIGHT_MATERIALS: readonly MaterialDef[] = [
  mat(OBSIDIAN, rgb(0.012, 0.01, 0.02), { spec: 2.4, gloss: 170, finish: "glass", glow: rgb(0.02, 0.008, 0.045), clear: 0.34 }),
  mat(DUSK_GLOW, rgb(0.07, 0.015, 0.14), { spec: 0.6, gloss: 40, finish: "emissive", glow: rgb(0.5, 0.11, 1.15) }),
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

/** The batch's models, in the atlas's order (append only). */
export const LIGHT_MODELS: readonly ModelDef[] = [DUSK_LANTERN];
