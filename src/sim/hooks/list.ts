/**
 * The machinery of a hook point (docs/design/foundation.md §3.11, F8; M10 SC2): an ordered list of functions, and how a
 * proposal is put to them.
 *
 * **Order.** Lower `order` runs first; ties run in the order they were added. The order is configuration — a match
 * made with the same mode and scripts registers the same hooks in the same order —, so it is deterministic.
 *
 * **Proposals** (`propose`). Every point but the two oldest (`damage`, `heal`: sim/hooks/harm.ts) puts a *proposal* to
 * its hooks: a small plain record — numbers, strings, booleans, lists of strings; never a live engine object — that a
 * hook reads and answers with one of:
 *
 * - `undefined` (or nothing): let it be;
 * - `null`: cancel it (what cancelling means is the point's own, said on its proposal's type);
 * - a record of **changes**: the fields to change, of those the point allows (its `Changes` table). A field it does
 *   not allow, or a value of the wrong kind (a number that is not finite, a negative scale), is ignored: what a hook
 *   cannot say is never said (principle 7, fail closed).
 *
 * Each hook is handed the proposal as the hooks before it left it — a new, frozen record each time: none can change
 * it behind the runner's back — and the point acts on what the last one left. Because a proposal is plain data and
 * an answer is plain data, a hook can live across a boundary (SC3's isolated runtime: the call is a copy in, a copy
 * out).
 *
 * **No hook, no cost.** A point with nothing registered is a length check: the caller asks `list.size` before it
 * builds a proposal at all, so a match without scripts allocates nothing and runs as it always has.
 */
import type { SimContext } from "../context";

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

/** What a hook answers a proposal with (see the file's comment): nothing, a cancel (null), or the changes. */
export type Answer<P> = Partial<P> | null | undefined | void;

/** A hook of a proposal point: reads `p` (as the hooks before it left it) and answers. */
export type Intervene<P> = (ctx: SimContext, p: Readonly<P>) => Answer<P>;

/** A hook that only hears (a trigger: the step's ends, a zone's edge): what it answers is not asked. */
export type Notify<P> = (ctx: SimContext, p: Readonly<P>) => void;

/**
 * The kinds of value a changeable field takes: a finite number, a finite number not below 0 (a scale, a time, a
 * price), a whole number (a team, an id), a boolean, a string, a list of strings (a kit).
 */
export type ChangeKind = "number" | "scale" | "int" | "boolean" | "string" | "strings";

/** The fields of `P` a point lets its hooks change, each with the kind it must be. */
export type Changes<P> = { readonly [K in keyof P]?: ChangeKind };

/** Is `v` a value of kind `kind`? */
function fits(v: unknown, kind: ChangeKind): boolean {
  switch (kind) {
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "scale":
      return typeof v === "number" && Number.isFinite(v) && v >= 0;
    case "int":
      return typeof v === "number" && Number.isInteger(v);
    case "boolean":
      return typeof v === "boolean";
    case "string":
      return typeof v === "string";
    case "strings":
      return Array.isArray(v) && v.every((x) => typeof x === "string");
  }
}

/** `p` with the changes `out` makes of what `allowed` lets it change, the rest ignored: a new record, or `p` itself when nothing changed. */
export function changed<P extends object>(p: Readonly<P>, out: Readonly<Partial<P>>, allowed: Changes<P>): Readonly<P> {
  if (out === null || typeof out !== "object") return p;
  let next: P | null = null;
  for (const key in allowed) {
    if (!Object.hasOwn(out, key)) continue;
    const v = out[key];
    if (!fits(v, allowed[key]!)) continue;
    next ??= { ...p };
    next[key] = (Array.isArray(v) ? v.slice() : v) as P[typeof key];
  }
  return next ? Object.freeze(next) : p;
}

/**
 * Put proposal `p` to the hooks of `list`, in their order (see the file's comment): what the last one left, or null —
 * one cancelled it (those after it are not asked). With no hook, `p` itself.
 */
export function propose<P extends object, C = SimContext>(ctx: C, list: HookList<(ctx: C, p: Readonly<P>) => Answer<P>>, p: P, allowed: Changes<P>): Readonly<P> | null {
  const fns = list.list;
  let now: Readonly<P> = fns.length > 0 ? Object.freeze(p) : p;
  for (let i = 0; i < fns.length; i++) {
    const out = fns[i]!(ctx, now);
    if (out === null) return null;
    if (out !== undefined) now = changed(now, out, allowed);
  }
  return now;
}

/** Tell the hooks of `list` of `p`, in their order (a trigger: nothing is asked of them). */
export function notify<P extends object>(ctx: SimContext, list: HookList<Notify<P>>, p: P): void {
  const fns = list.list;
  if (fns.length === 0) return;
  const now = Object.freeze(p);
  for (let i = 0; i < fns.length; i++) fns[i]!(ctx, now);
}
