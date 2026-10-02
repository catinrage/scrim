/**
 * Arcana, batch 5 — sound: the models (the model atlas, P7b; their looks are sound.ts) and the materials that are
 * theirs alone. In the weapon frame: the hand's grip at the origin, x forward, y to the right, z up, in metres.
 *
 * - **Echo Bell**: a bronze hand bell held by its handle, its mouth forward, so it shows its whole profile from
 *   overhead — a turned walnut handle with a brass pommel and ferrule, the bell's shoulder and its long flare out to
 *   a thick lip, a band of runes round its waist alight in the colour of its wave, and the clapper's ball in its
 *   dark mouth.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, P, tube } from "../model-parts";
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

/** The batch's models, in the atlas's order (append only). */
export const SOUND_MODELS: readonly ModelDef[] = [ECHO_BELL_MODEL];
