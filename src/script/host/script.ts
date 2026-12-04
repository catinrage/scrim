/**
 * One script, hosted (M10 SC3): its engine, the match it is attached to, and the policy that keeps a bad script from
 * hurting it.
 *
 * - **Every call is guarded** (`call`): a budget in interrupts for the call and for the tick (src/script/host/
 *   options.ts), and a failure — a throw, an overrun — is "no change" that time, reported with its file and line, and
 *   counted (`ScriptHostPart.errors`, in the match's state: a replay and a snapshot count the same). At `maxErrors`
 *   the script is stopped: its hooks and listeners come off, its engine goes, the match goes on. One out of memory is
 *   stopped at once (its engine's memory never comes back).
 * - **What is not deterministic is recorded**: a stop by the wall clock's backstop, and one made outside the tick (a
 *   chat hook's failures: the server's hooks are no part of a replay) are `script` actions — a replay takes them as
 *   it takes any input.
 * - A call made while another is under way (a native that reaches the sim, whose hooks call the script again) shares
 *   its budget; past MOST_NESTED deep it is refused.
 */
import { GuestError, type GuestValue, type ScriptEngine } from "../engine/quickjs";
import type { ScriptApi, ScriptModule } from "../../sim/scripts/host";
import type { Json, ScriptHostPart } from "../../sim/scripts/types";
import type { ServerHooks } from "../../server/hooks";
import { budgetsOf, DEFAULT_MAX_ERRORS, DEFAULT_WALL_MS, MOST_NESTED, type Budgets, type HostOptions } from "./options";

/** What a hosted script is made of: its id, its file, its module's code, and the runtime it runs in (a replay's ref names it). */
export interface ScriptCode {
  readonly id: string;
  readonly file: string;
  readonly code: string;
  readonly runtime: string;
  /** Its imports' texts (but "scrim", the host's own): a package's other files (SC6). */
  readonly modules?: (name: string) => string | null;
}

/** A fresh host part. */
const freshPart = (): ScriptHostPart => ({ errors: 0, off: "", timers: [], nextTimer: 1, rules: {}, saved: {}, items: {}, kits: {} });

/** Maximum visibilityCheck (query) invocations allowed per script per tick. */
const QUERY_CALLS_PER_TICK = 512;

export class HostedScript {
  private nativeWork = 0;
  /** Bounded native work shares the outer guest call, including reentrant hooks; query calls get their own budget. */
  spendNativeWork(cost:number):void {
    this.nativeWork += cost;
    if(this.nativeWork>8192)throw new Error("Script native work budget exceeded (8192 per callback)");
  }
  readonly id: string;
  private bound: ScriptApi | null = null;
  /** Why it was stopped ("": it runs). */
  off = "";
  queryDepth = 0;
  /** The tick the budget counts for, and what is left of it. */
  private tickAt = Number.NaN;
  private left = 0;
  /** Separate per-tick budget for read-only query hooks (visibilityCheck), so client queries cannot spend tick budget. */
  private queryTickAt = Number.NaN;
  private queryLeft = 0;
  private queryCallsLeft = 0;
  /** Stop deferred while inside a read-only visibility query to avoid mid-query state mutation or re-entrancy. */
  private pendingStop: { readonly reason: string; readonly record: boolean } | null = null;
  /** Last external timeout error already counted in this callback (avoids double-counting if uncaught). */
  private countedError: string | null = null;
  /** Failures outside the tick (counted here, not in the state: the server's hooks are not replayed). */
  private outside = 0;
  private readonly budgets: Budgets;
  private readonly maxErrors: number;
  private readonly wallMs: number;
  private readonly loadWallMs: number;
  /** The server's hooks, where it is attached to a match's server (chat, team changes: src/script/host/bridge.ts). */
  server: ServerHooks | null = null;
  /** Its order among the host's scripts (its own hooks of the host's kind run in it). */
  readonly index: number;
  /** What the host does once it is stopped (its commands and rules leave the console). */
  onStop: ((reason: string) => void) | null = null;
  /** Release external work before the engine goes. */
  onDispose: (() => void) | null = null;
  /** What it was handed as it was attached (src/script/host/load.ts `ScriptInput`). */
  input: { readonly saved?: Readonly<Record<string, Json>>; readonly rules?: Readonly<Record<string, Json>>; readonly database?: import("./database").SqlJournal; readonly http?: import("./fetch").HttpJournal } = {};

  constructor(
    readonly code: ScriptCode,
    readonly engine: ScriptEngine,
    private readonly o: HostOptions,
    index: number,
  ) {
    this.id = code.id;
    this.index = index;
    this.budgets = budgetsOf(o);
    this.maxErrors = Math.max(1, Math.floor(o.maxErrors ?? DEFAULT_MAX_ERRORS));
    this.wallMs = o.wallMs ?? DEFAULT_WALL_MS;
    this.loadWallMs = Math.max(this.wallMs, Math.min(2000, this.wallMs * 10));
  }

  /** Monotonic wall clock (ms) for external I/O budgets (uses host clock when provided). */
  now(): number {
    return this.o.clock ? this.o.clock() : performance.now();
  }

  /** Record a deterministic external timeout failure even when the guest catches the thrown error. */
  noteExternalFailure(message: string): void {
    this.countedError = null;
    this.fail(new GuestError("throw", message, ""));
    this.countedError = message;
  }

  /** The match it is attached to (throws before it is). */
  get api(): ScriptApi {
    if (!this.bound) throw new Error(`Script "${this.id}" is not attached to a match yet`);
    return this.bound;
  }

  get attached(): boolean {
    return this.bound !== null;
  }

  /** The module to attach (sim/scripts/host.ts), handed `input` (its saved store and rules as it begins). */
  module(input: Json | undefined, setup: (api: ScriptApi) => void): ScriptModule {
    return {
      id: this.id,
      source: this.code.code,
      runtime: this.code.runtime,
      ...(input !== undefined ? { input } : {}),
      setup: (api) => {
        this.bound = api;
        setup(api);
      },
    };
  }

  /** Its host part of the match's state (made where it has none — only while the state may be written). */
  part(): ScriptHostPart {
    const api = this.api;
    const bag = api.sim.state.scripts?.bags[this.id];
    if (!bag) throw new Error(`Script "${this.id}" has no place in the match`);
    if (!bag.host) {
      if (!api.writable()) return freshPart();
      bag.host = freshPart();
    }
    return bag.host;
  }

  /** Throw unless the match may be written now (a tick, an action, its loading): what a native that changes it asks first. */
  must(what: string): void {
    if (this.queryDepth > 0) throw new Error(`${what} is not allowed inside visibilityCheck`);
    if (!this.api.writable()) throw new Error(`${what} only inside the match's tick (a hook, an event, a timer, a command) — not in a chat or team hook`);
  }

  /** Say `text` for the server's log. */
  report(level: "info" | "warn" | "error", text: string): void {
    this.o.report?.({ script: this.id, level, text, tick: this.bound?.sim.state.tick ?? 0 });
  }

  /** Run the script's module (its top-level code) under the load budget. Throws a `GuestError` (attaching then fails). */
  load(modules: (name: string) => string | null): void {
    this.nativeWork = 0;
    this.countedError = null;
    this.engine.evalModule(this.code.code, this.code.file, modules, this.budgets.load, this.o.clock ? this.loadWallMs : Infinity);
  }

  /**
   * Call `__guest.<name>(…args)` under its budgets (see the file's comment): its result, or undefined — it is
   * stopped, over its tick's budget, too deep, or it failed (reported and counted).
   */
  call(name: string, args: readonly GuestValue[]): GuestValue {
    if (this.off !== "" || !this.engine.alive) return undefined;
    const api = this.api;
    const outer = this.engine.busy === 0;
    if (outer) {
      this.nativeWork = 0;
      this.countedError = null;
    }
    const query = this.queryDepth > 0;
    if (outer && !query) {
      const tick = api.sim.state.tick;
      if (tick !== this.tickAt) {
        this.tickAt = tick;
        this.left = this.budgets.tick;
      }
      if (this.left <= 0) return undefined;
    } else if (outer && query) {
      const tick = api.sim.state.tick;
      if (tick !== this.queryTickAt) {
        this.queryTickAt = tick;
        this.queryLeft = this.budgets.tick;
        this.queryCallsLeft = QUERY_CALLS_PER_TICK;
      }
      if (this.queryLeft <= 0 || this.queryCallsLeft <= 0) return undefined;
      this.queryCallsLeft--;
    } else if (this.engine.busy >= MOST_NESTED) {
      this.report("warn", `a call ${MOST_NESTED} deep was refused (a hook that sets off its own hook)`);
      return undefined;
    }
    try {
      const budget = query ? Math.min(this.budgets.call, this.queryLeft) : Math.min(this.budgets.call, this.left);
      return this.engine.call(name, args, budget, this.o.clock ? this.wallMs : Infinity);
    } catch (e) {
      this.fail(e);
      return undefined;
    } finally {
      if (outer) {
        if (query) this.queryLeft -= this.engine.used;
        else this.left -= this.engine.used;
        this.countedError = null;
        if (this.off !== "") this.dispose();
      }
    }
  }

  /** Release the script's external work and its engine (idempotent). */
  dispose(): void { this.onDispose?.(); this.onDispose = null; this.engine.dispose(); }

  /** Errors the guest's own catching handed back (a listener's, a timer's: JSON of their words), each a failure. */
  failures(json: GuestValue): void {
    if (typeof json !== "string" || json === "") return;
    for (const words of JSON.parse(json) as string[]) this.fail(new GuestError("throw", words, ""));
  }

  /** A failure: reported, counted, and the script stopped where the policy says (see the file's comment). */
  fail(e: unknown): void {
    if (this.off !== "") return;
    const err = e instanceof GuestError ? e : new GuestError("throw", e instanceof Error ? e.message : String(e), "");
    if (this.countedError !== null && err.stop === "throw" && (err.message === `Error: ${this.countedError}` || err.message === this.countedError)) {
      this.countedError = null;
      return;
    }
    const api = this.api;
    const inside = api.writable() && this.queryDepth === 0;
    let errors: number;
    if (inside) {
      const part = this.part();
      errors = ++part.errors;
    } else errors = ++this.outside;
    this.report("error", `${err.message} — ${errors} of ${this.maxErrors} failures`);
    if (err.stop === "memory") this.stop(`out of memory`, !inside);
    else if (err.stop === "wall") this.stop("ran past the wall clock", true);
    else if (errors >= this.maxErrors) this.stop(`${errors} failures`, !inside);
  }

  /**
   * Stop it (`reason`): taken off the match, its engine let go once no call is under way. `record`: the stop is no
   * part of what a replay would do by itself — it goes in as a `script` action.
   */
  stop(reason: string, record: boolean): void {
    if (this.off !== "") return;
    this.off = reason;
    if (this.queryDepth > 0) {
      this.pendingStop = { reason, record };
      if (this.engine.busy === 0) this.dispose();
      this.report("error", `stopped: ${reason}; the match goes on without it`);
      this.onStop?.(reason);
      return;
    }
    const api = this.api;
    if (api.writable()) this.part().off = reason;
    api.sim.scripts.detach(this.id);
    if (record) api.sim.dispatch({ type: "script", op: "detach", id: this.id, note: reason });
    if (this.engine.busy === 0) this.dispose();
    this.report("error", `stopped: ${reason}; the match goes on without it`);
    this.onStop?.(reason);
  }

  /** Complete a stop that was deferred while inside a read-only visibility query. */
  flushPendingStop(): boolean {
    const p = this.pendingStop;
    if (!p) return false;
    this.pendingStop = null;
    const api = this.api;
    if (api.writable()) this.part().off = p.reason;
    api.sim.scripts.detach(this.id);
    if (p.record) api.sim.dispatch({ type: "script", op: "detach", id: this.id, note: p.reason });
    if (this.engine.busy === 0) this.dispose();
    return true;
  }
}
