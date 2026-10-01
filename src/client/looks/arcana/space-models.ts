/**
 * Arcana, batch 1 — space and time: the models (the model atlas, P7b; their looks are space.ts), built from the
 * materials there are (the atlas holds its 64). In the weapon frame: the hand's grip at the origin, x forward, y to
 * the right, z up, in metres, at real sizes.
 *
 * - **Rift Dagger**: a throwing dagger, 37 cm — a brass ring at its pommel, a leather-wrapped grip, a short steel
 *   guard with a rift-blue stone set in it, and a leaf of blackened steel honed bright along both edges, the rift's
 *   light running down its fuller (the portal's blue). Solid, so it reads turning end over end in the air.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, disc, P, ring, tube } from "../model-parts";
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
