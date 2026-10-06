/**
 * Capture the Flag's models (P7b's parts): the flag's stand, its pole, and its cloth — a strip of it, drawn several
 * times along the fly by the renderer so the cloth can ripple and stream (client/renderers/flag.ts): a model is rigid,
 * a cloth of strips is not. Each team's cloth is its own strip in its own dyed material (looks.ts names which), with a
 * bone stripe down the middle of the fly that reads against the ground from the camera's height.
 *
 * The frames: the pole runs along x from its foot (0) to its finial (drawn with a pitch of a quarter turn: standing);
 * a strip lies along x from the pole side (0) out (its length), its width across y — the cloth's height — and its
 * thickness up z, so seen from above its face shows (the renderer leans the whole cloth). The stand's origin is on the
 * floor under its middle.
 */
import { ball, box, disc, P, ring } from "../model-parts";
import type { MaterialDef, ModelDef } from "../model-types";

const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r, g, b];
const NONE = rgb(0, 0, 0);

/** A dyed cloth: matte, a soft sheen, lighter where it has faded at the edges. */
const cloth = (id: string, albedo: readonly [number, number, number], faded: readonly [number, number, number]): MaterialDef => ({ id, albedo, spec: 0.07, gloss: 7, finish: "plain", wear: 0.3, wearTo: faded, glow: NONE, grain: 0 });

/** The cloths' dyes (linear): the teams' own colours (client/looks/team-looks.ts), deepened as dyed cotton is; the stripe's bone. */
export const CTF_MATERIALS: readonly MaterialDef[] = [
  cloth("flag-raiders", rgb(0.58, 0.075, 0.035), rgb(0.72, 0.2, 0.12)),
  cloth("flag-taskforce", rgb(0.05, 0.13, 0.5), rgb(0.16, 0.28, 0.64)),
  cloth("flag-plain", rgb(0.42, 0.4, 0.36), rgb(0.6, 0.58, 0.52)),
  cloth("flag-stripe", rgb(0.78, 0.74, 0.64), rgb(0.86, 0.84, 0.78)),
];

/** The pole: its length (m), and how far down from its finial the cloth's top edge is tied. */
export const POLE = { length: 2.3, r: 0.032, tie: 0.08 } as const;

/**
 * A strip of cloth: how far apart the strips are laid along the fly, half its width (the cloth's half height), and how
 * far each runs on under the next (m): the seam between two is covered, the cloth whole.
 */
export const STRIP = { length: 0.27, half: 0.28, overlap: 0.03 } as const;

/** One strip of a cloth dyed `mat`, the stripe down its middle. */
function strip(id: string, mat: string): ModelDef {
  return {
    id,
    parts: [
      // (Flat, with no bevel: no side to show at a seam — the strips run on into one another, one cloth.)
      box(0, STRIP.length + STRIP.overlap, { mat, w: STRIP.half }),
      box(0, STRIP.length + STRIP.overlap, { mat: "flag-stripe", w: STRIP.half * 0.2, z: 0.001 }),
    ],
  };
}

/**
 * The pole: dark steel, its edges rounded off, a brass finial and the halyard's cleat near its foot. (A box, not a tube:
 * the pole stands up and leans, and a solid tube met nearly end on is judged by its caps and its middle alone — a long
 * one seen aslant would show only there. A box is met whole at any angle.)
 */
const FLAG_POLE: ModelDef = {
  id: "flag-pole",
  parts: [
    box(0, POLE.length, { mat: "gunmetal", w: POLE.r, h: POLE.r, w1: POLE.r * 0.75, h1: POLE.r * 0.75, bevel: POLE.r * 0.6 }),
    box(0.95, 1.02, { mat: "gunmetal", w: POLE.r * 1.5, h: POLE.r * 1.5, bevel: POLE.r * 0.5 }),
    ball(P(POLE.length + 0.035, 0, 0), { mat: "brass", r: 0.045 }),
  ],
};

/** The stand: a weighted round foot of cast concrete, a steel collar the pole stands in, a bone ring painted round it. */
const FLAG_STAND: ModelDef = {
  id: "flag-stand",
  parts: [
    disc(P(0, 0, 0.035), { mat: "concrete", r: 0.34, h: 0.035, bevel: 0.02 }),
    ring(P(0, 0, 0.071), { mat: "flag-stripe", r: 0.25, tube: 0.018 }),
    disc(P(0, 0, 0.1), { mat: "gunmetal", r: 0.06, h: 0.03, bevel: 0.01 }),
  ],
};

/** The cloth's strips by team (looks.ts), the plain one for a team with none of its own. */
export const CTF_MODELS: readonly ModelDef[] = [FLAG_POLE, FLAG_STAND, strip("flag-strip-raiders", "flag-raiders"), strip("flag-strip-taskforce", "flag-taskforce"), strip("flag-strip-plain", "flag-plain")];
