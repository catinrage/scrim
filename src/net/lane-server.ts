/**
 * A server's half of a lane (net/lane.ts has the lane whole): one socket for all its clients (`LaneHub`), and each
 * client's end (`LaneServerEnd`). A datagram goes to the end whose token it carries, or nowhere; nothing is ever
 * sent to an address that has not shown a token, and to one that has, no more than it sent.
 */
import { ANSWER_MOST, HEAD, KIND, PROBE_SIZE, readDatagram, TOKEN_MOST, type Address, type Datagram } from "./datagram";
import { isCount, LANE, LaneEnd, type LaneControl } from "./lane";
import type { LinkEnd } from "./link";
import { CLOSE } from "./ws-link";
import { varSize } from "./wire/bytes";

/** A server's end of one client's link with a lane: made by its hub (`LaneHub.wrap`). */
export class LaneServerEnd<Out, In> extends LaneEnd<Out, In> {
  /** Where its datagrams go: where the newest one it took came from (null: none has come). */
  address: Address | null = null;
  /** How often that changed (a client that roams). */
  moved = 0;
  /** The client said it takes this end's datagrams. */
  private wanted = false;
  private newest = 0;

  constructor(
    inner: LinkEnd<Out, In>,
    private readonly hub: LaneHub,
    token: number,
    now: () => number,
  ) {
    super(inner as LinkEnd<Out | LaneControl, In | LaneControl>, now, true);
    this.token = token;
    this.listen();
  }

  /** The token its datagrams carry. */
  get key(): number {
    return this.token;
  }

  protected control(said: LaneControl): void {
    if (said.ask === true) return this.inner.send({ t: "lane", token: this.token, port: this.hub.port });
    if (typeof said.on !== "boolean") return;
    this.wanted = said.on;
    if (said.on && this.address !== null) {
      this.up = true;
      this.heardAt = this.now();
    } else if (this.up) this.fallen();
  }

  /** A datagram with this end's token arrived from `from`. */
  datagram(d: Datagram, from: Address): void {
    if (!this.open || !this.fresh(d)) return;
    // The newest it has taken says where the client is: its datagrams go there from now on.
    if (d.number > this.newest) {
      this.newest = d.number;
      const at = this.address;
      if (at === null || at.address !== from.address || at.port !== from.port) {
        if (at !== null) this.moved++;
        this.address = { address: from.address, port: from.port };
      }
    }
    // (The client said it takes this end's datagrams before one of its own had come.)
    if (this.wanted && !this.up) this.up = true;
    if (d.kind === KIND.Probe) {
      // Answered once (a probe seen again was dropped above), to where it came from, with no more than it had.
      if (d.payload.length + HEAD + varSize(d.number) < PROBE_SIZE) return;
      const answer = this.write(KIND.Answer, null);
      if (answer !== null && answer.length <= ANSWER_MOST) this.hub.send(answer, from);
    } else if (d.kind === KIND.Message) this.message(d);
  }

  protected out(bytes: Uint8Array): void {
    if (this.address !== null) this.hub.send(bytes, this.address);
  }

  /** Time has passed: nothing taken for long, and both lanes travel on the stream again — the client is told. */
  tick(): void {
    const now = this.now();
    if (this.up && now - this.heardAt > LANE.SILENT) {
      this.fallen();
      this.wanted = false;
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
  wrap<Out, In>(inner: LinkEnd<Out, In>): LaneServerEnd<Out, In> {
    let token = 0;
    for (let tries = 0; tries < 8 && (token === 0 || this.ends.has(token)); tries++) {
      const drawn = this.o.token();
      token = isCount(drawn, TOKEN_MOST) ? drawn : 0;
    }
    if (token === 0 || this.ends.has(token)) throw new Error("LaneHub: no token to be had (the dice it was given do not roll)");
    const end = new LaneServerEnd<Out, In>(inner, this, token, this.o.now);
    this.ends.set(token, end as LaneServerEnd<unknown, unknown>);
    inner.onClose(() => this.ends.delete(token));
    return end;
  }

  /** How many clients have a lane's end here. */
  get size(): number {
    return this.ends.size;
  }

  /** A datagram arrived at the socket, from `from`. Whatever it is, nothing is thrown, and nothing is answered to a stranger. */
  datagram(bytes: Uint8Array, from: Address): void {
    this.counts.taken++;
    const now = this.o.now();
    if (now - this.fromAt >= 1000 || this.from.size > ADDRESS.most) {
      this.from.clear();
      this.fromAt = now;
    }
    const sent = (this.from.get(from.address) ?? 0) + 1;
    this.from.set(from.address, sent);
    if (sent > ADDRESS.perSecond) {
      this.counts.flood++;
      return;
    }
    const d = readDatagram(bytes);
    const end = d === null ? undefined : this.ends.get(d.token);
    if (d === null || end === undefined) {
      this.counts.strangers++;
      return;
    }
    try {
      end.datagram(d, from);
    } catch (error) {
      // What throws there is that datagram's doing — a client's — and ends its link, in words that say nothing of the server's insides.
      end.close({ code: CLOSE.Malformed, reason: "The server could not take that message" });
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
