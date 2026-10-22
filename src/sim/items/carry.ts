/**
 * What goes on in everything a soldier carries, once a tick after its hands
 * (docs/design/foundation.md §3.5, `carryItems`): what is not being fired
 * cools (sim/items/heat.ts) and a magazine that refills by itself refills
 * (sim/items/regen.ts), what nothing spins runs down (sim/items/spin.ts), a
 * battery drains while its equipment is on and recharges while it is off.
 * Today's eight do none of it: for them this changes nothing.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { coolDown } from "./heat";
import type { ItemInstance } from "./inventory";
import { regenerate, runBattery } from "./regen";
import { spinStep } from "./spin";

/**
 * One tick of everything `s` carries. `inHand` is the item in hand and
 * `firing` whether it is being fired (it fired this tick, or its cycle still
 * runs): that one does not cool; its spin the hands have stepped already.
 */
export function carryItems(ctx: SimContext, s: Soldier, inHand: ItemInstance | null, firing: boolean): void {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    const fired = it === inHand && firing;
    if (def.heat && !fired) coolDown(ctx, s.id, it, def, TICK_DT);
    if (def.ammo?.regen && !fired) regenerate(it, def.ammo, TICK_DT, ctx, s.id);
    if (def.spin && it !== inHand) spinStep(it, def, false);
    if (def.worn?.passive.battery !== undefined) runBattery(ctx, s.id, it, def, TICK_DT);
  }
}
