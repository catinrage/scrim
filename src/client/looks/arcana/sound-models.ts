/**
 * Arcana, batch 5 — sound: the models (the model atlas, P7b; their looks are sound.ts) and the materials that are
 * theirs alone. In the weapon frame: the hand's grip at the origin, x forward, y to the right, z up, in metres.
 *
 * - **Echo Bell**: a bronze hand bell held by its handle, its mouth forward, so it shows its whole profile from
 *   overhead — a turned walnut handle with a brass pommel and ferrule, the bell's shoulder and its long flare out to
 *   a thick lip, a band of runes round its waist alight in the colour of its wave, and the clapper's ball in its
 *   dark mouth.
 * - **Whisper Stone**: a river pebble, dark slate worn smooth, flat enough to sit in a palm — and cut into its upper
 *   face a spiral of three turns and a row of small marks along its rim, alight in a cold pale blue: the ear and
 *   the words. In the hand, in flight and lying where it speaks it is the same stone.
 * - **Banshee Horn**: a great war horn held in both hands as a rifle is, its bell forward: a bone mouthpiece at the
 *   lips' end, then the horn itself — black, polished, amber where it is worn — swelling and curving a little to the
 *   right in three lengths, each joint bound in a band of silver, out to a wide flared bell with a silver rim; and in
 *   the dark of its mouth a pale green light, the thing that screams.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, P, ring, tube } from "../model-parts";
import type { MaterialDef, ModelDef } from "../model-types";

/** A hand-held thing's anchors: its butt and its far end along x; nothing to load or cycle. */
const held = (butt: number, muzzle: number, top: number): WeaponGeometry => ({ butt, muzzle, bore: 0, support: null, port: P(muzzle, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.02, top), travel: 0, kick: 0 });

/**
 * The batch's own materials (appended to MATERIALS: client/looks/models.ts): bell bronze — a warm, deep gold, polished,
 * bright where hands and the clapper have worn it —, and the light of the bell's runes, the gold of its wave.
 */
export const SOUND_MATERIALS: readonly MaterialDef[] = [
  { id: "bell-bronze", albedo: [0.5, 0.31, 0.11], spec: 1.15, gloss: 76, finish: "metal", wear: 0.4, wearTo: [0.88, 0.68, 0.34], glow: [0, 0, 0], grain: 360 },
  { id: "glow-echo", albedo: [0.32, 0.22, 0.08], spec: 0.6, gloss: 40, finish: "emissive", wear: 0, wearTo: [0.32, 0.22, 0.08], glow: [3.0, 2.1, 0.85], grain: 0 },
  // The stone: river slate, blue-black, a soft sheen, paler where it is worn; and the cold light of what is cut in it.
  { id: "whisper-slate", albedo: [0.075, 0.085, 0.105], spec: 0.55, gloss: 38, finish: "plain", wear: 0.35, wearTo: [0.26, 0.29, 0.33], glow: [0, 0, 0], grain: 0 },
  { id: "glow-whisper", albedo: [0.1, 0.16, 0.3], spec: 0.6, gloss: 40, finish: "emissive", wear: 0, wearTo: [0.1, 0.16, 0.3], glow: [1.0, 1.9, 3.3], grain: 0 },
  // The horn: black horn, polished, worn to amber at its edges; the bone of its mouthpiece; and the pale light in its mouth.
  { id: "horn-black", albedo: [0.055, 0.04, 0.03], spec: 0.75, gloss: 52, finish: "polymer", wear: 0.5, wearTo: [0.44, 0.29, 0.13], glow: [0, 0, 0], grain: 0 },
  { id: "horn-bone", albedo: [0.66, 0.6, 0.47], spec: 0.35, gloss: 24, finish: "plain", wear: 0.25, wearTo: [0.8, 0.76, 0.66], glow: [0, 0, 0], grain: 0 },
  { id: "glow-banshee", albedo: [0.1, 0.24, 0.18], spec: 0.6, gloss: 40, finish: "emissive", wear: 0, wearTo: [0.1, 0.24, 0.18], glow: [1.1, 3.0, 2.0], grain: 0 },
];

/** The bell: where its shoulder starts, where its lip ends, and its mouth's radius (m). */
const BELL = { shoulder: 0.07, lip: 0.192, mouth: 0.072 } as const;

/**
 * The bell: the handle — pommel, grip, ferrule —, the crown it is pinned to, the shoulder, the flare in two lengths
 * either side of its band of runes, the lip with its dark mouth, and the clapper.
 */
export const ECHO_BELL_MODEL: ModelDef = {
  id: "echo-bell",
  anchors: held(-0.07, BELL.lip, 0.04),
  rest: { roll: 0 },
  parts: [
    // The handle: a brass pommel, turned walnut, a brass ferrule where it meets the crown.
    ball(P(-0.068, 0, 0), { mat: "brass", r: 0.0135 }),
    tube(-0.062, 0.04, { mat: "wood", r: 0.0125, r1: 0.0105, solid: true, bevel: 0.002, detail: "ribs", n: 3 }),
    tube(0.036, 0.05, { mat: "brass", r: 0.0145, solid: true, bevel: 0.002 }),
    // The crown and the shoulder: bronze, round over the top.
    tube(0.05, BELL.shoulder, { mat: "bell-bronze", r: 0.014, r1: 0.022, solid: true, bevel: 0.002 }),
    ball(P(BELL.shoulder + 0.012, 0, 0), { mat: "bell-bronze", r: 0.03, ry: 0.034, rz: 0.034 }),
    // The flare, its waist banded with runes: narrow, then widening fast to the lip.
    tube(BELL.shoulder + 0.01, 0.118, { mat: "bell-bronze", r: 0.034, r1: 0.044, solid: true, bevel: 0.002 }),
    tube(0.118, 0.127, { mat: "glow-echo", r: 0.0462, r1: 0.0478, solid: true }),
    tube(0.127, 0.176, { mat: "bell-bronze", r: 0.047, r1: 0.064, solid: true, bevel: 0.002 }),
    // The lip, thick and bright, its mouth dark; the clapper's ball in it.
    tube(0.176, BELL.lip, { mat: "bell-bronze", r: 0.066, r1: BELL.mouth, solid: true, bevel: 0.004, detail: "bore", param: 0.058 }),
    ball(P(BELL.lip - 0.004, 0.006, -0.004), { mat: "steel", r: 0.0125 }),
  ],
};

/** The stone: half its length, half its width, half its height (m), and how high its marks sit on its upper face. */
const STONE = { l: 0.052, w: 0.04, h: 0.024, top: 0.0215 } as const;

/** One of the marks along the stone's rim: a short stroke at `angle` round it, pointing out. */
const mark = (angle: number): ReturnType<typeof box> => {
  const r = 0.032;
  const x = Math.cos(angle) * r * (STONE.l / STONE.w) * 0.92;
  const y = Math.sin(angle) * r;
  return { ...box(-0.005, 0.005, { mat: "glow-whisper", w: 0.0014, z: STONE.top - 0.004 }), at: P(x, y, STONE.top - 0.004), turn: { yaw: Math.atan2(y, x), pitch: 0, roll: 0 } };
};

/**
 * The stone: the pebble, a paler worn patch on its shoulder, the spiral's three turns on its upper face with a bead
 * at its heart, and seven marks round its rim.
 */
export const WHISPER_STONE_MODEL: ModelDef = {
  id: "whisper-stone",
  anchors: held(-STONE.l, STONE.l, STONE.h),
  rest: { roll: 0 },
  parts: [
    ball(P(0, 0, 0), { mat: "whisper-slate", r: STONE.l, ry: STONE.w, rz: STONE.h }),
    ball(P(-0.014, 0.01, 0.006), { mat: "whisper-slate", r: 0.03, ry: 0.024, rz: 0.019 }),
    // The spiral: three rings, each a little off the last, and the bead they close on.
    ring(P(0.003, 0, STONE.top), { mat: "glow-whisper", r: 0.0195, tube: 0.0017 }),
    ring(P(0.0005, 0.0015, STONE.top + 0.0012), { mat: "glow-whisper", r: 0.0128, tube: 0.0016 }),
    ring(P(-0.001, 0.0005, STONE.top + 0.002), { mat: "glow-whisper", r: 0.0066, tube: 0.0015 }),
    ball(P(-0.001, 0.0005, STONE.top + 0.0015), { mat: "glow-whisper", r: 0.0026 }),
    // The marks round its rim.
    ...[-2.5, -1.75, -1.0, -0.25, 0.5, 1.25, 2.0].map(mark),
  ],
};

/**
 * The horn's lengths: where each starts and ends along the hand's x, its radius at each end, how far it is turned to
 * the right (rad) and where its middle sits (m to the right) so that each begins where the last ended.
 */
const HORN = [
  { x0: -0.2, x1: 0.06, r0: 0.014, r1: 0.027, yaw: 0, y: 0 },
  { x0: 0.06, x1: 0.3, r0: 0.027, r1: 0.046, yaw: 0.1, y: 0.012 },
  { x0: 0.3, x1: 0.5, r0: 0.046, r1: 0.074, yaw: 0.22, y: 0.046 },
] as const;

/** A band of silver round the joint at `x`, `y` to the right, `r` round. */
const band = (x: number, y: number, r: number, yaw: number): ReturnType<typeof tube> => tube(x - 0.009, x + 0.009, { mat: "steel", r, solid: true, bevel: 0.002, y, turn: { yaw } });

/**
 * The horn: the mouthpiece, its three lengths and the bands at their joints, the flared bell with its silver rim and
 * its dark mouth, the light in it, and the strap's two rings.
 */
export const BANSHEE_HORN_MODEL: ModelDef = {
  id: "banshee-horn",
  anchors: { butt: -0.29, muzzle: 0.66, bore: 0, support: P(0.3, 0.02, -0.02), port: P(0.6, 0.09, 0), magWell: P(0.3, 0, 0), handle: P(0.02, -0.03, 0.02), travel: 0, kick: 0.045 },
  rest: { roll: 0 },
  parts: [
    // The mouthpiece: bone, a cup at the lips' end.
    tube(-0.29, -0.2, { mat: "horn-bone", r: 0.0085, r1: 0.013, solid: true, bevel: 0.002 }),
    tube(-0.298, -0.284, { mat: "horn-bone", r: 0.015, r1: 0.011, solid: true, bevel: 0.003 }),
    // Its lengths, each a little more to the right than the last.
    ...HORN.map((h) => tube(h.x0, h.x1, { mat: "horn-black", r: h.r0, r1: h.r1, solid: true, bevel: 0.003, y: h.y, turn: { yaw: h.yaw } })),
    band(-0.2, 0, 0.0165, 0),
    band(0.06, 0.001, 0.0295, 0.05),
    band(0.3, 0.025, 0.049, 0.16),
    // The bell: flaring wide, its rim silver, its mouth dark — and the light in it.
    tube(0.5, 0.62, { mat: "horn-black", r: 0.074, r1: 0.112, solid: true, bevel: 0.004, y: 0.079, turn: { yaw: 0.3 } }),
    tube(0.618, 0.642, { mat: "steel", r: 0.114, r1: 0.118, solid: true, bevel: 0.004, y: 0.098, turn: { yaw: 0.3 }, detail: "bore", param: 0.1 }),
    ball(P(0.6, 0.091, 0), { mat: "glow-banshee", r: 0.034, ry: 0.05, rz: 0.05 }),
    // The strap's rings.
    ring(P(-0.1, -0.022, -0.004), { mat: "steel", r: 0.009, tube: 0.002 }),
    ring(P(0.38, 0.0, -0.004), { mat: "steel", r: 0.01, tube: 0.002 }),
  ],
};

/** The batch's models, in the atlas's order (append only). */
export const SOUND_MODELS: readonly ModelDef[] = [ECHO_BELL_MODEL, WHISPER_STONE_MODEL, BANSHEE_HORN_MODEL];
