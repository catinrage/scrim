/**
 * The compact SMGs (the model atlas, P7b): the MAC-10, the MP9 and the MP7 —
 * the machine pistols whose magazine goes up through the pistol grip. Solid
 * parts, so each reads from above in the hands and by its profile lying on
 * the floor (on its left side). Anchors in the weapon frame (the grip at the
 * origin): the rig's hands, the effects' muzzle, port and magazine well.
 */
import { barrel, grip, muzzle, rail } from "../model-kit";
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, RestPose } from "../model-types";
import { bar, downGrip, gripMag, port, post, strap, strut, triggerGuard } from "./smgs-kit";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };
const BLACK: readonly [number, number, number] = [0.03, 0.032, 0.035];

// ------------------------------------------------------------------ MAC-10

const MAC_RAKE = 0.14;
const MAC_FOOT = downGrip(0, 0.004, MAC_RAKE, 0.104);

/**
 * The MAC-10: a stamped-steel box, the bore high over a nearly upright grip
 * with the long .45 magazine out of its foot, a stub of threaded barrel, the
 * cocking knob riding a slot on top, the collapsed wire stock's rods along
 * its flanks and its plate at the back, a leather strap looped under the
 * front for the off hand.
 */
const MAC10: ModelDef = {
  id: "mac10",
  anchors: {
    butt: -0.148,
    muzzle: 0.19,
    bore: 0.038,
    support: P(0.105, -0.004, -0.056),
    port: P(0.035, 0.024, 0.048),
    magWell: P(MAC_FOOT.x, 0, MAC_FOOT.z),
    handle: P(0.085, 0, 0.075),
    travel: 0.05,
    kick: 0.045,
  },
  rest: ON_SIDE,
  held: { len: 0.07, color: BLACK },
  parts: [
    // The collapsed stock: its rods in the receiver's lower flanks, the bent-wire butt plate at the back.
    tube(-0.14, 0.09, { mat: "steel", r: 0.0034, y: 0.0262, z: 0.011, solid: true, bevel: 0.001 }),
    tube(-0.14, 0.09, { mat: "steel", r: 0.0034, y: -0.0262, z: 0.011, solid: true, bevel: 0.001 }),
    box(-0.148, -0.138, { mat: "gunmetal", w: 0.03, h: 0.019, z: 0.016, bevel: 0.003 }),
    // The receiver: one steel box, the seam of its two halves, the ejection port, the knob's slot on top.
    box(-0.132, 0.132, { mat: "gunmetal", w: 0.0238, h: 0.033, z: 0.033, bevel: 0.003 }),
    box(-0.13, 0.13, { mat: "black", w: 0.0241, h: 0.0007, z: 0.021, bevel: 0.0004 }),
    port(0.012, 0.062, { side: 0.0238, z: 0.047, h: 0.008 }),
    box(0.03, 0.105, { mat: "black", w: 0.0028, h: 0.0006, z: 0.0662, bevel: 0.0004 }),
    { ...disc(P(0.085, 0, 0.0705), { mat: "gunmetal", r: 0.0078, h: 0.0048, bevel: 0.0015, detail: "knurl", n: 6 }), anim: "action", travel: 0.05 },
    { ...box(0.0795, 0.0905, { mat: "black", w: 0.0016, h: 0.0006, z: 0.0756 }), anim: "action", travel: 0.05 },
    // Sights: a peep at the back, a post between its ears at the front.
    post(-0.112, { base: 0.066, h: 0.009, w: 0.0075, len: 0.004 }),
    post(0.117, { base: 0.066, h: 0.008, w: 0.009, len: 0.004 }),
    post(0.117, { base: 0.066, h: 0.01, w: 0.0015, len: 0.002, mat: "steel" }),
    // The barrel: a threaded stub, its crown and bore.
    tube(0.132, 0.183, { mat: "gunmetal", r: 0.0088, z: 0.038, solid: true, bevel: 0.001, detail: "ribs", n: 14 }),
    ...muzzle("crown", 0.183, 0.19, { r: 0.0082, z: 0.038 }),
    // The strap's lug under the front, and the strap looped from it.
    box(0.097, 0.113, { mat: "gunmetal", w: 0.006, h: 0.005, z: -0.003, bevel: 0.0015 }),
    strap(0.105, -0.031, 0.031, "olive"),
    // The grip (the magazine well), its rubber panels, the long magazine out of its foot.
    ...grip(0, { top: 0.004, len: 0.108, w: 0.0165, rake: MAC_RAKE, depth: 0.022, mat: "gunmetal" }),
    { ...grip(0.002, { top: -0.012, len: 0.08, w: 0.0172, rake: MAC_RAKE, depth: 0.016, mat: "rubber", detail: true })[0]! },
    ...gripMag(0, { top: 0.004, rake: MAC_RAKE, from: 0.07, to: 0.215, depth: 0.034, w: 0.0118, mat: "gunmetal", base: "black" }),
    ...triggerGuard(0.014, 0.076, { bottom: -0.034, top: 0.0, w: 0.005, mat: "gunmetal" }),
  ],
};

// --------------------------------------------------------------------- MP9

const MP9_RAKE = 0.22;
const MP9_FOOT = downGrip(0, 0.006, MP9_RAKE, 0.093);

/**
 * The MP9: a slim polymer machine pistol — the rail along its top, the
 * charging handle's wings at the back, a vertical grip under the nose and
 * one big trigger guard to it from the pistol grip, the magazine out of the
 * grip's foot, the skeletal stock folded out behind.
 */
const MP9: ModelDef = {
  id: "mp9",
  anchors: {
    butt: -0.322,
    muzzle: 0.168,
    bore: 0.044,
    support: P(0.1, -0.004, -0.03),
    port: P(0.03, 0.021, 0.05),
    magWell: P(MP9_FOOT.x, 0, MP9_FOOT.z),
    handle: P(-0.106, 0, 0.064),
    travel: 0.035,
    kick: 0.04,
  },
  rest: ON_SIDE,
  held: { len: 0.06, color: BLACK },
  parts: [
    // The stock, folded out: a bent steel frame — the top strut, the lower one rising to meet it — and its pad.
    strut(-0.305, 0.05, -0.1, 0.05, { r: 0.0045, mat: "black" }),
    strut(-0.305, 0.004, -0.098, 0.018, { r: 0.004, mat: "black" }),
    box(-0.322, -0.304, { mat: "tan", w: 0.019, h: 0.031, z: 0.027, bevel: 0.004 }),
    // The receiver: the upper with its rail, the lower frame, the tapered nose.
    box(-0.1, 0.108, { mat: "polymer", w: 0.0198, h: 0.019, z: 0.046, bevel: 0.004 }),
    box(-0.062, 0.12, { mat: "tan", w: 0.0182, h: 0.012, z: 0.017, bevel: 0.004 }),
    box(0.106, 0.134, { mat: "polymer", w: 0.0165, w1: 0.0125, h: 0.016, h1: 0.012, z: 0.043, bevel: 0.004 }),
    ...rail(-0.088, 0.1, { top: 0.071, w: 0.0105 }),
    port(0.014, 0.056, { side: 0.0198, z: 0.05, h: 0.007 }),
    { ...box(-0.113, -0.098, { mat: "black", w: 0.0215, h: 0.0045, z: 0.061, bevel: 0.0015 }), anim: "action", travel: 0.035 },
    post(-0.078, { base: 0.071, h: 0.008, w: 0.0075, len: 0.005 }),
    post(0.09, { base: 0.071, h: 0.009, w: 0.006, len: 0.004 }),
    // The barrel out of the nose, threaded, and its crown.
    tube(0.134, 0.162, { mat: "gunmetal", r: 0.0075, z: 0.044, solid: true, bevel: 0.001, detail: "ribs", n: 8 }),
    ...muzzle("crown", 0.162, 0.168, { r: 0.0072, z: 0.044 }),
    // The grips: the pistol grip, the vertical one under the nose, the long trigger guard between them.
    ...grip(0, { top: 0.006, len: 0.097, w: 0.0145, rake: MP9_RAKE, depth: 0.017, mat: "tan", detail: true }),
    ...grip(0.101, { top: 0.006, len: 0.072, w: 0.0125, rake: -0.08, depth: 0.014, mat: "tan", detail: true }),
    bar(0.012, -0.03, 0.09, -0.024, { w: 0.0045, h: 0.0028, mat: "tan" }),
    ...gripMag(0, { top: 0.006, rake: MP9_RAKE, from: 0.07, to: 0.172, depth: 0.028, w: 0.0102, mat: "polymer", base: "black" }),
    box(0.028, 0.036, { mat: "black", w: 0.0025, h: 0.009, z: -0.01, bevel: 0.001, turn: { pitch: -0.3 } }),
  ],
};

// --------------------------------------------------------------------- MP7

const MP7_RAKE = 0.26;
const MP7_FOOT = downGrip(0, 0.005, MP7_RAKE, 0.098);

/**
 * The MP7: a tall, stubby PDW — the full-length rail with its flip-up
 * sights, the nose sloping down to a short barrel and its flash hider, the
 * folding foregrip under it, the slim 4.6 mm magazine out of a raked grip,
 * the stock's two rods drawn out behind to a narrow butt plate.
 */
const MP7: ModelDef = {
  id: "mp7",
  anchors: {
    butt: -0.306,
    muzzle: 0.216,
    bore: 0.036,
    support: P(0.126, -0.004, -0.032),
    port: P(0.04, 0.022, 0.052),
    magWell: P(MP7_FOOT.x, 0, MP7_FOOT.z),
    handle: P(-0.112, 0, 0.07),
    travel: 0.04,
    kick: 0.04,
  },
  rest: ON_SIDE,
  held: { len: 0.055, color: BLACK },
  parts: [
    // The stock drawn out: two rods from the receiver's rear flanks, the butt plate.
    tube(-0.292, -0.09, { mat: "black", r: 0.0046, y: 0.0165, z: 0.03, solid: true, bevel: 0.0012 }),
    tube(-0.292, -0.09, { mat: "black", r: 0.0046, y: -0.0165, z: 0.03, solid: true, bevel: 0.0012 }),
    box(-0.306, -0.29, { mat: "polymer", w: 0.0235, h: 0.029, z: 0.036, bevel: 0.006 }),
    // The receiver: the tall upper, the lower frame, the rear block the rods run into, the sloping nose.
    box(-0.112, 0.124, { mat: "polymer", w: 0.0208, h: 0.024, z: 0.05, bevel: 0.005 }),
    box(-0.05, 0.145, { mat: "polymer", w: 0.019, h: 0.013, z: 0.017, bevel: 0.004 }),
    box(-0.112, -0.05, { mat: "polymer", w: 0.0195, h: 0.012, z: 0.02, bevel: 0.004 }),
    box(0.12, 0.178, { mat: "polymer", w: 0.0188, w1: 0.0145, h: 0.023, h1: 0.012, z: 0.041, bevel: 0.005, turn: { pitch: -0.12 } }),
    ...rail(-0.1, 0.158, { top: 0.081, w: 0.0105 }),
    port(0.018, 0.06, { side: 0.0208, z: 0.052, h: 0.008 }),
    { ...box(-0.121, -0.106, { mat: "black", w: 0.0205, h: 0.0045, z: 0.067, bevel: 0.0015 }), anim: "action", travel: 0.04 },
    post(-0.088, { base: 0.081, h: 0.011, w: 0.0095, len: 0.006 }),
    post(0.146, { base: 0.081, h: 0.012, w: 0.0075, len: 0.005 }),
    // The barrel, and its flash hider.
    ...barrel(0.172, 0.198, { r: 0.0072, z: 0.036 }),
    ...muzzle("hider", 0.196, 0.216, { r: 0.0094, z: 0.036 }),
    // The grips: raked pistol grip, the folding foregrip, the trigger guard between them.
    ...grip(0, { top: 0.005, len: 0.102, w: 0.015, rake: MP7_RAKE, depth: 0.018, mat: "polymer", detail: true }),
    ...grip(0.127, { top: 0.004, len: 0.074, w: 0.012, rake: -0.06, depth: 0.013, mat: "polymer", detail: true }),
    ...triggerGuard(0.012, 0.07, { bottom: -0.03, top: 0.004, w: 0.0045, mat: "polymer" }),
    ...gripMag(0, { top: 0.005, rake: MP7_RAKE, from: 0.075, to: 0.162, depth: 0.026, w: 0.0092, mat: "polymer", base: "black" }),
  ],
};

export const COMPACT_SMG_MODELS: readonly ModelDef[] = [MAC10, MP9, MP7];
