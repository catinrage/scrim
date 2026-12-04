/**
 * One script's engine (M10 SC3; SC1's decision, tools/script-spike/DECISION.md): QuickJS-ng compiled to WebAssembly,
 * an instance of its own per script — its own linear memory, capped; its own stack limit; an interrupt handler that
 * counts. What crosses is plain values only: numbers, strings, booleans, null and undefined, both ways.
 *
 * - **Memory**: the instance's `WebAssembly.Memory` has a `maximum` (QuickJS's own limit does not hold in this build:
 *   it counts 8 bytes an allocation whatever its size). Past it malloc fails and QuickJS throws "out of memory",
 *   which the guest cannot catch. Linear memory never shrinks: a script stopped for memory loses its instance.
 * - **CPU**: every call is given a budget counted in **interrupts** (QuickJS calls its handler every so many
 *   operations — the same count in Bun, in V8, on Windows: deterministic). Past it the call is interrupted (an
 *   `InternalError` the guest cannot catch). A wall-clock backstop may be set too (`EngineOptions.clock`): it is not
 *   deterministic, so whoever sets it must record the stop it makes (the host does: src/script/host/host.ts).
 * - **Natives**: host functions the guest reaches under `globalThis.__n` (name → plain values in, a plain value out).
 *   A native that throws throws into the guest.
 *
 * The guest's own determinism (no clock, no host dice, no timers) is the prelude's (src/script/guest/prelude.ts),
 * evaluated first by whoever loads it.
 */
import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten-core";
import ngVariant from "@jitl/quickjs-ng-wasmfile-release-sync";
import { quickjsWasm } from "./wasm";

/** The engine, and its exact version: what a script's budget is counted in (a replay holds a script to it). */
export const ENGINE_VERSION = "quickjs-ng-wasm@0.32.0";

/** A value that crosses the boundary. */
export type GuestValue = number | string | boolean | null | undefined;
/** A host function the guest may call (`__n.<name>`). */
export type NativeFn = (...args: GuestValue[]) => GuestValue | void;

/** Why a call stopped: its budget, the wall clock's backstop, the memory cap, or the guest threw. */
export type Stop = "budget" | "wall" | "memory" | "throw";

/** A call that did not return: why, the guest's words, and where (file:line), when it said. */
export class GuestError extends Error {
  constructor(
    readonly stop: Stop,
    message: string,
    readonly where: string,
  ) {
    super(where === "" ? message : `${message} (at ${where})`);
    this.name = "GuestError";
  }
}

export interface EngineOptions {
  /** Bytes of linear memory the script may take beyond the instance's own start (16 MB). */
  readonly memory: number;
  /** Bytes of stack. */
  readonly stack: number;
  /** A wall clock, ms, for the backstop (absent: none — only the interrupt budget stops a call). */
  readonly clock?: () => number;
}

/** A WebAssembly page. */
const PAGE = 65536;
/** The build's INITIAL_MEMORY, in pages (16 MB). */
const START_PAGES = 256;
/** The share of its cap a script's memory has grown to once it has run out (see `full`). */
const FULL = 0.85;

/** "at fn (file:line:col)" → "file:line". */
function whereOf(stack: unknown): string {
  if (typeof stack !== "string") return "";
  const m = /\(([^()]*):(\d+):\d+\)/.exec(stack) ?? /at ([^\s()]+):(\d+):\d+/.exec(stack);
  return m ? `${m[1]}:${m[2]}` : "";
}

export class ScriptEngine {
  private readonly vm: QuickJSContext;
  private readonly rt: QuickJSRuntime;
  private readonly memory: WebAssembly.Memory;
  /** The most bytes its linear memory may grow to. */
  private readonly most: number;
  private readonly natives: QuickJSHandle;
  private readonly entries = new Map<string, QuickJSHandle>();
  private readonly clock: (() => number) | undefined;
  /** The interrupts the call under way may take, and has taken; its wall-clock deadline (ms) and external extension used. */
  private limit = Infinity;
  private count = 0;
  private deadline = Infinity;
  private externalExtended = 0;
  /** What stopped the call under way (null: nothing yet). */
  private stopped: Stop | null = null;
  /** Calls under way (a guest's native that reaches the sim, whose hooks call the guest again). */
  private depth = 0;
  private disposed = false;

  private constructor(rt: QuickJSRuntime, memory: WebAssembly.Memory, o: EngineOptions) {
    this.rt = rt;
    this.memory = memory;
    this.most = (START_PAGES + Math.ceil(o.memory / PAGE)) * PAGE;
    this.clock = o.clock;
    rt.setMaxStackSize(o.stack);
    rt.setInterruptHandler(() => this.interrupt());
    this.vm = rt.newContext();
    this.natives = this.vm.newObject();
    this.vm.setProp(this.vm.global, "__n", this.natives);
  }

  /** An engine of its own (the wasm is compiled once a process: ./wasm.ts). */
  static async create(o: EngineOptions): Promise<ScriptEngine> {
    const memory = new WebAssembly.Memory({ initial: START_PAGES, maximum: START_PAGES + Math.ceil(o.memory / PAGE) });
    const qjs = await newQuickJSWASMModuleFromVariant(newVariant(ngVariant, { wasmModule: await quickjsWasm(), wasmMemory: memory }));
    return new ScriptEngine(qjs.newRuntime(), memory, o);
  }

  /** Interrupts the last outermost call took. */
  get used(): number {
    return this.count;
  }

  /** Bytes of linear memory it holds now (it never shrinks). */
  get bytes(): number {
    return this.memory.buffer.byteLength;
  }

  /**
   * Its linear memory is about as large as it may be — it has run out once (malloc's last growth stops short of the
   * cap by up to a fifth of what it had: FULL of the cap is taken for all of it).
   */
  get full(): boolean {
    return this.memory.buffer.byteLength >= this.most * FULL;
  }

  get alive(): boolean {
    return !this.disposed;
  }

  /** Calls under way: 0 between two. */
  get busy(): number {
    return this.depth;
  }

  private interrupt(): boolean {
    this.count++;
    if (this.count > this.limit) this.stopped ??= "budget";
    else if (this.clock && this.clock() > this.deadline) this.stopped ??= "wall";
    return this.stopped !== null;
  }

  /** `fn` as `__n.<name>`. */
  native(name: string, fn: NativeFn): void {
    const vm = this.vm;
    const h = vm.newFunction(name, (...args) => this.toHandle(fn(...args.map((a) => this.toValue(a))) ?? undefined));
    vm.setProp(this.natives, name, h);
    h.dispose();
  }

  /** Run `code` as a script (the prelude, the API's library), under `interrupts` (and optional `wallMs`). Throws a `GuestError`. */
  evalScript(code: string, file: string, interrupts: number, wallMs = Infinity): void {
    this.run(interrupts, wallMs, () => this.vm.evalCode(code, file, { type: "global", strict: true }), true);
  }

  /**
   * Run `code` as an ES module (a modder's script: `import { on } from "scrim"`), its imports found by `modules` (a
   * module's text, or null: there is none), under `interrupts` (and optional `wallMs`). Throws a `GuestError`.
   */
  evalModule(code: string, file: string, modules: (name: string) => string | null, interrupts: number, wallMs = Infinity): void {
    this.rt.setModuleLoader((name) => modules(name) ?? { error: new Error(`there is no module "${name}" (a script imports "scrim" and nothing else yet)`) });
    this.run(interrupts, wallMs, () => {
      const r = this.vm.evalCode(code, file, { type: "module" });
      if (r.error) return r;
      // A module's evaluation is a promise (top-level await): its jobs run now, under the same budget.
      const jobs = this.rt.executePendingJobs();
      if (jobs.error) {
        if (r.value.alive && !isStatic(this.vm, r.value)) r.value.dispose();
        return { error: jobs.error };
      }
      const done = this.vm.getPromiseState(r.value);
      if (done.type === "rejected") {
        if (r.value.alive && !isStatic(this.vm, r.value)) r.value.dispose();
        return { error: done.error };
      }
      if (done.type === "fulfilled" && done.value !== r.value && done.value.alive && !isStatic(this.vm, done.value)) done.value.dispose();
      if (r.value.alive && !isStatic(this.vm, r.value)) r.value.dispose();
      return { value: this.vm.undefined };
    });
  }

  /**
   * Call the guest's `__guest.<name>` with `args`, under `interrupts` (and, with a clock, `wallMs`): its plain result.
   * Throws a `GuestError`. A call made from inside another (a native that reaches back) shares the outer one's budget.
   */
  call(name: string, args: readonly GuestValue[], interrupts: number, wallMs = Infinity): GuestValue {
    const fn = this.entry(name);
    return this.run(interrupts, wallMs, () => {
      const handles = args.map((a) => this.toHandle(a));
      let r: { value?: QuickJSHandle; error?: QuickJSHandle };
      try {
        r = this.vm.callFunction(fn, this.vm.undefined, ...handles);
      } finally {
        for (const h of handles) if (h.alive && !isStatic(this.vm, h)) h.dispose();
      }
      if (r.error) return r;
      if (this.depth === 1 && this.stopped === null) {
        const jobs = this.rt.executePendingJobs();
        if (jobs.error) {
          if (r.value && r.value.alive && !isStatic(this.vm, r.value)) r.value.dispose();
          return { error: jobs.error };
        }
      }
      return r;
    });
  }

  /** SQL has its own bounded deadline; wait time up to `maxExtendMs` is not counted against guest CPU wallMs. */
  external<T>(run: () => T, maxExtendMs = 150): T {
    const before = this.clock?.();
    try { return run(); }
    finally {
      if (before !== undefined && Number.isFinite(this.deadline)) {
        const elapsed = Math.max(0, this.clock!() - before);
        const cap = Math.max(0, maxExtendMs);
        const grant = Math.min(elapsed, Math.max(0, cap - this.externalExtended));
        this.externalExtended += grant;
        this.deadline += grant;
        if (this.clock!() > this.deadline) this.stopped ??= "wall";
      }
    }
  }

  /** Is there a `__guest.<name>` to call? */
  has(name: string): boolean {
    return this.vm.typeof(this.entry(name)) === "function";
  }

  private entry(name: string): QuickJSHandle {
    let h = this.entries.get(name);
    if (!h) {
      const ns = this.vm.getProp(this.vm.global, "__guest");
      h = this.vm.getProp(ns, name);
      ns.dispose();
      this.entries.set(name, h);
    }
    return h;
  }

  /** Run `what` (the outermost call sets the budget), and turn its result or its error into a value or a GuestError. */
  private run(interrupts: number, wallMs: number | undefined, what: () => { value?: QuickJSHandle; error?: QuickJSHandle }, discard = false): GuestValue {
    if (this.disposed) throw new GuestError("throw", "the script's engine is gone", "");
    const outer = this.depth === 0;
    if (outer) {
      this.limit = interrupts;
      this.count = 0;
      this.stopped = null;
      this.externalExtended = 0;
      this.deadline = this.clock && wallMs !== undefined && Number.isFinite(wallMs) ? this.clock() + wallMs : Infinity;
    }
    this.depth++;
    let r: { value?: QuickJSHandle; error?: QuickJSHandle };
    try {
      r = what();
    } finally {
      this.depth--;
    }
    if (r.error) {
      let e: unknown;
      try {
        e = this.vm.dump(r.error) as { name?: unknown; message?: unknown; stack?: unknown } | unknown;
      } catch {
        e = "unserializable error";
      } finally {
        if (r.error.alive && !isStatic(this.vm, r.error)) r.error.dispose();
      }
      throw this.errorOf(e);
    }
    if (outer && this.stopped !== null) {
      if (r.value && !isStatic(this.vm, r.value) && r.value.alive) r.value.dispose();
      throw this.errorOf(null);
    }
    // (Out of memory is an error the guest may catch: a call that went on past one has still used its memory up — and
    // linear memory never comes back.)
    if (outer && this.full) {
      if (r.value && !isStatic(this.vm, r.value) && r.value.alive) r.value.dispose();
      throw new GuestError("memory", `ran out of memory (${Math.round(this.bytes / 2 ** 20)} MB)`, "");
    }
    const h = r.value!;
    try {
      return discard ? undefined : this.toValue(h);
    } finally {
      if (!isStatic(this.vm, h) && h.alive) h.dispose();
    }
  }

  private errorOf(e: unknown): GuestError {
    const rec = e !== null && typeof e === "object" ? (e as { name?: unknown; message?: unknown; stack?: unknown }) : null;
    const message = rec ? `${String(rec.name ?? "Error")}: ${String(rec.message ?? "")}` : `thrown: ${String(e)}`;
    const where = whereOf(rec?.stack);
    if (this.stopped === "budget") return new GuestError("budget", `ran past its budget of ${this.limit} interrupts`, where);
    if (this.stopped === "wall") return new GuestError("wall", "ran past the wall clock's backstop", where);
    if (/out of memory/i.test(message)) return new GuestError("memory", `ran out of memory (${Math.round(this.bytes / 2 ** 20)} MB)`, where);
    return new GuestError("throw", message.slice(0, 300), where);
  }

  private toValue(h: QuickJSHandle): GuestValue {
    const vm = this.vm;
    switch (vm.typeof(h)) {
      case "number":
        return vm.getNumber(h);
      case "string":
        return vm.getString(h);
      case "boolean":
        return vm.dump(h) === true;
      case "undefined":
        return undefined;
      default: {
        const kind = vm.typeof(h);
        if (kind === "object") {
          let v: unknown;
          try {
            v = vm.dump(h) as unknown;
          } catch {
            v = undefined;
          }
          if (v === null) return null;
        }
        // (An object or a function is no plain value: what crosses is said in text — JSON — by the library.)
        throw new GuestError("throw", `a value that is not plain crossed to the host (${kind})`, "");
      }
    }
  }

  private toHandle(v: GuestValue): QuickJSHandle {
    const vm = this.vm;
    if (typeof v === "number") return vm.newNumber(v);
    if (typeof v === "string") return vm.newString(v);
    if (v === true) return vm.true;
    if (v === false) return vm.false;
    if (v === null) return vm.null;
    return vm.undefined;
  }

  /** Let the instance go (its memory with it). Safe to call twice; a call under way finishes first (the host waits). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      for (const h of this.entries.values()) if (h.alive && !isStatic(this.vm, h)) h.dispose();
      if (this.natives.alive) this.natives.dispose();
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // (A runtime stopped for memory may not tear down cleanly: its instance goes with the engine all the same.)
    }
  }
}

/** Is `h` one of the context's own constants (never disposed)? */
function isStatic(vm: QuickJSContext, h: QuickJSHandle): boolean {
  return h === vm.undefined || h === vm.null || h === vm.true || h === vm.false;
}
