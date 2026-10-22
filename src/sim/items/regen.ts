import { ammoChange } from "../hooks/control-values";
/**
 * What refills or runs down by itself, a tick at a time (sim/items/carry.ts
 * calls these for everything carried):
 *
 * - **Regeneration** (`AmmoUse.regen`: the laser rifle's cell): on every tick
 *   it is not being fired, a magazine short of full puts back `regen` rounds a
 *   second — whole rounds, the fraction kept in `ItemInstance.regen` — up to
 *   its size. No reserve is spent.
 * - **Batteries** (`WornDef.passive.battery`: night vision): the charge is the
 *   instance's `mag`, in seconds of use. Worn on it drains a second a second,
 *   and switches off flat (`toggle`, on false); off it recharges at
 *   `passive.recharge` a second, when it has one. It switches on only with at
 *   least BATTERY_ON of its capacity charged (sim/items/toggle.ts): run flat,
 *   it recharges that far first — no flicker on a trickle of charge.
 */
import type { SimContext } from "../context";
import type { ItemInstance } from "./inventory";
import type { AmmoUse, ItemDef } from "./types";

/** The share of its capacity a battery needs to switch on. */
export const BATTERY_ON = 0.1;

/** Worn equipment `it` has the charge to switch on (anything without a battery always has). */
export function canSwitchOn(it: Readonly<Pick<ItemInstance, "mag">>, def: ItemDef): boolean {
  const capacity = def.worn?.passive.battery;
  return capacity === undefined || it.mag >= capacity * BATTERY_ON;
}

/** One tick (`dt` s) of a magazine that refills by itself, not being fired. */
export function regenerate(it: ItemInstance, ammo: AmmoUse, dt: number, ctx?: SimContext, soldierId = -1): void {
  const rate = ammo.regen ?? 0;
  if (rate <= 0) return;
  if (it.mag >= ammo.magazine) {
    it.regen = 0;
    return;
  }
  it.regen += rate * dt;
  while (it.regen >= 1 && it.mag < ammo.magazine) {
    if (ctx) { if (!ammoChange(ctx, soldierId, it, { mag: it.mag + 1 }, "regenerate")) { it.regen = 0; return; } } else it.mag++;
    it.regen -= 1;
  }
  if (it.mag >= ammo.magazine) it.regen = 0;
}

/** One tick (`dt` s) of worn equipment's battery: drains while on (off when flat), recharges while off. `soldierId` wears it. */
export function runBattery(ctx: SimContext, soldierId: number, it: ItemInstance, def: ItemDef, dt: number): void {
  const passive = def.worn?.passive;
  const capacity = passive?.battery;
  if (!passive || capacity === undefined) return;
  if (it.on) {
    if (!ammoChange(ctx, soldierId, it, { mag: Math.max(0, it.mag - dt) }, "battery")) return;
    if (it.mag > 0) return;
    it.on = false;
    ctx.emit("toggle", { soldierId, item: def.id, what: "worn", mode: it.mode, on: false });
    return;
  }
  const recharge = passive.recharge ?? 0;
  if (recharge > 0 && it.mag < capacity) ammoChange(ctx, soldierId, it, { mag: Math.min(capacity, it.mag + recharge * dt) }, "battery");
}
