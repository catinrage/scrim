/**
 * A summon's bond, read (`Soldier.summon`: sim/summons/types.ts `Summon`; what makes and ends one is
 * sim/summons/summon.ts): who is a summon and who a player, whose a summon's kills are. A leaf: the damage path and
 * the death ask it.
 */
import type { DamageInfo } from "../damage/types";
import type { ItemId } from "../items/types";
import type { SimState, Soldier } from "../state";
import type { KnownSoldier } from "../known";

/** Is `s` a summon — not a player (see the header)? */
export const summoned = (s: Pick<KnownSoldier, "summon">): boolean => s.summon !== null;

/** The players of a roster: everyone but the summons. */
export const players = (state: Pick<SimState, "soldiers">): Soldier[] => state.soldiers.filter((s) => s.summon === null);

/** `master`'s summons standing now that `item` raised, oldest first (the roster's order). */
export const summonsOf = (state: Pick<SimState, "soldiers">, master: number, item: ItemId): Soldier[] => state.soldiers.filter((s) => s.alive && s.summon?.master === master && s.summon.item === item);

/** Still standing up (its first `rise` seconds): it does nothing yet. */
export const rising = (s: Readonly<KnownSoldier>): boolean => s.summon !== null && s.summon.age < s.summon.rise;

/**
 * Whose a blow by `info.attackerId` is, for the kill, its score and its assist: a summon's are its master's, with the
 * item that raised it — while that master is in the match. Anyone else's: `info` itself.
 */
export function creditOf(state: Pick<SimState, "soldiers">, info: DamageInfo): DamageInfo {
  const by = info.attackerId < 0 ? undefined : state.soldiers.find((s) => s.id === info.attackerId);
  const bond = by?.summon;
  if (!bond || !state.soldiers.some((s) => s.id === bond.master)) return info;
  return { ...info, attackerId: bond.master, source: bond.item };
}

/** Who is credited with what soldier `attackerId` does to another (see `creditOf`): its master's id for a summon, else its own. */
export function creditedId(state: Pick<SimState, "soldiers">, attackerId: number): number {
  if (attackerId < 0) return attackerId;
  const bond = state.soldiers.find((s) => s.id === attackerId)?.summon;
  return bond && state.soldiers.some((s) => s.id === bond.master) ? bond.master : attackerId;
}
