/**
 * The full-size SMGs (the model atlas, P7b): the MP5-SD, the UMP-45, the P90
 * and the PP-Bizon — the magazine ahead of the grip, on top, or under the
 * barrel. Solid parts, read from above in the hands and by their profile on
 * the floor (on the left side); anchors in the weapon frame (grip at the
 * origin) for the rig's hands and the effects.
 */
import { barrel, grip, magazine, muzzle, rail, redDot } from "../model-kit";
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, RestPose } from "../model-types";
import { bar, port, post, strut, triggerGuard } from "./smgs-kit";

const ON_SIDE: RestPose = { roll: Math.PI / 2 };
const BLACK: readonly [number, number, number] = [0.03, 0.032, 0.035];
/** A knob turned to stick out sideways (a cocking handle). */
const SIDEWAYS = { yaw: Math.PI / 2 } as const;
/** A drum turned so its axis runs across the gun (a diopter sight). */
const ACROSS = { yaw: 0, pitch: 0, roll: Math.PI / 2 } as const;

// ------------------------------------------------------------------ MP5-SD

/**
 * The MP5-SD: the fat, matte suppressor from the receiver to the muzzle —
 * its slim handguard over the rear half, the cocking tube and the hooded
 * front sight riding on it —, the round-topped steel receiver with the drum
 * sight at the back, the curved magazine ahead of the grip, the handle out on
 * the left for the slap, the retractable stock drawn out on two struts.
 */
const MP5SD: ModelDef = {
  id: "mp5sd",
  anchors: {
    butt: -0.352,
    muzzle: 0.442,
    bore: 0.04,
    support: P(0.232, -0.005, 0.01),
    port: P(0.062, 0.021, 0.052),
    magWell: P(0.079, 0, -0.012),
    handle: P(0.2, -0.036, 0.074),
    travel: 0.05,
    kick: 0.04,
  },
  rest: ON_SIDE,
  held: { len: 0.07, color: BLACK },
  parts: [
    // The retractable stock drawn out: two struts, the butt frame and its rubber pad.
    tube(-0.335, -0.085, { mat: "black", r: 0.0045, y: 0.0165, z: 0.038, solid: true, bevel: 0.0012 }),
    tube(-0.335, -0.085, { mat: "black", r: 0.0045, y: -0.0165, z: 0.038, solid: true, bevel: 0.0012 }),
    box(-0.346, -0.332, { mat: "black", w: 0.021, h: 0.043, z: 0.028, bevel: 0.004 }),
    box(-0.352, -0.345, { mat: "rubber", w: 0.02, h: 0.041, z: 0.028, bevel: 0.003 }),
    // The receiver: round-topped steel, the trigger group under it, the magazine well, the port.
    box(-0.092, 0.162, { mat: "black", w: 0.0198, h: 0.023, z: 0.046, bevel: 0.009 }),
    box(-0.052, 0.032, { mat: "polymer", w: 0.0168, h: 0.011, z: 0.013, bevel: 0.004 }),
    box(0.052, 0.104, { mat: "black", w: 0.0158, h: 0.012, z: 0.014, bevel: 0.003 }),
    port(0.04, 0.086, { side: 0.0198, z: 0.052, h: 0.007 }),
    // The drum sight at the back, the cocking tube along the top, its handle out on the left, the hooded front sight.
    box(-0.088, -0.06, { mat: "black", w: 0.0105, h: 0.006, z: 0.07, bevel: 0.002 }),
    { ...disc(P(-0.074, 0, 0.08), { mat: "black", r: 0.0112, h: 0.0105, bevel: 0.002 }), turn: ACROSS },
    tube(0.13, 0.268, { mat: "black", r: 0.0092, z: 0.073, solid: true, bevel: 0.002 }),
    tube(0.195, 0.205, { mat: "black", r: 0.0042, y: -0.024, z: 0.074, solid: true, turn: SIDEWAYS }),
    { ...tube(0.195, 0.205, { mat: "steel", r: 0.0055, y: -0.034, z: 0.074, solid: true, turn: SIDEWAYS }), round: 1 },
    post(0.259, { base: 0.078, h: 0.014, w: 0.0085, len: 0.009 }),
    // The suppressor: the ribbed handguard over its rear, the joint, the long can and its front cap.
    tube(0.158, 0.302, { mat: "polymer", r: 0.0272, r1: 0.0262, z: 0.04, solid: true, bevel: 0.004, detail: "ribs", n: 9 }),
    tube(0.298, 0.306, { mat: "black", r: 0.0266, z: 0.04, solid: true, bevel: 0.0015 }),
    tube(0.306, 0.437, { mat: "gunmetal", r: 0.0252, z: 0.04, solid: true, bevel: 0.003 }),
    tube(0.435, 0.442, { mat: "gunmetal", r: 0.0238, z: 0.04, solid: true, bevel: 0.002, detail: "bore", param: 0.0062 }),
    // The grip, the trigger guard, the curved magazine.
    ...grip(0, { top: 0.006, len: 0.1, w: 0.0145, rake: 0.3, depth: 0.017, mat: "polymer", detail: true }),
    ...triggerGuard(0.012, 0.05, { bottom: -0.024, top: 0.004, w: 0.0045, mat: "polymer" }),
    ...magazine(0.079, { top: 0.004, len: 0.162, depth: 0.03, w: 0.0105, curve: 0.38, mat: "black" }),
  ],
};

// ------------------------------------------------------------------ UMP-45

/**
 * The UMP-45: a boxy polymer receiver with its flat top rail, a rail down
 * the right of the nose, the short barrel out of it, the fat straight .45
 * magazine (smoked polymer) ahead of the grip, the handle on the left, and
 * the skeletal stock folded out — a frame of two bars to its butt.
 */
const UMP45: ModelDef = {
  id: "ump45",
  anchors: {
    butt: -0.362,
    muzzle: 0.27,
    bore: 0.042,
    support: P(0.172, -0.005, 0.006),
    port: P(0.05, 0.023, 0.055),
    magWell: P(0.086, 0, -0.012),
    handle: P(0.168, -0.034, 0.064),
    travel: 0.05,
    kick: 0.05,
  },
  rest: ON_SIDE,
  held: { len: 0.075, color: BLACK },
  parts: [
    // The skeletal stock: its top and bottom bars, the hinge block, the butt and its pad.
    bar(-0.338, 0.058, -0.1, 0.058, { w: 0.0105, h: 0.0085, mat: "polymer", bevel: 0.003 }),
    bar(-0.338, -0.004, -0.085, 0.012, { w: 0.0095, h: 0.0075, mat: "polymer", bevel: 0.003 }),
    box(-0.112, -0.098, { mat: "black", w: 0.0175, h: 0.02, z: 0.04, bevel: 0.003 }),
    box(-0.356, -0.334, { mat: "polymer", w: 0.021, h: 0.042, z: 0.027, bevel: 0.005 }),
    box(-0.362, -0.355, { mat: "rubber", w: 0.02, h: 0.04, z: 0.027, bevel: 0.003 }),
    // The receiver: the tall upper, its nose, the lower with the magazine well, the rails, the port.
    box(-0.1, 0.12, { mat: "grey", w: 0.0222, h: 0.026, z: 0.05, bevel: 0.005 }),
    box(0.118, 0.232, { mat: "grey", w: 0.0205, h: 0.022, h1: 0.017, z: 0.046, bevel: 0.005 }),
    box(-0.062, 0.114, { mat: "grey", w: 0.0195, h: 0.013, z: 0.014, bevel: 0.004 }),
    ...rail(-0.084, 0.228, { top: 0.083, w: 0.0105 }),
    box(0.138, 0.222, { mat: "black", w: 0.0028, h: 0.0072, y: 0.0206, z: 0.045, bevel: 0.001, detail: "serrate", n: 8 }),
    port(0.028, 0.078, { side: 0.0222, z: 0.056, h: 0.009 }),
    // The sights on the rail, the charging handle out on the left.
    post(-0.066, { base: 0.083, h: 0.013, w: 0.011, len: 0.009 }),
    post(0.214, { base: 0.083, h: 0.012, w: 0.0085, len: 0.006 }),
    tube(0.163, 0.173, { mat: "black", r: 0.0042, y: -0.026, z: 0.064, solid: true, turn: SIDEWAYS }),
    { ...tube(0.163, 0.173, { mat: "polymer", r: 0.006, y: -0.036, z: 0.064, solid: true, turn: SIDEWAYS }), round: 1 },
    // The barrel out of the nose, threaded, and its crown.
    tube(0.232, 0.262, { mat: "gunmetal", r: 0.0086, z: 0.042, solid: true, bevel: 0.001, detail: "ribs", n: 8 }),
    ...muzzle("crown", 0.262, 0.27, { r: 0.0084, z: 0.042 }),
    // The grip, the big trigger guard, the straight magazine.
    ...grip(0, { top: 0.004, len: 0.102, w: 0.0158, rake: 0.3, depth: 0.019, mat: "grey", detail: true }),
    ...triggerGuard(0.01, 0.058, { bottom: -0.03, top: 0.004, w: 0.006, mat: "grey" }),
    ...magazine(0.087, { top: 0.002, len: 0.158, depth: 0.036, w: 0.0128, mat: "smoke" }),
  ],
};

// --------------------------------------------------------------------- P90

/**
 * The P90: a bullpup shell — the butt far behind the grip, the thumbhole
 * loop of the grip and the hand stop under the front, the short barrel out
 * of the nose — and on top the 50-round magazine, smoked plastic showing
 * its brass rounds lying across it, under the sight housing's reflex window.
 */
const P90: ModelDef = {
  id: "p90",
  anchors: {
    butt: -0.312,
    muzzle: 0.205,
    bore: 0.03,
    support: P(0.12, -0.005, -0.03),
    port: P(-0.045, 0.02, -0.018),
    magWell: P(-0.02, 0, 0.085),
    handle: P(0.12, -0.03, 0.046),
    travel: 0.04,
    kick: 0.035,
  },
  rest: ON_SIDE,
  held: { len: 0.1, color: [0.05, 0.05, 0.055] },
  parts: [
    // The shell, one piece: its top level under the magazine, its belly deep at the butt and sweeping up toward the
    // thumbhole (a box tapered and pitched so the two cancel on top); the butt's pad; the nose tapering to the barrel.
    box(-0.305, 0.14, { mat: "polymer", w: 0.0265, h: 0.0555, h1: 0.026, z: 0.0253, bevel: 0.014, turn: { pitch: 0.0662 } }),
    box(-0.313, -0.303, { mat: "rubber", w: 0.0255, h: 0.054, z: 0.0105, bevel: 0.006 }),
    box(0.136, 0.186, { mat: "polymer", w: 0.0215, w1: 0.0145, h: 0.022, h1: 0.012, z: 0.034, bevel: 0.007 }),
    // The thumbhole loop: the shell under the trigger, the grip, the hand stop raked forward under the nose, the thick
    // bar joining their feet — and the trigger in the opening.
    box(0.008, 0.124, { mat: "polymer", w: 0.0245, h: 0.0185, z: -0.0025, bevel: 0.008 }),
    ...grip(0, { top: 0.012, len: 0.095, w: 0.0165, rake: 0.2, depth: 0.019, mat: "polymer", detail: true }),
    ...grip(0.116, { top: 0.012, len: 0.082, w: 0.0168, rake: -0.36, depth: 0.024, mat: "polymer" }),
    bar(-0.026, -0.076, 0.152, -0.058, { w: 0.016, h: 0.012, mat: "polymer", bevel: 0.006 }),
    box(0.04, 0.047, { mat: "black", w: 0.0025, h: 0.011, z: -0.03, bevel: 0.001, turn: { pitch: -0.3 } }),
    // The barrel and its flash hider, the charging handles either side of the nose.
    ...barrel(0.182, 0.19, { r: 0.0078, z: 0.03 }),
    ...muzzle("hider", 0.188, 0.205, { r: 0.0098, z: 0.03 }),
    { ...box(0.112, 0.128, { mat: "black", w: 0.0295, h: 0.004, z: 0.047, bevel: 0.0015 }), anim: "action", travel: 0.04 },
    // The magazine on top: smoked plastic, its brass rounds lying across it seen through the top.
    box(-0.205, 0.172, { mat: "smoke", w: 0.0232, h: 0.0115, z: 0.0775, bevel: 0.004, anim: "mag" }),
    box(-0.195, 0.16, { mat: "brass", w: 0.0165, h: 0.0035, z: 0.0862, bevel: 0.0015, detail: "serrate", n: 46, anim: "mag" }),
    box(-0.195, 0.16, { mat: "brass", w: 0.0005, h: 0.0068, y: 0.0231, z: 0.0775, bevel: 0.0003, detail: "serrate", n: 46, anim: "mag" }),
    // The sight housing over the magazine's front, its reflex window.
    box(0.052, 0.14, { mat: "polymer", w: 0.0175, h: 0.0115, z: 0.1, bevel: 0.005 }),
    ...redDot(0.07, 0.122, { z: 0.113, r: 0.0105, base: 0.1 }),
  ],
};

// ---------------------------------------------------------------- PP-Bizon

/**
 * The PP-Bizon: an AK's stamped receiver and dust cover with the charging
 * handle on the right, the long helical magazine slung under the barrel
 * (its ribs are the helix), the barrel and its slanted compensator over it,
 * the front sight on its block, and the AKS-style skeleton stock unfolded.
 */
const BIZON: ModelDef = {
  id: "bizon",
  anchors: {
    butt: -0.372,
    muzzle: 0.386,
    bore: 0.043,
    support: P(0.23, -0.004, -0.036),
    port: P(0.07, 0.021, 0.055),
    magWell: P(0.12, 0, -0.034),
    handle: P(0.118, 0.032, 0.052),
    travel: 0.06,
    kick: 0.04,
  },
  rest: ON_SIDE,
  held: { len: 0.1, color: BLACK },
  parts: [
    // The skeleton stock: its upper strut, the lower one, the butt plate.
    strut(-0.36, 0.05, -0.068, 0.05, { r: 0.0048, mat: "black" }),
    strut(-0.36, -0.018, -0.07, 0.016, { r: 0.0048, mat: "black" }),
    box(-0.372, -0.358, { mat: "black", w: 0.018, h: 0.043, z: 0.017, bevel: 0.003 }),
    // The receiver, its ribbed dust cover, the charging handle on the right, the rear sight block.
    box(-0.072, 0.178, { mat: "black", w: 0.0188, h: 0.024, z: 0.035, bevel: 0.003 }),
    box(-0.072, 0.134, { mat: "black", w: 0.0172, h: 0.0075, z: 0.062, bevel: 0.007 }),
    port(0.044, 0.1, { side: 0.0188, z: 0.047, h: 0.007 }),
    { ...tube(0.108, 0.122, { mat: "gunmetal", r: 0.0048, y: 0.027, z: 0.052, solid: true, turn: SIDEWAYS }), round: 1, anim: "action", travel: 0.06 },
    post(0.142, { base: 0.058, h: 0.013, w: 0.011, len: 0.01 }),
    // The barrel over the magazine, its upper guard, the front sight block and the compensator.
    box(0.178, 0.262, { mat: "polymer", w: 0.0158, h: 0.011, z: 0.05, bevel: 0.004 }),
    ...barrel(0.262, 0.348, { r: 0.0085, z: 0.043 }),
    box(0.316, 0.334, { mat: "black", w: 0.0115, h: 0.02, z: 0.052, bevel: 0.003 }),
    ...muzzle("brake", 0.346, 0.386, { r: 0.0118, z: 0.043 }),
    // The helical magazine: its feed block at the trigger guard, the long ribbed cylinder, its front cap.
    box(-0.004, 0.06, { mat: "olive", w: 0.018, h: 0.018, z: 0.004, bevel: 0.004, anim: "mag" }),
    tube(0.02, 0.352, { mat: "olive", r: 0.0262, z: -0.006, solid: true, bevel: 0.004, detail: "ribs", n: 17, anim: "mag" }),
    tube(0.35, 0.36, { mat: "black", r: 0.0235, z: -0.006, solid: true, bevel: 0.003, anim: "mag" }),
    // The grip, the stamped trigger guard.
    ...grip(0, { top: 0.008, len: 0.097, w: 0.0145, rake: 0.32, depth: 0.017, mat: "polymer", detail: true }),
    ...triggerGuard(0.01, 0.052, { bottom: -0.022, top: 0.008, w: 0.004, mat: "black" }),
  ],
};

export const FULL_SMG_MODELS: readonly ModelDef[] = [MP5SD, UMP45, P90, BIZON];
