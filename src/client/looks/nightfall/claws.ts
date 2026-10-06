/**
 * The Hollow's claws (Nightfall, sim/content/nightfall.ts HOLLOW_CLAWS): their look, their model and their icon (P7a's
 * recipe: a definition, a look, a model).
 *
 * - **In hand** (the `blade` hold, swung as a knife is): three long, hooked talons out of a gaunt fist — dull horn,
 *   dark at the root, its edges worn paler, no steel and nothing that shines; as dark as a held item may be (a held
 *   item keeps the models' night rim, as every gun in hand does: the owner's rule of 2026-10-02 left it to him). No
 *   bright arc off them as they swing.
 * - **Heard**: a blade's draw, its swing (no clatter: they are never dropped).
 * - **Icon**: three raking slashes, the kill feed's mark of a Hollow's kill.
 *
 * APPEND ONLY.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, P } from "../model-parts";
import type { MaterialDef, ModelDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

/** Horn: a talon's dull keratin, darker at the root, its edges worn paler. */
export const TALON: MaterialDef = { id: "talon", albedo: [0.15, 0.125, 0.09], spec: 0.28, gloss: 22, finish: "plain", wear: 0.4, wearTo: [0.36, 0.31, 0.22], glow: [0, 0, 0], grain: 0 };
/** The fist they grow from: grey, bloodless skin. */
export const HOLLOW_SKIN: MaterialDef = { id: "hollow-skin", albedo: [0.2, 0.2, 0.19], spec: 0.08, gloss: 8, finish: "plain", wear: 0.2, wearTo: [0.28, 0.27, 0.25], glow: [0, 0, 0], grain: 0 };

/** Where the hands hold them and the swing's anchors: a knife's, the points a little shorter. */
const ANCHORS: WeaponGeometry = { butt: -0.05, muzzle: 0.17, bore: 0, support: null, port: P(0.05, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 };

/** One talon: from the knuckle at (y) out along x, turned `yaw` off straight, tapering to a hooked point. */
const talon = (y: number, yaw: number, len: number) => [
  box(0.005, 0.005 + len * 0.55, { mat: "talon", w: 0.0062, w1: 0.0042, y, z: 0.004, turn: { yaw }, bevel: 0.002 }),
  box(0.005 + len * 0.5, 0.005 + len, { mat: "talon", w: 0.0045, w1: 0, y: y + yaw * len * 0.5, z: 0.004, turn: { yaw: yaw * 1.6 }, bevel: 0.0015, curve: true }),
];

const CLAWS_MODEL: ModelDef = {
  id: "hollow-claws",
  anchors: ANCHORS,
  rest: { roll: 0 },
  parts: [
    // The fist: knuckles over the grip.
    ball(P(-0.012, 0, 0.004), { mat: "hollow-skin", r: 0.03, ry: 0.034, rz: 0.022 }),
    ...talon(-0.018, -0.2, 0.15),
    ...talon(0, 0, 0.17),
    ...talon(0.018, 0.2, 0.15),
  ],
};

export const NIGHTFALL_MATERIALS: readonly MaterialDef[] = [TALON, HOLLOW_SKIN];
export const NIGHTFALL_MODELS: readonly ModelDef[] = [CLAWS_MODEL];

export const NIGHTFALL_ITEM_LOOKS: readonly ItemLook[] = [
  {
    id: "hollow-claws",
    model: "hollow-claws",
    hold: "blade",
    reload: "none",
    fire: "melee",
    sound: { draw: "blade" },
    icon: "hollow-claws",
    short: "Claws",
  },
];

/** Side-view marks in the kill feed's 64 × 20 frame: three raking slashes, down to the right. */
export const NIGHTFALL_ICONS: readonly IconDef[] = [
  {
    id: "hollow-claws",
    path: [
      "M20 2.6Q31 6.4 41.6 15.2L43.4 14Q33.4 4.4 21 1Z",
      "M26 3.4Q36.6 7.6 46.2 17.6L48 16.4Q38.8 5.6 27 1.8Z",
      "M32 4.2Q42.2 8.8 50.8 19.6L52.6 18.4Q44.2 6.8 33 2.6Z",
    ].join(""),
  },
];
