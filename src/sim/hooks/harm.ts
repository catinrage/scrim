/**
 * Harm and its mending (M10 SC2; the damage model, P2).
 *
 * - **damage** — a blow *before* anything takes its share (sim/damage/damage.ts `applyDamage`): return the blow,
 *   changed or not, or null to cancel it. The oldest point, kept as it was (its hooks take the target and the
 *   `DamageInfo`, whose fields are plain data).
 * - **hurt** — a blow on a soldier *after* its armour: what it takes off its health (`hp`) and its kevlar (`armour`),
 *   as resistance, statuses, a shield and the armour left it. Change either (whole points, not below 0); cancel and
 *   nothing lands — no hit, nothing spent, nobody told.
 * - **heal** — an amount about to be healed (sim/damage/heal.ts): return the amount (0 cancels it).
 * - **statusApply** — a dose of a status about to take (sim/damage/status.ts `applyStatus`, past what keeps it off):
 *   change its `amount` and `hold` (s); cancel and it does not take.
 * - **statusExpire** — a status that has faded out (sim/damage/status-phase.ts; not one cleansed, nor ended by a
 *   death: those are the sim's to end): change `hold` (s, above 0) and it is kept, at the amount it had, that much
 *   longer; cancel and it is kept one more tick (and asked again).
 */
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** What a `damage` hook is: return the blow (changed or not), or null to cancel it. */
export type DamageHook = (ctx: SimContext, targetId: number, info: DamageInfo) => DamageInfo | null;
/** What a `heal` hook is: return the amount to heal (0 cancels it). */
export type HealHook = (ctx: SimContext, targetId: number, amount: number, source: string) => number;

/** A blow on a soldier after its armour (see the file's comment). */
export interface HurtProposal {
  readonly targetId: number;
  readonly attackerId: number;
  readonly source: string;
  readonly damageType: string;
  readonly headshot: boolean;
  /** Health it takes. */
  readonly hp: number;
  /** Kevlar it takes. */
  readonly armour: number;
}
export type HurtHook = Intervene<HurtProposal>;
const HURT_CHANGES: Changes<HurtProposal> = { hp: "scale", armour: "scale" };

/** A dose of a status about to take. */
export interface StatusApplyProposal {
  readonly targetId: number;
  readonly status: string;
  readonly amount: number;
  /** Seconds it holds at full. */
  readonly hold: number;
  readonly source: string;
  /** Who is credited (-1: nobody). */
  readonly by: number;
}
export type StatusApplyHook = Intervene<StatusApplyProposal>;
const STATUS_APPLY_CHANGES: Changes<StatusApplyProposal> = { amount: "scale", hold: "scale" };

/** A status that faded out. */
export interface StatusExpireProposal {
  readonly targetId: number;
  readonly status: string;
  /** Seconds more it is held (0: it ends). */
  readonly hold: number;
}
export type StatusExpireHook = Intervene<StatusExpireProposal>;
const STATUS_EXPIRE_CHANGES: Changes<StatusExpireProposal> = { hold: "scale" };

/** What a blow takes of a soldier's health and armour. */
export interface Split {
  readonly hp: number;
  readonly armour: number;
}

/** A blow's share of health and armour on soldier `targetId` as the hooks leave it (whole points), or null: cancelled. */
export function askHurt(ctx: SimContext, list: HookList<HurtHook>, targetId: number, blow: DamageInfo, split: Split): Split | null {
  if (list.size === 0) return split;
  const base: HurtProposal = { targetId, attackerId: blow.attackerId, source: blow.source, damageType: blow.type, headshot: blow.headshot ?? false, hp: split.hp, armour: split.armour };
  const p = propose(ctx, list, base, HURT_CHANGES);
  if (!p) return null;
  return p === base ? split : { hp: Math.round(p.hp), armour: Math.round(p.armour) };
}

/** A dose about to take, as the hooks leave it — its amount and hold —, or null: cancelled. */
export function askStatus(ctx: SimContext, list: HookList<StatusApplyHook>, p: StatusApplyProposal): Readonly<StatusApplyProposal> | null {
  return list.size === 0 ? p : propose(ctx, list, p, STATUS_APPLY_CHANGES);
}

/** Seconds a status that faded out is held on (0: it ends; cancelled: a tick). */
export function askExpire(ctx: SimContext, list: HookList<StatusExpireHook>, targetId: number, status: string, tick: number): number {
  if (list.size === 0) return 0;
  const p = propose(ctx, list, { targetId, status, hold: 0 }, STATUS_EXPIRE_CHANGES);
  return p === null ? tick : p.hold;
}
