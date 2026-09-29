/**
 * What each item is drawn with (P7b; P7a's ItemLook.model takes this over):
 * in a soldier's hands (the soldier shader's uExtra[15].x is the model's atlas
 * row) and on the floor (the `model` entity shader).
 *
 * `ITEM_MODELS` is the choice as shipped. `useModel` changes it at run time
 * (the arsenal scenario shows each item both ways), and `wield` draws one
 * soldier's hands with another model (a side-by-side in one frame); both
 * are client-side looks only — the sim never sees them.
 */
import { modelRow, MODELS } from "./models";
import type { ModelId } from "./model-types";

/**
 * Item id → model id, as shipped: the ports to parts (model-guns.ts, model-grenades.ts), chosen over the originals
 * after the arsenal scenario's side by side (P7b.2). An original is `legacy-<item>` (model-legacy.ts): to go back to
 * one, name it here.
 */
export const ITEM_MODELS: Readonly<Record<string, ModelId>> = {
  carbine: "carbine",
  scattergun: "scattergun",
  longshot: "longshot",
  sidearm: "sidearm",
  knife: "knife",
  he: "he",
  flash: "flash",
  smoke: "smoke",
};

const chosen = new Map<string, ModelId>(Object.entries(ITEM_MODELS));
const rows = new Map<string, number>();
/** Soldier id → the atlas row its hands draw instead of its item's model. */
const wielded = new Map<number, number>();

/** The model item `item` is drawn with (null: none known). */
export function itemModel(item: string): ModelId | null {
  return chosen.get(item) ?? null;
}

/** The atlas row item `item` is drawn with (0: nothing). */
export function itemModelRow(item: string): number {
  let row = rows.get(item);
  if (row === undefined) {
    const id = chosen.get(item);
    row = id ? modelRow(id) : 0;
    rows.set(item, row);
  }
  return row;
}

/** Draw item `item` with model `model` from now on (null: as shipped). Returns the model now in use. */
export function useModel(item: string, model: ModelId | null): ModelId | null {
  const id = model ?? ITEM_MODELS[item] ?? null;
  if (id !== null) {
    MODELS.get(id);
    chosen.set(item, id);
  } else chosen.delete(item);
  rows.delete(item);
  return id;
}

/** Draw soldier `soldier`'s hands with model `model`, whatever it holds (null: its item's own again). */
export function wield(soldier: number, model: ModelId | null): void {
  if (model === null) wielded.delete(soldier);
  else wielded.set(soldier, modelRow(model));
}

/** The atlas row soldier `soldier`'s hands are drawn with instead of its item's (0: its item's own). */
export function wieldedRow(soldier: number): number {
  return wielded.get(soldier) ?? 0;
}

/** Forget every run-time choice (as shipped again). */
export function resetModels(): void {
  chosen.clear();
  for (const [k, v] of Object.entries(ITEM_MODELS)) chosen.set(k, v);
  rows.clear();
  wielded.clear();
}
