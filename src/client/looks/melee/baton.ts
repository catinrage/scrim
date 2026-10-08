/**
 * The baton's look, model and icon (the item: sim/content/melee.ts BATON).
 *
 * A police officer's friction-lock extendable baton, drawn open (flicked out as it is raised): a black rubber grip
 * ribbed for the hand with a rounded end cap, then three telescoping shafts of black-chromed steel, each thinner than
 * the last, a bright steel collar where each locks into the one before, and the solid steel tip that does the work.
 * Its tubes are flat (round by their normals), as the blades' parts are: raised overhead for the heavy blow, a solid
 * tube in the hand is drawn by its footprint along the axis facing the camera — end on, a row of discs.
 * Drawn a third stouter than life (its length true), so it reads as a rod at play zoom, as the flashlight is drawn
 * larger on the shoulder; its shafts in a black chrome of its own that keeps its black where a thin rod is all edge
 * (gunmetal's worn edges turn it silver). In the right hand as the knife is held (`blade`);
 * swung as a baton (rig/swings.ts: a quick forehand strike, an overhead blow after its wind-up), with a faint steel
 * streak off the tip; its blows are a club's (`club`: a thud, a clack on armour and walls — audio/synth-baton.ts). On
 * the floor it lies open on its side.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, P, tube } from "../model-parts";
import type { MaterialDef, ModelDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

/** Along the baton (m, the grip's hand at 0): the end cap, the grip's front, the three shafts' fronts, the tip. */
const B = { cap: -0.125, grip: 0.045, collar: 0.058, s1: 0.205, s2: 0.338, s3: 0.44, tip: 0.452 } as const;

const ANCHORS: WeaponGeometry = { butt: B.cap, muzzle: B.tip + 0.012, bore: 0, support: null, port: P(0.05, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

/** Black chrome: near-black, a hard mirror highlight, little edge wear (a rod is all edge). */
const BLACK_CHROME: MaterialDef = {
  id: "black-chrome",
  albedo: [0.016, 0.017, 0.02],
  spec: 0.95,
  gloss: 72,
  finish: "metal",
  wear: 0.1,
  wearTo: [0.26, 0.27, 0.29],
  glow: [0, 0, 0],
  grain: 380,
};

/** Its materials: appended to the atlas's after the armours' (client/looks/models.ts). */
export const BATON_MATERIALS: readonly MaterialDef[] = [BLACK_CHROME];

export const BATON_MODEL: ModelDef = {
  id: "baton",
  anchors: ANCHORS,
  rest: { roll: 0 },
  parts: [
    // The end cap, rounded, and the ribbed rubber grip.
    tube(B.cap, B.cap + 0.016, { mat: "black", r: 0.0182, caps: "round", bevel: 0.005 }),
    tube(B.cap + 0.014, B.grip, { mat: "rubber", r: 0.0178, r1: 0.017, bevel: 0.004, detail: "ribs", n: 14 }),
    // The grip's collar, then the shafts, each locked into the last at a bright collar.
    tube(B.grip, B.collar, { mat: "steel", r: 0.0162, bevel: 0.0025 }),
    tube(B.collar, B.s1, { mat: "black-chrome", r: 0.0146, r1: 0.014, bevel: 0.0025 }),
    tube(B.s1, B.s1 + 0.008, { mat: "steel", r: 0.0143, bevel: 0.002 }),
    tube(B.s1 + 0.008, B.s2, { mat: "black-chrome", r: 0.0122, r1: 0.0117, bevel: 0.002 }),
    tube(B.s2, B.s2 + 0.007, { mat: "steel", r: 0.012, bevel: 0.0018 }),
    tube(B.s2 + 0.007, B.s3, { mat: "black-chrome", r: 0.0099, r1: 0.0095, bevel: 0.0018 }),
    // The tip: a steel knob.
    ball(P(B.tip, 0, 0), { mat: "steel", r: 0.0168, bevel: 0.004 }),
  ],
};

export const BATON_MODELS: readonly ModelDef[] = [BATON_MODEL];

export const BATON_LOOK: ItemLook = {
  id: "baton",
  model: "baton",
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "club",
  swing: "baton",
  // A faint streak of steel off the tip as it whips round: the swing read at a glance, dimmer than a blade's edge.
  trail: { color: [1.5, 1.55, 1.7], width: 0.02, life: 0.12 },
  sound: { draw: "baton", clatter: 0.7, swing: "baton" },
  icon: "baton",
};

/**
 * Side on, the tip to the right (the kill feed's 64 × 20 frame): the end cap, the ribbed grip, its collar, the three
 * shafts stepping down with a collar at each joint, the round steel tip. Edge to edge (even-odd).
 */
export const BATON_ICON: IconDef = {
  id: "baton",
  path: [
    "M3 7.6Q3 6.4 4.2 6.4H6V13.6H4.2Q3 13.6 3 12.4Z",
    "M6 6.6H20V13.4H6Z",
    "M8.6 7.6H9.4V12.4H8.6ZM11.2 7.6H12V12.4H11.2ZM13.8 7.6H14.6V12.4H13.8ZM16.4 7.6H17.2V12.4H16.4Z",
    "M20 7.2H22.4V12.8H20Z",
    "M22.4 7.9H38V12.1H22.4Z",
    "M38 7.5H39.4V12.5H38Z",
    "M39.4 8.4H50.6V11.6H39.4Z",
    "M50.6 8.1H51.8V11.9H50.6Z",
    "M51.8 8.8H57.3V11.2H51.8Z",
    "M59.6 7.7A2.3 2.3 0 1 1 59.6 12.3A2.3 2.3 0 1 1 59.6 7.7Z",
  ].join(""),
};
