/**
 * What goes into a soldier's inventory from the world, and back (PLAN §4;
 * docs/design/foundation.md §3.5 "Rules"). G tosses the item in hand forward
 * — one that can be dropped: a gun — and raises the next best; E picks up
 * the nearest item on the floor or a rack within reach (PICKUP_RADIUS, and
 * not behind a wall, however close) into its category, letting go of what a
 * full category held (a swap), and raises it; `give` (a sandbox action: the
 * give-weapon picker, `Sim.give`) puts a fresh item in the same way. A
 * rack's gun comes fresh and empties the rack for RACK_RESPAWN seconds. The
 * items lying about — loose ones tumbling, racks refilling — are
 * sim/drops.ts; which one E reaches is the world's rule for everything E
 * acts on (sim/world/interact.ts), `pickUp` what it does to an item.
 */
import { CATEGORIES, ITEMS } from "./content";
import type { SimContext } from "./context";
import { RACK_RESPAWN, spawnDrop, type PickupEntity, type RackEntity } from "./drops";
import { bestItem, held, inCategory, newItem, NO_ITEM, pickOf, stow, unstow, type ItemInstance } from "./items/inventory";
import { cancelChannel } from "./items/channel";
import { cancelReload } from "./items/reload";
import { equip } from "./items/switching";
import type { ItemId } from "./items/types";
import { setScope } from "./loadout";
import type { Soldier } from "./state";
import { interact } from "./world/interact";

/** Throw speeds (m/s): G tosses the gun forward; a swap just lets go (a death flings it: sim/death.ts DEATH_FLING). */
const TOSS = { speed: 3, up: 1.2 } as const;
const SWAP = { speed: 1.2, up: 0.8 } as const;
/** A loose weapon can be picked up once it is this low (m). */
export const PICKUP_MAX_Z = 0.5;

/** G: toss the item in hand forward (if it can be dropped: a gun) and raise the next best. */
export function dropHeld(ctx: SimContext, s: Soldier): void {
  const it = held(s);
  if (!it || !ITEMS.get(it.def).droppable) return;
  cancelChannel(ctx, s);
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  unstow(s, it.uid);
  spawnDrop(ctx, s, it, s.aim, TOSS);
  const next = bestItem(s, ctx.state.rules);
  if (next) equip(ctx, s, next, it);
  else s.hand = NO_ITEM;
}

/** E: act on the nearest thing in reach (sim/world/interact.ts) — today, pick up an item (`pickUp`). */
export function tryPickup(ctx: SimContext, s: Soldier): void {
  interact(ctx, s);
}

/** Pick item `d` up into its category — a full one lets go of what it held — and raise it (the pickup kind's E, sim/drops.ts PICKUP). */
export function pickUp(ctx: SimContext, s: Soldier, d: PickupEntity): void {
  const from = held(s);
  cancelReload(ctx, s);
  ctx.world.remove(d, "picked-up");
  const racked = d.rack >= 0;
  if (racked) {
    const rack = ctx.world.get(d.rack) as RackEntity | undefined;
    if (rack) {
      rack.pickup = -1;
      rack.timer = RACK_RESPAWN;
    }
  }
  ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: d.item.def, ...(racked ? { fromRack: true } : {}) });
  equip(ctx, s, receive(ctx, s, d.item), from);
}

/**
 * Give soldier `s` a fresh `id` (a sandbox action: `Sim.give`), as a pickup
 * would put it in: a belt's kind already carried takes one more onto its
 * stack (up to the item's `stack`; nothing is raised); anything else goes
 * into its category — a full one lets go of what it held — and is raised.
 * Emits `give`. Returns what is now carried of it.
 */
export function give(ctx: SimContext, s: Soldier, id: ItemId): ItemInstance {
  ctx.emit("give", { soldierId: s.id, item: id });
  const stack = topUp(s, id);
  if (stack) return stack;
  // Worn equipment is carried, never raised: it goes on with Command.equip (sim/items/toggle.ts).
  if (CATEGORIES.get(ITEMS.get(id).category).worn) return receive(ctx, s, newItem(ctx.state, id));
  const from = held(s);
  cancelReload(ctx, s);
  const it = receive(ctx, s, newItem(ctx.state, id));
  equip(ctx, s, it, from);
  return it;
}

/** One more of `id` onto a belt's stack of it, when it is a belt's kind already carried (null: it is not). */
function topUp(s: Soldier, id: ItemId, count = 1): ItemInstance | null {
  const def = ITEMS.get(id);
  if (!CATEGORIES.get(def.category).cycles) return null;
  const same = s.items.find((x) => x.def === id);
  if (!same) return null;
  same.count = Math.min(def.stack, same.count + count);
  return same;
}

/**
 * Put `it` in its category and say what is now carried of it: onto a belt's
 * stack of the same kind, or in its own right — a category already holding
 * as many kinds as it can lets go of the one last held in it first (tossed
 * aside if it can be dropped, a gun; gone if not).
 */
function receive(ctx: SimContext, s: Soldier, it: ItemInstance): ItemInstance {
  const stack = topUp(s, it.def, it.count);
  if (stack) return stack;
  const category = CATEGORIES.get(ITEMS.get(it.def).category);
  const there = inCategory(s, category.index);
  // Worn equipment takes the place of what is worn in its slot (one gas mask on a face).
  const slot = ITEMS.get(it.def).worn?.slot;
  const sameSlot = slot === undefined ? undefined : there.find((x) => ITEMS.get(x.def).worn?.slot === slot);
  if (sameSlot || there.length >= category.capacity) {
    const out = sameSlot ?? pickOf(s, category.index, { infiniteAmmo: true }) ?? there[0]!;
    unstow(s, out.uid);
    if (ITEMS.get(out.def).droppable) spawnDrop(ctx, s, out, s.aim, SWAP);
  }
  stow(s, it);
  return it;
}
