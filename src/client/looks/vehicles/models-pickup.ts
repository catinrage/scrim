/**
 * The pickup's models (the model atlas, P7b; life size, docs/tracks/vehicles.md): a double-cab light truck, 5.3 m
 * nose to tail — its body in its livery (the draw's colour: a faded civilian paint, a technical's tan), and its
 * wheels drawn apart so the body can roll and pitch on its springs over them.
 *
 * From above it reads as a pickup: the long bonnet with its bulge, the chrome bull bar and the black bumper and grille
 * ahead of it, the raked windscreen, the cab's roof, the flared black arches over its wheels, the mirrors, the open bed
 * behind — its black liner, a roll bar, a spare wheel lying in it —, the tailgate and its red lamps.
 *
 * Frame: origin on the floor under the hull's centre, x forward, y right, z up (m). Wheels r 0.38 at x ±1.55
 * (wheelbase 3.1: the sim's), y ±0.8.
 */
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { rod, slab, wheel } from "./model-kit";

const FRONT = 1.5;
const REAR = -1.6;
const TRACK = 0.8;
const R = 0.38;

export const PICKUP_BODY: ModelDef = {
  id: "pickup-body",
  vehicle: true,
  parts: [
    // The frame rails and the belly between the wheels (dark, mostly under it).
    box(-2.35, 2.35, { mat: "black", w: 0.62, h: 0.1, z: 0.44, bevel: 0.03 }),
    // The body's lower half: the wings and the doors, the bed's sides, in the livery.
    box(1.08, 2.52, { mat: "livery", w: 0.9, w1: 0.84, h: 0.27, h1: 0.22, z: 0.84, bevel: 0.08 }),
    box(-0.95, 1.12, { mat: "livery", w: 0.925, h: 0.3, z: 0.86, bevel: 0.07 }),
    box(-2.62, -0.9, { mat: "livery", w: 0.925, h: 0.2, z: 0.76, bevel: 0.05 }),
    // The bonnet: its top raised a little, a bulge down its middle.
    box(1.12, 2.42, { mat: "livery", w: 0.82, w1: 0.74, h: 0.04, z: 1.08, bevel: 0.06 }),
    box(1.3, 2.25, { mat: "livery", w: 0.3, w1: 0.26, h: 0.03, z: 1.12, bevel: 0.05 }),
    // The grille (black, a chrome surround), the bumper under it, the headlamps either side (lit at night).
    box(2.47, 2.6, { mat: "chrome", w: 0.54, h: 0.12, z: 0.86, bevel: 0.02 }),
    box(2.5, 2.62, { mat: "black", w: 0.48, h: 0.095, z: 0.86, bevel: 0.015, detail: "serrate", n: 6 }),
    box(2.45, 2.68, { mat: "black", w: 0.93, h: 0.13, z: 0.56, bevel: 0.05 }),
    ...[-1, 1].map((side) => box(2.46, 2.6, { mat: "headlamp", w: 0.14, y: side * 0.68, h: 0.065, z: 0.92, bevel: 0.025, anim: "light" })),
    // Amber indicators at the bumper's corners.
    ...[-1, 1].map((side) => box(2.6, 2.69, { mat: "glow-amber", w: 0.05, y: side * 0.84, h: 0.03, z: 0.66, bevel: 0.01 })),
    // The bull bar: a hoop of chrome tubes in front of the grille, its two uprights and a cross bar.
    rod(P(2.76, -0.58, 0.64), P(2.76, 0.58, 0.64), 0.035, "chrome"),
    rod(P(2.76, -0.42, 1.02), P(2.76, 0.42, 1.02), 0.035, "chrome"),
    ...[-1, 1].map((side) => rod(P(2.7, side * 0.5, 0.45), P(2.78, side * 0.46, 1.03), 0.035, "chrome")),
    // The windscreen leaning back from the bonnet to the roof, its black frame round it.
    slab(P(1.18, 0, 1.1), P(0.66, 0, 1.73), 0.84, 0.035, "black"),
    slab(P(1.2, 0, 1.11), P(0.68, 0, 1.72), 0.79, 0.04, "auto-glass", { bevel: 0.01 }),
    // The cab: its upper half (the windows' band in glass all round), the roof over it.
    box(-0.92, 0.72, { mat: "livery", w: 0.88, h: 0.33, z: 1.42, bevel: 0.1 }),
    box(-0.82, 0.62, { mat: "auto-glass", w: 0.89, h: 0.15, z: 1.5, bevel: 0.03 }),
    // The pillars through the glass: the B pillar between the doors, the C pillar at the back.
    box(-0.12, -0.02, { mat: "livery", w: 0.895, h: 0.16, z: 1.5, bevel: 0.02 }),
    box(-0.93, -0.8, { mat: "livery", w: 0.895, h: 0.16, z: 1.5, bevel: 0.02 }),
    // The back window.
    box(-0.955, -0.93, { mat: "auto-glass", w: 0.6, h: 0.13, z: 1.5, bevel: 0.02 }),
    box(-0.9, 0.66, { mat: "livery", w: 0.84, h: 0.035, z: 1.76, bevel: 0.08 }),
    // Roof rails.
    ...[-1, 1].map((side) => box(-0.7, 0.45, { mat: "black", w: 0.025, y: side * 0.72, h: 0.02, z: 1.81, bevel: 0.01 })),
    // Door handles (chrome) and the seams between the doors.
    box(0.26, 0.38, { mat: "chrome", w: 0.94, h: 0.018, z: 1.08, bevel: 0.006 }),
    box(-0.62, -0.5, { mat: "chrome", w: 0.94, h: 0.018, z: 1.08, bevel: 0.006 }),
    box(-0.1, -0.08, { mat: "black", w: 0.93, h: 0.27, z: 0.86 }),
    // The mirrors on their arms.
    ...[-1, 1].map((side) => box(0.66, 0.84, { mat: "black", w: 0.07, y: side * 1.02, h: 0.075, z: 1.28, bevel: 0.025 })),
    ...[-1, 1].map((side) => box(0.68, 0.74, { mat: "chrome", w: 0.06, y: side * 0.955, h: 0.015, z: 1.26, bevel: 0.005 })),
    // The flared black arches over the wheels.
    box(FRONT - 0.5, FRONT + 0.5, { mat: "black", w: 0.965, h: 0.05, z: 0.83, bevel: 0.04 }),
    box(REAR - 0.5, REAR + 0.5, { mat: "black", w: 0.965, h: 0.05, z: 0.83, bevel: 0.04 }),
    // The bed: its black liner, its sides' tops (the rails), the tailgate, the front wall behind the cab.
    box(-2.55, -0.98, { mat: "polymer", w: 0.84, h: 0.03, z: 0.97, bevel: 0.02, detail: "ribs", n: 9 }),
    ...[-1, 1].map((side) => box(-2.62, -0.95, { mat: "livery", w: 0.07, y: side * 0.86, h: 0.2, z: 1.08, bevel: 0.03 })),
    box(-2.66, -2.55, { mat: "livery", w: 0.93, h: 0.2, z: 1.08, bevel: 0.03 }),
    box(-2.62, -2.58, { mat: "chrome", w: 0.1, h: 0.02, z: 1.2, bevel: 0.006 }),
    // The roll bar behind the cab.
    rod(P(-1.1, -0.82, 1.28), P(-1.1, 0.82, 1.28), 0.04, "chrome"),
    ...[-1, 1].map((side) => rod(P(-1.1, side * 0.82, 1.28), P(-1.02, side * 0.86, 0.95), 0.04, "chrome")),
    // The spare wheel lying in the bed, its rim, and a jerry can strapped beside it.
    disc(P(-1.95, 0.34, 1.07), { mat: "rubber", r: 0.34, h: 0.1, bevel: 0.05 }),
    disc(P(-1.95, 0.34, 1.12), { mat: "steel", r: 0.19, h: 0.06, bevel: 0.02 }),
    box(-1.55, -1.25, { mat: "paint-green", w: 0.1, y: -0.55, h: 0.2, z: 1.2, bevel: 0.03 }),
    // The tail lamps (bright under the brakes) and the rear bumper, the tow ball.
    ...[-1, 1].map((side) => box(-2.69, -2.6, { mat: "taillamp", w: 0.05, y: side * 0.87, h: 0.12, z: 1.08, bevel: 0.015, anim: "brake" })),
    box(-2.74, -2.58, { mat: "chrome", w: 0.9, h: 0.075, z: 0.6, bevel: 0.03 }),
    tube(-2.85, -2.74, { mat: "gunmetal", r: 0.03, z: 0.56, solid: true }),
    // The exhaust's tip under the back.
    tube(-2.72, -2.55, { mat: "gunmetal", r: 0.035, y: 0.55, z: 0.4, solid: true, bevel: 0.01, detail: "bore", param: 0.024 }),
  ],
};

/** Its wheels: steered at the front; drawn level while the body rolls and pitches over them. */
export const PICKUP_WHEELS: ModelDef = {
  id: "pickup-wheels",
  vehicle: true,
  parts: [wheel(FRONT, -TRACK, R, 0.14, true), wheel(FRONT, TRACK, R, 0.14, true), wheel(REAR, -TRACK, R, 0.14, false), wheel(REAR, TRACK, R, 0.14, false)],
};

export const PICKUP_MODELS: readonly ModelDef[] = [PICKUP_BODY, PICKUP_WHEELS];
