/**
 * The bomb suit: olive canvas over thick padding, quilted all over (suits.ts `suit-eod`: the body itself puffed out,
 * its limbs and gloves thick), and over it the suit's armoured parts — a large round helmet with a broad face shield
 * and its fan on the back; a tall blast collar it sits down in; a long front panel, quilted in channels, from the
 * collar down over the groin; a back panel with the suit's cooling pack; padded shoulders; panels down the fronts of
 * the thighs and shin guards; the side's colour a band round the left arm. It waddles (rig/gait-styles.ts `waddle`).
 */
import { box, disc, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, shell } from "./kit";
import type { ArmourLook } from "./types";

/** A quilted panel standing along z (its channels across it), its middle at (x, y, z), `w` half wide, `h` half tall, `t` half thick. */
const quilted = (x: number, y: number, z: number, w: number, h: number, t: number, mat = "quilt-olive", n = 6) => ({
  ...box(-h, h, { mat, w, h: t, round: Math.min(w, h) * 0.45, bevel: t * 0.8, detail: "ribs" as const, n, turn: { pitch: Math.PI / 2 } }),
  at: P(x, y, z),
});

/** The bomb suit's helmet (the head's frame; a pickup's too). */
export function eodHelmet(): PartDef[] {
  return [
    // The shell: big and round; the face shield jutting broad across its front, in its rim, tipped up a little so it
    // shows from overhead.
    shell(P(-0.02, 0, 0.035), P(0.175, 0.172, 0.172), "shell-olive"),
    shell(P(0.1, 0, 0.0), P(0.105, 0.158, 0.146), "shell-olive", { pitch: 0.25 }),
    shell(P(0.118, 0, 0.004), P(0.095, 0.146, 0.134), "visor-thick", { pitch: 0.25 }),
    // The fan's housing on the back, its grille; vents on the crown.
    box(-0.205, -0.165, { mat: "polymer", w: 0.06, h: 0.045, z: 0.06, round: 0.02, bevel: 0.008 }),
    disc(P(-0.2, 0, 0.06), { mat: "black", r: 0.03, h: 0.003, detail: "grid", n: 6, turn: { pitch: Math.PI / 2 } }),
    box(-0.08, 0.05, { mat: "black", w: 0.04, h: 0.004, z: 0.205, round: 0.01, detail: "ribs", n: 5 }),
    // A lamp on its right side.
    tube(0.0, 0.07, { mat: "black", r: 0.016, solid: true, y: 0.168, z: 0.07, bevel: 0.004 }),
  ];
}

const HELMET: ModelDef = {
  id: "armour-eod-helmet",
  dressed: true,
  // The side's colour: a band round the back of the shell.
  parts: [...eodHelmet(), box(-0.19, -0.13, { mat: "team-band", w: 0.12, h: 0.012, z: 0.125, round: 0.01 })],
};

const SUIT: ModelDef = {
  id: "armour-eod-chest",
  dressed: true,
  parts: [
    // The blast collar: tall, padded in rolls, the helmet sitting down in it; higher at the back, a flap at the throat.
    disc(P(-0.02, 0, 0.27), { mat: "quilt-olive", r: 0.235, h: 0.075, bevel: 0.045, detail: "ribs", n: 4 }),
    shell(P(-0.1, 0, 0.32), P(0.15, 0.22, 0.09), "quilt-olive", undefined, "ribs", 3),
    shell(P(0.17, 0, 0.24), P(0.09, 0.15, 0.08), "quilt-olive"),
    // The front panel: from the collar down over the groin, quilted in channels.
    quilted(0.255, 0, -0.14, 0.215, 0.28, 0.04),
    // The back panel and the cooling pack on it, its hose round to the collar.
    quilted(-0.25, 0, -0.06, 0.21, 0.22, 0.04),
    box(-0.36, -0.27, { mat: "polymer", w: 0.12, h: 0.1, z: 0.0, round: 0.03, bevel: 0.012 }),
    box(-0.372, -0.36, { mat: "black", w: 0.08, h: 0.06, z: 0.01, detail: "ribs", n: 6, round: 0.01 }),
    tube(-0.3, -0.2, { mat: "rubber", r: 0.018, solid: true, y: 0.1, z: 0.13, bevel: 0.006, detail: "ribs", n: 6, turn: { pitch: 0.7 } }),
  ],
};

/** A padded shoulder on the right cap: a thick rolled pad, quilted. */
const SHOULDER: ModelDef = {
  id: "armour-eod-shoulder-r",
  dressed: true,
  parts: [shell(P(0, 0.05, 0.02), P(0.14, 0.13, 0.085), "quilt-olive", undefined, "ribs", 4), shell(P(0, 0.12, -0.06), P(0.12, 0.08, 0.05), "quilt-olive", { roll: 0.6 })],
};

/** The panel down the front of the right thigh (its frame: x down the bone, z forward), quilted across. */
const THIGH: ModelDef = {
  id: "armour-eod-thigh-r",
  dressed: true,
  parts: [box(0.04, 0.42, { mat: "quilt-olive", w: 0.11, w1: 0.095, h: 0.035, z: 0.105, round: 0.04, bevel: 0.025, detail: "ribs", n: 6 })],
};

/** A shin guard on the right shin: a hard shell over the quilting, its knee cup. */
const SHIN: ModelDef = {
  id: "armour-eod-shin-r",
  dressed: true,
  parts: [box(0.06, 0.42, { mat: "shell-olive", w: 0.09, w1: 0.075, h: 0.03, z: 0.088, round: 0.04, bevel: 0.02 }), shell(P(0.0, 0, 0.075), P(0.075, 0.09, 0.06), "shell-olive")],
};

/** The side's colour round the left upper arm. */
const BAND: ModelDef = {
  id: "armour-eod-band",
  dressed: true,
  parts: [shell(P(0.13, 0, 0), P(0.028, 0.098, 0.098), "team-band")],
};

export const EOD_MODELS: readonly ModelDef[] = [HELMET, SUIT, SHOULDER, mirrorModel(SHOULDER, "armour-eod-shoulder-l"), THIGH, mirrorModel(THIGH, "armour-eod-thigh-l"), SHIN, mirrorModel(SHIN, "armour-eod-shin-l"), BAND];

export const EOD_LOOK: ArmourLook = {
  id: "eod-suit",
  // The shoulder lamp out on the padding, past the collar.
  lamp: P(0, -0.05, 0.075),
  suit: "suit-eod",
  hood: true,
  back: true,
  gait: "waddle",
  bulk: 1.45,
  pieces: [
    { model: "armour-eod-shin-r", on: "shinR" },
    { model: "armour-eod-shin-l", on: "shinL" },
    { model: "armour-eod-thigh-r", on: "thighR" },
    { model: "armour-eod-thigh-l", on: "thighL" },
    { model: "armour-eod-chest", on: "chest" },
    { model: "armour-eod-band", on: "upperArmL" },
    { model: "armour-eod-shoulder-r", on: "shoulderR" },
    { model: "armour-eod-shoulder-l", on: "shoulderL" },
    { model: "armour-eod-helmet", on: "head" },
  ],
};
