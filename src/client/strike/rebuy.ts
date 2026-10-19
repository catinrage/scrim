/**
 * Rebuy (Strike: R in the buy list — CS's rebuy): what to ask the server for so the player has again what it bought
 * the last round it bought anything, as far as it lacks it now. Pure; the asks go one by one, in the order the
 * entries were first bought, and the server judges each as any purchase (money, room, zone, time).
 *
 * - **A gun** is asked for when its slot holds nothing but what the side starts a life with (its pistol, its knife):
 *   a gun the player kept or picked up is never thrown away for it, and the one it bought is not bought twice.
 * - **A grenade** as many times as it was bought, less those of its kind on the belt now.
 * - **Armour** when what it gives is not on the body already: kevlar that is whole, a helmet worn.
 * - **The other side's entries**, and entries whose item the content lacks, are passed over.
 *
 * What was bought is the client's to remember (`RebuyMemory`): the server keeps a soldier's purchases only until the
 * next round begins (`Soldier.bought`).
 */
import { BUYS, ITEMS } from "../../sim/content";
import { onBelt } from "../../sim/items/inventory";
import { STRIKE_KITS } from "../../sim/content/strike";
import { BOTH_SIDES } from "../../sim/content/strike-catalogue";
import type { OwnSoldier } from "../../sim/known";

/** The catalogue's entries to ask for, in order, to have `last` again (see the header). */
export function rebuyAsks(last: readonly string[], me: Readonly<Pick<OwnSoldier, "items" | "armour" | "helmet">>, side: number): string[] {
  const kit = new Set((STRIKE_KITS[side] ?? []).map((e) => e.item));
  // What is carried, by item, to be matched against the list: a grenade on the belt stands for one bought.
  const held = new Map<string, number>();
  for (const it of me.items) held.set(it.def, (held.get(it.def) ?? 0) + it.count);
  const out: string[] = [];
  for (const id of last) {
    const def = BUYS.find(id);
    if (!def || (def.side !== BOTH_SIDES && def.side !== side)) continue;
    if (def.item === undefined) {
      const whole = me.armour >= (def.armour ?? 0);
      if (!whole || (def.helmet === true && !me.helmet)) out.push(id);
      continue;
    }
    if (!ITEMS.has(def.item)) continue;
    const category = ITEMS.get(def.item).category;
    if (onBelt(def.item)) {
      const have = held.get(def.item) ?? 0;
      if (have > 0) held.set(def.item, have - 1);
      else out.push(id);
      continue;
    }
    const slot = me.items.filter((it) => ITEMS.has(it.def) && ITEMS.get(it.def).category === category);
    if (slot.every((it) => kit.has(it.def) && it.def !== def.item)) out.push(id);
  }
  return out;
}

/** What the round being played and the state say of the local player's purchases, a frame at a time. */
export interface RebuyFrame {
  /** The half and the round being played. */
  readonly half: number;
  readonly round: number;
  /** Buying is open (purchases and refunds can still change what was bought this round). */
  readonly open: boolean;
  /** What the player has bought this round, as the state says (`Soldier.bought`): the entries' ids, in order. */
  readonly bought: readonly string[];
}

/**
 * What the local player bought the last round it bought anything — what R buys again. A round's purchases are taken
 * while buying is open (a refund takes one back); as the next round begins they become the last round's, unless
 * nothing was bought. A new half forgets them (the sides swapped, the money began again), and so does a restart.
 */
export class RebuyMemory {
  private half = -1;
  private round = -1;
  private now: readonly string[] = [];
  private kept: readonly string[] = [];

  /** The list R buys again. */
  get last(): readonly string[] {
    return this.kept;
  }

  /** One frame of the match (null: no match of Strike — nothing changes). */
  update(f: RebuyFrame | null): void {
    if (!f) return;
    if (f.half !== this.half) {
      this.half = f.half;
      this.round = f.round;
      this.now = [];
      this.kept = [];
    } else if (f.round !== this.round) {
      if (this.now.length > 0) this.kept = this.now;
      this.round = f.round;
      this.now = [];
    }
    if (f.open) this.now = f.bought;
  }

  /** Forget everything (a restart, another match). */
  reset(): void {
    this.half = -1;
    this.round = -1;
    this.now = [];
    this.kept = [];
  }
}
