/**
 * A link over a WebSocket (net/link.ts; docs/plan D6 "WebSocket first"): how
 * its messages travel as frames, and the client's end of one — the page's,
 * and a headless client's (Bun has the same `WebSocket`). A server's end is
 * server/ws-host.ts.
 *
 * **Frames.** A message is one binary frame: a byte for its lane (`r`
 * reliable, `u` unreliable) and the message as the wire packs it (net/wire/:
 * a few bytes for a tick's state). Both lanes travel on the one socket for
 * now, so both arrive, and in order: what the unreliable lane may lose it
 * does not lose here — and whoever sends on it must not come to count on
 * that (a datagram transport takes that lane later: D6). The reliable lane's
 * states each stand to the one before (`Session`): an end keeps what it has
 * sent and what it has read.
 *
 * **Closing.** Either end closes with a code and a few words (`CLOSE`,
 * net/link.ts `Closing`), and the other end's `onClose` hears them: a plain
 * goodbye, or why a server would not keep the client. A socket that broke, or
 * that nobody answered, closes with the socket's own code (`CLOSE.Broken`);
 * `connected` says whether anybody ever answered.
 *
 * **What it does not trust.** A frame larger than `maxMessage`, or one that
 * is no frame — text, bytes the wire cannot read —, closes the link: a client
 * keeps nothing of a server it cannot read, and says so. Bytes of another
 * build (the wire's hello tells: another format, another dictionary) close it
 * as a refusal does, in words the player can read. A link that closed stays
 * closed; a client whose link dropped comes back on another (`dropped`: its
 * seat is held for it — server/holding.ts, client/join/join.ts).
 */
import { GOODBYE, type Closing, type Lane, type LinkEnd } from "./link";
import { newSession, pack, unpack, type BadWhy, type Session } from "./wire";

/** Why a link over a socket closes: 1000 and 1006 are the socket's own, the rest this game's (4000–4999). */
export const CLOSE = {
  /** A plain goodbye: an end left. */
  Bye: 1000,
  /** The link broke, or nobody answered: no close frame came (the socket's own word; nobody sends it). */
  Broken: 1006,
  /** The server is shutting down. */
  Away: 4000,
  /** Refused at the door: the reason was sent first (net/protocol.ts `RefusedMessage`). */
  Refused: 4001,
  /** What arrived was no message. */
  Malformed: 4002,
  /** Too many messages. */
  Flood: 4003,
  /** Nothing was said in time: no hello — or, let in, no word that it is ready (server/dedicated.ts `READY_WAIT_MS`). */
  Silent: 4004,
  /** The match's host ended it: a game hosted from the desktop app goes with its host (server/config.ts `hosted`). */
  HostEnded: 4005,
  // appended (M9: the server's console)
  /** The server's operator put the client out (`kick`, `ban`): the reason, its words. */
  Kicked: 4006,
  /** The server is changing its map (`changelevel`): the client joins it again, at once, on the new one. */
  Changing: 4007,
  /** A message too large. */
  TooBig: 4009,
  // appended (M8b: a seat that outlives its link — server/holding.ts)
  /** Its client came back on another link and has its seat there (server/match-server.ts `resume`): this one is closed. */
  Replaced: 4010,
  /** No word came over it for too long — either end's say: it is let go as dead, and its client comes back on another. */
  Stale: 4011,
} as const;

/**
 * Did a link close in a way that leaves its client's seat to be held (server/holding.ts), and its client to come back
 * on another (client/join/join.ts): it broke, it went without a goodbye, or an end let it go as stale. Never a plain
 * goodbye (it left), never another close of this game's own (an end's word, for cause).
 */
export const dropped = (code: number): boolean => code === CLOSE.Stale || (code !== CLOSE.Bye && !(code >= 4000 && code < 5000));

/** A lane's byte, a frame's first ("r", "u"). */
const MARK: Readonly<Record<Lane, number>> = { reliable: 0x72, unreliable: 0x75 };

/**
 * A message as a frame: its lane's byte and its bytes on the wire. `session`: what the states this end sends stand to
 * (the reliable lane's alone: what may be lost stands by itself).
 */
export const encodeFrame = (message: unknown, lane: Lane, session: Session | null = null): Uint8Array<ArrayBuffer> => pack(message, lane === "reliable" ? session : null, MARK[lane]);

/** A frame read: its message and its lane — or why it is none (`bad`: in words; `why`: no message at all, or another build's). */
export type Frame = { readonly message: unknown; readonly lane: Lane; readonly bad?: undefined; readonly why?: undefined } | { readonly bad: string; readonly why: BadWhy; readonly message?: undefined; readonly lane?: undefined };

/**
 * A frame's message and lane, or what is wrong with it: what is not bytes, has no lane's byte, or holds bytes the
 * wire cannot read. `session`: what the states this end is sent stand to; `most`: the largest message taken (bytes).
 */
export function decodeFrame(data: unknown, session: Session | null = null, most?: number): Frame {
  const bytes = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
  if (!bytes) return { bad: "What arrived is not bytes.", why: "malformed" };
  const mark = bytes[0];
  const lane: Lane | null = mark === MARK.reliable ? "reliable" : mark === MARK.unreliable ? "unreliable" : null;
  if (lane === null) return { bad: "What arrived is no frame (it names no lane).", why: "malformed" };
  const got = unpack(bytes.subarray(1), most, lane === "reliable" ? session : null);
  return got.bad === undefined ? { message: got.message, lane } : { bad: got.bad, why: got.why };
}

/** What a link closes with when a frame is none (`decodeFrame`): another build's as a refusal of its version (server/door.ts closes so), anything else as no message. */
export const closingFor = (frame: { readonly bad: string; readonly why: BadWhy }): Closing => (frame.why === "build" ? { code: CLOSE.Refused, reason: "protocol" } : { code: CLOSE.Malformed, reason: frame.bad });

/** The most a close frame's words may take (bytes: the WebSocket protocol's). */
const REASON_BYTES = 123;

/** A reason short enough for a close frame (its bytes, not its characters), cut at a whole character. */
export function closeReason(reason: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(reason).length <= REASON_BYTES) return reason;
  let out = "";
  let bytes = 0;
  for (const ch of reason) {
    const size = encoder.encode(ch).length;
    if (bytes + size > REASON_BYTES - 3) break;
    out += ch;
    bytes += size;
  }
  return `${out}…`;
}

/** A code a socket may be closed with by its own end (a browser takes 1000 and 3000–4999 alone): any other becomes a plain goodbye. */
const sendable = (code: number): number => (code === CLOSE.Bye || (code >= 3000 && code <= 4999) ? code : CLOSE.Bye);

export interface WsClientOptions {
  /** The largest frame taken (bytes); a larger one closes the link. Default MAX_FROM_SERVER. */
  readonly maxMessage?: number;
}

/** The largest frame a client takes from a server by default: a big map's whole state is a few hundred KB. */
export const MAX_FROM_SERVER = 8 * 1024 * 1024;

/** What went over a socket's end: frames each way, and their bytes. */
export interface WsStats {
  sent: number;
  received: number;
  sentBytes: number;
  receivedBytes: number;
}

type Handler<In> = (message: In, lane: Lane) => void;

/** The client's end of a link over a WebSocket (see the header). What is sent before the socket opens waits for it. */
export class WsClientEnd<Out, In> implements LinkEnd<Out, In> {
  readonly stats: WsStats = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0 };
  /** What the states it sends, and those it is sent, stand to (net/wire/messages.ts). */
  private readonly sentTo: Session = newSession();
  private readonly readFrom: Session = newSession();
  /** Somebody answered: the socket opened (false for good when nobody did). */
  connected = false;
  private socket: WebSocket | null = null;
  private handler: Handler<In> | null = null;
  /** What arrived before a handler was set. */
  private readonly early: [In, Lane][] = [];
  /** Frames sent before the socket opened. */
  private readonly queued: Uint8Array<ArrayBuffer>[] = [];
  private readonly openers: (() => void)[] = [];
  private readonly closers: ((why: Closing) => void)[] = [];
  /** Why it closed (null: it has not). */
  private ended: Closing | null = null;
  private readonly maxMessage: number;

  constructor(
    readonly url: string,
    o: WsClientOptions = {},
  ) {
    this.maxMessage = o.maxMessage ?? MAX_FROM_SERVER;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      // No socket at all: an address that is none, or one the page may not reach (an insecure socket from a secure page).
      this.ended = { code: CLOSE.Broken, reason: err instanceof Error ? err.message : String(err) };
      return;
    }
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", () => {
      if (this.ended) return;
      this.connected = true;
      for (const frame of this.queued.splice(0)) socket.send(frame);
      for (const opener of this.openers.splice(0)) opener();
    });
    socket.addEventListener("message", (event: MessageEvent) => this.take(event.data));
    socket.addEventListener("close", (event: CloseEvent) => this.finish({ code: event.code, reason: event.reason }));
  }

  get open(): boolean {
    return this.ended === null;
  }

  /** Why it closed (null while it is open). */
  get closed(): Closing | null {
    return this.ended;
  }

  send(message: Out, lane: Lane = "reliable"): void {
    const socket = this.socket;
    if (this.ended || !socket) return;
    const frame = encodeFrame(message, lane, this.sentTo);
    this.stats.sent++;
    this.stats.sentBytes += frame.length;
    if (this.connected) socket.send(frame);
    else this.queued.push(frame);
  }

  receive(handler: Handler<In>): void {
    this.handler = handler;
    while (this.early.length > 0 && this.handler === handler) {
      const [message, lane] = this.early.shift()!;
      handler(message, lane);
    }
  }

  /** `handler` is called once, as the socket opens (at once when it has). Never, when nobody answers: `onClose` says so. */
  onOpen(handler: () => void): void {
    if (this.connected) handler();
    else if (!this.ended) this.openers.push(handler);
  }

  onClose(handler: (why: Closing) => void): void {
    if (this.ended) handler(this.ended);
    else this.closers.push(handler);
  }

  close(why: Closing = GOODBYE): void {
    if (this.ended) return;
    const socket = this.socket;
    this.finish(why);
    try {
      socket?.close(sendable(why.code), closeReason(why.reason));
    } catch {
      // (A socket that is past closing: there is nothing left to say to it.)
    }
  }

  /** A frame from the socket. */
  private take(data: unknown): void {
    if (this.ended) return;
    const size = data instanceof ArrayBuffer ? data.byteLength : -1;
    if (size > this.maxMessage) return this.close({ code: CLOSE.TooBig, reason: `The server sent a message of ${size} bytes (${this.maxMessage} at most)` });
    const frame = decodeFrame(data, this.readFrom, this.maxMessage);
    // (What cannot be read: the player is told — another build's as a refusal is, anything else as what it is.)
    if (frame.bad !== undefined) return this.close(closingFor(frame));
    this.stats.received++;
    this.stats.receivedBytes += size;
    if (this.handler) this.handler(frame.message as In, frame.lane);
    else this.early.push([frame.message as In, frame.lane]);
  }

  /** The link is closed, once: whoever asked is told why, and everything held is let go. */
  private finish(why: Closing): void {
    if (this.ended) return;
    this.ended = why;
    this.handler = null;
    this.early.length = 0;
    this.queued.length = 0;
    this.openers.length = 0;
    for (const closer of this.closers.splice(0)) closer(why);
  }
}

/** The client's end of a link to the server at `url` (`ws://host:port`). */
export const wsClient = <Out, In>(url: string, o: WsClientOptions = {}): WsClientEnd<Out, In> => new WsClientEnd<Out, In>(url, o);
