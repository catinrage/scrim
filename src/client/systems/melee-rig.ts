/**
 * What Phase 4's melee adds to each soldier's rig (the soldiers system,
 * client/systems/soldiers.ts), read from the sim: its riot shield up or slung
 * (sim/melee/shield-plate.ts: the rig eases between them, rig/shield-arm.ts),
 * and how hard a chainsaw in hand shakes its arms — its look's `saw.shake`, a
 * buzz at idle growing with the revs (the item's spin), none with its tank dry.
 * (The chain's run and its blur are client/barrels.ts's, as a minigun's
 * barrels are: the soldier shader's spin and heat.)
 */
import { held } from "../../sim/items/inventory";
import { raisedShield, shieldOf } from "../../sim/melee/shield-plate";
import type { Soldier } from "../../sim/state";
import { lookOf } from "../looks";

/** Share of the full shake an idling engine gives. */
const IDLE_SHAKE = 0.3;

/** This frame's values for the rig. */
export interface MeleeRig {
  /** 1 its shield up, 0 slung, undefined: none. */
  shield: number | undefined;
  shake: number;
}

export const meleeRig = (): MeleeRig => ({ shield: undefined, shake: 0 });

/** This frame's values for soldier `s` (alive or not). */
export function stepMeleeRig(m: MeleeRig, s: Soldier): MeleeRig {
  m.shield = s.alive && shieldOf(s) ? (raisedShield(s) ? 1 : 0) : undefined;
  const it = s.alive ? held(s) : null;
  const saw = it ? lookOf(it.def)?.saw : undefined;
  // The engine runs while there is fuel in its tank (the magazine): dry, it is dead still.
  m.shake = it && saw && it.mag > 0 ? saw.shake * (IDLE_SHAKE + (1 - IDLE_SHAKE) * it.spin) : 0;
  return m;
}
