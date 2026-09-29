/**
 * The height the cursor aims at (feedback round, "throw where my mouse is").
 * The camera looks straight down in perspective, so a screen point covers a
 * line of world points leaning away from the view's centre as they rise. A
 * gun aims where that line is at chest height, so its shots land where the
 * crosshair is drawn; a grenade aims where it meets the floor, since the
 * throw ends on the floor (sim/grenades.ts throwArc): aimed at chest height,
 * the landing ring and the grenade would sit short of the crosshair by about
 * 6 % of its distance from the view's centre (half a metre at the screen's
 * edge). What an item aims at is its definition's `aim` (foundation P3b):
 * "floor" for throws (and later deploys), "chest" for the rest.
 */
import type { ItemDef } from "../sim/items/types";
import { AIM_HEIGHT } from "../sim/types";

/** The height (m) the cursor aims at with `item` in hand (null: nothing in hand, chest height). */
export function cursorAimHeight(item: Pick<ItemDef, "aim"> | null): number {
  return item?.aim === "floor" ? 0 : AIM_HEIGHT;
}
