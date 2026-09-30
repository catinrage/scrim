/**
 * The riot shield's models (the model atlas, P7b; its look is looks.ts): the
 * shield, and the marks rounds leave on it.
 *
 * **The shield**, in its own frame: the grip the off hand holds at the origin,
 * x out of the plate's face (toward the foe), y to the bearer's right, z up. A
 * 1.34 m × 0.58 m plate of clear polycarbonate — a lightly tinted, glinting
 * see-through sheet (material "polycarb": most of what is behind it shows),
 * bent round its bearer in three panels — edged in black rubber (from above,
 * the dark top edge draws its curve), a small framed viewport at eye height,
 * RIOT stencilled across it in plain white block capitals, the grip and the
 * forearm strap behind it. Its plate stands 9 cm in front of the grip.
 *
 * **The marks** (client/systems/shield-fx.ts draws one on the plate where each
 * round struck): in their own frame the plate's face is the xy plane and +z
 * points out of it — a bullet's splat (a lead-grey smear and its dark core,
 * a few short cracks) and a star crack (frosted white lines out of a chipped
 * core).
 */
import { box, disc, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import type { WeaponGeometry } from "../../rig/holds";

const W = (x: number, y: number, z: number) => ({ x, y, z });

/** The plate: its face's distance in front of the grip, half its thickness, height and panels, where its middle is. */
export const SHIELD_PLATE = { x: 0.09, t: 0.0055, half: 0.67, z: 0.03, centre: 0.12, side: 0.085, bend: 0.38 } as const;

/** A solid panel of the plate (x0..x1 its thickness) `w` half wide, turned `yaw`, centred at (x, y). */
function panel(x: number, y: number, w: number, yaw: number, mat = "polycarb", h: number = SHIELD_PLATE.half, z: number = SHIELD_PLATE.z): PartDef {
  const p = box(x - SHIELD_PLATE.t, x + SHIELD_PLATE.t, { mat, w, h, y, z, bevel: 0.002 });
  return yaw === 0 ? p : { ...p, turn: { yaw, pitch: 0, roll: 0 } };
}

/** The side panels' centres: hinged at the centre panel's edges, bent back by `bend`. */
const SIDE = {
  x: SHIELD_PLATE.x - Math.sin(SHIELD_PLATE.bend) * SHIELD_PLATE.side,
  y: SHIELD_PLATE.centre + Math.cos(SHIELD_PLATE.bend) * SHIELD_PLATE.side,
} as const;

/**
 * A stroke of the stencil on the face: half width `w` (across), half height `h`, at (y, z); rolled `roll` (a
 * diagonal). The letters are laid out mirrored across y, as the camera shows the world (x right, y down the screen, z
 * up out of it): so they read left to right on screen.
 */
function stroke(y: number, z: number, w: number, h: number, roll = 0): PartDef {
  const x = SHIELD_PLATE.x + SHIELD_PLATE.t;
  const p = box(x, x + 0.0015, { mat: "stencil", w, h, y: -y, z, bevel: 0.0008 });
  return roll === 0 ? p : { ...p, turn: { yaw: 0, pitch: 0, roll: -roll } };
}

/** "RIOT" in block capitals across the centre panel, above the grip: 12 strokes. */
function stencil(): PartDef[] {
  const a = 0.025;
  const b = 0.046;
  const t = 0.0068;
  const z = 0.19;
  const [r, i, o, tt] = [-0.0945, -0.0315, 0.0315, 0.0945];
  const leg = Math.hypot(a - t, b);
  return [
    // R: its stem, its bowl's top, middle and right side, its leg.
    stroke(r - a + t, z, t, b),
    stroke(r - 0.002, z + b - t, a - 0.002, t),
    stroke(r - 0.002, z + 0.002, a - 0.002, t),
    stroke(r + a - t, z + b / 2 + 0.001, t, b / 2 - 0.001),
    stroke(r + (a - t) / 2, z - b / 2, t, leg / 2, Math.atan2(a - t, b)),
    // I
    stroke(i, z, t, b),
    // O
    stroke(o - a + t, z, t, b),
    stroke(o + a - t, z, t, b),
    stroke(o, z + b - t, a, t),
    stroke(o, z - b + t, a, t),
    // T
    stroke(tt, z + b - t, a, t),
    stroke(tt, z - t, t, b - t),
  ];
}

/** A black rubber strip along the top (or bottom) edge of a panel (following its turn). */
const rim = (x: number, y: number, w: number, yaw: number, bottom = false): PartDef =>
  panel(x, y, w + 0.004, yaw, "rubber", 0.011, SHIELD_PLATE.z + (bottom ? -SHIELD_PLATE.half : SHIELD_PLATE.half));

/** The viewport's frame at eye height on the centre panel: four thin black strips round a window 17 × 8 cm. */
function viewport(): PartDef[] {
  const x = SHIELD_PLATE.x + SHIELD_PLATE.t;
  const z = 0.47;
  const at = (y: number, zz: number, w: number, h: number): PartDef => box(x, x + 0.002, { mat: "rubber", w, h, y, z: zz, bevel: 0.001 });
  return [at(0, z + 0.042, 0.088, 0.005), at(0, z - 0.042, 0.088, 0.005), at(-0.085, z, 0.005, 0.042), at(0.085, z, 0.005, 0.042)];
}

const SHIELD_ANCHORS: WeaponGeometry = {
  butt: -0.03,
  muzzle: SHIELD_PLATE.x,
  bore: 0,
  support: null,
  port: W(SHIELD_PLATE.x, 0, 0.3),
  magWell: W(0, 0, 0),
  handle: W(0, 0, 0),
  travel: 0,
  kick: 0,
};

export const RIOT_SHIELD_MODEL: ModelDef = {
  id: "riot-shield",
  anchors: SHIELD_ANCHORS,
  // On the floor it lies on its back, the face (and the stencil) up.
  rest: { roll: 0, pitch: Math.PI / 2 },
  parts: [
    // Behind the plate: the grip, and the forearm's strap above it.
    box(-0.012, 0.012, { mat: "rubber", w: 0.012, h: 0.055, z: 0, bevel: 0.006 }),
    box(0.035, 0.07, { mat: "black", w: 0.05, h: 0.022, z: 0.24, bevel: 0.006 }),
    // The plate: the centre panel and the two bent back.
    panel(SHIELD_PLATE.x, 0, SHIELD_PLATE.centre, 0),
    panel(SIDE.x, SIDE.y, SHIELD_PLATE.side, SHIELD_PLATE.bend),
    panel(SIDE.x, -SIDE.y, SHIELD_PLATE.side, -SHIELD_PLATE.bend),
    // Its rubber edge along the top of each panel, and down the outer sides.
    rim(SHIELD_PLATE.x, 0, SHIELD_PLATE.centre, 0),
    rim(SIDE.x, SIDE.y, SHIELD_PLATE.side, SHIELD_PLATE.bend),
    rim(SIDE.x, -SIDE.y, SHIELD_PLATE.side, -SHIELD_PLATE.bend),
    rim(SHIELD_PLATE.x, 0, SHIELD_PLATE.centre, 0, true),
    rim(SIDE.x, SIDE.y, SHIELD_PLATE.side, SHIELD_PLATE.bend, true),
    rim(SIDE.x, -SIDE.y, SHIELD_PLATE.side, -SHIELD_PLATE.bend, true),
    panel(SHIELD_PLATE.x - Math.sin(SHIELD_PLATE.bend) * SHIELD_PLATE.side * 2, SHIELD_PLATE.centre + Math.cos(SHIELD_PLATE.bend) * SHIELD_PLATE.side * 2, 0.009, SHIELD_PLATE.bend, "rubber"),
    panel(SHIELD_PLATE.x - Math.sin(SHIELD_PLATE.bend) * SHIELD_PLATE.side * 2, -(SHIELD_PLATE.centre + Math.cos(SHIELD_PLATE.bend) * SHIELD_PLATE.side * 2), 0.009, -SHIELD_PLATE.bend, "rubber"),
    ...viewport(),
    ...stencil(),
  ],
};

/** A crack out of a mark's core along `a` (rad, in the face), from r0 to r1 m, tapering from half width `w`. */
function ray(a: number, r0: number, r1: number, w: number): PartDef {
  const c = (r0 + r1) / 2;
  return { ...box(r0, r1, { mat: "crack", w, w1: w * 0.2, z: 0.0012 }), at: P(Math.cos(a) * c, Math.sin(a) * c, 0.0012), turn: { yaw: a, pitch: 0, roll: 0 } };
}

/** A round's splat on the plate: a lead-grey smear, its dark core, four short cracks. */
const SPLAT: ModelDef = {
  id: "shield-splat",
  anchors: SHIELD_ANCHORS,
  parts: [
    disc(P(0, 0, 0.001), { mat: "crack", r: 0.024 }),
    disc(P(0, 0, 0.0014), { mat: "gunmetal", r: 0.011 }),
    disc(P(0, 0, 0.0018), { mat: "black", r: 0.0045 }),
    ...[0.4, 1.9, 3.3, 4.8].map((a, k) => ray(a, 0.01, 0.034 + (k % 2) * 0.012, 0.0016)),
  ],
};

/** A star crack: a chipped white core, six frosted lines out of it (a heavy round, a blade's gouge). */
const CRACK: ModelDef = {
  id: "shield-crack",
  anchors: SHIELD_ANCHORS,
  parts: [
    disc(P(0, 0, 0.001), { mat: "crack", r: 0.011 }),
    ...[0.2, 1.2, 2.1, 3.0, 4.2, 5.3].map((a, k) => ray(a, 0.004, 0.045 + (k % 3) * 0.018, 0.0018)),
  ],
};

export const SHIELD_MODELS: readonly ModelDef[] = [RIOT_SHIELD_MODEL, SPLAT, CRACK];
