/** A forged club hammer: broad steel faces, a hickory shaft and a ribbed rubber grip. */
import { box, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

export const HAMMER_MODEL: ModelDef = {
  id: "hammer",
  anchors: { butt: -0.12, muzzle: 0.4, bore: 0, support: null, port: P(0, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 },
  rest: { roll: 0 },
  parts: [
    tube(-0.125, -0.105, { mat: "black", r: 0.027, caps: "round", bevel: 0.004 }),
    tube(-0.11, 0.065, { mat: "rubber", r: 0.024, r1: 0.021, detail: "ribs", n: 12, bevel: 0.003 }),
    tube(0.06, 0.34, { mat: "wood", r: 0.021, r1: 0.017, bevel: 0.003 }),
    tube(0.255, 0.3, { mat: "black", r: 0.024, bevel: 0.002 }),
    box(0.29, 0.405, { mat: "gunmetal", w: 0.09, h: 0.04, bevel: 0.01, round: 0.01 }),
    box(0.295, 0.40, { mat: "steel", y: -0.095, w: 0.014, h: 0.045, bevel: 0.004 }),
    box(0.295, 0.40, { mat: "steel", y: 0.095, w: 0.014, h: 0.045, bevel: 0.004 }),
    box(0.31, 0.38, { mat: "black", w: 0.012, z: 0.043, bevel: 0.002 }),
    box(0.32, 0.37, { mat: "wood", w: 0.008, z: 0.045, bevel: 0.001 }),
  ],
};

export const HAMMER_LOOK: ItemLook = {
  id: "hammer", model: "hammer", hold: "blade", holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none", fire: "club", swing: "machete",
  trail: { color: [1.35, 1.25, 0.9], width: 0.04, life: 0.14 },
  sound: { draw: "rifle", clatter: 1.1, swing: "bash" }, icon: "hammer",
};

export const HAMMER_ICON: IconDef = {
  id: "hammer",
  path: "M5 8H43V12H5Q3 10 5 8ZM44 2H57Q59 2 59 4V16Q59 18 57 18H44ZM42 3H45V17H42ZM57 3H61V17H57ZM8 8H20V12H8Z",
};
