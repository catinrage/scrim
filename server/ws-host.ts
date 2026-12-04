/**
 * A server's WebSockets (docs/plan D6 "WebSocket first"; net/ws-link.ts has
 * the frames and the client's end): `Bun.serve` listens, and every socket
 * that opens is the server's end of a link (net/link.ts), handed to whoever
 * hosts the match (`onLink`).
 *
 * What a server elsewhere must not trust is settled here, before a message
 * reaches the match:
 *
 * - **the page that opened the socket** (a browser's `Origin`: server/door.ts
 *   `originAllowed`) — another page's upgrade is answered 403;
 * - **how large a message is** (`maxMessage`: a client's are small — a tick's
 *   commands, an action): the socket closes on a larger one;
 * - **how many messages** (`rate`: a bucket of `burst` messages, refilled
 *   `perSecond`): a client that floods is closed (`CLOSE.Flood`);
 * - **how many links from one address** (`perAddress`): past that many open
 *   at once an upgrade is answered 429 — one stranger cannot take every place
 *   of a server by opening sockets that wait (friends behind one router have
 *   room: the default is generous; this machine's own address is not held to
 *   it);
 * - **what a message is**: one that is no frame (not bytes, no lane's byte,
 *   nothing the wire can read: net/wire/) closes the link (`CLOSE.Malformed`);
 *   one of another build is told so first, in words its player can read;
 * - **a client that does not read**: what waits to be sent to it is bounded
 *   (`backlog`), and past that the socket closes — a slow client does not
 *   grow the server;
 * - **a message nobody could take**: whatever throws while a client's message
 *   is handled ends that client's link (`CLOSE.Malformed`) and is told to the
 *   host (`onFault`) — one client's message is never the server's end.
 *
 * Both lanes travel on the one socket (net/ws-link.ts). No TLS here: a
 * server on the open internet stands behind a proxy that speaks `wss`.
 * Anything that is no upgrade is the host's to answer (`fetch`: a status
 * page), else a line saying what this is.
 */
import type { Server, ServerWebSocket } from "bun";
import { GOODBYE, type Closing, type Lane, type LinkEnd } from "../src/net/link";
import type { RefusedMessage } from "../src/net/protocol";
import { newSession, type BadWhy, type Session } from "../src/net/wire";
import { CLOSE, closeReason, closingFor, decodeFrame, encodeFrame, type WsStats } from "../src/net/ws-link";
import { originAllowed } from "../src/server/door";
import { clientAddress } from "./forwarded";

export interface RateLimit {
  /** Messages a client may send a second, over time. */
  readonly perSecond: number;
  /** And at once (a burst after a stall). */
  readonly burst: number;
}

/** A client's messages are a tick's commands (64 a second) and now and then an action: this leaves room for a stall's burst and for redundancy. */
export const DEFAULT_RATE: RateLimit = { perSecond: 240, burst: 480 };
/** The largest message a client may send (bytes): a tick's commands are a few hundred. */
export const MAX_FROM_CLIENT = 16 * 1024;
/** How much may wait to be sent to one client (bytes) before it is closed: several whole states. */
export const BACKLOG = 4 * 1024 * 1024;
/** The most links open at once from one address (but this machine's own). */
export const PER_ADDRESS = 8;
const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** Is `address` a direct loopback peer (not forwarded through a proxy)? */
export const isLoopbackRequest = (address: string | undefined, req: Pick<Request, "headers">): boolean =>
  address !== undefined && LOOPBACK.has(address.trim().toLowerCase()) && !req.headers.has("x-forwarded-for") && !req.headers.has("forwarded");

/** Where a link comes from. */
export interface Peer {
  /** The client's address, as the socket has it. */
  readonly address: string;
  /** The page that opened the socket (a browser's `Origin`); null: not a browser. */
  readonly origin: string | null;
}

export interface WsHostOptions {
  readonly port: number;
  /** The address to listen on (default: every interface). */
  readonly hostname?: string;
  /** The pages a browser may connect from (server/door.ts `originAllowed`). */
  readonly origins: readonly string[];
  readonly maxMessage?: number;
  readonly rate?: RateLimit;
  readonly backlog?: number;
  /** The most links open at once from one address (default PER_ADDRESS). */
  readonly perAddress?: number;
  /** Seconds a socket may say nothing — no message, no answer to a ping — before it is closed (default 60). */
  readonly idleSeconds?: number;
  /** Deflate each message (the socket's own compression): fewer bytes on the wire for a little of the server's time. */
  readonly compress?: boolean;
  /** A client connected: the server's end of its link, and where it comes from. */
  onLink(end: WsServerEnd, peer: Peer): void;
  /** A request that is no upgrade (a status page); nothing: a line saying what this is. */
  fetch?(req: Request, address?: string): Response | undefined;
  /** Handling a client's message threw `error`: its link is closed, and the server goes on (the host's log says what it was). */
  onFault?(error: unknown, peer: Peer): void;
  /** The clock the rate limit reads (ms; default `performance.now`). */
  readonly now?: () => number;
  /** A proxy's address whose `X-Forwarded-For` says where its clients are (server/forwarded.ts); absent or "": none is trusted. */
  readonly trustedProxy?: string;
}

export interface WsHost {
  /** The port it listens on (the one given, or the one the system gave for 0). */
  readonly port: number;
  /** Links open now. */
  readonly links: number;
  /** Everything that went over every link so far, those closed since too. */
  readonly traffic: Readonly<WsStats>;
  /** Stop listening and close every link, saying why. */
  stop(why?: Closing): void;
}

interface SocketData {
  readonly peer: Peer;
  end: WsServerEnd | null;
  /** It is counted among its address's open links (`perAddress`) until it closes. */
  counted: boolean;
}

type Socket = ServerWebSocket<SocketData>;
type Handler = (message: unknown, lane: Lane) => void;

/** The server's end of a link over a WebSocket. */
export class WsServerEnd implements LinkEnd<unknown, unknown> {
  readonly stats: WsStats = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0 };
  /** What the states it sends, and those it is sent, stand to (net/wire/messages.ts). */
  private readonly sentTo: Session = newSession();
  private readonly readFrom: Session = newSession();
  private handler: Handler | null = null;
  private readonly early: [unknown, Lane][] = [];
  private readonly closers: ((why: Closing) => void)[] = [];
  private ended: Closing | null = null;
  /** The bucket: messages it may still send now, and when that was counted (ms). */
  private tokens: number;
  private counted: number;

  constructor(
    private readonly socket: Socket,
    private readonly rate: RateLimit,
    private readonly now: () => number,
    private readonly compress: boolean,
    /** The host's count of everything, over every link. */
    private readonly total: WsStats,
    /** The largest message taken (bytes). */
    private readonly maxMessage: number,
    /** Hears what handling a message threw. */
    private readonly fault: (error: unknown) => void = () => {},
  ) {
    this.tokens = rate.burst;
    this.counted = now();
  }

  get open(): boolean {
    return this.ended === null;
  }

  send(message: unknown, lane: Lane = "reliable"): void {
    if (this.ended) return;
    const frame = encodeFrame(message, lane, this.sentTo);
    this.stats.sent++;
    this.stats.sentBytes += frame.length;
    this.total.sent++;
    this.total.sentBytes += frame.length;
    // (What does not go out at once waits in the socket's own buffer; past its bound the socket closes itself.)
    this.socket.send(frame, this.compress);
  }

  receive(handler: Handler): void {
    this.handler = handler;
    while (this.early.length > 0 && this.handler === handler) {
      const [message, lane] = this.early.shift()!;
      this.hand(handler, message, lane);
    }
  }

  /**
   * Hand a message to whoever takes them. What throws there is that message's doing — a client's — and ends its link,
   * in words that say nothing of the server's insides; the host is told what it was (`WsHostOptions.onFault`).
   */
  private hand(handler: Handler, message: unknown, lane: Lane): void {
    try {
      handler(message, lane);
    } catch (error) {
      this.close({ code: CLOSE.Malformed, reason: "The server could not take that message" });
      this.fault(error);
    }
  }

  onClose(handler: (why: Closing) => void): void {
    if (this.ended) handler(this.ended);
    else this.closers.push(handler);
  }

  close(why: Closing = GOODBYE): void {
    if (this.ended) return;
    this.finish(why);
    this.socket.close(why.code, closeReason(why.reason));
  }

  /** A frame from the socket: counted against the client's rate, then handed on. */
  take(data: string | Buffer): void {
    if (this.ended) return;
    const now = this.now();
    this.tokens = Math.min(this.rate.burst, this.tokens + ((now - this.counted) * this.rate.perSecond) / 1000);
    this.counted = now;
    if (this.tokens < 1) return this.close({ code: CLOSE.Flood, reason: "Too many messages" });
    this.tokens -= 1;
    const frame = decodeFrame(data, this.readFrom, this.maxMessage);
    if (frame.bad !== undefined) return this.refuse(frame);
    const size = (data as Buffer).length;
    this.stats.received++;
    this.stats.receivedBytes += size;
    this.total.received++;
    this.total.receivedBytes += size;
    if (this.handler) this.hand(this.handler, frame.message, frame.lane);
    else this.early.push([frame.message, frame.lane]);
  }

  /**
   * What the client sent is no message: the link closes. Bytes of another build (its hello tells: net/wire/) are
   * answered first, in words its player can read and that any build can (a refusal travels with no dictionary).
   */
  private refuse(frame: { readonly bad: string; readonly why: BadWhy }): void {
    if (frame.why === "build") {
      const refused: RefusedMessage = { t: "refused", reason: "protocol", message: frame.bad };
      this.socket.send(encodeFrame(refused, "reliable"), this.compress);
    }
    this.close(closingFor(frame));
  }

  /** The link is closed, once: whoever asked is told why. */
  finish(why: Closing): void {
    if (this.ended) return;
    this.ended = why;
    this.handler = null;
    this.early.length = 0;
    for (const closer of this.closers.splice(0)) closer(why);
  }
}

const ABOUT = "A Scrim server. Join it from the game: Main menu › Join a server.\n";

/** Listen for clients (see the header). */
export function listenWs(o: WsHostOptions): WsHost {
  const rate = o.rate ?? DEFAULT_RATE;
  const now = o.now ?? (() => performance.now());
  const ends = new Set<WsServerEnd>();
  /** Links open (or opening) by address. */
  const open = new Map<string, number>();
  const perAddress = o.perAddress ?? PER_ADDRESS;
  const traffic: WsStats = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0 };
  const server: Server<SocketData> = Bun.serve<SocketData>({
    port: o.port,
    hostname: o.hostname ?? "0.0.0.0",
    development: false,
    // One server a port. (Out of development Bun lets several processes share one unless told not to — each would get
    // some of the clients, and a second server started on a port by mistake would never say that it is taken.)
    reusePort: false,
    fetch(req, srv) {
      if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
        const address = clientAddress(srv.requestIP(req)?.address ?? "?", req.headers.get("x-forwarded-for"), o.trustedProxy ?? "");
        return o.fetch?.(req, address) ?? new Response(ABOUT, { headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      const origin = req.headers.get("origin");
      if (!originAllowed(origin, o.origins)) return new Response("This page may not connect to this server.\n", { status: 403 });
      // (Behind a proxy its operator trusts, the address that proxy says: server/forwarded.ts.)
      const peer: Peer = { address: clientAddress(srv.requestIP(req)?.address ?? "?", req.headers.get("x-forwarded-for"), o.trustedProxy ?? ""), origin };
      const had = open.get(peer.address) ?? 0;
      // (This machine's own — a check, a soak's clients, a proxy no address is trusted from — is not held to it.)
      if (had >= perAddress && !LOOPBACK.has(peer.address)) return new Response("Too many connections from this address.\n", { status: 429 });
      open.set(peer.address, had + 1);
      if (srv.upgrade(req, { data: { peer, end: null, counted: true } })) return undefined as unknown as Response;
      release(peer.address);
      return new Response("Not a WebSocket upgrade.\n", { status: 400 });
    },
    websocket: {
      maxPayloadLength: o.maxMessage ?? MAX_FROM_CLIENT,
      backpressureLimit: o.backlog ?? BACKLOG,
      closeOnBackpressureLimit: true,
      idleTimeout: o.idleSeconds ?? 60,
      sendPings: true,
      perMessageDeflate: o.compress === true,
      open(ws) {
        const end = new WsServerEnd(ws, rate, now, o.compress === true, traffic, o.maxMessage ?? MAX_FROM_CLIENT, (error) => o.onFault?.(error, ws.data.peer));
        ws.data.end = end;
        ends.add(end);
        end.onClose(() => void ends.delete(end));
        o.onLink(end, ws.data.peer);
      },
      message(ws, message) {
        ws.data.end?.take(message);
      },
      close(ws, code, reason) {
        ws.data.end?.finish({ code, reason });
        if (ws.data.counted) {
          ws.data.counted = false;
          release(ws.data.peer.address);
        }
      },
    },
  });
  function release(address: string): void {
    const n = (open.get(address) ?? 1) - 1;
    if (n > 0) open.set(address, n);
    else open.delete(address);
  }
  return {
    port: server.port ?? o.port,
    get links() {
      return ends.size;
    },
    traffic,
    stop(why: Closing = { code: CLOSE.Away, reason: "The server is shutting down" }) {
      for (const end of [...ends]) end.close(why);
      void server.stop(true);
    },
  };
}
