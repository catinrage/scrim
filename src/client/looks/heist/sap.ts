/**
 * The thief's sap: its look, model and icon (the item: sim/content/sap.ts).
 *
 * A leather blackjack: a flat strap of black leather for the hand, its edges stitched, swelling ahead into the
 * teardrop of tan leather round its lead shot, a seam down it; a wrist loop of cord behind the grip. Drawn a third
 * stouter than life (its length true) so it reads in the fist at play zoom, as the baton is. In the right hand as a
 * knife is held (`blade`); worked as cuffs from behind are — Fire or E held, the hands at the other's back
 * (rig/work.ts "cuff") — and the dial calls it "Taking down"; the hint says "Hold [E] Take down …".
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

/** Along the sap (m, the grip's hand at 0): the loop's knot, the grip's back, where it swells, its fattest, its nose. */
const S = { knot: -0.12, back: -0.1, swell: 0.05, belly: 0.13, nose: 0.17 } as const;

const ANCHORS: WeaponGeometry = { butt: S.back, muzzle: S.nose, bore: 0, support: null, port: P(0.05, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

const SAP_MODEL: ModelDef = {
  id: "sap",
  anchors: ANCHORS,
  rest: { roll: 0 },
  parts: [
    // The wrist loop behind the grip, and its knot.
    ring(P(S.knot - 0.028, 0, 0), { mat: "black", r: 0.03, tube: 0.0035 }),
    ball(P(S.knot, 0, 0), { mat: "black", r: 0.008 }),
    // The grip: a flat strap of black leather, stitched along its edges.
    tube(S.back, S.swell, { mat: "leather", r: 0.0135, r1: 0.0145, bevel: 0.003, detail: "ribs", n: 9 }),
    // The swell round the shot, its belly, and the nose.
    tube(S.swell, S.belly, { mat: "tan", r: 0.0145, r1: 0.031, bevel: 0.006 }),
    ball(P(S.belly, 0, 0), { mat: "tan", r: 0.031, bevel: 0.006 }),
    tube(S.belly, S.nose, { mat: "tan", r: 0.031, r1: 0.018, caps: "round", bevel: 0.006 }),
    // The seam down the teardrop.
    tube(S.swell + 0.01, S.nose - 0.008, { mat: "leather", r: 0.004, z: 0.026, solid: true }),
  ],
};

export const SAP_MODELS: readonly ModelDef[] = [SAP_MODEL];

export const SAP_LOOK: ItemLook = {
  id: "sap",
  model: "sap",
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "restrain",
  sound: { draw: "blade", clatter: 0.35 },
  icon: "sap",
  short: "Sap",
  channel: { label: "Taking down", work: "cuff", verb: "Take down" },
};

/** Side on, the nose to the right (the kill feed's 64 × 20 frame): the wrist loop, the stitched grip, the teardrop and its seam. */
export const SAP_ICON: IconDef = {
  id: "sap",
  path: [
    "M4 10A5 5 0 1 1 14 10A5 5 0 1 1 4 10ZM6.2 10A2.8 2.8 0 1 0 11.8 10A2.8 2.8 0 1 0 6.2 10Z",
    "M13.4 8.6H30V11.4H13.4Z",
    "M30 8.4Q38 5 46 4.6Q58 4.2 59.6 10Q58 15.8 46 15.4Q38 15 30 11.6Z",
  ].join(""),
};
