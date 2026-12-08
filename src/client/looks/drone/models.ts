/**
 * The drone's models (the model atlas, P7b; docs/tracks/drone.md), read from above first:
 *
 * - `quad`: the quadcopter — a dark grey shell and black canopy with the olive battery strapped on top, a white GPS
 *   puck on its mast and two antennas raked back; four carbon arms out to the motors (gunmetal bells, red caps); over
 *   each, its rotor turning faster than the eye — a faint dark disc, the tip path a shade deeper, the blades ghosted
 *   over it (anim "spin": they strobe round slowly, as a camera sees them); the nav lights at the arm tips, red on the
 *   left and green on the right, and the white strobe at the tail (anim "light": it blinks); the camera gimbal under
 *   the nose with its glass eye; the grenade clamp's servo and jaws under the belly (the grenades are `drone-grenade`,
 *   drawn in its two jaws while it holds any). Its frame: the origin at the arms' plane, x forward (the nose), y right.
 * - `drone-grenade`: an HE grenade as a drone drops it — the olive egg, its fuze and spoon, and the printed tail fin
 *   that keeps it nose down.
 * - `drone-kit`: the quad folded for carrying (arms swung back along its sides, props folded along them), held in the
 *   right hand as a grenade is.
 * - `drone-controller`: the pilot's handheld ground station — a rugged black body, its lit screen, two sticks, the
 *   grips and two antennas folded up — held in both hands.
 * - `drone-table`: a station's field table — the olive top on steel legs, the charging pad with its landing mark, the
 *   laptop open on it, a spare battery, the antenna mast. Its frame: the floor under the station's centre, x along
 *   its facing (its operator stands behind it, at −x), y right.
 */
import { escortModels } from "./escorts";
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** The motors' offset from the centre along x and y (m): a 50 cm diagonal. */
import { DRONE_ARM as ARM, DRONE_ROTOR_R as ROTOR_R } from "../../../render/render-constants";
export { ARM, ROTOR_R };
/** The rotors: their plane over the arms, their radius. */
export const ROTOR_Z = 0.037;
/** Where the grenades hang in the clamp (the quad's frame): either side of the belly. */
export const CLAMP = { x: -0.015, y: 0.058, z: -0.045 } as const;
/** The nav lights and the strobe (the quad's frame): the effects' glows sit on them. */
export const NAV = {
  front: 1.13,
  z: -0.012,
  strobe: { x: -0.112, y: 0, z: 0.018 },
} as const;

const HALF_PI = Math.PI / 2;

/** The four motors, front left, front right, rear left, rear right (y < 0: left). */
export const MOTORS: readonly (readonly [number, number])[] = [
  [ARM, -ARM],
  [ARM, ARM],
  [-ARM, -ARM],
  [-ARM, ARM],
];

/** A tube from (x0, y0, z0) to (x1, y1, z1): turned to span them. */
function span(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, mat: string, r1 = r): PartDef {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz);
  const yaw = Math.atan2(dy, dx);
  const pitch = Math.atan2(dz, Math.hypot(dx, dy));
  return { ...tube(-len / 2, len / 2, { mat, r, r1, solid: true, bevel: Math.min(0.004, r * 0.5), turn: { yaw, pitch } }), at: P((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) };
}

/** An arm from the body's corner out to motor (x, y): carbon, thinning a little. */
const arm = (x: number, y: number): PartDef => span(x * 0.22, y * 0.22, 0, x * 0.93, y * 0.93, 0, 0.0105, "graphite", 0.0085);

/** Motor (x, y): its mount under the arm's end, the bell, its red cap, the prop's hub. */
function motor(x: number, y: number): PartDef[] {
  return [
    disc(P(x, y, -0.008), { mat: "black", r: 0.021, h: 0.008, bevel: 0.004 }),
    disc(P(x, y, 0.012), { mat: "gunmetal", r: 0.025, h: 0.013, bevel: 0.005 }),
    disc(P(x, y, 0.027), { mat: "paint-red", r: 0.011, h: 0.003, bevel: 0.002 }),
    disc(P(x, y, 0.033), { mat: "black", r: 0.0075, h: 0.004, bevel: 0.002 }),
  ];
}

/** Rotor (x, y): the blur disc, the tip path, the blades (a straight two-blade prop, spun by anim "spin", from `phase`). */
function rotor(x: number, y: number, phase: number): PartDef[] {
  return [
    disc(P(x, y, ROTOR_Z), { mat: "rotor-blur", r: ROTOR_R }),
    ring(P(x, y, ROTOR_Z + 0.0005), { mat: "rotor-blade", r: ROTOR_R - 0.006, tube: 0.006 }),
    // The blade's thin side (its own x) stands up, so the spin turns it round in the rotor's plane.
    { ...box(-0.0016, 0.0016, { mat: "rotor-blade", w: ROTOR_R - 0.004, h: 0.0115, turn: { pitch: HALF_PI, roll: phase }, anim: "spin", bevel: 0.001 }), at: P(x, y, ROTOR_Z + 0.001) },
  ];
}

/** The nav lights at the arm tips, outboard of the motors (left red, right green), under the rotors; dark when off. */
function navLights(lit: boolean): PartDef[] {
  return MOTORS.map(([x, y]) => ball(P(x * NAV.front, y * NAV.front, NAV.z), { mat: y < 0 ? (lit ? "glow-red" : "hull-red") : lit ? "glow-green" : "paint-green", r: 0.0085 }));
}

/** The rotor as it stands stopped: a plain two-blade prop at `phase`. */
function prop(x: number, y: number, phase: number): PartDef {
  return { ...box(-0.0022, 0.0022, { mat: "polymer", w: ROTOR_R - 0.004, h: 0.0115, turn: { pitch: HALF_PI, roll: phase }, bevel: 0.0015 }), at: P(x, y, ROTOR_Z + 0.001) };
}

/** The airframe: its rotors spinning (their blur, the blades ghosted and strobing) or stopped (the props, still). */
function airframe(id: string, spinning: boolean): ModelDef {
  const phases = [0, 0.95, 1.75, 2.6];
  return {
    id,
    parts: [
      ...MOTORS.map(([x, y]) => arm(x, y)),
      // The landing skids under the belly, on their struts.
      ...[-1, 1].flatMap((side) => [
        span(-0.085, side * 0.05, -0.075, 0.085, side * 0.05, -0.075, 0.0055, "black"),
        span(-0.05, side * 0.045, -0.075, -0.04, side * 0.04, -0.03, 0.004, "black"),
        span(0.05, side * 0.045, -0.075, 0.04, side * 0.04, -0.03, 0.004, "black"),
      ]),
      // The belly: the clamp's servo and its two jaws, under the shell.
      box(-0.05, 0.02, { mat: "black", w: 0.022, h: 0.012, z: -0.04, round: 0.004, bevel: 0.003 }),
      box(-0.04, 0.01, { mat: "steel", w: 0.006, h: 0.01, y: -0.034, z: -0.046, bevel: 0.002 }),
      box(-0.04, 0.01, { mat: "steel", w: 0.006, h: 0.01, y: 0.034, z: -0.046, bevel: 0.002 }),
      // The shell, the canopy over it (vented), the battery strapped on top, its strap, its label and its cells' grid.
      box(-0.105, 0.118, { mat: "grey", w: 0.056, w1: 0.046, h: 0.026, z: -0.006, round: 0.02, bevel: 0.012 }),
      box(-0.088, 0.1, { mat: "paint-black", w: 0.042, w1: 0.033, h: 0.011, z: 0.027, round: 0.014, bevel: 0.007 }),
      box(0.058, 0.094, { mat: "black", w: 0.022, z: 0.0385, detail: "serrate", n: 5 }),
      box(-0.082, 0.046, { mat: "od-green", w: 0.031, h: 0.015, z: 0.052, round: 0.006, bevel: 0.004 }),
      box(-0.022, -0.006, { mat: "black", w: 0.0325, h: 0.016, z: 0.052, bevel: 0.002 }),
      box(-0.074, -0.034, { mat: "paint-yellow", w: 0.013, z: 0.0675 }),
      box(0.006, 0.038, { mat: "black", w: 0.018, z: 0.0675, detail: "grid", n: 4 }),
      // The GPS puck on its mast at the back, the radio's two antennas raked back and out.
      span(-0.094, 0, 0.03, -0.094, 0, 0.078, 0.004, "black"),
      disc(P(-0.094, 0, 0.082), { mat: "paint-white", r: 0.019, h: 0.006, bevel: 0.004 }),
      span(-0.1, -0.03, 0.01, -0.165, -0.06, -0.035, 0.0035, "black", 0.0025),
      span(-0.1, 0.03, 0.01, -0.165, 0.06, -0.035, 0.0035, "black", 0.0025),
      // The camera gimbal under the nose: its yoke, the camera, its glass eye looking ahead and down.
      box(0.1, 0.128, { mat: "black", w: 0.012, h: 0.012, z: -0.026, bevel: 0.003 }),
      ball(P(0.136, 0, -0.034), { mat: "black", r: 0.022, ry: 0.021, rz: 0.02 }),
      disc(P(0.152, 0, -0.042), { mat: "glass", r: 0.0115, h: 0.003, turn: { pitch: HALF_PI - 0.6 } }),
      ...MOTORS.flatMap(([x, y]) => motor(x, y)),
      ...navLights(spinning),
      // The strobe at the tail (anim "light": it blinks).
      { ...ball(P(NAV.strobe.x, NAV.strobe.y, NAV.strobe.z), { mat: "light", r: 0.007 }), anim: "light" },
      ...(spinning ? MOTORS.flatMap(([x, y], i) => rotor(x, y, phases[i]!)) : MOTORS.map(([x, y], i) => prop(x, y, phases[i]!))),
    ],
  };
}

export const QUAD_MODEL = airframe("quad", true);
/** The airframe with its rotors stopped: on a station's pad, lying where it landed, a wreck. */
export const QUAD_STILL_MODEL = airframe("quad-still", false);

/** The grenade in the clamp (its frame: its middle, x nose forward along the drone): the egg, its fuze, the tail fin. */
export const DRONE_GRENADE_MODEL: ModelDef = {
  id: "drone-grenade",
  parts: [
    // The printed tail fin behind it: two vanes crossed.
    box(-0.068, -0.03, { mat: "sand", w: 0.022, w1: 0.012, h: 0.002, bevel: 0.001 }),
    box(-0.068, -0.03, { mat: "sand", w: 0.002, h: 0.022, h1: 0.012, bevel: 0.001 }),
    ball(P(0, 0, 0), { mat: "paint-olive", r: 0.034, ry: 0.026, rz: 0.026 }),
    tube(0.026, 0.046, { mat: "steel", r: 0.0085, solid: true, bevel: 0.002 }),
    box(-0.02, 0.04, { mat: "steel", w: 0.005, h: 0.002, z: 0.026, turn: { pitch: -0.2 } }),
  ],
};

/** A thing held in the right hand (no support, no muzzle): its grip at the hand, `back` to `front` along x. */
function handGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 };
}

/** The quad folded for carrying: its arms swung back along its sides, the props folded along them. */
export const DRONE_KIT_MODEL: ModelDef = {
  id: "drone-kit",
  anchors: handGeometry(-0.1, 0.14, 0.05),
  rest: { roll: 0 },
  parts: [
    // Arms folded along the sides (front ones back, rear ones forward), the motors at their ends.
    ...[-1, 1].flatMap((side) => [
      span(0.1, side * 0.05, 0, -0.06, side * 0.066, 0, 0.0095, "graphite"),
      span(-0.09, side * 0.05, -0.012, 0.07, side * 0.07, -0.012, 0.0095, "graphite"),
      disc(P(-0.065, side * 0.068, 0.006), { mat: "gunmetal", r: 0.02, h: 0.01, bevel: 0.004 }),
      disc(P(0.075, side * 0.072, -0.004), { mat: "gunmetal", r: 0.02, h: 0.01, bevel: 0.004 }),
      box(-0.12, 0.02, { mat: "polymer", w: 0.008, h: 0.002, y: side * 0.082, z: 0.018 }),
    ]),
    box(-0.105, 0.118, { mat: "grey", w: 0.05, w1: 0.042, h: 0.026, z: -0.006, round: 0.018, bevel: 0.01 }),
    box(-0.088, 0.1, { mat: "paint-black", w: 0.038, w1: 0.03, h: 0.011, z: 0.027, round: 0.012, bevel: 0.006 }),
    box(-0.082, 0.046, { mat: "od-green", w: 0.028, h: 0.015, z: 0.052, round: 0.006, bevel: 0.004 }),
    box(-0.074, -0.034, { mat: "paint-yellow", w: 0.012, z: 0.0675 }),
    ball(P(0.13, 0, -0.03), { mat: "black", r: 0.02 }),
  ],
};

/** The pilot's handheld ground station (its frame: between the grips, x away from the pilot, z up). */
export const DRONE_CONTROLLER_MODEL: ModelDef = {
  id: "drone-controller",
  parts: [
    // The grips either side, the body between them.
    tube(-0.06, 0.03, { mat: "rubber", r: 0.02, solid: true, y: -0.115, z: -0.004, bevel: 0.006 }),
    tube(-0.06, 0.03, { mat: "rubber", r: 0.02, solid: true, y: 0.115, z: -0.004, bevel: 0.006 }),
    box(-0.055, 0.065, { mat: "paint-black", w: 0.118, h: 0.016, round: 0.018, bevel: 0.007 }),
    // The screen, lit; its sunshade's lip.
    box(-0.03, 0.055, { mat: "screen", w: 0.07, z: 0.0165 }),
    box(0.056, 0.064, { mat: "black", w: 0.074, h: 0.012, z: 0.02, bevel: 0.002 }),
    // The two sticks and their gimbals, the buttons.
    disc(P(-0.028, -0.09, 0.019), { mat: "grey", r: 0.012, h: 0.003 }),
    disc(P(-0.028, 0.09, 0.019), { mat: "grey", r: 0.012, h: 0.003 }),
    disc(P(-0.028, -0.09, 0.028), { mat: "black", r: 0.006, h: 0.009 }),
    disc(P(-0.028, 0.09, 0.028), { mat: "black", r: 0.006, h: 0.009 }),
    ball(P(0.03, -0.092, 0.018), { mat: "paint-red", r: 0.005 }),
    ball(P(0.03, 0.092, 0.018), { mat: "glow-green", r: 0.004 }),
    // The antennas folded up from its far corners.
    span(0.06, -0.1, 0.01, 0.1, -0.13, 0.09, 0.006, "black", 0.0045),
    span(0.06, 0.1, 0.01, 0.1, 0.13, 0.09, 0.006, "black", 0.0045),
  ],
};

/** A leg of the table from the floor to its top at (x, y). */
const leg = (x: number, y: number): PartDef => span(x, y, 0.005, x, y, 0.745, 0.016, "steel");

export const DRONE_TABLE_MODEL: ModelDef = {
  id: "drone-table",
  parts: [
    leg(0.27, -0.5),
    leg(0.27, 0.5),
    leg(-0.27, -0.5),
    leg(-0.27, 0.5),
    span(0.27, -0.5, 0.18, 0.27, 0.5, 0.18, 0.011, "steel"),
    span(-0.27, -0.5, 0.18, -0.27, 0.5, 0.18, 0.011, "steel"),
    // The top: olive, a steel rim.
    box(-0.32, 0.32, { mat: "paint-olive", w: 0.56, h: 0.016, z: 0.758, round: 0.02, bevel: 0.006 }),
    box(-0.325, 0.325, { mat: "steel", w: 0.565, h: 0.005, z: 0.742, round: 0.02, bevel: 0.002 }),
    // The charging pad on the right, its landing mark and the charge light (anim "light": it pulses).
    box(-0.05, 0.29, { mat: "rubber", w: 0.17, h: 0.004, y: 0.18, z: 0.778, round: 0.02, bevel: 0.003 }),
    box(0.04, 0.2, { mat: "paint-yellow", w: 0.012, y: 0.12, z: 0.7825 }),
    box(0.04, 0.2, { mat: "paint-yellow", w: 0.012, y: 0.24, z: 0.7825 }),
    box(0.113, 0.127, { mat: "paint-yellow", w: 0.06, y: 0.18, z: 0.7826 }),
    { ...ball(P(-0.035, 0.33, 0.785), { mat: "glow-amber", r: 0.008 }), anim: "light" },
    // A cable from the pad to the laptop.
    span(-0.05, 0.08, 0.77, -0.08, -0.12, 0.77, 0.005, "black"),
    // The laptop, open: its base and keys, the lid standing at its far edge, its screen toward the operator.
    box(-0.13, 0.07, { mat: "paint-black", w: 0.14, h: 0.011, y: -0.27, z: 0.777, round: 0.01, bevel: 0.004 }),
    box(-0.1, 0.02, { mat: "grey", w: 0.115, y: -0.27, z: 0.7885, detail: "grid", n: 9 }),
    { ...box(-0.006, 0.006, { mat: "paint-black", w: 0.14, h: 0.1, y: -0.27, z: 0.86, round: 0.008, bevel: 0.004, turn: { pitch: 0.32 } }), at: P(0.085, -0.27, 0.86) },
    { ...box(-0.001, 0.001, { mat: "screen", w: 0.125, h: 0.088, turn: { pitch: 0.32 } }), at: P(0.077, -0.27, 0.863) },
    // A spare battery, and the antenna mast at the far corner with its panel.
    box(-0.26, -0.13, { mat: "od-green", w: 0.045, h: 0.022, y: 0.4, z: 0.79, round: 0.006, bevel: 0.004 }),
    box(-0.24, -0.15, { mat: "paint-yellow", w: 0.02, y: 0.4, z: 0.8125 }),
    span(0.25, -0.48, 0.77, 0.25, -0.48, 1.42, 0.012, "black"),
    { ...box(-0.012, 0.012, { mat: "paint-grey", w: 0.07, h: 0.1, turn: { yaw: 0.4 } }), at: P(0.25, -0.48, 1.46) },
  ],
};

export const DRONE_MODELS: readonly ModelDef[] = [QUAD_MODEL, QUAD_STILL_MODEL, DRONE_GRENADE_MODEL, DRONE_KIT_MODEL, DRONE_CONTROLLER_MODEL, DRONE_TABLE_MODEL, ...escortModels()];
