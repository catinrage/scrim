/** Validated count/balance mutations, shared by gameplay and script natives. */
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { ItemInstance } from "../items/inventory";
import { control } from "./control";
const cap = (n: number): number => Math.min(1e6, Math.max(0, n));
export function ammoChange(ctx: SimContext, soldierId: number, it: ItemInstance, changes: Partial<Pick<ItemInstance, "mag" | "reserve" | "count">>, reason: string): boolean {
  if (ctx.hooks.ammoChange.size === 0) { Object.assign(it, changes); return true; }
  const before = { mag: it.mag, reserve: it.reserve, count: it.count };
  let next = { ...before, ...changes };
  if (ctx.hooks.ammoChange.size > 0) {
    const p = control(ctx, "ammoChange", { soldierId, item: it.def, uid: it.uid, ...next, reason });
    if (!p) return false;
    next = { mag: cap(p.mag), reserve: cap(p.reserve), count: Math.floor(cap(p.count)) };
  }
  Object.assign(it, next);
  return true;
}
export function inventoryChange(ctx: SimContext, s: Soldier, item: string, uid: number, operation: string, otherId = -1): boolean {
  return ctx.hooks.inventoryChange.size === 0 || control(ctx, "inventoryChange", { soldierId: s.id, item, uid, operation, otherId }) !== null;
}
export function moneyValue(ctx: SimContext, s: Soldier, next: number, reason: string, max = 1e9): number {
  const p = ctx.hooks.moneyChange.size ? control(ctx, "moneyChange", { soldierId: s.id, from: s.money, to: Math.max(0, next), reason }) : { to: next };
  return p ? Math.min(max, Math.max(0, Math.round(p.to))) : s.money;
}
export function scoreValue(ctx: SimContext, team: number, soldierId: number, field: string, from: number, to: number): number {
  if (ctx.hooks.scoreChange.size === 0) return to;
  const p = control(ctx, "scoreChange", { team, soldierId, field, from, to });
  return p ? Math.min(1e9, Math.round(p.to)) : from;
}
