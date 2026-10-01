/**
 * Heist's models (P7b's parts; the atlas holds 64 materials, so each is made
 * of the ones there are): the thief's picks and the guard's keys — small
 * things, read from above — in the weapon frame (x forward from the hand, y
 * right, z up, m).
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";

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

/** Heist's models, in the registry's order. */
export const HEIST_MODELS: readonly ModelDef[] = [LOCKPICK, KEYS];
