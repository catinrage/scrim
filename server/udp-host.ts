/**
 * A server's datagram socket (docs/plan D6, M8b; net/lane.ts has the lane): one UDP socket beside the WebSocket
 * port, for every client's unreliable lane. `Bun.udpSocket` listens; each client's stream end is wrapped as its
 * link opens (`wrap`: net/lane-server.ts `LaneHub`), and every datagram the socket takes is handed to the hub, which
 * gives it to the end whose token it carries, or drops it.
 *
 * What is not trusted is settled in the hub and the lane's ends, before a message reaches the match: a datagram
 * that is none of a lane's, a token nobody has, a number seen before, more than a lane or an address may send. The
 * tokens come from the system's dice (`crypto.getRandomValues`). Nothing is answered to an address that has not
 * shown a token.
 *
 * `loss`: the server's own conditioner — that share of the datagrams is dropped, each way, on purpose — so that a
 * lossy lane can be tried on a network that loses nothing (`--udp-loss=0.05`).
 */
import type { LinkEnd } from "../src/net/link";
import { TOKEN_MOST } from "../src/net/datagram";
import { LaneHub, type LaneServerEnd, type LaneWrapOptions } from "../src/net/lane-server";

export interface UdpHostOptions {
  /** The port to listen on (0: the system's choice). */
  readonly port: number;
  /** The address to listen on (default: every interface). */
  readonly hostname?: string;
  /** The share of datagrams dropped on purpose, each way, 0..1 (default 0). */
  readonly loss?: number;
  /** Taking a client's datagram threw `error`: its link was closed. */
  onFault?(error: unknown): void;
  /** The clock (ms; default `performance.now`). */
  readonly now?: () => number;
}

/** What went over the socket so far. */
export interface UdpTraffic {
  sent: number;
  received: number;
  sentBytes: number;
  receivedBytes: number;
  /** Dropped on purpose (`loss`). */
  dropped: number;
}

export interface UdpHost {
  /** The port it listens on. */
  readonly port: number;
  readonly hub: LaneHub;
  readonly traffic: Readonly<UdpTraffic>;
  /** A client's link opened: its end with a lane, to hand on in the stream end's place. */
  wrap<Out, In>(end: LinkEnd<Out, In>, options?: string | LaneWrapOptions): LaneServerEnd<Out, In>;
  stop(): void;
}

/** How often the lanes keep their time, ms. */
const TICK_EVERY = 100;

/** A token nobody could foresee: 48 bits of the system's dice, never 0. */
export function freshToken(): number {
  const dice = crypto.getRandomValues(new Uint16Array(3));
  return Math.min(TOKEN_MOST, Math.max(1, (dice[0]! * 65536 + dice[1]!) * 65536 + dice[2]!));
}

/** Listen for datagrams (see the header). Throws what the system says when the port cannot be had. */
export async function listenUdp(o: UdpHostOptions): Promise<UdpHost> {
  const now = o.now ?? (() => performance.now());
  const loss = Math.min(1, Math.max(0, o.loss ?? 0));
  const traffic: UdpTraffic = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0, dropped: 0 };
  // (Its own dice: what is lost on purpose need not be foreseen by nobody.)
  const lost = (): boolean => loss > 0 && Math.random() < loss;
  let hub: LaneHub | null = null;
  let stopped = false;
  const socket = await Bun.udpSocket({
    port: o.port,
    hostname: o.hostname ?? "0.0.0.0",
    socket: {
      data(_socket, bytes, port, address, flags) {
        if (stopped) return;
        traffic.received++;
        traffic.receivedBytes += bytes.length;
        // (More than the system's buffer took: no datagram of a lane's is that large.)
        if (flags?.truncated) return;
        if (lost()) {
          traffic.dropped++;
          return;
        }
        hub?.datagram(bytes, { address, port });
      },
      // (What the system says of a datagram that could not go — nobody listens there any more — is a datagram lost.)
      error() {},
    },
  });
  hub = new LaneHub({
    port: socket.port,
    now,
    token: freshToken,
    send: (bytes, to) => {
      if (stopped) return;
      if (lost()) {
        traffic.dropped++;
        return;
      }
      traffic.sent++;
      traffic.sentBytes += bytes.length;
      // (What the system will not take — its buffer is full, the address is none it can reach — is a datagram lost:
      // the lane makes up for it, and the match that sent it never hears.)
      try {
        socket.send(bytes, to.port, to.address);
      } catch {
        traffic.dropped++;
      }
    },
    ...(o.onFault ? { fault: (error: unknown) => o.onFault!(error) } : {}),
  });
  const made = hub;
  const timer = setInterval(() => made.tick(), TICK_EVERY);
  return {
    port: socket.port,
    hub: made,
    traffic,
    wrap: (end, options) => made.wrap(end, options),
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      socket.close();
    },
  };
}
