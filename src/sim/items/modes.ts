/**
 * Modes (`ItemDef.modes`): the variants of one item a toggle switches
 * between — a fire selector (automatic, a burst, single shots), a suppressor
 * on or off. `ItemInstance.mode` is the one in use (0: the first, the
 * default). A mode may replace fields of the Fire action (`ItemMode.fire`: its
 * trigger, damage, spread, recoil …) and adds its tags ("silenced": the look
 * reads them). What reads a gun's Fire — the hands, its spread and recovery,
 * the crosshair, the bots' trigger — reads `fireOf`, the action as the mode
 * makes it. Each is built once and kept: definitions never change.
 *
 * A fresh item starts in `startMode`: its first mode — but a gun with a
 * suppressor mode starts with the can off (SUPPRESSOR_ON_AT_START).
 */
import { SUPPRESSOR_ON_AT_START } from "../content/arsenal/suppressor";
import { deepFreeze } from "../registry";
import type { ItemInstance } from "./inventory";
import type { ActionDef, ItemDef, ItemMode } from "./types";

/** The Fire actions the modes make, by item id and mode index (derived: never in the state). */
const MADE = new Map<string, ActionDef>();

/** The mode `item` is in (null: its item has none). */
export const modeOf = (def: ItemDef, item: Pick<ItemInstance, "mode"> | null): ItemMode | null => (item && def.modes?.[item.mode]) || null;

/** What Fire does with `item` in its mode: its definition's Fire, with what the mode changes. */
export function fireOf(def: ItemDef, item: Pick<ItemInstance, "mode"> | null): ActionDef | undefined {
  const mode = modeOf(def, item);
  if (!mode?.fire || !def.fire) return def.fire;
  const key = `${def.id}#${item!.mode}`;
  let made = MADE.get(key);
  if (!made) {
    made = deepFreeze({ ...def.fire, ...mode.fire } as ActionDef);
    MADE.set(key, made);
  }
  return made;
}

/** The item's tags in its mode: its own, and the mode's ("silenced"). */
export function tagsOf(def: ItemDef, item: Pick<ItemInstance, "mode"> | null): readonly string[] {
  const mode = modeOf(def, item);
  return mode && mode.tags.length > 0 ? [...def.tags, ...mode.tags] : def.tags;
}

/** The mode a fresh `def` is made in (sim/items/inventory.ts newItem): 0, or a suppressed gun's first mode without its can. */
export function startMode(def: Pick<ItemDef, "modes">): number {
  const modes = def.modes;
  if (!modes || SUPPRESSOR_ON_AT_START || !modes.some((m) => m.tags.includes("silenced"))) return 0;
  const bare = modes.findIndex((m) => !m.tags.includes("silenced"));
  return bare < 0 ? 0 : bare;
}
