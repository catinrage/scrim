/**
 * The Blast Wall's models (the model atlas, P7b; life size). Its tiles are the level's own cast concrete (the
 * scene's material: panels, tie holes, rust streaks); these are what makes a tile of it something that was poured
 * here: the shuttering it is cast in while it goes up — plank forms either side, steel pins, the reinforcing bars
 * standing out of the wet top —, what is left on its top when the forms come off (two lifting eyes, the tie holes,
 * a stripe in its side's colour), what shows as it is blasted (corners broken off, cracks, bar laid bare, chunks at
 * its foot), and the rubble it leaves.
 *
 * Frame: the origin on the floor under the tile's middle, x along the wall, y across it, z up (m); its top is at 2.2.
 */
import { box, disc, P, ring } from "../model-parts";
import type { ModelDef, PartDef, Point3, Turn } from "../model-types";
import { post, rod, turned } from "./model-kit";

const TOP = 2.2;

/** A lump of broken concrete at `at`, of half sizes (l, w, h), turned: a wedge — thinner and narrower at one end. */
const chunk = (at: Point3, l: number, w: number, h: number, turn: Partial<Turn>, broken = true): PartDef => ({
  ...box(-l, l, { mat: broken ? "concrete-broken" : "concrete", w, w1: w * 0.55, h, h1: h * 0.5, bevel: Math.min(0.035, h * 0.6), turn }),
  at,
});

/** What is left on its top: the lifting eyes in their recesses, four tie holes, a stripe in its side's colour. */
export const WALL_TOP: ModelDef = {
  id: "blast-wall-top",
  vehicle: true,
  parts: [
    box(-0.5, 0.5, { mat: "livery", w: 0.045, y: 0.3, h: 0.003, z: TOP + 0.003, bevel: 0.003 }),
    ...[-0.27, 0.27].flatMap((x) => [disc(P(x, -0.08, TOP + 0.002), { mat: "concrete-broken", r: 0.085, h: 0.003 }), ring(P(x, -0.08, TOP + 0.018), { mat: "steel", r: 0.05, tube: 0.014 })]),
    ...[-0.38, 0.38].flatMap((x) => [-0.36, 0.12].map((y) => disc(P(x, y, TOP + 0.002), { mat: "black", r: 0.022, h: 0.002 }))),
  ],
};

/**
 * The shuttering it is cast in (its site): four steel pins at the corners, plank forms on both long sides to the
 * full height with two walers across each, and the cage's bars standing up out of the pour.
 */
export const WALL_SITE: ModelDef = {
  id: "blast-wall-site",
  parts: [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => post(sx * 0.47, sy * 0.57, 0, TOP + 0.2, 0.02, "parkerized"))),
    ...[-1, 1].flatMap((sy) => [
      box(-0.5, 0.5, { mat: "timber", w: 0.014, y: sy * 0.525, h: (TOP + 0.08) / 2, z: (TOP + 0.08) / 2, bevel: 0.008, detail: "ribs", n: 1 }),
      box(-0.5, 0.5, { mat: "timber-dark", w: 0.022, y: sy * 0.555, h: 0.04, z: 0.55, bevel: 0.008 }),
      box(-0.5, 0.5, { mat: "timber-dark", w: 0.022, y: sy * 0.555, h: 0.04, z: 1.65, bevel: 0.008 }),
    ]),
    ...[-0.3, 0.3].flatMap((x) => [-0.22, 0.22].map((y) => post(x, y, 0, TOP + 0.32, 0.014, "rebar"))),
    rod(P(-0.3, -0.22, TOP + 0.22), P(0.3, -0.22, TOP + 0.22), 0.011, "rebar"),
    rod(P(-0.3, 0.22, TOP + 0.22), P(0.3, 0.22, TOP + 0.22), 0.011, "rebar"),
  ],
};

/**
 * What shows as it is blasted, in the order it comes: a corner broken off its top and lying at its foot, a crack
 * across it, bar laid bare in the break, a second corner gone, more of it on the ground either side.
 */
export const WALL_DAMAGE: ModelDef = {
  id: "blast-wall-damage",
  vehicle: true,
  parts: [
    chunk(P(0.37, 0.37, TOP - 0.04), 0.14, 0.14, 0.06, { yaw: 0.5, roll: 0.1 }),
    chunk(P(0.56, 0.68, 0.07), 0.13, 0.1, 0.07, { yaw: 0.9, roll: 0.3 }, false),
    turned(P(-0.05, 0.02, TOP + 0.003), 0.5, 0.012, 0.003, "black", { yaw: 1.05 }, {}),
    turned(P(0.2, -0.2, TOP + 0.003), 0.26, 0.009, 0.003, "black", { yaw: -0.3 }, {}),
    rod(P(0.3, 0.3, TOP - 0.12), P(0.46, 0.5, TOP + 0.02), 0.012, "rebar"),
    chunk(P(-0.38, -0.36, TOP - 0.06), 0.15, 0.16, 0.08, { yaw: -0.4, pitch: 0.12 }),
    chunk(P(-0.62, -0.7, 0.06), 0.11, 0.09, 0.06, { yaw: 2.2 }, false),
    chunk(P(-0.3, -0.76, 0.045), 0.07, 0.06, 0.045, { yaw: 0.7 }),
    rod(P(-0.34, -0.3, TOP - 0.14), P(-0.52, -0.42, TOP - 0.01), 0.012, "rebar"),
    chunk(P(0.2, 0.74, 0.05), 0.08, 0.07, 0.05, { yaw: -1.1 }),
    turned(P(-0.3, 0.26, TOP + 0.003), 0.2, 0.01, 0.003, "black", { yaw: 2.2 }, {}),
  ],
};

/** The rubble it leaves: its panels broken in slabs across each other, lumps round them, its bars bent out of the heap. */
export const WALL_WRECK: ModelDef = {
  id: "blast-wall-wreck",
  vehicle: true,
  parts: [
    chunk(P(-0.1, 0.06, 0.12), 0.42, 0.34, 0.11, { yaw: 0.3, roll: 0.14 }, false),
    chunk(P(0.26, -0.22, 0.21), 0.3, 0.26, 0.09, { yaw: -0.8, pitch: 0.3 }),
    chunk(P(-0.36, -0.38, 0.09), 0.22, 0.18, 0.09, { yaw: 1.2, roll: -0.2 }),
    chunk(P(0.44, 0.42, 0.08), 0.2, 0.15, 0.08, { yaw: 2.4, pitch: 0.1 }, false),
    chunk(P(-0.56, 0.4, 0.06), 0.13, 0.11, 0.06, { yaw: 0.6 }),
    chunk(P(0.64, -0.5, 0.05), 0.1, 0.09, 0.05, { yaw: -0.2 }),
    chunk(P(0.02, 0.66, 0.05), 0.1, 0.08, 0.05, { yaw: 1.7 }, false),
    chunk(P(-0.14, -0.72, 0.04), 0.08, 0.07, 0.04, { yaw: 0.2 }),
    chunk(P(0.74, 0.08, 0.035), 0.06, 0.05, 0.035, { yaw: 1 }),
    chunk(P(-0.76, -0.06, 0.035), 0.07, 0.05, 0.035, { yaw: 2.6 }, false),
    rod(P(-0.2, 0.0, 0.18), P(0.14, 0.3, 0.62), 0.013, "rebar"),
    rod(P(0.14, 0.3, 0.62), P(0.5, 0.36, 0.5), 0.013, "rebar"),
    rod(P(0.1, -0.2, 0.26), P(-0.3, -0.52, 0.42), 0.013, "rebar"),
    rod(P(0.3, 0.0, 0.2), P(0.72, -0.24, 0.12), 0.013, "rebar"),
  ],
};

/** A plan's bulk: the slab, as a tile of the wall stands when whole. */
export const WALL_GHOST: ModelDef = {
  id: "blast-wall-ghost",
  vehicle: true,
  parts: [box(-0.5, 0.5, { mat: "concrete", w: 0.5, h: TOP / 2, z: TOP / 2, bevel: 0.03 }), ...WALL_TOP.parts],
};

export const WALL_MODELS: readonly ModelDef[] = [WALL_TOP, WALL_SITE, WALL_DAMAGE, WALL_WRECK, WALL_GHOST];
