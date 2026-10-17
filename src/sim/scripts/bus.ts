/**
 * Observation for scripts (M10 SC2): every event of the sim (sim/events.ts) heard by a script, deterministically.
 *
 * A client's listener hears the sim's events once the tick is whole, and only reads (sim/sim.ts `deliver`). A script
 * is the game's own logic: what it does on hearing an event must be part of the tick, hashed and replayed with it.
 * So the scripts hear the events **inside the tick, as it ends** (sim/scripts/phase.ts), in the order they were
 * emitted, each with its stamp (tick, number):
 *
 * - while any script listens, every event emitted is copied into the state (`state.scripts.events`: plain data) —
 *   one an action told between two ticks waits there, in a snapshot too, for the next tick's end, which is where a
 *   replay that takes that action as its tick starts hears it as well;
 * - as the tick ends they are told, each listener of its type then each of every type, in the order they were added;
 *   what a listener's acts emit meanwhile is told in the same pass, after the rest (at most BUS_MOST events a pass:
 *   what is past that is told at the next);
 * - a script in an isolated runtime hears the pass whole, in one call (`onBatch`: plain records, once a tick), never
 *   one crossing an event;
 * - a listener that throws stops nobody: what it threw goes to `onError` (the host's: SC3 stops the script), or —
 *   none set — is thrown again once the pass is over.
 *
 * Nothing is copied, kept or told while no script listens: a match without scripts pays a single check per event.
 */
import type { EventStamp } from "../../core/events";
import type { SimEventMap, SimEventType } from "../events";
import type { SimState } from "../state";
import { clonePlain } from "../snapshot";
import { scriptsOf } from "./store";
import type { Json, PendingEvent } from "./types";

/** The most events a pass tells (the rest wait for the next): a script that answers every event with one ends. */
export const BUS_MOST = 4096;

/** A script's listener of one type of event. */
export type ScriptListener<K extends SimEventType> = (event: Readonly<SimEventMap[K]>, at: EventStamp) => void;
/** A script's listener of every event. */
export type ScriptAnyListener = (type: SimEventType, event: Readonly<SimEventMap[SimEventType]>, at: EventStamp) => void;
/**
 * A script's listener of a pass's events whole, in one call (what an isolated runtime takes: one crossing a tick,
 * not one an event — M10 SC1's decision): each event as plain data, with its stamp. Not called for a pass of none.
 */
export type ScriptBatchListener = (events: readonly Readonly<PendingEvent>[]) => void;

type Listener = (event: never, at: EventStamp) => void;

export class ScriptBus {
  private readonly typed = new Map<SimEventType, Listener[]>();
  private any: ScriptAnyListener[] = [];
  private batch: ScriptBatchListener[] = [];
  private count = 0;
  /** What a listener threw, and the event it was hearing (null: thrown again once the pass is over). */
  onError: ((error: unknown, type: SimEventType, at: EventStamp) => void) | null = null;

  /** Hear events of `type` from now on; returns the way to stop. */
  on<K extends SimEventType>(type: K, fn: ScriptListener<K>): () => void {
    const list = [...(this.typed.get(type) ?? []), fn as Listener];
    this.typed.set(type, list);
    this.count++;
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.count--;
      this.typed.set(type, (this.typed.get(type) ?? []).filter((f) => f !== fn));
    };
  }

  /** Hear every event from now on; returns the way to stop. */
  onAny(fn: ScriptAnyListener): () => void {
    this.any = [...this.any, fn];
    this.count++;
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.count--;
      this.any = this.any.filter((f) => f !== fn);
    };
  }

  /** Hear each pass's events in one call (`ScriptBatchListener`), after the listeners of each event; returns the way to stop. */
  onBatch(fn: ScriptBatchListener): () => void {
    this.batch = [...this.batch, fn];
    this.count++;
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.count--;
      this.batch = this.batch.filter((f) => f !== fn);
    };
  }

  /** Does any script listen? */
  get listening(): boolean {
    return this.count > 0;
  }

  /** An event emitted (sim/sim.ts `emit`): kept in the state for the pass, while anyone listens. */
  heard(state: SimState, type: SimEventType, payload: unknown, stamp: EventStamp): void {
    if (this.count === 0) return;
    scriptsOf(state).events.push({ type, payload: clonePlain(payload) as Json, tick: stamp.tick, seq: stamp.seq });
  }

  /** Tell the scripts what waits (see the file's comment): at most BUS_MOST events, in order. */
  tell(state: SimState): void {
    const pending = state.scripts?.events;
    if (!pending || pending.length === 0) return;
    let thrown: { error: unknown } | null = null;
    let told = 0;
    while (told < pending.length && told < BUS_MOST) {
      const { type, payload, tick, seq } = pending[told++]!;
      const at: EventStamp = { tick, seq };
      const event = payload as never;
      for (const fn of this.typed.get(type as SimEventType) ?? []) {
        try {
          fn(event, at);
        } catch (error) {
          thrown = this.caught(thrown, error, type as SimEventType, at);
        }
      }
      for (const fn of this.any) {
        try {
          fn(type as SimEventType, event, at);
        } catch (error) {
          thrown = this.caught(thrown, error, type as SimEventType, at);
        }
      }
    }
    const passed = pending.splice(0, told);
    if (passed.length > 0) {
      for (const fn of this.batch) {
        try {
          fn(passed);
        } catch (error) {
          const last = passed[passed.length - 1]!;
          thrown = this.caught(thrown, error, last.type as SimEventType, { tick: last.tick, seq: last.seq });
        }
      }
    }
    if (thrown) throw thrown.error;
  }

  private caught(thrown: { error: unknown } | null, error: unknown, type: SimEventType, at: EventStamp): { error: unknown } | null {
    if (!this.onError) return thrown ?? { error };
    this.onError(error, type, at);
    return thrown;
  }
}
