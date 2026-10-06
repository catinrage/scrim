/**
 * Capture the Flag's models (P7b's parts): the flag's stand, its pole, and the shorter staff a carrier wears across his
 * back. The cloth is not a model — a model is rigid, a cloth is not: it is its own look, a sheet that billows
 * (render/glsl/entity-flag.ts, placed by client/ctf/flag-cloth.ts).
 *
 * The frames: a pole runs along x from its foot (0) to its finial (drawn pitched a quarter turn: standing). The stand's
 * origin is on the floor under its middle: a low plinth of cast concrete, a band painted round it in its team's colour
 * (looks.ts says which: a stand reads whose it is when its flag is away), a step and a steel collar the pole stands in.
 */
import { ball, box, disc, P, ring } from "../model-parts";
import type { MaterialDef, ModelDef } from "../model-types";

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];
const NONE = rgb(0, 0, 0);

/** A team's paint on a stand: matte, worn lighter where boots have scuffed it. */
const paint = (id: string, albedo: readonly [number, number, number], worn: readonly [number, number, number]): MaterialDef => ({ id, albedo, spec: 0.08, gloss: 10, finish: "plain", wear: 0.35, wearTo: worn, glow: NONE, grain: 0 });

/** The stands' paints (linear): the teams' own colours (client/looks/team-looks.ts), and a plain one. */
export const CTF_MATERIALS: readonly MaterialDef[] = [
  paint("flag-raiders", rgb(0.58, 0.075, 0.035), rgb(0.72, 0.2, 0.12)),
  paint("flag-taskforce", rgb(0.05, 0.13, 0.5), rgb(0.16, 0.28, 0.64)),
  paint("flag-plain", rgb(0.78, 0.74, 0.64), rgb(0.86, 0.84, 0.78)),
];

/** A pole: its length (m), its half thickness, and how far down from its finial the cloth's top corner is tied. */
export interface PoleSize {
  readonly length: number;
  readonly r: number;
  readonly tie: number;
}

/** The pole on the stand. */
export const POLE: PoleSize = { length: 2.05, r: 0.028, tie: 0.06 };
/** The staff a carrier wears across his back: short, so the cloth flies just over his shoulder. */
export const STAFF: PoleSize = { length: 1.15, r: 0.022, tie: 0.05 };
/** How high the stand's collar is (m): the pole's foot stands there. */
export const COLLAR = 0.18;

/**
 * A pole: dark steel, its edges rounded off, a brass finial. (A box, not a tube: the pole stands up and leans, and a
 * solid tube met nearly end on is judged by its caps and its middle alone — a long one seen aslant would show only
 * there. A box is met whole at any angle.)
 */
function pole(id: string, size: PoleSize): ModelDef {
  const r = size.r;
  return {
    id,
    parts: [box(0, size.length, { mat: "gunmetal", w: r, h: r, w1: r * 0.8, h1: r * 0.8, bevel: r * 0.6 }), ball(P(size.length + r, 0, 0), { mat: "brass", r: r * 1.5 })],
  };
}

/** A stand, its band painted `mat`. */
function stand(id: string, mat: string): ModelDef {
  return {
    id,
    parts: [
      disc(P(0, 0, 0.04), { mat: "concrete", r: 0.44, h: 0.04, bevel: 0.025 }),
      ring(P(0, 0, 0.081), { mat, r: 0.345, tube: 0.04 }),
      disc(P(0, 0, 0.11), { mat: "concrete", r: 0.2, h: 0.03, bevel: 0.015 }),
      disc(P(0, 0, 0.16), { mat: "gunmetal", r: 0.06, h: 0.02, bevel: 0.012 }),
      disc(P(0, 0, COLLAR + 0.001), { mat: "black", r: 0.032, h: 0.001 }),
    ],
  };
}

/** The pole, the staff, and a stand by team (looks.ts), the plain one for a team with none of its own. */
export const CTF_MODELS: readonly ModelDef[] = [
  pole("flag-pole", POLE),
  pole("flag-staff", STAFF),
  stand("flag-stand-raiders", "flag-raiders"),
  stand("flag-stand-taskforce", "flag-taskforce"),
  stand("flag-stand", "flag-plain"),
];
