/**
 * The laser rifle's own colour (the owner's ask, 2026-10-16: "when player changes laser beam color, the color on laser
 * gun itself should change to that too — while holding and while dropped"): what glows on the rifle — the emitter's
 * lens, the focusing coils, the conduit along its spine, the telltale, and the charge in its cell — takes the colour
 * of the beam its mode fires (sim/content/laser.ts LASER_MODES; the beam's own colours: ./looks.ts LASER_BEAMS).
 *
 * Each colour is the rifle's model again with its glowing parts in that colour's materials (./model.ts `laserRifle`):
 * a mode's model, as the USP-S's can is (ModeLook.model), so the hands and the floor draw the colour the item's mode
 * says — the model shader as it is, no tint of its own. Emerald is the rifle as it always was ("glow-laser",
 * "laser-cell", the model "laser-rifle"); the others' materials and models are appended (client/looks/models.ts).
 */
import type { MaterialDef, MaterialId, ModelId } from "../model-types";

type Rgb = readonly [number, number, number];

/** One of the rifle's colours: its glowing parts' and its cell's materials, its model, and the cell in a hand. */
export interface LaserColour {
  /** The mode it dresses (an ItemMode's id). */
  readonly mode: string;
  readonly glow: MaterialId;
  readonly cell: MaterialId;
  readonly model: ModelId;
  /** The spare cell in the off hand during a reload (ModelDef.held's colour). */
  readonly held: Rgb;
}

/** Emerald: the rifle as it was made. */
export const EMERALD: LaserColour = { mode: "emerald", glow: "glow-laser", cell: "laser-cell", model: "laser-rifle", held: [0.06, 0.42, 0.13] };

/**
 * The others, by mode: the glow's emission (linear HDR, about emerald's brightness: 0.45, 3.4, 0.75) in the hue of
 * its beam. The rest follows from it as emerald's does — the glowing part's base a tenth of it, the cell's charge
 * under glass about a third, its glass darker, the cell in a hand an eighth.
 */
const GLOWS: readonly (readonly [string, Rgb])[] = [
  ["crimson", [3.4, 0.22, 0.32]],
  ["cobalt", [0.35, 1.05, 3.6]],
  ["violet", [2.1, 0.32, 3.3]],
  ["amber", [3.3, 1.35, 0.12]],
  ["white-cyan", [1.35, 3.0, 3.4]],
];

const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const round3 = (c: Rgb): Rgb => [Math.round(c[0] * 1000) / 1000, Math.round(c[1] * 1000) / 1000, Math.round(c[2] * 1000) / 1000];

/** Every colour but emerald, in its modes' order. */
export const LASER_TINTS: readonly LaserColour[] = GLOWS.map(([mode, glow]) => ({
  mode,
  glow: `glow-laser-${mode}`,
  cell: `laser-cell-${mode}`,
  model: `laser-rifle-${mode}`,
  held: round3(scale(glow, 0.124)),
}));

/** The materials those colours bring: each a glow (emerald's "glow-laser" in its hue) and a cell (emerald's "laser-cell"). */
export const LASER_COLOUR_MATERIALS: readonly MaterialDef[] = GLOWS.flatMap(([mode, glow]): MaterialDef[] => {
  const base = round3(scale(glow, 0.088));
  const cell = round3(scale(glow, 0.047));
  return [
    { id: `glow-laser-${mode}`, albedo: base, spec: 0.6, gloss: 40, finish: "emissive", wear: 0, wearTo: base, glow, grain: 0 },
    { id: `laser-cell-${mode}`, albedo: cell, spec: 1.8, gloss: 130, finish: "glass", wear: 0, wearTo: cell, glow: round3(scale(glow, 0.38)), grain: 0 },
  ];
});
