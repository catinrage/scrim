/**
 * A piece of body armour put on and taken off (the `armour` event): where an item comes into a soldier's inventory or
 * goes out of it on purpose — given, picked up, bought, taken off by the drop-gear key, or let go of for another that
 * takes its slot (sim/pickup.ts, sim/drop-hand.ts). A respawn's fresh loadout and a death say nothing of it: the
 * body's own news (`spawn`, `death`) tells as much.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { ItemLike } from "../items/inventory";
import type { Soldier } from "../state";

/** Soldier `s` put on (`on`) or took off `it`: said, when it is body armour. */
export function noteWear(ctx: SimContext, s: Readonly<Pick<Soldier, "id" | "x" | "y">>, it: ItemLike, on: boolean): void {
  if (!ITEMS.find(it.def)?.armour) return;
  ctx.emit("armour", { soldierId: s.id, item: it.def, on, x: s.x, y: s.y });
}
