import type { SimContext } from "../context";
import { ammoChange } from "../hooks/control-values";
/**
 * What a soldier carries (docs/design/foundation.md §3.5 "What a soldier
 * carries"): `Soldier.items`, an ordered list of item instances — by
 * category index, then in the order they came —, the one in hand
 * (`Soldier.hand`, a uid; NO_ITEM: none), the one held before it
 * (`lastHand`: what Q goes back to) and, per category, the one last held in
 * it (`picks`: what its key raises, a belt's selected kind).
 *
 * An instance (ItemInstance) is plain state: what it is, how many of it (a
 * stack), its magazine and reserve (they travel with the gun, CS-style: a gun
 * keeps them on the floor and in the next hands), what it is loaded with, its
 * mode, heat and spin, and whether worn equipment is on. Uids come from their
 * own counter, `state.nextItemUid` (`newItem`), so items never shift the ids
 * soldiers and entities are dealt.
 *
 * A cycling category stacks its kinds by default (the grenades), each usable
 * while one is left — or always, with infinite ammo (`carried`). A stack used
 * up stays on the belt until the next spawn. With `stacked: false`, its key
 * instead cycles independent weapons, such as the knife and another blade.
 *
 * This module is the data and the queries. Switching is
 * sim/items/switching.ts; what comes from and goes to the world (E, G, a
 * dead soldier's gun, `give`) sim/pickup.ts and sim/death.ts; the spawn kit
 * is its game mode's (a `LoadoutEntry` list: sim/teams/modes.ts, sim/loadout.ts).
 */
import { CATEGORIES, ITEMS } from "../content";
import type { Kit } from "../content/kits";
import { deepFreeze } from "../registry";
import { startMode } from "./modes";
import type { SimRules, Soldier } from "../state";
import type { AmmoId, CategoryDef, CategoryId, ItemDef, ItemId } from "./types";

/** No item: an empty hand (`Soldier.hand`, `lastHand`), no pick yet (`Soldier.picks`). */
export const NO_ITEM = -1;

/** One carried (or dropped) thing. Plain data in the state. */
export interface ItemInstance {
  /** Its own id (state.nextItemUid): kept on the floor and in the next hands. */
  readonly uid: number;
  /** What it is (an ITEMS id). */
  def: ItemId;
  /** How many of it: a stack's size (grenades); 1 for the rest. A stack used up stays carried at 0. */
  count: number;
  /** Rounds, fuel or charge in it (0: nothing to load — a blade, a grenade; worn with a battery: its seconds of use left). */
  mag: number;
  /** Spare rounds for it. */
  reserve: number;
  /** What it is loaded with ("": nothing). */
  ammo: AmmoId;
  /** Its mode (ItemDef.modes' index; a fresh one's: sim/items/modes.ts startMode — 0, but a suppressed gun's bare). */
  mode: number;
  /** 0..1: it overheats at the top (ItemDef.heat). */
  heat: number;
  /** 0..1: spun up at the top (ItemDef.spin). */
  spin: number;
  /** Worn equipment switched on, or raised. */
  on: boolean;
  // appended (foundation P3c: the item mechanics)
  /** Overheated (ItemDef.heat, sim/items/heat.ts): it will not fire until it has cooled to its `unlockAt`. */
  locked: boolean;
  /** How much of its next round a magazine that refills by itself has put back, 0..1 (AmmoUse.regen, sim/items/regen.ts). */
  regen: number;
  // appended (Phase 4: the laser rifle, sim/items/beam.ts)
  /** A beam's contact with what it is on (absent until it first fires). */
  beam?: BeamContact;
}

/**
 * What a beam is on (sim/items/beam.ts): the body (-1: none), how many ticks it has been on it (a miss takes two
 * back), the ticks to its next pulse, and the tick it last fired (a pause breaks the contact).
 */
export interface BeamContact {
  on: number;
  ticks: number;
  next: number;
  tick: number;
}

/**
 * A channelled use (bandaging, planting, a suppressor screwed on: sim/items/channel.ts) or a held E (defusing, later):
 * what (the action kind that started it), on what (an item's uid), and seconds left of how many.
 */
export interface Busy {
  what: string;
  ref: number;
  left: number;
  total: number;
  // appended (foundation P3c)
  /** The item it is on (its id: `ref`'s definition, kept for the events once the item is gone). */
  item: string;
  /** The button (a BUTTON bit) it needs held all along — letting go cancels it; 0: none. */
  hold: number;
  // appended (Phase 6: equipment; ConsumeAction.breaks)
  /** Moving faster than this (m/s) cancels it; 0: movement never does. */
  speed: number;
  /** A blow landing cancels it (not a status's own pulses). */
  hurt: boolean;
  // appended (Heist's world pieces: a held E, sim/world/interact.ts)
  /**
   * The entity a held E is on (a door whose lock is being picked, a fuse box): absent for an item's own channel. Its
   * `ref` is then the tool it needs (NO_ITEM: bare hands), and what it does when it has run its time is that entity's
   * kind's (`InteractDef.done`).
   */
  entity?: number;
  // appended (cuffs from behind: sim/items/restrain.ts)
  /** The enemy a restraint is going on who is free to move (no status holds him), as he stood and faced when it began. */
  on?: { readonly id: number; readonly x: number; readonly y: number; readonly aim: number };
}

/** Where item uids come from: the state's counter (a standalone soldier in a test brings its own). */
export interface ItemUids {
  nextItemUid: number;
}

/** What an inventory is read from: a Soldier. */
export type Carrier = Pick<Soldier, "items" | "hand">;

/**
 * What the questions below need of an item: which it is. The sim's own instance has it, and so has what a client
 * knows of one (sim/known.ts: an item on another's body without its counts, one's own without the server's fields).
 */
export type ItemLike = Pick<ItemInstance, "uid" | "def">;
/** An item whose stack is known too: one's own, or the sim's. */
export type CountedItem = ItemLike & Pick<ItemInstance, "count">;
/**
 * An inventory to read: a soldier's — the sim's own, or what a client knows of one. What a question finds in it is
 * what it was handed (`I`): the sim's instance of the sim's soldier, a client's of a client's.
 */
export interface Carrying<I extends ItemLike = ItemLike> {
  readonly items: readonly I[];
}
/** An inventory and the hand that holds one of it. */
export interface Holding<I extends ItemLike = ItemLike> extends Carrying<I> {
  readonly hand: number;
}

/** Which rules decide whether a stack is usable. */
type AmmoRules = Pick<SimRules, "infiniteAmmo">;

/**
 * A fresh `id`: one of it, a full magazine and its reserve, loaded with its first kind of round (worn with a battery:
 * charged).
 */
export function newItem(uids: ItemUids, id: ItemId, count = 1): ItemInstance {
  const def = ITEMS.get(id);
  const ammo = def.ammo;
  return {
    uid: uids.nextItemUid++,
    def: id,
    count,
    mag: ammo?.magazine ?? def.worn?.passive.battery ?? 0,
    reserve: ammo?.reserve ?? 0,
    ammo: ammo?.types[0] ?? "",
    mode: startMode(def),
    heat: 0,
    spin: 0,
    // (Worn equipment that is not switched — `WornDef.fixed`: a cloak — works from the moment it is worn.)
    on: def.worn?.fixed === true,
    locked: false,
    regen: 0,
  };
}

// ------------------------------------------------------------ categories

/** An item's category. */
export const categoryOf = (id: ItemId): CategoryDef => CATEGORIES.get(ITEMS.get(id).category);

/** The index of an item's category: its key (`Command.slot`), its place on the HUD and in `Soldier.items`. */
export const categoryIndex = (id: ItemId): number => categoryOf(id).index;

/** The category at `index` (a category's index is its place in CATEGORIES), or null. */
export const categoryAt = (index: number): CategoryDef | null => CATEGORIES.all[index] ?? null;

/** A stack carried on a belt. Cycling independent weapons (knife + another melee weapon) do not stack. */
export const onBelt = (id: ItemId): boolean => {
  const c = categoryOf(id);
  return c.stacked ?? c.cycles;
};

// --------------------------------------------------------------- queries

/** The instance `uid` a soldier carries (null: none). */
export function itemOf<I extends ItemLike>(s: Carrying<I>, uid: number): I | null {
  if (uid < 0) return null;
  for (const it of s.items) if (it.uid === uid) return it;
  return null;
}

/** What is in hand (null: nothing — a dead soldier whose gun flew; later seated or busy). */
export const held = <I extends ItemLike>(s: Holding<I>): I | null => itemOf(s, s.hand);

/**
 * Bare hands: what a soldier holding nothing uses — no action, the knife's
 * run speed. Not an item (not in ITEMS); nothing living holds it today.
 */
export const HANDS: ItemDef = deepFreeze({
  id: "hands",
  name: "Hands",
  category: "melee",
  tags: [],
  weight: 0,
  runSpeed: 5,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
});

/** May the hands let go of an item of `def` — G, a swap (`ItemDef.droppable`: anything but a part of a mount or a body)? */
export const mayDrop = (def: ItemDef): boolean => def.droppable !== false;

/** Does a death fling an item of `def` (`droppable` true: a gun)? What else is carried stays with the body. */
export const flungAtDeath = (def: ItemDef): boolean => def.droppable === true;

/** The definition of what is in hand (HANDS when nothing is). */
export function heldDef(s: Holding): ItemDef {
  const it = held(s);
  return it ? ITEMS.get(it.def) : HANDS;
}

/** The category index of what is in hand (NO_ITEM: nothing). */
export function handCategory(s: Holding): number {
  const it = held(s);
  return it ? categoryIndex(it.def) : NO_ITEM;
}

/**
 * What the other hand holds with a shield `def` (its `pair` category's item carried: the sidearm), or null — none
 * carried, or `def` is no shield.
 */
export function pairOf<I extends ItemLike>(s: Carrying<I>, def: ItemDef): I | null {
  const pair = def.shield?.pair;
  if (pair === undefined) return null;
  const index = CATEGORIES.get(pair).index;
  for (const it of s.items) if (categoryIndex(it.def) === index) return it;
  return null;
}

/**
 * What the hands fight with: what is in hand — or, a shield in hand (the riot shield), what the other hand holds with
 * it (its pair: the sidearm; null: the shield alone). Its Fire, R, magazine, spread and bot hints are the hands'.
 */
export function wielded<I extends ItemLike>(s: Holding<I>): I | null {
  const it = held(s);
  if (!it) return null;
  const def = ITEMS.get(it.def);
  return def.shield ? pairOf(s, def) : it;
}

/** The definition of what the hands fight with (`wielded`; HANDS when nothing: a shield alone, empty hands). */
export function wieldedDef(s: Holding): ItemDef {
  const it = wielded(s);
  return it ? ITEMS.get(it.def) : HANDS;
}

/**
 * Usable: one left in the stack, or anything while ammo is infinite (a gun or a blade always: its count is 1) —
 * and a detonator (an item one of whose actions detonates) with none left: what it placed is still out there.
 */
export const carried = (it: Pick<ItemInstance, "count" | "def">, rules: AmmoRules): boolean => rules.infiniteAmmo || it.count > 0 || detonates(ITEMS.get(it.def));

/** One of its actions sets off what it placed (a satchel's Alt: sim/items/detonate.ts). */
const detonates = (def: ItemDef): boolean => def.fire?.kind === "detonate" || def.alt?.kind === "detonate";

/**
 * Is nothing left in `it` — as far as is known? How much is in an item is its bearer's to know (sim/field-groups.ts:
 * of anyone else's a client is told nothing, and takes it to have some): what runs or shows while there is any — an
 * engine idling on its fuel, a pilot light, a round in a launcher's mouth — asks this.
 */
export const spent = (it: Readonly<Partial<Pick<ItemInstance, "mag">>>): boolean => it.mag !== undefined && it.mag <= 0;

/** Some of the stack is left to use up (or ammo is infinite): what a throw, a deploy and a consume need. */
export const stocked = (it: Pick<ItemInstance, "count">, rules: AmmoRules): boolean => rules.infiniteAmmo || it.count > 0;

/** The items in category `index`, in order. */
export function inCategory<I extends ItemLike>(s: Carrying<I>, index: number): I[] {
  return s.items.filter((it) => categoryIndex(it.def) === index);
}

/** Whether category `index` holds something to switch to (a belt: any kind still carried). */
export function owns(s: Carrying<CountedItem>, index: number, rules: AmmoRules): boolean {
  for (const it of s.items) if (categoryIndex(it.def) === index && carried(it, rules)) return true;
  return false;
}

/** What category `index`'s key raises: the one last held in it while still carried, else its first that is (null: none). */
export function pickOf<I extends CountedItem>(s: Carrying<I> & { readonly picks: readonly number[] }, index: number, rules: AmmoRules): I | null {
  const last = itemOf(s, s.picks[index] ?? NO_ITEM);
  if (last && categoryIndex(last.def) === index && carried(last, rules)) return last;
  for (const it of s.items) if (categoryIndex(it.def) === index && carried(it, rules)) return it;
  return null;
}

/** The next kind on `it`'s belt after it that is still carried (null: no other). */
export function nextOnBelt<I extends CountedItem>(s: Carrying<I>, it: I, rules: AmmoRules): I | null {
  const belt = inCategory(s, categoryIndex(it.def));
  const at = belt.indexOf(it);
  for (let k = 1; k <= belt.length; k++) {
    const next = belt[(at + k) % belt.length]!;
    if (next !== it && carried(next, rules)) return next;
  }
  return null;
}

// ------------------------------------------------------------- the order

/** The best thing to hold, by category: what a drop, or a belt run dry, falls back to (and the order bots rank their weapons in). */
export const BEST: readonly CategoryId[] = ["primary", "heavy", "secondary", "melee"];
/** Where Q goes when what was left is gone: the one held before it, else these categories' picks, in order. */
const LAST: readonly CategoryId[] = ["melee", "secondary", "primary", "grenade", "heavy", "deployable", "consumable"];

/** The best thing to hold (null: nothing at all). */
export function bestItem(s: Soldier, rules: AmmoRules): ItemInstance | null {
  for (const id of BEST) {
    const it = pickOf(s, CATEGORIES.get(id).index, rules);
    if (it) return it;
  }
  return null;
}

/**
 * What Q goes back to once `left` (what was just left) is gone: `older` (the
 * one before it), else the first of LAST's picks — never anything in the
 * category now in hand. The hand itself when nothing else is carried (Q
 * then does nothing).
 */
export function lastFallback(s: Soldier, older: number, rules: AmmoRules): number {
  const inHand = handCategory(s);
  const before = itemOf(s, older);
  if (before && categoryIndex(before.def) !== inHand && carried(before, rules)) return before.uid;
  for (const id of LAST) {
    const index = CATEGORIES.get(id).index;
    if (index === inHand) continue;
    const it = pickOf(s, index, rules);
    if (it) return it.uid;
  }
  return s.hand;
}

// -------------------------------------------------------------- changes

/** Put `it` in its place: after everything of its category and before (by category index, then in the order they came). */
export function stow(s: Carrier, it: ItemInstance): void {
  const index = categoryIndex(it.def);
  let at = s.items.length;
  while (at > 0 && categoryIndex(s.items[at - 1]!.def) > index) at--;
  s.items.splice(at, 0, it);
}

/** Take instance `uid` out of the inventory (null: not carried). What was in hand is then in no hand. */
export function unstow(s: Carrier, uid: number): ItemInstance | null {
  const at = s.items.findIndex((it) => it.uid === uid);
  if (at < 0) return null;
  const [it] = s.items.splice(at, 1);
  return it!;
}

/**
 * Every carried item's spare rounds back up to what a fresh one comes with
 * (`AmmoUse.reserve`, never lowering one that has more): what an ammo box and
 * a consumable that refills do. Magazines and stacks are left as they are.
 */
export function refillReserves(s: Pick<Soldier, "items"> & { readonly id?: number }, ctx?: SimContext): void {
  for (const it of s.items) {
    const ammo = ITEMS.get(it.def).ammo;
    if (ammo && it.reserve < ammo.reserve) { if (ctx) ammoChange(ctx, s.id ?? -1, it, { reserve: ammo.reserve }, "refill"); else it.reserve = ammo.reserve; }
  }
}

/**
 * Everything carried restocked (the sandbox's "Refill ammo", `Sim.refill`):
 * every magazine and every reserve back up to a fresh one's (never lowering
 * one that has more), every stack a belt used up back to one. A battery's
 * charge (worn equipment's `mag`) is left as it is.
 */
export function restock(s: Pick<Soldier, "items"> & { readonly id?: number }, ctx?: SimContext): void {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    const ammo = def.ammo;
    if (ctx) {
      ammoChange(ctx, s.id ?? -1, it, { mag: ammo ? Math.max(it.mag, ammo.magazine) : it.mag, reserve: ammo ? Math.max(it.reserve, ammo.reserve) : it.reserve, count: Math.max(1, it.count) }, "refill");
      continue;
    }
    if (ammo) {
      it.mag = Math.max(it.mag, ammo.magazine);
      it.reserve = Math.max(it.reserve, ammo.reserve);
    }
    if (it.count < 1) it.count = 1;
  }
}

/** An empty `picks`: one per category, none yet. */
export const noPicks = (): number[] => CATEGORIES.all.map(() => NO_ITEM);

/** One thing a soldier (re)spawns with (a game mode's loadout, sim/teams/modes.ts): an item, fresh, and how many of it (a stack; 1 by default). */
export interface LoadoutEntry {
  readonly item: ItemId;
  readonly count?: number;
}

/** A kit as a loadout: `primary` (null: none), then the kit's rest, one of each. */
export const kitLoadout = (kit: Kit, primary: ItemId | null): LoadoutEntry[] => (primary === null ? kit.rest : [primary, ...kit.rest]).map((item) => ({ item }));

/**
 * Dress a soldier in a kit: `primary` (null: none) and the kit's rest, fresh,
 * each in its category; the best of them in hand, Q set to go back to what
 * LAST ranks first (the knife), each category's first item its pick.
 */
export function fillKit(s: Soldier, uids: ItemUids, kit: Kit, primary: ItemId | null): void {
  fillLoadout(s, uids, kitLoadout(kit, primary));
}

/**
 * Dress a soldier in a loadout: each entry fresh, in its category, in the
 * order given (uids in that order); the best of them in hand, Q set to go
 * back to what LAST ranks first, each category's first item its pick.
 */
export function fillLoadout(s: Soldier, uids: ItemUids, loadout: readonly LoadoutEntry[]): void {
  s.items = [];
  for (const e of loadout) stow(s, newItem(uids, e.item, e.count ?? 1));
  s.picks = noPicks();
  for (const it of s.items) {
    const index = categoryIndex(it.def);
    if (s.picks[index] === NO_ITEM) s.picks[index] = it.uid;
  }
  const fresh = { infiniteAmmo: false };
  s.hand = bestItem(s, fresh)?.uid ?? NO_ITEM;
  s.lastHand = lastFallback(s, NO_ITEM, fresh);
  s.busy = null;
}
