/**
 * The height the cursor aims at (feedback round, "throw where my mouse is").
 * The camera looks straight down in perspective, so a screen point covers a
 * line of world points leaning away from the view's centre as they rise. A
 * gun aims where that line is at chest height, so its shots land where the
 * crosshair is drawn; a grenade aims where it meets the floor, since the
 * throw ends on the floor (sim/grenades.ts throwArc): aimed at chest height,
 * the landing ring and the grenade would sit short of the crosshair by about
 * 6 % of its distance from the view's centre (half a metre at the screen's
 * edge).
 */
import type { Slot } from "../sim/types";
import { AIM_HEIGHT } from "../sim/types";

/** The grenade slot (key 4). */
const GRENADE_SLOT: Slot = 3;

/** The height (m) the cursor aims at with the weapon in `activeSlot`. */
export function cursorAimHeight(activeSlot: number): number {
  return activeSlot === GRENADE_SLOT ? 0 : AIM_HEIGHT;
}
