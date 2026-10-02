/**
 * Thermal sight (thermal goggles: worn equipment whose passive has `thermal`,
 * switched on). Its wearer sees heat, so smoke hides nothing from it: a bot's
 * eyes (sim/bot-senses.ts), its team's sight (sim/team-sight.ts), a gunner's
 * (sim/bot-operator.ts), a drone overhead (sim/bot-drone.ts) and the player's
 * fog of war (client/visibility.ts) all ask their lines without the smoke —
 * while walls, tall blocks, thin posts and roofs still stop them (the same
 * line rule). It also sees in the dark (the goggles' `darkSight`,
 * sim/dark-sight.ts). What others see of the wearer is unchanged.
 *
 * A pure question of what the soldier wears: no randomness, nothing written.
 */
import type { AreaEntity } from "./areas/types";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import type { KnownSoldier } from "./known";

/** No smoke at all: what a thermal wearer's lines of sight are asked through. */
export const NO_SMOKE: readonly AreaEntity[] = Object.freeze([]);

/** Something `s` wears on sees heat (`Passive.thermal`: thermal goggles). */
export function seesHeat(s: Readonly<Pick<KnownSoldier, "items">>): boolean {
  for (const it of s.items) if (it.on && ITEMS.get(it.def).worn?.passive?.thermal) return true;
  return false;
}

/** The smoke `s`'s own lines of sight cross: the world's sight blockers — none for eyes that see heat. */
export function smokeFor(ctx: SimContext, s: Readonly<Pick<KnownSoldier, "items">>): readonly AreaEntity[] {
  const smokes = ctx.world.sightBlockers();
  return smokes.length > 0 && seesHeat(s) ? NO_SMOKE : smokes;
}
