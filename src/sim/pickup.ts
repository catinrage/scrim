/**
 * Picking weapons up and putting them down (PLAN §4): G tosses the gun in
 * hand forward and raises the next best weapon; E picks up the nearest floor
 * or rack weapon within reach (PICKUP_RADIUS, and not behind a wall, however
 * close) into its slot, letting go of whatever was there (a swap), and
 * raises it. A rack's gun comes fresh and empties the rack for RACK_RESPAWN
 * seconds. The weapons themselves — loose ones tumbling, racks refilling —
 * are sim/drops.ts; which one E reaches is the world's rule for everything E
 * acts on (sim/world/interact.ts), `pickUp` what it does to a weapon.
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { RACK_RESPAWN, spawnDrop, type PickupEntity, type RackEntity } from "./drops";
import { slotOf } from "./items/legacy";
import { bestSlot, setScope } from "./loadout";
import { cancelReload } from "./items/reload";
import { activeWeapon } from "./soldiers";
import { fullItem, type Soldier } from "./state";
import { equip } from "./items/switching";
import { interact } from "./world/interact";

/** Throw speeds (m/s): G tosses the gun forward; a swap just lets go (a death flings it: sim/death.ts DEATH_FLING). */
const TOSS = { speed: 3, up: 1.2 } as const;
const SWAP = { speed: 1.2, up: 0.8 } as const;
/** A loose weapon can be picked up once it is this low (m). */
export const PICKUP_MAX_Z = 0.5;

/** G: toss the gun in hand forward and raise the next best weapon. */
export function dropHeld(ctx: SimContext, s: Soldier): void {
  const slot = s.activeSlot;
  if (slot !== 0 && slot !== 1) return;
  const item = s.slots[slot];
  if (!item) return;
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  s.slots[slot] = null;
  spawnDrop(ctx, s, item, s.aim, TOSS);
  equip(ctx, s, bestSlot(s), item.id);
}

/** E: act on the nearest thing in reach (sim/world/interact.ts) — today, pick up a weapon (`pickUp`). */
export function tryPickup(ctx: SimContext, s: Soldier): void {
  interact(ctx, s);
}

/** Pick weapon `d` up into its slot, dropping what was there, and raise it (the pickup kind's E, sim/drops.ts PICKUP). */
export function pickUp(ctx: SimContext, s: Soldier, d: PickupEntity): void {
  const slot = slotOf(ITEMS.get(d.item.id));
  if (slot !== 0 && slot !== 1) return;
  const from = activeWeapon(s);
  cancelReload(ctx, s);
  ctx.world.remove(d, "picked-up");
  let item = d.item;
  const racked = d.rack >= 0;
  if (racked) {
    const rack = ctx.world.get(d.rack) as RackEntity | undefined;
    if (rack) {
      rack.pickup = -1;
      rack.timer = RACK_RESPAWN;
    }
    item = fullItem(d.item.id);
  }
  ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: item.id, ...(racked ? { fromRack: true } : {}) });
  const old = s.slots[slot];
  if (old) spawnDrop(ctx, s, old, s.aim, SWAP);
  s.slots[slot] = item;
  equip(ctx, s, slot, from);
}
