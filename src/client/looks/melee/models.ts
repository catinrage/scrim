/**
 * The blades' models (the model atlas, P7b; their looks are looks.ts): the
 * machete, the chainsaw and the gas can that refuels it. In the weapon frame:
 * the firing hand's grip at the origin, x along the blade or the bar, y to the
 * right, z up, in metres, at real sizes.
 *
 * - **Machete**: a 46 cm latin blade of blackened carbon steel, widening to
 *   its tip before it sweeps round to the point, a bright honed edge down its
 *   belly, a darker spine; a walnut grip riveted in brass, a lanyard hole.
 * - **Chainsaw**: an orange two-stroke — the engine's housing with its black
 *   cylinder cover and vents, the rear handle and its throttle, the wrap
 *   handle arching over the top, the chain brake's guard, the clutch cover,
 *   the muffler; a 42 cm bar and its chain, whose links run round it
 *   (anim "chain": the spin value is the chain's run, the heat value its revs).
 * - **Gas can**: a red enamel jerry can with its handle and black spout.
 */
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import type { WeaponGeometry } from "../../rig/holds";

const W = (x: number, y: number, z: number) => ({ x, y, z });

const blade = (butt: number, muzzle: number): WeaponGeometry => ({
  butt,
  muzzle,
  bore: 0,
  support: null,
  port: W(0.05, 0, 0),
  magWell: W(0, 0, 0),
  handle: W(0, 0, 0),
  travel: 0,
  kick: 0,
});

/** The blade's line: its half width at the bolster and where it is widest (the tip's sweep starts there), its tip. */
const M = { root: 0.023, wide: 0.036, sweep: 0.38, tip: 0.5, drop: -0.002 } as const;

/** A flat strip (a bevel, the spine) from (x0, y0) to (x1, y1), `w` half wide, laid `z` over the flat. */
function strip(x0: number, y0: number, x1: number, y1: number, w: number, mat: string, z: number): PartDef {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const c = P((x0 + x1) / 2, (y0 + y1) / 2, z);
  return { ...box(-len / 2, len / 2, { mat, w, z }), at: c, turn: { yaw: Math.atan2(y1 - y0, x1 - x0), pitch: 0, roll: 0 } };
}

export const MACHETE_MODEL: ModelDef = {
  id: "machete",
  anchors: blade(-0.128, M.tip),
  rest: { roll: 0 },
  parts: [
    // The grip: a flared brass-capped butt, two walnut scales, three brass rivets, a lanyard hole.
    box(-0.132, -0.118, { mat: "brass", w: 0.0165, w1: 0.015, bevel: 0.004 }),
    box(-0.12, -0.004, { mat: "wood", w: 0.0152, w1: 0.0138, bevel: 0.006, z: 0.001 }),
    disc(P(-0.106, 0, 0.002), { mat: "black", r: 0.0042 }),
    disc(P(-0.082, 0, 0.002), { mat: "brass", r: 0.0034, bevel: 0.001 }),
    disc(P(-0.052, 0, 0.002), { mat: "brass", r: 0.0034, bevel: 0.001 }),
    disc(P(-0.022, 0, 0.002), { mat: "brass", r: 0.0034, bevel: 0.001 }),
    // The bolster where the tang meets the blade.
    box(-0.006, 0.012, { mat: "steel", w: 0.0168, bevel: 0.002, z: 0.0012 }),
    // The blade: its dark flat widening toward the tip, then the spine sweeping down to the point on the edge's side.
    box(0.01, M.sweep, { mat: "blade-black", w: M.root, w1: M.wide, y: M.drop, bevel: 0.002 }),
    { ...box(M.sweep - 0.004, M.tip, { mat: "blade-black", w: M.wide, w1: 0, y: M.drop - 0.004, bevel: 0.002, curve: true }), turn: { yaw: -0.11, pitch: 0, roll: 0 } },
    // The honed edge down its belly (−y), bright, round into the point; the spine along its back, dark.
    strip(0.02, M.drop - M.root + 0.0035, M.sweep, M.drop - M.wide + 0.0035, 0.0036, "steel", 0.0008),
    strip(M.sweep, M.drop - M.wide + 0.0035, M.tip - 0.012, M.drop - 0.02, 0.0028, "steel", 0.0008),
    strip(0.012, M.drop + M.root - 0.0018, M.sweep, M.drop + M.wide - 0.002, 0.0022, "black", 0.0006),
    // A fuller down the flat, catching the light.
    box(0.05, 0.3, { mat: "gunmetal", w: 0.0025, y: 0.004, z: 0.0015, bevel: 0.0012 }),
  ],
};

/** The chainsaw's bar: its root, its nose, its half width, its height. */
const BAR = { x0: 0.27, x1: 0.71, w: 0.028, z: -0.035 } as const;
/** The chain's links along each edge of the bar: a link every 9 mm. */
const LINKS = Math.round((BAR.x1 - BAR.x0) / 0.009);

export const CHAINSAW_MODEL: ModelDef = {
  id: "chainsaw",
  anchors: {
    butt: -0.15,
    // The bar's nose (the trail and the sparks), at the bar's height.
    muzzle: BAR.x1 + 0.03,
    bore: BAR.z,
    // The off hand on the wrap handle's left.
    support: W(0.19, -0.075, 0.125),
    // The muffler's outlet (the exhaust), the fuel cap on top (the can pours there), the pull cord's grip.
    port: W(0.3, -0.07, -0.01),
    magWell: W(0.09, -0.045, 0.1),
    handle: W(0.05, -0.12, 0.02),
    travel: 0,
    kick: 0,
  },
  // It lies as it stands: on its housing's feet, the bar flat.
  rest: { roll: 0 },
  parts: [
    // The chain round the bar's nose (the bar is laid over its back half).
    ring(P(BAR.x1, 0, BAR.z), { mat: "chain", r: BAR.w + 0.004, tube: 0.0062 }),
    // The rear handle: a black loop off the back of the housing, the orange throttle under it.
    tube(-0.15, 0.02, { mat: "rubber", r: 0.016, z: 0.035, solid: true, bevel: 0.004, caps: "round" }),
    box(-0.1, -0.05, { mat: "saw-orange", w: 0.007, h: 0.012, z: 0.012, bevel: 0.003 }),
    // The engine's housing, its cover on top and the black cylinder cover's vents.
    box(-0.01, 0.29, { mat: "saw-orange", w: 0.095, w1: 0.085, h: 0.1, h1: 0.09, z: -0.045, bevel: 0.022 }),
    box(0.02, 0.24, { mat: "saw-orange", w: 0.075, h: 0.03, z: 0.07, bevel: 0.014 }),
    box(0.07, 0.21, { mat: "black", w: 0.05, h: 0.004, z: 0.1, bevel: 0.004, detail: "ribs", n: 7 }),
    box(-0.005, 0.285, { mat: "paint-black", w: 0.097, w1: 0.087, h: 0.012, z: -0.02, bevel: 0.004 }),
    // The fuel cap (the can pours in there) and the bar oil's cap, the spark plug's boot.
    disc(P(0.09, -0.045, 0.1), { mat: "black", r: 0.017, h: 0.006, bevel: 0.003, detail: "knurl", n: 10 }),
    disc(P(0.045, 0.055, 0.075), { mat: "black", r: 0.016, h: 0.006, bevel: 0.003 }),
    tube(0.22, 0.26, { mat: "grey", r: 0.009, z: 0.1, solid: true, bevel: 0.002 }),
    // The pull cord's grip on the left.
    box(0.035, 0.075, { mat: "black", w: 0.008, h: 0.012, y: -0.108, z: 0.02, bevel: 0.004 }),
    // The clutch cover over the bar's root, on the right; its two bar nuts.
    box(0.16, 0.33, { mat: "black", w: 0.028, h: 0.06, y: 0.078, z: -0.04, bevel: 0.012 }),
    disc(P(0.27, 0.1, -0.02), { mat: "steel", r: 0.007, h: 0.004, bevel: 0.002 }),
    disc(P(0.3, 0.1, -0.02), { mat: "steel", r: 0.007, h: 0.004, bevel: 0.002 }),
    // The muffler on the front, its spark screen.
    box(0.27, 0.31, { mat: "gunmetal", w: 0.045, h: 0.035, y: -0.05, z: -0.02, bevel: 0.006, detail: "grid", n: 6 }),
    // The wrap handle arching over the housing, its feet; the chain brake's guard in front of it.
    { ...tube(-0.105, 0.105, { mat: "black", r: 0.011, solid: true, bevel: 0.003 }), at: P(0.19, 0, 0.125), turn: { yaw: Math.PI / 2, pitch: 0, roll: 0 } },
    box(0.18, 0.2, { mat: "black", w: 0.01, h: 0.06, y: -0.1, z: 0.07, bevel: 0.004 }),
    box(0.18, 0.2, { mat: "black", w: 0.01, h: 0.06, y: 0.1, z: 0.07, bevel: 0.004 }),
    box(0.235, 0.25, { mat: "black", w: 0.095, h: 0.055, z: 0.105, bevel: 0.005, turn: { pitch: -0.35 } }),
    // The bar: bright steel, its rails' groove down the middle, its nose sprocket.
    box(BAR.x0, BAR.x1, { mat: "steel", w: BAR.w, h: 0.004, z: BAR.z, bevel: 0.004, round: BAR.w }),
    box(BAR.x0 + 0.03, BAR.x1 - 0.03, { mat: "gunmetal", w: 0.011, h: 0.0006, z: BAR.z + 0.0042, bevel: 0.003 }),
    disc(P(BAR.x1 - 0.012, 0, BAR.z + 0.004), { mat: "gunmetal", r: 0.012, h: 0.0006, detail: "knurl", n: 6 }),
    // The chain's links along both edges, running out along the left and back along the right.
    box(BAR.x0 - 0.01, BAR.x1, { mat: "chain", w: 0.0062, y: -BAR.w - 0.004, z: BAR.z + 0.001, bevel: 0.002, detail: "serrate", n: LINKS, anim: "chain", travel: 1 }),
    box(BAR.x0 - 0.01, BAR.x1, { mat: "chain", w: 0.0062, y: BAR.w + 0.004, z: BAR.z + 0.001, bevel: 0.002, detail: "serrate", n: LINKS, anim: "chain", travel: -1 }),
  ],
};

/** The refuel's can in the off hand: a 5-litre red jerry can, its handle, its black spout. */
export const GAS_CAN_MODEL: ModelDef = {
  id: "gas-can",
  anchors: blade(-0.08, 0.1),
  rest: { roll: 0 },
  parts: [
    box(-0.08, 0.08, { mat: "paint-red", w: 0.055, h: 0.12, z: -0.1, bevel: 0.012 }),
    box(-0.07, 0.07, { mat: "paint-red", w: 0.035, h: 0.004, z: 0.022, bevel: 0.003, detail: "ribs", n: 3 }),
    box(-0.05, 0.03, { mat: "paint-red", w: 0.012, h: 0.012, z: 0.03, bevel: 0.006 }),
    tube(0.04, 0.13, { mat: "black", r: 0.009, r1: 0.006, z: 0.02, solid: true, bevel: 0.002, turn: { pitch: 0.5 } }),
    ball(P(0.045, 0, 0.022), { mat: "black", r: 0.013 }),
  ],
};

export const BLADE_MODELS: readonly ModelDef[] = [MACHETE_MODEL, CHAINSAW_MODEL, GAS_CAN_MODEL];
