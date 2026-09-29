/**
 * The bolt-action snipers' models (the model atlas, P7b; joined in
 * snipers-models.ts): the SSG 08 and the AWP. Weapon frame: the firing hand's
 * grip at the origin, x along the barrel, y right, z up, the bore 5 cm over the
 * grip. Solid parts, so each reads from above in the hands and from its right
 * side lying on the floor (rolled onto its left: the bolt knob up).
 *
 * - SSG 08: the light scout — a skeleton stock (an open frame of black
 *   aluminium with a grey cheek riser, the sand showing through), a slim action
 *   and forend, a slender scope, a long thin barrel with a small brake.
 * - AWP: the heavy magnum — a long forest-green thumbhole stock (the hole
 *   between the comb and the grip), a cheek piece and a monopod spike under the
 *   butt, a thick action and a bolt with a big black knob, a long forend with the
 *   bipod folded under it, a big scope, a heavy barrel ending in a fat brake.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { bead, barrel, grip, muzzle, rail, scope } from "../model-kit";
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef, RestPose } from "../model-types";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };

/** A bolt: the shroud at the back of the action, the handle out to the right, its knob; all slide back by `travel`. */
function bolt(o: { x0: number; x1: number; r: number; handleX: number; reach: number; knob: number; travel: number; z: number }): PartDef[] {
  const act = { anim: "action" as const, travel: o.travel };
  return [
    tube(o.x0, o.x1, { mat: "gunmetal", r: o.r, z: o.z, solid: true, bevel: 0.003, ...act }),
    // The handle's stem runs from inside the action out to the knob (along y: a tube turned a quarter).
    tube(o.handleX - o.reach / 2, o.handleX + o.reach / 2, { mat: "steel", r: 0.0038, y: 0.012 + o.reach / 2, z: o.z + 0.006, solid: true, turn: { yaw: Math.PI / 2 }, ...act }),
    { ...bead(o.handleX, 0.012 + o.reach + o.knob * 0.55, o.z + 0.006, o.knob, "black"), ...act },
  ];
}

// ------------------------------------------------------------------ SSG 08

export const SSG08_ANCHORS: WeaponGeometry = {
  butt: -0.385,
  muzzle: 0.8,
  bore: 0.05,
  support: { x: 0.26, y: 0, z: 0.008 },
  port: { x: 0.055, y: 0.028, z: 0.05 },
  magWell: { x: 0.085, y: 0, z: -0.028 },
  handle: { x: 0.028, y: 0.057, z: 0.056 },
  travel: 0.085,
  kick: 0.1,
};

const SSG08: ModelDef = {
  id: "ssg08",
  anchors: SSG08_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.045, color: [0.035, 0.036, 0.04] },
  parts: [
    // The skeleton stock: a butt upright with its pad, a top bar under a grey cheek riser, a bottom bar, the hinge.
    box(-0.385, -0.365, { mat: "black", w: 0.019, h: 0.05, z: 0.026, bevel: 0.004 }),
    box(-0.392, -0.383, { mat: "rubber", w: 0.02, h: 0.052, z: 0.026, bevel: 0.003 }),
    box(-0.37, -0.1, { mat: "black", w: 0.011, h: 0.0075, z: 0.066, bevel: 0.003 }),
    box(-0.33, -0.17, { mat: "grey", w: 0.014, h: 0.007, z: 0.079, bevel: 0.004 }),
    box(-0.37, -0.09, { mat: "black", w: 0.011, h: 0.007, z: -0.007, bevel: 0.003, turn: { pitch: 0.075 } }),
    box(-0.11, -0.075, { mat: "black", w: 0.017, h: 0.03, z: 0.035, bevel: 0.004 }),
    ...grip(-0.012, { top: 0.02, len: 0.092, rake: 0.36, w: 0.0128, depth: 0.016, mat: "polymer", detail: true }),
    // The action in its chassis; the bolt; the ten-round box; the trigger guard.
    box(-0.075, 0.16, { mat: "black", w: 0.018, h: 0.016, z: 0.03, bevel: 0.004 }),
    tube(-0.08, 0.152, { mat: "black", r: 0.0142, z: 0.05, solid: true, bevel: 0.003 }),
    ...bolt({ x0: -0.1, x1: -0.08, r: 0.0098, handleX: 0.028, reach: 0.04, knob: 0.0088, travel: 0.085, z: 0.05 }),
    box(0.058, 0.113, { mat: "polymer", w: 0.0105, h: 0.02, z: -0.004, bevel: 0.003, anim: "mag" }),
    box(-0.004, 0.05, { mat: "black", w: 0.005, h: 0.0022, z: 0.004 }),
    // A slim grey forend, a long thin barrel and its small brake.
    box(0.155, 0.42, { mat: "grey", w: 0.018, w1: 0.015, h: 0.016, h1: 0.013, z: 0.036, bevel: 0.006 }),
    box(0.2, 0.4, { mat: "black", w: 0.007, h: 0.003, z: 0.019, bevel: 0.0015, detail: "serrate", n: 20 }),
    ...barrel(0.15, 0.758, { r: 0.0118, r1: 0.0088, z: 0.05 }),
    ...muzzle("brake", 0.752, 0.8, { r: 0.0118, z: 0.05 }),
    // A slender scope on a rail.
    ...rail(-0.07, 0.15, { top: 0.0685, w: 0.0105 }),
    box(-0.03, -0.014, { mat: "black", w: 0.016, h: 0.014, z: 0.08, bevel: 0.003 }),
    box(0.1, 0.116, { mat: "black", w: 0.016, h: 0.014, z: 0.08, bevel: 0.003 }),
    ...scope(-0.09, 0.265, { z: 0.103, r: 0.0148, eye: 0.02, obj: 0.026 }),
  ],
};

// --------------------------------------------------------------------- AWP

export const AWP_ANCHORS: WeaponGeometry = {
  butt: -0.44,
  muzzle: 0.885,
  bore: 0.05,
  support: { x: 0.31, y: 0, z: 0.004 },
  port: { x: 0.07, y: 0.03, z: 0.05 },
  magWell: { x: 0.085, y: 0, z: -0.03 },
  handle: { x: 0.03, y: 0.069, z: 0.056 },
  travel: 0.1,
  kick: 0.13,
};

const AWP: ModelDef = {
  id: "awp",
  anchors: AWP_ANCHORS,
  rest: ON_SIDE,
  held: { len: 0.04, color: [0.035, 0.036, 0.04] },
  parts: [
    // The thumbhole stock: a tall butt (pad, cheek piece, the monopod's spike under it), the comb over the hole and
    // the beam under it that runs forward into the pistol grip.
    box(-0.43, -0.25, { mat: "forest", w: 0.023, w1: 0.021, h: 0.058, h1: 0.05, z: 0.02, bevel: 0.012, round: 0.01 }),
    box(-0.44, -0.428, { mat: "rubber", w: 0.024, h: 0.06, z: 0.02, bevel: 0.004 }),
    box(-0.36, -0.2, { mat: "forest", w: 0.018, h: 0.009, z: 0.08, bevel: 0.005 }),
    box(-0.27, -0.07, { mat: "forest", w: 0.019, h: 0.014, z: 0.058, bevel: 0.006 }),
    box(-0.27, -0.035, { mat: "forest", w: 0.017, h: 0.011, z: -0.047, bevel: 0.005, turn: { pitch: -0.14 } }),
    ...grip(-0.018, { top: 0.03, len: 0.1, rake: 0.2, w: 0.015, depth: 0.019, mat: "forest", detail: true }),
    tube(-0.382, -0.342, { mat: "black", r: 0.0055, z: -0.052, solid: true, turn: { pitch: -Math.PI / 2 } }),
    disc(P(-0.362, 0, -0.074), { mat: "black", r: 0.009, h: 0.003, bevel: 0.0015 }),
    // The action bedded in the stock; the bolt with its big knob; the five-round box; the trigger guard.
    box(-0.07, 0.17, { mat: "forest", w: 0.024, h: 0.019, z: 0.029, bevel: 0.007 }),
    tube(-0.09, 0.17, { mat: "black", r: 0.0172, z: 0.05, solid: true, bevel: 0.003 }),
    ...bolt({ x0: -0.118, x1: -0.09, r: 0.012, handleX: 0.03, reach: 0.05, knob: 0.0125, travel: 0.1, z: 0.05 }),
    box(0.052, 0.118, { mat: "black", w: 0.0125, h: 0.017, z: -0.004, bevel: 0.003, anim: "mag" }),
    box(0.0, 0.05, { mat: "black", w: 0.006, h: 0.0024, z: 0.006 }),
    // The long forend with the bipod folded under it; the heavy barrel and its fat brake.
    box(0.17, 0.47, { mat: "forest", w: 0.026, w1: 0.022, h: 0.022, h1: 0.018, z: 0.034, bevel: 0.009 }),
    box(0.22, 0.45, { mat: "black", w: 0.011, h: 0.0055, z: 0.007, bevel: 0.003 }),
    ...barrel(0.17, 0.82, { r: 0.0162, r1: 0.0128, z: 0.05 }),
    ...muzzle("brake", 0.812, 0.885, { r: 0.0195, z: 0.05 }),
    // A big scope on its rail and rings.
    ...rail(-0.075, 0.175, { top: 0.072, w: 0.0115 }),
    box(-0.028, -0.008, { mat: "black", w: 0.022, h: 0.02, z: 0.092, bevel: 0.003 }),
    box(0.128, 0.148, { mat: "black", w: 0.022, h: 0.02, z: 0.092, bevel: 0.003 }),
    ...scope(-0.105, 0.345, { z: 0.12, r: 0.0188, eye: 0.0255, obj: 0.037 }),
  ],
};

export const BOLT_SNIPER_MODELS: readonly ModelDef[] = [SSG08, AWP];
