/**
 * A bot behind a riot shield (ROADMAP Phase 4; the shield's hands are
 * sim/melee/shield-hands.ts, its stances content/melee.ts): it walks in on
 * its foe with the plate in front (sim/bots.ts), swings it aside (Alt) when
 * it has its shot — its foe in the pistol's reach, reacted, a round in it —
 * and back in front once it has none (reloading, the foe out of reach or
 * gone); within a bash's reach it bashes (V).
 */
import { BUTTON } from "./command";
import { ITEMS } from "./content";
import { held, type ItemInstance } from "./items/inventory";
import type { Soldier } from "./state";
import { SOLDIER_RADIUS } from "./types";

/** The shield in `s`'s hand (drawn or not), or null. */
export function heldShield(s: Soldier): ItemInstance | null {
  const it = held(s);
  return it && ITEMS.get(it.def).shield ? it : null;
}

/** The pistol held with it may fire: the shield in hand is aside (its mode's stance does not stop fire), or none is in hand. */
export function shieldLetsFire(s: Soldier): boolean {
  const it = heldShield(s);
  return !it || !ITEMS.get(it.def).modes?.[it.mode]?.plate?.stopsFire;
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/**
 * Alt, to swing the shield in hand to the stance a bot wants — aside to fire (`fire`), else in front; 0 when it is
 * there already, none is in hand, or the hands are busy (drawing it, swinging it round).
 */
export function shieldSwing(s: Soldier, fire: boolean): number {
  if (!heldShield(s) || s.busy !== null || s.drawTimer > 0 || shieldLetsFire(s) === fire) return 0;
  return edge(s, BUTTON.Alt);
}

/** V, to bash a foe `dist` m off (centre to centre) within the shield's bash; 0 without a shield in hand or out of reach. */
export function shieldBash(s: Soldier, dist: number): number {
  const it = heldShield(s);
  if (!it || dist > ITEMS.get(it.def).shield!.bash.reach + SOLDIER_RADIUS) return 0;
  return edge(s, BUTTON.Gadget);
}
