/** Exterior fittings. Each set fits a single atlas page and shares its hull's
 * transform, paint and damage. Coordinates are metres forward, right and up. */
import { box, disc, P, ring } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { rod } from "./model-kit";
import { QUAD_BARS } from "./models-quad";

const sides = (f: (s: number) => PartDef[]) => [-1, 1].flatMap(f);

function can(x: number, y: number, z: number): PartDef[] {
  return [
    disc(P(x + 0.087, y, z + 0.012), { mat: "black", r: 0.041, h: 0.018, bevel: 0.006 }),
    ...sides((s) => [rod(P(x - 0.106, y + s * 0.032, z + 0.021), P(x + 0.022, y + s * 0.032, z + 0.021), 0.017, "paint-olive")]),
    box(x - 0.117, x - 0.093, { mat: "webbing-black", w: 0.104, h: 0.018, y, z, bevel: 0.005 }),
  ];
}

/** Sweep arms sit a little proud of the blades, which follow the raked glass. */
function wipers(x: number, z: number, slope: number): PartDef[] {
  return [-0.38, 0.41].flatMap((y) => [
    rod(P(x, y - 0.29, z), P(x - slope, y + 0.29, z + 0.08), 0.014, "rubber"),
    rod(P(x + 0.044, y - 0.3, z - 0.066), P(x - slope / 2 + 0.016, y, z + 0.057), 0.012, "gunmetal"),
  ]);
}

const pickup: ModelDef = {
  id: "pickup-trim", vehicle: true,
  parts: [
    // Pressed roof and two aluminium cross bars on raised rubber feet.
    ...[-0.48, -0.24, 0, 0.24, 0.48].map((y) =>
      box(-0.77, 0.48, { mat: "livery", w: 0.037, w1: 0.024, h: 0.018, y, z: 1.797, bevel: 0.013 })),
    ...[-0.56, 0.26].flatMap((x) => [
      ...sides((s) => [box(x - 0.09, x + 0.09, { mat: "rubber", w: 0.052, h: 0.047, y: s * 0.72, z: 1.83, bevel: 0.02 })]),
      box(x - 0.035, x + 0.035, { mat: "steel", w: 0.83, h: 0.021, z: 1.884, bevel: 0.014 }),
    ]),
    // Sun-faded expedition case, reinforced lid, tie-downs and buckles.
    box(-0.73, 0.43, { mat: "black", w: 0.34, h: 0.074, y: -0.22, z: 1.972, bevel: 0.041 }),
    box(-0.72, 0.42, { mat: "cordura-coyote", w: 0.333, h: 0.05, y: -0.22, z: 2.062, bevel: 0.04, detail: "ribs", n: 9 }),
    ...[-0.54, 0.23].flatMap((x) => [
      box(x - 0.03, x + 0.03, { mat: "webbing-black", w: 0.348, h: 0.115, y: -0.22, z: 2.01, bevel: 0.009 }),
      box(x - 0.044, x + 0.044, { mat: "buckle", w: 0.05, h: 0.012, y: 0.008, z: 2.13, bevel: 0.007 }),
    ]),
    box(-0.25, -0.08, { mat: "paint-cream", w: 0.035, h: 0.006, y: -0.41, z: 2.115 }),
    ...wipers(1.151, 1.249, 0.063),
    ...sides((s) => [
      // Twin heat extractors, bonnet shut lines, running boards.
      box(1.35, 1.85, { mat: "rubber", w: 0.113, w1: 0.091, h: 0.012, y: s * 0.466, z: 1.129, bevel: 0.009 }),
      ...[1.4, 1.5, 1.6, 1.7, 1.8].map((x) =>
        box(x - 0.028, x + 0.02, { mat: "gunmetal", w: 0.091, h: 0.025, h1: 0.006, y: s * 0.466, z: 1.146, bevel: 0.006 })),
      rod(P(1.21, s * 0.74, 1.123), P(2.36, s * 0.68, 1.123), 0.008, "rubber"),
      box(-1.04, 0.97, { mat: "gunmetal", w: 0.063, h: 0.034, y: s * 0.96, z: 0.49, bevel: 0.014, detail: "serrate", n: 22 }),
      box(-2.51, -1.17, { mat: "rubber", w: 0.044, h: 0.016, y: s * 0.86, z: 1.287, bevel: 0.01 }),
      rod(P(-1.68, s * 0.86, 1.31), P(-1.09, s * 0.81, 1.31), 0.021, "steel"),
      box(-2.735, -2.656, { mat: "amber", w: 0.052, h: 0.025, y: s * 0.86, z: 1.259, bevel: 0.013 }),
    ]),
    ...can(-1.4, -0.55, 1.4),
    // Stamped steel spare, lug recesses and rubber bead.
    ring(P(-1.95, 0.34, 1.166), { mat: "black", r: 0.248, tube: 0.012 }),
    disc(P(-1.95, 0.34, 1.18), { mat: "gunmetal", r: 0.063, h: 0.025, bevel: 0.008 }),
    ...Array.from({ length: 6 }, (_, i) => {
      const t = i * Math.PI / 3;
      return disc(P(-1.95 + 0.119 * Math.cos(t), 0.34 + 0.119 * Math.sin(t), 1.18), { mat: "black", r: 0.033, h: 0.006 });
    }),
    box(-2.39, -1.69, { mat: "quilt-olive", w: 0.214, h: 0.135, y: -0.396, z: 1.12, bevel: 0.11 }),
    ...[-2.25, -1.83].map((x) => box(x - 0.024, x + 0.024, { mat: "webbing-coyote", w: 0.206, h: 0.14, y: -0.396, z: 1.12, bevel: 0.021 })),
    box(-2.652, -2.561, { mat: "black", w: 0.143, h: 0.018, z: 1.28, bevel: 0.01 }),
    rod(P(-2.61, -0.108, 1.302), P(-2.61, 0.108, 1.302), 0.013, "steel"),
  ],
};

const humvee: ModelDef = {
  id: "humvee-trim", vehicle: true,
  parts: [
    // Recessed radiator slats split by a painted spine.
    box(1.07, 2.03, { mat: "gunmetal", w: 0.475, h: 0.015, z: 1.345, bevel: 0.013 }),
    box(1.102, 2, { mat: "black", w: 0.442, h: 0.009, z: 1.359 }),
    ...Array.from({ length: 11 }, (_, i) => {
      const x = 1.14 + 0.081 * i;
      return box(x - 0.022, x + 0.022, { mat: "paint-sand", w: 0.448, h: 0.022, h1: 0.007, z: 1.373, bevel: 0.006 });
    }),
    box(1.06, 2.04, { mat: "livery", w: 0.027, h: 0.033, z: 1.37, bevel: 0.012 }),
    ...wipers(0.905, 1.412, 0.036),
    ...sides((s) => [
      // Raised hinges and latches along the fenders.
      box(0.92, 1.22, { mat: "paint-sand", w: 0.078, h: 0.021, z: 1.302, y: s * 0.82, bevel: 0.01 }),
      rod(P(1.04, s * 0.743, 1.332), P(1.04, s * 0.897, 1.332), 0.023, "gunmetal"),
      box(2.02, 2.185, { mat: "black", w: 0.045, h: 0.016, y: s * 0.85, z: 1.297, bevel: 0.008 }),
      box(2.07, 2.157, { mat: "steel", w: 0.029, h: 0.012, y: s * 0.85, z: 1.32, bevel: 0.006 }),
      rod(P(1.26, s * 0.667, 1.294), P(2.18, s * 0.64, 1.294), 0.009, "gunmetal"),
      // Roof gutters, anchor plates and bolts.
      box(-1.46, 0.57, { mat: "gunmetal", w: 0.018, h: 0.016, z: 1.864, y: s * 0.952, bevel: 0.009 }),
      ...[-1.28, -0.4, 0.38].flatMap((x) => [
        box(x - 0.085, x + 0.085, { mat: "paint-sand", w: 0.081, h: 0.017, y: s * 0.88, z: 1.88, bevel: 0.014 }),
        disc(P(x, s * 0.88, 1.902), { mat: "gunmetal", r: 0.027, h: 0.012, bevel: 0.005 }),
      ]),
      box(-1.25, 1.07, { mat: "black", w: 0.064, h: 0.032, y: s * 1.13, z: 0.517, detail: "ribs", n: 23 }),
    ]),
    // Raised snorkel, cap and mushroom filter.
    disc(P(1.39, 0.84, 1.419), { mat: "gunmetal", r: 0.086, h: 0.14 }),
    disc(P(1.39, 0.84, 1.575), { mat: "black", r: 0.139, h: 0.045, bevel: 0.022 }),
    disc(P(1.39, 0.84, 1.62), { mat: "paint-sand", r: 0.117, h: 0.013, bevel: 0.01 }),
    ...[-0.8, -0.55].flatMap((y) => can(-2.17, y, 1.65)),
    ...[0.02, 0.61].flatMap((y) => [
      box(-2.015, -1.59, { mat: "webbing-black", w: 0.028, y, h: 0.094, z: 1.435, bevel: 0.021 }),
      box(-1.75, -1.67, { mat: "buckle", w: 0.047, y, h: 0.01, z: 1.54, bevel: 0.008 }),
    ]),
    box(-2.345, -2.091, { mat: "cordura-ranger", w: 0.53, h: 0.087, y: 0.259, z: 1.423, bevel: 0.068 }),
    ...[-0.1, 0.615].map((y) => box(-2.35, -2.08, { mat: "webbing-coyote", w: 0.021, h: 0.09, y, z: 1.43, bevel: 0.016 })),
  ],
};

const steer = (part: PartDef): PartDef => ({ ...part, anim: "turret" });
const quad: ModelDef = {
  id: "quad-trim", vehicle: true,
  pivots: { turret: QUAD_BARS, barrel: QUAD_BARS },
  parts: [
    // Analogue dial and telltales, lever perches, cables and brush guards.
    steer(disc(P(0.437, 0, 1.012), { mat: "black", r: 0.062, h: 0.018, bevel: 0.011 })),
    steer(disc(P(0.437, 0, 1.032), { mat: "paint-cream", r: 0.047, h: 0.005 })),
    steer(rod(P(0.424, 0.008, 1.04), P(0.457, -0.024, 1.04), 0.005, "paint-red")),
    ...sides((s) => [
      steer(disc(P(0.43, s * 0.077, 0.995), { mat: s < 0 ? "amber" : "lamp-green", r: 0.013, h: 0.009 })),
      steer(box(0.436, 0.497, { mat: "black", w: 0.026, y: s * 0.227, h: 0.029, z: 1, bevel: 0.014 })),
      steer(rod(P(0.46, s * 0.238, 1.018), P(0.529, s * 0.37, 1.02), 0.009, "steel")),
      steer(rod(P(0.47, s * 0.205, 0.99), P(0.54, s * 0.064, 0.925), 0.008, "rubber")),
      steer(rod(P(0.48, s * 0.369, 1), P(0.568, s * 0.36, 1.026), 0.011, "black")),
      steer(box(0.542, 0.584, { mat: "livery", w: 0.093, y: s * 0.298, h: 0.035, z: 1.03, bevel: 0.019, turn: { yaw: s * -0.2 } })),
      // Raised saddle piping and contrasting knee inserts.
      rod(P(-0.31, s * 0.133, 0.877), P(0.172, s * 0.115, 0.877), 0.008, "leather"),
      rod(P(-0.793, s * 0.126, 0.94), P(-0.399, s * 0.126, 0.94), 0.008, "leather"),
      box(-0.255, 0.293, { mat: "livery", w: 0.046, w1: 0.091, h: 0.073, y: s * 0.189, z: 0.672, bevel: 0.033 }),
      box(-0.16, 0.13, { mat: "rubber", w: 0.031, y: s * 0.205, h: 0.021, z: 0.75, bevel: 0.018, detail: "ribs", n: 7 }),
      // Rack stanchions and corner reflectors.
      ...[-0.918, -0.565, 0.603, 0.9].map((x) => rod(P(x, s * 0.34, 0.63), P(x, s * 0.34, x < 0 ? 0.86 : 0.82), 0.014, "gunmetal")),
      ...[-0.83, 0.67].flatMap((x) => [
        box(x, x + 0.119, { mat: "black", w: 0.03, h: 0.012, y: s * 0.463, z: x < 0 ? 0.711 : 0.691, bevel: 0.009 }),
        box(x + 0.015, x + 0.104, { mat: x < 0 ? "lens-red" : "amber", w: 0.018, h: 0.008, y: s * 0.463, z: x < 0 ? 0.728 : 0.708, bevel: 0.007 }),
      ]),
      rod(P(0.61, s * 0.113, 0.694), P(0.952, s * 0.18, 0.675), 0.018, "black"),
      box(-0.28, 0.17, { mat: "steel", w: 0.019, y: s * 0.473, h: 0.008, z: 0.363, detail: "serrate", n: 12 }),
    ]),
    ...[-0.79, -0.68, -0.57, -0.46, -0.24, -0.126, -0.012, 0.102].map((x) =>
      rod(P(x, -0.111, x < -0.34 ? 0.945 : 0.885), P(x, 0.111, x < -0.34 ? 0.945 : 0.885), 0.006, "polymer")),
    ...can(-0.82, -0.2, 1.11),
    box(-0.988, -0.614, { mat: "cordura-ranger", w: 0.112, y: 0.268, h: 0.078, z: 0.948, bevel: 0.06 }),
    ...[-0.918, -0.695].map((x) => box(x - 0.014, x + 0.014, { mat: "webbing-coyote", w: 0.115, y: 0.268, h: 0.08, z: 0.95, bevel: 0.011 })),
    box(0.663, 0.91, { mat: "black", w: 0.087, h: 0.013, z: 0.701, bevel: 0.01, detail: "ribs", n: 6 }),
  ],
};

export const VEHICLE_TRIM: readonly ModelDef[] = [pickup, humvee, quad];
