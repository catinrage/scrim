/**
 * How a script host runs its scripts (M10 SC3): their budgets, their memory, how many failures it takes to stop one,
 * where what they say goes, and where their saved store lives. Plain data and two functions.
 *
 * **Budgets are counted in interrupts** (src/script/engine/quickjs.ts): QuickJS calls its handler every so many
 * operations — some 3–10 a millisecond of a busy loop on today's machines (fewer where it allocates: the wall clock's
 * backstop is for that) — but the same count everywhere, so a script
 * stopped for its budget is stopped at the same point in a replay. Each call (a hook, a tick's events, a timer) may
 * take `call`; all of a script's calls in one tick together `tick` (past it, the rest of the tick's calls are skipped:
 * nothing changes, nothing is counted against it); loading it (its top-level code) `load`.
 */
import type { Json } from "../../sim/scripts/types";

export interface Budgets {
  readonly call: number;
  readonly tick: number;
  readonly load: number;
}

/** A few ms a call, some 5–15 ms a tick, about a second to load, at today's rates. */
export const DEFAULT_BUDGETS: Budgets = { call: 20, tick: 50, load: 4000 };

/** What a script says, or what is said of it (a failure, its stop): for the server's log and its operator's console. */
export interface ScriptReport {
  readonly script: string;
  readonly level: "info" | "warn" | "error";
  readonly text: string;
  /** The match's tick it was said at. */
  readonly tick: number;
}

/** Where scripts' saved stores live between matches (the server's disk; single player's storage): by script id. */
export interface SavedStores {
  load(id: string): Record<string, Json>;
  save(id: string, values: Readonly<Record<string, Json>>): void;
}

/** Saved stores kept in memory only (a test's; a page with no storage): they last as long as the host. */
export function memoryStores(): SavedStores {
  const kept = new Map<string, Record<string, Json>>();
  return {
    load: (id) => JSON.parse(JSON.stringify(kept.get(id) ?? {})) as Record<string, Json>,
    save: (id, values) => void kept.set(id, JSON.parse(JSON.stringify(values)) as Record<string, Json>),
  };
}

export interface HostOptions {
  readonly http?: import("./fetch-policy").HttpClient;
  readonly database?: import("./database").SqlExecutor;
  /** Internal: resolver always forces this and removes the live executor. */
  readonly playback?: boolean;
  readonly budgets?: Partial<Budgets>;
  /** Bytes of memory a script may take over its engine's own 16 MB. Default: 32 MB. */
  readonly memory?: number;
  /** Bytes of stack. Default: 512 KB. */
  readonly stack?: number;
  /** Failures (a throw, a budget overrun) before a script is stopped. Default: 5. */
  readonly maxErrors?: number;
  /**
   * A wall clock (ms) for the backstop: a call that runs past `wallMs` of it is stopped and its script with it — not
   * deterministic, so the stop is recorded as an input (a `script` action: a replay plays it). Absent: none.
   */
  readonly clock?: () => number;
  readonly wallMs?: number;
  /** Where reports go (default: nowhere). */
  readonly report?: (r: ScriptReport) => void;
  /** Where saved stores live (default: memory). */
  readonly saved?: SavedStores;
  /** A script's own rules as the server set them (its console, server.cfg), by rule name: what it starts with. */
  readonly ruleValues?: () => Readonly<Record<string, Json>>;
}

/** `o`'s budgets, each a whole number ≥ 1. */
export function budgetsOf(o: HostOptions): Budgets {
  const b = { ...DEFAULT_BUDGETS, ...o.budgets };
  const whole = (n: number, d: number): number => (Number.isFinite(n) && n >= 1 ? Math.floor(n) : d);
  return { call: whole(b.call, DEFAULT_BUDGETS.call), tick: whole(b.tick, DEFAULT_BUDGETS.tick), load: whole(b.load, DEFAULT_BUDGETS.load) };
}

export const DEFAULT_MEMORY = 32 * 1024 * 1024;
export const DEFAULT_STACK = 512 * 1024;
export const DEFAULT_MAX_ERRORS = 5;
export const DEFAULT_WALL_MS = 100;
/** The deepest a script's calls may nest (a hook whose native reaches the sim, whose hooks call the script again …). */
export const MOST_NESTED = 6;
