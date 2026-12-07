/**
 * What each item is drawn with (P7b): in a soldier's hands (the soldier
 * shader's uExtra[15].x is the model's atlas row) and on the floor (the
 * `model` entity shader) — its look's model (ItemLook.model, P7a:
 * item-looks-*.ts). An original is `legacy-<item>` (model-legacy.ts): to go
 * back to one, name it in the item's look.
 *
 * `useModel` changes an item's model at run time (the arsenal scenario shows
 * each item both ways), and `wield` draws one soldier's hands with another
 * model (a side-by-side in one frame); both are client-side looks only — the
 * sim never sees them.
 */
import { PAGE_PARTS } from "../../render/model-atlas";
import { TEST_PREFIX } from "../../sim/registry";
import { ITEM_LOOKS, lookOf } from "./index";
import { modelAtlasVersion, modelRow, MODELS } from "./models";
import type { ModelId } from "./model-types";

/** Item id → model id, as shipped: each item's look's (a test's own items left out). */
export const ITEM_MODELS: Readonly<Record<string, ModelId>> = Object.freeze(
  Object.fromEntries(ITEM_LOOKS.all.filter((l) => !l.id.startsWith(TEST_PREFIX)).map((l) => [l.id, l.model])),
);

/** Run-time choices (`useModel`), item → model, over the looks'. */
const chosen = new Map<string, ModelId>();
/** Atlas rows found so far, by item (invalidated whenever the custom model atlas changes). */
const rows = new Map<string, number>();
let rowsVersion = -1;
/** Soldier id → the atlas row its hands draw instead of its item's model. */
const wielded = new Map<number, number>();

/** The model item `item` is drawn with — in mode `mode` (`ItemDef.modes`' index), if given (null: none known — no look). */
export function itemModel(item: string, mode?: number): ModelId | null {
  return chosen.get(item) ?? lookOf(item, mode)?.model ?? null;
}

/** The atlas row item `item` is drawn with, in mode `mode` if given (0: nothing — no look, or its model is not in the atlas). */
export function itemModelRow(item: string, mode?: number): number {
  const v = modelAtlasVersion();
  if (rowsVersion !== v) {
    rows.clear();
    rowsVersion = v;
  }
  const key = mode ? `${item}#${mode}` : item;
  const known = rows.get(key);
  if (known !== undefined) return known;
  const id = itemModel(item, mode);
  if (id === null || !MODELS.find(id)) return 0;
  const row = modelRow(id);
  rows.set(key, row);
  return row;
}

/**
 * Model `model`, for a hand: the soldiers' programs read one page of the atlas (render/glsl/model.ts), so a model of
 * more would be drawn short of its parts — it is refused instead (an item's own model is, as the atlas is packed).
 */
function forHand(model: ModelId): ModelId {
  const parts = MODELS.get(model).parts.length;
  if (parts > PAGE_PARTS) throw new Error(`model "${model}": ${parts} parts (a hand holds at most ${PAGE_PARTS}, a page of the atlas)`);
  return model;
}

/** Draw item `item` with model `model` from now on (null: as its look says). Returns the model now in use. */
export function useModel(item: string, model: ModelId | null): ModelId | null {
  if (model !== null) chosen.set(item, forHand(model));
  else chosen.delete(item);
  for (const key of [...rows.keys()]) if (key === item || key.startsWith(`${item}#`)) rows.delete(key);
  return itemModel(item);
}

/** Draw soldier `soldier`'s hands with model `model`, whatever it holds (null: its item's own again). */
export function wield(soldier: number, model: ModelId | null): void {
  if (model === null) wielded.delete(soldier);
  else wielded.set(soldier, modelRow(forHand(model)));
}

/** The atlas row soldier `soldier`'s hands are drawn with instead of its item's (0: its item's own). */
export function wieldedRow(soldier: number): number {
  return wielded.get(soldier) ?? 0;
}

/** Forget every run-time choice (as shipped again). */
export function resetModels(): void {
  chosen.clear();
  rows.clear();
  wielded.clear();
}
