/**
 * The Spotter Mortar's models (the model atlas, P7b; life size): a 60 mm tube on a turntable, fed by what its team
 * sees.
 *
 * - **What stands** (`MORTAR_BASE`): a round steel deck on four outriggers, their pads dug in — a cross from the
 *   camera's height, where the Sentry Turret stands on a tripod and the Flame Sentry on a sled —; the turntable's
 *   ring in its middle, a yellow tick at each quarter; behind it the ready rack — a rail bent half round the turntable, the shells standing in it nose up
 *   (drawn one by one: as many as the tube has left) —; at a back corner the link's mast with its scanner turning
 *   on top (`anim` spin) and a whip beside it, the control box at its foot with its side's band and its lamp; two
 *   sandbags over the other back outrigger. Written in the order it goes up.
 * - **What turns** (`MORTAR_CRADLE`, on the turntable, never pitched): the plate, the two cheeks the tube hangs
 *   between with its side's colour along their tops, the trunnions' caps, the elevating jack, the sight's box and
 *   lens.
 * - **What pitches** (`MORTAR_TUBE`: the mount's item model, at the arc its aim point calls for): the breech and its
 *   cap, the finned foot, the collar on the trunnions, the tube with a band of its side's colour, the flared
 *   attenuator and the dark bore — the tube slides down into its buffers with each shell (`anim` action) —, a buffer
 *   cylinder either side.
 * - **Its shell** (`MORTAR_ROUND`): a 60 mm bomb, x toward its fuze — in the rack and in flight.
 * - **Its wreck**: the deck sprung, the tube thrown across it, the cheeks apart, the mast down, shells spilled.
 *
 * Frames: the base's origin on the floor under the turntable, x along the building's facing, y right, z up (m);
 * the cradle's and the tube's on the trunnions (TUBE_Z up), the tube's x up the bore.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { DRAW_SCALE } from "../../rig/space";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** The trunnions' height (m over the floor): where the tube's origin is drawn. */
export const TUBE_Z = 0.5;
/** Where the tube's muzzle is (m up the bore from the trunnions), and how far it slides down with a shell (m). */
export const TUBE_MUZZLE = 0.95;
export const TUBE_KICK = 0.08;
/** The deck's top (m): the shells stand on it. */
const DECK_Z = 0.13;
/** The ready rack: its radius round the turntable (m), and the angles (rad, from the building's facing) its shells stand at. */
const RACK = { r: 0.4, from: (105 * Math.PI) / 180, to: (255 * Math.PI) / 180, count: 10 } as const;
/** Where the mast stands (the base's frame), and how tall (m). */
const MAST = { x: -0.43, y: -0.43, top: 1.2 } as const;
/** The deck's radius (m): a round plate, as a mortar's baseplate is. */
const DECK_R = 0.47;

/** Where each ready shell stands (the base's frame, m): the rack's spots, in the order they are taken — the last first. */
export const ROUND_SPOTS: readonly { x: number; y: number; z: number }[] = Array.from({ length: RACK.count }, (_, i) => {
  const a = RACK.from + ((RACK.to - RACK.from) * i) / (RACK.count - 1);
  return P(Math.cos(a) * RACK.r, Math.sin(a) * RACK.r, DECK_Z);
});

/** An outrigger from the deck's corner out to its pad at (x, y): the arm, the pad, its stake. */
function outrigger(sx: number, sy: number): PartDef[] {
  const x = sx * 0.5;
  const y = sy * 0.5;
  return [
    rod(P(sx * 0.3, sy * 0.3, 0.085), P(x, y, 0.035), 0.028, "paint-olive"),
    disc(P(x, y, 0.014), { mat: "gunmetal", r: 0.075, h: 0.014, bevel: 0.004 }),
    post(x, y, 0, 0.07, 0.012, "steel"),
  ];
}

export const MORTAR_BASE: ModelDef = {
  id: "spotter-mortar",
  vehicle: true,
  parts: [
    // The outriggers and the round deck on them: its rim, the dark plate the turntable runs on, a yellow tick at each quarter.
    ...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => outrigger(sx, sy))),
    disc(P(0, 0, 0.09), { mat: "paint-olive", r: DECK_R, h: 0.04, bevel: 0.02 }),
    disc(P(0, 0, DECK_Z + 0.004), { mat: "gunmetal", r: 0.3, h: 0.005, detail: "grid", n: 10 }),
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2;
      return turned(P(Math.cos(a) * 0.36, Math.sin(a) * 0.36, DECK_Z + 0.004), 0.05, 0.014, 0.004, "paint-yellow", { yaw: a }, { bevel: 0.002 });
    }),
    // The turntable's ring.
    ring(P(0, 0, DECK_Z + 0.022), { mat: "steel", r: 0.215, tube: 0.018 }),
    // The ready rack behind it: a rail half round, on its posts.
    ...[RACK.from - 0.12, (RACK.from + RACK.to) / 2, RACK.to + 0.12].map((a) => post(Math.cos(a) * (RACK.r + 0.055), Math.sin(a) * (RACK.r + 0.055), DECK_Z - 0.02, 0.27, 0.009, "steel")),
    ...Array.from({ length: 6 }, (_, i) => {
      const a0 = RACK.from - 0.12 + ((RACK.to - RACK.from + 0.24) * i) / 6;
      const a1 = RACK.from - 0.12 + ((RACK.to - RACK.from + 0.24) * (i + 1)) / 6;
      const r = RACK.r + 0.055;
      return rod(P(Math.cos(a0) * r, Math.sin(a0) * r, 0.27), P(Math.cos(a1) * r, Math.sin(a1) * r, 0.27), 0.009, "steel");
    }),
    // Two sandbags over the back right outrigger.
    ball(P(-0.45, 0.47, 0.085), { mat: "tan", r: 0.17, ry: 0.115, rz: 0.062, turn: { yaw: -0.7 } }),
    ball(P(-0.5, 0.42, 0.18), { mat: "sand", r: 0.16, ry: 0.11, rz: 0.058, turn: { yaw: -1.05 } }),
    // The control box at the mast's foot: its side's band, its lamp, the cable to the turntable.
    box(MAST.x - 0.1, MAST.x + 0.1, { mat: "paint-grey", w: 0.085, y: MAST.y + 0.03, h: 0.11, z: 0.2, bevel: 0.014 }),
    box(MAST.x - 0.103, MAST.x + 0.103, { mat: "livery", w: 0.088, y: MAST.y + 0.03, h: 0.026, z: 0.255, bevel: 0.006 }),
    disc(P(MAST.x + 0.055, MAST.y + 0.075, 0.316), { mat: "led-red", r: 0.016, h: 0.006, anim: "light" }),
    rod(P(MAST.x + 0.1, MAST.y + 0.08, 0.16), P(-0.17, -0.13, DECK_Z + 0.02), 0.012, "rubber"),
    // The link's mast, its whip, and the scanner turning on its top: a bar over its drum, a green eye on it.
    post(MAST.x, MAST.y, 0.3, MAST.top - 0.05, 0.024, "paint-olive"),
    disc(P(MAST.x, MAST.y, MAST.top - 0.035), { mat: "paint-cream", r: 0.05, h: 0.026, bevel: 0.012 }),
    rod(P(MAST.x - 0.06, MAST.y + 0.03, 0.31), P(MAST.x - 0.11, MAST.y + 0.05, 1.25), 0.006, "steel"),
    { ...box(-0.024, 0.024, { mat: "paint-black", w: 0.2, h: 0.02, bevel: 0.008, turn: { pitch: Math.PI / 2 }, anim: "spin" }), at: P(MAST.x, MAST.y, MAST.top + 0.02) },
    { ...box(-0.006, 0.006, { mat: "glow-green", w: 0.02, h: 0.008, turn: { pitch: Math.PI / 2 }, anim: "spin" }), at: P(MAST.x, MAST.y, MAST.top + 0.05) },
  ],
};

/** The cradle: what turns on the turntable and never pitches. Its origin on the trunnions. */
export const MORTAR_CRADLE: ModelDef = {
  id: "spotter-cradle",
  vehicle: true,
  parts: [
    // The plate it turns on.
    disc(P(0, 0, DECK_Z + 0.04 - TUBE_Z), { mat: "gunmetal", r: 0.2, h: 0.018, bevel: 0.006 }),
    // The two cheeks, its side's colour along their tops: a fork that points where the tube does; the trunnions' caps.
    ...[-1, 1].flatMap((side) => [
      box(-0.2, 0.2, { mat: "paint-olive", w: 0.016, y: side * 0.118, h: 0.17, z: -0.15, bevel: 0.01 }),
      box(-0.2, 0.2, { mat: "livery", w: 0.024, y: side * 0.118, h: 0.014, z: 0.03, bevel: 0.006 }),
      ball(P(0, side * 0.142, 0), { mat: "steel", r: 0.03 }),
    ]),
    // The elevating jack under the tube, the traversing motor at the back.
    rod(P(0.16, 0, -0.3), P(0.24, 0, -0.04), 0.02, "steel"),
    box(-0.26, -0.16, { mat: "paint-black", w: 0.085, h: 0.05, z: -0.25, bevel: 0.012 }),
    // The sight on the left cheek: its box and its lens, looking where the tube points.
    box(-0.05, 0.08, { mat: "paint-black", w: 0.034, y: -0.185, h: 0.04, z: 0.0, bevel: 0.008 }),
    tube(0.075, 0.098, { mat: "glass", r: 0.026, y: -0.185, z: 0.0, solid: true, bevel: 0.004 }),
  ],
};

/** The tube's anchors, in the mounts' units (client/mounts.ts): its muzzle up the bore. */
const ANCHORS: WeaponGeometry = { butt: -0.2 / DRAW_SCALE.xy, muzzle: TUBE_MUZZLE / DRAW_SCALE.xy, bore: 0, support: null, port: P(0, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: TUBE_KICK, kick: 0 };

/** What slides down into the buffers with a shell. */
const slides = { anim: "action", travel: TUBE_KICK } as const;

export const MORTAR_TUBE: ModelDef = {
  id: "spotter-tube",
  vehicle: true,
  anchors: ANCHORS,
  parts: [
    // The breech's ball and its cap; the cooling fins round the tube's foot.
    ball(P(-0.2, 0, 0), { mat: "gunmetal", r: 0.058, ...slides }),
    tube(-0.18, -0.1, { mat: "gunmetal", r: 0.056, r1: 0.05, solid: true, bevel: 0.006, ...slides }),
    tube(-0.1, 0.24, { mat: "steel", r: 0.064, solid: true, bevel: 0.003, detail: "ribs", n: 12, ...slides }),
    // The collar on the trunnions (the tube slides through it), a buffer cylinder either side.
    tube(-0.05, 0.06, { mat: "paint-black", r: 0.08, solid: true, bevel: 0.006 }),
    ...[-1, 1].map((side) => tube(-0.02, 0.38, { mat: "steel", r: 0.018, y: side * 0.09, solid: true, caps: "round" })),
    // The tube, its side's band, the attenuator flaring at its muzzle and the dark bore a shell drops into.
    tube(0.24, 0.86, { mat: "paint-olive", r: 0.05, r1: 0.047, solid: true, bevel: 0.004, ...slides }),
    tube(0.56, 0.7, { mat: "livery", r: 0.052, solid: true, bevel: 0.002, ...slides }),
    tube(0.86, TUBE_MUZZLE - 0.006, { mat: "paint-black", r: 0.055, r1: 0.074, solid: true, bevel: 0.004, ...slides }),
    tube(TUBE_MUZZLE - 0.008, TUBE_MUZZLE, { mat: "black", r: 0.073, solid: true, detail: "bore", param: 0.046, ...slides }),
  ],
};

/** A 60 mm shell, x toward its fuze: the finned boom, the body with its yellow band, the ogive, the brass fuze. */
export const MORTAR_ROUND: ModelDef = {
  id: "spotter-shell",
  parts: [
    tube(-0.17, -0.07, { mat: "gunmetal", r: 0.012, r1: 0.015, solid: true, bevel: 0.002 }),
    ...[0, 1].map((i) => box(-0.17, -0.11, { mat: "gunmetal", w: 0.002, h: 0.027, turn: { roll: Math.PI / 4 + (i * Math.PI) / 2 } })),
    tube(-0.07, 0.07, { mat: "paint-olive", r: 0.03, solid: true, bevel: 0.004 }),
    tube(0.0, 0.02, { mat: "paint-yellow", r: 0.0305, solid: true, bevel: 0.001 }),
    tube(0.07, 0.14, { mat: "paint-olive", r: 0.03, r1: 0.013, solid: true, bevel: 0.003 }),
    tube(0.14, 0.17, { mat: "brass", r: 0.013, r1: 0.006, solid: true, bevel: 0.002 }),
  ],
};

/** A spilled shell lying at (x, y), turned `yaw`. */
const spilled = (x: number, y: number, yaw: number): PartDef[] => [
  { ...tube(-0.07, 0.07, { mat: "paint-olive", r: 0.03, solid: true, bevel: 0.004, turn: { yaw } }), at: P(x, y, 0.03) },
  { ...tube(0.07, 0.15, { mat: "paint-olive", r: 0.03, r1: 0.01, solid: true, bevel: 0.003, turn: { yaw } }), at: P(x + Math.cos(yaw) * 0.11, y + Math.sin(yaw) * 0.11, 0.03) },
];

export const MORTAR_WRECK: ModelDef = {
  id: "spotter-mortar-wreck",
  vehicle: true,
  parts: [
    // The deck sprung and tilted, two outriggers torn off it.
    disc(P(0.04, -0.03, 0.09), { mat: "paint-olive", r: DECK_R, h: 0.04, bevel: 0.02, turn: { roll: 0.13, yaw: 0.22 } }),
    rod(P(0.34, 0.32, 0.09), P(0.62, 0.52, 0.03), 0.028, "paint-olive"),
    rod(P(-0.52, -0.5, 0.03), P(-0.78, -0.42, 0.03), 0.028, "paint-olive"),
    disc(P(0.64, 0.54, 0.014), { mat: "gunmetal", r: 0.075, h: 0.014, bevel: 0.004 }),
    // The turntable's plate thrown off, the cheeks apart.
    disc(P(-0.2, 0.3, 0.2), { mat: "gunmetal", r: 0.2, h: 0.018, bevel: 0.006, turn: { roll: 0.5, yaw: 0.6 } }),
    turned(P(0.22, -0.3, 0.1), 0.2, 0.016, 0.17, "paint-olive", { yaw: 0.5, roll: 1.25 }, { bevel: 0.01 }),
    turned(P(-0.1, -0.56, 0.03), 0.2, 0.17, 0.016, "paint-olive", { yaw: -0.9 }, { bevel: 0.01 }),
    // The tube across the deck, its muzzle in the dirt.
    rod(P(-0.3, -0.12, 0.21), P(0.68, 0.16, 0.055), 0.05, "paint-olive"),
    rod(P(-0.5, -0.18, 0.24), P(-0.3, -0.12, 0.21), 0.064, "steel"),
    ball(P(-0.54, -0.19, 0.245), { mat: "gunmetal", r: 0.058 }),
    rod(P(0.68, 0.16, 0.055), P(0.76, 0.18, 0.045), 0.07, "paint-black"),
    // The mast down, its box thrown; the rack's rail bent.
    rod(P(-0.44, -0.4, 0.06), P(-1.1, 0.14, 0.03), 0.024, "paint-olive"),
    turned(P(-0.62, -0.62, 0.08), 0.09, 0.075, 0.08, "paint-grey", { yaw: 0.9, roll: 0.4 }, { bevel: 0.014 }),
    rod(P(-0.42, 0.1, 0.07), P(-0.2, 0.5, 0.2), 0.009, "steel"),
    rod(P(-0.2, 0.5, 0.2), P(0.1, 0.62, 0.03), 0.009, "steel"),
    // Shells spilled round it.
    ...spilled(-0.5, 0.34, 0.4),
    ...spilled(-0.3, 0.66, 2.2),
    ...spilled(0.42, 0.44, -1.1),
    ...spilled(0.3, -0.62, 1.7),
  ],
};

export const MORTAR_MODELS: readonly ModelDef[] = [MORTAR_BASE, MORTAR_CRADLE, MORTAR_TUBE, MORTAR_ROUND, MORTAR_WRECK];
