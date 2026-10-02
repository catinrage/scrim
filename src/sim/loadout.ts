/**
 * The loadout: what is in hand as a gun or a blade sees it, the scope, and
 * a soldier (re)spawning with its game mode's loadout (sim/teams/modes.ts:
 * the sandbox's is content/kits.ts's — a primary, a sidearm, a knife, one of
 * each grenade) and every weapon timer at rest. What a soldier carries and
 * its queries are sim/items/inventory.ts.
 */
import type { SimContext } from "./context";
import { categoryAt, categoryIndex, fillLoadout, inCategory, newItem, onBelt, pickOf, stow, unstow, wielded, type Holding, type ItemInstance, type ItemLike, type ItemUids, type LoadoutEntry } from "./items/inventory";
import type { ItemId } from "./items/types";
import { ownHands } from "./items/wielder";
import { scopeTo } from "./items/zoom";
import { SINCE_SHOT_CAP, type Soldier } from "./state";

/**
 * The gun or blade the hands use, with its magazine (null: nothing, or a stack from a belt — a grenade): what is in
 * hand, or the pistol held with a riot shield (sim/items/inventory.ts `wielded`).
 */
export function heldItem<I extends ItemLike>(s: Holding<I>): I | null {
  const it = wielded(s);
  return it && !onBelt(it.def) ? it : null;
}

/** Change a soldier's scope level, announcing it. */
export function setScope(ctx: SimContext, s: Soldier, level: number): void {
  if (s.scope !== level) scopeTo(ctx, ownHands(s), level);
}

/** A fresh `loadout` (its game mode's: the sandbox's is the spawn primary, a sidearm, a knife, one of each grenade) and every weapon timer at rest. */
export function resetLoadout(uids: ItemUids, s: Soldier, loadout: readonly LoadoutEntry[]): void {
  fillLoadout(s, uids, loadout);
  restHands(s);
}

/** Every weapon timer of `s` at rest, whatever it carries (a spawn's; a survivor's as a new round begins: sim/strike/reset.ts). */
export function restHands(s: Soldier): void {
  s.drawTimer = 0;
  s.fireCooldown = 0;
  s.reloadTimer = 0;
  s.reloadStage = "idle";
  s.burst = 0;
  s.spread = 0;
  s.recoil = 0;
  s.scope = 0;
  s.grenadeHold = 0;
  s.actionTimer = 0;
  s.sinceShot = SINCE_SHOT_CAP;
  s.triggerArmed = false;
  s.burstLeft = 0;
  s.charge = 0;
}

// --------------------------------------------- shortcuts (tests, the debug API)

/**
 * A fresh `id` in its category at once — the tests' and the debug API's
 * shortcut, never a rule of play (no event; nothing drops): in place of what
 * the category holds of it, or of the one a full category last held; a
 * belt's kind already carried stays as it is. The hand follows it when it
 * took the place of what was in hand.
 */
export function putIn(uids: ItemUids, s: Soldier, id: ItemId): ItemInstance {
  const carried = onBelt(id) ? s.items.find((x) => x.def === id) : undefined;
  if (carried) return carried;
  const index = categoryIndex(id);
  const it = newItem(uids, id);
  const there = inCategory(s, index);
  const full = there.length >= (categoryAt(index)?.capacity ?? 1);
  const out = there.find((x) => x.def === id) ?? (full ? (pickOf(s, index, { infiniteAmmo: true }) ?? there[0] ?? null) : null);
  if (out) {
    unstow(s, out.uid);
    if (s.hand === out.uid) s.hand = it.uid;
    if (s.picks[index] === out.uid) s.picks[index] = it.uid;
  }
  stow(s, it);
  return it;
}

/** Hold `it` (carried) at once: no draw, no event (tests, the debug API). */
export function holdNow(s: Soldier, it: ItemInstance): void {
  s.hand = it.uid;
  s.picks[categoryIndex(it.def)] = it.uid;
}

/** `putIn`, then in hand, drawn and ready to use. */
export function armWith(uids: ItemUids, s: Soldier, id: ItemId): ItemInstance {
  const it = putIn(uids, s, id);
  holdNow(s, it);
  s.drawTimer = 0;
  return it;
}
