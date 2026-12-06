/**
 * Strike's bot economy & purchasing brain (docs/plan M6.6, track E):
 *
 * Each round, once buying opens in freeze time, each team makes a coordinated
 * economy call (`teamBuyCall`):
 * - **pistol**: round 1 or the first round of half 2 (when the team is on start money):
 *   kevlar, one defender defuse kit, and light utility / upgraded pistol.
 * - **eco**: team average effective wealth cannot support a full rifle buy — save down
 *   to `ecoReserve` (calculated from next round's loss bonus so next round is a full buy);
 *   only surplus above the reserve may buy a cheap pistol, light kevlar, or flash/smoke.
 * - **force**: final round before the half, final round of the match, or match point for
 *   either team — spend all available funds on the strongest gun + armour + kit + utility.
 * - **full**: team can afford rifles + armour + helmet + defender defuse kits + smoke/flash/HE
 *   (and one AWP per side when rich).
 *
 * Every purchase goes through `sim/strike/buy.ts` (`buy` / `buyRefusal` / `priceFor`), so
 * bots obey the exact same buy-zone, buy-time, side, grenade-limit, and money rules as players.
 * Deterministic and random-free.
 */
import { BUYS, ITEMS } from "../content";
import { DEFUSE_KIT } from "../content/strike-bomb";
import { STRIKE_BOT_LOADOUTS } from "../content/strike-bots";
import type { BuyDef } from "../content/strike-catalogue";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { BUY, buy, buyRefusal, buysFor, priceFor } from "./buy";
import { lossPay } from "./economy";
import { STRIKE_SIDE } from "./map";
import { halfRounds, lastOfHalf, sideOf } from "./state";
import type { StrikeState } from "./types";

/** The team-level buy call for a round. */
export const BUY_CALL = {
  Pistol: "pistol",
  Eco: "eco",
  Force: "force",
  Full: "full",
} as const;

export type BuyCall = (typeof BUY_CALL)[keyof typeof BUY_CALL];

/** Economy thresholds (CS2-aligned). */
const ECON = {
  /** Average effective wealth needed for a full buy (attackers / defenders). */
  fullAttackers: 3700,
  fullDefenders: 3900,
  /** Estimated value credited to a survivor already carrying a primary weapon. */
  carriedPrimaryValue: 2700,
  /** Target bank next round after receiving loss bonus. */
  nextRoundTarget: 4000,
  /** Minimum cash kept on an eco round (even at max loss bonus). */
  minEcoReserve: 1800,
  /** Minimum cash for a single bot to pick up an AWP (when team has none). */
  awpAt: 6200,
  /** Minimum cash to upgrade to scoped rifles (SG 553 / AUG) over AK/M4. */
  scopedAt: 5200,
  /** Mend surviving kevlar below this value. */
  mendBelow: 80,
  /** Target number of defuse kits on defenders in full/force rounds (rich teams take +1). */
  kitsTarget: 2,
  kitsRichTarget: 3,
  kitsRichAt: 5000,
} as const;

/** Preferred weapon buy orders per side (data in `sim/content/strike-bots.ts`, checked against `buysFor(side)`). */
const ATTACKER_RIFLES = STRIKE_BOT_LOADOUTS.attackerRifles;
const ATTACKER_SCOPED = STRIKE_BOT_LOADOUTS.attackerScoped;
const DEFENDER_RIFLES = STRIKE_BOT_LOADOUTS.defenderRifles;
const DEFENDER_SCOPED = STRIKE_BOT_LOADOUTS.defenderScoped;
const FORCE_SMGS_ATT = STRIKE_BOT_LOADOUTS.forceSmgsAtt;
const FORCE_SMGS_DEF = STRIKE_BOT_LOADOUTS.forceSmgsDef;
const ECO_PISTOLS_ATT = STRIKE_BOT_LOADOUTS.ecoPistolsAtt;
const ECO_PISTOLS_DEF = STRIKE_BOT_LOADOUTS.ecoPistolsDef;
const FORCE_PISTOLS_ATT = STRIKE_BOT_LOADOUTS.forcePistolsAtt;
const FORCE_PISTOLS_DEF = STRIKE_BOT_LOADOUTS.forcePistolsDef;

/** Living non-summon soldiers on `team`, in roster order. */
function teamLiving(ctx: SimContext, team: number): Soldier[] {
  return ctx.state.soldiers.filter((s) => s.alive && s.summon === null && s.team === team);
}

/** Does `s` carry a primary weapon? */
export function hasPrimary(s: Readonly<Soldier>): boolean {
  return s.items.some((it) => ITEMS.get(it.def).category === "primary");
}

/** Does `s` carry a sniper rifle? */
function hasSniper(s: Readonly<Soldier>): boolean {
  return s.items.some((it) => BUYS.find(it.def)?.class === "sniper");
}

/** Does `s` carry a defuse kit? */
function hasKit(s: Readonly<Soldier>): boolean {
  return s.items.some((it) => it.def === DEFUSE_KIT.id);
}

/** Average effective wealth across living members of `team` (counting carried primaries). */
export function teamAvgWealth(ctx: SimContext, st: Readonly<StrikeState>, team: number): number {
  if (st.freeMoney !== 0) return st.maxMoney;
  const mates = teamLiving(ctx, team);
  if (mates.length === 0) return 0;
  let total = 0;
  for (const s of mates) total += s.money + (hasPrimary(s) ? ECON.carriedPrimaryValue : 0);
  return Math.floor(total / mates.length);
}

/** True when `round` is a pistol round (first round of either half). */
export function isPistolRound(st: Readonly<StrikeState>): boolean {
  const half = halfRounds(st);
  return st.round === 1 || (half > 0 && st.round === half + 1);
}

/** True when saving makes no sense: final round before halftime swap, final match round, or match point. */
export function isForceRound(ctx: SimContext, st: Readonly<StrikeState>, _team: number): boolean {
  if (lastOfHalf(st, st.round)) return true;
  if (st.rounds > 0 && st.round >= st.rounds) return true;
  return ctx.state.teams.some((t) => t.score >= st.scoreLimit - 1);
}

/** Minimum cash each bot on `team` preserves on an eco round so next round is a full buy. */
export function ecoReserve(st: Readonly<StrikeState>, team: number): number {
  const nextLoss = lossPay(st.losses[team] ?? 0);
  return Math.max(ECON.minEcoReserve, ECON.nextRoundTarget - nextLoss);
}

/** Coordinated economy call for `team` this round. */
export function teamBuyCall(ctx: SimContext, st: Readonly<StrikeState>, team: number): BuyCall {
  if (st.freeMoney !== 0) return BUY_CALL.Full;
  const side = sideOf(ctx.state, team);
  const fullAt = side === STRIKE_SIDE.Attackers ? ECON.fullAttackers : ECON.fullDefenders;
  const avg = teamAvgWealth(ctx, st, team);
  if (isPistolRound(st)) return avg >= fullAt ? BUY_CALL.Full : BUY_CALL.Pistol;
  if (isForceRound(ctx, st, team)) return avg >= fullAt ? BUY_CALL.Full : BUY_CALL.Force;
  return avg >= fullAt ? BUY_CALL.Full : BUY_CALL.Eco;
}

/** Effective spendable money for `s` given a cash floor `reserve`. */
function spendable(st: Readonly<StrikeState>, s: Readonly<Soldier>, reserve: number): number {
  return st.freeMoney !== 0 ? Number.POSITIVE_INFINITY : Math.max(0, s.money - reserve);
}

/** Try buying `id` only if its price fits within `spendable(..., reserve)`. */
function tryBuy(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, id: string, reserve = 0): boolean {
  const def = BUYS.find(id);
  if (!def) return false;
  if (buyRefusal(ctx, st, s, def) !== BUY.Done) return false;
  const cost = st.freeMoney !== 0 ? 0 : priceFor(def, s);
  if (cost > spendable(st, s, reserve)) return false;
  return buy(ctx, st, s, id) === BUY.Done;
}

/** Cost of armour entry `id` for `s` (0 if already whole / has room refusal). */
function armourCost(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, id: string): number {
  const def = BUYS.find(id);
  if (!def) return Number.POSITIVE_INFINITY;
  if (buyRefusal(ctx, st, s, def) === BUY.Room) return 0;
  return st.freeMoney !== 0 ? 0 : priceFor(def, s);
}

/** Buy a primary from `ids` paired with armour (`wantHelmet`: prefer kevlar+helmet over kevlar). */
function buyGunAndArmour(
  ctx: SimContext,
  st: Readonly<StrikeState>,
  s: Soldier,
  ids: readonly string[],
  wantHelmet: boolean,
  reserve = 0,
): boolean {
  const budget = spendable(st, s, reserve);
  const armourOrder = wantHelmet ? (["kevlar-helmet", "kevlar"] as const) : (["kevlar"] as const);
  for (const id of ids) {
    const def = BUYS.find(id);
    if (!def || buyRefusal(ctx, st, s, def) !== BUY.Done) continue;
    const gunCost = st.freeMoney !== 0 ? 0 : def.price;
    for (const arm of armourOrder) {
      const aCost = armourCost(ctx, st, s, arm);
      if (gunCost + aCost <= budget) {
        if (aCost > 0) tryBuy(ctx, st, s, arm, reserve);
        return tryBuy(ctx, st, s, id, reserve);
      }
    }
  }
  return false;
}

/** Mend or upgrade armour for a survivor who already carries a primary. */
function mendArmour(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, wantHelmet: boolean, reserve = 0): void {
  if (s.armour < ECON.mendBelow) {
    if (wantHelmet && !s.helmet && tryBuy(ctx, st, s, "kevlar-helmet", reserve)) return;
    tryBuy(ctx, st, s, "kevlar", reserve);
  }
  if (wantHelmet && !s.helmet) tryBuy(ctx, st, s, "kevlar-helmet", reserve);
}

/** How many living teammates on `team` already carry a defuse kit. */
function teamKits(ctx: SimContext, team: number): number {
  return teamLiving(ctx, team).filter(hasKit).length;
}

/** Buy a defuse kit if `s` is a defender and the team is below `target` kits. */
function maybeBuyKit(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, target: number, reserve = 0): void {
  if (sideOf(ctx.state, s.team) !== STRIKE_SIDE.Defenders || hasKit(s)) return;
  if (teamKits(ctx, s.team) >= target) return;
  tryBuy(ctx, st, s, DEFUSE_KIT.id, reserve);
}

/** Buy tactical grenades up to `maxNades` while staying above `reserve`. */
function buyUtility(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, maxNades: number, reserve = 0): void {
  const side = sideOf(ctx.state, s.team);
  const order = side === STRIKE_SIDE.Attackers ? STRIKE_BOT_LOADOUTS.utilityAtt : STRIKE_BOT_LOADOUTS.utilityDef;
  let bought = 0;
  for (const id of order) {
    if (bought >= maxNades) break;
    if (tryBuy(ctx, st, s, id, reserve)) bought++;
  }
}

/** Pistol round purchasing (round 1 / half 2 start, ~$800). */
function buyPistol(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, index: number): void {
  const side = sideOf(ctx.state, s.team);
  const squad = teamLiving(ctx, s.team).length;
  const L = STRIKE_BOT_LOADOUTS;
  if (side === STRIKE_SIDE.Defenders) {
    // In a 3+ defender squad, one defender buys a defuse kit + utility; solo/duo defenders prioritize kevlar.
    if (squad >= 3 && teamKits(ctx, s.team) === 0 && tryBuy(ctx, st, s, DEFUSE_KIT.id)) {
      if (!tryBuy(ctx, st, s, L.smoke)) tryBuy(ctx, st, s, L.flash);
      return;
    }
    if (squad >= 3 && index % 3 === 2) {
      tryBuy(ctx, st, s, L.pistolRoundUpgrade);
      tryBuy(ctx, st, s, L.smoke) || tryBuy(ctx, st, s, L.flash);
      return;
    }
    tryBuy(ctx, st, s, L.kevlar);
    return;
  }
  // Attackers: one utility buyer (smoke + flash + p250) in squads, kevlar for the rest.
  if (squad >= 3 && index % 4 === 1) {
    tryBuy(ctx, st, s, L.smoke);
    tryBuy(ctx, st, s, L.flash);
    tryBuy(ctx, st, s, L.pistolRoundUpgrade);
    return;
  }
  if (!tryBuy(ctx, st, s, L.kevlar)) {
    tryBuy(ctx, st, s, L.pistolRoundUpgrade);
    tryBuy(ctx, st, s, L.flash);
  }
}

/** Eco round purchasing: protect `ecoReserve`, spend only surplus on light pistol/kevlar/utility. */
function buyEco(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier): void {
  const reserve = ecoReserve(st, s.team);
  const extra = spendable(st, s, reserve);
  if (extra < 200) return;
  if (hasPrimary(s)) {
    mendArmour(ctx, st, s, false, reserve);
    buyUtility(ctx, st, s, 2, reserve);
    return;
  }
  const side = sideOf(ctx.state, s.team);
  const pistols = side === STRIKE_SIDE.Attackers ? ECO_PISTOLS_ATT : ECO_PISTOLS_DEF;
  if (extra >= 950) {
    tryBuy(ctx, st, s, "kevlar", reserve);
    for (const p of pistols) if (tryBuy(ctx, st, s, p, reserve)) break;
  } else if (extra >= 650) {
    tryBuy(ctx, st, s, "kevlar", reserve);
  } else {
    for (const p of pistols) if (tryBuy(ctx, st, s, p, reserve)) break;
  }
  buyUtility(ctx, st, s, 1, reserve);
}

/** Force-buy round: spend down to $0 on strongest gun + armour + kit + utility. */
function buyForce(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier): void {
  const side = sideOf(ctx.state, s.team);
  const rifles = side === STRIKE_SIDE.Attackers ? ATTACKER_RIFLES : DEFENDER_RIFLES;
  const smgs = side === STRIKE_SIDE.Attackers ? FORCE_SMGS_ATT : FORCE_SMGS_DEF;
  const pistols = side === STRIKE_SIDE.Attackers ? FORCE_PISTOLS_ATT : FORCE_PISTOLS_DEF;
  if (hasPrimary(s)) {
    mendArmour(ctx, st, s, true);
  } else if (!buyGunAndArmour(ctx, st, s, [...rifles, ...smgs], true)) {
    // Couldn't afford rifle/SMG + armour: try rifle/SMG alone if rich enough, else kevlar + strong pistol.
    const gotArmor = tryBuy(ctx, st, s, "kevlar-helmet") || tryBuy(ctx, st, s, "kevlar");
    if (gotArmor) {
      for (const p of pistols) if (tryBuy(ctx, st, s, p)) break;
    } else {
      for (const id of [...smgs, ...pistols]) if (tryBuy(ctx, st, s, id)) break;
    }
  }
  maybeBuyKit(ctx, st, s, ECON.kitsTarget);
  buyUtility(ctx, st, s, 3);
}

/** Full-buy round: rifles (+ optional 1 AWP per team), kevlar+helmet, defender kits, and full utility. */
function buyFull(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, index: number): void {
  const side = sideOf(ctx.state, s.team);
  const mates = teamLiving(ctx, s.team);
  const rich = s.money >= ECON.scopedAt || st.freeMoney !== 0;
  const rifles =
    side === STRIKE_SIDE.Attackers
      ? rich
        ? ATTACKER_SCOPED
        : ATTACKER_RIFLES
      : rich
        ? DEFENDER_SCOPED
        : DEFENDER_RIFLES;
  const smgs = side === STRIKE_SIDE.Attackers ? FORCE_SMGS_ATT : FORCE_SMGS_DEF;

  if (hasPrimary(s)) {
    mendArmour(ctx, st, s, true);
  } else {
    // At most one sniper per team when rich (never on index 0, who leads entry/anchor).
    const wantAwp = index > 0 && (st.freeMoney !== 0 || s.money >= ECON.awpAt) && !mates.some(hasSniper);
    const primaryOrder: readonly string[] = wantAwp ? [STRIKE_BOT_LOADOUTS.sniper, ...rifles, ...smgs] : [...rifles, ...smgs];
    if (!buyGunAndArmour(ctx, st, s, primaryOrder, true)) {
      // Fallback: best affordable rifle/SMG from catalogue + armour if possible, else armour alone.
      const fallback = buysFor(side)
        .filter((b: BuyDef) => (b.class === "rifle" || b.class === "smg") && b.item !== undefined && ITEMS.has(b.item))
        .sort((a, b) => b.price - a.price)
        .map((b) => b.id);
      if (!buyGunAndArmour(ctx, st, s, fallback, true)) {
        tryBuy(ctx, st, s, "kevlar-helmet") || tryBuy(ctx, st, s, "kevlar");
      }
    }
  }

  const avg = teamAvgWealth(ctx, st, s.team);
  const kitGoal = avg >= ECON.kitsRichAt ? ECON.kitsRichTarget : ECON.kitsTarget;
  maybeBuyKit(ctx, st, s, kitGoal);
  // Support slots carry up to 4 grenades; others carry up to 3.
  buyUtility(ctx, st, s, index === 1 || index === 2 ? 4 : 3);
}

/** One bot's purchase for the round under `call` (computed from team economy when omitted). */
export function botBuyFor(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, call?: BuyCall, index = 0): void {
  const plan = call ?? teamBuyCall(ctx, st, s.team);
  switch (plan) {
    case BUY_CALL.Pistol:
      buyPistol(ctx, st, s, index);
      return;
    case BUY_CALL.Eco:
      buyEco(ctx, st, s);
      return;
    case BUY_CALL.Force:
      buyForce(ctx, st, s);
      return;
    case BUY_CALL.Full:
      buyFull(ctx, st, s, index);
      return;
  }
}
