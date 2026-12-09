/**
 * The guest's side of each crossing (INTERNAL: scrim.d.ts leaves it out): the handlers a script registered, and the
 * entry points the host calls (`globalThis.__guest`, src/script/host/bridge.ts):
 *
 * - `hook(point, json)`: a proposal (JSON) put to the script's hooks at `point`, in the order they were added; "" —
 *   let it be —, "null" — cancelled —, or the changes (JSON);
 * - `batch(json)`: a tick's events, `[type, payload, tick, seq]` each, told to its listeners;
 * - `timers(json)`: the timers due, `[id, name]` each;
 * - `call(name, json)`: a handler of its own by name (a command, a rule changed), with its arguments;
 * - `exports()`: the API's names (what `import … from "scrim"` finds).
 *
 * A listener, a timer or a handler that throws stops nobody else: what each threw is handed back (JSON, "" for
 * nothing), and the host counts it. A hook that throws throws: its proposal stays as it was.
 */
import { N } from "./_natives";
import { hookPoint } from "./_hook-names";

/** Where an event was told: its tick, and its number in it. */
export interface StampLike {
  readonly tick: number;
  readonly seq: number;
}

type HookFn = (p: never) => unknown;
type Listener = (e: never, at: StampLike) => void;
type AnyListener = (type: string, e: never, at: StampLike) => void;

const hooks = new Map<string, HookFn[]>();
const listeners = new Map<string, Listener[]>();
let anyListeners: AnyListener[] = [];
const handlers = new Map<string, (args: never) => unknown>();
/** Timers by id (an unnamed one's function), and named ones' functions by name. */
const timerFns = new Map<number, (arg: never) => void>();
const namedTimers = new Map<string, (arg: never) => void>();

/** The way to take a handler off again. */
export type Off = () => void;

/** Remove `fn` from `list` (a new list: one being walked goes on as it was). */
const without = <F>(list: readonly F[], fn: F): F[] => list.filter((f) => f !== fn);

export function addHook(point: string, fn: HookFn): Off {
  point = hookPoint(point);
  const had = hooks.get(point);
  hooks.set(point, [...(had ?? []), fn]);
  if (!had) N.hookOn(point);
  return () => hooks.set(point, without(hooks.get(point) ?? [], fn));
}

export function addListener(type: string, fn: Listener): Off {
  const had = listeners.get(type);
  listeners.set(type, [...(had ?? []), fn]);
  if (!had) N.listen(type);
  return () => listeners.set(type, without(listeners.get(type) ?? [], fn));
}

export function addAnyListener(fn: AnyListener): Off {
  if (anyListeners.length === 0) N.listen("*");
  anyListeners = [...anyListeners, fn];
  return () => void (anyListeners = without(anyListeners, fn));
}

export function addHandler(name: string, fn: (args: never) => unknown): void {
  handlers.set(name, fn);
}

export function addTimer(id: number, fn: (arg: never) => void): void {
  timerFns.set(id, fn);
}

export function nameTimer(name: string, fn: (arg: never) => void): void {
  namedTimers.set(name, fn);
}

export function dropTimer(id: number): void {
  timerFns.delete(id);
}

/** What a throw says: its kind, its words, and where. */
function said(e: unknown): string {
  if (e instanceof Error) {
    const at = /\(([^()]*:\d+):\d+\)/.exec(e.stack ?? "");
    return `${e.name}: ${e.message}${at ? ` (at ${at[1]})` : ""}`;
  }
  return `thrown: ${String(e)}`;
}

/** Run each of `jobs`, keeping what each threw. */
function each(jobs: readonly (() => void)[]): string {
  let errors: string[] | null = null;
  for (const job of jobs) {
    try {
      job();
    } catch (e) {
      (errors ??= []).push(said(e));
    }
  }
  return errors ? JSON.stringify(errors) : "";
}

/** The entry points the host calls (see the file's comment). */
export const ENTRIES = {
  hook(point: string, json: string): string {
    const fns = hooks.get(point);
    if (!fns || fns.length === 0) return "";
    let p = JSON.parse(json) as Record<string, unknown>;
    let changes: Record<string, unknown> | null = null;
    for (const fn of fns) {
      const out = fn(Object.freeze({ ...p }) as never);
      if (["preStep", "postStep", "zoneEnter", "zoneLeave", "tileChanged", "mapTrigger", "clientReady", "serverStopping"].includes(point)) continue;
      if (out === null) return "null";
      if (out !== undefined && typeof out === "object") {
        changes = { ...(changes ?? {}), ...(out as Record<string, unknown>) };
        p = { ...p, ...(out as Record<string, unknown>) };
      }
    }
    return changes ? JSON.stringify(changes) : "";
  },
  batch(json: string): string {
    const events = JSON.parse(json) as [string, never, number, number][];
    const jobs: (() => void)[] = [];
    for (const [type, payload, tick, seq] of events) {
      const at: StampLike = Object.freeze({ tick, seq });
      for (const fn of listeners.get(type) ?? []) jobs.push(() => fn(payload, at));
      for (const fn of anyListeners) jobs.push(() => fn(type, payload, at));
    }
    return each(jobs);
  },
  timers(json: string): string {
    // (A named timer's name carries its argument: "name\u001ejson".)
    const due = JSON.parse(json) as [number, string, boolean][];
    return each(
      due.map(([id, named, last]) => () => {
        const cut = named.indexOf("\u001e");
        const name = cut < 0 ? named : named.slice(0, cut);
        const fn = name !== "" ? namedTimers.get(name) : timerFns.get(id);
        if (last) timerFns.delete(id);
        fn?.((cut < 0 ? null : JSON.parse(named.slice(cut + 1))) as never);
      }),
    );
  },
  call(name: string, json: string): string {
    const fn = handlers.get(name);
    if (!fn) return "";
    return each([() => void fn(JSON.parse(json) as never)]);
  },
  exports(): string {
    return Object.keys((globalThis as unknown as { scrim: object }).scrim).join(",");
  },
  stdExports(): string {
    return Object.keys((globalThis as unknown as { scrimStd: object }).scrimStd).join(",");
  },
};
