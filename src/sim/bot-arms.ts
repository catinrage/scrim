/**
 * What bots fight with (foundation P3c.1; docs/design/foundation.md §3.5
 * "Bots"): each item's hints (`ItemDef.bot`: the range a bot likes, how far it
 * opens fire from, its bursts, a blade's reach) — today's per-weapon tables as
 * data — and the weapon choice over everything a bot carries: the best gun it
 * can use at the distance, with today's hysteresis, raised through
 * `Command.item` (sim/bots.ts). With today's kit (a primary, a sidearm, a
 * knife) it is exactly the old primary / sidearm / knife rule.
 */
import { CATEGORIES, ITEMS } from "./content";
import { BEST, carried, inCategory, type ItemInstance } from "./items/inventory";
import type { BotHints, ItemDef } from "./items/types";
import type { SimRules, Soldier } from "./state";
import { SOLDIER_RADIUS } from "./types";
import { raisesWith, shieldOf } from "./melee/shield-plate";

/**
 * What a bot makes of an item without hints (a grenade, bare hands, a test's): it likes 15 m, fires it from any
 * range, one round a burst — and never chooses it to fight with (role "none").
 */
const NO_HINTS: BotHints = { range: 15, fireRange: Infinity, burst: [1, 1], role: "none" };

/** An item's bot hints (NO_HINTS without). */
export const hintsOf = (def: ItemDef): BotHints => def.bot ?? NO_HINTS;

/** How close a bot must be to use what is in hand (m, centre to centre): a blade's hint, else its swing's reach to a body's edge; no limit for the rest. */
export function strikeReach(def: ItemDef, hints: BotHints): number {
  if (hints.reach !== undefined) return hints.reach;
  return def.fire?.kind === "melee" ? def.fire.reach + SOLDIER_RADIUS : Infinity;
}

/**
 * A bot's weapons: what it carries whose hints say "fight" — its guns it can
 * use (rounds to fire, or infinite ammo), best first (the primary, a heavy
 * weapon, the sidearm: the inventory's BEST order), and its first blade.
 */
export interface Armoury {
  readonly guns: readonly ItemInstance[];
  readonly blade: ItemInstance | null;
  /** A blade it charges with (its hints' `charge`: a chainsaw), if its first blade is one. */
  readonly charger: ItemInstance | null;
  /** When a gun of its own is in hand (usable or not), how many of `guns` rank above it; else -1. */
  readonly inHand: number;
}

export function armoury(s: Soldier, rules: SimRules): Armoury {
  const guns: ItemInstance[] = [];
  let blade: ItemInstance | null = null;
  let inHand = -1;
  // A riot shield it has up stays up: only what it rises with (a pistol, a blade) is a weapon then (sim/melee/).
  const shield = shieldOf(s);
  const worn = shield?.on ? ITEMS.get(shield.def).worn : undefined;
  for (const category of BEST) {
    for (const it of inCategory(s, CATEGORIES.get(category).index)) {
      const def = ITEMS.get(it.def);
      if (def.bot?.role !== "fight" || (worn && !raisesWith(worn, def))) continue;
      if (def.fire?.kind === "melee") {
        if (carried(it, rules)) blade ??= it;
        continue;
      }
      if (it.uid === s.hand) inHand = guns.length;
      if (carried(it, rules) && (!def.ammo || it.mag > 0 || it.reserve > 0 || rules.infiniteAmmo)) guns.push(it);
    }
  }
  const charger = blade && hintsOf(ITEMS.get(blade.def)).charge !== undefined ? blade : null;
  return { guns, blade, inHand, charger };
}

/** Share of its charge distance a bot already charging keeps its blade within (it does not flap at the edge). */
export const CHARGE_KEEP = 1.4;

/** Is `s` charging (a blade with a `charge` hint in hand, its foe `dist` m off within it)? */
export function charging(s: Soldier, arms: Armoury, dist: number): boolean {
  const c = arms.charger;
  if (!c) return false;
  const reach = hintsOf(ITEMS.get(c.def)).charge ?? 0;
  return dist <= reach * (c.uid === s.hand ? CHARGE_KEEP : 1);
}

/** The better gun a bot on a backup is closing in to use (its best, when a lesser gun is in hand), or null. */
export const backup = (arms: Armoury): ItemInstance | null => (arms.inHand > 0 ? arms.guns[0]! : null);

/**
 * The item a bot wants in hand (`Command.item`; -1: what it holds): the first
 * of its guns, best first, whose fire range reaches a target `dist` metres
 * off — one better than the gun in hand only well inside its reach
 * (`swapBack` of it: BOT.swapBack), so it does not flap at the edge — else
 * the last of them (a backup it closes in with: the sidearm, when the
 * Scattergun cannot reach); with no gun to use, its blade — or, a foe within a
 * charging blade's reach (a chainsaw's `charge`), that blade over any gun. With
 * a pin out it keeps what it holds.
 */
export function weaponChoice(s: Soldier, arms: Armoury, dist: number, swapBack: number): number {
  if (s.grenadeHold !== 0) return -1;
  const { guns } = arms;
  // Close enough to charge with a blade made for it (a chainsaw): that, over any gun; else a close-in gun (a
  // flamethrower) near enough.
  let want: ItemInstance | null = dist > 0 && charging(s, arms, dist) ? arms.charger : null;
  if (!want && dist > 0) want = closeIn(s, guns, dist, swapBack);
  for (let i = 0; i < guns.length && !want; i++) {
    const reach = hintsOf(ITEMS.get(guns[i]!.def)).fireRange * (arms.inHand > i ? swapBack : 1);
    if (dist <= reach) want = guns[i]!;
  }
  want ??= guns.at(-1) ?? arms.blade;
  return want && want.uid !== s.hand ? want.uid : -1;
}

/**
 * A close-in weapon for a target `dist` m off (its hints' `close`: a flamethrower), the first that is near enough —
 * one in hand kept out to `close` / `swapBack`, so it does not flap at the edge —, or null.
 */
function closeIn(s: Soldier, guns: readonly ItemInstance[], dist: number, swapBack: number): ItemInstance | null {
  for (const g of guns) {
    const close = hintsOf(ITEMS.get(g.def)).close;
    if (close !== undefined && dist <= (g.uid === s.hand ? close / swapBack : close)) return g;
  }
  return null;
}
