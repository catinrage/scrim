/**
 * Bots and a stunning weapon (Phase 4: the taser; `BotHints.stuns`): a bot carrying one takes it up, over its guns,
 * against the foe it fights when that foe is within the item's fire range and the stun can still take on it — not
 * stunned already, not numb after a stun: sim/damage/status.ts `canTake` — and fires (sim/bots.ts, as any gun). Once
 * its foe is down it goes back to its guns, or its blade, to finish it (the weapon choice: sim/bot-arms.ts, where a
 * stunning item is never one of the guns). Read from the item's data: no item is named here.
 */
import type { Armoury } from "./bot-arms";
import { hintsOf } from "./bot-arms";
import { ITEMS } from "./content";
import { canTake } from "./damage/status";
import type { Soldier } from "./state";

/** Share of its fire range a bot already holding its stunner keeps it within (it does not flap at the edge). */
export const STUN_KEEP = 1.15;

/** The stunner a bot takes up against `target`, `dist` m off (its uid), or -1: none, out of range, or nothing to stun. */
export function stunChoice(s: Soldier, arms: Armoury, target: Soldier | null, dist: number): number {
  const it = arms.stunner;
  if (!it || !target || !target.alive) return -1;
  const hints = hintsOf(ITEMS.get(it.def));
  const status = hints.stuns;
  if (status === undefined || !canTake(target, status)) return -1;
  return dist <= hints.fireRange * (it.uid === s.hand ? STUN_KEEP : 1) ? it.uid : -1;
}
