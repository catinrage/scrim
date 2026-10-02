/**
 * Arcana, batch 3 — nature and death: the models (the model atlas, P7b; their looks are nature.ts). In the weapon
 * frame: the hand's grip at the origin, x forward, y to the right, z up, in metres, at real sizes. Their own
 * materials are at the end of looks/model-materials.ts.
 *
 * - **Starfall Scroll**: held open and flat before the chest, so it reads from overhead — two walnut rods with brass
 *   knobs, the parchment rolled round each and stretched between them, lines of dark script down both margins and in
 *   its middle the sigil: a ring of amber light, a star of eight points inside it, a bead of fire at its heart; a
 *   red wax seal on its corner. The right hand holds the near rod's end.
 * - **the meteor**: what the scroll calls — a rock 90 cm long, x the way it falls: a dark crust in lumps, cracked
 *   through with fire, its nose white-hot. (Seen from above it shows its tail end, the fire round its rim.)
 */
import type { WeaponGeometry } from "../../rig/holds";
import { ball, box, disc, P, ring, tube, type TubeOpts } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** A hand-held thing's anchors: its butt and its far end along x; nothing to load or cycle. */
const held = (butt: number, muzzle: number): WeaponGeometry => ({ butt, muzzle, bore: 0, support: null, port: P(0.05, 0, 0), magWell: P(0, 0, 0), handle: P(0, 0, 0), travel: 0, kick: 0 });

/** A tube lying across (along y) from y0 to y1 at (x, z). */
function across(y0: number, y1: number, o: TubeOpts & { readonly x?: number }): PartDef {
  const half = (y1 - y0) / 2;
  return { ...tube(-half, half, { ...o, turn: { yaw: Math.PI / 2 } }), at: P(o.x ?? 0, (y0 + y1) / 2, o.z ?? 0) };
}

/** A flat bar from (x0, y0) to (x1, y1), `w` half wide, laid `z` up. */
function bar(x0: number, y0: number, x1: number, y1: number, w: number, mat: string, z: number): PartDef {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return { ...box(-len / 2, len / 2, { mat, w, z }), at: P((x0 + x1) / 2, (y0 + y1) / 2, z), turn: { yaw: Math.atan2(y1 - y0, x1 - x0), pitch: 0, roll: 0 } };
}

// ------------------------------------------------------------------ the Starfall Scroll

/**
 * The scroll, open: its rods at x 0 (in the hand) and `far`, running from `left` to `right` (y); the sheet between
 * them from `l` to `r`; the sigil's middle and its ring's radius.
 */
const SC = { far: 0.2, left: -0.255, right: 0.02, l: -0.228, r: -0.006, cx: 0.1, cy: -0.117, ring: 0.052, z: 0.004 } as const;

/** One rod at x: walnut, a brass knob on each end, the parchment rolled round it. */
function rod(x: number): PartDef[] {
  return [
    across(SC.left, SC.right, { mat: "wood", r: 0.0075, solid: true, x }),
    across(SC.l - 0.004, SC.r + 0.004, { mat: "parchment", r: 0.0155, solid: true, bevel: 0.003, x }),
    ball(P(x, SC.left - 0.004, 0), { mat: "brass", r: 0.0115 }),
    ball(P(x, SC.right + 0.004, 0), { mat: "brass", r: 0.0115 }),
  ];
}

/** A margin of script at y: `n` short lines of ink across the sheet's length. */
function script(y: number, n: number): PartDef[] {
  const out: PartDef[] = [];
  for (let i = 0; i < n; i++) {
    const x = 0.036 + (i * (SC.far - 0.072)) / (n - 1);
    out.push(bar(x, y - 0.014 - (i % 2) * 0.004, x, y + 0.014 + ((i + 1) % 2) * 0.004, 0.0028, "ink", SC.z));
  }
  return out;
}

/** The sigil's star: `n` bars through its middle, each turned on from the last. */
function star(n: number, r: number): PartDef[] {
  const out: PartDef[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * Math.PI) / n;
    out.push(bar(SC.cx - Math.cos(a) * r, SC.cy - Math.sin(a) * r, SC.cx + Math.cos(a) * r, SC.cy + Math.sin(a) * r, 0.0026, "glow-amber", SC.z + 0.0006));
  }
  return out;
}

export const STARFALL_SCROLL_MODEL: ModelDef = {
  id: "starfall-scroll",
  anchors: held(-0.02, SC.far + 0.02),
  rest: { roll: 0 },
  parts: [
    // The sheet, stretched between the rods.
    box(0.01, SC.far - 0.01, { mat: "parchment", w: (SC.r - SC.l) / 2, y: (SC.l + SC.r) / 2, z: 0.002, round: 0.004, bevel: 0.002 }),
    ...rod(0),
    ...rod(SC.far),
    // The script down both margins.
    ...script(SC.l + 0.034, 6),
    ...script(SC.r - 0.034, 6),
    // The sigil: the ring, the star inside it, the bead of fire at its heart.
    ring(P(SC.cx, SC.cy, SC.z), { mat: "glow-amber", r: SC.ring, tube: 0.0042 }),
    ...star(4, SC.ring - 0.008),
    disc(P(SC.cx, SC.cy, SC.z + 0.0014), { mat: "glow-portal-orange", r: 0.0115, bevel: 0.002 }),
    // The wax seal on its near right corner.
    disc(P(0.034, SC.r - 0.02, SC.z + 0.001), { mat: "paint-red", r: 0.0125, h: 0.0022, bevel: 0.003 }),
  ],
};

// ------------------------------------------------------------------ the meteor

/** The meteor: half its length, its body's radii across and up. */
const MT = { half: 0.45, ry: 0.36, rz: 0.33 } as const;

/** A crack of fire across the crust at x: a thin band round the body there. */
const crack = (x: number, r: number, mat: string): PartDef => tube(x - 0.012, x + 0.012, { mat, r, solid: true, bevel: 0.004 });

export const STARFALL_METEOR_MODEL: ModelDef = {
  id: "starfall-meteor",
  parts: [
    // The crust: a heavy body and the lumps on it.
    ball(P(0, 0, 0), { mat: "magma-rock", r: MT.half, ry: MT.ry, rz: MT.rz }),
    ball(P(-0.2, 0.17, 0.1), { mat: "magma-rock", r: 0.24, ry: 0.2, rz: 0.19 }),
    ball(P(-0.16, -0.19, -0.06), { mat: "bakelite", r: 0.22, ry: 0.2, rz: 0.2 }),
    ball(P(-0.3, -0.02, 0.14), { mat: "magma-rock", r: 0.19, ry: 0.17, rz: 0.15 }),
    ball(P(0.06, 0.2, -0.14), { mat: "bakelite", r: 0.2, ry: 0.17, rz: 0.16 }),
    // The cracks, fire showing through them.
    crack(-0.18, 0.335, "glow-portal-orange"),
    crack(0.02, 0.372, "glow-amber"),
    crack(0.2, 0.33, "glow-portal-orange"),
    // Its nose, white-hot inside a shell of fire.
    ball(P(0.3, 0, 0), { mat: "glow-portal-orange", r: 0.2, ry: 0.23, rz: 0.22 }),
    ball(P(0.4, 0, 0), { mat: "light", r: 0.11, ry: 0.13, rz: 0.13 }),
  ],
};
