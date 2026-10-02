/**
 * Events at their precision (sim/field-precision.ts `EVENT_PRECISION`): what a server that sends at precision
 * (server/match-server.ts `precise`) makes of the events it sends — each one's fractions that name a place, a
 * direction or a speed rounded to the binary places declared for a field of that name, so that they travel as short
 * numbers (net/wire/values.ts). The event the sim made is never written to: a rounded one is a copy, made once
 * however many clients are sent it.
 */
import { EVENT_PRECISION } from "../sim/field-precision";
import type { WireEvent } from "./protocol";

type Rec = Record<string, unknown>;

/** How deep an event's fields are looked into (a `heard` carries the fields of the event it is of). */
const DEPTH = 3;

/** `payload` with its declared fractions rounded: a copy — or `payload` itself where there was nothing to round. */
function rounded(payload: Rec, depth: number): Rec {
  let out: Rec | null = null;
  for (const key in payload) {
    const v = payload[key];
    let to = v;
    if (typeof v === "number") {
      const places = EVENT_PRECISION[key];
      // (A whole number is itself at any precision; what is no finite number is left alone.)
      if (places !== undefined && v !== Math.floor(v) && Number.isFinite(v)) to = Math.round(v * 2 ** places) / 2 ** places;
    } else if (depth < DEPTH && v !== null && typeof v === "object" && !Array.isArray(v)) to = rounded(v as Rec, depth + 1);
    if (to !== v) (out ??= { ...payload })[key] = to;
  }
  return out ?? payload;
}

/** The events of one send, each at its precision; `made`: the copies made so far in this send (an event many clients are sent is rounded once). */
export function eventsAtPrecision(events: readonly WireEvent[], made: Map<WireEvent, WireEvent>): readonly WireEvent[] {
  if (events.length === 0) return events;
  const out = new Array<WireEvent>(events.length);
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    let copy = made.get(e);
    if (!copy) {
      const payload = rounded(e.payload as unknown as Rec, 0);
      copy = payload === (e.payload as unknown) ? e : ({ type: e.type, tick: e.tick, seq: e.seq, payload } as unknown as WireEvent);
      made.set(e, copy);
    }
    out[i] = copy;
  }
  return out;
}

/** Binary places a state's `lead` travels at (net/protocol.ts: how many ticks ahead of its tick a command came): a 256th of a tick is 61 µs. */
export const LEAD_PLACES = 8;
