/**
 * A link with a lane of its own, whole, in one process (net/lane.ts; net/loopback.ts has the stream): the lane's two
 * real ends — the token, the numbers, the probes, the fall back to the stream — over a loopback for the stream and
 * a pipe for the datagrams, each with what a network does to it (net/conditions.ts): delay, jitter, loss and
 * doubling on the datagrams alone, on the stream too, or on neither; a network that lets no datagram through
 * (`blocked`); a client whose address changes (`roam`); a stranger's datagrams (`inject`).
 *
 * Its clock is the loopback's: `advance(ms)` hands over what is due on both and lets the lane's ends keep their
 * time. With no conditions at all nothing waits: a datagram is handed over before `send` returns, as the stream's
 * messages are.
 */
import { Rng } from "../core/rng";
import { RESEND_AFTER, Way, type LinkConditions } from "./conditions";
import { TOKEN_MOST, type Address } from "./datagram";
import { LaneClient, type DatagramSocket } from "./lane";
import { LaneHub, type LaneServerEnd } from "./lane-server";
import { loopback, type LoopbackOptions } from "./loopback";

export interface LaneLoopbackOptions extends Omit<LoopbackOptions, "lanes" | "datagrams" | "lose"> {
  /** What the datagrams' way does, to the server and to the client; default: the stream's (`up`, `down`), which then lose on both. */
  readonly datagramsUp?: LinkConditions;
  readonly datagramsDown?: LinkConditions;
  /** No datagram gets through, either way, until `unblock()`. */
  readonly blocked?: boolean;
  /** The server has no lane (its hub's port is 0): the client asks, and is told so. */
  readonly none?: boolean;
}

/** A datagram on its way: when it lands, its place among those sent, and what lands it. */
interface Flying {
  readonly due: number;
  readonly order: number;
  readonly land: () => void;
}

export interface LaneLoopback<Up, Down> {
  readonly client: LaneClient<Up, Down>;
  readonly server: LaneServerEnd<Down, Up>;
  readonly hub: LaneHub;
  /** Datagrams put on the way and lost there, each way; and every one that reached the client's socket or the server's (attacks too). */
  readonly stats: { up: number; down: number; lostUp: number; lostDown: number; reachedClient: number; reachedServer: number; upBytes: number; downBytes: number };
  /** The link's clock, ms. */
  readonly now: number;
  /** `ms` pass: what is due on the stream and among the datagrams is handed over, and the lane's ends keep their time. Returns how many messages and datagrams went. */
  advance(ms: number): number;
  /** Hand over what the stream holds (a hello), at once. */
  flush(): number;
  /** The client's datagrams come from `address` from now on (it changed networks), and the server's reach it there. */
  roam(address: Address): void;
  /** Datagrams get through, or none does. */
  block(blocked: boolean): void;
  /** A datagram of anybody's arrives at the server's socket, from `from` — or at the client's. */
  inject(bytes: Uint8Array, from: Address): void;
  injectDown(bytes: Uint8Array): void;
  /** What the server's socket sent to an address that is not the client's, by address: what a stranger got back. */
  readonly strays: Map<string, Uint8Array[]>;
}

/** A link whose two ends are in this process, with a lane of its own for what may be lost (see the header). */
export function laneLoopback<Up, Down>(options: LaneLoopbackOptions = {}): LaneLoopback<Up, Down> {
  const { datagramsUp, datagramsDown, blocked, none, ...stream } = options;
  const inner = loopback<Up, Down>(stream);
  const seed = options.seed ?? 0x1a9e;
  const dice = new Rng(seed ^ 0x70ce);
  const stats = { up: 0, down: 0, lostUp: 0, lostDown: 0, reachedClient: 0, reachedServer: 0, upBytes: 0, downBytes: 0 };
  const timed = options.up !== undefined || options.down !== undefined || datagramsUp !== undefined || datagramsDown !== undefined;
  const resend = (options.up?.latency ?? 0) + (options.down?.latency ?? 0) + RESEND_AFTER;
  const lostUp = { lost: 0, resent: 0 };
  const lostDown = { lost: 0, resent: 0 };
  const ways = { up: new Way(datagramsUp ?? options.up ?? {}, "datagram", resend, seed ^ 0xda7a, lostUp), down: new Way(datagramsDown ?? options.down ?? {}, "datagram", resend, seed ^ 0x9a7a, lostDown) };
  const flying: Flying[] = [];
  let sent = 0;
  let now = 0;
  let shut = blocked === true;
  let where: Address = { address: "10.0.0.2", port: 50000 };
  let handler: ((bytes: Uint8Array) => void) | null = null;
  const strays = new Map<string, Uint8Array[]>();

  /** A datagram sets out on `way`: lost, or landed when its time comes (at once on a link that takes none). */
  const fly = (way: Way, land: () => void): boolean => {
    if (shut) return false;
    const due = way.schedule(now, "unreliable");
    if (due === null) return false;
    if (!timed) {
      land();
      return true;
    }
    flying.push({ due, order: sent++, land });
    const twice = way.duplicate > 0 ? way.again(due) : null;
    if (twice !== null) flying.push({ due: twice, order: sent++, land });
    return true;
  };

  const hub = new LaneHub({
    port: none ? 0 : 4477,
    now: () => now,
    token: () => 1 + Math.floor(dice.next() * (TOKEN_MOST - 1)),
    send: (bytes, to) => {
      // (A copy: what flies is nobody's to change.)
      const copy = bytes.slice();
      if (to.address !== where.address || to.port !== where.port) {
        const key = `${to.address}:${to.port}`;
        strays.set(key, [...(strays.get(key) ?? []), copy]);
        return;
      }
      stats.down++;
      stats.downBytes += copy.length;
      if (!fly(ways.down, () => (stats.reachedClient++, handler?.(copy)))) stats.lostDown++;
    },
  });
  const socket: DatagramSocket = {
    open: () => undefined,
    send: (bytes) => {
      const copy = bytes.slice();
      const from = where;
      stats.up++;
      stats.upBytes += copy.length;
      if (!fly(ways.up, () => (stats.reachedServer++, hub.datagram(copy, from)))) stats.lostUp++;
    },
    receive: (h) => void (handler = h),
    close: () => void (handler = null),
  };
  const server = hub.wrap(inner.server);
  const client = new LaneClient<Up, Down>(inner.client, socket, () => now);

  const land = (): number => {
    let n = 0;
    for (;;) {
      let first = -1;
      for (let i = 0; i < flying.length; i++) {
        const f = flying[i]!;
        if (f.due > now) continue;
        if (first < 0 || f.due < flying[first]!.due || (f.due === flying[first]!.due && f.order < flying[first]!.order)) first = i;
      }
      if (first < 0) return n;
      const [f] = flying.splice(first, 1);
      f!.land();
      n++;
    }
  };

  return {
    client,
    server,
    hub,
    stats,
    get now() {
      return now;
    },
    advance(ms) {
      now += Math.max(0, ms);
      const n = inner.advance(ms) + land();
      client.tick();
      hub.tick();
      return n + land();
    },
    flush: () => inner.flush(),
    roam(address) {
      where = address;
    },
    block(off) {
      shut = off;
    },
    inject(bytes, from) {
      stats.reachedServer++;
      hub.datagram(bytes, from);
    },
    injectDown(bytes) {
      stats.reachedClient++;
      handler?.(bytes);
    },
    strays,
  };
}
