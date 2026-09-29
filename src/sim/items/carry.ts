/**
 * What goes on in everything a soldier carries, once a tick after its hands
 * (docs/design/foundation.md §3.5, `carryItems`): what is not being fired
 * cools (sim/items/heat.ts), what nothing spins runs down
 * (sim/items/spin.ts). Today's eight neither heat nor spin: for them this
 * changes nothing.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { coolDown } from "./heat";
import type { ItemInstance } from "./inventory";
import { spinStep } from "./spin";

/**
 * One tick of everything `s` carries. `inHand` is the item in hand and
 * `firing` whether it is being fired (it fired this tick, or its cycle still
 * runs): that one does not cool; its spin the hands have stepped already.
 */
export function carryItems(ctx: SimContext, s: Soldier, inHand: ItemInstance | null, firing: boolean): void {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    if (def.heat && !(it === inHand && firing)) coolDown(ctx, s.id, it, def, TICK_DT);
    if (def.spin && it !== inHand) spinStep(it, def, false);
  }
}
