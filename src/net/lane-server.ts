/**
 * A server's half of a lane (net/lane.ts has the lane whole): one socket for all its clients (`LaneHub`), and each
 * client's end (`LaneServerEnd`). A datagram goes to the end whose token it carries, or nowhere; nothing is ever
 * sent to an address that has not shown a token, and to one that has, no more than it sent.
 */
import { ANSWER_MOST, CHALLENGE_SIZE, HEAD, KIND, PROBE_SIZE, readDatagram, TOKEN_MOST, writeToken48, type Address, type Datagram } from "./datagram";
import { isCount, LANE, LaneEnd, type LaneControl } from "./lane";
import type { Lane, LinkEnd } from "./link";
import { CLOSE } from "./ws-link";
import { varSize } from "./wire/bytes";

/** An address as it is compared: IPv4-mapped IPv6 (`::ffff:1.2.3.4`) becomes the IPv4 it holds; lower case, trimmed. */
export const plainAddress = (address: string): string => {
  const a = address.trim().toLowerCase();
  return a.startsWith("::ffff:") && a.slice(7).includes(".") ? a.slice(7) : a;
};

const sameEndpoint = (a: Address, b: Address): boolean => plainAddress(a.address) === plainAddress(b.address) && a.port === b.port;

/** Options for wrapping one client's stream end on a `LaneHub`. */
export interface LaneWrapOptions {
  /** WebSocket peer IP address; when set, datagrams from any other IP are dropped. */
  readonly peerAddress?: string;
  /** Gate `{ t: "lane", ask: true }` and UDP traffic until admitted (`allow()`, or the server's outbound reliable `hello`). */
  readonly gated?: boolean;
}

interface PendingChallenge {
  readonly address: Address;
  readonly challenge: number;
  readonly at: number;
}

/** A server's end of one client's link with a lane: made by its hub (`LaneHub.wrap`). */
export class LaneServerEnd<Out, In> extends LaneEnd<Out, In> {
  /** Where its datagrams go: the validated endpoint (null: none validated yet). */
  address: Address | null = null;
  /** How often that changed (a client that roams). */
  moved = 0;
  private readonly peer: string | null;
  private admitted: boolean;
  private readonly pending: PendingChallenge[] = [];
  private static readonly PENDING_MOST = 4;

  constructor(
    inner: LinkEnd<Out, In>,
    private readonly hub: LaneHub,
    token: number,
    now: () => number,
    options: LaneWrapOptions = {},
  ) {
    super(inner as LinkEnd<Out | LaneControl, In | LaneControl>, now, true);
    this.token = token;
    this.peer = options.peerAddress !== undefined ? plainAddress(options.peerAddress) : null;
    this.admitted = options.gated !== true;
    this.listen();
  }

  /** The token its datagrams carry. */
  get key(): number {
    return this.token;
  }

  /** Whether this client has been admitted and may request/use the UDP lane. */
  get isAdmitted(): boolean {
    return this.admitted;
  }

  /** Admit this client so it may obtain its UDP token and exchange datagrams. */
  allow(): void {
    this.admitted = true;
  }

  /** Is `from` the currently validated UDP endpoint for this client? */
  isValidatedFrom(from: Address): boolean {
    return this.address !== null && sameEndpoint(this.address, from);
  }

  override send(message: Out, lane: Lane = "reliable"): void {
    // Once the server sends its reliable `hello`, the client has passed admission (door.ts).
    if (!this.admitted && lane === "reliable" && (message as { t?: unknown } | null)?.t === "hello") {
      this.admitted = true;
    }
    super.send(message, lane);
  }

  protected control(said: LaneControl): void {
    if (said.ask === true) {
      if (!this.admitted) return;
      return this.inner.send({ t: "lane", token: this.token, port: this.hub.port });
    }
    if (typeof said.on !== "boolean") return;
    if (!said.on) {
      if (this.up) this.fallen();
      return;
    }
    if (!this.admitted || !isCount(said.challenge, TOKEN_MOST) || said.challenge === 0) return;
    const hit = this.pending.find((p) => p.challenge === said.challenge);
    if (!hit) return;
    this.pending.length = 0;
    const at = this.address;
    if (at === null || !sameEndpoint(at, hit.address)) {
      if (at !== null) this.moved++;
      this.address = { address: hit.address.address, port: hit.address.port };
    }
    this.up = true;
    this.heardAt = this.now();
  }

  /** A datagram with this end's token arrived from `from`. */
  datagram(d: Datagram, from: Address, rawSize = d.payload.length + HEAD + varSize(d.number)): void {
    if (!this.open || !this.admitted) return;
    if (this.peer !== null && plainAddress(from.address) !== this.peer) {
      this.counts.bad++;
      return;
    }
    if (d.kind === KIND.Probe && rawSize < PROBE_SIZE) {
      this.counts.bad++;
      return;
    }
    if (d.kind === KIND.Message && this.address === null) {
      this.counts.bad++;
      return;
    }
    if (!this.fresh(d)) return;
    const matched = this.isValidatedFrom(from);
    if (d.kind === KIND.Probe) {
      if (matched && this.up) {
        const answer = this.write(KIND.Answer, null);
        if (answer !== null && answer.length <= ANSWER_MOST && answer.length <= rawSize) this.hub.send(answer, from);
      } else {
        this.issueChallenge(from, rawSize, false);
      }
    } else if (d.kind === KIND.Message) {
      if (!matched) this.issueChallenge(from, rawSize, true);
      this.message(d);
    }
  }

  /** Send a 48-bit path-validation challenge (strictly <= 1x amplification) before adopting `from` as `this.address`. */
  private issueChallenge(from: Address, rawSize: number, throttle: boolean): void {
    const now = this.now();
    if (throttle) {
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const p = this.pending[i]!;
        if (sameEndpoint(p.address, from)) {
          if (now - p.at < LANE.PROBE_EVERY) return;
          break;
        }
      }
    }
    const code = this.hub.challenge(this.token);
    const payload = new Uint8Array(CHALLENGE_SIZE);
    writeToken48(payload, 0, code);
    const answer = this.write(KIND.Answer, payload);
    if (answer === null || answer.length > ANSWER_MOST || answer.length > rawSize) return;
    this.pending.push({ address: { address: from.address, port: from.port }, challenge: code, at: now });
    while (this.pending.length > LaneServerEnd.PENDING_MOST) this.pending.shift();
    this.hub.send(answer, from);
  }

  protected override fallen(): void {
    super.fallen();
    this.pending.length = 0;
  }

  protected out(bytes: Uint8Array): void {
    if (this.address !== null) this.hub.send(bytes, this.address);
  }

  /** Time has passed: nothing taken for long, and both lanes travel on the stream again — the client is told. */
  tick(): void {
    const now = this.now();
    if (this.up && now - this.heardAt > LANE.SILENT) {
      this.fallen();
      if (this.open) this.inner.send({ t: "lane", on: false });
    }
    this.count(now);
  }
}

/** What a hub is made with. */
export interface LaneHubOptions {
  /** The port its socket listens on: what a client is told (0: there is no lane here). */
  readonly port: number;
  /** The time, ms. */
  readonly now: () => number;
  /** A token nobody could foresee: a whole number from 1 to `TOKEN_MOST`, from dice fit for secrets. */
  readonly token: () => number;
  /** One datagram on its way out of the socket. */
  readonly send: (bytes: Uint8Array, to: Address) => void;
  /** Taking a client's datagram threw `error`: its link is closed, and the server goes on (as a stream's message that throws: server/ws-host.ts). */
  readonly fault?: (error: unknown) => void;
}

/** The most datagrams taken from one address in a second (many players may sit behind one), and the most addresses counted at once. */
const ADDRESS = { perSecond: 4096, most: 4096 } as const;

/**
 * A server's lanes (see the header): one socket for all its clients. Each client's stream end is wrapped as it opens
 * (`wrap`), and every datagram the socket takes is handed in (`datagram`): it goes to the end whose token it
 * carries, or nowhere.
 */
export class LaneHub {
  readonly port: number;
  private readonly ends = new Map<number, LaneServerEnd<unknown, unknown>>();
  /** Datagrams taken from each address in the second being counted. */
  private readonly from = new Map<string, number>();
  private fromAt = Number.NEGATIVE_INFINITY;
  /** Datagrams handed in; those that were nobody's (no datagram, no such token); those of an address that sent too many. */
  readonly counts = { taken: 0, strangers: 0, flood: 0 };

  constructor(private readonly o: LaneHubOptions) {
    this.port = o.port;
  }

  /** A client's link opened: its end with a lane, to hand on in the stream end's place. Its token is its own until the link closes. */
  wrap<Out, In>(inner: LinkEnd<Out, In>, options?: string | LaneWrapOptions): LaneServerEnd<Out, In> {
    let token = 0;
    for (let tries = 0; tries < 8 && (token === 0 || this.ends.has(token)); tries++) {
      const drawn = this.o.token();
      token = isCount(drawn, TOKEN_MOST) ? drawn : 0;
    }
    if (token === 0 || this.ends.has(token)) throw new Error("LaneHub: no token to be had (the dice it was given do not roll)");
    const opts: LaneWrapOptions = typeof options === "string" ? { peerAddress: options } : (options ?? {});
    const end = new LaneServerEnd<Out, In>(inner, this, token, this.o.now, opts);
    this.ends.set(token, end as LaneServerEnd<unknown, unknown>);
    inner.onClose(() => this.ends.delete(token));
    return end;
  }

  /** Draw a 48-bit path-validation challenge distinct from `exclude`. */
  challenge(exclude: number): number {
    let code = 0;
    for (let tries = 0; tries < 8 && (code === 0 || code === exclude); tries++) {
      const drawn = this.o.token();
      code = isCount(drawn, TOKEN_MOST) ? drawn : 0;
    }
    return code === 0 || code === exclude ? (exclude === 1 ? 2 : 1) : code;
  }

  /** How many clients have a lane's end here. */
  get size(): number {
    return this.ends.size;
  }

  /** A datagram arrived at the socket, from `from`. Whatever it is, nothing is thrown, and nothing is answered to a stranger. */
  datagram(bytes: Uint8Array, from: Address): void {
    this.counts.taken++;
    const now = this.o.now();
    if (now - this.fromAt >= 1000) {
      this.from.clear();
      this.fromAt = now;
    }
    const addr = plainAddress(from.address);
    const had = this.from.get(addr);
    if (had === undefined && this.from.size >= ADDRESS.most) {
      this.counts.flood++;
      return;
    }
    const sent = (had ?? 0) + 1;
    this.from.set(addr, sent);
    if (sent > ADDRESS.perSecond) {
      this.counts.flood++;
      return;
    }
    const d = readDatagram(bytes);
    const end = d === null ? undefined : this.ends.get(d.token);
    if (d === null || end === undefined || !end.isAdmitted) {
      this.counts.strangers++;
      return;
    }
    try {
      end.datagram(d, from, bytes.length);
    } catch (error) {
      // Only a validated endpoint's fault closes its link; an unvalidated/migrating datagram is dropped.
      if (end.isValidatedFrom(from)) {
        end.close({ code: CLOSE.Malformed, reason: "The server could not take that message" });
      }
      this.o.fault?.(error);
    }
  }

  send(bytes: Uint8Array, to: Address): void {
    this.o.send(bytes, to);
  }

  /** Time has passed (call it a few times a second). */
  tick(): void {
    for (const end of this.ends.values()) end.tick();
  }
}
