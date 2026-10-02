/**
 * The buy list's rows (Strike; pure): what the local player's side is sold
 * (sim/content/strike-catalogue.ts BUYS), in the list's groups, each with its
 * price for this buyer, why it cannot be bought now — the server's own
 * judgement, asked of what the client knows (sim/strike/buy.ts
 * `buyRefusal`) — and how many of it were bought this round (what a refund
 * may give back).
 */
import type { BuyClass, BuyDef } from "../sim/content/strike-catalogue";
import type { SimRead } from "../sim/context";
import type { OwnSoldier } from "../sim/known";
import { BUY, buyRefusal, buysFor, priceFor } from "../sim/strike/buy";
import { buyLeft, sideOf } from "../sim/strike/state";
import type { StrikeState } from "../sim/strike/types";

/** A group of the list: its tab, and the catalogue's classes under it. */
export interface BuyGroup {
  readonly id: string;
  readonly name: string;
  readonly classes: readonly BuyClass[];
}

/** The list's groups, in the order their tabs stand. */
export const BUY_GROUPS: readonly BuyGroup[] = [
  { id: "pistols", name: "Pistols", classes: ["pistol"] },
  { id: "smgs", name: "SMGs", classes: ["smg"] },
  { id: "rifles", name: "Rifles", classes: ["rifle", "sniper"] },
  { id: "heavy", name: "Heavy", classes: ["shotgun", "heavy"] },
  { id: "grenades", name: "Grenades", classes: ["grenade"] },
  { id: "gear", name: "Gear", classes: ["gear"] },
];

export interface BuyRow {
  /** The catalogue's entry. */
  readonly id: string;
  readonly name: string;
  /** What it costs this buyer now. */
  readonly price: number;
  /** Why it cannot be bought now (sim/strike/buy.ts BUY: "money", "room", "none" …); "": it can. */
  readonly refused: string;
  /** How many of it were bought this round. */
  readonly bought: number;
}

/** What the list shows: its rows by group, and what stands over all of them. */
export interface BuyListModel {
  /** One list of rows a group, in BUY_GROUPS' order. */
  readonly groups: readonly (readonly BuyRow[])[];
  readonly money: number;
  /** Money does not run out (practice). */
  readonly free: boolean;
  /** Seconds of buying left (Infinity: all round; 0: it is over). */
  readonly left: number;
  /** Why nothing at all can be bought now ("zone", "time", "dead", "over"); "": something can. */
  readonly shut: string;
}

/** The reasons that shut the whole list, not a row. */
const SHUTS: readonly string[] = [BUY.Over, BUY.Dead, BUY.Time, BUY.Zone];

/** A refusal in the list's words, beside a row or over the list ("" for none, and for one a row shows by itself). */
export function refusalText(reason: string): string {
  switch (reason) {
    case BUY.Money:
      return "Not enough money";
    case BUY.Room:
      return "Carried already";
    case BUY.None:
      return "Not available";
    case BUY.Zone:
      return "Outside the buy zone";
    case BUY.Time:
      return "Buy time is over";
    case BUY.Dead:
      return "Down";
    case BUY.Over:
      return "The match is over";
    case BUY.Used:
      return "Used: nothing to give back";
    case BUY.Unbought:
      return "Not bought this round";
    default:
      return "";
  }
}

/** A price as print: "$2,700". */
export const priceText = (price: number): string => `$${Math.max(0, Math.round(price)).toLocaleString("en-US")}`;

/** The row of entry `def` for buyer `me`. */
function rowOf(ctx: SimRead, st: Readonly<StrikeState>, me: Readonly<OwnSoldier>, def: BuyDef): BuyRow {
  return { id: def.id, name: def.name, price: st.freeMoney !== 0 ? 0 : priceFor(def, me), refused: buyRefusal(ctx, st, me, def), bought: me.bought.filter((p) => p.buy === def.id).length };
}

/** The list for local soldier `me` in the match `st`. */
export function buyList(ctx: SimRead, st: Readonly<StrikeState>, me: Readonly<OwnSoldier>): BuyListModel {
  const sold = buysFor(sideOf(ctx.state, me.team));
  const groups = BUY_GROUPS.map((g) => sold.filter((b) => g.classes.includes(b.class)).map((b) => rowOf(ctx, st, me, b)));
  // What shuts the list is what refuses every row for the same reason.
  const first = groups.find((g) => g.length > 0)?.[0]?.refused ?? "";
  const shut = SHUTS.includes(first) ? first : "";
  return { groups, money: me.money, free: st.freeMoney !== 0, left: buyLeft(ctx.state.time, st), shut };
}
