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
 *   does to it), a structured clone (a worker's port) or the wire (net/wire:
 *   packed to bytes and unpacked, what a binary socket does to it) — the
 *   proof that the messages are plain data, and that neither end leans on
 *   sharing objects with the other;
 * - `deferred`: what is sent waits for `flush()`, as a socket's messages wait
 *   for a later turn of the event loop — neither end may count on an answer
 *   inside its own call;
 * - `lose`: messages of the unreliable lane that never arrive;
 * - `up`, `down`: a link that takes time (net/conditions.ts: latency, jitter
 *   and loss, each way its own). It has a clock of its own, which whoever
 *   holds the link moves on (`advance`): a message is handed over once its
 *   time has come, in the order of arrival — on a stream nothing overtakes
 *   and a lost message stalls what follows; as datagrams the unreliable
 *   lane's may overtake, come twice, and its lost ones are gone (`lanes`);
 * - `datagrams`: both ends say their unreliable lane is one of its own
 *   (net/link.ts): a match's server then sends its states by it, each made
 *   against what its client holds (net/protocol.ts) — the whole of M8b's
 *   lane, played in one process.
 */
import { RESEND_AFTER, Way, type LaneModel, type LinkConditions } from "./conditions";
import { GOODBYE, type Closing, type Lane, type Link, type LinkEnd } from "./link";
import { newSession, pack, unpack, type Session } from "./wire";

/** Which end a message is on its way to. */
export type Toward = "client" | "server";

/** What a loopback's messages go through on their way (`LoopbackOptions.copy`). */
export type LoopbackCopy = "none" | "json" | "clone" | "wire";

let usual: LoopbackCopy = "none";

/**
 * Tests: what the messages of a loopback made with no `copy` of its own go through from now on — "wire", and every
 * test that plays through a loopback plays "as on a wire" (tests/as-on-a-wire.ts). The game never calls it: single
 * player hands its objects over as they are. Returns what it was.
 */
export function loopbackCopy(copy: LoopbackCopy): LoopbackCopy {
  const was = usual;
  usual = copy;
  return was;
}

export interface LoopbackOptions {
  /** What a message goes through on its way: nothing (the default), a JSON round trip, a structured clone, the wire's bytes. */
  readonly copy?: LoopbackCopy;
  /** Hold what is sent until `flush()`; default: delivered before `send` returns. */
  readonly deferred?: boolean;
  /** Is this message of the unreliable lane lost on its way? (A reliable one is never asked about.) */
  readonly lose?: (message: unknown, toward: Toward) => boolean;
  /**
   * The way to the server and the way to the client take time (see the header): with either given, nothing is handed
   * over inside `send` — a message waits for `advance` to bring its time (or for `flush`, which hands over all that
   * waits at once: a hello).
   */
  readonly up?: LinkConditions;
  readonly down?: LinkConditions;
  /** What carries the two lanes of a link that takes time: one stream (the default: a WebSocket), or datagrams beside a stream. */
  readonly lanes?: LaneModel;
  /** How late a stream's lost message is, ms (default: both ways' latency and RESEND_AFTER). */
  readonly resend?: number;
  /** The seed of the link's dice (its jitter and its losses): the same link, the same delays. */
  readonly seed?: number;
  /** The ends say their unreliable lane is one of its own (`LinkEnd.datagrams`); default: they say nothing, and a server sends its states on the reliable lane. */
  readonly datagrams?: boolean;
}

/** What went over a loopback: messages each way, and their size as JSON text or as the wire's bytes when they went through either. */
export interface LoopbackStats {
  up: number;
  down: number;
  /** Characters of JSON sent each way (`copy: "json"` only; 0 otherwise). */
  upChars: number;
  downChars: number;
  /** Bytes sent each way (`copy: "wire"` only; 0 otherwise). */
  upBytes: number;
  downBytes: number;
  /** Unreliable messages lost (`lose`; a link that takes time: its datagrams' losses). */
  lost: number;
  /** Messages a stream lost and sent again: each came late, and held up what followed (a link that takes time). */
  resent: number;
}

export interface Loopback<Up, Down> extends Link<Up, Down> {
  readonly stats: LoopbackStats;
  /** Messages held for `flush` (`deferred`). */
  readonly waiting: number;
  /** Hand over what is held (`deferred`), in the order it was sent — what is sent meanwhile too. Returns how many went. */
  flush(): number;
  /** The link's own clock, ms (a link that takes time): the sum of every `advance`. */
  readonly now: number;
  /**
   * `ms` pass on a link that takes time: every message whose time has come by then is handed over, in the order of
   * arrival. Returns how many went. (On any other link: nothing to do.)
   */
  advance(ms: number): number;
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

  get datagrams(): boolean {
    return this.hub.datagrams;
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

/** A message on its way over a link that takes time: when it arrives, and its place among those sent (ties go in that order). */
interface Parcel {
  readonly due: number;
  readonly order: number;
  readonly to: End;
  readonly message: unknown;
  readonly lane: Lane;
}

class Hub {
  open = true;
  /** Why it closed, once it has. */
  why: Closing = GOODBYE;
  readonly stats: LoopbackStats = { up: 0, down: 0, upChars: 0, downChars: 0, upBytes: 0, downBytes: 0, lost: 0, resent: 0 };
  private readonly copy: LoopbackCopy;
  /** As on a wire: what each way's states stand to, as its sender packs them and as its receiver reads them (net/wire/messages.ts). */
  private readonly packed: Record<Toward, Session> = { client: newSession(), server: newSession() };
  private readonly read: Record<Toward, Session> = { client: newSession(), server: newSession() };
  readonly client = new End(this, "client");
  readonly server = new End(this, "server");
  /** What waits for `flush` (`deferred`): the end it goes to, the message, its lane. */
  private readonly held: [End, unknown, Lane][] = [];
  /** A link that takes time: each way's conditions, what is on its way, and the link's clock (ms). */
  private readonly ways: { readonly up: Way; readonly down: Way } | null = null;
  private readonly flying: Parcel[] = [];
  private sent = 0;
  now = 0;
  readonly datagrams: boolean;

  constructor(private readonly options: LoopbackOptions) {
    this.datagrams = options.datagrams === true;
    this.client.peer = this.server;
    this.server.peer = this.client;
    this.copy = options.copy ?? usual;
    const { up, down } = options;
    if (up || down) {
      const model = options.lanes ?? "stream";
      const resend = options.resend ?? (up?.latency ?? 0) + (down?.latency ?? 0) + RESEND_AFTER;
      const seed = options.seed ?? 0x51c0ffee;
      this.ways = { up: new Way(up ?? {}, model, resend, seed, this.stats), down: new Way(down ?? {}, model, resend, seed ^ 0x9e3779b9, this.stats) };
    }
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
    const copy = this.copy;
    if (copy === "json") {
      const text = JSON.stringify(message);
      if (up) this.stats.upChars += text.length;
      else this.stats.downChars += text.length;
      sent = JSON.parse(text) as unknown;
    } else if (copy === "clone") sent = structuredClone(message);
    else if (copy === "wire") {
      // (The reliable lane alone has an order to stand in: what may be lost stands by itself.)
      const ordered = lane === "reliable";
      const bytes = pack(message, ordered ? this.packed[to.side] : null);
      if (up) this.stats.upBytes += bytes.length;
      else this.stats.downBytes += bytes.length;
      const got = unpack(bytes, undefined, ordered ? this.read[to.side] : null);
      if (got.bad !== undefined) throw new Error(`A loopback's own message did not survive the wire: ${got.bad}`);
      sent = got.message;
    }
    if (up) this.stats.up++;
    else this.stats.down++;
    if (this.ways) this.fly(up ? this.ways.up : this.ways.down, to, sent, lane);
    else if (o.deferred) this.held.push([to, sent, lane]);
    else to.take(sent, lane);
  }

  /** A message sets out on a way that takes time. */
  private fly(way: Way, to: End, message: unknown, lane: Lane): void {
    const due = way.schedule(this.now, lane);
    if (due === null) return;
    this.flying.push({ due, order: this.sent++, to, message, lane });
    // (A datagram may come twice.)
    const twice = lane === "unreliable" && way.duplicate > 0 ? way.again(due) : null;
    if (twice !== null) this.flying.push({ due: twice, order: this.sent++, to, message, lane });
  }

  get waiting(): number {
    return this.held.length + this.flying.length;
  }

  flush(): number {
    let n = 0;
    while (this.held.length > 0 && this.open) {
      const [to, message, lane] = this.held.shift()!;
      to.take(message, lane);
      n++;
    }
    return n + this.land(Number.POSITIVE_INFINITY);
  }

  advance(ms: number): number {
    if (!this.ways || !this.open) return 0;
    this.now += Math.max(0, ms);
    return this.land(this.now);
  }

  /** Hand over every message on its way that is due by `until`, the earliest first — what is sent meanwhile too, if it is due as well. */
  private land(until: number): number {
    const flying = this.flying;
    let n = 0;
    while (this.open) {
      let first = -1;
      for (let i = 0; i < flying.length; i++) {
        const p = flying[i]!;
        if (p.due > until) continue;
        const best = first < 0 ? null : flying[first]!;
        if (!best || p.due < best.due || (p.due === best.due && p.order < best.order)) first = i;
      }
      if (first < 0) break;
      const [parcel] = flying.splice(first, 1);
      parcel!.to.take(parcel!.message, parcel!.lane);
      n++;
    }
    return n;
  }

  close(why: Closing): void {
    if (!this.open) return;
    this.open = false;
    this.why = why;
    this.held.length = 0;
    this.flying.length = 0;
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
    get now() {
      return hub.now;
    },
    advance: (ms) => hub.advance(ms),
  };
}
