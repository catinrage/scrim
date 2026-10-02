/**
 * The loopback link (docs/plan D2): a server and its client in one process,
 * the first transport behind net/link.ts. Single player is an in-process
 * listen server over one of these.
 *
 * By default a message is handed to the other end before `send` returns, as
 * the very object that was sent: nothing is copied and nothing waits, so a
 * state reaches the client in the frame the server made it. The options make
 * it behave like the transports that will take its place:
 *
 * - `copy`: every message goes through a JSON round trip (what a text socket
 *   does to it) or a structured clone (a worker's port) — the proof that the
 *   messages are plain data, and that neither end leans on sharing objects
 *   with the other;
 * - `deferred`: what is sent waits for `flush()`, as a socket's messages wait
 *   for a later turn of the event loop — neither end may count on an answer
 *   inside its own call;
 * - `lose`: messages of the unreliable lane that never arrive.
 */
import { GOODBYE, type Closing, type Lane, type Link, type LinkEnd } from "./link";

/** Which end a message is on its way to. */
export type Toward = "client" | "server";

export interface LoopbackOptions {
  /** What a message goes through on its way: nothing (the default), a JSON round trip, a structured clone. */
  readonly copy?: "none" | "json" | "clone";
  /** Hold what is sent until `flush()`; default: delivered before `send` returns. */
  readonly deferred?: boolean;
  /** Is this message of the unreliable lane lost on its way? (A reliable one is never asked about.) */
  readonly lose?: (message: unknown, toward: Toward) => boolean;
}

/** What went over a loopback: messages each way, and their size as JSON text when they went through it. */
export interface LoopbackStats {
  up: number;
  down: number;
  /** Characters of JSON sent each way (`copy: "json"` only; 0 otherwise). */
  upChars: number;
  downChars: number;
  /** Unreliable messages lost (`lose`). */
  lost: number;
}

export interface Loopback<Up, Down> extends Link<Up, Down> {
  readonly stats: LoopbackStats;
  /** Messages held for `flush` (`deferred`). */
  readonly waiting: number;
  /** Hand over what is held (`deferred`), in the order it was sent — what is sent meanwhile too. Returns how many went. */
  flush(): number;
}

type Handler = (message: unknown, lane: Lane) => void;

class End implements LinkEnd<unknown, unknown> {
  peer!: End;
  private handler: Handler | null = null;
  /** What arrived before a handler was set. */
  private readonly early: [unknown, Lane][] = [];
  private readonly closers: ((why: Closing) => void)[] = [];

  constructor(
    private readonly hub: Hub,
    /** Which end this is. */
    readonly side: Toward,
  ) {}

  get open(): boolean {
    return this.hub.open;
  }

  send(message: unknown, lane: Lane = "reliable"): void {
    this.hub.carry(this.peer, message, lane);
  }

  receive(handler: Handler): void {
    this.handler = handler;
    while (this.early.length > 0 && this.handler === handler) {
      const [message, lane] = this.early.shift()!;
      handler(message, lane);
    }
  }

  onClose(handler: (why: Closing) => void): void {
    if (this.hub.open) this.closers.push(handler);
    else handler(this.hub.why);
  }

  close(why: Closing = GOODBYE): void {
    this.hub.close(why);
  }

  /** A message has arrived for this end. */
  take(message: unknown, lane: Lane): void {
    if (this.handler) this.handler(message, lane);
    else this.early.push([message, lane]);
  }

  /** The link closed: tell whoever asked, and let go of everything held. */
  closed(why: Closing): void {
    this.handler = null;
    this.early.length = 0;
    for (const closer of this.closers.splice(0)) closer(why);
  }
}

class Hub {
  open = true;
  /** Why it closed, once it has. */
  why: Closing = GOODBYE;
  readonly stats: LoopbackStats = { up: 0, down: 0, upChars: 0, downChars: 0, lost: 0 };
  readonly client = new End(this, "client");
  readonly server = new End(this, "server");
  /** What waits for `flush` (`deferred`): the end it goes to, the message, its lane. */
  private readonly held: [End, unknown, Lane][] = [];

  constructor(private readonly options: LoopbackOptions) {
    this.client.peer = this.server;
    this.server.peer = this.client;
  }

  carry(to: End, message: unknown, lane: Lane): void {
    if (!this.open) return;
    const o = this.options;
    const up = to.side === "server";
    if (lane === "unreliable" && o.lose?.(message, to.side)) {
      this.stats.lost++;
      return;
    }
    let sent = message;
    if (o.copy === "json") {
      const text = JSON.stringify(message);
      if (up) this.stats.upChars += text.length;
      else this.stats.downChars += text.length;
      sent = JSON.parse(text) as unknown;
    } else if (o.copy === "clone") sent = structuredClone(message);
    if (up) this.stats.up++;
    else this.stats.down++;
    if (o.deferred) this.held.push([to, sent, lane]);
    else to.take(sent, lane);
  }

  get waiting(): number {
    return this.held.length;
  }

  flush(): number {
    let n = 0;
    while (this.held.length > 0 && this.open) {
      const [to, message, lane] = this.held.shift()!;
      to.take(message, lane);
      n++;
    }
    return n;
  }

  close(why: Closing): void {
    if (!this.open) return;
    this.open = false;
    this.why = why;
    this.held.length = 0;
    this.client.closed(why);
    this.server.closed(why);
  }
}

/** A link whose two ends are in this process (see the header). */
export function loopback<Up, Down>(options: LoopbackOptions = {}): Loopback<Up, Down> {
  const hub = new Hub(options);
  return {
    client: hub.client as unknown as LinkEnd<Up, Down>,
    server: hub.server as unknown as LinkEnd<Down, Up>,
    stats: hub.stats,
    get waiting() {
      return hub.waiting;
    },
    flush: () => hub.flush(),
  };
}
