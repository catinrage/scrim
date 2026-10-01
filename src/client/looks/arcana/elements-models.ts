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
 * - **Stormcaller Staff**: a staff of dark wood held as a rifle is, its head forward: a brass shoe on its foot, a
 *   leather grip where the hands hold it, a coil of brass wound round its neck, and in a claw of three brass prongs at
 *   its head a ball of caught storm, glowing blue, with a steel rod through it for the bolt to leave by.
 * - **Gale Fan**: a folding fan held open and flat, its pivot in the hand: eight ribs of black lacquer (the two
 *   guards heavier), a leaf of cream paper pleated between them with a red band near its edge, a brass rivet and a
 *   red tassel on a cord.
 *
 * The weapon frame: x forward from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube } from "../model-parts";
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

/** The staff's head: where the storm sits (m along the staff), and how big it is. */
const HEAD = 0.66;
const STORM = 0.043;

/** A prong of the claw: out from the collar round the storm and in again over it, `side` m to the right, `up` m high. */
const prong = (side: number, up: number): ReturnType<typeof box>[] => [
  box(HEAD - 0.085, HEAD - 0.012, { mat: "brass", w: 0.0042, h: 0.0042, y: side * 0.72, z: up * 0.72, bevel: 0.0015, turn: { yaw: side * 7, pitch: up * 7 } }),
  box(HEAD - 0.016, HEAD + 0.05, { mat: "brass", w: 0.0036, w1: 0.0018, h: 0.0036, h1: 0.0018, y: side * 0.88, z: up * 0.88, bevel: 0.0012, turn: { yaw: -side * 9, pitch: -up * 9 } }),
];

/**
 * The staff: its shaft and its shoe, the grip, the bands, the coil round its neck, the collar, the claw's three
 * prongs, the storm in it and the rod through the storm.
 */
const STORMCALLER_STAFF: ModelDef = {
  id: "stormcaller-staff",
  anchors: {
    butt: -0.46,
    muzzle: 0.76,
    bore: 0,
    // The off hand up the shaft; nothing leaves its side; its charge is the storm at its head.
    support: P(0.3, 0, -0.004),
    port: P(HEAD, 0.05, 0),
    magWell: P(HEAD, 0, 0.02),
    handle: P(0.04, -0.03, 0.01),
    travel: 0,
    kick: 0.012,
  },
  rest: { roll: 0 },
  parts: [
    // The shaft, foot to neck, its brass shoe and two bands.
    tube(-0.46, 0.58, { mat: "wood", r: 0.0165, r1: 0.0145, solid: true, bevel: 0.002 }),
    tube(-0.47, -0.42, { mat: "brass", r: 0.0185, r1: 0.018, solid: true, bevel: 0.003 }),
    tube(-0.2, -0.186, { mat: "brass", r: 0.0182, solid: true, bevel: 0.0015 }),
    tube(0.186, 0.2, { mat: "brass", r: 0.0178, solid: true, bevel: 0.0015 }),
    // Where the hands hold it: leather wound round.
    tube(-0.1, 0.1, { mat: "leather", r: 0.0188, solid: true, bevel: 0.002, detail: "ribs", n: 12 }),
    tube(0.24, 0.36, { mat: "leather", r: 0.0178, solid: true, bevel: 0.002, detail: "ribs", n: 7 }),
    // The coil round its neck, and the collar the claw grows from.
    tube(0.42, 0.56, { mat: "brass", r: 0.0195, solid: true, bevel: 0.002, detail: "ribs", n: 9 }),
    tube(0.56, 0.585, { mat: "brass", r: 0.025, r1: 0.021, solid: true, bevel: 0.003 }),
    // The claw: a prong either side and one over the top.
    ...prong(0.052, 0),
    ...prong(-0.052, 0),
    ...prong(0, 0.052),
    // The storm it holds, and the rod the bolt leaves by.
    ball(P(HEAD, 0, 0), { mat: RIME_GLOW, r: STORM }),
    tube(HEAD - STORM - 0.02, 0.76, { mat: "steel", r: 0.0042, r1: 0.0016, solid: true }),
    ball(P(0.762, 0, 0), { mat: RIME_GLOW, r: 0.0075 }),
  ],
};

/** The fan: where its pivot is (m along the hand's x), how far its ribs reach from it, where its leaf starts, and how wide it opens (rad either side). */
const FAN = { pivot: -0.02, reach: 0.3, leaf: 0.11, open: 1.05, ribs: 8 } as const;

/** A flat part of the fan along the ray at `angle` from its pivot, from `r0` to `r1` m out, `w` half wide at `r0` and `w1` at `r1`. */
function ray(angle: number, r0: number, r1: number, w: number, w1: number, mat: string, z: number): ReturnType<typeof box> {
  const mid = (r0 + r1) / 2;
  const x = FAN.pivot + Math.cos(angle) * mid;
  return box(x - (r1 - r0) / 2, x + (r1 - r0) / 2, { mat, w, w1, y: Math.sin(angle) * mid, z, bevel: 0.0008, turn: { yaw: angle } });
}

/** The angle of rib `i` (0 the left guard .. the right guard), and half the gap between two ribs. */
const ribAt = (i: number): number => -FAN.open + (2 * FAN.open * i) / (FAN.ribs - 1);
const HALF_GAP = FAN.open / (FAN.ribs - 1);

/** The fan: its leaf's pleats and the red band over them, its ribs over those (the guards heavier), the rivet, the cord and its tassel. */
const GALE_FAN: ModelDef = {
  id: "gale-fan",
  anchors: thrownGeometry(-0.04, 0.28, 0.01),
  rest: { roll: 0 },
  parts: [
    ...Array.from({ length: FAN.ribs - 1 }, (_, i) => ray(ribAt(i) + HALF_GAP, FAN.leaf, FAN.reach - 0.012, FAN.leaf * Math.tan(HALF_GAP), (FAN.reach - 0.012) * Math.tan(HALF_GAP), "paint-cream", 0)),
    ...Array.from({ length: FAN.ribs - 1 }, (_, i) => ray(ribAt(i) + HALF_GAP, FAN.reach - 0.06, FAN.reach - 0.034, (FAN.reach - 0.06) * Math.tan(HALF_GAP), (FAN.reach - 0.034) * Math.tan(HALF_GAP), "paint-red", 0.0006)),
    ...Array.from({ length: FAN.ribs }, (_, i) => {
      const guard = i === 0 || i === FAN.ribs - 1;
      return ray(ribAt(i), 0, FAN.reach, guard ? 0.0052 : 0.0026, guard ? 0.0042 : 0.0018, guard ? "blade-black" : "black", guard ? 0.0022 : 0.0012);
    }),
    disc(P(FAN.pivot, 0, 0.003), { mat: "brass", r: 0.0052, bevel: 0.001 }),
    box(-0.062, -0.022, { mat: "paint-red", w: 0.0011, h: 0.0008, y: 0.006, z: 0.001, turn: { yaw: 0.3 } }),
    ball(P(-0.07, 0.013, 0), { mat: "paint-red", r: 0.0075, ry: 0.0055, rz: 0.0055 }),
  ],
};

/** The batch's models, in the atlas's order (append only). */
export const ELEMENTS_MODELS: readonly ModelDef[] = [RIME_FLASK, TIDE_ORB, STORMCALLER_STAFF, GALE_FAN];
