/**
 * A piece of body armour put on and taken off (the `armour` event), and a blast vest's arming stopped short (the
 * `vest` event's "cancel": sim/armour/vest.ts). Put on and taken off: where an item comes into a soldier's inventory or
 * goes out of it on purpose — given, picked up, bought, taken off by the drop-gear key, or let go of for another that
 * takes its slot (sim/pickup.ts, sim/drop-hand.ts). A respawn's fresh loadout and a death say nothing of it: the
 * body's own news (`spawn`, `death`) tells as much.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { ItemLike } from "../items/inventory";
import type { Soldier } from "../state";

/** Soldier `s` put on (`on`) or took off `it`: said, when it is body armour — and a vest arming taken off stops arming. */
export function noteWear(ctx: SimContext, s: Soldier, it: ItemLike, on: boolean): void {
  const def = ITEMS.find(it.def)?.armour;
  if (!def) return;
  if (!on && def.detonate) disarmVest(ctx, s, it.def, "off");
  ctx.emit("armour", { soldierId: s.id, item: it.def, on, x: s.x, y: s.y });
}

/**
 * `s`'s blast vest (`item`) stops arming, nothing set off (`why`: "released", "off" — taken off —, "died"); nothing
 * when it was not arming (sim/armour/vest.ts).
 */
export function disarmVest(ctx: SimContext, s: Soldier, item: string, why: string): void {
  if (s.arming < 0) return;
  s.arming = -1;
  ctx.emit("vest", { soldierId: s.id, item, what: "cancel", why, time: 0, x: s.x, y: s.y });
}

/** `s` fell: a vest arming on it stops (sim/death.ts), nothing set off. */
export function disarmAtDeath(ctx: SimContext, s: Soldier): void {
  if (s.arming < 0) return;
  for (let i = s.items.length - 1; i >= 0; i--) {
    const def = ITEMS.find(s.items[i]!.def);
    if (def?.armour?.detonate) return disarmVest(ctx, s, def.id, "died");
  }
  s.arming = -1;
}
