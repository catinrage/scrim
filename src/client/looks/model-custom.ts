/**
 * Which programs draw a model (load performance): a model with a custom part (the legacy looks, render/glsl/
 * model-custom.ts) needs the custom parts' hand-written GLSL, which only the `soldier-custom` and `model-custom`
 * programs hold; every other model is drawn by `soldier` and `model`, which leave that code out (ANGLE's D3D compiler
 * took minutes with it in them) and are built for every load. No shipped item is drawn with a custom part (the
 * legacy looks are shown by `useModel` and `wield`: the arsenal comparisons), so the custom programs are built only
 * when one is first drawn (render/glsl/entities.ts ON_DEMAND_ENTITY_SHADERS).
 *
 * And a model of more than a page of the atlas (render/model-atlas.ts PAGE_PARTS parts) is drawn by `model-paged`,
 * whose loop follows it through its pages: the other programs read one page, as cheaply as before there were any. A
 * hand holds a model of one page (the soldiers' programs: the atlas refuses an item's model with more).
 */
import { PAGE_PARTS } from "../../render/model-atlas";
import { activeModels, modelAtlasVersion } from "./models";

let rows: ReadonlySet<number> | null = null;
let paged: ReadonlySet<number> | null = null;
/** How many models and which custom-atlas version `rows` and `paged` were found among. */
let among = -1;
let version = -1;

/** The atlas rows (index + 1) of the models with a custom part, and of those of more than a page. */
function found(): { rows: ReadonlySet<number>; paged: ReadonlySet<number> } {
  const list = activeModels();
  const v = modelAtlasVersion();
  if (!rows || !paged || among !== list.length || version !== v) {
    rows = new Set(list.flatMap((m, i) => (m.parts.some((p) => p.shape === "custom") ? [i + 1] : [])));
    paged = new Set(list.flatMap((m, i) => (m.parts.length > PAGE_PARTS ? [i + 1] : [])));
    among = list.length;
    version = v;
  }
  return { rows, paged };
}

/** Does the model at atlas row `row` have a custom part (0 and rows past the end: no)? */
export function hasCustomPart(row: number): boolean {
  return found().rows.has(Math.round(row));
}

/** Does the model at atlas row `row` take more than a page of the atlas (0 and rows past the end: no)? */
export function hasPages(row: number): boolean {
  return found().paged.has(Math.round(row));
}

/** The soldier program for a soldier holding the model at atlas row `row`. */
export const soldierShader = (row: number): "soldier" | "soldier-custom" => (hasCustomPart(row) ? "soldier-custom" : "soldier");

/** The model program for the model at atlas row `row` (a custom part is its model's only part: never both). */
export const modelShader = (row: number): "model" | "model-custom" | "model-paged" => (hasCustomPart(row) ? "model-custom" : hasPages(row) ? "model-paged" : "model");
