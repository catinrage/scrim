/**
 * Which programs draw a model (load performance): a model with a custom part (the legacy looks, render/glsl/
 * model-custom.ts) needs the custom parts' hand-written GLSL, which only the `soldier-custom` and `model-custom`
 * programs hold; every other model is drawn by `soldier` and `model`, which leave that code out (ANGLE's D3D compiler
 * took minutes with it in them) and are built for every load. No shipped item is drawn with a custom part (the
 * legacy looks are shown by `useModel` and `wield`: the arsenal comparisons), so the custom programs are built only
 * when one is first drawn (render/glsl/entities.ts ON_DEMAND_ENTITY_SHADERS).
 */
import { MODELS } from "./models";

let rows: ReadonlySet<number> | null = null;
/** How many models `rows` was found among (the registry grows: a scenario's own models). */
let among = -1;

/** The atlas rows (index + 1) of the models with a custom part. */
function customRows(): ReadonlySet<number> {
  if (!rows || among !== MODELS.size) {
    rows = new Set(MODELS.all.flatMap((m, i) => (m.parts.some((p) => p.shape === "custom") ? [i + 1] : [])));
    among = MODELS.size;
  }
  return rows;
}

/** Does the model at atlas row `row` have a custom part (0 and rows past the end: no)? */
export function hasCustomPart(row: number): boolean {
  return customRows().has(Math.round(row));
}

/** The soldier program for a soldier holding the model at atlas row `row`. */
export const soldierShader = (row: number): "soldier" | "soldier-custom" => (hasCustomPart(row) ? "soldier-custom" : "soldier");

/** The model program for the model at atlas row `row`. */
export const modelShader = (row: number): "model" | "model-custom" => (hasCustomPart(row) ? "model-custom" : "model");
