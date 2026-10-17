/**
 * The shop (M10 SC2): **buy** — a purchase about to be made (Strike's: sim/strike/buy.ts, once the mode's own rules
 * let it — in a buy zone, in buy time, with the money). Change its `price` (whole money, not below 0: a free round, a
 * tax); refuse it with words of the hook's own by changing `refusal` (the words the buyer is answered with), or
 * cancel it (null) to refuse it as BUY_REFUSED. Refunds give back what was paid, as ever.
 */
import type { SimContext } from "../context";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** What a purchase a hook cancelled answers. */
export const BUY_REFUSED = "refused";

/** A purchase about to be made. */
export interface BuyProposal {
  readonly soldierId: number;
  /** The catalogue's entry (BUYS). */
  readonly buy: string;
  readonly price: number;
  /** Why it is refused ("": it is not). */
  readonly refusal: string;
}
export type BuyHook = Intervene<BuyProposal>;
const BUY_CHANGES: Changes<BuyProposal> = { price: "scale", refusal: "string" };

/** A purchase of `buy` at `price` by `soldierId`: the price to pay (whole money), or the words it is refused with. */
export function askBuy(ctx: SimContext, list: HookList<BuyHook>, soldierId: number, buy: string, price: number): number | string {
  if (list.size === 0) return price;
  const p = propose(ctx, list, { soldierId, buy, price, refusal: "" }, BUY_CHANGES);
  if (!p) return BUY_REFUSED;
  return p.refusal !== "" ? p.refusal : Math.round(p.price);
}
