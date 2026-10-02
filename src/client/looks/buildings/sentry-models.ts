/**
 * The Sentry Turret's models (the model atlas, P7b; life size): a belt-fed gun on a field tripod.
 *
 * - **What stands** (`SENTRY_BASE`): three legs splayed from a hub to their pads — two braced forward against the
 *   recoil, one back under two sandbags —, the spreader rods between them, the column up to the turntable; on the
 *   column's back the control box with its side's band round it, its status lamp and its whip aerial; a spare
 *   ammunition can by the front leg. Written in the order it goes up.
 * - **What turns** (`sentryHead`: one barrel or two): the plate and yoke it turns on, the receiver with its feed
 *   cover and the battery at its back, the perforated barrel jacket, the barrel and its slotted flash hider (they
 *   slide back with each round: `anim` action), the gun shield — two plates swept back either side of the barrel, a
 *   stripe of its side's colour along their tops: it reads as a chevron from the camera's height, pointing where
 *   the gun points —, the sensor pod with its lens and the laser's emitter beside it, the ammunition can on its
 *   left with the belt climbing into the feed tray, the chute its brass leaves by on its right.
 * - **What a wrench adds**: the thermal optic (a cooled housing with a wide green lens, over the can) and the
 *   spotlight (a finned drum with its lens, lit by the draw's light: `anim`), both over the shield's top.
 * - **Its wreck**: the tripod sprung flat, the column down, the gun on its side with its barrel in the air, the
 *   shield's plates and the control box where they were thrown, the can spilled, brass everywhere.
 *
 * Frames: the base's origin on the floor under the column, x along the building's facing, y right, z up (m); the
 * head's on the turntable (HEAD_Z up), x along the barrel — its bore BORE over that: the sim's muzzle height.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { DRAW_SCALE } from "../../rig/space";
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The turntable's top (m over the floor): where the head's origin is drawn; and the bore over it. */
export const HEAD_Z = 0.9;
export const BORE = 0.22;
/** How far the barrel slides back with a round (m), and where its muzzle is (m ahead of the pivot). */
export const KICK = 0.045;
export const MUZZLE = 0.68;

/** Where the legs meet the column (m up), and their feet: two forward, one back. */
const HUB_Z = 0.52;
const FEET: readonly (readonly [number, number])[] = [
  [0.38, -0.35],
  [0.38, 0.35],
  [-0.41, 0],
];

/** An ammunition can lying at `at`, turned `yaw`: its body, its lid's rim, the latch. */
function can(x: number, y: number, z: number, yaw: number): PartDef[] {
  return [
    turned(P(x, y, z), 0.13, 0.055, 0.09, "paint-olive", { yaw }, { bevel: 0.01 }),
    turned(P(x, y, z + 0.095), 0.135, 0.06, 0.01, "paint-olive", { yaw }, { bevel: 0.005 }),
    turned(P(x, y, z + 0.108), 0.03, 0.018, 0.006, "black", { yaw }, { bevel: 0.003 }),
  ];
}

export const SENTRY_BASE: ModelDef = {
  id: "sentry-turret",
  vehicle: true,
  parts: [
    // The pads, staked down, and the legs up to the hub.
    ...FEET.flatMap(([x, y]) => [disc(P(x, y, 0.012), { mat: "gunmetal", r: 0.065, h: 0.012, bevel: 0.004 }), post(x, y, 0, 0.075, 0.011, "steel")]),
    ...FEET.map(([x, y]) => rod(P(x * 0.12, y * 0.12, HUB_Z - 0.02), P(x, y, 0.03), 0.024, "paint-olive")),
    // The spreader between them.
    rod(P(0.2, -0.185, 0.26), P(0.2, 0.185, 0.26), 0.011, "steel"),
    rod(P(0.2, -0.185, 0.26), P(-0.215, 0, 0.26), 0.011, "steel"),
    rod(P(0.2, 0.185, 0.26), P(-0.215, 0, 0.26), 0.011, "steel"),
    // Two sandbags over the back leg's foot.
    ball(P(-0.37, 0.02, 0.07), { mat: "tan", r: 0.17, ry: 0.115, rz: 0.062, turn: { yaw: 0.25 } }),
    ball(P(-0.34, -0.03, 0.165), { mat: "sand", r: 0.16, ry: 0.11, rz: 0.058, turn: { yaw: -0.5 } }),
    // The hub and the column.
    disc(P(0, 0, HUB_Z), { mat: "gunmetal", r: 0.088, h: 0.045, bevel: 0.008 }),
    post(0, 0, 0.3, HEAD_Z - 0.05, 0.05, "paint-olive"),
    // A spare can by the front leg.
    ...can(0.19, -0.37, 0.095, 0.5),
    // The control box on the column's back: its side's band, its lamp, its aerial, the cable up to the turntable.
    box(-0.215, -0.065, { mat: "paint-grey", w: 0.088, h: 0.1, z: 0.68, bevel: 0.012 }),
    box(-0.218, -0.062, { mat: "livery", w: 0.091, h: 0.022, z: 0.72, bevel: 0.006 }),
    box(-0.2, -0.08, { mat: "paint-black", w: 0.06, h: 0.005, z: 0.784, detail: "ribs", n: 5 }),
    disc(P(-0.105, 0.055, 0.79), { mat: "led-red", r: 0.014, h: 0.006, anim: "light" }),
    rod(P(-0.185, -0.06, 0.78), P(-0.235, -0.085, 1.3), 0.006, "steel"),
    ball(P(-0.236, -0.086, 1.31), { mat: "paint-black", r: 0.013 }),
    rod(P(-0.1, 0.03, 0.77), P(-0.03, 0.055, HEAD_Z - 0.03), 0.011, "rubber"),
    // The turntable.
    disc(P(0, 0, HEAD_Z - 0.035), { mat: "steel", r: 0.085, h: 0.012, bevel: 0.004 }),
    disc(P(0, 0, HEAD_Z - 0.014), { mat: "gunmetal", r: 0.122, h: 0.014, bevel: 0.006 }),
  ],
};

/** The head's anchors, in the mounts' units (client/mounts.ts draws a mount's points × the soldiers' draw scale): its muzzle on the bore. */
const ANCHORS: WeaponGeometry = { butt: -0.4 / DRAW_SCALE.xy, muzzle: MUZZLE / DRAW_SCALE.xy, bore: 0, support: null, port: P(0, 0.09, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: KICK, kick: 0 };

/** One barrel at `y`: its perforated jacket, the barrel and its flash hider (they slide back with a round). */
function barrel(y: number): PartDef[] {
  return [
    tube(0.2, 0.46, { mat: "parkerized", r: 0.043, y, z: BORE, solid: true, bevel: 0.005, detail: "holes", n: 8 }),
    tube(0.3, 0.62, { mat: "gunmetal", r: 0.021, y, z: BORE, solid: true, bevel: 0.003, anim: "action", travel: KICK }),
    tube(0.6, MUZZLE - 0.008, { mat: "black", r: 0.031, r1: 0.037, y, z: BORE, solid: true, bevel: 0.003, detail: "slots", n: 4, anim: "action", travel: KICK }),
    tube(MUZZLE - 0.01, MUZZLE, { mat: "black", r: 0.036, y, z: BORE, solid: true, detail: "bore", param: 0.014, anim: "action", travel: KICK }),
  ];
}

/** The head with a barrel at each of `barrels` (their y): the Sentry Turret's gun, and its twin. */
function sentryHead(id: string, barrels: readonly number[]): ModelDef {
  const wide = barrels.length > 1 ? 0.04 : 0;
  const canY = -(0.165 + wide);
  const top = BORE + 0.062;
  return {
    id,
    vehicle: true,
    anchors: ANCHORS,
    parts: [
      // The plate it turns on and the yoke's cheeks, their trunnions.
      disc(P(0, 0, 0.018), { mat: "gunmetal", r: 0.105, h: 0.018, bevel: 0.006 }),
      ...[-1, 1].map((side) => box(-0.07, 0.09, { mat: "paint-olive", w: 0.016, y: side * (0.108 + wide), h: 0.09, z: 0.125, bevel: 0.006 })),
      ...[-1, 1].map((side) => ball(P(0.01, side * (0.128 + wide), 0.2), { mat: "steel", r: 0.022 })),
      // The receiver, the battery at its back.
      box(-0.3, 0.2, { mat: "parkerized", w: 0.078 + wide, h: 0.062, z: BORE, bevel: 0.01 }),
      box(-0.42, -0.3, { mat: "paint-black", w: 0.086 + wide, h: 0.055, z: BORE - 0.006, bevel: 0.012, detail: "ribs", n: 4 }),
      ...barrels.flatMap(barrel),
      // Its armoured cowl over the receiver's back, a band of its side's colour across it; the feed cover ahead of it.
      box(-0.3, 0.0, { mat: "paint-olive", w: 0.094 + wide, h: 0.014, z: top + 0.012, bevel: 0.008 }),
      box(-0.265, -0.2, { mat: "livery", w: 0.096 + wide, h: 0.005, z: top + 0.026, bevel: 0.003 }),
      box(0.0, 0.19, { mat: "gunmetal", w: 0.064 + wide, h: 0.012, z: top + 0.01, bevel: 0.006, detail: "serrate", n: 6 }),
      // The gun shield: two plates swept back either side of the barrel, its side's colour along their tops.
      ...[-1, 1].flatMap((side) => [
        turned(P(0.16, side * (0.235 + wide), BORE + 0.01), 0.016, 0.19, 0.16, "paint-olive", { yaw: side * 0.42 }, { bevel: 0.012 }),
        turned(P(0.16, side * (0.235 + wide), BORE + 0.178), 0.021, 0.19, 0.01, "livery", { yaw: side * 0.42 }, { bevel: 0.007 }),
      ]),
      // The sensor pod on the cowl: its housing, its lens, the laser's emitter beside it; the status lamp behind.
      box(-0.16, 0.06, { mat: "paint-black", w: 0.044, h: 0.03, z: top + 0.056, bevel: 0.008 }),
      tube(0.05, 0.085, { mat: "glass", r: 0.03, z: top + 0.056, solid: true, bevel: 0.004 }),
      tube(0.02, 0.1, { mat: "lens-laser", r: 0.01, y: 0.062, z: top + 0.045, solid: true }),
      disc(P(-0.2, 0, top + 0.03), { mat: "paint-black", r: 0.02, h: 0.008, bevel: 0.004 }),
      // The ammunition can on its left, the belt into the feed tray; the brass chute on its right.
      box(-0.25, 0.03, { mat: "paint-olive", w: 0.058, h: 0.09, y: canY, z: BORE - 0.03, bevel: 0.01 }),
      box(-0.245, 0.025, { mat: "paint-olive", w: 0.062, h: 0.01, y: canY, z: BORE + 0.066, bevel: 0.005 }),
      box(-0.12, -0.08, { mat: "black", w: 0.02, h: 0.006, y: canY, z: BORE + 0.08, bevel: 0.003 }),
      box(-0.06, 0.1, { mat: "brass", w: 0.036, h: 0.008, y: canY + 0.062, z: top + 0.012, bevel: 0.003, detail: "serrate", n: 10, turn: { roll: -0.25 } }),
      box(-0.16, -0.03, { mat: "gunmetal", w: 0.026, h: 0.03, y: 0.1 + wide, z: BORE - 0.02, bevel: 0.006 }),
    ],
  };
}

export const SENTRY_HEAD = sentryHead("sentry-head", [0]);
export const SENTRY_HEAD_TWIN = sentryHead("sentry-head-twin", [-0.042, 0.042]);

/** Where the modules sit over the shield (the head's frame): the optic on the left, the spotlight on the right. */
const OPTIC = { y: -0.17, z: BORE + 0.25 } as const;
export const SPOT_AT = P(0.17, 0.18, BORE + 0.27);

/** The thermal optic: its bracket, a cooled housing with its fins, the hood and the wide lens. */
export const SENTRY_OPTIC: ModelDef = {
  id: "sentry-optic",
  vehicle: true,
  parts: [
    rod(P(0, -0.11, BORE + 0.06), P(0, OPTIC.y, OPTIC.z - 0.045), 0.014, "gunmetal"),
    box(-0.13, 0.1, { mat: "graphite", w: 0.052, h: 0.045, y: OPTIC.y, z: OPTIC.z, bevel: 0.01 }),
    box(-0.12, 0.02, { mat: "black", w: 0.04, h: 0.01, y: OPTIC.y, z: OPTIC.z + 0.053, detail: "ribs", n: 7 }),
    tube(0.1, 0.15, { mat: "paint-black", r: 0.048, y: OPTIC.y, z: OPTIC.z, solid: true, bevel: 0.004 }),
    tube(0.14, 0.156, { mat: "lens-nv", r: 0.04, y: OPTIC.y, z: OPTIC.z, solid: true }),
  ],
};

/** The spotlight: its bracket, a finned drum, the bezel and the lens (lit by the draw's light). */
export const SENTRY_SPOT: ModelDef = {
  id: "sentry-spot",
  vehicle: true,
  parts: [
    rod(P(0, 0.11, BORE + 0.06), P(0.03, SPOT_AT.y, SPOT_AT.z - 0.06), 0.014, "gunmetal"),
    tube(-0.05, 0.135, { mat: "paint-black", r: 0.072, y: SPOT_AT.y, z: SPOT_AT.z, solid: true, bevel: 0.008, detail: "ribs", n: 5 }),
    tube(0.13, 0.158, { mat: "steel", r: 0.079, y: SPOT_AT.y, z: SPOT_AT.z, solid: true, bevel: 0.004 }),
    tube(0.154, SPOT_AT.x, { mat: "light", r: 0.066, y: SPOT_AT.y, z: SPOT_AT.z, solid: true, anim: "light" }),
  ],
};

/** A spent case lying at (x, y), turned `yaw`. */
const brass = (x: number, y: number, yaw: number): PartDef => ({ ...tube(-0.022, 0.022, { mat: "brass", r: 0.006, solid: true, turn: { yaw } }), at: P(x, y, 0.008) });

export const SENTRY_WRECK: ModelDef = {
  id: "sentry-turret-wreck",
  vehicle: true,
  parts: [
    // The legs sprung flat, their pads; the hub; the spreader bent among them.
    rod(P(0.06, -0.03, 0.035), P(0.56, -0.3, 0.03), 0.024, "paint-olive"),
    rod(P(0.03, 0.07, 0.035), P(0.36, 0.52, 0.03), 0.024, "paint-olive"),
    rod(P(-0.07, 0.01, 0.035), P(-0.6, 0.14, 0.03), 0.024, "paint-olive"),
    disc(P(0.58, -0.31, 0.012), { mat: "gunmetal", r: 0.065, h: 0.012 }),
    disc(P(0.37, 0.54, 0.012), { mat: "gunmetal", r: 0.065, h: 0.012 }),
    disc(P(0, 0.01, 0.045), { mat: "gunmetal", r: 0.088, h: 0.045, bevel: 0.008 }),
    rod(P(0.24, -0.1, 0.05), P(0.2, 0.3, 0.02), 0.011, "steel"),
    // The column down across the back leg, the turntable off it.
    rod(P(-0.06, -0.1, 0.06), P(-0.36, -0.46, 0.05), 0.05, "paint-olive"),
    disc(P(-0.5, -0.56, 0.05), { mat: "gunmetal", r: 0.122, h: 0.014, bevel: 0.006, turn: { pitch: 0.3, roll: 0.2 } }),
    // A burst sandbag.
    ball(P(-0.52, 0.2, 0.04), { mat: "tan", r: 0.2, ry: 0.14, rz: 0.035, turn: { yaw: 0.4 } }),
    // The gun on its side, its barrel in the air, its jacket split from it.
    turned(P(0.22, 0.16, 0.075), 0.25, 0.062, 0.068, "parkerized", { yaw: 0.75, roll: 1.25 }, { bevel: 0.01 }),
    rod(P(0.4, 0.33, 0.08), P(0.62, 0.56, 0.3), 0.017, "gunmetal"),
    rod(P(0.52, 0.06, 0.035), P(0.74, 0.02, 0.035), 0.034, "parkerized"),
    turned(P(0.02, 0.3, 0.05), 0.055, 0.078, 0.05, "paint-black", { yaw: 0.4, roll: 0.5 }, { bevel: 0.012 }),
    // The shield's plates, thrown.
    turned(P(-0.42, 0.52, 0.016), 0.165, 0.15, 0.012, "paint-olive", { yaw: 1.1 }, { bevel: 0.008 }),
    turned(P(0.62, -0.5, 0.05), 0.165, 0.15, 0.012, "paint-olive", { yaw: -0.5, roll: 0.3 }, { bevel: 0.008 }),
    // The control box burst open, its aerial bent; the can spilled.
    turned(P(-0.3, -0.14, 0.09), 0.075, 0.088, 0.1, "paint-grey", { yaw: 0.5, roll: 1.35 }, { bevel: 0.012 }),
    rod(P(-0.24, -0.2, 0.05), P(-0.02, -0.56, 0.03), 0.006, "steel"),
    turned(P(0.16, -0.46, 0.06), 0.13, 0.055, 0.06, "paint-olive", { yaw: -0.9, roll: 1.5 }, { bevel: 0.01 }),
    turned(P(0.36, -0.36, 0.012), 0.11, 0.03, 0.006, "brass", { yaw: -0.5 }, { detail: "serrate", n: 12 }),
    // Brass.
    ...(
      [
        [0.3, -0.6, 0.3],
        [0.44, -0.2, 1.2],
        [0.08, -0.3, 2.1],
        [0.5, 0.3, 0.7],
        [-0.14, 0.44, 1.7],
        [0.7, 0.24, 2.6],
        [-0.2, -0.38, 0.1],
        [0.26, 0.5, 1.0],
        [0.02, 0.62, 2.9],
        [0.46, -0.62, 1.9],
      ] as const
    ).map(([x, y, yaw]) => brass(x, y, yaw)),
  ],
};

export const SENTRY_MODELS: readonly ModelDef[] = [SENTRY_BASE, SENTRY_HEAD, SENTRY_HEAD_TWIN, SENTRY_OPTIC, SENTRY_SPOT, SENTRY_WRECK];
