/**
 * Strike's bots' buying (docs/plan M6.6, track E): once a round, a moment into
 * the freeze, each team decides its economy plan (`sim/strike/bot-buy.ts`:
 * pistol, eco, force, or full) and every living bot buys through the same
 * judgement as a player (`sim/strike/buy.ts`).
 */
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { botBuyFor, BUY_CALL, ecoReserve, isForceRound, isPistolRound, teamAvgWealth, teamBuyCall, type BuyCall } from "./bot-buy";
import { buyOpen } from "./state";
import { STRIKE_PHASE, type StrikeState } from "./types";

export { BUY_CALL, ecoReserve, isForceRound, isPistolRound, teamAvgWealth, teamBuyCall, type BuyCall };

/** Seconds into a freeze the bots buy (sooner in a freeze shorter than twice that: half way through it). */
export const BOT_BUY_AFTER = 1;

/** One bot's purchase (delegates to the economy brain in `bot-buy.ts`). */
export function botBuy(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, call?: BuyCall, index = 0): void {
  botBuyFor(ctx, st, s, call, index);
}

/** The bots' buying for this round, once: a moment into its freeze (at once where there is none), while buying is open. */
export function botsBuy(ctx: SimContext, st: StrikeState): void {
  if (st.botsBought !== 0) return;
  const now = ctx.state.time;
  if (!buyOpen(now, st)) return;
  if (st.phase === STRIKE_PHASE.Freeze && now - st.phaseAt < Math.min(BOT_BUY_AFTER, st.freezeTime / 2)) return;
  st.botsBought = 1;
  // Decide each team's economy plan before anyone spends, so teammates coordinate eco/force/full calls.
  const calls = ctx.state.teams.map((_, team) => teamBuyCall(ctx, st, team));
  const counts = ctx.state.teams.map(() => 0);
  for (const s of ctx.state.soldiers) {
    if (!s.isBot || !s.alive || s.summon !== null) continue;
    const idx = counts[s.team] ?? 0;
    counts[s.team] = idx + 1;
    botBuyFor(ctx, st, s, calls[s.team], idx);
  }
}
