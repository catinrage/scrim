/**
 * What Phase 4's melee adds to each soldier's rig (the soldiers system,
 * client/systems/soldiers.ts), read from the sim: its riot shield in hand or
 * on its back, and where its stance turns the plate (sim/melee/shield-plate.ts:
 * in front, aside — swung between them as the sim's channel runs, so the rig
 * shows the swing the sim is making); and how hard a chainsaw in hand shakes
 * its arms — its look's `saw.shake`, a buzz at idle growing with the revs (the
 * item's spin), none with its tank dry. (The chain's run and its blur are
 * client/barrels.ts's, as a minigun's barrels are: the soldier shader's spin
 * and heat.)
 */
import { ITEMS } from "../../sim/content";
import { held, spent } from "../../sim/items/inventory";
import { shieldOf } from "../../sim/melee/shield-plate";
import { lookOf } from "../looks";
import type { KnownItem, KnownSoldier } from "../../sim/known";

/** Share of the full shake an idling engine gives. */
const IDLE_SHAKE = 0.3;

/** This frame's values for the rig. */
export interface MeleeRig {
  /** 1 its shield in hand, 0 on its back, undefined: none. */
  shield: number | undefined;
  /** Where the plate in hand is turned off the facing (rad, + right): its stance's, swung between stances. */
  turn: number;
  shake: number;
}

export const meleeRig = (): MeleeRig => ({ shield: undefined, turn: 0, shake: 0 });

/** This frame's values for soldier `s` (alive or not). */
export function stepMeleeRig(m: MeleeRig, s: KnownSoldier): MeleeRig {
  const shield = s.alive ? shieldOf(s) : null;
  m.shield = shield ? (s.hand === shield.uid ? 1 : 0) : undefined;
  m.turn = shield ? turnOf(s, shield) : 0;
  const it = s.alive ? held(s) : null;
  const saw = it ? lookOf(it.def)?.saw : undefined;
  // The engine runs while there is fuel in its tank (the magazine): dry, it is dead still.
  m.shake = it && saw && !spent(it) ? saw.shake * (IDLE_SHAKE + (1 - IDLE_SHAKE) * it.spin) : 0;
  return m;
}

/** The plate's turn for shield `it`: its mode's stance's; while its swing runs, eased from it to the next mode's. */
function turnOf(s: KnownSoldier, it: Pick<KnownItem, "uid" | "def" | "mode">): number {
  const modes = ITEMS.get(it.def).modes;
  const now = modes?.[it.mode]?.plate?.at ?? 0;
  const b = s.busy;
  if (!modes || !b || b.ref !== it.uid || b.what !== "toggle" || b.total <= 0) return now;
  const next = modes[(it.mode + 1) % modes.length]?.plate?.at ?? 0;
  const p = Math.min(1, Math.max(0, 1 - b.left / b.total));
  return now + (next - now) * p * p * (3 - 2 * p);
}
