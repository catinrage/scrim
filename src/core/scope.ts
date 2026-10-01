/**
 * A disposal scope: everything an owner with an end must let go of when it
 * ends — a match's event subscriptions, the listeners it put on the window,
 * its timers, what each of its systems holds — taken as it is made and
 * released together, once, the last taken first.
 *
 * The point is that nobody keeps a list by hand. Whatever attaches something
 * hands the way to take it back to the scope there and then: `add` takes a
 * release function, anything with a `dispose`, or a list of either (what a
 * client system's `attach` returns: client/system.ts); `listen` and `timeout`
 * attach and take in one call. A scope that has ended releases at once what
 * it is given afterwards, so a late arrival never outlives it.
 *
 * A release that throws does not stop the others: `dispose` returns what
 * failed, a line each, for its owner to report.
 */

/** Takes back what was attached. */
export type Release = () => void;

/** What a scope takes: a release, something with a `dispose`, a list of either — or nothing. */
export type Releasable = Release | { dispose(): void } | readonly Releasable[] | null | undefined | void;

/** What `listen` listens on: the window, the document, an element, a media query … */
export interface ListenTarget {
  addEventListener(type: string, handler: EventListener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, handler: EventListener, options?: boolean | EventListenerOptions): void;
}

interface Held {
  readonly release: Release;
  /** Whose it is, for the line a failure is reported by ("hud dispose"). */
  readonly label: string;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class Scope {
  private held: Held[] = [];
  private ended = false;

  /** Has it been disposed? */
  get disposed(): boolean {
    return this.ended;
  }

  /** What it still holds (tests: nothing after `dispose`). */
  get size(): number {
    return this.held.length;
  }

  /**
   * Take `what`, to release at the end (`label`: whose it is, for a failure's line). Given to a scope that has
   * already ended, it is released now.
   */
  add(what: Releasable, label = ""): this {
    if (!what) return this;
    if (Array.isArray(what)) {
      for (const one of what as readonly Releasable[]) this.add(one, label);
      return this;
    }
    const release: Release = typeof what === "function" ? what : () => (what as { dispose(): void }).dispose();
    if (this.ended) release();
    else this.held.push({ release, label });
    return this;
  }

  /** Listen on `target` until the end. */
  listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (e: WindowEventMap[K]) => void, options?: boolean | AddEventListenerOptions): this;
  listen<K extends keyof DocumentEventMap>(target: Document, type: K, handler: (e: DocumentEventMap[K]) => void, options?: boolean | AddEventListenerOptions): this;
  listen(target: ListenTarget, type: string, handler: (e: Event) => void, options?: boolean | AddEventListenerOptions): this;
  listen(target: ListenTarget, type: string, handler: (e: never) => void, options?: boolean | AddEventListenerOptions): this {
    if (this.ended) return this;
    const listener = handler as EventListener;
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options), `listener ${type}`);
  }

  /** Call `fn` in `ms` milliseconds, unless the scope ends first. */
  timeout(fn: () => void, ms: number): this {
    if (this.ended) return this;
    let id: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      id = null;
      fn();
    }, ms);
    return this.add(() => {
      if (id !== null) clearTimeout(id);
      id = null;
    }, "timer");
  }

  /**
   * Release everything, the last taken first, and end: each release runs once, whatever the others do. Returns the
   * failures, a line each ("hud dispose: …"); [] when all went. A second call does nothing.
   */
  dispose(): string[] {
    if (this.ended) return [];
    this.ended = true;
    const errors: string[] = [];
    // (What a release adds meanwhile is released at once by `add`: the list only shrinks.)
    for (let h = this.held.pop(); h; h = this.held.pop()) {
      try {
        h.release();
      } catch (err) {
        errors.push(`${h.label ? `${h.label}: ` : ""}${messageOf(err)}`);
      }
    }
    return errors;
  }
}
