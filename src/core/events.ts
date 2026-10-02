/**
 * A strongly-typed event bus. The sim's is one (`Sim.events`: sim/sim.ts,
 * docs/plan M3.7), and what it promises is here:
 *
 * - A listener is called with the event's fields exactly as they were
 *   emitted and, second, the event's stamp — the tick it happened in and its
 *   number within that tick — which it may ignore: `(e) => …` and
 *   `(e, at) => … at.tick …` both subscribe.
 * - Each listener is isolated: one that throws does not stop the others, nor
 *   whoever emitted. What it threw goes to `onError`; with no `onError` the
 *   first error is thrown again once every listener has run (`rethrow`), so a
 *   broken listener still fails a test and still stops the page.
 *
 * The sim never calls listeners while a tick runs: it stamps and keeps its
 * events, and publishes them once the tick is whole (sim/sim.ts `deliver`).
 * A replica (a client's never-stepped sim) emits a server's events with the
 * stamps the server gave them.
 */

/** When an event happened: its tick, and its number among the events of that tick (from 0, in emission order). */
export interface EventStamp {
  readonly tick: number;
  readonly seq: number;
}

type Handler<T> = (payload: T, stamp: EventStamp) => void;

/** A listener of every event: its type, its fields, its stamp. */
export type AnyHandler<Events extends object> = <K extends keyof Events>(type: K, payload: Events[K], stamp: EventStamp) => void;

/** Stamps for an emitter nobody gives any: tick 0, numbered as they come. */
function counter(): () => EventStamp {
  let seq = 0;
  return () => ({ tick: 0, seq: seq++ });
}

export class Emitter<Events extends object> {
  private handlers = new Map<keyof Events, Set<Handler<never>>>();
  private all = new Set<AnyHandler<Events>>();
  /** The first thing a listener threw with no `onError` to take it, until `rethrow`. */
  private thrown: { readonly error: unknown } | null = null;
  /** How many hold the listeners deaf (`mute`). */
  private muted = 0;
  /**
   * What a listener threw, and the event it was handling: a host that sets this takes every such error (a server logs
   * it and plays on). Null: the first is thrown again once every listener has run.
   */
  onError: ((error: unknown, type: keyof Events, payload: Events[keyof Events], stamp: EventStamp) => void) | null = null;

  /** `stamp`: what an event emitted without a stamp gets (a sim's: the stamp it would give one now). */
  constructor(private readonly stamp: () => EventStamp = counter()) {}

  /** Call `handler` for every event of `type` from now on; returns the way to stop. */
  on<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  /** Call `handler` for every event of any type (after that type's own listeners): a recorder, a server's send path. */
  onAny(handler: AnyHandler<Events>): () => void {
    this.all.add(handler);
    return () => this.all.delete(handler);
  }

  /**
   * Call the listeners of `type`, each one isolated; then throw what one threw, if `onError` did not take it. `stamp`:
   * the event's own (a replica's, off the wire); absent, the emitter's.
   */
  emit<K extends keyof Events>(type: K, payload: Events[K], stamp: EventStamp = this.stamp()): void {
    this.publish(type, payload, stamp);
    this.rethrow();
  }

  /**
   * Hand nothing to any listener until the way back this returns is called: what is emitted meanwhile is told to
   * nobody (a replay run through steps nobody is shown: client/replay-driver.ts `seek`).
   */
  mute(): () => void {
    this.muted++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.muted--;
    };
  }

  /** As `emit`, keeping what a listener threw for `rethrow`: whoever publishes several events throws once they all went out. */
  publish<K extends keyof Events>(type: K, payload: Events[K], stamp: EventStamp): void {
    if (this.muted > 0) return;
    const set = this.handlers.get(type);
    if (set) {
      for (const handler of set) {
        try {
          (handler as Handler<Events[K]>)(payload, stamp);
        } catch (error) {
          this.caught(error, type, payload, stamp);
        }
      }
    }
    if (this.all.size === 0) return;
    for (const handler of this.all) {
      try {
        handler(type, payload, stamp);
      } catch (error) {
        this.caught(error, type, payload, stamp);
      }
    }
  }

  /** Throw what a listener threw, if one did and no `onError` took it. */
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

  private caught<K extends keyof Events>(error: unknown, type: K, payload: Events[K], stamp: EventStamp): void {
    if (!this.onError) {
      this.thrown ??= { error };
      return;
    }
    // What takes the errors may break too: that is kept like a listener's own, and the rest still hear the event.
    try {
      this.onError(error, type, payload, stamp);
    } catch (broken) {
      this.thrown ??= { error: broken };
    }
  }

  /** How many handlers are subscribed, over every type and to every event (tests: none once a match has ended). */
  get listeners(): number {
    let n = this.all.size;
    for (const set of this.handlers.values()) n += set.size;
    return n;
  }
}
