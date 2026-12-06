/**
 * The buy list's rows (Strike; pure): what the local player's side is sold
 * (sim/content/strike-catalogue.ts BUYS), in the list's groups, each with its
 * price for this buyer, why it cannot be bought now — the server's own
 * judgement, asked of what the client knows (sim/strike/buy.ts
 * `buyRefusal`) — and how many of it were bought this round (what a refund
 * may give back).
 */
import { STRIKE_BOT_LOADOUTS } from "../sim/content/strike-bots";
import { BUYS, ITEMS } from "../sim/content";
import { DEFUSE_KIT } from "../sim/content/strike-bomb";
import type { BuyClass, BuyDef } from "../sim/content/strike-catalogue";
import type { SimRead } from "../sim/context";
import type { OwnSoldier } from "../sim/known";
import { bombOfItem } from "../sim/strike/bomb-read";
import { BUY, buyRefusal, buysFor, priceFor } from "../sim/strike/buy";
import { killPay, lossPay } from "../sim/strike/economy";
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

/** One teammate's loadout & economy summary shown in the buy menu (uses only client-visible fields). */
export interface TeamMateSummary {
  readonly id: number;
  readonly name: string;
  readonly mine: boolean;
  readonly alive: boolean;
  /** Local player's own cash; null for teammates (private per field-groups). */
  readonly money: number | null;
  /** Primary weapon name, else sidearm name, else "". */
  readonly weapon: string;
  readonly armour: number;
  readonly helmet: boolean;
  readonly kit: boolean;
  readonly bomb: boolean;
}

/** The local player's side economy summary during freeze/buy time. */
export interface TeamEconomyModel {
  /** Total team bank (`st.funds[me.team]`). */
  readonly bank: number;
  /** Combined bank held by teammates (`Math.max(0, bank - me.money)`). */
  readonly matesBank: number;
  /** Loss-bonus ladder rung (0..4) and cash guaranteed on next round loss. */
  readonly lossRung: number;
  readonly nextLoss: number;
  /** Own side's roster (local player first, then teammates). */
  readonly mates: readonly TeamMateSummary[];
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
  /** Team economy & teammate loadouts (absent in practice or synthetic test models). */
  readonly team?: TeamEconomyModel;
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

/** Kill reward bonus for catalogue entry `id` (null for non-damaging gear/utility). */
export function killRewardFor(id: string): number | null {
  const def = BUYS.find(id);
  if (!def || def.class === "gear" || STRIKE_BOT_LOADOUTS.nonLethalUtility.has(def.id)) return null;
  const reward = killPay(def.item ?? def.id);
  return reward > 0 ? reward : null;
}

/** Kill reward as print: "+$600/kill" (compact: "+$600"; "": none). */
export const rewardText = (reward: number | null, compact = false): string =>
  reward !== null && reward > 0 ? `+${priceText(reward)}${compact ? "" : "/kill"}` : "";

/** Affordability / ownership state of a buy row for clear UI styling. */
export function rowState(row: BuyRow): "bought" | "owned" | "dear" | "off" | "ok" {
  if (row.bought > 0) return "bought";
  if (row.refused === BUY.Room) return "owned";
  if (row.refused === BUY.Money) return "dear";
  if (row.refused !== "") return "off";
  return "ok";
}

/** Main carried weapon name for a soldier (primary first, else secondary/pistol). */
function carriedWeaponName(items: readonly { readonly def: string }[]): string {
  let sidearm = "";
  for (const it of items) {
    const def = ITEMS.find(it.def);
    if (!def) continue;
    if (def.category === "primary") return BUYS.find(it.def)?.name ?? def.name;
    if (def.category === "secondary" && sidearm === "") sidearm = BUYS.find(it.def)?.name ?? def.name;
  }
  return sidearm;
}

/** Team economy & teammate loadouts for `me`'s side (reads only client-visible fields). */
export function teamEconomy(ctx: SimRead, st: Readonly<StrikeState>, me: Readonly<OwnSoldier>): TeamEconomyModel {
  const team = me.team;
  const bank = Math.max(0, st.funds[team] ?? me.money);
  const matesBank = Math.max(0, bank - me.money);
  const lossRung = Math.max(0, st.losses[team] ?? 0);
  const nextLoss = lossPay(lossRung);
  const mates: TeamMateSummary[] = ctx.state.soldiers
    .filter((s) => s.summon === null && s.team === team)
    .map((s) => ({
      id: s.id,
      name: s.id === me.id ? "You" : s.name,
      mine: s.id === me.id,
      alive: s.alive,
      money: s.id === me.id ? me.money : null,
      weapon: carriedWeaponName(s.items),
      armour: s.armour ?? 0,
      helmet: s.helmet === true,
      kit: s.items.some((it) => it.def === DEFUSE_KIT.id),
      bomb: s.items.some((it) => bombOfItem(it.def) !== undefined),
    }))
    .sort((a, b) => (a.mine === b.mine ? a.id - b.id : a.mine ? -1 : 1));
  return { bank, matesBank, lossRung, nextLoss, mates };
}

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
  const free = st.freeMoney !== 0;
  return { groups, money: me.money, free, left: buyLeft(ctx.state.time, st), shut, ...(free ? {} : { team: teamEconomy(ctx, st, me) }) };
}
