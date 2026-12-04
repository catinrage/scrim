/**
 * A lane of its own for what may be lost (docs/plan D6, M8b): a link whose
 * unreliable lane travels as **datagrams** — UDP — beside the stream that
 * carries its reliable lane (a WebSocket). Its two ends wrap the stream's
 * (`LaneClient`, `LaneServerEnd`) and are a link's ends themselves
 * (net/link.ts): nothing above them knows which lane travelled how, but for
 * what an end says of itself (`datagrams`, `lane()`).
 *
 * **The stream stays** for what must arrive, and for what proves an end. Once
 * the server's hello is through, the client asks for a lane on the stream;
 * the server answers with a **token** — 48 bits of its dice, this
 * connection's alone — and its datagram port. Every datagram then carries the
 * token and a **number** of its own (each end counts what it sends). One
 * that has no such token, or a number seen before or too old, is dropped
 * without an answer. This is no encryption and no signature: it stops a
 * stranger who cannot see the traffic from making up a datagram (a blind
 * spoof is one guess in 2⁴⁸), and nothing more — whoever listens on the path
 * reads the token, and everything else, as on the WebSocket beside it.
 *
 * **The client speaks first** (that opens a home router's mapping): a
 * **probe** every quarter of a second. The server answers each probe once,
 * to where it came from, with no more bytes than the probe had; it never
 * sends anything to an address that has not shown the token. An answer back,
 * and the client says so on the stream: from then on both ends send their
 * unreliable lane as datagrams — the server to wherever the newest valid one
 * came from, so a client whose address changes is followed. An end that has
 * heard nothing for `SILENT` ms says so on the stream, and both lanes travel
 * there again (the client goes on probing, slowly: the lane comes back when
 * the way does). A client whose probes are never answered stays on the
 * stream, and plays.
 *
 * **A datagram** is at most `DATAGRAM_MOST` bytes — what a home network's
 * path carries whole. A message that would not fit goes on the stream, as
 * one more of the unreliable lane that may come late. Its bytes:
 *
 *   1  what it is: a probe, a probe's answer or a message; which way it goes; whether a report follows
 *   6  the token
 *   …  its number (a varint)
 *   …  a report, a few times a second: the highest number this end has taken, and how many (two varints)
 *   …  a message, as the wire packs one by itself (net/wire/); a probe is padded to `PROBE_SIZE`
 *
 * From the numbers and the reports each end knows what share of the other's
 * datagrams never came, and of its own (`lane()`).
 *
 * Pure: no socket, no clock, no dice of its own. Whoever holds the socket
 * hands the datagrams in and takes them out (`DatagramSocket`; `LaneHub` for
 * a server's one socket: net/lane-server.ts), brings the time, and calls
 * `tick` a few times a second (server/udp-host.ts; client/join/). The
 * datagram's bytes are net/datagram.ts's.
 */
import { GOODBYE, type Closing, type Lane, type LaneStats, type LinkEnd } from "./link";
import { CHALLENGE_SIZE, DATAGRAM_MOST, KIND, PROBE_SIZE, readDatagram, readToken48, Seen, TOKEN_MOST, writeDatagram, type Datagram } from "./datagram";
import { pack, unpack } from "./wire";

export { CHALLENGE_SIZE, DATAGRAM_MOST, MAX_JUMP, NUMBER_MOST, PROBE_SIZE, readDatagram, TOKEN_MOST, writeDatagram, type Address, type Datagram } from "./datagram";

/** A lane's times, ms. */
export const LANE = {
  /** A client that has no lane yet probes this often, for `PROBE_FOR`; then every `PROBE_SLOWLY`. */
  PROBE_EVERY: 250,
  PROBE_FOR: 3000,
  PROBE_SLOWLY: 5000,
  /** A client that has sent no datagram for this long sends a probe: the server hears it is there, and answers. */
  KEEP: 500,
  /** An end that has taken no datagram for this long goes back to the stream. */
  SILENT: 2500,
  /** A report goes with a datagram this often. */
  REPORT_EVERY: 250,
  /** What was lost is counted over this long. */
  COUNT_EVERY: 1000,
} as const;

/** The most datagrams an end takes from the other in a second, and at once: three times what a game sends, and its repeats. */
const TAKE = { perSecond: 256, burst: 512 } as const;

/** What an end says to the other on the stream to bring a lane up and down (see the header). */
export interface LaneControl {
  readonly t: "lane";
  /** The client: is there a lane? */
  readonly ask?: true;
  /** The server: there is — this token, that port (0: there is none here). */
  readonly token?: number;
  readonly port?: number;
  /** Either end: it takes the other's datagrams (true: the client's, once a probe was answered), or no longer does. */
  readonly on?: boolean;
  /** The client: path-validation challenge echoed from the server's `Answer`. */
  readonly challenge?: number;
}

const isControl = (m: unknown): m is LaneControl => m !== null && typeof m === "object" && (m as { t?: unknown }).t === "lane";
export const isCount = (v: unknown, most: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most;

/** What carries a client's datagrams (see the header): a UDP socket, or whatever stands for one. */
export interface DatagramSocket {
  /** From now on what is sent goes to the server's datagram port `port` (a socket whose keeper knows the way itself pays it no heed). */
  open(port: number): void;
  /** One datagram on its way (lost, if it cannot go). */
  send(bytes: Uint8Array): void;
  /** Take what arrives: one handler. */
  receive(handler: (bytes: Uint8Array) => void): void;
  /** Nothing more goes or comes (called more than once: once does it). */
  close(): void;
}

const share = (lost: number, of: number): number => (of > 0 ? Math.min(1, Math.max(0, lost / of)) : Number.NaN);

/** What both ends of a lane do alike: the stream below, the datagrams' numbers, what is taken and what is not. */
export abstract class LaneEnd<Out, In> implements LinkEnd<Out, In> {
  /** This connection's token (0: none yet). */
  protected token = 0;
  /** The unreliable lane travels as datagrams now. */
  protected up = false;
  /** When a datagram was last taken, and last sent (ms). */
  protected heardAt = Number.NEGATIVE_INFINITY;
  protected sentAt = Number.NEGATIVE_INFINITY;
  private handler: ((message: In, lane: Lane) => void) | null = null;
  private readonly early: [In, Lane][] = [];
  private numbered = 0;
  private readonly seen = new Seen();
  private reportedAt = Number.NEGATIVE_INFINITY;
  /** What is taken, a second: a bucket that fills at `TAKE.perSecond`. */
  private room: number = TAKE.burst;
  private roomAt = Number.NEGATIVE_INFINITY;
  /** The second being counted: when it began, and the highest number and the count taken as it did; the same of the other end's last report but one. */
  private countedAt = Number.NEGATIVE_INFINITY;
  private thenHighest = 0;
  private thenTaken = 0;
  private toldHighest = -1;
  private toldTaken = 0;
  /** The least datagrams between two of the other end's reports that a share of them is taken over (a second's worth). */
  private static readonly TOLD_OVER = 48;
  private lossIn = Number.NaN;
  private lossOut = Number.NaN;
  protected readonly counts = { sent: 0, taken: 0, bad: 0, again: 0, flood: 0, large: 0 };

  constructor(
    protected readonly inner: LinkEnd<Out | LaneControl, In | LaneControl>,
    protected readonly now: () => number,
    /** It is the server's end: its datagrams go down. */
    private readonly down: boolean,
  ) {}

  /** Take what the stream brings (an end calls this once it is whole: what waited there is handed over at once). */
  protected listen(): void {
    this.inner.receive((message, lane) => {
      // (What an end says of the lane itself is the lane's, and goes no further; on the unreliable lane it is nobody's.)
      if (isControl(message)) {
        if (lane === "reliable") this.control(message);
        return;
      }
      this.hand(message as In, lane);
    });
  }

  get open(): boolean {
    return this.inner.open;
  }

  get datagrams(): boolean {
    return this.up;
  }

  send(message: Out, lane: Lane = "reliable"): void {
    if (lane === "unreliable" && this.up && this.inner.open) {
      const bytes = this.write(KIND.Message, pack(message));
      if (bytes !== null) return this.out(bytes);
      // (Too large for a datagram: by the stream, where it is one more that may come late.)
      this.counts.large++;
    }
    this.inner.send(message, lane);
  }

  receive(handler: (message: In, lane: Lane) => void): void {
    this.handler = handler;
    while (this.early.length > 0 && this.handler === handler) {
      const [message, lane] = this.early.shift()!;
      handler(message, lane);
    }
  }

  onClose(handler: (why: Closing) => void): void {
    this.inner.onClose(handler);
  }

  close(why: Closing = GOODBYE): void {
    this.inner.close(why);
  }

  /** How the lane is doing (net/link.ts `LaneStats`). */
  lane(): LaneStats {
    return { datagrams: this.up, lossIn: this.up ? this.lossIn : Number.NaN, lossOut: this.up ? this.lossOut : Number.NaN, ...this.counts };
  }

  /** A message for whoever holds this end. */
  protected hand(message: In, lane: Lane): void {
    if (this.handler) this.handler(message, lane);
    else this.early.push([message, lane]);
  }

  /** The other end said something of the lane, on the stream. */
  protected abstract control(said: LaneControl): void;
  /** A datagram on its way out. */
  protected abstract out(bytes: Uint8Array): void;

  /** The next datagram of this end's (null: more than one may be), with a report when one is due. */
  protected write(kind: number, payload: Uint8Array | null, size = 0): Uint8Array | null {
    const now = this.now();
    const report = now - this.reportedAt >= LANE.REPORT_EVERY && this.seen.highest > 0 ? ([this.seen.highest, this.counts.taken] as const) : null;
    const bytes = writeDatagram(kind, this.down, this.token, this.numbered + 1, kind === KIND.Message ? report : null, payload, size);
    if (bytes === null) return null;
    this.numbered++;
    this.counts.sent++;
    this.sentAt = now;
    if (report && kind === KIND.Message) this.reportedAt = now;
    return bytes;
  }

  /**
   * A datagram that carries this connection's token: is it one to take — going this end's way, no more than the lane
   * takes a second, its number not seen before and not too old? What it reports of this end's own is kept.
   */
  protected fresh(d: Datagram): boolean {
    if (d.down === this.down) {
      this.counts.bad++;
      return false;
    }
    const now = this.now();
    this.room = Math.min(TAKE.burst, this.room + (Math.max(0, now - this.roomAt) * TAKE.perSecond) / 1000);
    this.roomAt = now;
    if (this.room < 1) {
      this.counts.flood++;
      return false;
    }
    this.room--;
    if (!this.seen.take(d.number)) {
      this.counts.again++;
      return false;
    }
    this.counts.taken++;
    this.heardAt = now;
    // What the other end has taken of this one's: the share lost between two of its reports, a second or so apart.
    if (d.highest >= 0 && d.highest <= this.numbered && d.taken >= this.toldTaken) {
      if (this.toldHighest < 0) {
        this.toldHighest = d.highest;
        this.toldTaken = d.taken;
      } else if (d.highest - this.toldHighest >= LaneEnd.TOLD_OVER) {
        this.lossOut = share(d.highest - this.toldHighest - (d.taken - this.toldTaken), d.highest - this.toldHighest);
        this.toldHighest = d.highest;
        this.toldTaken = d.taken;
      }
    }
    return true;
  }

  /** The message a datagram brings, handed on; one the wire cannot read is dropped. */
  protected message(d: Datagram): void {
    const got = unpack<In>(d.payload, DATAGRAM_MOST);
    if (got.bad !== undefined) {
      this.counts.bad++;
      return;
    }
    this.hand(got.message, "unreliable");
  }

  /** What was lost on the way in, counted once a second. */
  protected count(now: number): void {
    if (now - this.countedAt < LANE.COUNT_EVERY) return;
    const expected = this.seen.highest - this.thenHighest;
    this.lossIn = share(expected - (this.counts.taken - this.thenTaken), expected);
    this.countedAt = now;
    this.thenHighest = this.seen.highest;
    this.thenTaken = this.counts.taken;
  }

  /** The lane no longer carries datagrams (the other end is told on the stream by whoever calls this). */
  protected fallen(): void {
    this.up = false;
    this.lossIn = this.lossOut = Number.NaN;
    this.toldHighest = -1;
  }
}

/** A client's end of a link with a lane (see the header): `inner`, its end of the stream; `socket`, what carries its datagrams; `now`, the time (ms). */
export class LaneClient<Out, In> extends LaneEnd<Out, In> {
  private asked = false;
  /** When the next probe is due, and until when they are frequent. */
  private probeAt = 0;
  private eagerUntil = 0;

  constructor(
    inner: LinkEnd<Out, In>,
    private readonly socket: DatagramSocket,
    now: () => number,
  ) {
    super(inner as LinkEnd<Out | LaneControl, In | LaneControl>, now, false);
    inner.onClose(() => socket.close());
    this.listen();
  }

  protected override hand(message: In, lane: Lane): void {
    // The server's hello is through: both ends are the same build, and the lane may be asked for.
    if (!this.asked && lane === "reliable" && (message as { t?: unknown } | null)?.t === "hello") {
      this.asked = true;
      this.inner.send({ t: "lane", ask: true });
    }
    super.hand(message, lane);
  }

  protected control(said: LaneControl): void {
    if (said.token !== undefined || said.port !== undefined) {
      // The server's offer: once, a token and a port that are ones (a server with no lane says port 0).
      if (this.token !== 0 || !isCount(said.token, TOKEN_MOST) || said.token === 0 || !isCount(said.port, 65535) || said.port === 0) return;
      this.token = said.token;
      this.socket.receive((bytes) => this.datagram(bytes));
      this.socket.open(said.port);
      const now = this.now();
      this.probeAt = now;
      this.eagerUntil = now + LANE.PROBE_FOR;
      return this.tick();
    }
    // The server hears this end no longer: back to the stream, and to probing.
    if (said.on === false && this.up) this.fall(false);
  }

  /** A datagram arrived. */
  private datagram(bytes: Uint8Array): void {
    if (this.token === 0 || !this.open) return;
    const d = readDatagram(bytes);
    if (d === null || d.token !== this.token) {
      this.counts.bad++;
      return;
    }
    if (!this.fresh(d)) return;
    if (d.kind === KIND.Answer) {
      // A probe or migration challenge was answered: echo the challenge on the stream so the server validates this endpoint.
      const challenge = d.payload.length === CHALLENGE_SIZE ? readToken48(d.payload, 0) : 0;
      if (!this.up) {
        this.up = true;
        this.inner.send(challenge > 0 ? { t: "lane", on: true, challenge } : { t: "lane", on: true });
      } else if (challenge > 0) {
        this.inner.send({ t: "lane", on: true, challenge });
      }
    } else if (d.kind === KIND.Message) this.message(d);
  }

  private fall(tell: boolean): void {
    this.fallen();
    if (tell) this.inner.send({ t: "lane", on: false });
    const now = this.now();
    this.probeAt = now + LANE.PROBE_EVERY;
    this.eagerUntil = now + LANE.PROBE_FOR;
  }

  private probe(): void {
    const bytes = this.write(KIND.Probe, null, PROBE_SIZE);
    if (bytes !== null) this.socket.send(bytes);
  }

  protected out(bytes: Uint8Array): void {
    this.socket.send(bytes);
  }

  /** Time has passed (call it a few times a second): a probe when one is due; back to the stream when nothing has come for long. */
  tick(): void {
    if (this.token === 0 || !this.open) return;
    const now = this.now();
    if (this.up) {
      if (now - this.heardAt > LANE.SILENT) this.fall(true);
      else if (now - this.sentAt >= LANE.KEEP) this.probe();
    } else if (now >= this.probeAt) {
      this.probe();
      this.probeAt = now + (now < this.eagerUntil ? LANE.PROBE_EVERY : LANE.PROBE_SLOWLY);
    }
    this.count(now);
  }

  override close(why: Closing = GOODBYE): void {
    this.socket.close();
    super.close(why);
  }
}
