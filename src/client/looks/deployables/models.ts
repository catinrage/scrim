/**
 * The deployables' models (the model atlas, P7b; ROADMAP Phase 5): in the
 * hand (the grenade hold: the right hand round the middle) and where they
 * lie — the mine renderer (client/renderers/mine.ts) draws the mines sunk
 * into the dirt so only their tops show, a tripwire on its wall; the
 * projectile renderer throws the satchel and the flare.
 *
 * - **AP mine**: an olive bounding mine — a squat drum, its steel fuze on top
 *   with three wire prongs splayed up (what shows above the dirt), a tiny LED
 *   that blinks as it arms.
 * - **AT mine**: a wide green plate with a rolled rim, its black pressure cap
 *   ringed in yellow stencil, a carry strap, an arming LED.
 * - **Tripwire**: a claymore-like box — a curved olive face (x: out of the
 *   wall), its mounting bracket behind, the laser housing on top with its red
 *   lens looking out along the beam.
 * - **Satchel**: an olive canvas bag with a dark flap, two black webbing
 *   straps and buckles, the blasting cap poking out of its top beside the
 *   detonator's receiver and its blinking red LED.
 * - **Flare**: a red paper stick with a white band and a black cap, its
 *   striker end burning when lit (the `light` channel).
 *
 * Anchors are a grenade's (held in the hand: nothing to reload or fire from).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { MaterialDef, ModelDef, PartDef } from "../model-types";

/** Held in the right hand like a grenade: no muzzle, no magazine. */
const HELD: WeaponGeometry = {
  butt: -0.05,
  muzzle: 0.05,
  bore: 0,
  support: null,
  port: P(0, 0, 0.04),
  magWell: P(0, 0, 0),
  handle: P(0, -0.02, 0.05),
  travel: 0,
  kick: 0,
};

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];

/** The deployables' own materials (appended to MATERIALS: client/looks/models.ts). */
export const DEPLOYABLE_MATERIALS: readonly MaterialDef[] = [
  // Olive drab canvas, dull and a little fuzzy, rubbed pale at the edges.
  { id: "canvas", albedo: rgb(0.09, 0.105, 0.05), spec: 0.05, gloss: 6, finish: "polymer", wear: 0.35, wearTo: rgb(0.2, 0.19, 0.12), glow: rgb(0, 0, 0), grain: 0 },
  { id: "canvas-dark", albedo: rgb(0.06, 0.066, 0.038), spec: 0.05, gloss: 6, finish: "polymer", wear: 0.3, wearTo: rgb(0.14, 0.14, 0.09), glow: rgb(0, 0, 0), grain: 0 },
  // A road flare's waxed red paper.
  { id: "flare-red", albedo: rgb(0.5, 0.035, 0.025), spec: 0.35, gloss: 24, finish: "paint", wear: 0.3, wearTo: rgb(0.62, 0.42, 0.3), glow: rgb(0, 0, 0), grain: 0 },
  // A flare's burning end: white-hot pink-red, lit by the part's `light` channel.
  { id: "glow-flare", albedo: rgb(0.9, 0.3, 0.2), spec: 0.2, gloss: 10, finish: "emissive", wear: 0, wearTo: rgb(0.9, 0.3, 0.2), glow: rgb(7.5, 1.6, 0.7), grain: 0 },
  // A mine's olive drab paint, flat and dusty; the AT plate's darker green.
  { id: "mine-olive", albedo: rgb(0.14, 0.15, 0.075), spec: 0.2, gloss: 14, finish: "paint", wear: 0.45, wearTo: rgb(0.34, 0.33, 0.28), glow: rgb(0, 0, 0), grain: 0 },
  { id: "mine-green", albedo: rgb(0.075, 0.1, 0.05), spec: 0.25, gloss: 18, finish: "paint", wear: 0.4, wearTo: rgb(0.3, 0.31, 0.29), glow: rgb(0, 0, 0), grain: 0 },
  // A laser's emitter lens: deep red, glowing.
  { id: "lens-laser", albedo: rgb(0.2, 0.01, 0.01), spec: 1.5, gloss: 120, finish: "emissive", wear: 0, wearTo: rgb(0.2, 0.01, 0.01), glow: rgb(3.2, 0.1, 0.05), grain: 0 },
  // An LED that blinks with the part's `light` channel (red, and a mine's arming green).
  { id: "led-red", albedo: rgb(0.2, 0.02, 0.02), spec: 0.6, gloss: 40, finish: "glass", wear: 0, wearTo: rgb(0.2, 0.02, 0.02), glow: rgb(5, 0.3, 0.15), grain: 0 },
];

/** A wire prong splayed out from the fuze along `yaw`, `len` long, at height `z`: flat (from above, its footprint). */
function prong(yaw: number, len: number, z: number): PartDef {
  const cx = Math.cos(yaw) * (0.008 + len / 2);
  const cy = Math.sin(yaw) * (0.008 + len / 2);
  return box(cx - len / 2, cx + len / 2, { mat: "steel", w: 0.0028, w1: 0.0018, y: cy, z, turn: { yaw } });
}

/** The AP mine's drum is 11 cm tall: its body's top at 0.11, the fuze and prongs above. */
export const AP_TOP = 0.11;

const AP_MINE_MODEL: ModelDef = {
  id: "ap-mine",
  anchors: HELD,
  rest: { roll: 0 },
  parts: [
    disc(P(0, 0, AP_TOP / 2), { mat: "mine-olive", r: 0.052, h: AP_TOP / 2, bevel: 0.006 }),
    ring(P(0, 0, AP_TOP - 0.002), { mat: "black", r: 0.046, tube: 0.005 }),
    disc(P(0, 0, AP_TOP + 0.006), { mat: "black", r: 0.022, h: 0.006, bevel: 0.002 }),
    disc(P(0, 0, AP_TOP + 0.02), { mat: "steel", r: 0.011, h: 0.01, bevel: 0.002 }),
    // The tilt fuze's three prongs, splayed out over the top (what a sharp eye sees in the dirt).
    prong(0.3, 0.05, AP_TOP + 0.031),
    prong(0.3 + (2 * Math.PI) / 3, 0.05, AP_TOP + 0.031),
    prong(0.3 - (2 * Math.PI) / 3, 0.05, AP_TOP + 0.031),
    ball(P(0.03, -0.02, AP_TOP + 0.004), { mat: "led-red", r: 0.0055, anim: "light" }),
  ],
};

/** The AT plate is 9 cm tall: its top at 0.09, the pressure cap above. */
export const AT_TOP = 0.09;

const AT_MINE_MODEL: ModelDef = {
  id: "at-mine",
  anchors: HELD,
  rest: { roll: 0 },
  parts: [
    disc(P(0, 0, AT_TOP / 2), { mat: "mine-green", r: 0.16, h: AT_TOP / 2, bevel: 0.012 }),
    ring(P(0, 0, AT_TOP - 0.002), { mat: "mine-green", r: 0.148, tube: 0.009 }),
    ring(P(0, 0, AT_TOP + 0.001), { mat: "paint-yellow", r: 0.078, tube: 0.004 }),
    disc(P(0, 0, AT_TOP + 0.012), { mat: "paint-black", r: 0.058, h: 0.012, bevel: 0.005 }),
    disc(P(0, 0, AT_TOP + 0.026), { mat: "gunmetal", r: 0.024, h: 0.004, bevel: 0.002 }),
    ball(P(0.1, 0.06, AT_TOP + 0.002), { mat: "led-red", r: 0.005, anim: "light" }),
  ],
};

/** The claymore's box: 21.6 cm across (y), 8.3 cm tall (z), its curved face out along +x; the origin on the wall. */
const TRIPWIRE_MODEL: ModelDef = {
  id: "tripwire",
  anchors: HELD,
  rest: { roll: 0 },
  parts: [
    // The bracket that holds it off the wall, and its screw plate.
    box(-0.004, 0.012, { mat: "gunmetal", w: 0.032, h: 0.026, z: 0, bevel: 0.003 }),
    // The body and its convex face.
    box(0.012, 0.036, { mat: "mine-olive", w: 0.108, h: 0.041, z: 0, bevel: 0.006 }),
    ball(P(0.036, 0, 0), { mat: "mine-olive", r: 0.013, ry: 0.104, rz: 0.039 }),
    // A stencilled band across the face.
    box(0.047, 0.05, { mat: "paint-cream", w: 0.07, h: 0.004, z: 0.018 }),
    // The laser housing on top, its red lens looking out along the beam, and its arming LED.
    box(0.012, 0.046, { mat: "black", w: 0.016, h: 0.011, z: 0.052, bevel: 0.003 }),
    tube(0.046, 0.052, { mat: "lens-laser", r: 0.0075, z: 0.052, solid: true, bevel: 0.001 }),
    ball(P(0.03, 0.03, 0.044), { mat: "led-red", r: 0.004, anim: "light" }),
    // The sight slit on top and the two fuze wells.
    box(0.02, 0.03, { mat: "black", w: 0.003, h: 0.002, y: -0.05, z: 0.042 }),
    disc(P(0.024, 0.07, 0.044), { mat: "gunmetal", r: 0.006, h: 0.003 }),
    disc(P(0.024, -0.07, 0.044), { mat: "gunmetal", r: 0.006, h: 0.003 }),
  ],
};

const SATCHEL_MODEL: ModelDef = {
  id: "satchel",
  anchors: HELD,
  rest: { roll: 0 },
  parts: [
    // The bag, its flap over the back two thirds.
    box(-0.125, 0.125, { mat: "canvas", w: 0.082, h: 0.046, z: 0.046, bevel: 0.03, round: 0.03 }),
    box(-0.127, 0.045, { mat: "canvas-dark", w: 0.084, h: 0.006, z: 0.088, bevel: 0.012, round: 0.02 }),
    // Two webbing straps round it, their buckles on the flap's edge.
    box(-0.128, 0.128, { mat: "black", w: 0.009, h: 0.048, y: 0.045, z: 0.046, bevel: 0.002 }),
    box(-0.128, 0.128, { mat: "black", w: 0.009, h: 0.048, y: -0.045, z: 0.046, bevel: 0.002 }),
    box(0.036, 0.052, { mat: "steel", w: 0.011, h: 0.003, y: 0.045, z: 0.094, bevel: 0.001 }),
    box(0.036, 0.052, { mat: "steel", w: 0.011, h: 0.003, y: -0.045, z: 0.094, bevel: 0.001 }),
    // The carrying handle across the top.
    box(-0.05, 0.03, { mat: "black", w: 0.007, h: 0.005, z: 0.1, bevel: 0.002 }),
    // The blasting cap in its well, the detonator's receiver and its LED.
    tube(0.07, 0.118, { mat: "brass", r: 0.0062, y: 0.022, z: 0.098, solid: true, bevel: 0.001 }),
    tube(0.03, 0.07, { mat: "black", r: 0.0022, y: 0.022, z: 0.095, solid: true }),
    box(0.058, 0.1, { mat: "black", w: 0.019, h: 0.012, y: -0.028, z: 0.1, bevel: 0.003 }),
    ball(P(0.092, -0.028, 0.113), { mat: "led-red", r: 0.004, anim: "light" }),
  ],
};

const FLARE_MODEL: ModelDef = {
  id: "flare",
  anchors: HELD,
  rest: { roll: Math.PI / 2 },
  parts: [
    tube(-0.12, 0.1, { mat: "flare-red", r: 0.0165, solid: true, bevel: 0.002 }),
    tube(-0.03, 0.02, { mat: "paint-cream", r: 0.0168, solid: true }),
    tube(-0.128, -0.094, { mat: "polymer", r: 0.018, solid: true, bevel: 0.003 }),
    // The striker end: a dark cap unlit, burning white-hot pink when lit.
    tube(0.1, 0.122, { mat: "glow-flare", r: 0.0145, r1: 0.012, solid: true, anim: "light" }),
  ],
};

export const DEPLOYABLE_MODELS: readonly ModelDef[] = [AP_MINE_MODEL, AT_MINE_MODEL, TRIPWIRE_MODEL, SATCHEL_MODEL, FLARE_MODEL];
