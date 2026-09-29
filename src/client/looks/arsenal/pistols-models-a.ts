/**
 * The service pistols' models (the model atlas, P7b; the pistols' looks are
 * pistols.ts): the Glock-18's blocky slide on a polymer frame, the USP-S with
 * its long suppressor (and without it: `usp-s-bare`, its other mode), the
 * P2000's rounded compact slide, the P250's big squared guard and slanted
 * nose on a grey grip module, the Five-SeveN's slim slide over a flat dark
 * earth frame and long grip. Real proportions (Glock 17: 186 mm, the USP
 * .45: 200 mm and a 160 mm can), in the weapon frame: the grip at the origin,
 * the bore 47 mm over it.
 */
import { grip, suppressor } from "../model-kit";
import { box, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { anchors, crown, ejectionPort, hammer, magBase, MAG_BLACK, ON_SIDE, sights, slideParts, trigger, triggerGuard, underRail, W } from "./pistol-kit";

/** The slide's height: its centre, and its top (where the sights and the port sit). */
const SLIDE_Z = 0.049;
const SLIDE_TOP = 0.0635;
const BORE = 0.047;

/** Glock-18: the boxy Tenifer slide, rear serrations, the polymer frame and its rail, the square raked guard. */
const GLOCK_TRAVEL = 0.042;
const GLOCK: ModelDef = {
  id: "glock-18",
  anchors: anchors({
    butt: -0.043,
    muzzle: 0.154,
    bore: BORE,
    support: W(-0.004, -0.036, -0.016),
    port: W(0.055, 0.016, 0.058),
    magWell: W(-0.028, 0, -0.058),
    handle: W(-0.014, 0, 0.05),
    travel: GLOCK_TRAVEL,
    kick: 0.055,
  }),
  rest: ON_SIDE,
  held: { len: 0.036, color: MAG_BLACK },
  parts: [
    box(-0.043, 0.144, { mat: "polymer", w: 0.0128, h: 0.0085, z: 0.0265, bevel: 0.003 }),
    underRail(0.09, 0.14, { z: 0.017, w: 0.0092, mat: "polymer" }),
    ...grip(0.0, { top: 0.024, len: 0.096, rake: 0.38, w: 0.0142, depth: 0.0215, mat: "polymer", detail: true }),
    magBase(0.0, { top: 0.024, len: 0.096, rake: 0.38, depth: 0.0215, w: 0.0142, mat: "polymer" }),
    ...triggerGuard(0.018, 0.072, { top: 0.02, bottom: -0.012, w: 0.0066, mat: "polymer", rake: 0.32 }),
    trigger(0.033, { top: 0.0195, len: 0.02, mat: "black" }),
    ...slideParts(-0.036, 0.154, { w: 0.014, h: 0.0145, z: SLIDE_Z, travel: GLOCK_TRAVEL, mat: "black", rear: 0.034, serrations: 9, bevel: 0.0018 }),
    ejectionPort(0.036, 0.074, { top: SLIDE_TOP, y: 0.0042, w: 0.0068, travel: GLOCK_TRAVEL }),
    ...sights(-0.029, 0.148, { top: SLIDE_TOP, travel: GLOCK_TRAVEL }),
    crown(0.15, 0.1555, { r: 0.0066, z: BORE }),
  ],
};

/** The USP's frame, grip, guard, hammer and slide, with or without its can. */
const USP_TRAVEL = 0.044;
function usp(id: string, can: boolean): ModelDef {
  const muzzle = can ? 0.33 : 0.172;
  const parts: PartDef[] = [
    box(-0.045, 0.15, { mat: "polymer", w: 0.013, h: 0.0086, z: 0.0262, bevel: 0.003 }),
    underRail(0.094, 0.146, { z: 0.0168, w: 0.0094, mat: "polymer" }),
    ...grip(0.0, { top: 0.024, len: 0.094, rake: 0.33, w: 0.0148, depth: 0.0222, mat: "polymer", detail: true }),
    magBase(0.0, { top: 0.024, len: 0.094, rake: 0.33, depth: 0.0222, w: 0.0148, mat: "polymer" }),
    ...triggerGuard(0.021, 0.08, { top: 0.02, bottom: -0.013, w: 0.0068, mat: "polymer", rake: 0.12, hook: true }),
    trigger(0.036, { top: 0.0195, len: 0.021, mat: "black" }),
    ...hammer(-0.041, { z: 0.047, mat: "black" }),
    ...slideParts(-0.036, 0.158, { w: 0.0142, h: 0.0148, z: SLIDE_Z, travel: USP_TRAVEL, mat: "black", rear: 0.036, serrations: 8, nose: 0.016, noseH: 0.0112, bevel: 0.0028 }),
    ejectionPort(0.038, 0.077, { top: SLIDE_TOP + 0.0003, y: 0.0042, w: 0.0068, travel: USP_TRAVEL }),
    ...sights(-0.03, 0.15, { top: SLIDE_TOP + 0.0003, travel: USP_TRAVEL, tall: 0.0034 }),
    // The threaded barrel poking out of the slide (the can screws onto it).
    tube(0.155, 0.172, { mat: "gunmetal", r: 0.0072, z: BORE, solid: true, bevel: 0.0012, detail: "ribs", n: 6 }),
  ];
  if (can) {
    // A collar where it meets the barrel, then the long ribbed can with its flat cap and bore.
    parts.push(tube(0.166, 0.176, { mat: "gunmetal", r: 0.0128, z: BORE, solid: true, bevel: 0.0015 }));
    parts.push(...suppressor(0.176, muzzle, { r: 0.0162, z: BORE }));
  } else {
    parts.push(crown(0.1715, 0.1725, { r: 0.0064, z: BORE }));
  }
  return {
    id,
    anchors: anchors({
      butt: -0.047,
      muzzle,
      bore: BORE,
      support: W(-0.004, -0.037, -0.016),
      port: W(0.057, 0.016, 0.058),
      magWell: W(-0.028, 0, -0.06),
      handle: W(-0.015, 0, 0.05),
      travel: USP_TRAVEL,
      kick: 0.05,
    }),
    rest: ON_SIDE,
    // Its magazine in a reload, and its can carried to and from the pouch (a little longer than a magazine).
    held: { len: 0.05, color: MAG_BLACK },
    parts,
  };
}

/** P2000: a compact blued slide with rounded edges and a chamfered nose, a bobbed hammer, the rounded guard. */
const P2000_TRAVEL = 0.04;
const P2000: ModelDef = {
  id: "p2000",
  anchors: anchors({
    butt: -0.042,
    muzzle: 0.144,
    bore: BORE,
    support: W(-0.004, -0.036, -0.016),
    port: W(0.052, 0.016, 0.058),
    magWell: W(-0.026, 0, -0.056),
    handle: W(-0.012, 0, 0.05),
    travel: P2000_TRAVEL,
    kick: 0.06,
  }),
  rest: ON_SIDE,
  held: { len: 0.033, color: MAG_BLACK },
  parts: [
    box(-0.042, 0.134, { mat: "polymer", w: 0.0132, h: 0.0088, z: 0.0262, bevel: 0.0035 }),
    underRail(0.086, 0.13, { z: 0.0166, w: 0.009, mat: "polymer" }),
    ...grip(0.0, { top: 0.024, len: 0.089, rake: 0.3, w: 0.015, depth: 0.022, mat: "polymer", detail: true }),
    magBase(0.0, { top: 0.024, len: 0.089, rake: 0.3, depth: 0.022, w: 0.015, mat: "polymer" }),
    ...triggerGuard(0.02, 0.074, { top: 0.02, bottom: -0.011, w: 0.0066, mat: "polymer", rake: 0.28, thick: 0.003 }),
    trigger(0.035, { top: 0.0195, len: 0.019, mat: "black" }),
    ...hammer(-0.04, { z: 0.047, mat: "black", spur: 0.004 }),
    ...slideParts(-0.034, 0.143, { w: 0.0142, h: 0.0146, z: SLIDE_Z, travel: P2000_TRAVEL, mat: "gunmetal", rear: 0.033, serrations: 7, nose: 0.014, noseH: 0.0105, bevel: 0.0045 }),
    ejectionPort(0.034, 0.07, { top: SLIDE_TOP, y: 0.0036, w: 0.006, travel: P2000_TRAVEL, mat: "steel" }),
    ...sights(-0.028, 0.137, { top: SLIDE_TOP - 0.0006, travel: P2000_TRAVEL }),
    crown(0.14, 0.1445, { r: 0.0064, z: BORE }),
  ],
};

/** P250: a wide black slide with a slanted nose, the grey grip module, a big square guard, no hammer. */
const P250_TRAVEL = 0.043;
const P250: ModelDef = {
  id: "p250",
  anchors: anchors({
    butt: -0.042,
    muzzle: 0.156,
    bore: BORE,
    support: W(-0.004, -0.037, -0.016),
    port: W(0.056, 0.017, 0.059),
    magWell: W(-0.028, 0, -0.06),
    handle: W(-0.013, 0, 0.05),
    travel: P250_TRAVEL,
    kick: 0.065,
  }),
  rest: ON_SIDE,
  held: { len: 0.035, color: MAG_BLACK },
  parts: [
    box(-0.042, 0.146, { mat: "grey", w: 0.0136, h: 0.009, z: 0.026, bevel: 0.003 }),
    underRail(0.094, 0.142, { z: 0.0162, w: 0.0098, mat: "grey" }),
    ...grip(0.0, { top: 0.024, len: 0.092, rake: 0.3, w: 0.0155, depth: 0.0228, mat: "grey", detail: true }),
    magBase(0.0, { top: 0.024, len: 0.092, rake: 0.3, depth: 0.0228, w: 0.0155, mat: "black" }),
    ...triggerGuard(0.02, 0.083, { top: 0.019, bottom: -0.015, w: 0.007, mat: "grey", rake: 0.04, thick: 0.003 }),
    trigger(0.039, { top: 0.019, len: 0.023, mat: "black" }),
    ...slideParts(-0.035, 0.156, { w: 0.0148, h: 0.0152, z: SLIDE_Z + 0.0004, travel: P250_TRAVEL, mat: "black", rear: 0.036, serrations: 8, nose: 0.02, noseH: 0.0085, bevel: 0.0032 }),
    ejectionPort(0.036, 0.075, { top: SLIDE_TOP + 0.0011, y: 0.004, w: 0.0065, travel: P250_TRAVEL }),
    ...sights(-0.03, 0.146, { top: SLIDE_TOP + 0.0011, travel: P250_TRAVEL, rearW: 0.0072 }),
    crown(0.152, 0.1565, { r: 0.0066, z: BORE - 0.001 }),
  ],
};

/** Five-SeveN: a slim, long black slide over a flat dark earth frame, a long grip for the 5.7 round, a hooked guard. */
const FN_TRAVEL = 0.04;
const FIVE_SEVEN: ModelDef = {
  id: "five-seven",
  anchors: anchors({
    butt: -0.045,
    muzzle: 0.17,
    bore: BORE,
    support: W(-0.004, -0.035, -0.016),
    port: W(0.06, 0.015, 0.058),
    magWell: W(-0.03, 0, -0.06),
    handle: W(-0.014, 0, 0.05),
    travel: FN_TRAVEL,
    kick: 0.045,
  }),
  rest: ON_SIDE,
  held: { len: 0.04, color: MAG_BLACK },
  parts: [
    box(-0.045, 0.15, { mat: "tan", w: 0.0122, h: 0.0086, z: 0.0262, bevel: 0.0028 }),
    underRail(0.1, 0.146, { z: 0.0168, w: 0.0086, mat: "tan" }),
    ...grip(0.004, { top: 0.024, len: 0.098, rake: 0.3, w: 0.0128, depth: 0.026, mat: "tan", detail: true }),
    magBase(0.004, { top: 0.024, len: 0.098, rake: 0.3, depth: 0.026, w: 0.0128, mat: "black" }),
    ...triggerGuard(0.028, 0.086, { top: 0.02, bottom: -0.012, w: 0.0062, mat: "tan", rake: 0.3, hook: true }),
    trigger(0.043, { top: 0.0195, len: 0.02, mat: "black" }),
    ...slideParts(-0.035, 0.169, { w: 0.013, h: 0.0142, z: SLIDE_Z, travel: FN_TRAVEL, mat: "black", rear: 0.032, serrations: 10, nose: 0.012, noseH: 0.012, bevel: 0.0022 }),
    ejectionPort(0.042, 0.08, { top: SLIDE_TOP - 0.0003, y: 0.0034, w: 0.0056, travel: FN_TRAVEL }),
    ...sights(-0.029, 0.162, { top: SLIDE_TOP - 0.0003, travel: FN_TRAVEL, rearW: 0.0062 }),
    crown(0.1665, 0.1705, { r: 0.0056, z: BORE }),
  ],
};

export const PISTOL_MODELS_A: readonly ModelDef[] = [GLOCK, usp("usp-s", true), usp("usp-s-bare", false), P2000, P250, FIVE_SEVEN];
