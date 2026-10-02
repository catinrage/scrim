/**
 * How the bots buy, for now (docs/plan M6: "a simple rule; a proper buying
 * brain is another agent's"): once a round, a moment into the freeze, each
 * living bot buys **the best rifle it can pay for with armour over it** —
 * the dearest rifle its side is sold that leaves it the price of kevlar and
 * a helmet, else of kevlar alone; no rifle within reach, the same of the
 * sub-machine guns —, and where no gun goes with armour, the best armour
 * alone. One that carries a primary already (it lived, or picked one up)
 * only mends its armour. No dice: the same money buys the same thing.
 *
 * It buys as a player does, through the same judgement (sim/strike/buy.ts):
 * in its buy zone, in buy time, with its own money.
 */
import { ITEMS } from "../content";
import type { BuyDef } from "../content/strike-catalogue";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { BUY, buy, buyRefusal, buysFor, priceFor } from "./buy";
import { buyOpen, sideOf } from "./state";
import { STRIKE_PHASE, type StrikeState } from "./types";

/** Seconds into a freeze the bots buy (sooner in a freeze shorter than twice that: half way through it). */
export const BOT_BUY_AFTER = 1;

/** The classes a bot looks for its gun in, the first first. */
const BOT_GUNS = ["rifle", "smg"] as const;

/** One bot's purchase (see the header). */
export function botBuy(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier): void {
  const list = buysFor(sideOf(ctx.state, s.team));
  const money = st.freeMoney !== 0 ? Number.POSITIVE_INFINITY : s.money;
  // The armour it has room for, the dearest first (kevlar with a helmet, then kevlar alone).
  const wear = list.filter((b) => b.item === undefined && buyRefusal(ctx, st, s, b) !== BUY.Room).sort((a, b) => priceFor(b, s) - priceFor(a, s));
  const armed = s.items.some((it) => ITEMS.get(it.def).category === "primary");
  const guns: BuyDef[] = [];
  if (!armed) for (const cls of BOT_GUNS) guns.push(...list.filter((b) => b.class === cls && b.item !== undefined && ITEMS.has(b.item)).sort((a, b) => b.price - a.price));
  const over: readonly (BuyDef | null)[] = wear.length > 0 ? wear : [null];
  for (const gun of guns) {
    for (const armour of over) {
      if (gun.price + (armour ? priceFor(armour, s) : 0) > money) continue;
      if (armour && buy(ctx, st, s, armour.id) !== BUY.Done) return;
      buy(ctx, st, s, gun.id);
      return;
    }
  }
  for (const armour of wear) if (buy(ctx, st, s, armour.id) === BUY.Done) return;
}

/** The bots' buying for this round, once: a moment into its freeze (at once where there is none), while buying is open. */
export function botsBuy(ctx: SimContext, st: StrikeState): void {
  if (st.botsBought !== 0) return;
  const now = ctx.state.time;
  if (!buyOpen(now, st)) return;
  if (st.phase === STRIKE_PHASE.Freeze && now - st.phaseAt < Math.min(BOT_BUY_AFTER, st.freezeTime / 2)) return;
  st.botsBought = 1;
  for (const s of ctx.state.soldiers) if (s.isBot && s.alive && s.summon === null) botBuy(ctx, st, s);
}
