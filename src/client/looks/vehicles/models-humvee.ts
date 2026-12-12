/**
 * The Humvee's models (the model atlas, P7b; life size, docs/tracks/vehicles.md): an up-armoured M1114 — wide, low,
 * square — in its livery (desert tan, the draw's colour), its wheels drawn apart so the body can roll and pitch over
 * them. The M2 in its ring is the emplacements' gun, drawn with its mount (client/renderers/vehicle.ts).
 *
 * From above: the broad flat bonnet with its louvred grille and the brush guard, the split windscreen, the armoured
 * cab with its small thick windows, the roof with the gunner's ring and the shield round it (turning with the gun:
 * anim "turret"), the rear deck with jerry cans and a strapped tarp, whip antennae tied back, the tail lamps.
 *
 * Frame: origin on the floor under the hull's centre, x forward, y right, z up (m). Wheels r 0.46 at x ±1.65
 * (wheelbase 3.3: the sim's), y ±0.93; the turret ring's centre at (−0.35, 0), the roof at 1.85.
 */
import { box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { rod, slab, wheel } from "./model-kit";

const FRONT = 1.65;
const REAR = -1.65;
const TRACK = 0.93;
const R = 0.46;
/** The ring's centre (the M2's traverse: sim content/vehicles.ts HUMVEE.mounts[0].at). */
const RING = { x: -0.35, z: 1.86 } as const;

export const HUMVEE_BODY: ModelDef = {
  id: "humvee-body",
  vehicle: true,
  pivots: { turret: P(RING.x, 0, RING.z), barrel: P(RING.x, 0, RING.z) },
  parts: [
    // The frame and the belly.
    box(-2.3, 2.3, { mat: "black", w: 0.7, h: 0.12, z: 0.5, bevel: 0.03 }),
    // The body's lower hull, wide and square, round its wheels.
    box(-2.42, 2.2, { mat: "livery", w: 1.1, h: 0.34, z: 0.9, bevel: 0.06 }),
    // The bonnet: broad and flat, a step up to its middle, the louvred grille at its nose, the brush guard ahead.
    box(0.72, 2.32, { mat: "livery", w: 1.08, w1: 1.02, h: 0.07, z: 1.22, bevel: 0.05 }),
    box(0.9, 2.18, { mat: "livery", w: 0.62, w1: 0.56, h: 0.04, z: 1.3, bevel: 0.04 }),
    box(2.24, 2.36, { mat: "black", w: 0.5, h: 0.14, z: 1.0, bevel: 0.02, detail: "serrate", n: 9 }),
    box(2.2, 2.44, { mat: "livery", w: 1.1, h: 0.14, z: 0.66, bevel: 0.04 }),
    ...[-1, 1].map((side) => rod(P(2.48, side * 0.62, 0.62), P(2.52, side * 0.58, 1.12), 0.035, "black")),
    rod(P(2.52, -0.62, 1.12), P(2.52, 0.62, 1.12), 0.035, "black"),
    // The headlamps in the grille's corners (lit at night), the blackout lamps over them, towing shackles.
    ...[-1, 1].map((side) => box(2.26, 2.37, { mat: "light", w: 0.1, y: side * 0.72, h: 0.08, z: 1.02, bevel: 0.03, anim: "light" })),
    ...[-1, 1].map((side) => box(2.3, 2.38, { mat: "glow-amber", w: 0.04, y: side * 0.94, h: 0.03, z: 1.12, bevel: 0.01 })),
    ...[-1, 1].map((side) => box(2.42, 2.52, { mat: "gunmetal", w: 0.05, y: side * 0.4, h: 0.04, z: 0.62, bevel: 0.01 })),
    // The split windscreen leaning back from the bonnet to the roof, its thick frame.
    slab(P(0.86, 0, 1.28), P(0.62, 0, 1.84), 1.02, 0.05, "livery"),
    ...[-1, 1].map((side) => slab(P(0.88, side * 0.47, 1.31), P(0.66, side * 0.47, 1.8), 0.4, 0.056, "auto-glass", { bevel: 0.015 })),
    // The armoured cab: its walls, the small thick windows in the doors, the roof and its hatch ring.
    box(-1.5, 0.66, { mat: "livery", w: 1.06, h: 0.32, z: 1.53, bevel: 0.06 }),
    ...[-0.95, 0.12].map((x) => box(x - 0.36, x + 0.36, { mat: "auto-glass", w: 1.068, h: 0.13, z: 1.58, bevel: 0.02 })),
    box(-1.52, 0.64, { mat: "livery", w: 1.03, h: 0.03, z: 1.83, bevel: 0.05 }),
    // The door hinges and handles, down the sides (the armoured doors' seams).
    ...[-1.37, -0.47, 0.5].map((x) => box(x - 0.02, x + 0.02, { mat: "black", w: 1.108, h: 0.3, z: 1.3 })),
    box(0.1, 0.24, { mat: "gunmetal", w: 1.11, h: 0.02, z: 1.3, bevel: 0.006 }),
    box(-0.82, -0.68, { mat: "gunmetal", w: 1.11, h: 0.02, z: 1.3, bevel: 0.006 }),
    // The mirrors on their arms.
    ...[-1, 1].map((side) => box(0.5, 0.68, { mat: "black", w: 0.07, y: side * 1.2, h: 0.09, z: 1.42, bevel: 0.025 })),
    ...[-1, 1].map((side) => rod(P(0.58, side * 1.06, 1.35), P(0.58, side * 1.18, 1.4), 0.015, "black")),
    // The gunner's hatch: the dark ring he stands in, the ring's collar.
    disc(P(RING.x, 0, 1.855), { mat: "black", r: 0.56, h: 0.01 }),
    ring(P(RING.x, 0, 1.88), { mat: "livery", r: 0.6, tube: 0.05 }),
    // The gun shield turning with the gun: the front plate with its armoured window, the side wings raked back.
    { ...box(-0.05, 0.05, { mat: "livery", w: 0.5, h: 0.24, z: 2.1, bevel: 0.02, anim: "turret" }), at: P(RING.x + 0.52, 0, 2.1) },
    { ...box(-0.012, 0.012, { mat: "auto-glass", w: 0.16, h: 0.08, z: 2.2, anim: "turret" }), at: P(RING.x + 0.585, -0.2, 2.2) },
    ...[-1, 1].map((side) => ({ ...box(-0.24, 0.24, { mat: "livery", w: 0.05, h: 0.2, z: 2.06, bevel: 0.02, anim: "turret" as const, turn: { yaw: side * -0.55 } }), at: P(RING.x + 0.3, side * 0.6, 2.06) })),
    ...[-1, 1].map((side) => ({ ...box(-0.18, 0.18, { mat: "livery", w: 0.045, h: 0.16, z: 2.02, bevel: 0.02, anim: "turret" as const }), at: P(RING.x - 0.12, side * 0.66, 2.02) })),
    // The rear deck, lower than the roof: the cargo hatch, jerry cans, a strapped tarp, the tail lamps and bumper.
    box(-2.45, -1.48, { mat: "livery", w: 1.07, h: 0.06, z: 1.26, bevel: 0.05 }),
    box(-2.3, -1.72, { mat: "livery", w: 0.86, h: 0.02, z: 1.33, bevel: 0.02 }),
    ...[-0.8, -0.55].map((y) => box(-2.32, -2.02, { mat: "paint-olive", w: 0.11, y, h: 0.17, z: 1.48, bevel: 0.03 })),
    box(-2.0, -1.6, { mat: "canvas", w: 0.5, y: 0.3, h: 0.1, z: 1.42, bevel: 0.09 }),
    ...[-1.9, -1.7].map((x) => box(x - 0.015, x + 0.015, { mat: "webbing-coyote", w: 0.48, y: 0.3, h: 0.012, z: 1.52, bevel: 0.01 })),
    ...[-1, 1].map((side) => box(-2.54, -2.42, { mat: "glow-red", w: 0.075, y: side * 0.94, h: 0.08, z: 1.16, bevel: 0.015, anim: "brake" })),
    box(-2.52, -2.38, { mat: "livery", w: 1.04, h: 0.1, z: 0.64, bevel: 0.03 }),
    tube(-2.64, -2.5, { mat: "gunmetal", r: 0.04, z: 0.6, solid: true }),
    // Whip antennae tied back from the rear corners.
    ...[-1, 1].map((side) => rod(P(-2.25, side * 0.98, 1.3), P(-0.55, side * 0.9, 2.02), 0.008, "black")),
    ...[-1, 1].map((side) => disc(P(-2.25, side * 0.98, 1.34), { mat: "black", r: 0.04, h: 0.05 })),
    // Mud flaps behind the wheels, the exhaust.
    ...[-1, 1].map((side) => box(REAR - 0.62, REAR - 0.56, { mat: "rubber", w: 0.17, y: side * TRACK, h: 0.2, z: 0.46 })),
    tube(-2.55, -2.3, { mat: "gunmetal", r: 0.045, y: 0.7, z: 0.45, solid: true, bevel: 0.01, detail: "bore", param: 0.03 }),
  ],
};

/** Its wheels, big and wide, steered at the front; drawn level while the body rolls and pitches over them. */
export const HUMVEE_WHEELS: ModelDef = {
  id: "humvee-wheels",
  vehicle: true,
  parts: [wheel(FRONT, -TRACK, R, 0.165, true, 16), wheel(FRONT, TRACK, R, 0.165, true, 16), wheel(REAR, -TRACK, R, 0.165, false, 16), wheel(REAR, TRACK, R, 0.165, false, 16)],
};

export const HUMVEE_MODELS: readonly ModelDef[] = [HUMVEE_BODY, HUMVEE_WHEELS];
