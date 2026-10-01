/**
 * Heist's models (P7b's parts; the atlas holds 64 materials, so each is made
 * of the ones there are): the thief's picks and the guard's keys — small
 * things, read from above — in the weapon frame (x forward from the hand, y
 * right, z up, m); the loot bag, lying on the floor or across its carrier's
 * back; and the mark on the ground round a way out (a unit circle: drawn at
 * the zone's radius).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A small thing held in the right hand (no support, no muzzle): its grip at the hand, `back` to `front` along x. */
function handGeometry(back: number, front: number, top: number): WeaponGeometry {
  return { butt: back, muzzle: front, bore: 0, support: null, port: P(0, 0, top), magWell: P(0, 0, 0), handle: P(0, -0.01, top), travel: 0, kick: 0 };
}

/**
 * A lockpick and its tension wrench: a slim steel pick with a hooked tip in a rubber-sleeved handle, and beside it the
 * L of the wrench, bare steel.
 */
const LOCKPICK: ModelDef = {
  id: "lockpick",
  anchors: handGeometry(-0.05, 0.1, 0.008),
  rest: { roll: 0 },
  parts: [
    // The handle's sleeve, ribbed for the fingers, and its steel butt.
    tube(-0.05, 0.025, { mat: "rubber", r: 0.0052, solid: true, caps: "round", detail: "ribs", n: 7 }),
    disc(P(-0.052, 0, 0), { mat: "steel", r: 0.0034, h: 0.0034 }),
    // The shank, tapering, and the hook at its tip turned up.
    box(0.025, 0.092, { mat: "steel", w: 0.0018, w1: 0.0011, h: 0.0011, bevel: 0.0006 }),
    box(0.088, 0.1, { mat: "steel", w: 0.0011, h: 0.001, z: 0.0026, bevel: 0.0005, turn: { pitch: 0.55 } }),
    // The tension wrench beside it: a flat bar and its short leg.
    box(-0.03, 0.07, { mat: "steel", w: 0.0016, h: 0.0009, y: 0.014, bevel: 0.0005 }),
    box(0.066, 0.07, { mat: "steel", w: 0.006, h: 0.0009, y: 0.0185, bevel: 0.0005 }),
  ],
};

/** A key: its round bow, its blade and two bits, along x from the ring. */
function key(yaw: number, len: number, mat: "brass" | "steel"): ModelDef["parts"] {
  const turn = { yaw };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (d: number): { y: number; x: number } => ({ x: 0.017 + c * d, y: s * d });
  const bow = at(0.012);
  const mid = at(0.012 + len / 2);
  const bit = at(len - 0.004);
  return [
    disc(P(bow.x, bow.y, 0.0012), { mat, r: 0.0085, h: 0.0012 }),
    { ...box(-len / 2 + 0.006, len / 2, { mat, w: 0.0026, h: 0.0011, bevel: 0.0006, turn }), at: P(mid.x, mid.y, 0.0012) },
    { ...box(-0.004, 0.004, { mat, w: 0.0052, h: 0.001, bevel: 0.0005, turn }), at: P(bit.x - s * 0.0026, bit.y + c * 0.0026, 0.0012) },
  ];
}

/** A guard's ring of keys: a steel ring, three keys fanned from it, a red tag with the firm's number. */
const KEYS: ModelDef = {
  id: "keys",
  anchors: handGeometry(-0.02, 0.08, 0.006),
  rest: { roll: 0 },
  parts: [
    ring(P(0, 0, 0.0016), { mat: "steel", r: 0.017, tube: 0.0014 }),
    ...key(-0.42, 0.058, "brass"),
    ...key(0.08, 0.064, "steel"),
    ...key(0.55, 0.052, "brass"),
    // The tag on its own little ring, hanging back over the hand.
    box(-0.05, -0.02, { mat: "paint-red", w: 0.009, h: 0.0016, y: -0.004, round: 0.003, bevel: 0.001, turn: { yaw: 0.2 } }),
    disc(P(-0.019, -0.0035, 0.0018), { mat: "steel", r: 0.0026, h: 0.0006 }),
  ],
};

/** The loot bag's size (m): half its length along x (its body, without its round ends), its radius, how high its middle lies. */
export const BAG = { half: 0.17, r: 0.125, z: 0.125 } as const;

/**
 * The loot: a canvas duffel, 60 cm long, stuffed — two leather straps round it and their handles lying over the top,
 * the zip's brass run half open, and what it holds showing through: bundles of notes in their paper bands, the corner
 * of a gold bar. Its origin is on the floor under its middle.
 */
const LOOT_BAG: ModelDef = {
  id: "loot-bag",
  rest: { roll: 0 },
  parts: [
    tube(-BAG.half, BAG.half, { mat: "tan", r: BAG.r, z: BAG.z, solid: true, caps: "round", bevel: 0.03 }),
    // The straps round it, and the end panels' piping.
    tube(-0.105, -0.07, { mat: "leather", r: BAG.r + 0.004, z: BAG.z, solid: true }),
    tube(0.07, 0.105, { mat: "leather", r: BAG.r + 0.004, z: BAG.z, solid: true }),
    tube(-BAG.half - 0.004, -BAG.half + 0.004, { mat: "leather", r: BAG.r + 0.002, z: BAG.z, solid: true }),
    tube(BAG.half - 0.004, BAG.half + 0.004, { mat: "leather", r: BAG.r + 0.002, z: BAG.z, solid: true }),
    // The handles, lying over the top either side of the zip.
    ring(P(0, 0.05, 2 * BAG.r + 0.008), { mat: "leather", r: 0.062, tube: 0.009 }),
    ring(P(0, -0.05, 2 * BAG.r + 0.008), { mat: "leather", r: 0.062, tube: 0.009 }),
    // The zip along the top: shut at the back, its teeth parted toward the front.
    box(-0.16, -0.02, { mat: "brass", w: 0.0045, z: 2 * BAG.r + 0.002, detail: "serrate", n: 22 }),
    box(-0.02, 0.15, { mat: "black", w: 0.03, w1: 0.042, z: 2 * BAG.r + 0.0025, round: 0.02 }),
    // What it holds, showing in the gap: two bundles of notes in their bands, a gold bar's corner.
    box(0.0, 0.085, { mat: "paint-green", w: 0.03, h: 0.008, y: 0.006, z: 2 * BAG.r + 0.006, bevel: 0.002, turn: { yaw: 0.32 } }),
    box(0.03, 0.05, { mat: "paint-cream", w: 0.0305, h: 0.0084, y: 0.007, z: 2 * BAG.r + 0.0062, turn: { yaw: 0.32 } }),
    box(0.06, 0.14, { mat: "paint-green", w: 0.028, h: 0.008, y: -0.012, z: 2 * BAG.r + 0.004, bevel: 0.002, turn: { yaw: -0.2 } }),
    box(0.092, 0.108, { mat: "paint-cream", w: 0.0285, h: 0.0084, y: -0.013, z: 2 * BAG.r + 0.0042, turn: { yaw: -0.2 } }),
    box(-0.015, 0.03, { mat: "brass", w: 0.014, w1: 0.011, h: 0.007, y: -0.02, z: 2 * BAG.r + 0.005, bevel: 0.003, turn: { yaw: 0.9 } }),
  ],
};

/** A chevron painted on the floor, its point toward the middle: two strokes from (x, 0), turned `yaw` about the origin. */
function chevron(yaw: number): PartDef[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const stroke = (side: number): PartDef => {
    // Its middle, out along the spoke and to one side; the stroke slants back from the point.
    const x = 0.7;
    const y = side * 0.055;
    return { ...box(-0.085, 0.085, { mat: "stencil", w: 0.016, z: 0.004, turn: { yaw: yaw + side * 0.72 } }), at: P(c * x - s * y, s * x + c * y, 0.004) };
  };
  return [stroke(1), stroke(-1)];
}

/** A chemical light stick dropped on the ring: a short glowing tube, lying at `turn` to the spoke at `yaw`. */
function glowStick(yaw: number, turn: number): PartDef {
  const at = P(Math.cos(yaw) * 0.97, Math.sin(yaw) * 0.97, 0.012);
  return { ...tube(-0.034, 0.034, { mat: "glow-green", r: 0.0075, solid: true, caps: "round", turn: { yaw: yaw + turn } }), at };
}

/**
 * The mark round a way out, for a zone of radius 1 (drawn at the zone's own): a ring and four chevrons sprayed on
 * the ground in white, their points toward the middle, and six green light sticks dropped round the ring.
 */
const EXIT_MARK: ModelDef = {
  id: "exit-mark",
  rest: { roll: 0 },
  parts: [
    ring(P(0, 0, 0.004), { mat: "stencil", r: 1, tube: 0.011 }),
    ...[0, 1, 2, 3].flatMap((i) => chevron((i * Math.PI) / 2 + Math.PI / 4)),
    ...[0.2, 1.31, 2.25, 3.4, 4.38, 5.5].map((a, i) => glowStick(a, i % 2 === 0 ? 0.9 : -0.5)),
  ],
};

/** Heist's models, in the registry's order. */
export const HEIST_MODELS: readonly ModelDef[] = [LOCKPICK, KEYS, LOOT_BAG, EXIT_MARK];
