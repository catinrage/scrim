/**
 * The sim's event channel (docs/plan M3.7, defect H5): where everything
 * outside the sim — effects, audio, the HUD, a server's send path, a replay's
 * recorder — hears what happened.
 *
 * The sim does not call listeners as it emits. During a tick (or while an
 * action is applied) an event is stamped (`EventStamp`: its tick and its
 * number within it), logged, and heard by the sim's own consumers at once and
 * in a fixed order (sim/sim.ts `emit`: the bots' hearing, then the spawn
 * guard); listeners get it only once the tick — or the action — is over, in
 * the order the events were emitted. So a listener always reads a whole
 * state, never one half-stepped, and nothing it does can change what the
 * tick computes.
 *
 * Each listener is isolated: one that throws does not stop the others, the
 * rest of the events, or the sim. What it threw goes to `onError`; with no
 * `onError` the first error is thrown again once every listener has run
 * (`rethrow`), so a broken listener still fails a test and still stops the
 * page — after the tick is whole, not in the middle of it.
 *
 * A replica (a client's never-stepped sim) hands its listeners the events a
 * server sent through `publish`, stamps and all.
 */
import type { EventStamp, LoggedEvent, SimEventMap, SimEventType } from "./events";

/** What a listener of events of type `K` is called with: the event's fields and its stamp (it may ignore the stamp). */
export type EventHandler<K extends SimEventType> = (event: SimEventMap[K] & EventStamp) => void;

type AnyHandler = (event: LoggedEvent) => void;

/** Stamps for a channel with no sim behind it: tick 0, numbered as they come. */
function counter(): () => EventStamp {
  let seq = 0;
  return () => ({ tick: 0, seq: seq++ });
}

export class EventChannel {
  private readonly handlers = new Map<SimEventType, Set<AnyHandler>>();
  private readonly all = new Set<AnyHandler>();
  /** The first thing a listener threw with no `onError` to take it, until `rethrow`. */
  private thrown: { readonly error: unknown } | null = null;
  /**
   * What a listener threw, and the event it was handling: a host that sets this takes every such error (a server logs
   * it and plays on). Null: the first is thrown again once every listener has run.
   */
  onError: ((error: unknown, event: LoggedEvent) => void) | null = null;

  /**
   * `stamp`: the tick and number an event emitted from outside gets (`emit`) — a sim gives what it would stamp one
   * with now; a channel on its own (a test's stand-in for a sim's) counts them at tick 0.
   */
  constructor(private readonly stamp: () => EventStamp = counter()) {}

  /** Call `handler` for every event of `type` from now on; returns the way to stop. */
  on<K extends SimEventType>(type: K, handler: EventHandler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    // (A listener of one type is called with events of that type alone: `publish` looks it up by the event's.)
    const any = handler as unknown as AnyHandler;
    set.add(any);
    return () => set.delete(any);
  }

  /** Call `handler` for every event of any type (after that type's own listeners): a recorder, a server's send path. */
  onAny(handler: (event: LoggedEvent) => void): () => void {
    this.all.add(handler);
    return () => this.all.delete(handler);
  }

  /** Hand an event to its listeners, each one isolated. The sim does this for its own; a replica for a server's. */
  publish(event: LoggedEvent): void {
    const set = this.handlers.get(event.type);
    if (set) for (const handler of set) this.call(handler, event);
    if (this.all.size > 0) for (const handler of this.all) this.call(handler, event);
  }

  /**
   * An event from outside the sim, to the listeners alone (a test, a shot scenario: an effect shown without the sim
   * having done anything): stamped as the sim would stamp one now. Never logged, and nothing in the sim hears it.
   */
  emit<K extends SimEventType>(type: K, payload: SimEventMap[K]): void {
    const { tick, seq } = this.stamp();
    this.publish({ type, tick, seq, ...payload } as LoggedEvent);
    this.rethrow();
  }

  /** Throw what a listener threw, if one did and no `onError` took it. Called once a delivery is over. */
  rethrow(): void {
    const thrown = this.thrown;
    if (!thrown) return;
    this.thrown = null;
    throw thrown.error;
  }

  clear(): void {
    this.handlers.clear();
    this.all.clear();
  }

  private call(handler: AnyHandler, event: LoggedEvent): void {
    try {
      handler(event);
    } catch (error) {
      if (this.onError) this.onError(error, event);
      else this.thrown ??= { error };
    }
  }
}
