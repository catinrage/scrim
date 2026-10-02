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
 * - **Bloodthirst Blade**: a sword of 76 cm — a brass pommel with a blood-red stone, a leather grip, a guard of
 *   black steel swept forward into two horns, and a blade of blood-red steel 58 cm long that swells to its belly
 *   and hooks back to its point: a bright honed edge down its belly, three barbs cut into its spine, and down its
 *   flat a fuller in which the blood it has drunk is alight.
 * - **Mirror Ward**: a tower shield in a riot shield's lines (its frame: the grip at the origin, x out of its face;
 *   looks/melee/shield-model.ts — the marks blades leave on it are placed by those lines) — three panes of silvered
 *   glass bent round its bearer, framed and hinged in gilt, a leather grip and strap behind; on its face an eye: a
 *   rim of gilt, an iris of moonlight, a bead of mirror for its pupil.
 * - **Bonecaller**: a wand 46 cm long — a thigh bone held by its knuckle end, wound with a leather thong and a
 *   cord with two finger bones hanging from it; on its far end a small skull, its sockets alight with the green
 *   that raises the dead, a crown of three bone spurs behind it.
 * - **Thornseed**: a pod the size of a fist — a dark woody husk in two halves, ringed with pale thorns, split
 *   along its seam where a green shoot is already pushing out, a curl of it over the top.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { SHIELD_PLATE } from "../melee/shield-model";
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

// ------------------------------------------------------------------ the Bloodthirst Blade

/** The blade's line: where it leaves the guard, where it is widest, its point; its half widths there; how far its belly hangs to the edge's side. */
const BB = { root: 0.03, belly: 0.4, tip: 0.6, narrow: 0.021, wide: 0.038, drop: -0.004 } as const;

/** A barb cut into the spine at x: a small tooth leaning back toward the hilt. */
const barb = (x: number): PartDef => ({ ...box(-0.016, 0.016, { mat: "blood-steel", w: 0.0095, w1: 0, z: 0.0006, bevel: 0.0015 }), at: P(x, BB.drop + 0.026 + (x - BB.root) * 0.042, 0.0006), turn: { yaw: 2.2, pitch: 0, roll: 0 } });

/** One horn of the guard: black steel swept forward from the hilt to `side` (+1 the spine's, −1 the edge's). */
const horn = (side: number): PartDef => ({ ...box(-0.042, 0.042, { mat: "blade-black", w: 0.0105, w1: 0.003, z: 0.001, bevel: 0.003 }), at: P(0.034, side * 0.045, 0.001), turn: { yaw: side * 0.95, pitch: 0, roll: 0 } });

export const BLOODTHIRST_BLADE_MODEL: ModelDef = {
  id: "bloodthirst-blade",
  anchors: held(-0.16, BB.tip),
  rest: { roll: 0 },
  parts: [
    // The pommel and its stone; the grip, leather wound over the tang.
    ball(P(-0.145, 0, 0), { mat: "brass", r: 0.019, ry: 0.017, rz: 0.015 }),
    disc(P(-0.145, 0, 0.0152), { mat: "glow-blood", r: 0.0085, bevel: 0.0015 }),
    tube(-0.128, -0.004, { mat: "leather", r: 0.0128, r1: 0.0142, solid: true, bevel: 0.002, detail: "ribs", n: 11 }),
    // The guard: its block, and the two horns swept forward off it.
    box(-0.006, 0.02, { mat: "blade-black", w: 0.031, h: 0.009, bevel: 0.004 }),
    horn(1),
    horn(-1),
    disc(P(0.007, 0, 0.0096), { mat: "glow-blood", r: 0.0072, bevel: 0.0012 }),
    // The blade: blood-red steel swelling to its belly, then hooked back to the point on the spine's side.
    box(BB.root - 0.012, BB.belly, { mat: "blood-steel", w: BB.narrow, w1: BB.wide, y: BB.drop, bevel: 0.0025 }),
    { ...box(BB.belly - 0.004, BB.tip, { mat: "blood-steel", w: BB.wide, w1: 0, y: BB.drop + 0.005, bevel: 0.0025, curve: true }), turn: { yaw: 0.1, pitch: 0, roll: 0 } },
    // The honed edge down its belly (−y), bright, round into the point.
    bar(BB.root, BB.drop - BB.narrow + 0.006, BB.belly, BB.drop - BB.wide + 0.006, 0.006, "steel", 0.0008),
    bar(BB.belly, BB.drop - BB.wide + 0.006, BB.tip - 0.02, BB.drop + 0.012, 0.0048, "steel", 0.0008),
    // The barbs in its spine.
    barb(0.14),
    barb(0.22),
    barb(0.3),
    // The fuller, alight, tapering toward the point.
    box(0.05, 0.46, { mat: "glow-blood", w: 0.005, w1: 0.0018, y: BB.drop + 0.008, z: 0.0016, bevel: 0.001 }),
  ],
};

// ------------------------------------------------------------------ the Mirror Ward

/** The ward's plate: a riot shield's own (its face 9 cm in front of the grip, 1.34 m tall, a centre pane and two bent back). */
const WP = SHIELD_PLATE;
/** Its face (x), and how far its gilt stands proud of the glass. */
const WARD_FACE = WP.x + WP.t;
const PROUD = 0.003;
/**
 * The eye: how far up the face its middle is, and its half width and half height — three times as tall as it is wide:
 * the plate is carried leaning back under a camera overhead, which sees it round.
 */
const EYE = { z: 0.22, wide: 0.1, tall: 0.3 } as const;

/** A lens of the eye: `k` of its size, standing `out` m out of the face at its middle. */
const lens = (mat: string, k: number, out: number): PartDef => ball(P(WARD_FACE, 0, EYE.z), { mat, r: out, ry: EYE.wide * k, rz: EYE.tall * k });

/** A pane of the plate (thin along x): `w` half wide and `h` half tall, turned `yaw`, its middle at (x, y, z), `t` half thick. */
function pane(x: number, y: number, w: number, yaw: number, mat: string, h: number = WP.half, z: number = WP.z, t: number = WP.t): PartDef {
  const p = box(x - t, x + t, { mat, w, h, y, z, bevel: 0.002 });
  return yaw === 0 ? p : { ...p, turn: { yaw, pitch: 0, roll: 0 } };
}

/** A side pane's middle (hinged at the centre pane's edge, bent back), and its outer edge: `side` +1 the right, −1 the left. */
const wing = (side: number, out: number): { x: number; y: number } => ({ x: WP.x - Math.sin(WP.bend) * WP.side * out, y: side * (WP.centre + Math.cos(WP.bend) * WP.side * out) });

/** The gilt along the top (`up` +1) or the foot (−1) of the three panes. */
function rail(up: number): PartDef[] {
  const z = WP.z + up * WP.half;
  return [
    pane(WP.x, 0, WP.centre + 0.004, 0, "gilt", 0.017, z, WP.t + PROUD),
    ...[1, -1].map((side) => pane(wing(side, 1).x, wing(side, 1).y, WP.side + 0.004, side * WP.bend, "gilt", 0.017, z, WP.t + PROUD)),
  ];
}

export const MIRROR_WARD_MODEL: ModelDef = {
  id: "mirror-ward",
  anchors: { ...held(-0.03, WP.x), port: P(WP.x, 0, 0.3) },
  // On the floor it lies on its back, the mirror up.
  rest: { roll: 0, pitch: Math.PI / 2 },
  parts: [
    // Behind the plate: the grip, and the forearm's strap above it.
    box(-0.012, 0.012, { mat: "leather", w: 0.012, h: 0.055, z: 0, bevel: 0.006 }),
    box(0.035, 0.07, { mat: "leather", w: 0.05, h: 0.022, z: 0.24, bevel: 0.006 }),
    // The glass: the centre pane and the two bent back.
    pane(WP.x, 0, WP.centre, 0, "mirror"),
    ...[1, -1].map((side) => pane(wing(side, 1).x, wing(side, 1).y, WP.side, side * WP.bend, "mirror")),
    // Its frame of gilt: along the top and the foot, down the outer edges, and the two hinges.
    ...rail(1),
    ...rail(-1),
    ...[1, -1].map((side) => pane(wing(side, 2).x, wing(side, 2).y, 0.011, side * WP.bend, "gilt", WP.half + 0.017, WP.z, WP.t + PROUD)),
    ...[1, -1].map((side) => pane(WP.x + 0.001, side * WP.centre, 0.007, (side * WP.bend) / 2, "gilt", WP.half, WP.z, WP.t + 0.002)),
    // The eye: its rim of gilt, its iris of light, its pupil a bead of mirror — each standing a little further out
    // of the face, so each shows round the next.
    lens("gilt", 1, 0.007),
    lens("glow-ward", 0.8, 0.0105),
    lens("mirror", 0.42, 0.015),
  ],
};

// ------------------------------------------------------------------ the Bonecaller

/** The wand's line: the bone's knuckle behind the hand, its shaft's end, the skull's middle and its radius. */
const BC = { butt: -0.09, neck: 0.25, skull: 0.305, r: 0.047 } as const;

/** A spur of bone swept back off the skull's crown, `side` across (−1 .. 1). */
const spur = (side: number): PartDef => ({ ...box(-0.03, 0.03, { mat: "ivory", w: 0.008, w1: 0.001, z: 0.02, bevel: 0.002 }), at: P(BC.skull - 0.045, side * 0.034, 0.03), turn: { yaw: Math.PI - side * 0.5, pitch: 0, roll: 0 } });

export const BONECALLER_MODEL: ModelDef = {
  id: "bonecaller",
  anchors: held(BC.butt - 0.02, BC.skull + BC.r),
  rest: { roll: 0 },
  parts: [
    // The bone: its two knuckles behind the hand, the shaft swelling to its far end.
    ball(P(BC.butt, 0.014, 0), { mat: "ivory", r: 0.021, ry: 0.019, rz: 0.018 }),
    ball(P(BC.butt, -0.014, 0), { mat: "ivory", r: 0.021, ry: 0.019, rz: 0.018 }),
    tube(BC.butt + 0.01, BC.neck, { mat: "ivory", r: 0.0125, r1: 0.016, solid: true, bevel: 0.003 }),
    // The grip: a thong wound round it; the cord, and the finger bones that hang from it.
    tube(-0.045, 0.05, { mat: "leather", r: 0.0152, solid: true, bevel: 0.002, detail: "ribs", n: 9 }),
    tube(0.07, 0.082, { mat: "leather", r: 0.0165, solid: true, bevel: 0.002 }),
    bar(0.076, 0.012, 0.062, 0.062, 0.0045, "ivory", -0.004),
    bar(0.078, -0.012, 0.094, -0.058, 0.0042, "ivory", -0.004),
    // The skull on its end: the dome, the jaw under the face, the three spurs of its crown.
    ball(P(BC.skull, 0, 0.004), { mat: "ivory", r: BC.r, ry: 0.043, rz: 0.044 }),
    ball(P(BC.skull + 0.026, 0, -0.022), { mat: "ivory", r: 0.026, ry: 0.03, rz: 0.02 }),
    spur(-1),
    spur(0),
    spur(1),
    // Its sockets, alight, looking up at whoever looks down on it; the light in its nose.
    ball(P(BC.skull + 0.014, 0.0185, 0.034), { mat: "glow-soul", r: 0.0135, ry: 0.0125, rz: 0.013 }),
    ball(P(BC.skull + 0.014, -0.0185, 0.034), { mat: "glow-soul", r: 0.0135, ry: 0.0125, rz: 0.013 }),
    ball(P(BC.skull + 0.04, 0, 0.022), { mat: "glow-soul", r: 0.006, ry: 0.005, rz: 0.006 }),
  ],
};

// ------------------------------------------------------------------ the Thornseed

/** A thorn on the seed's husk at `turn` rad round it and `x` along it: a pale spike leaning out. */
function prickle(x: number, turn: number, len = 0.02): PartDef {
  const y = Math.cos(turn) * 0.03;
  const z = Math.sin(turn) * 0.03;
  return { ...tube(-len / 2, len / 2, { mat: "thorn", r: 0.0042, r1: 0.0004, solid: true }), at: P(x, y * 1.2, z * 1.2), turn: { yaw: Math.atan2(y, 0.6), pitch: -Math.atan2(z, 0.6), roll: 0 } };
}

export const THORNSEED_MODEL: ModelDef = {
  id: "thornseed",
  anchors: { ...held(-0.04, 0.05), port: P(0, 0, 0.04), handle: P(0, -0.02, 0.04) },
  rest: { roll: 0 },
  parts: [
    // The husk: two halves, the seam between them green where it has split.
    ball(P(-0.004, 0, 0), { mat: "husk", r: 0.04, ry: 0.034, rz: 0.033 }),
    ball(P(0.004, 0, 0.002), { mat: "husk", r: 0.038, ry: 0.033, rz: 0.032 }),
    tube(-0.003, 0.003, { mat: "sprout", r: 0.0352, solid: true, bevel: 0.002 }),
    // Its thorns: a ring round each half, and one on its tip.
    ...[0.4, 1.7, 2.9, 4.1, 5.4].map((a) => prickle(-0.016, a)),
    ...[0.9, 2.2, 3.5, 4.8, 6.0].map((a) => prickle(0.017, a)),
    { ...tube(-0.012, 0.012, { mat: "thorn", r: 0.005, r1: 0.0005, solid: true }), at: P(0.047, 0, 0) },
    // The shoot pushing out of the seam and curling over the top.
    { ...tube(-0.016, 0.016, { mat: "sprout", r: 0.0052, r1: 0.003, solid: true, caps: "round" }), at: P(0.002, 0.006, 0.042), turn: { yaw: 0.5, pitch: -1.1, roll: 0 } },
    ball(P(0.012, 0.012, 0.058), { mat: "sprout", r: 0.011, ry: 0.006, rz: 0.004 }),
  ],
};
