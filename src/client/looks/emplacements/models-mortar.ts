/**
 * The mortar pit's models (the model atlas, P7b), drawn at the soldiers' scale like the M2's: the M252's tube — its
 * frame's origin the ball at its breech on the baseplate, x up the tube: it is drawn pitched to the arc the aim point
 * calls for —, the bipod under it (its elevating column's foot on the ground below the yoke, x along the tube's way:
 * drawn where the pitched tube passes over it), the baseplate, the crates of shells by the bags, and the 81 mm shell —
 * in the crates, in the loader's hands and in flight (HE olive with its yellow band; smoke pale grey).
 *
 * From above: a round baseplate, the olive tube leaning out of it with the silver cooling fins at its foot and the
 * dark bore of its muzzle, the bipod's splayed legs, the sight on the yoke, two open crates of finned shells.
 */
import { ball, box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** Where the tube's yoke clamps it (m up the tube from the breech): the bipod's column meets it there. */
export const YOKE = 0.74;

export const M252_TUBE_MODEL: ModelDef = {
  id: "m252",
  anchors: {
    butt: -0.06,
    muzzle: 1.28,
    bore: 0,
    // The loader's hands: the left steadies the tube below the yoke, the right hangs a shell over the muzzle.
    support: P(0.62, -0.07, 0.02),
    port: P(1.28, 0, 0),
    magWell: P(1.28, 0, 0),
    handle: P(0.9, 0.06, 0),
    travel: 0,
    kick: 0.03,
  },
  rest: { roll: 0 },
  parts: [
    // The breech's ball in its socket, the cap over it.
    ball(P(0, 0, 0), { mat: "gunmetal", r: 0.062 }),
    tube(0.02, 0.1, { mat: "gunmetal", r: 0.058, r1: 0.052, solid: true, bevel: 0.006 }),
    // The cooling fins round its foot.
    tube(0.1, 0.46, { mat: "steel", r: 0.066, solid: true, bevel: 0.003, detail: "ribs", n: 18 }),
    // The tube.
    tube(0.46, 1.2, { mat: "paint-olive", r: 0.05, r1: 0.047, solid: true, bevel: 0.004 }),
    // The yoke's clamp, and the handle on it.
    tube(YOKE - 0.04, YOKE + 0.04, { mat: "black", r: 0.064, solid: true, bevel: 0.004 }),
    box(YOKE - 0.03, YOKE + 0.03, { mat: "black", w: 0.018, h: 0.03, y: 0.075, z: 0, bevel: 0.004 }),
    // The blast attenuator at the muzzle, and the dark bore a shell drops into.
    tube(1.2, 1.28, { mat: "black", r: 0.056, r1: 0.061, solid: true, bevel: 0.004 }),
    tube(1.275, 1.28, { mat: "black", r: 0.06, solid: true, detail: "bore", param: 0.043 }),
  ],
};

/** A leg from the column's foot at height `z0` out to a foot on the floor at (x, y). */
function leg(x: number, y: number, z0: number, r: number): PartDef[] {
  const len = Math.hypot(x, y, z0);
  return [
    { ...tube(-len / 2, len / 2, { mat: "paint-olive", r, solid: true, bevel: 0.003, turn: { yaw: Math.atan2(y, x), pitch: -Math.atan2(z0, Math.hypot(x, y)) } }), at: P(x / 2, y / 2, z0 / 2) },
    disc(P(x, y, 0.01), { mat: "gunmetal", r: r * 2.4, h: 0.01, bevel: 0.003 }),
  ];
}

/** The bipod: its elevating column standing under the yoke, two legs splayed forward, the chain between them, the sight. */
export const M252_BIPOD_MODEL: ModelDef = {
  id: "m252-bipod",
  parts: [
    { ...tube(-0.42, 0.42, { mat: "gunmetal", r: 0.021, solid: true, bevel: 0.003, detail: "serrate", n: 20, turn: { pitch: Math.PI / 2 } }), at: P(0, 0, 0.56) },
    disc(P(0, 0, 0.3), { mat: "paint-olive", r: 0.04, h: 0.03, bevel: 0.005 }),
    ...leg(0.26, -0.36, 0.3, 0.017),
    ...leg(0.26, 0.36, 0.3, 0.017),
    { ...box(-0.3, 0.3, { mat: "gunmetal", w: 0.004, h: 0.004, turn: { yaw: Math.PI / 2 } }), at: P(0.16, 0, 0.13) },
    // The traversing gear at the column's top, and the M67 sight on its left.
    box(-0.05, 0.05, { mat: "paint-olive", w: 0.05, h: 0.035, z: 0.93, bevel: 0.006 }),
    box(-0.07, 0.03, { mat: "black", w: 0.018, h: 0.03, y: -0.085, z: 0.98, bevel: 0.004 }),
    tube(-0.07, -0.02, { mat: "glass", r: 0.012, y: -0.085, z: 1.02, solid: true }),
  ],
};

/** A wooden crate at (x, y), turned `yaw`, its lid propped open beside it. */
function crate(x: number, y: number, yaw: number): PartDef[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (u: number, v: number, z: number) => P(x + c * u - s * v, y + s * u + c * v, z);
  const turn = { yaw };
  return [
    { ...box(-0.3, 0.3, { mat: "wood", w: 0.2, h: 0.012, bevel: 0.006, turn }), at: at(0, 0, 0.012) },
    ...[-1, 1].map((side) => ({ ...box(-0.3, 0.3, { mat: "wood", w: 0.012, h: 0.09, bevel: 0.004, turn }), at: at(0, side * 0.19, 0.09) })),
    ...[-1, 1].map((side) => ({ ...box(-0.012, 0.012, { mat: "wood", w: 0.2, h: 0.09, bevel: 0.004, turn }), at: at(side * 0.29, 0, 0.09) })),
    // The lid, open on the floor beside it; a stencil stripe on it.
    { ...box(-0.3, 0.3, { mat: "wood", w: 0.2, h: 0.012, bevel: 0.006, turn }), at: at(0, 0.44, 0.012) },
    { ...box(-0.22, 0.22, { mat: "paint-yellow", w: 0.018, h: 0.002, turn }), at: at(0, 0.44, 0.026) },
  ];
}

/** The baseplate, and the crates by the bags (the pit's frame: its centre, x along the way it faces). */
export const MORTAR_BASE_MODEL: ModelDef = {
  id: "mortar-base",
  parts: [
    disc(P(0, 0, 0.025), { mat: "paint-olive", r: 0.33, h: 0.025, bevel: 0.012 }),
    disc(P(0, 0, 0.055), { mat: "gunmetal", r: 0.12, h: 0.012, bevel: 0.006, detail: "grid", n: 6 }),
    // Spades under its rim, dug in: their tips show round it.
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      return { ...box(-0.05, 0.05, { mat: "gunmetal", w: 0.02, h: 0.01, turn: { yaw: a } }), at: P(Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0.01) };
    }),
    ...crate(-1.25, 1.35, 0.2),
    ...crate(-1.6, -1.1, -0.35),
  ],
};

/** An 81 mm shell, x toward its fuze: the finned boom and its charges, the body with its band, the ogive, the fuze. */
function shell(id: string, body: string, band: string): ModelDef {
  return {
    id,
    parts: [
      tube(-0.25, -0.1, { mat: "gunmetal", r: 0.016, r1: 0.02, solid: true, bevel: 0.002 }),
      // The propellant increments round the boom.
      tube(-0.2, -0.12, { mat: "tan", r: 0.03, solid: true, bevel: 0.004, detail: "ribs", n: 4 }),
      // Four fins at its tail.
      ...[0, 1].map((i) => box(-0.25, -0.17, { mat: "gunmetal", w: 0.002, h: 0.036, turn: { roll: Math.PI / 4 + (i * Math.PI) / 2 } })),
      tube(-0.1, 0.12, { mat: body, r: 0.04, solid: true, bevel: 0.005 }),
      tube(0.03, 0.045, { mat: band, r: 0.0405, solid: true, bevel: 0.001 }),
      tube(0.12, 0.215, { mat: body, r: 0.04, r1: 0.017, solid: true, bevel: 0.004 }),
      tube(0.215, 0.255, { mat: "brass", r: 0.017, r1: 0.007, solid: true, bevel: 0.002 }),
    ],
  };
}

export const MORTAR_SHELL_MODELS: readonly ModelDef[] = [shell("mortar-shell-he", "paint-olive", "paint-yellow"), shell("mortar-shell-smoke", "paint-grey", "paint-cream")];

export const MORTAR_MODELS: readonly ModelDef[] = [M252_TUBE_MODEL, M252_BIPOD_MODEL, MORTAR_BASE_MODEL, ...MORTAR_SHELL_MODELS];
