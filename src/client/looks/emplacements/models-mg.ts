/**
 * The M2 nest's models (the model atlas, P7b), drawn at the soldiers' scale so the gunner's hands meet the grips
 * (client/rig/space.ts): the Browning M2 itself — turned with its mount — and the tripod it stands on, the ammunition
 * cans stacked by it and the brass that piles up under it — turned with the nest.
 *
 * The gun's frame: the origin at its pivot (the pintle's head under the receiver), x along the barrel, y right, z up.
 * From above it reads as an M2: the long parkerised receiver with its feed cover, the spade grips and the butterfly
 * trigger at the back, the perforated barrel support, the long barrel (it glows as it heats: anim "heat"), the slotted
 * flash hider, the olive ammunition can on its left and the brass belt climbing into the feed tray.
 */
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** The bore over the pivot (m). */
const Z = 0.03;

export const M2_MODEL: ModelDef = {
  id: "m2",
  anchors: {
    butt: -0.66,
    muzzle: 1.2,
    bore: Z,
    support: P(-0.6, -0.075, Z - 0.02),
    // Spent cases drop out under the receiver; the links go right.
    port: P(-0.18, 0.02, Z - 0.09),
    magWell: P(-0.12, -0.07, Z + 0.04),
    handle: P(-0.24, 0.075, Z),
    travel: 0.06,
    kick: 0.02,
  },
  rest: { roll: Math.PI / 2 },
  parts: [
    // The cradle and the pintle's head it turns on, under the receiver.
    disc(P(0, 0, -0.1), { mat: "gunmetal", r: 0.045, h: 0.03, bevel: 0.006 }),
    box(-0.24, 0.1, { mat: "parkerized", w: 0.045, h: 0.03, z: -0.07, bevel: 0.006 }),
    // The receiver: a long flat box, the feed cover over its front half, the back plate.
    box(-0.52, 0.1, { mat: "parkerized", w: 0.072, h: 0.075, z: Z - 0.015, bevel: 0.009 }),
    box(-0.36, 0.07, { mat: "parkerized", w: 0.066, h: 0.018, z: Z + 0.073, bevel: 0.007, detail: "serrate", n: 5 }),
    box(-0.56, -0.515, { mat: "gunmetal", w: 0.085, h: 0.062, z: Z - 0.012, bevel: 0.006 }),
    // Rivets down the receiver's sides.
    ...[-0.46, -0.32, -0.02].flatMap((x) => [-1, 1].map((side) => ball(P(x, side * 0.073, Z - 0.03), { mat: "steel", r: 0.007 }))),
    // The rear sight leaf and its base; the top cover's latch.
    box(-0.47, -0.43, { mat: "black", w: 0.02, h: 0.028, z: Z + 0.082, bevel: 0.003 }),
    box(-0.5, -0.48, { mat: "steel", w: 0.014, h: 0.008, z: Z + 0.068 }),
    // The spade grips, raked back, and the butterfly trigger between them.
    ...[-1, 1].map((side) => tube(-0.68, -0.56, { mat: "polymer", r: 0.022, y: side * 0.082, z: Z - 0.03, solid: true, bevel: 0.004, turn: { pitch: -0.45 } })),
    box(-0.605, -0.57, { mat: "steel", w: 0.042, h: 0.01, z: Z - 0.005, bevel: 0.003 }),
    // The charging handle's lever along the right side, its knob.
    box(-0.3, -0.12, { mat: "steel", w: 0.008, h: 0.013, y: 0.08, z: Z - 0.005, bevel: 0.002, anim: "action", travel: 0.1 }),
    ball(P(-0.31, 0.09, Z - 0.005), { mat: "black", r: 0.016, anim: "action", travel: 0.1 }),
    // The perforated barrel support, its front sight post.
    tube(0.1, 0.36, { mat: "parkerized", r: 0.05, z: Z, solid: true, bevel: 0.004, detail: "holes", n: 10 }),
    box(0.3, 0.335, { mat: "black", w: 0.007, h: 0.026, z: Z + 0.068, bevel: 0.002 }),
    // The barrel (it glows as it heats) and its carrying handle.
    tube(0.36, 1.12, { mat: "gunmetal", r: 0.028, r1: 0.024, z: Z, solid: true, bevel: 0.003, anim: "heat" }),
    box(0.44, 0.6, { mat: "black", w: 0.008, h: 0.022, z: Z + 0.052, bevel: 0.003 }),
    // The flash hider.
    tube(1.12, 1.195, { mat: "black", r: 0.035, r1: 0.04, z: Z, solid: true, bevel: 0.003, detail: "slots", n: 4 }),
    tube(1.19, 1.2, { mat: "black", r: 0.039, z: Z, solid: true, detail: "bore", param: 0.016 }),
    // The ammunition can on its bracket, left of the receiver (its bracket stays; the can comes off in a box change:
    // anim "mag"), and the belt climbing from it into the feed tray.
    box(-0.1, -0.06, { mat: "black", w: 0.022, h: 0.01, y: -0.21, z: Z - 0.02, bevel: 0.003 }),
    box(-0.27, 0.03, { mat: "paint-olive", w: 0.06, h: 0.11, y: -0.16, z: Z - 0.075, bevel: 0.01, anim: "mag" }),
    box(-0.26, 0.02, { mat: "paint-olive", w: 0.064, h: 0.012, y: -0.16, z: Z + 0.04, bevel: 0.006, anim: "mag" }),
    box(-0.2, -0.04, { mat: "brass", w: 0.034, h: 0.008, y: -0.125, z: Z + 0.055, bevel: 0.003, detail: "serrate", n: 12, anim: "mag", turn: { roll: -0.35 } }),
    box(-0.19, -0.03, { mat: "brass", w: 0.025, h: 0.01, y: -0.08, z: Z + 0.075, bevel: 0.003, detail: "serrate", n: 12, anim: "mag", turn: { roll: -0.8 } }),
  ],
};

/** A leg from the post's foot at height `z0` out to a pad on the floor at (x, y): a tube turned to span them. */
function leg(x: number, y: number, z0: number, r: number): PartDef[] {
  const len = Math.hypot(x, y, z0);
  const yaw = Math.atan2(y, x);
  const pitch = -Math.atan2(z0, Math.hypot(x, y));
  return [
    { ...tube(-len / 2, len / 2, { mat: "paint-olive", r, solid: true, bevel: 0.004, turn: { yaw, pitch } }), at: P(x / 2, y / 2, z0 / 2) },
    disc(P(x, y, 0.012), { mat: "gunmetal", r: r * 2.2, h: 0.012, bevel: 0.004 }),
  ];
}

/** An olive ammunition can lying at (x, y), turned `yaw`: its body, its lid's rim, the latch. */
function can(x: number, y: number, yaw: number, stacked = 0): PartDef[] {
  const z = 0.1 + stacked * 0.2;
  const turn = { yaw };
  return [
    { ...box(-0.13, 0.13, { mat: "paint-olive", w: 0.055, h: 0.095, z, bevel: 0.01, turn }), at: P(x, y, z) },
    { ...box(-0.135, 0.135, { mat: "paint-olive", w: 0.06, h: 0.01, z: z + 0.095, bevel: 0.005, turn }), at: P(x, y, z + 0.095) },
    { ...box(-0.03, 0.03, { mat: "black", w: 0.018, h: 0.006, z: z + 0.107, turn }), at: P(x - Math.sin(yaw) * 0.02, y + Math.cos(yaw) * 0.02, z + 0.107) },
  ];
}

/** The tripod under the gun (its frame: the floor under the pivot, x along the nest's facing), and the spare cans. */
export const MG_TRIPOD_MODEL: ModelDef = {
  id: "mg-tripod",
  parts: [
    // The post up to the pintle, its collar.
    { ...tube(-0.42, 0.42, { mat: "paint-olive", r: 0.032, solid: true, bevel: 0.005, turn: { pitch: Math.PI / 2 } }), at: P(0, 0, 0.5) },
    disc(P(0, 0, 0.93), { mat: "gunmetal", r: 0.05, h: 0.025, bevel: 0.006 }),
    disc(P(0, 0, 0.36), { mat: "gunmetal", r: 0.055, h: 0.03, bevel: 0.006 }),
    // Three legs splayed from the collar: two forward, one back.
    ...leg(0.42, -0.4, 0.36, 0.022),
    ...leg(0.42, 0.4, 0.36, 0.022),
    ...leg(-0.62, 0, 0.36, 0.024),
    // The traverse arc across the front legs.
    { ...box(-0.34, 0.34, { mat: "gunmetal", w: 0.012, h: 0.008, bevel: 0.003, turn: { yaw: Math.PI / 2 } }), at: P(0.24, 0, 0.22) },
    // Spare cans by the rear leg: two stacked, one lying open beside them.
    ...can(-0.55, 0.45, 0.2),
    ...can(-0.55, 0.45, 0.25, 1),
    ...can(-0.2, 0.62, 1.4),
  ],
};

/**
 * The brass under the gun, in three layers drawn one after another as it fires (a few rounds, a belt's worth,
 * sustained fire): spent .50 cases lying every way, their links among them. Scattered by a fixed hash, so every nest's
 * pile is the same shape. The frame: the floor under the pivot, x along the nest's facing.
 */
function pile(id: string, seed: number, count: number, spread: number): ModelDef {
  const parts: PartDef[] = [];
  const h = (i: number, k: number): number => {
    const s = Math.sin((seed * 131 + i * 17.13 + k * 3.71) * 12.9898) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < count; i++) {
    // Under the receiver and a little right of it, spread over the traverse (the pile's heart behind the pivot).
    const a = (h(i, 0) - 0.5) * 2.2;
    const r = spread * Math.sqrt(h(i, 1));
    const x = -0.22 + Math.cos(a) * r * 0.8;
    const y = 0.12 + Math.sin(a) * r;
    const link = i % 5 === 4;
    const yaw = h(i, 2) * Math.PI * 2;
    const len = link ? 0.018 : 0.05;
    const z = 0.011 + h(i, 3) * 0.012 * (count / 40);
    parts.push({ ...tube(-len, len, { mat: link ? "gunmetal" : "brass", r: link ? 0.006 : 0.0105, solid: !link, bevel: 0.002, turn: { yaw } }), at: P(x, y, z) });
  }
  return { id, parts };
}

export const BRASS_MODELS: readonly ModelDef[] = [pile("mg-brass-a", 1, 14, 0.18), pile("mg-brass-b", 2, 30, 0.3), pile("mg-brass-c", 3, 48, 0.42)];

export const MG_MODELS: readonly ModelDef[] = [M2_MODEL, MG_TRIPOD_MODEL, ...BRASS_MODELS];
