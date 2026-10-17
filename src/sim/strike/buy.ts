/**
 * Buying (docs/plan M6.3): what the catalogue sells (content/strike-catalogue.ts
 * BUYS) put in a soldier's hands for its money, and given back.
 *
 * - **The judgement** (`buyRefusal`): the server's — and, asked by a client of
 *   its own soldier, the buy list's, so what the list greys out is what the
 *   server would refuse. A purchase is refused, in this order, when the match
 *   is over ("over"), the buyer is down ("dead"), the entry is the other
 *   side's ("side") or sells an item the content does not have yet ("none":
 *   the defuse kit until the bomb brings it), buy time has run out ("time"),
 *   the buyer stands in no buy zone of its side ("zone"), it has no room for
 *   it ("room": the same gun carried already, a grenade kind at its limit or
 *   the belt at four, armour that is whole), or it cannot pay ("money").
 * - **A purchase** (`buy`): a gun goes into its category as a pickup would —
 *   what the category held is let go of at the buyer's feet, for a team mate
 *   to take — and is raised; a grenade onto the belt; armour onto the body
 *   (kevlar up to whole, a helmet with it — the helmet alone, at its own
 *   price, over kevlar that is whole). What was paid is kept on the buyer
 *   (`Soldier.bought`) until the next round.
 * - **A refund** (`refund`): the last purchase of an entry this round, while
 *   buying is still open, given back for what was paid — if it was not used:
 *   a gun still carried with every round in it, a grenade not thrown, armour
 *   no blow has touched (and no armour bought over it since). "unbought":
 *   nothing of it was bought this round; "used": it was.
 *
 * Money that does not run out (practice: the mode's `freeMoney`) pays nothing
 * and gets nothing back.
 */
import { BUYS, CATEGORIES, ITEMS } from "../content";
import { STRIKE_ECONOMY } from "../content/strike";
import { BOTH_SIDES, type BuyDef } from "../content/strike-catalogue";
import type { SimContext, SimRead } from "../context";
import { bestItem, itemOf, newItem, NO_ITEM, unstow, type ItemInstance } from "../items/inventory";
import { equip } from "../items/switching";
import type { OwnSoldier } from "../known";
import { takeItem } from "../pickup";
import type { Purchase, Soldier } from "../state";
import { pay } from "./economy";
import { buyZoneAt } from "./map";
import { buyOpen, sideOf, strikeOn } from "./state";
import type { StrikeState } from "./types";
import { askBuy } from "../hooks/economy";

/** What a purchase or a refund answers: "" — done —, or why not. */
export const BUY = {
  Done: "",
  /** Not a match of Strike (the action's answer in another mode). */
  Mode: "mode",
  Over: "over",
  Dead: "dead",
  /** No such entry, or one whose item the content does not have. */
  None: "none",
  Side: "side",
  Time: "time",
  Zone: "zone",
  Room: "room",
  Money: "money",
  /** A refund of what was not bought this round, or of what has been used since. */
  Unbought: "unbought",
  Used: "used",
} as const;

/** What `def` costs soldier `s`: its price — the helmet alone over kevlar that is whole. */
export function priceFor(def: BuyDef, s: Readonly<Pick<OwnSoldier, "armour">>): number {
  return def.helmetOnly !== undefined && def.armour !== undefined && s.armour >= def.armour ? def.helmetOnly : def.price;
}

/** Is the item a belt's kind (a grenade: carried as a stack)? */
const onBelt = (item: string): boolean => CATEGORIES.get(ITEMS.get(item).category).cycles;

/** How many grenades `s` carries, all kinds told. */
function grenades(s: Readonly<Pick<OwnSoldier, "items">>): number {
  let n = 0;
  for (const it of s.items) if (onBelt(it.def)) n += it.count;
  return n;
}

/** Has `s` room for what `def` sells (see the header)? */
function hasRoom(s: Readonly<OwnSoldier>, def: BuyDef): boolean {
  if (def.item === undefined) {
    const whole = s.armour >= (def.armour ?? 0);
    return def.helmet ? !(whole && s.helmet) : !whole;
  }
  const carried = s.items.filter((it) => it.def === def.item);
  if (!onBelt(def.item)) return carried.length === 0;
  const count = carried.reduce((n, it) => n + it.count, 0);
  return count < (def.carry ?? 1) && grenades(s) < STRIKE_ECONOMY.grenades;
}

/** May `s` trade at all now — the match on, itself alive, buy time open, in a buy zone of its side? "": it may. */
function shopRefusal(ctx: SimRead, st: Readonly<StrikeState>, s: Readonly<OwnSoldier>): string {
  if (!strikeOn(st)) return BUY.Over;
  if (!s.alive) return BUY.Dead;
  if (!buyOpen(ctx.state.time, st)) return BUY.Time;
  if (st.buyAnywhere === 0 && !buyZoneAt(ctx.map.data, sideOf(ctx.state, s.team), s.x, s.y)) return BUY.Zone;
  return BUY.Done;
}

/** Why soldier `s` may not buy `def` now ("": it may): see the header. */
export function buyRefusal(ctx: SimRead, st: Readonly<StrikeState>, s: Readonly<OwnSoldier>, def: BuyDef): string {
  if (!strikeOn(st)) return BUY.Over;
  if (!s.alive) return BUY.Dead;
  if (def.side !== BOTH_SIDES && def.side !== sideOf(ctx.state, s.team)) return BUY.Side;
  if (def.item !== undefined && !ITEMS.has(def.item)) return BUY.None;
  const shop = shopRefusal(ctx, st, s);
  if (shop !== BUY.Done) return shop;
  if (!hasRoom(s, def)) return BUY.Room;
  if (st.freeMoney === 0 && s.money < priceFor(def, s)) return BUY.Money;
  return BUY.Done;
}

/** The catalogue's entries side `side` may buy, in the catalogue's order. */
export const buysFor = (side: number): readonly BuyDef[] => BUYS.all.filter((b) => b.side === BOTH_SIDES || b.side === side);

/** What the bought item is in `s`'s inventory now: one more on its belt's stack, or a fresh one in its category (raised). */
function carry(ctx: SimContext, s: Soldier, item: string): ItemInstance {
  if (onBelt(item)) {
    const stack = s.items.find((it) => it.def === item);
    if (stack) {
      stack.count++;
      return stack;
    }
    return takeItem(ctx, s, newItem(ctx.state, item), false);
  }
  return takeItem(ctx, s, newItem(ctx.state, item), true);
}

/** Soldier `s` buys entry `id`: "" — done — or why not (BUY). */
export function buy(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, id: string): string {
  const def = BUYS.find(id);
  if (!def) return BUY.None;
  const why = buyRefusal(ctx, st, s, def);
  // (Short of the money: the shop's hooks may make it cheaper — sim/hooks/economy.ts —, and then the money is asked of their price.)
  const hooked = ctx.hooks.buy.size > 0;
  if (why !== BUY.Done && !(hooked && why === BUY.Money)) return why;
  const priced = hooked ? askBuy(ctx, ctx.hooks.buy, s.id, def.id, st.freeMoney !== 0 ? 0 : priceFor(def, s)) : st.freeMoney !== 0 ? 0 : priceFor(def, s);
  if (typeof priced === "string") return priced;
  if (hooked && priced > s.money) return BUY.Money;
  const price = priced;
  const record: Purchase = { buy: def.id, price, uid: NO_ITEM, armour: s.armour, helmet: s.helmet };
  if (def.item === undefined) {
    s.armour = Math.max(s.armour, def.armour ?? 0);
    if (def.helmet) s.helmet = true;
  } else record.uid = carry(ctx, s, def.item).uid;
  s.bought.push(record);
  pay(ctx, st, s, -price, "bought", def.id);
  return BUY.Done;
}

/** Was what purchase `p` of `def` bought not used since (see the header)? `last`: no armour was bought after it. */
function unused(s: Readonly<Soldier>, def: BuyDef, p: Readonly<Purchase>, last: boolean): boolean {
  if (def.item === undefined) return last && s.armour === Math.max(p.armour, def.armour ?? 0) && s.helmet === (p.helmet || def.helmet === true);
  const it = itemOf(s, p.uid);
  if (!it || it.def !== def.item) return false;
  if (onBelt(def.item)) return it.count > 0;
  const ammo = ITEMS.get(def.item).ammo;
  return !ammo || (it.mag === ammo.magazine && it.reserve === ammo.reserve);
}

/** Item `it` leaves `s`'s inventory for good; what it held of it in hand gives way to the best it still carries. */
function giveUp(ctx: SimContext, s: Soldier, it: ItemInstance): void {
  const inHand = s.hand === it.uid;
  unstow(s, it.uid);
  if (!inHand) return;
  const next = bestItem(s, ctx.state.rules);
  if (next) equip(ctx, s, next, null);
  else s.hand = NO_ITEM;
}

/** Soldier `s` gives back its last purchase of entry `id` this round: "" — done, its money back — or why not (BUY). */
export function refund(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, id: string): string {
  const def = BUYS.find(id);
  if (!def) return BUY.None;
  const shop = shopRefusal(ctx, st, s);
  if (shop !== BUY.Done) return shop;
  let at = -1;
  let lastArmour = -1;
  s.bought.forEach((p, i) => {
    if (p.buy === def.id) at = i;
    if (p.uid === NO_ITEM) lastArmour = i;
  });
  if (at < 0) return BUY.Unbought;
  const p = s.bought[at]!;
  if (!unused(s, def, p, at === lastArmour)) return BUY.Used;
  if (def.item === undefined) {
    s.armour = p.armour;
    s.helmet = p.helmet;
  } else {
    const it = itemOf(s, p.uid)!;
    if (onBelt(def.item) && it.count > 1) it.count--;
    else giveUp(ctx, s, it);
  }
  s.bought.splice(at, 1);
  pay(ctx, st, s, p.price, "refunded", def.id);
  return BUY.Done;
}
