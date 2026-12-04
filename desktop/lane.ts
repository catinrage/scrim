/**
 * The page's datagram socket, kept by the app (docs/plan M8b; src/net/lane.ts has the lane): a page cannot open a
 * UDP socket, and what may be lost — a tick's commands, a tick's state — travels far better on one than behind a
 * stream's lost segment. So the app's main process holds the socket and carries the datagrams between it and the
 * page over the bridge (desktop/bridge.ts), as bytes.
 *
 * **The page names no address.** The socket goes to the server the page's own WebSocket went to — the app saw that
 * request go out (`joined`: desktop/window.ts watches the window's requests) — and to the datagram port that server
 * says it has, asked by the app itself (`udpPort`: a GET of the server's `/status`). It is a connected socket: it
 * sends there alone, and hears from there alone. A page that is taken over can make the app send datagrams to the
 * game server it is on, and nowhere else.
 *
 * **What crosses is bounded**: bytes of a datagram's size that say they are a lane's
 * (src/client/desktop-api.ts `isLaneDatagram`: the preload checks before they cross, the bridge again here), no more
 * of them a second than `RELAY` — several times what a game sends — either way; what is over is dropped, as a
 * network drops it.
 *
 * **It closes with the match**: when the page lets go of it, when the page opens a WebSocket to another server, when
 * the page is left, reloaded or gone, when the window closes (`close`, `left`).
 *
 * No Electron and no socket in here: both are handed in (`LaneRelayOptions`), so the relay is tested without the app.
 */
import { isLaneDatagram } from "../src/client/desktop-api";
import type { Log } from "./log";

/** A datagram socket connected to one server. */
export interface RelaySocket {
  send(bytes: Uint8Array): void;
  close(): void;
}

export interface LaneRelayOptions {
  /**
   * A UDP socket connected to `host`:`port`: it sends there alone and is handed (`data`) what comes from there alone.
   * Rejects when it cannot be made.
   */
  readonly connect: (host: string, port: number, data: (bytes: Uint8Array) => void) => Promise<RelaySocket>;
  /**
   * The datagram port the server whose WebSocket is at `host`:`port` says it has — its own word, asked for by the app —;
   * 0: none. When `resolve` is supplied, `address` is the resolved IP already pinned for this open attempt.
   */
  readonly udpPort: (host: string, port: number, secure: boolean, address?: string) => Promise<number>;
  /**
   * Resolve `host` once before querying `/status` and connecting UDP, so DNS rebinding cannot redirect UDP packets
   * after `/status` is checked. Absent: `host` is used directly (unit tests over fake sockets).
   */
  readonly resolve?: (host: string) => Promise<string>;
  /** A datagram for the page. */
  readonly deliver: (bytes: Uint8Array) => void;
  /** The clock, ms. */
  readonly now: () => number;
  readonly log: Log;
}

/** The lowest UDP port accepted from a server's `/status` (ports under 1024 are privileged system ports). */
export const LANE_PORT_MIN = 1024;

/** The most datagrams carried a second, and at once, each way: a game sends 64 with a probe now and then. */
export const RELAY = { perSecond: 512, burst: 1024 } as const;

/** Where a WebSocket's address goes: its host, its port, and whether it is a secure one; null: it is none. */
export function serverOf(url: string): { readonly host: string; readonly port: number; readonly secure: boolean } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const secure = u.protocol === "wss:";
  if (!secure && u.protocol !== "ws:") return null;
  const port = u.port === "" ? (secure ? 443 : 80) : Number(u.port);
  // (An IPv6 address stands in brackets in an address, and without them as a host.)
  const host = u.hostname.replace(/^\[|\]$/g, "");
  return host === "" || !Number.isInteger(port) || port < 1 || port > 65535 ? null : { host, port, secure };
}

/** A bucket of what may pass: `RELAY.burst` at once, refilled `RELAY.perSecond`. */
class Bucket {
  private room: number = RELAY.burst;
  private at = Number.NEGATIVE_INFINITY;

  take(now: number): boolean {
    this.room = Math.min(RELAY.burst, this.room + (Math.max(0, now - this.at) * RELAY.perSecond) / 1000);
    this.at = now;
    if (this.room < 1) return false;
    this.room--;
    return true;
  }
}

export class LaneRelay {
  /** The server the page's newest WebSocket went to (null: none yet, or the page left). */
  private server: ReturnType<typeof serverOf> = null;
  private socket: RelaySocket | null = null;
  /** Which asking for a socket is the newest: an older one that comes back late is let go. */
  private asked = 0;
  private out = new Bucket();
  private in = new Bucket();
  /** Datagrams carried out and in, and those dropped as too many or as none. */
  readonly counts = { out: 0, in: 0, dropped: 0 };

  constructor(private readonly o: LaneRelayOptions) {}

  /** The page opened a WebSocket to `url` (the app saw the request): its datagrams, if it asks for a socket, go to that server. */
  joined(url: string): void {
    const server = serverOf(url);
    if (server === null) return;
    const was = this.server;
    if (was !== null && was.host === server.host && was.port === server.port && was.secure === server.secure) return;
    // (Another server: a socket to the last one is that one's.)
    this.close();
    this.server = server;
  }

  /** The page is gone — left, reloaded, closed: no socket, and no server it is on. */
  left(): void {
    this.close();
    this.server = null;
  }

  /** The page asks for its socket: true once datagrams can go to the server it joined. */
  async open(): Promise<boolean> {
    const server = this.server;
    this.close();
    if (server === null) return false;
    const mine = ++this.asked;
    let address = server.host;
    if (this.o.resolve) {
      try {
        address = await this.o.resolve(server.host);
      } catch (err) {
        this.o.log(`lane: could not resolve ${server.host} (${err instanceof Error ? err.message : String(err)})`);
        return false;
      }
      if (mine !== this.asked || this.server !== server) return false;
    }
    let port = 0;
    try {
      port = await this.o.udpPort(server.host, server.port, server.secure, this.o.resolve ? address : undefined);
    } catch {
      port = 0;
    }
    if (mine !== this.asked || this.server !== server) return false;
    if (!Number.isInteger(port) || port < LANE_PORT_MIN || port > 65535) {
      this.o.log(`lane: the server at ${server.host}:${server.port} names no datagram port: both lanes stay on its WebSocket`);
      return false;
    }
    let socket: RelaySocket;
    try {
      socket = await this.o.connect(address, port, (bytes) => this.heard(mine, bytes));
    } catch (err) {
      this.o.log(`lane: no datagram socket to ${server.host}:${port} (${err instanceof Error ? err.message : String(err)})`);
      return false;
    }
    if (mine !== this.asked || this.server !== server) {
      socket.close();
      return false;
    }
    this.socket = socket;
    this.out = new Bucket();
    this.in = new Bucket();
    this.o.log(`lane: a datagram socket to ${server.host}:${port}`);
    return true;
  }

  /** A datagram of the page's, on its way to the server it joined (dropped: no socket, no datagram, too many). */
  send(bytes: unknown): void {
    const socket = this.socket;
    if (socket === null) return;
    if (!isLaneDatagram(bytes) || !this.out.take(this.o.now())) {
      this.counts.dropped++;
      return;
    }
    this.counts.out++;
    socket.send(bytes);
  }

  /** A datagram from the server (the socket of asking `mine` heard it). */
  private heard(mine: number, bytes: Uint8Array): void {
    if (mine !== this.asked || this.socket === null) return;
    if (!isLaneDatagram(bytes) || !this.in.take(this.o.now())) {
      this.counts.dropped++;
      return;
    }
    this.counts.in++;
    this.o.deliver(bytes);
  }

  /** Let go of the socket (the server the page is on stays known: it may ask again). */
  close(): void {
    this.asked++;
    const socket = this.socket;
    this.socket = null;
    if (socket === null) return;
    try {
      socket.close();
    } catch {
      // (Closed already.)
    }
  }

  /** Is a socket open? */
  get carrying(): boolean {
    return this.socket !== null;
  }
}
