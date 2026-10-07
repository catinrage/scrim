/**
 * The flashlight's look, model and icon (the item: sim/content/items-equipment.ts FLASHLIGHT; its light:
 * sim/lamp.ts, drawn by client/rig/lamp-light.ts).
 *
 * A tactical lamp on the front of the left shoulder strap, read from above first: a short body in olive drab (it
 * reads against a dark uniform and on the ground) on its black strap clip, the black head flaring out with its
 * cooling fins to a bright steel bezel, the lens set in it — pale glass that
 * catches the light while it is off, burning while it is on (the draw's `light` channel) —, the rubber switch on top
 * by the tail. It rides the left shoulder (`worn`: the rig's `shoulderL`) pointing where the body faces, pitched down
 * as its light is; on the floor it lies on its clip. Never held: worn equipment, switched by F.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { FLASHLIGHT_LAMP } from "../../../sim/content/items-equipment";
import { box, P, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import type { IconDef, ItemLook } from "../types";

/** The lens's distance ahead of the model's origin (m, the model's own size): where its light leaves it (its anchors' muzzle). */
export const LAMP_LENS = 0.05;

/** Drawn this much larger than life, so a 9 cm lamp reads on a body at play zoom. */
const SCALE = 1.35;

const ANCHORS: WeaponGeometry = { butt: -0.045, muzzle: LAMP_LENS, bore: 0, support: null, port: P(0, 0, 0.02), magWell: P(0, 0, 0), handle: P(0, 0, 0.02), travel: 0, kick: 0 };

export const FLASHLIGHT_MODEL: ModelDef = {
  id: "flashlight",
  anchors: ANCHORS,
  // On the floor: on its clip, the lens forward.
  rest: { roll: 0 },
  parts: [
    // The strap clip under it: a flat polymer plate, wider than the body.
    box(-0.04, 0.006, { mat: "black", w: 0.018, h: 0.005, z: -0.017, round: 0.005, bevel: 0.003 }),
    // The tail cap and the body.
    tube(-0.045, -0.036, { mat: "rubber", r: 0.0135, solid: true, bevel: 0.003 }),
    tube(-0.036, 0.016, { mat: "od-green", r: 0.0145, solid: true, bevel: 0.002, detail: "ribs", n: 4 }),
    // The head: flaring out over its fins to the bezel.
    tube(0.016, 0.04, { mat: "black", r: 0.0145, r1: 0.0195, solid: true, bevel: 0.002, detail: "ribs", n: 3 }),
    tube(0.04, LAMP_LENS - 0.001, { mat: "steel", r: 0.0205, solid: true, bevel: 0.0025 }),
    // The lens in the bezel: catches the light off, burns on.
    tube(LAMP_LENS - 0.006, LAMP_LENS, { mat: "light", r: 0.0165, solid: true, anim: "light" }),
    // The switch on top, by the tail.
    box(-0.03, -0.014, { mat: "rubber", w: 0.006, h: 0.0035, z: 0.0145, bevel: 0.002 }),
  ],
};

/**
 * A guard's duty flashlight (its stronger lamp: sim/content/items-equipment.ts DUTY_FLASHLIGHT): the same lamp on the
 * same strap in duty black, its head and bezel wider round a bigger lens.
 */
export const DUTY_FLASHLIGHT_MODEL: ModelDef = {
  id: "duty-flashlight",
  anchors: ANCHORS,
  rest: { roll: 0 },
  parts: [
    box(-0.04, 0.006, { mat: "black", w: 0.018, h: 0.005, z: -0.019, round: 0.005, bevel: 0.003 }),
    tube(-0.045, -0.036, { mat: "rubber", r: 0.0135, solid: true, bevel: 0.003 }),
    tube(-0.036, 0.012, { mat: "black", r: 0.0145, solid: true, bevel: 0.002, detail: "ribs", n: 4 }),
    tube(0.012, 0.039, { mat: "gunmetal", r: 0.0145, r1: 0.0225, solid: true, bevel: 0.002, detail: "ribs", n: 3 }),
    tube(0.039, LAMP_LENS - 0.001, { mat: "steel", r: 0.0235, solid: true, bevel: 0.0025 }),
    tube(LAMP_LENS - 0.006, LAMP_LENS, { mat: "light", r: 0.0195, solid: true, anim: "light" }),
    box(-0.03, -0.014, { mat: "rubber", w: 0.006, h: 0.0035, z: 0.0145, bevel: 0.002 }),
  ],
};

export const FLASHLIGHT_MODELS: readonly ModelDef[] = [FLASHLIGHT_MODEL];
/** Appended after the flashlight's, in the items' order. */
export const DUTY_FLASHLIGHT_MODELS: readonly ModelDef[] = [DUTY_FLASHLIGHT_MODEL];

export const FLASHLIGHT_LOOK: ItemLook = {
  id: "flashlight",
  model: "flashlight",
  hold: "grenade",
  reload: "none",
  fire: "none",
  sound: { draw: "grenade", clatter: 0.35 },
  icon: "flashlight",
  short: "Light",
  // On the left shoulder's strap: on top of the shoulder and a little ahead of it, in toward the neck, pointing where
  // the body faces, pitched down as its light is (sim/lamp.ts); its lens is where the light leaves it.
  worn: { on: "shoulderL", at: { x: 0.065, y: 0.025, z: 0.03 }, pitch: -FLASHLIGHT_LAMP.pitch, scale: SCALE, light: true },
};

/** The duty flashlight: worn as the flashlight is, its own model, the flashlight's icon. */
export const DUTY_FLASHLIGHT_LOOK: ItemLook = { ...FLASHLIGHT_LOOK, id: "duty-flashlight", model: "duty-flashlight", short: "Duty light" };

/**
 * Side view, the lens to the right (the kill feed's 64 × 20 frame): the tail cap, the body on its clip, the switch
 * on top, the head flaring out with its fins to the bezel, the lens a slot of light in it. Edge to edge (even-odd).
 */
export const FLASHLIGHT_ICON: IconDef = {
  id: "flashlight",
  path: [
    "M12 7.2H15.6V12.8H12Q11 12.8 11 11.8V8.2Q11 7.2 12 7.2Z",
    "M15.6 6.6H34V13.4H15.6Z",
    "M20 5H25.6V6.6H20Z",
    "M17 14.4H31.6V16.2H17Z",
    "M34 6.6L39 4.4H47V15.6H39L34 13.4Z",
    "M40 6.2H41V13.8H40ZM42.6 5.6H43.6V14.4H42.6Z",
    "M47 3.6H50.6Q51.8 3.6 51.8 4.8V15.2Q51.8 16.4 50.6 16.4H47Z",
    "M48.8 6H50.2V14H48.8Z",
  ].join(""),
};
