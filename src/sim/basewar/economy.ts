/**
 * Base war's economy (content/basewar.ts holds the numbers): each player's own money (`Soldier.money`), and what pays
 * it — never a number written here.
 *
 * - **The drip**: each second every player of a side is paid `drip`, and `dripPerAge` more for each of its HQ's ages
 *   past the first. Said to nobody (it is steady; the purse shows it).
 * - **A kill** pays a bounty — a unit's (its UnitDef's: sim/units/) or a soldier's (`soldierBounty`) —
 *   split evenly among the killing side's players, whoever of them made it (a possessed unit's kill too).
 * - **Spending**: an order takes its price from the orderer alone (sim/basewar/orders.ts).
 * - Nobody holds more than `maxMoney`, nor less than nothing. Every change but the drip is said to its owner
 *   (`money`).
 */
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { BaseWarState } from "./types";

/** The players of team `team`: its soldiers that are nobody's summons, in roster order. */
export const playersOf = (ctx: Pick<SimContext, "state">, team: number): Soldier[] => ctx.state.soldiers.filter((s) => s.team === team && s.summon === null);

/** `s`'s money changes by `amount` (held between nothing and the cap): said to it as `why` unless `quiet`. What it changed by. */
export function pay(ctx: SimContext, st: Readonly<BaseWarState>, s: Soldier, amount: number, why: string, quiet = false): number {
  const before = s.money;
  s.money = Math.min(st.maxMoney, Math.max(0, before + Math.round(amount)));
  const got = s.money - before;
  if (got !== 0 && !quiet) ctx.emit("money", { soldierId: s.id, amount: got, money: s.money, why, item: "" });
  return got;
}

/** What each player of a side earns a second at its HQ's age `age`. */
export const dripOf = (st: Readonly<BaseWarState>, age: number): number => st.drip + st.dripPerAge * Math.max(0, age - 1);

/** The drip, as each whole second comes: every player of every side paid its side's rate. */
export function stepDrip(ctx: SimContext, st: BaseWarState): void {
  while (ctx.state.time + 1e-9 >= st.nextDrip) {
    st.nextDrip += 1;
    st.sides.forEach((side, team) => {
      const rate = dripOf(st, side.age);
      for (const s of playersOf(ctx, team)) pay(ctx, st, s, rate, "drip", true);
    });
  }
}

/** A bounty of `amount` for team `team`'s kill: split evenly among its players (none: nobody is paid). */
export function payBounty(ctx: SimContext, st: Readonly<BaseWarState>, team: number, amount: number, why = "kill"): void {
  if (amount <= 0 || team < 0) return;
  const players = playersOf(ctx, team);
  if (players.length === 0) return;
  const each = Math.round(amount / players.length);
  for (const s of players) pay(ctx, st, s, each, why);
}
