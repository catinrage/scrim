/**
 * Footsteps in body armour (`ArmourDef.steps`): a heavy suit's are heard further — every ear's reach for them, a
 * bot's and a player's (the hearing rule's row for a step × `far`: sim/sounds.ts `soundRow`) — and the Juggernaut's
 * are loud crouched too: crouch-walking in it is never silent. Without armour, or in a piece that says nothing of
 * its steps, a step is what it ever was: loud running, silent walking or crouched (the `step` event says no `far`).
 */
import type { KnownSoldier } from "../known";
import { MOVE } from "../soldiers";
import { isCrouched } from "../stance";
import { armourOf } from "./worn";
import { inWater, WATER_RULES } from "../water";

/** Is a step `s` takes at `speed` m/s loud: running (not walking, fast enough) — or crouched, in armour whose steps are loud crouched, or in water? */
export function stepLoud(s: Readonly<Pick<KnownSoldier, "walking" | "crouch" | "items" | "water">>, speed: number): boolean {
  if (inWater(s)) return true;
  if (!s.walking && speed > MOVE.quietSpeed) return true;
  return isCrouched(s) && armourOf(s)?.steps?.crouch === true;
}

/** How many times as far `s`'s steps are heard (1: as anyone's): further in a heavy suit, and in water. */
export const stepFar = (s: Readonly<Pick<KnownSoldier, "items" | "water">>): number => (armourOf(s)?.steps?.far ?? 1) * (inWater(s) ? WATER_RULES.stepFar : 1);
