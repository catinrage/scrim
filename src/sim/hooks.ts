/**
 * Hooks (docs/design/foundation.md §3.11, F8): ordered, deterministic lists
 * of functions the sim calls at defined points, where a game mode — and
 * later a script — may change what happens. Events are notifications;
 * hooks are interventions.
 *
 * A hook is configuration, like the map: a Sim built with the same mode and
 * scripts has the same hooks in the same order, so determinism holds. It
 * writes the sim only through its API (applyDamage, heal …), never reads a
 * clock or Math.random, and keeps its own data in the state. Hooks belong to
 * a Sim (`ctx.hooks`), not to the module: they survive `reset()`.
 *
 * The points so far (the damage model, P2): `damage` — change or cancel a
 * blow before it lands (sim/damage/damage.ts `applyDamage`) — and `heal` —
 * change an amount healed (sim/damage/heal.ts). P8 appends the rest (pre /
 * post step, spawn, death, use, interact, every event).
 */
import type { SimContext } from "./context";
import type { DamageInfo } from "./damage/types";

type Fn = (...args: never[]) => unknown;

interface Entry<F> {
  readonly fn: F;
  readonly order: number;
  readonly seq: number;
}

/** One hook point's functions: lower `order` first, then in the order they were added. */
export class HookList<F extends Fn> {
  private readonly entries: Entry<F>[] = [];
  private seq = 0;
  private cached: readonly F[] = [];

  /** Add `fn` (lower `order` runs first; ties in the order added). Returns its removal. */
  add(fn: F, order = 0): () => void {
    const entry: Entry<F> = { fn, order, seq: this.seq++ };
    let at = this.entries.length;
    while (at > 0 && this.entries[at - 1]!.order > order) at--;
    this.entries.splice(at, 0, entry);
    this.cached = this.entries.map((e) => e.fn);
    return () => {
      const i = this.entries.indexOf(entry);
      if (i < 0) return;
      this.entries.splice(i, 1);
      this.cached = this.entries.map((e) => e.fn);
    };
  }

  /** The functions in the order they run (a new array after any change: do not keep it). */
  get list(): readonly F[] {
    return this.cached;
  }

  get size(): number {
    return this.entries.length;
  }
}

/** What a `damage` hook is: return the blow (changed or not), or null to cancel it. */
export type DamageHook = (ctx: SimContext, targetId: number, info: DamageInfo) => DamageInfo | null;
/** What a `heal` hook is: return the amount to heal (0 cancels it). */
export type HealHook = (ctx: SimContext, targetId: number, amount: number, source: string) => number;

/** Every hook point of a Sim. */
export interface SimHooks {
  readonly damage: HookList<DamageHook>;
  readonly heal: HookList<HealHook>;
}

export function createHooks(): SimHooks {
  return { damage: new HookList<DamageHook>(), heal: new HookList<HealHook>() };
}
