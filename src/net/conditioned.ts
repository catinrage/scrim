/**
 * A link's end made to take time, on a real transport (docs/plan M8.9: the network conditioner beside a socket). The
 * loopback has this built in, for a clock that is moved by hand (net/loopback.ts); this is the same for a link whose
 * other end is elsewhere — a WebSocket to a server — so that a bad link can be felt, and looked at, against a real
 * server: `?join=…&ping=…` (client/join/join.ts).
 *
 * What the end sends waits its way's time before it goes (`out`), and what it is sent waits before it is handed over
 * (`in`): latency, jitter and loss each way, as net/conditions.ts has them — on a stream nothing overtakes and a
 * lost message is sent again and holds up what follows; as datagrams the unreliable lane's lost ones are gone. A
 * close by the other end is heard after what it sent before it, as a socket's is; the end's own close is at once,
 * and what waited to go is dropped.
 *
 * No clock and no timer of its own: whoever makes it hands both in (a page: the machine's; a test: its own).
 */
import { RESEND_AFTER, Way, type LaneModel, type LinkConditions } from "./conditions";
import { GOODBYE, type Closing, type Lane, type LaneStats, type LinkEnd } from "./link";

/** What the end's two ways do, and what carries its lanes. */
export interface EndConditions {
  /** What it sends, on its way out; and what it is sent, on its way in. Absent: that way takes no time. */
  readonly out?: LinkConditions;
  readonly in?: LinkConditions;
  /** What carries the two lanes: one stream (the default: a WebSocket), or datagrams beside a stream. */
  readonly lanes?: LaneModel;
  /** How late a stream's lost message is, ms (default: both ways' latency and RESEND_AFTER). */
  readonly resend?: number;
  /** The seed of its dice (its jitter and its losses). */
  readonly seed?: number;
}

/** The clock and the timer it runs on. */
export interface ConditionerEnv {
  /** The time, ms. */
  now(): number;
  /** Call `fn` in `ms`; returns the way to call it off. */
  later(fn: () => void, ms: number): () => void;
}

interface Waiting {
  readonly at: number;
  readonly run: () => void;
}

/** What waits for its time on one way, the soonest first, and the one timer that brings it. */
class Line {
  private readonly items: Waiting[] = [];
  private off: (() => void) | null = null;
  private armedFor = Number.POSITIVE_INFINITY;

  constructor(private readonly env: ConditionerEnv) {}

  /** `run` at `at` (ms): after whatever is due before it, and after what was put in for the same instant. */
  put(at: number, run: () => void): void {
    let i = this.items.length;
    while (i > 0 && this.items[i - 1]!.at > at) i--;
    this.items.splice(i, 0, { at, run });
    this.arm();
  }

  /** Nothing of it happens any more. */
  clear(): void {
    this.items.length = 0;
    this.off?.();
    this.off = null;
    this.armedFor = Number.POSITIVE_INFINITY;
  }

  private arm(): void {
    const head = this.items[0];
    if (!head || head.at >= this.armedFor) return;
    this.off?.();
    this.armedFor = head.at;
    this.off = this.env.later(() => this.fire(), Math.max(0, head.at - this.env.now()));
  }

  private fire(): void {
    this.off = null;
    this.armedFor = Number.POSITIVE_INFINITY;
    // (What is due by now, in order: one of them may put more in, or clear the line.)
    for (let head = this.items[0]; head && head.at <= this.env.now(); head = this.items[0]) {
      this.items.shift();
      head.run();
    }
    this.arm();
  }
}

class Conditioned<Out, In> implements LinkEnd<Out, In> {
  private readonly out: Way;
  private readonly in: Way;
  private readonly going: Line;
  private readonly coming: Line;
  private handler: ((message: In, lane: Lane) => void) | null = null;
  /** What came, and whose time has come, before anybody listened. */
  private readonly early: [In, Lane][] = [];
  private readonly closers: ((why: Closing) => void)[] = [];
  /** Why it closed, once this end has heard it (or closed it itself); null: it is open. */
  private why: Closing | null = null;

  constructor(
    private readonly end: LinkEnd<Out, In>,
    o: EndConditions,
    private readonly env: ConditionerEnv,
  ) {
    const model = o.lanes ?? "stream";
    const resend = o.resend ?? (o.out?.latency ?? 0) + (o.in?.latency ?? 0) + RESEND_AFTER;
    const seed = o.seed ?? 1;
    const counts = { lost: 0, resent: 0 };
    this.out = new Way(o.out ?? {}, model, resend, seed, counts);
    this.in = new Way(o.in ?? {}, model, resend, seed + 1, counts);
    this.going = new Line(env);
    this.coming = new Line(env);
    end.receive((message, lane) => {
      const at = this.in.schedule(env.now(), lane);
      if (at !== null) this.coming.put(at, () => this.hand(message, lane));
    });
    end.onClose((why) => {
      // Its own close is at once; the other end's is heard after what it sent before it.
      if (this.why) return;
      this.going.clear();
      this.coming.put(this.in.schedule(env.now(), "reliable") ?? env.now(), () => this.closed(why));
    });
  }

  get open(): boolean {
    return this.why === null;
  }

  /** Did the transport under it ever connect (a socket's: net/ws-link.ts)? Undefined where it does not say. */
  get connected(): boolean | undefined {
    return (this.end as { readonly connected?: boolean }).connected;
  }

  /** What the end under it says of its unreliable lane (net/link.ts): this one only makes its messages wait. */
  get datagrams(): boolean {
    return this.end.datagrams === true;
  }

  lane(): LaneStats | undefined {
    return this.end.lane?.();
  }

  send(message: Out, lane: Lane = "reliable"): void {
    if (this.why) return;
    const at = this.out.schedule(this.env.now(), lane);
    if (at !== null) this.going.put(at, () => this.end.send(message, lane));
  }

  receive(handler: (message: In, lane: Lane) => void): void {
    this.handler = handler;
    while (this.early.length > 0 && this.handler === handler) {
      const [message, lane] = this.early.shift()!;
      handler(message, lane);
    }
  }

  onClose(handler: (why: Closing) => void): void {
    if (this.why) handler(this.why);
    else this.closers.push(handler);
  }

  close(why: Closing = GOODBYE): void {
    if (this.why) return;
    this.closed(why);
    this.end.close(why);
  }

  private hand(message: In, lane: Lane): void {
    if (this.why) return;
    if (this.handler) this.handler(message, lane);
    else this.early.push([message, lane]);
  }

  private closed(why: Closing): void {
    if (this.why) return;
    this.why = why;
    this.going.clear();
    this.coming.clear();
    for (const closer of this.closers.splice(0)) closer(why);
  }
}

/**
 * `end`, made to take time (see the header) on `env`'s clock and timers. With nothing asked of either way it is
 * `end` itself.
 */
export function conditionedEnd<Out, In>(end: LinkEnd<Out, In>, o: EndConditions, env?: ConditionerEnv): LinkEnd<Out, In> {
  if (!o.out && !o.in) return end;
  if (!env) throw new Error("conditionedEnd: a link that takes time needs a clock and a timer handed in");
  return new Conditioned(end, o, env);
}
