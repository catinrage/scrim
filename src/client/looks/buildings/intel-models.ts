/**
 * Buildings, batch 4 — intel, power and stealth models (the model atlas, life size in each building's frame):
 *
 * - **Generator**: industrial diesel generator on steel skids, yellow louvered enclosure with team livery band, side
 *   fuel drum, spinning cooling fan, corner roll cage, exhaust stack and status lamp.
 * - **Camera Post**: bolted steel base, junction box, tall surveillance pole, and a separate sweeping `camera-head`
 *   housing with hooded glass lens and green/red status dome drawn at `CAMERA_HEAD_Z`.
 * - **Listening Post**: heavy splayed tripod legs with rubber feet, slung processor box with team panel and status
 *   bar, and a tilted parabolic acoustic dish with central brass feed horn on spider struts.
 * - **Decoy Projector**: rugged octagonal emitter base on four stubby feet, louvered acoustic speaker grilles around
 *   the sides, raised holo-emitter lens ring with glowing cyan core and three focusing fins.
 *
 * Every model reuses existing model atlas materials and writes its standing parts in construction order.
 */
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** Height of the sweeping camera head pivot above the floor (m; matches CAMERA_POST work `z`). */
export const CAMERA_HEAD_Z = 2.4;

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// ------------------------------------------------------------------ Generator

export const GENERATOR_MODEL: ModelDef = {
  id: "generator",
  vehicle: true,
  parts: [
    // Heavy steel skids and rubber feet.
    box(-0.62, 0.62, { mat: "gunmetal", w: 0.055, y: -0.34, h: 0.04, z: 0.04, bevel: 0.014 }),
    box(-0.62, 0.62, { mat: "gunmetal", w: 0.055, y: 0.34, h: 0.04, z: 0.04, bevel: 0.014 }),
    ...CORNERS.map(([sx, sy]) => disc(P(sx * 0.52, sy * 0.34, 0.012), { mat: "rubber", r: 0.05, h: 0.012 })),
    // Steel deck plate.
    box(-0.58, 0.58, { mat: "paint-grey", w: 0.38, h: 0.035, z: 0.1, bevel: 0.012 }),
    // Main engine & alternator enclosure (site yellow with team livery band).
    box(-0.48, 0.44, { mat: "paint-yellow", w: 0.27, h: 0.34, z: 0.48, bevel: 0.035 }),
    box(-0.49, 0.45, { mat: "livery", w: 0.278, h: 0.065, z: 0.56, bevel: 0.01 }),
    // Louvered intake vents along both sides and top.
    box(-0.34, 0.18, { mat: "paint-black", w: 0.012, y: 0.274, h: 0.15, z: 0.46, detail: "ribs", n: 8 }),
    box(-0.34, 0.18, { mat: "paint-black", w: 0.012, y: -0.274, h: 0.15, z: 0.46, detail: "ribs", n: 8 }),
    box(-0.32, 0.16, { mat: "paint-black", w: 0.2, h: 0.01, z: 0.828, detail: "ribs", n: 7 }),
    // Side diesel fuel drum with brass filler cap and steel straps.
    tube(-0.36, 0.28, { mat: "paint-red", r: 0.125, y: -0.34, z: 0.34, solid: true, caps: "round" }),
    disc(P(0.16, -0.34, 0.48), { mat: "brass", r: 0.03, h: 0.018 }),
    box(-0.24, -0.19, { mat: "steel", w: 0.135, y: -0.34, h: 0.135, z: 0.34, bevel: 0.008 }),
    box(0.12, 0.17, { mat: "steel", w: 0.135, y: -0.34, h: 0.135, z: 0.34, bevel: 0.008 }),
    // Copper/brass alternator stator visible at the rear shroud + spinning cooling fan.
    tube(-0.56, -0.44, { mat: "brass", r: 0.19, z: 0.48, solid: true }),
    ring(P(-0.57, 0, 0.48), { mat: "gunmetal", r: 0.2, tube: 0.025, turn: { pitch: Math.PI / 2 } }),
    box(-0.58, -0.55, { mat: "steel", w: 0.16, h: 0.025, z: 0.48, anim: "spin" }),
    box(-0.58, -0.55, { mat: "steel", w: 0.025, h: 0.16, z: 0.48, anim: "spin" }),
    // Front control box, readout screen and running status lamp.
    box(0.42, 0.56, { mat: "paint-grey", w: 0.2, h: 0.18, z: 0.52, bevel: 0.016 }),
    box(0.555, 0.57, { mat: "screen", w: 0.09, y: -0.05, h: 0.055, z: 0.58 }),
    disc(P(0.49, 0.11, 0.71), { mat: "glow-green", r: 0.028, h: 0.012, anim: "light" }),
    // Exhaust muffler & vertical stack with rain cap.
    tube(-0.08, 0.32, { mat: "gunmetal", r: 0.07, y: 0.15, z: 0.91, solid: true, caps: "round" }),
    post(0.24, 0.15, 0.92, 1.15, 0.032, "gunmetal"),
    disc(P(0.24, 0.15, 1.16), { mat: "steel", r: 0.044, h: 0.01 }),
    // Protective tubular roll cage.
    ...CORNERS.map(([sx, sy]) => post(sx * 0.56, sy * 0.38, 0.12, 0.96, 0.024, "gunmetal")),
    rod(P(-0.56, -0.38, 0.96), P(0.56, -0.38, 0.96), 0.024, "gunmetal"),
    rod(P(-0.56, 0.38, 0.96), P(0.56, 0.38, 0.96), 0.024, "gunmetal"),
    rod(P(-0.56, -0.38, 0.96), P(-0.56, 0.38, 0.96), 0.024, "gunmetal"),
    rod(P(0.56, -0.38, 0.96), P(0.56, 0.38, 0.96), 0.024, "gunmetal"),
  ],
};

export const GENERATOR_WRECK: ModelDef = {
  id: "generator-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.08, 0.06, 0.24), 0.44, 0.26, 0.24, "paint-yellow", { yaw: 0.28, roll: 0.48 }, { bevel: 0.03 }),
    turned(P(0.22, -0.42, 0.12), 0.32, 0.12, 0.12, "paint-red", { yaw: -0.65, pitch: 0.22 }, { bevel: 0.02 }),
    turned(P(-0.46, -0.28, 0.14), 0.16, 0.16, 0.12, "brass", { yaw: 0.9, roll: -0.4 }),
    turned(P(0.45, 0.26, 0.1), 0.16, 0.18, 0.08, "paint-grey", { yaw: 1.1, pitch: 0.3 }),
    rod(P(-0.62, -0.3, 0.04), P(0.42, -0.52, 0.05), 0.045, "gunmetal"),
    rod(P(-0.5, 0.42, 0.04), P(0.58, 0.3, 0.04), 0.045, "gunmetal"),
    rod(P(-0.45, 0.18, 0.06), P(0.32, 0.62, 0.22), 0.024, "gunmetal"),
    rod(P(0.18, -0.1, 0.08), P(0.72, -0.34, 0.12), 0.03, "gunmetal"),
  ],
};

// ------------------------------------------------------------------ Camera Post

export const CAMERA_MODEL: ModelDef = {
  id: "camera-post",
  vehicle: true,
  parts: [
    // Bolted base plate & anchor struts.
    disc(P(0, 0, 0.03), { mat: "gunmetal", r: 0.26, h: 0.03, bevel: 0.01 }),
    ...CORNERS.map(([sx, sy]) => rod(P(sx * 0.2, sy * 0.2, 0.04), P(sx * 0.05, sy * 0.05, 0.34), 0.018, "steel")),
    // Junction box mounted low on the pole with team livery panel and status LED.
    box(-0.14, 0.14, { mat: "paint-grey", w: 0.12, y: -0.06, h: 0.16, z: 0.68, bevel: 0.014 }),
    box(-0.146, 0.146, { mat: "livery", w: 0.126, y: -0.06, h: 0.035, z: 0.74, bevel: 0.006 }),
    disc(P(0.08, -0.18, 0.76), { mat: "glow-green", r: 0.018, h: 0.008, anim: "light" }),
    // Lower and upper mast sections + collar.
    post(0, 0, 0.05, 1.35, 0.048, "paint-grey"),
    disc(P(0, 0, 1.35), { mat: "steel", r: 0.06, h: 0.028, bevel: 0.008 }),
    post(0, 0, 1.35, CAMERA_HEAD_Z - 0.08, 0.036, "steel"),
    // Pan-tilt motor collar at top of pole + small radio whip antenna.
    disc(P(0, 0, CAMERA_HEAD_Z - 0.08), { mat: "gunmetal", r: 0.07, h: 0.045, bevel: 0.01 }),
    post(-0.04, 0.05, CAMERA_HEAD_Z - 0.04, CAMERA_HEAD_Z + 0.32, 0.009, "black"),
  ],
};

/** Rotating surveillance camera head drawn on top of the pole at `CAMERA_HEAD_Z`, facing +x. */
export const CAMERA_HEAD_MODEL: ModelDef = {
  id: "camera-head",
  vehicle: true,
  parts: [
    // Yoke cradle.
    box(-0.06, 0.06, { mat: "gunmetal", w: 0.085, h: 0.04, z: -0.02, bevel: 0.01 }),
    // Sleek weatherproof camera body + team stripe.
    box(-0.14, 0.16, { mat: "ceramic", w: 0.075, h: 0.065, z: 0.05, bevel: 0.02 }),
    box(-0.1, 0.12, { mat: "livery", w: 0.08, h: 0.018, z: 0.055, bevel: 0.005 }),
    // Sun visor hood overhanging lens.
    box(-0.04, 0.22, { mat: "paint-black", w: 0.082, h: 0.012, z: 0.118, bevel: 0.006 }),
    // Coated optics lens barrel and dark glass front.
    tube(0.14, 0.21, { mat: "black", r: 0.046, z: 0.045, solid: true }),
    disc(P(0.212, 0, 0.045), { mat: "glass", r: 0.038, h: 0.008, turn: { pitch: Math.PI / 2 } }),
    // Top status LED dome (lit by `anim[1]`).
    ball(P(0.02, 0, 0.14), { mat: "glow-green", r: 0.024, anim: "light" }),
  ],
};

export const CAMERA_WRECK: ModelDef = {
  id: "camera-wreck",
  vehicle: true,
  parts: [
    disc(P(0, 0, 0.03), { mat: "gunmetal", r: 0.25, h: 0.03 }),
    rod(P(0, 0, 0.04), P(0.18, 0.1, 0.52), 0.046, "paint-grey"),
    rod(P(0.24, 0.12, 0.04), P(1.24, 0.44, 0.04), 0.04, "steel"),
    turned(P(1.32, 0.46, 0.08), 0.15, 0.075, 0.065, "ceramic", { yaw: 0.8, roll: 0.5 }, { bevel: 0.015 }),
    turned(P(-0.24, 0.22, 0.07), 0.13, 0.11, 0.07, "paint-grey", { yaw: -0.4, pitch: 0.3 }),
  ],
};

// ------------------------------------------------------------------ Listening Post

const TRIPOD_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] as const;

function tripodLegs(): PartDef[] {
  const parts: PartDef[] = [];
  for (const a of TRIPOD_ANGLES) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    parts.push(
      rod(P(c * 0.36, s * 0.36, 0.03), P(c * 0.06, s * 0.06, 0.86), 0.022, "gunmetal"),
      disc(P(c * 0.36, s * 0.36, 0.015), { mat: "rubber", r: 0.048, h: 0.015 }),
      rod(P(c * 0.24, s * 0.24, 0.36), P(0, 0, 0.46), 0.014, "steel"),
    );
  }
  return parts;
}

export const LISTENING_MODEL: ModelDef = {
  id: "listening-post",
  vehicle: true,
  parts: [
    // Heavy splayed acoustic tripod legs & central brace.
    ...tripodLegs(),
    // Slung acoustic processor unit under the hub with livery plate & signal bar.
    box(-0.14, 0.14, { mat: "graphite", w: 0.13, h: 0.11, z: 0.56, bevel: 0.018 }),
    box(-0.146, 0.146, { mat: "livery", w: 0.135, h: 0.032, z: 0.62, bevel: 0.006 }),
    box(0.04, 0.13, { mat: "glow-green", w: 0.08, h: 0.012, z: 0.675, anim: "light" }),
    // Hub collar & riser shaft.
    disc(P(0, 0, 0.88), { mat: "gunmetal", r: 0.1, h: 0.045, bevel: 0.012 }),
    post(0, 0, 0.9, 1.14, 0.04, "steel"),
    // Parabolic acoustic dish (stepped concave bowls + outer rim ring, tilted upward to catch ambient waves).
    disc(P(0, 0, 1.16), { mat: "paint-grey", r: 0.14, h: 0.035, bevel: 0.01 }),
    disc(P(0.02, 0, 1.24), { mat: "galvanised", r: 0.28, h: 0.026, bevel: 0.01, turn: { pitch: -0.22 } }),
    ring(P(0.04, 0, 1.3), { mat: "paint-grey", r: 0.33, tube: 0.028, turn: { pitch: -0.22 } }),
    ring(P(0.04, 0, 1.31), { mat: "livery", r: 0.34, tube: 0.012, turn: { pitch: -0.22 } }),
    // Three spider struts supporting the central brass acoustic microphone feed horn.
    ...TRIPOD_ANGLES.map((a) => rod(P(0.04 + Math.cos(a) * 0.3, Math.sin(a) * 0.3, 1.3), P(0.08, 0, 1.54), 0.01, "steel")),
    tube(0.02, 0.12, { mat: "brass", r: 0.036, r1: 0.052, z: 1.54, solid: true, turn: { pitch: -0.22 } }),
    ball(P(0.08, 0, 1.56), { mat: "glow-green", r: 0.022, anim: "light" }),
  ],
};

export const LISTENING_WRECK: ModelDef = {
  id: "listening-wreck",
  vehicle: true,
  parts: [
    rod(P(-0.42, -0.2, 0.03), P(0.32, 0.14, 0.05), 0.022, "gunmetal"),
    rod(P(-0.18, 0.42, 0.03), P(0.45, -0.22, 0.04), 0.022, "gunmetal"),
    rod(P(0.12, -0.38, 0.03), P(-0.34, 0.26, 0.06), 0.022, "gunmetal"),
    turned(P(-0.14, 0.16, 0.1), 0.14, 0.12, 0.09, "graphite", { yaw: 0.5, roll: 0.4 }),
    disc(P(0.22, -0.08, 0.12), { mat: "galvanised", r: 0.3, h: 0.025, turn: { pitch: 0.55, roll: 0.35 } }),
    ring(P(0.24, -0.06, 0.14), { mat: "paint-grey", r: 0.32, tube: 0.024, turn: { pitch: 0.55, roll: 0.35 } }),
    turned(P(0.42, 0.22, 0.05), 0.06, 0.04, 0.04, "brass", { yaw: 1.2 }),
  ],
};

// ------------------------------------------------------------------ Decoy Projector

const FIN_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] as const;

export const DECOY_MODEL: ModelDef = {
  id: "decoy-projector",
  vehicle: true,
  parts: [
    // Four sturdy feet & rubber pads.
    ...CORNERS.flatMap(([sx, sy]) => [
      rod(P(sx * 0.28, sy * 0.28, 0.03), P(sx * 0.18, sy * 0.18, 0.2), 0.024, "gunmetal"),
      disc(P(sx * 0.28, sy * 0.28, 0.015), { mat: "rubber", r: 0.048, h: 0.015 }),
    ]),
    // Rugged acoustic base housing with livery trim.
    box(-0.26, 0.26, { mat: "graphite", w: 0.26, h: 0.18, z: 0.34, bevel: 0.04 }),
    box(-0.27, 0.27, { mat: "livery", w: 0.27, h: 0.036, z: 0.4, bevel: 0.01 }),
    // Louvered speaker grilles on all four faces (projecting footsteps & gunfire).
    box(-0.16, 0.16, { mat: "paint-black", w: 0.012, y: 0.264, h: 0.1, z: 0.32, detail: "ribs", n: 6 }),
    box(-0.16, 0.16, { mat: "paint-black", w: 0.012, y: -0.264, h: 0.1, z: 0.32, detail: "ribs", n: 6 }),
    box(0.256, 0.268, { mat: "paint-black", w: 0.16, h: 0.1, z: 0.32, detail: "ribs", n: 6 }),
    box(-0.268, -0.256, { mat: "paint-black", w: 0.16, h: 0.1, z: 0.32, detail: "ribs", n: 6 }),
    // Raised cylindrical holo-emitter turret and glowing cyan lens core.
    disc(P(0, 0, 0.58), { mat: "gunmetal", r: 0.2, h: 0.08, bevel: 0.018 }),
    ring(P(0, 0, 0.68), { mat: "steel", r: 0.165, tube: 0.024 }),
    disc(P(0, 0, 0.69), { mat: "glass", r: 0.14, h: 0.018 }),
    ball(P(0, 0, 0.72), { mat: "glow-portal-blue", r: 0.085, rz: 0.04, anim: "light" }),
    // Three angled holo-focusing fins around the emitter dish.
    ...FIN_ANGLES.map((a) =>
      rod(P(Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.62), P(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.96), 0.02, "steel"),
    ),
    ring(P(0, 0, 0.94), { mat: "glow-portal-blue", r: 0.13, tube: 0.014, anim: "light" }),
  ],
};

export const DECOY_WRECK: ModelDef = {
  id: "decoy-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.04, 0.05, 0.16), 0.25, 0.24, 0.14, "graphite", { yaw: 0.35, roll: 0.42 }, { bevel: 0.03 }),
    disc(P(0.26, -0.14, 0.07), { mat: "gunmetal", r: 0.18, h: 0.05, turn: { pitch: 0.4 } }),
    ring(P(0.32, 0.18, 0.04), { mat: "steel", r: 0.15, tube: 0.02, turn: { roll: 0.3 } }),
    rod(P(-0.32, -0.22, 0.03), P(0.14, -0.36, 0.04), 0.02, "steel"),
    rod(P(-0.24, 0.34, 0.03), P(0.18, 0.4, 0.04), 0.02, "gunmetal"),
  ],
};

export const INTEL_MODELS: readonly ModelDef[] = [
  GENERATOR_MODEL,
  GENERATOR_WRECK,
  CAMERA_MODEL,
  CAMERA_HEAD_MODEL,
  CAMERA_WRECK,
  LISTENING_MODEL,
  LISTENING_WRECK,
  DECOY_MODEL,
  DECOY_WRECK,
];
