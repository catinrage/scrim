/**
 * The quad's models (the model atlas, P7b; life size, docs/tracks/vehicles.md): a 2.1 m utility ATV — its plastics in
 * its livery (a farmer's red or green, a technical's tan, the task force's olive), its wheels drawn apart so the body
 * can roll, pitch and pop over bumps on its springs.
 *
 * From above it reads as a quad: four fat knobbly tyres at its corners under flared mudguards, the black tube racks
 * front and rear (a jerry can strapped on the back one), the long two-step saddle down its middle — the rider's
 * place, the pillion's raised behind it, a grab rail round its tail —, the handlebars over the tank turning with the
 * steering (anim "turret" about the steering column: the look's `bars`), the headlamp pair in the front guards' tips,
 * the tail lamps in the rear ones', the footboards either side, the engine's finned block and the exhaust's can under
 * the right of the rear rack.
 *
 * Frame: origin on the floor under the hull's centre, x forward, y right, z up (m). Wheels r 0.3 at x ±0.62
 * (wheelbase 1.24: the sim's), y ±0.44.
 */
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef, Point3 } from "../model-types";
import { rod, slab, wheel } from "./model-kit";

const FRONT = 0.62;
const REAR = -0.62;
const TRACK = 0.45;
const R = 0.3;
/** The steering column's pivot (the look's `bars`): the handlebars turn about it. */
export const QUAD_BARS = P(0.44, 0, 0.9);
/** The handlebar's grips (the rider's hands: client/looks/vehicles/looks.ts QUAD_LOOK `riders`), either end of the bar. */
export const QUAD_GRIPS: readonly [Point3, Point3] = [P(0.5, -0.31, 1.0), P(0.5, 0.31, 1.0)];

/** Both sides of the middle line: `f(side)` for side −1 (left) and 1 (right). */
const sides = (f: (side: number) => PartDef | PartDef[]): PartDef[] => [-1, 1].flatMap(f);

/** A part turned with the handlebars. */
const bar = (p: PartDef): PartDef => ({ ...p, anim: "turret" });

/** A mudguard over the wheel at x `at` on side `side`: its flat top, sloping down fore and aft, its black lip. */
function mudguard(at: number, side: number, rear: boolean): PartDef[] {
  const y = side * TRACK;
  const top = rear ? 0.68 : 0.66;
  const fore = at + (rear ? 0.26 : 0.27);
  const aft = at - (rear ? 0.33 : 0.26);
  // (A little inboard of the tyre: its shoulder and tread show beside and beyond it from above.)
  const g = side * (TRACK - 0.02);
  return [
    box(aft, fore, { mat: "livery", w: 0.125, w1: 0.115, y: g, h: 0.022, z: top, bevel: 0.03 }),
    slab(P(fore - 0.02, g, top), P(fore + 0.12, g, top - 0.2), 0.115, 0.02, "livery", { bevel: 0.025 }),
    slab(P(aft + 0.02, g, top), P(aft - 0.1, g, top - 0.22), 0.115, 0.02, "livery", { bevel: 0.025 }),
    // The black flare along its outer edge.
    box(aft - 0.03, fore + 0.04, { mat: "black", w: 0.016, y: g + side * 0.12, h: 0.035, z: top - 0.03, bevel: 0.012 }),
  ];
}

/** A rack of black tubes at height `z` from x `x0` to `x1`, `hw` either side, with `bars` cross tubes between. */
function rack(x0: number, x1: number, hw: number, z: number, bars: readonly number[]): PartDef[] {
  const r = 0.016;
  return [
    ...sides((side) => rod(P(x0, side * hw, z), P(x1, side * hw, z), r, "black")),
    rod(P(x0, -hw, z), P(x0, hw, z), r, "black"),
    rod(P(x1, -hw, z), P(x1, hw, z), r, "black"),
    ...bars.map((x) => rod(P(x, -hw, z), P(x, hw, z), r * 0.8, "black")),
    // Its legs down to the mudguards.
    ...sides((side) => [x0, x1].map((x) => rod(P(x, side * hw, z), P(x + (x1 > x0 ? 0.02 : -0.02), side * (hw - 0.04), z - 0.16), r * 0.9, "black"))),
  ];
}

export const QUAD_BODY: ModelDef = {
  id: "quad-body",
  vehicle: true,
  pivots: { turret: QUAD_BARS, barrel: QUAD_BARS },
  parts: [
    // The frame: the skid plate under it, the tubes along each side, the arms out to the wheels.
    box(-0.86, 0.86, { mat: "black", w: 0.2, h: 0.04, z: 0.24, bevel: 0.02 }),
    ...sides((side) => rod(P(-0.92, side * 0.17, 0.4), P(0.92, side * 0.17, 0.4), 0.02, "gunmetal")),
    ...sides((side) => [FRONT, REAR].map((x) => rod(P(x * 0.72, side * 0.16, 0.3), P(x, side * (TRACK - 0.12), R), 0.022, "black"))),
    // The shocks, their springs bright: up from each wheel's arm to the frame.
    ...sides((side) => [FRONT, REAR].map((x) => ({ ...rod(P(x - Math.sign(x) * 0.04, side * (TRACK - 0.14), 0.33), P(x - Math.sign(x) * 0.15, side * 0.22, 0.6), 0.035, "paint-red"), detail: "ribs" as const, n: 7 }))),
    // The engine: its finned block under the saddle, the head on it; the header pipe back to the exhaust's can.
    box(-0.32, 0.24, { mat: "gunmetal", w: 0.15, h: 0.14, z: 0.48, bevel: 0.03, detail: "ribs", n: 9 }),
    box(-0.12, 0.14, { mat: "steel", w: 0.12, h: 0.06, z: 0.64, bevel: 0.025 }),
    rod(P(0.12, 0.14, 0.52), P(-0.6, 0.27, 0.58), 0.022, "steel"),
    // The footboards either side (the rider's), ridged; the pillion's pegs behind them.
    ...sides((side) => box(-0.36, 0.3, { mat: "black", w: 0.11, y: side * 0.4, h: 0.018, z: 0.34, bevel: 0.012, detail: "serrate", n: 10 })),
    ...sides((side) => box(-0.56, -0.42, { mat: "steel", w: 0.045, y: side * 0.46, h: 0.016, z: 0.45, bevel: 0.008, detail: "serrate", n: 4 })),
    // The mudguards over the four wheels.
    ...sides((side) => mudguard(FRONT, side, false)),
    ...sides((side) => mudguard(REAR, side, true)),
    // The nose between the front guards, its grille; the headlamp pair in the guards' tips (lit at night).
    box(0.46, 1.0, { mat: "livery", w: 0.3, w1: 0.26, h: 0.09, h1: 0.07, z: 0.6, bevel: 0.05 }),
    box(0.95, 1.01, { mat: "black", w: 0.16, h: 0.045, z: 0.56, bevel: 0.01, detail: "serrate", n: 7 }),
    ...sides((side) => box(0.9, 0.99, { mat: "black", w: 0.085, y: side * 0.4, h: 0.06, z: 0.6, bevel: 0.025 })),
    ...sides((side) => box(0.93, 1.005, { mat: "light", w: 0.07, y: side * 0.4, h: 0.045, z: 0.6, bevel: 0.02, anim: "light" })),
    // The bumper: a black tube bar across the nose, its uprights.
    rod(P(1.06, -0.26, 0.42), P(1.06, 0.26, 0.42), 0.024, "black"),
    ...sides((side) => rod(P(1.06, side * 0.26, 0.42), P(1.0, side * 0.24, 0.66), 0.022, "black")),
    // The front rack over the nose and the guards.
    ...rack(0.56, 1.0, 0.4, 0.82, [0.71, 0.86]),
    // The tank between the knees, its cap; the bars' pod over it.
    box(0.16, 0.56, { mat: "livery", w: 0.21, w1: 0.17, h: 0.1, h1: 0.08, z: 0.74, bevel: 0.06 }),
    disc(P(0.3, 0, 0.845), { mat: "steel", r: 0.045, h: 0.012, bevel: 0.006 }),
    rod(P(0.38, 0, 0.66), P(0.46, 0, 0.95), 0.024, "black"),
    // The handlebars, turning with the steering: the pod, the bar's pad, the bar, its grips, the levers.
    bar(box(0.38, 0.52, { mat: "livery", w: 0.11, w1: 0.09, h: 0.045, z: 0.94, bevel: 0.03 })),
    bar(box(0.44, 0.5, { mat: "black", w: 0.08, h: 0.022, z: 0.985, bevel: 0.015 })),
    bar(rod(P(0.47, -0.36, 1.0), P(0.47, 0.36, 1.0), 0.013, "steel")),
    ...sides((side) => bar(rod(P(0.47, side * 0.27, 1.0), P(0.47, side * 0.375, 1.0), 0.021, "rubber"))),
    ...sides((side) => bar(rod(P(0.5, side * 0.19, 1.005), P(0.58, side * 0.32, 0.995), 0.007, "steel"))),
    bar(box(0.43, 0.47, { mat: "screen", w: 0.035, h: 0.012, z: 0.99, bevel: 0.006 })),
    // The saddle down its middle: the rider's place, the pillion's raised a step behind it, the seam between.
    box(-0.36, 0.22, { mat: "black", w: 0.17, w1: 0.15, h: 0.055, z: 0.83, bevel: 0.05 }),
    box(-0.86, -0.34, { mat: "black", w: 0.165, h: 0.06, z: 0.885, bevel: 0.05 }),
    box(-0.37, -0.33, { mat: "polymer", w: 0.15, h: 0.03, z: 0.9, bevel: 0.015 }),
    // The rear body under the saddle's tail, between the guards.
    box(-1.0, -0.36, { mat: "livery", w: 0.27, h: 0.08, z: 0.64, bevel: 0.05 }),
    // The rear rack, the pillion's grab rail at its front edge; a jerry can strapped on it.
    ...rack(-0.5, -1.04, 0.42, 0.86, [-0.68, -0.86]),
    ...sides((side) => rod(P(-0.52, side * 0.3, 0.86), P(-0.5, side * 0.3, 0.98), 0.014, "black")),
    rod(P(-0.5, -0.3, 0.98), P(-0.5, 0.3, 0.98), 0.014, "black"),
    box(-0.98, -0.66, { mat: "paint-olive", w: 0.1, y: -0.2, h: 0.12, z: 0.99, bevel: 0.025, detail: "ribs", n: 3 }),
    box(-0.88, -0.84, { mat: "black", w: 0.11, y: -0.2, h: 0.125, z: 0.99 }),
    // The tail lamps in the rear guards' tips (bright under the brakes), the plate between them, the hitch.
    ...sides((side) => box(-1.07, -1.0, { mat: "glow-red", w: 0.06, y: side * 0.38, h: 0.03, z: 0.6, bevel: 0.01, anim: "brake" })),
    box(-1.06, -1.02, { mat: "paint-white", w: 0.09, h: 0.04, z: 0.53, bevel: 0.005 }),
    rod(P(-1.08, -0.28, 0.42), P(-1.08, 0.28, 0.42), 0.022, "black"),
    tube(-1.14, -1.04, { mat: "gunmetal", r: 0.022, z: 0.36, solid: true }),
    // The exhaust's can under the right of the rear rack, its tip.
    tube(-0.96, -0.6, { mat: "gunmetal", r: 0.05, y: 0.28, z: 0.58, solid: true, bevel: 0.015 }),
    tube(-1.06, -0.95, { mat: "black", r: 0.024, y: 0.28, z: 0.59, solid: true, detail: "bore", param: 0.016 }),
  ],
};

/** Its fat knobbly tyres, steered at the front; drawn level while the body rolls, pitches and pops over them. */
export const QUAD_WHEELS: ModelDef = {
  id: "quad-wheels",
  vehicle: true,
  parts: [wheel(FRONT, -TRACK, R, 0.12, true, 11), wheel(FRONT, TRACK, R, 0.12, true, 11), wheel(REAR, -TRACK, R, 0.135, false, 11), wheel(REAR, TRACK, R, 0.135, false, 11)],
};

export const QUAD_MODELS: readonly ModelDef[] = [QUAD_BODY, QUAD_WHEELS];
