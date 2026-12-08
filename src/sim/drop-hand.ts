/**
 * What the hands let go of on purpose (the owner's ask of 2026-10-07: "every item should be droppable"): G tosses the
 * item in hand forward, whatever it is — a gun, a blade, a grenade, a mine, a bandage, the drone's case —, and the
 * drop-gear key (`Command.dropGear`) what is worn and never held: night vision, a mask, a cloak, a lockpick, a defuse
 * kit. What lets go of an item is its definition's `droppable` (sim/items/types.ts `Droppable`): anything but `false`
 * here; a death flings only what is `true` (sim/death.ts: the guns, as ever).
 *
 * - **What lies**: the very instance — its magazine, reserve, battery and uid — as a pickup (sim/drops.ts), or, for
 *   what lies as a thing of its own (`ItemDef.lies`: the bomb), that thing (sim/items/lies.ts).
 * - **A stack** (a belt's kind: grenades, mines, bandages) goes one at a time, as CS drops grenades: one of it lies
 *   there with a uid of its own, the rest stay in hand; the last one goes as itself, and the hands raise what a
 *   used-up kind gives way to (the best thing carried; with none of the guns and blades, what Q would go to).
 * - **Worn equipment** comes off as it goes: what it does stops (`on` false — a cloak, never switched, stays on),
 *   and a channel on it (goggles going down) stops too.
 * - **Not**: an item bound to what it threw while that is out there (a rift dagger: it is not in the hand), a stack
 *   with none left (a satchel's detonator, its charges out), and — while the soldier carries something G lets go of
 *   first (a bag of loot: `EntityKindDef.takesDrop`) — the item in hand: G is the bag's.
 *
 * Everything else is a dropped gun's: the drop wait (sim/pickup.ts OWN_DROP_WAIT), the interest rules (a pickup, seen
 * as any), a round taking what lies loose (the pickup kind is round-scoped), E and walking over it to take it up.
 */
import { DROP_GEAR_ANY } from "./command";
import { CATEGORIES, ITEMS } from "./content";
import type { SimContext } from "./context";
import { spawnDrop } from "./drops";
import { cancelChannel } from "./items/channel";
import { bestItem, carried, categoryOf, held, itemOf, lastFallback, mayDrop, nextOnBelt, NO_ITEM, onBelt, unstow, type ItemInstance } from "./items/inventory";
import { letGoOf, liesAlone } from "./items/lies";
import { cancelReload } from "./items/reload";
import { equip } from "./items/switching";
import { boundOut, boundThrow } from "./items/throw";
import { wornIn } from "./items/toggle";
import type { ItemDef } from "./items/types";
import { setScope } from "./loadout";
import type { Soldier } from "./state";
import { entityKinds } from "./world/kind-registry";
import { noteWear } from "./armour/wear";

/** Throw speeds (m/s): G tosses what is in hand forward, and what is worn a little less far (it is taken off first). */
export const TOSS = { speed: 3, up: 1.2 } as const;
const TOSS_WORN = { speed: 1.8, up: 1 } as const;

/** Does `s` carry something G lets go of before the item in hand (a bag of loot: `EntityKindDef.takesDrop`)? */
export function dropTaken(ctx: SimContext, s: Soldier): boolean {
  for (const kind of Object.values(entityKinds())) {
    const takes = kind.takesDrop;
    if (!takes) continue;
    for (const e of ctx.world.all(kind)) if (takes(ctx, e, s)) return true;
  }
  return false;
}

/** Is there one of `it` the hands may let go of now (one left of a stack; not bound to what it threw, out there)? */
function loose(ctx: SimContext, s: Soldier, it: ItemInstance, def: ItemDef): boolean {
  if (!mayDrop(def) || it.count < 1) return false;
  const bound = boundThrow(def);
  return !(bound && boundOut(ctx, s.id, bound));
}

/** G: toss the item in hand forward — one of a stack — and raise the next best when it is gone from the hand. */
export function dropHeld(ctx: SimContext, s: Soldier): void {
  const it = held(s);
  if (!it) return;
  const def = ITEMS.get(it.def);
  if (!loose(ctx, s, it, def) || dropTaken(ctx, s)) return;
  cancelChannel(ctx, s);
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  // (A pulled pin goes back in: the grenade is let go of, not thrown.)
  s.grenadeHold = 0;
  const rules = ctx.state.rules;
  // One of a stack: it lies there, the rest stay in hand — the next one comes out of the pouch.
  if (it.count > 1) {
    spawnDrop(ctx, s, oneOf(ctx, it), s.aim, TOSS);
    it.count -= 1;
    s.drawTimer = def.drawTime;
    return;
  }
  // The last of a belt's kind gives way as a used-up one does (sim/items/switching.ts `useUp`): its belt's next kind,
  // what was held before it, the best; anything else to the best thing carried, as a gun ever did.
  const after = onBelt(it.def) ? (nextOnBelt(s, it, rules) ?? before(ctx, s, it)) : null;
  // One that lies as a thing of its own — the bomb — is put down as that (sim/items/lies.ts).
  if (liesAlone(it.def)) letGoOf(ctx, s, it, "dropped");
  else {
    unstow(s, it.uid);
    spawnDrop(ctx, s, it, s.aim, TOSS);
  }
  const next = after ?? bestItem(s, rules) ?? itemOf(s, lastFallback(s, NO_ITEM, rules));
  if (next) equip(ctx, s, next, it);
  else s.hand = NO_ITEM;
}

/** One of stack `it`, to lie on its own: its very state, a count of one, a uid of its own. */
function oneOf(ctx: SimContext, it: ItemInstance): ItemInstance {
  return { ...it, uid: ctx.state.nextItemUid++, count: 1 };
}

/** What was held before `it`'s category came up, while still carried (what a used-up kind gives way to). */
function before(ctx: SimContext, s: Soldier, it: ItemInstance): ItemInstance | null {
  const was = itemOf(s, s.lastHand);
  return was && was !== it && categoryOf(was.def).index !== categoryOf(it.def).index && carried(was, ctx.state.rules) ? was : null;
}

/**
 * The drop-gear key: take off and toss what is worn in slot `which` (WORN_SLOTS' index), or — DROP_GEAR_ANY — the
 * first piece of equipment carried (worn in a slot or not: a lockpick, a defuse kit).
 */
export function dropGear(ctx: SimContext, s: Soldier, which: number): void {
  const it = which === DROP_GEAR_ANY ? firstGear(s) : wornIn(s, which);
  if (!it) return;
  const def = ITEMS.get(it.def);
  if (!loose(ctx, s, it, def)) return;
  // Goggles half down (a toggle's channel on them) stop where they are.
  if (s.busy?.ref === it.uid) cancelChannel(ctx, s);
  unstow(s, it.uid);
  if (s.lastHand === it.uid) s.lastHand = NO_ITEM;
  // Taken off, it does nothing (a cloak, which is never switched, is on wherever it is).
  it.on = def.worn?.fixed === true;
  noteWear(ctx, s, it, false);
  spawnDrop(ctx, s, it, s.aim, TOSS_WORN);
}

/** The first piece of equipment `s` carries (the worn category's, in the order it came), or null. */
function firstGear(s: Soldier): ItemInstance | null {
  for (const it of s.items) if (CATEGORIES.get(ITEMS.get(it.def).category).worn) return it;
  return null;
}

/** Script-directed exact-instance drop; held and worn items retain the ordinary lifecycle. */
export function dropItem(ctx: SimContext, s: Soldier, uid: number): boolean {
  const it = itemOf(s, uid);
  if (!s.alive || !it || !loose(ctx,s,it,ITEMS.get(it.def))) return false;
  if (s.hand === uid) {
    const count = it.count;
    dropHeld(ctx,s);
    return !s.items.includes(it) || it.count < count;
  }
  const worn = CATEGORIES.get(ITEMS.get(it.def).category).worn;
  if (s.busy?.ref === it.uid) cancelChannel(ctx,s);
  if (it.count > 1) {
    spawnDrop(ctx,s,oneOf(ctx,it),s.aim,TOSS); it.count--;
    return true;
  }
  if (liesAlone(it.def)) { letGoOf(ctx,s,it,"dropped"); return true; }
  unstow(s,it.uid);
  if (s.lastHand === it.uid) s.lastHand = NO_ITEM;
  if (worn) { it.on = ITEMS.get(it.def).worn?.fixed === true; noteWear(ctx,s,it,false); }
  spawnDrop(ctx,s,it,s.aim,worn ? TOSS_WORN : TOSS);
  return true;
}
