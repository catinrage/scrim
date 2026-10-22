import { moneyValue } from "../hooks/control-values";
/**
 * Strike's economy (docs/plan M6.2): each player's own money, and what pays
 * it — by the table in content/strike.ts (STRIKE_ECONOMY), never by a number
 * written here.
 *
 * - **A kill** of an enemy while a round is live pays by the class of what
 *   killed (`killPay`: the catalogue's class of the weapon, or the entry's own
 *   reward — the AWP's —, "melee" for a blade, "grenade" for what was thrown).
 * - **A round won** pays every player of the winning team by why it ended
 *   (by kills or the clock; an objective's own reason pays the objective's
 *   rate). **A round lost** pays the loss ladder's rung the team stood on —
 *   its losses in a row —, then the team climbs one; a win steps it back one.
 *   An attacker still alive when the clock beat its side is paid what the
 *   table says of that (`saved`).
 * - **A half** starts everyone on the start money, and the ladder on its
 *   first rung (`halfMoney`).
 * - **A bonus** by its name is an objective's to pay (`payBonus`: the bomb's
 *   "planted", "defused" — the table's `bonus`).
 * - **Nobody holds more than the cap**, and nobody less than nothing.
 *
 * Money is the soldier's (`Soldier.money`: its own to know); each team's
 * total is in the mode's state (`funds`: its side's own — sim/strike/secrets.ts),
 * counted as each tick ends. Every change is said to its owner (`money`).
 */
import { BUYS, ITEMS } from "../content";
import { STRIKE_ECONOMY } from "../content/strike";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { players } from "../summons/bond";
import { hostile } from "../teams/teams";
import { STRIKE_SIDE } from "./map";
import { sideOf } from "./state";
import { STRIKE_REASON, type StrikeState } from "./types";

/** `s`'s money changes by `amount` (held between nothing and the cap): said to it as `why` (and `item`). What it changed by. */
export function pay(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, amount: number, why: string, item = ""): number {
  const before = s.money;
  s.money = moneyValue(ctx, s, Math.min(st.maxMoney, Math.max(0, before + Math.round(amount))), why, st.maxMoney);
  const got = s.money - before;
  if (got !== 0) ctx.emit("money", { soldierId: s.id, amount: got, money: s.money, why, item });
  return got;
}

/** The class a kill with `source` is paid by: its catalogue entry's, "melee" or "grenade" by what the item is, "" for anything else. */
export function killClass(source: string): string {
  const sold = BUYS.all.find((b) => b.item === source);
  if (sold) return sold.class;
  const category = ITEMS.find(source)?.category;
  return category === "melee" || category === "grenade" ? category : "";
}

/** What a kill with `source` pays: its catalogue entry's own reward, else its class's, else the table's plain rate. */
export function killPay(source: string): number {
  const sold = BUYS.all.find((b) => b.item === source);
  if (sold?.reward !== undefined) return sold.reward;
  const table = STRIKE_ECONOMY.kill;
  return table[killClass(source)] ?? table[""] ?? 0;
}

/** Soldier `killerId` killed enemy `victim` with `source` while the round was live: its pay. */
export function payKill(ctx: SimContext, st: Readonly<StrikeState>, killerId: number, victim: Readonly<Soldier>, source: string): void {
  const killer = ctx.state.soldiers.find((s) => s.id === killerId);
  if (!killer || killer.summon || !hostile(ctx.state, killer, victim)) return;
  pay(ctx, st, killer, killPay(source), "kill", source);
}

/** What a round won for `reason` pays each winner. */
export const winPay = (reason: string): number => STRIKE_ECONOMY.win[reason] ?? STRIKE_ECONOMY.win[""] ?? 0;

/** What a round lost pays a team that had lost `losses` in a row before it. */
export function lossPay(losses: number): number {
  const ladder = STRIKE_ECONOMY.loss;
  return ladder[Math.min(ladder.length - 1, Math.max(0, Math.floor(losses)))] ?? 0;
}

/**
 * The round's pay: team `winner` won it for `reason` — its players the win's rate, everyone else the rung of the loss
 * ladder their team stood on (an attacker alive when the clock beat it: the table's `saved`); then the ladder moves.
 */
export function payRound(ctx: SimContext, st: StrikeState, winner: number, reason: string): void {
  const state = ctx.state;
  const won = winPay(reason);
  for (const s of players(state)) {
    if (s.team === winner) {
      pay(ctx, st, s, won, "won", reason);
      continue;
    }
    const saved = reason === STRIKE_REASON.Time && s.alive && sideOf(state, s.team) === STRIKE_SIDE.Attackers;
    pay(ctx, st, s, saved ? STRIKE_ECONOMY.saved : lossPay(st.losses[s.team] ?? 0), "lost", reason);
  }
  const top = STRIKE_ECONOMY.loss.length - 1;
  st.losses = state.teams.map((_, team) => {
    const rung = st.losses[team] ?? 0;
    return team === winner ? Math.max(0, rung - 1) : Math.min(top, rung + 1);
  });
}

/** A half begins: everyone holds the start money and nothing else, and every team stands on the ladder's first rung. */
export function halfMoney(ctx: SimContext, st: StrikeState): void {
  for (const s of players(ctx.state)) startMoney(ctx, st, s);
  st.losses = ctx.state.teams.map(() => STRIKE_ECONOMY.lossStart);
}

/** Soldier `s` holds the start money (a half's first, or as it joins). */
export function startMoney(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier): void {
  pay(ctx, st, s, st.startMoney - s.money, "start");
}

/** An objective's bonus `name` (the table's `bonus`) to soldier `s`: what it was paid (0: the table has none of that name). */
export function payBonus(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, name: string): number {
  const amount = STRIKE_ECONOMY.bonus[name];
  return amount === undefined ? 0 : pay(ctx, st, s, amount, name);
}

/** Each team's money, all told (`funds`), as the tick left it. */
export function countFunds(ctx: Pick<SimContext, "state">, st: StrikeState): void {
  const funds = st.funds;
  const n = ctx.state.teams.length;
  if (funds.length !== n) funds.length = n;
  for (let team = 0; team < n; team++) funds[team] = 0;
  for (const s of ctx.state.soldiers) if (s.summon === null && s.team >= 0 && s.team < n) funds[s.team]! += s.money;
}
