/**
 * Arcana, batch 2 — elements: the models (P7b's parts, from the materials the atlas holds — its 64 are taken: the
 * portal's blue glow for cold and for a storm's charge, the frosted glass of a crack for rime, clear polycarbonate
 * for glass, brass, steel, leather and wood for the rest).
 *
 * - **Rime Flask**: an alchemist's flask held in the right hand, its neck forward — a round bulb of rime glowing cold
 *   blue through its glass, crusted white with frost round its shoulder and its foot, a clear glass neck with a brass
 *   collar, a cork driven into its lip and a leather thong tied round it.
 * - **Tide Orb**: a glass float full of sea — deep teal water, softly lit, inside a shell of clear glass — carried in
 *   a net of tarred cord: a band round its middle, two more over its crown and a cord across it, gathered at a brass
 *   neck with a loop of cord to carry it by.
 *
 * The weapon frame: x forward from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

/** A thrown thing's anchors: held in the right hand, `front` its tip. */
function thrownGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 };
}

/** The cold that glows through glass, and the frost that crusts it. */
const RIME_GLOW = "glow-portal-blue";
const FROST = "crack";
const GLASS = "polycarb";

/**
 * The flask: the bulb (the rime inside it, glowing), the frost crusted round its foot and its shoulder, the glass
 * neck and its lip, the brass collar, the cork, and the thong's loop.
 */
const RIME_FLASK: ModelDef = {
  id: "rime-flask",
  anchors: thrownGeometry(-0.05, 0.1, 0.04),
  rest: { roll: 0 },
  parts: [
    ball(P(-0.008, 0, 0), { mat: RIME_GLOW, r: 0.039, ry: 0.037, rz: 0.037 }),
    // Frost where the cold bites through: a cap on its foot, a ragged band round its shoulder.
    ball(P(-0.036, 0, 0), { mat: FROST, r: 0.016, ry: 0.027, rz: 0.027 }),
    tube(0.012, 0.027, { mat: FROST, r: 0.0345, r1: 0.021, solid: true, bevel: 0.004, detail: "slots", n: 7 }),
    // The neck and its lip: clear glass.
    tube(0.026, 0.07, { mat: GLASS, r: 0.0135, solid: true, bevel: 0.002 }),
    tube(0.066, 0.074, { mat: GLASS, r: 0.0168, solid: true, bevel: 0.002 }),
    // The brass collar the thong is tied to, and the cork.
    tube(0.034, 0.042, { mat: "brass", r: 0.0152, solid: true, bevel: 0.0015, detail: "ribs", n: 2 }),
    tube(0.07, 0.093, { mat: "tan", r: 0.0122, r1: 0.0142, solid: true, bevel: 0.003 }),
    ring(P(0.038, 0.021, 0.002), { mat: "leather", r: 0.0085, tube: 0.002 }),
    box(0.03, 0.046, { mat: "leather", w: 0.003, h: 0.0012, y: 0.0158, z: 0.004, bevel: 0.001 }),
  ],
};

/** Sea water with the light in it (a lit screen's cool teal), the glass round it, and the net's cord. */
const SEA = "screen";
const FLOAT_GLASS = "polycarb-window";
const CORD = "tan";

/**
 * The orb: the water (softly lit), the glass round it, the net — a band at its middle, two over its crown, a cord
 * across —, the brass neck the net is gathered at and its carrying loop.
 */
const TIDE_ORB: ModelDef = {
  id: "tide-orb",
  anchors: thrownGeometry(-0.05, 0.075, 0.05),
  rest: { roll: 0 },
  parts: [
    ball(P(0, 0, 0), { mat: SEA, r: 0.043 }),
    ball(P(0, 0, 0), { mat: FLOAT_GLASS, r: 0.048 }),
    // The net: the band round its middle, two rings over its crown, a cord across it and one along it.
    ring(P(0, 0, 0.004), { mat: CORD, r: 0.0482, tube: 0.0022 }),
    ring(P(0, 0, 0.03), { mat: CORD, r: 0.038, tube: 0.0018 }),
    ring(P(0, 0, 0.044), { mat: CORD, r: 0.02, tube: 0.0016 }),
    box(-0.019, 0.019, { mat: CORD, w: 0.0015, h: 0.0008, z: 0.0478, bevel: 0.0006, turn: { yaw: Math.PI / 2 } }),
    box(-0.019, 0.046, { mat: CORD, w: 0.0015, h: 0.0008, z: 0.0478, bevel: 0.0006 }),
    // The neck it is gathered at, and the loop it is carried by.
    tube(0.044, 0.058, { mat: "brass", r: 0.0115, r1: 0.0095, solid: true, bevel: 0.002, detail: "ribs", n: 2 }),
    ring(P(0.066, 0, 0.002), { mat: CORD, r: 0.0088, tube: 0.002 }),
  ],
};

/** The batch's models, in the atlas's order (append only). */
export const ELEMENTS_MODELS: readonly ModelDef[] = [RIME_FLASK, TIDE_ORB];
