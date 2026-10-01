/**
 * Debug operations: what the shot harness and the console poke into the sim
 * that no rule of play does — an item put straight into a hand, drawn and
 * ready. Each is a function of the sim's context and plain-JSON arguments,
 * run by the `debug` action (sim/actions.ts), so a poke is an input like any
 * other: checked, logged with its tick, replayed with the session.
 *
 * A code registry: a track adds its pokes here (or in a file of its own that
 * this one spreads in) and calls them through `debugAction`; an operation
 * answers plain JSON (an id, a count, null). Never play: a server offers them
 * only where its operator allows debugging.
 */
import type { SimAction } from "./actions";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import type { ItemInstance } from "./items/inventory";
import { holdNow, putIn } from "./loadout";
import type { Soldier } from "./state";
import type { JsonValue } from "./teams/modes";

/** An item instance's fields a kit shortcut may set. */
export type ItemFields = Partial<Pick<ItemInstance, "mag" | "reserve" | "count">>;

const soldierOf = (ctx: SimContext, id: number): Soldier | undefined => ctx.state.soldiers.find((s) => s.id === id);

/** `fields` as numbers only (a field that is no finite number is left as the item has it). */
function setFields(it: ItemInstance, fields: ItemFields | null | undefined): void {
  if (!fields) return;
  for (const k of ["mag", "reserve", "count"] as const) {
    const v = fields[k];
    if (typeof v === "number" && Number.isFinite(v)) it[k] = v;
  }
}

/** A fresh `item` in soldier `id`'s category (sim/loadout.ts `putIn`), its fields set: the instance, or null. */
function stowed(ctx: SimContext, id: number, item: string, fields: ItemFields | null | undefined): { s: Soldier; it: ItemInstance } | null {
  const s = soldierOf(ctx, id);
  if (!s || !ITEMS.has(item)) return null;
  const it = putIn(ctx.state, s, item);
  setFields(it, fields);
  return { s, it };
}

export const DEBUG_OPS = {
  /** `item` in soldier `id`'s hand at once, drawn and at rest: no draw, reload, cycle, swing or pin under way. Its uid (-1: none). */
  "kit.arm"(ctx: SimContext, id: number, item: string, fields?: ItemFields | null): number {
    const got = stowed(ctx, id, item, fields);
    if (!got) return -1;
    holdNow(got.s, got.it);
    Object.assign(got.s, { drawTimer: 0, reloadStage: "idle", reloadTimer: 0, fireCooldown: 0, actionTimer: 0, grenadeHold: 0 });
    return got.it.uid;
  },
  /** A fresh `item` in its category, the hands left alone (unless it took the place of what was in them). Its uid (-1: none). */
  "kit.stow"(ctx: SimContext, id: number, item: string, fields?: ItemFields | null): number {
    return stowed(ctx, id, item, fields)?.it.uid ?? -1;
  },
  /** The carried `item` in hand at once, the timers untouched. Its uid (-1: not carried). */
  "kit.pick"(ctx: SimContext, id: number, item: string): number {
    const s = soldierOf(ctx, id);
    const it = s?.items.find((x) => x.def === item);
    if (!s || !it) return -1;
    holdNow(s, it);
    return it.uid;
  },
} satisfies Record<string, (ctx: SimContext, ...args: never[]) => JsonValue | undefined>;

export type DebugOp = keyof typeof DEBUG_OPS;

/** The arguments of operation `K`, after the sim's context. */
export type DebugArgs<K extends DebugOp> = (typeof DEBUG_OPS)[K] extends (ctx: SimContext, ...args: infer A) => unknown ? A : never;

/** What operation `K` answers. */
export type DebugResult<K extends DebugOp> = ReturnType<(typeof DEBUG_OPS)[K]>;

/** The `debug` action that runs operation `op` with `args` (dispatch it; cast its answer to `DebugResult<K>`). */
export const debugAction = <K extends DebugOp>(op: K, ...args: DebugArgs<K>): SimAction => ({ type: "debug", op, args: args as unknown as JsonValue[] });

/** Run operation `op` (an unknown one: undefined). The arguments are the action's: plain JSON, null where one was left out. */
export function runDebugOp(ctx: SimContext, op: string, args: readonly JsonValue[]): JsonValue | undefined {
  if (!Object.hasOwn(DEBUG_OPS, op)) return undefined;
  const fn = DEBUG_OPS[op as DebugOp] as (ctx: SimContext, ...args: readonly JsonValue[]) => JsonValue | undefined;
  return fn(ctx, ...args);
}
