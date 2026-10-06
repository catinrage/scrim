/**
 * The binoculars' look, model and icon (the item: sim/content/binoculars.ts).
 *
 * A military 7 × 50 porro pair, read from above first: two olive-drab barrels, their wide objective ends forward and
 * set further apart than the black rubber eyecups (the prism housings' dog-leg between them), the hinge and its focus
 * wheel down the middle, the objective lenses glinting in front. Held in both hands — a hand round each barrel — at
 * the chest, and raised to the eyes while looked through (the rig's `binoculars` hold); looked through, the screen
 * shows a pair of eyepieces' two overlapping circles (`view`), no reticle. Carried and not in the hands, they hang on
 * their strap at the chest (`worn`). Nothing fires (`none`); taken out of the pouch as a grenade is.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

/** The right barrel's axis is the grip (the right hand round it); the left barrel's this far to its left (m). */
const SPAN = 0.072;
/** The objectives sit this much further out than the eyepieces (a porro pair's dog-leg, m). */
const DOGLEG = 0.01;
/** The barrels' axis over the grip (m). */
const AXIS = 0.012;

export const BINOCULAR_ANCHORS: WeaponGeometry = {
  butt: -0.086,
  muzzle: 0.088,
  bore: AXIS,
  // The left hand round the left barrel.
  support: P(0, -SPAN, 0),
  port: P(0, -SPAN / 2, 0.04),
  magWell: P(0, -SPAN / 2, 0),
  handle: P(0, -SPAN / 2, 0.03),
  travel: 0,
  kick: 0,
};

/** One barrel at `y` (its eyepiece's axis), its objective `out` further out: eyecup, eyepiece tube, prism housing, objective, lens. */
function barrelAt(y: number, out: number): PartDef[] {
  const yo = y + out;
  return [
    tube(-0.086, -0.062, { mat: "rubber", r: 0.0175, r1: 0.0205, y, z: AXIS, solid: true, bevel: 0.004 }),
    { ...disc(P(-0.0855, y, AXIS + 0.002), { mat: "glass", r: 0.012, h: 0.001 }), turn: { yaw: 0, pitch: 1.1, roll: 0 } },
    tube(-0.064, -0.035, { mat: "od-green", r: 0.0175, y, z: AXIS, solid: true, bevel: 0.003 }),
    // The prism housing: a rounded block from the eyepiece's line out to the objective's.
    box(-0.04, 0.02, { mat: "od-green", w: 0.026 + Math.abs(out) / 2, h: 0.021, y: y + out / 2, z: AXIS - 0.002, bevel: 0.009, detail: "ribs", n: 5 }),
    tube(0.015, 0.088, { mat: "od-green", r: 0.0245, r1: 0.0265, y: yo, z: AXIS, solid: true, bevel: 0.004 }),
    tube(0.078, 0.088, { mat: "rubber", r: 0.0272, y: yo, z: AXIS, solid: true, bevel: 0.002 }),
    // The objective lens, tipped up out of its bell so it catches the light from above.
    { ...disc(P(0.087, yo, AXIS + 0.004), { mat: "glass", r: 0.0215, h: 0.0012 }), turn: { yaw: 0, pitch: -1.05, roll: 0 } },
  ];
}

export const BINOCULAR_MODEL: ModelDef = {
  id: "binoculars",
  anchors: BINOCULAR_ANCHORS,
  // On the floor: on its belly, the lenses forward.
  rest: { roll: 0 },
  parts: [
    ...barrelAt(0, DOGLEG),
    ...barrelAt(-SPAN, -DOGLEG),
    // The hinge between the barrels, its focus wheel on top near the eyepieces, the strap's lugs either side.
    tube(-0.058, 0.03, { mat: "black", r: 0.0085, y: -SPAN / 2, z: AXIS + 0.004, solid: true, bevel: 0.002 }),
    tube(-0.06, -0.04, { mat: "black", r: 0.0098, y: -SPAN / 2, z: AXIS + 0.011, solid: true, bevel: 0.002, detail: "knurl", n: 10 }),
    box(-0.045, -0.035, { mat: "steel", w: 0.003, h: 0.004, y: 0.028, z: AXIS + 0.008, bevel: 0.001 }),
    box(-0.045, -0.035, { mat: "steel", w: 0.003, h: 0.004, y: -SPAN - 0.028, z: AXIS + 0.008, bevel: 0.001 }),
  ],
};

export const BINOCULAR_MODELS: readonly ModelDef[] = [BINOCULAR_MODEL];

export const BINOCULARS_LOOK: ItemLook = {
  id: "binoculars",
  model: "binoculars",
  hold: "binoculars",
  reload: "none",
  fire: "none",
  sound: { draw: "grenade", clatter: 0.45 },
  icon: "binoculars",
  short: "Bino",
  view: "binoculars",
  // On their strap, flat against the chest, the lenses forward and tipped a little down; centred on the body (the
  // right barrel is the model's origin).
  worn: { on: "belt", at: { x: 0.13, y: SPAN / 2, z: 0.31 }, pitch: -0.35 },
};

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;

/**
 * Side view, the lenses to the right (the kill feed's 64 × 20 frame, as the guns' muzzles): the eyecup, the eyepiece
 * tube, the prism housing standing taller, the objective barrel flaring to its bell, the lens ring a hole in it, the
 * focus wheel on top. Edge to edge (filled even-odd).
 */
export const BINOCULARS_ICON: IconDef = {
  id: "binoculars",
  path: [
    "M14 7.6H19.6V13.2H14Q12.8 13.2 12.8 12V8.8Q12.8 7.6 14 7.6Z",
    "M19.6 7.2H26V13.6H19.6Z",
    "M26 4.4H38Q39.6 4.4 39.6 6V15.6Q39.6 17.2 38 17.2H26Z",
    "M39.6 5.8H48L50.4 4.6V17L48 15.8H39.6Z",
    "M50.4 4.2H52.6V17.4H50.4Z",
    circle(46, 10.8, 2.2),
    "M28.4 2.2H33.6V4.4H28.4Z",
  ].join(""),
};
