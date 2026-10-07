/**
 * The armour tests' own word: a soldier's shoulder lamp off it. Most loadouts carry the flashlight (worn on the
 * shoulder: sim/content/items-equipment.ts), and the drop-gear key's "first piece of equipment" (DROP_GEAR_ANY) is
 * the lamp before the armour (the equipment's category comes first): a test of the armour's own drop takes the lamp
 * off first, and clears it from the floor, so what the key lets go of — and what lies there after — is the armour.
 */
import { WORN_SLOTS } from "../src/sim/items/types";
import { dropGear } from "../src/sim/drop-hand";
import { PICKUP } from "../src/sim/drops";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";

export function lampOff(sim: Sim, s: Soldier): void {
  dropGear(sim, s, WORN_SLOTS.indexOf("shoulder"));
  for (const d of sim.world.all(PICKUP)) if (d.owner === s.id && d.item.def !== undefined && !s.items.some((it) => it.uid === d.item.uid)) sim.world.remove(d, "test");
}
