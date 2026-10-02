/**
 * Arcana, batch 1 — space and time: the models (the model atlas, P7b; their looks are space.ts), built from the
 * materials there are (the atlas holds its 64). In the weapon frame: the hand's grip at the origin, x forward, y to
 * the right, z up, in metres, at real sizes.
 *
 * - **Rift Dagger**: a throwing dagger, 37 cm — a brass ring at its pommel, a leather-wrapped grip, a short steel
 *   guard with a rift-blue stone set in it, and a leaf of blackened steel honed bright along both edges, the rift's
 *   light running down its fuller (the portal's blue). Solid, so it reads turning end over end in the air.
 * - **Changeling Bolt**: a sidearm for one hand and a half — a white ceramic barrel banded in brass over a walnut
 *   grip, and at its mouth a fork of two prongs, one tipped in blue light and one in orange, with the charge's bead
 *   between their roots; down its back the two colours cross and cross again, the twist its bolt flies with.
 * - **Backstep Hourglass**: worn, not held — slung across the back on a leather pad, lying on its side so it reads
 *   from overhead: two bulbs of clear glass point to point between brass plates, two brass rails along them, a brass
 *   collar at the waist, and its sand alight — one bulb filled with it from its plate, the last of it funnelling
 *   out of the other (each bulb is glass where it is empty and sand where it is full: glass over sand hid it).
 *   Its frame is a worn pack's (x toward the wearer's front, y to its right, z up: the soldier shader lays it on the
 *   back).
 * - **Void Pearl**: a ball of black glass 8 cm through in a cage of two brass hoops, a bead of cold light set in its
 *   crown (the portal's blue: the atlas has no violet), on a short brass stem the hand holds it by — the ball stands
 *   clear of the fist, where it can be seen — with a pull ring at the stem's foot.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { anchors, ON_SIDE, trigger, triggerGuard, W } from "../arsenal/pistol-kit";
import { grip } from "../model-kit";
import { ball, box, disc, P, ring, tube, type TubeOpts } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A blade's anchors: its butt and its point along x; nothing to load or cycle. */
const blade = (butt: number, muzzle: number): WeaponGeometry => ({ butt, muzzle, bore: 0, support: null, port: P(0.05, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 });

/** A flat strip from (x0, y0) to (x1, y1), `w` half wide, laid `z` over the flat it lies on. */
function strip(x0: number, y0: number, x1: number, y1: number, w: number, mat: string, z: number): PartDef {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return { ...box(-len / 2, len / 2, { mat, w, z }), at: P((x0 + x1) / 2, (y0 + y1) / 2, z), turn: { yaw: Math.atan2(y1 - y0, x1 - x0), pitch: 0, roll: 0 } };
}

/** The dagger's leaf: where the blade starts, where it is widest, its point; its half widths at the guard and at its widest. */
const LEAF = { root: 0.012, belly: 0.105, tip: 0.255, narrow: 0.011, wide: 0.0215, thick: 0.003 } as const;

export const RIFT_DAGGER_MODEL: ModelDef = {
  id: "rift-dagger",
  anchors: blade(-0.105, LEAF.tip),
  rest: { roll: 0 },
  parts: [
    // The ring at its pommel, and the collar it is forged from.
    ring(P(-0.096, 0, 0), { mat: "brass", r: 0.014, tube: 0.0036 }),
    tube(-0.082, -0.074, { mat: "brass", r: 0.0068, solid: true, bevel: 0.0015 }),
    // The grip: dark leather wound round the tang.
    tube(-0.075, -0.006, { mat: "leather", r: 0.0078, r1: 0.0086, solid: true, bevel: 0.002, detail: "ribs", n: 9 }),
    // The guard, and the stone set in it.
    box(-0.006, 0.007, { mat: "steel", w: 0.026, h: 0.0055, bevel: 0.0024 }),
    disc(P(0.0005, 0, 0.0059), { mat: "glow-portal-blue", r: 0.0058, bevel: 0.001 }),
    // The leaf: blackened steel swelling from the guard to its belly, then drawn to the point.
    box(LEAF.root - 0.008, LEAF.belly, { mat: "blade-black", w: LEAF.narrow, w1: LEAF.wide, h: LEAF.thick, bevel: 0.002 }),
    box(LEAF.belly, LEAF.tip, { mat: "blade-black", w: LEAF.wide, w1: 0.0012, h: LEAF.thick, h1: 0.001, bevel: 0.002 }),
    // Both edges honed bright.
    strip(LEAF.root, LEAF.narrow - 0.0018, LEAF.belly, LEAF.wide - 0.0018, 0.0021, "steel", LEAF.thick + 0.0004),
    strip(LEAF.belly, LEAF.wide - 0.0018, LEAF.tip - 0.004, 0.0014, 0.0019, "steel", LEAF.thick + 0.0004),
    strip(LEAF.root, -LEAF.narrow + 0.0018, LEAF.belly, -LEAF.wide + 0.0018, 0.0021, "steel", LEAF.thick + 0.0004),
    strip(LEAF.belly, -LEAF.wide + 0.0018, LEAF.tip - 0.004, -0.0014, 0.0019, "steel", LEAF.thick + 0.0004),
    // The rift's light down its fuller.
    box(0.016, 0.2, { mat: "glow-portal-blue", w: 0.0042, w1: 0.0016, z: LEAF.thick + 0.0006, bevel: 0.0008 }),
  ],
};

/** The Changeling Bolt's barrel: its line over the grip, its top, where it starts and where the fork begins. */
const CB = { bore: 0.04, top: 0.0535, x0: -0.034, x1: 0.118, fork: 0.172, gap: 0.0125 } as const;

/** One prong of the fork at y: a graphite root, a steel shank, its tip alight in `glow`. */
function prong(y: number, glow: string): PartDef[] {
  return [
    tube(CB.x1 - 0.004, CB.x1 + 0.016, { mat: "graphite", r: 0.0062, y, z: CB.bore, solid: true, bevel: 0.0015 }),
    tube(CB.x1 + 0.016, CB.fork - 0.016, { mat: "steel", r: 0.0038, y, z: CB.bore, solid: true, bevel: 0.001 }),
    tube(CB.fork - 0.016, CB.fork, { mat: glow, r: 0.0046, r1: 0.0022, y, z: CB.bore, solid: true, bevel: 0.001 }),
  ];
}

/** The twist down its back: `n` short bars across the barrel's top, leaning one way in blue and the other in orange. */
function twist(n: number): PartDef[] {
  const out: PartDef[] = [];
  const span = (CB.x1 - 0.022 - (CB.x0 + 0.03)) / n;
  for (let i = 0; i < n; i++) {
    const x = CB.x0 + 0.03 + span * (i + 0.5);
    const blue = i % 2 === 0;
    out.push({ ...box(-0.0105, 0.0105, { mat: blue ? "glow-portal-blue" : "glow-portal-orange", w: 0.0016, z: CB.top + 0.0006, bevel: 0.0006 }), at: P(x, 0, CB.top + 0.0006), turn: { yaw: blue ? 0.95 : -0.95, pitch: 0, roll: 0 } });
  }
  return out;
}

export const CHANGELING_BOLT_MODEL: ModelDef = {
  id: "changeling-bolt",
  anchors: anchors({
    butt: CB.x0 - 0.004,
    muzzle: CB.fork,
    bore: CB.bore,
    // Both hands round the grip, the pistol's way.
    support: W(-0.004, -0.036, -0.016),
    port: W(0.07, 0.014, CB.bore),
    magWell: W(0, 0, 0),
    handle: W(-0.01, 0, CB.top),
    travel: 0,
    kick: 0.01,
  }),
  rest: ON_SIDE,
  parts: [
    // The barrel: white ceramic, a brass band at its breech and one at its mouth, a brass cap behind.
    box(CB.x0, CB.x1, { mat: "ceramic", w: 0.0135, w1: 0.0125, h: 0.0135, z: CB.bore, bevel: 0.0055 }),
    box(CB.x0 - 0.004, CB.x0 + 0.008, { mat: "brass", w: 0.0142, h: 0.0142, z: CB.bore, bevel: 0.004 }),
    box(CB.x1 - 0.014, CB.x1 - 0.002, { mat: "brass", w: 0.0136, h: 0.0146, z: CB.bore, bevel: 0.003 }),
    // The walnut grip and its brass foot; the brass guard and the steel trigger.
    ...grip(0, { top: 0.029, len: 0.072, rake: 0.3, w: 0.0128, depth: 0.0175, mat: "wood" }),
    box(-0.036, -0.004, { mat: "brass", w: 0.0132, h: 0.0035, z: -0.043, bevel: 0.002, turn: { pitch: -0.3 } }),
    ...triggerGuard(0.014, 0.062, { top: 0.028, bottom: -0.004, w: 0.0062, mat: "brass", rake: 0.16 }),
    trigger(0.03, { top: 0.0275, len: 0.019, mat: "steel" }),
    // The fork: two prongs, blue to the right and orange to the left, and the charge's bead between their roots.
    ...prong(CB.gap, "glow-portal-blue"),
    ...prong(-CB.gap, "glow-portal-orange"),
    ball(P(CB.x1 + 0.012, 0, CB.bore), { mat: "light", r: 0.0052 }),
    // The twist down its back, and a sight's bead before it.
    ...twist(5),
    disc(P(CB.x1 - 0.008, 0, CB.top + 0.0022), { mat: "brass", r: 0.0022, h: 0.0016, bevel: 0.0008 }),
  ],
};

/**
 * The hourglass, lying along y: half its length between the plates, a bulb's widest, its waist, a plate's radius, how
 * far out its rails run; and where the sand stands in each bulb (y: the full one's level, the funnel's top).
 */
const HG = { half: 0.14, bulb: 0.056, waist: 0.011, plate: 0.068, rail: 0.06, level: 0.058, funnel: -0.05 } as const;

/** A bulb's radius at `y` (a cone from its waist to its plate). */
const bulbAt = (y: number): number => HG.waist + ((HG.bulb - HG.waist) * (Math.abs(y) - 0.008)) / (HG.half - 0.008);

/** A tube lying across (along y) from y0 to y1 at (x, z): radius `r` at y0, `r1` at y1. */
function across(y0: number, y1: number, o: TubeOpts & { readonly x?: number }): PartDef {
  const half = (y1 - y0) / 2;
  return { ...tube(-half, half, { ...o, turn: { yaw: Math.PI / 2 } }), at: P(o.x ?? 0, (y0 + y1) / 2, o.z ?? 0) };
}

export const BACKSTEP_HOURGLASS_MODEL: ModelDef = {
  id: "backstep-hourglass",
  anchors: blade(-HG.plate, HG.plate),
  rest: { roll: 0 },
  parts: [
    // The pad it is slung on, against the back.
    box(0.058, 0.082, { mat: "leather", w: 0.1, h: 0.066, bevel: 0.008 }),
    // The emptying bulb: glass from its plate, the last of the sand funnelling to the waist.
    across(-HG.half, HG.funnel, { mat: "polycarb", r: HG.bulb, r1: bulbAt(HG.funnel), solid: true, bevel: 0.004 }),
    across(HG.funnel, -0.008, { mat: "glow-amber", r: bulbAt(HG.funnel), r1: HG.waist, solid: true }),
    // The filling one: glass from the waist, sand from its level to its plate.
    across(0.008, HG.level, { mat: "polycarb", r: HG.waist, r1: bulbAt(HG.level), solid: true }),
    across(HG.level, HG.half, { mat: "glow-amber", r: bulbAt(HG.level), r1: HG.bulb, solid: true, bevel: 0.004 }),
    // The collar at its waist, the plates at its ends, the two rails between them.
    across(-0.011, 0.011, { mat: "brass", r: 0.0165, solid: true, bevel: 0.003 }),
    disc(P(0, -HG.half - 0.006, 0), { mat: "brass", r: HG.plate, h: 0.007, bevel: 0.003, turn: { roll: Math.PI / 2 } }),
    disc(P(0, HG.half + 0.006, 0), { mat: "brass", r: HG.plate, h: 0.007, bevel: 0.003, turn: { roll: Math.PI / 2 } }),
    across(-HG.half, HG.half, { mat: "brass", r: 0.0058, solid: true, x: HG.rail }),
    across(-HG.half, HG.half, { mat: "brass", r: 0.0058, solid: true, x: -HG.rail }),
  ],
};

/** The pearl: its radius, the hoops' a hair over it, where its middle stands ahead of the hand, and the stem's foot behind it. */
const VP = { r: 0.04, hoop: 0.0412, at: 0.062, foot: -0.05 } as const;

export const VOID_PEARL_MODEL: ModelDef = {
  id: "void-pearl",
  anchors: blade(VP.foot, VP.at + VP.r),
  rest: { roll: 0 },
  parts: [
    // The stem the hand holds, its collar under the ball, its foot and the pull ring there.
    tube(VP.foot, VP.at - VP.r + 0.004, { mat: "brass", r: 0.0072, solid: true, bevel: 0.002, detail: "ribs", n: 7 }),
    tube(VP.at - VP.r - 0.004, VP.at - VP.r + 0.008, { mat: "brass", r: 0.013, r1: 0.017, solid: true, bevel: 0.002 }),
    tube(VP.foot - 0.006, VP.foot + 0.004, { mat: "brass", r: 0.0098, solid: true, bevel: 0.002 }),
    ring(P(VP.foot - 0.012, 0.007, 0), { mat: "steel", r: 0.0082, tube: 0.0016 }),
    // The ball, and its cage: a hoop round its waist and one over its crown.
    ball(P(VP.at, 0, 0), { mat: "glass", r: VP.r }),
    ring(P(VP.at, 0, 0), { mat: "brass", r: VP.hoop, tube: 0.0028 }),
    ring(P(VP.at, 0, 0), { mat: "brass", r: VP.hoop, tube: 0.0024, turn: { roll: Math.PI / 2 } }),
    // The bead of light in its crown, in a brass setting.
    disc(P(VP.at, 0, VP.r + 0.0006), { mat: "brass", r: 0.0105, h: 0.0016, bevel: 0.001 }),
    disc(P(VP.at, 0, VP.r + 0.0024), { mat: "glow-portal-blue", r: 0.0068, h: 0.0012, bevel: 0.001 }),
  ],
};
