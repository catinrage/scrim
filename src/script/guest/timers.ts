/**
 * Timers on the match's clock (never the wall's): `after` and `every`, in seconds, run as a tick ends — rounded to
 * whole ticks (1/64 s). The timer itself is kept in the match's state (it fires in a replay as it did); its function
 * is the script's. A timer given a **name** (`timer`) is found again by it after a snapshot is loaded — one made with
 * a function is the engine's, and a snapshot does not bring it back.
 */
import { N } from "./_natives";
import { addTimer, dropTimer, nameTimer } from "./_runtime";
import type { Json } from "./types";

/** A timer set. */
export interface Timer {
  readonly id: number;
  /** Call it off. */
  cancel(): void;
}

/** Seconds as whole ticks (at least one). */
const ticksOf = (seconds: number): number => Math.max(1, Math.round((Number.isFinite(seconds) ? seconds : 0) * 64));

function set(seconds: number, repeat: boolean, what: ((arg: Json) => void) | string, arg: Json): Timer {
  const ticks = ticksOf(seconds);
  const named = typeof what === "string";
  const id = N.tAdd(named ? `${what}\u0000${JSON.stringify(arg ?? null)}` : "", ticks, repeat ? ticks : 0);
  if (!named) addTimer(id, what as (arg: never) => void);
  return Object.freeze({
    id,
    cancel: () => {
      N.tDel(id);
      dropTimer(id);
    },
  });
}

/** Call `fn` once, `seconds` from now — or the timer named `name` (see `timer`), with `arg`. */
export function after(seconds: number, fn: (() => void) | string, arg: Json = null): Timer {
  return set(seconds, false, fn as (arg: Json) => void, arg);
}

/** Call `fn` every `seconds` — or the timer named `name`, with `arg`. */
export function every(seconds: number, fn: (() => void) | string, arg: Json = null): Timer {
  return set(seconds, true, fn as (arg: Json) => void, arg);
}

/** The function the timers named `name` call (`after(5, "wave")`): give it as the script loads. */
export function timer(name: string, fn: (arg: Json) => void): void {
  nameTimer(name, fn as (arg: never) => void);
}
