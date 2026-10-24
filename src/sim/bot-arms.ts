/**
 * What bots fight with (foundation P3c.1; docs/design/foundation.md §3.5
 * "Bots"): each item's hints (`ItemDef.bot`: the range a bot likes, how far it
 * opens fire from, its bursts, a blade's reach) — today's per-weapon tables as
 * data — and the weapon choice over everything a bot carries: the best gun it
 * can use at the distance, with today's hysteresis, raised through
 * `Command.item` (sim/bots.ts). With today's kit (a primary, a sidearm, a
 * knife) it is exactly the old primary / sidearm / knife rule. An extra melee
 * weapon takes priority over the category's tagged backup knife.
 */
import { CATEGORIES, ITEMS } from "./content";
import { BEST, carried, inCategory, pairOf, type ItemInstance } from "./items/inventory";
import type { BotHints, ItemDef } from "./items/types";
import type { SimRules, Soldier } from "./state";
import { SOLDIER_RADIUS } from "./types";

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
 * weapon, the sidearm: the inventory's BEST order), and its blade (an extra
 * melee weapon before the backup knife; one
 * that runs on fuel — a chainsaw — only with fuel in its tank or to refill it).
 */
export interface Armoury {
  readonly guns: readonly ItemInstance[];
  readonly blade: ItemInstance | null;
  /** A blade it charges with (its hints' `charge`: a chainsaw), when the preferred blade supports it and its tank is not dry (B4). */
  readonly charger: ItemInstance | null;
  /** When a gun of its own is in hand (usable or not), how many of `guns` rank above it; else -1. */
  readonly inHand: number;
  // appended (Phase 4: the taser)
  /** An item whose Fire stuns (its hints' `stuns`: a taser) it can fire or reload: never one of `guns` (sim/bot-stun.ts). */
  readonly stunner: ItemInstance | null;
}

/** Nothing to fight with: no gun it can use, no blade, no stunner. */
export const unarmed = (arms: Armoury): boolean => arms.guns.length === 0 && arms.blade === null && arms.stunner === null;

/** Nothing to fight with at range: no gun it can use, no stunner — a blade at most (a grenade that hurts is its weapon out there: sim/bot-lobs.ts). */
export const noRanged = (arms: Armoury): boolean => arms.guns.length === 0 && arms.stunner === null;

export function armoury(s: Soldier, rules: SimRules): Armoury {
  const guns: ItemInstance[] = [];
  let blade: ItemInstance | null = null;
  let stunner: ItemInstance | null = null;
  let inHand = -1;
  for (const category of BEST) {
    for (const it of inCategory(s, CATEGORIES.get(category).index)) {
      const def = ITEMS.get(it.def);
      // A riot shield fights with the pistol it is held with (sim/bot-shield.ts): alone, it is no weapon.
      if (def.bot?.role !== "fight" || (def.shield && !pairOf(s, def))) continue;
      if (def.fire?.kind === "melee") {
        // (A blade that runs on fuel, dry with none to refill it, is no weapon.)
        const old = blade ? ITEMS.get(blade.def) : null;
        const backupTag = old ? CATEGORIES.get(old.category).reserveTag : undefined;
        const replacesBackup = old !== null && backupTag !== undefined && old.tags.includes(backupTag) && !def.tags.includes(backupTag);
        if (usable(it, def, rules) && (!blade || replacesBackup)) blade = it;
        continue;
      }
      // A stunning item (a taser) is taken up for its stun alone (sim/bot-stun.ts), never as a gun.
      if (def.bot.stuns !== undefined) {
        if (usable(it, def, rules)) stunner ??= it;
        continue;
      }
      if (it.uid === s.hand) inHand = guns.length;
      if (usable(it, def, rules)) guns.push(it);
    }
  }
  // A dry tank charges nobody: until it is refuelled the bot fights with its guns (B4).
  const charger = blade && hintsOf(ITEMS.get(blade.def)).charge !== undefined && !dry(blade) ? blade : null;
  return { guns, blade, inHand, charger, stunner };
}

/** A gun, or a blade that runs on fuel, it can use: carried, and with rounds in it or to load (or infinite ammo). */
const usable = (it: ItemInstance, def: ItemDef, rules: SimRules): boolean => carried(it, rules) && (!def.ammo || it.mag > 0 || it.reserve > 0 || rules.infiniteAmmo);

/** A blade that runs on fuel (its magazine: a chainsaw's tank) with none left in it. */
export const dry = (it: ItemInstance): boolean => ITEMS.get(it.def).ammo !== undefined && it.mag <= 0;

/**
 * The blade a bot out of a fight takes up to refuel (its uid; -1: none): one that runs on fuel, not in hand, its tank
 * below `below` of full, with fuel to refill it. In hand, the bot's own tidying reloads it (sim/bots.ts `tidy`); full
 * again, the weapon choice goes back to its guns.
 */
export function refuelChoice(s: Soldier, arms: Armoury, rules: SimRules, below: number): number {
  const it = arms.blade;
  const ammo = it ? ITEMS.get(it.def).ammo : undefined;
  if (!it || !ammo || s.grenadeHold !== 0 || it.mag >= ammo.magazine * below) return -1;
  return rules.infiniteAmmo || it.reserve > 0 ? it.uid : -1;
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
 * a pin out it keeps what it holds. A gun is never chosen closer than its
 * `minRange` (a launcher's own blast), and `prefer` (a launcher taken up for its
 * blast: sim/bot-launchers.ts) goes before everything. `noCharge`: no charging blade over a gun (no straight way to
 * the foe: sim/bot-close-in.ts).
 */
export function weaponChoice(s: Soldier, arms: Armoury, dist: number, swapBack: number, prefer = -1, noCharge = false): number {
  if (s.grenadeHold !== 0) return -1;
  // A launcher taken up for its blast (sim/bot-launchers.ts splashChoice).
  if (prefer >= 0) return prefer !== s.hand ? prefer : -1;
  const { guns } = arms;
  // Close enough to charge with a blade made for it (a chainsaw): that, over any gun; else a close-in gun (a
  // flamethrower) near enough.
  let want: ItemInstance | null = dist > 0 && !noCharge && charging(s, arms, dist) ? arms.charger : null;
  if (!want && dist > 0) want = closeIn(s, guns, dist, swapBack);
  for (let i = 0; i < guns.length && !want; i++) {
    const hints = hintsOf(ITEMS.get(guns[i]!.def));
    // Never point-blank: a launcher's own blast (Phase 5: `minRange`).
    if (dist < (hints.minRange ?? 0)) continue;
    const reach = hints.fireRange * (arms.inHand > i ? swapBack : 1);
    if (dist <= reach) want = guns[i]!;
  }
  want ??= lastUsable(guns, dist) ?? arms.blade;
  return want && want.uid !== s.hand ? want.uid : -1;
}

/** The last of `guns` a bot may use `dist` m from its target (none closer than its `minRange`). */
function lastUsable(guns: readonly ItemInstance[], dist: number): ItemInstance | null {
  for (let i = guns.length - 1; i >= 0; i--) if (dist >= (hintsOf(ITEMS.get(guns[i]!.def)).minRange ?? 0)) return guns[i]!;
  return null;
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
