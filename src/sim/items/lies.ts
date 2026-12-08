/**
 * Items that lie in the world as things of their own (`ItemDef.lies`: Strike's bomb): let go of — by G, at a death,
 * as their carrier leaves the match —, such an item becomes an entity of the kind it names (that kind's `letGo`),
 * never a weapon on the floor; and a death lets go of every one of them, not only the one in hand. What takes it up
 * again is the kind's own rule (the bomb: an attacker walking over it).
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { entityKinds } from "../world/kind-registry";
import { NO_ITEM, unstow, type ItemInstance } from "./inventory";

/** Does item `id` lie as a thing of its own when let go of? */
export const liesAlone = (id: string): boolean => ITEMS.find(id)?.lies !== undefined;

/** `s` lets go of `it`, an item that lies as a thing of its own: out of its inventory and its hand, into the world as its kind makes it. */
export function letGoOf(ctx: SimContext, s: Soldier, it: ItemInstance, why: string): void {
  const kindId = ITEMS.get(it.def).lies;
  const kind = kindId === undefined ? undefined : entityKinds()[kindId];
  if (!kind?.letGo) throw new Error(`Item "${it.def}" lies as "${kindId}", a kind that lets nothing go`);
  unstow(s, it.uid);
  if (s.hand === it.uid) s.hand = NO_ITEM;
  if (s.lastHand === it.uid) s.lastHand = NO_ITEM;
  kind.letGo(ctx, s, it, why);
}

/** `s` lets go of every item it carries that lies as a thing of its own (a death, leaving the match). */
export function letGoOfAll(ctx: SimContext, s: Soldier, why: string): void {
  for (const it of [...s.items]) if (liesAlone(it.def)) letGoOf(ctx, s, it, why);
}
