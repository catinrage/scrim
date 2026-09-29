/**
 * Spin (`ItemDef.spin`: the M134, later the chainsaw's revs): an item that
 * spins up before it fires. While its spin button is held — `SpinDef.by`:
 * Fire, Alt, or either (the M134 spins on Alt without firing) — with the item
 * up in hand (drawn, not reloading, the hands not busy), its spin
 * (`ItemInstance.spin`, 0..1) rises over `up` seconds; otherwise it runs down
 * over `down` seconds, in hand or put away (sim/items/carry.ts). A trigger
 * that `needsSpin` fires only at full spin (sim/items/trigger.ts), so held
 * Fire spins it up, fires as it gets there, and keeps it spinning while held.
 * The client reads the spin as it is (the whine's pitch, the barrels' turn).
 */
import { BUTTON, hasButton } from "../command";
import { TICK_DT } from "../types";
import type { ItemInstance } from "./inventory";
import type { ItemDef, SpinDef } from "./types";

/** Whether `buttons` hold what spins this item (its SpinDef's `by`). */
export function spinHeld(spin: SpinDef, buttons: number): boolean {
  const fire = hasButton(buttons, BUTTON.Fire);
  const alt = hasButton(buttons, BUTTON.Alt);
  return spin.by === "fire" ? fire : spin.by === "alt" ? alt : fire || alt;
}

/** Its engine has what it runs on: an item whose spin needs fuel (a chainsaw) spins only with some in its magazine. */
export const spinFed = (item: ItemInstance, def: ItemDef): boolean => def.spin?.fuel !== true || item.mag > 0;

/** One tick of an item's spin: up while `spinning`, down otherwise. */
export function spinStep(item: ItemInstance, def: ItemDef, spinning: boolean): void {
  const spin = def.spin;
  if (!spin) return;
  if (spinning) item.spin = spin.up > 0 ? Math.min(1, item.spin + TICK_DT / spin.up) : 1;
  else if (item.spin > 0) item.spin = spin.down > 0 ? Math.max(0, item.spin - TICK_DT / spin.down) : 0;
}
