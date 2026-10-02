/**
 * A match's server with one client at the other end of a loopback link (not
 * a test file itself): the real `MatchServer`, the real `ReplicaDriver` and
 * its replica — no game, no page.
 */
import { ReplicaDriver } from "../src/client/replica-driver";
import { loopback, type Loopback, type LoopbackOptions } from "../src/net/loopback";
import type { ClientMessage, ServerMessage, WireEvent } from "../src/net/protocol";
import { MatchServer, type ServerOptions } from "../src/server/match-server";
import type { SeatInit } from "../src/server/seat";
import type { SimEventMap, SimEventType } from "../src/sim/events";
import type { Match, MatchRecipe } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";

export interface Served {
  readonly server: MatchServer;
  readonly link: Loopback<ClientMessage, ServerMessage>;
  readonly driver: ReplicaDriver;
  /** The client's sim: never stepped. */
  readonly replica: Sim;
}

export interface ServeOptions extends ServerOptions {
  /** The loopback's ways (net/loopback.ts): a copy of every message, deliveries held, losses. */
  readonly link?: LoopbackOptions;
  /** The client's seat (default: the match's first player, an operator). */
  readonly seat?: SeatInit;
  /**
   * The server is "elsewhere": the driver is not handed it, and nothing paces it but the test. Its link delivers at
   * once or when the test flushes it, so the driver keeps no time of its own (`timed: false`: states are shown as
   * they arrive) — a link that takes time is tests/net-fixtures.ts.
   */
  readonly remote?: boolean;
}

/** A client's driver on a new link to `server` (its hello has arrived, unless the link holds its deliveries). */
export function join(server: MatchServer, o: Pick<ServeOptions, "link" | "seat" | "remote"> = {}): { link: Loopback<ClientMessage, ServerMessage>; driver: ReplicaDriver } {
  const link = loopback<ClientMessage, ServerMessage>(o.link);
  const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data, ...(o.remote ? { timed: false } : { server }) });
  server.connect(link.server, o.seat ?? { soldier: server.players[0] ?? -1, operator: true });
  return { link, driver };
}

/** A server for `match` and one client on it. */
export function serve(match: Match | MatchRecipe, o: ServeOptions = {}): Served {
  const { link: linkOptions, seat, remote, ...options } = o;
  const server = new MatchServer(match, options);
  const { link, driver } = join(server, { ...(linkOptions ? { link: linkOptions } : {}), ...(seat ? { seat } : {}), ...(remote ? { remote } : {}) });
  if (linkOptions?.deferred) link.flush();
  return { server, link, driver, replica: driver.sim };
}

/** An event as a sim's listener hears it: its type, its fields, its stamp. */
export interface Heard {
  readonly type: SimEventType;
  readonly payload: SimEventMap[SimEventType];
  readonly tick: number;
  readonly seq: number;
}

/** Every event `sim` hands its listeners from now on, each with its stamp, into the list `into()` gives when it happens. */
export function hear(sim: Sim, into: () => Heard[]): () => void {
  return sim.events.onAny((type, payload, stamp) => void into().push({ type, payload, tick: stamp.tick, seq: stamp.seq }));
}

/** A wire event as `Heard` (the same fields: one compares with the other). */
export const heardOf = (e: WireEvent): Heard => ({ type: e.type, payload: e.payload, tick: e.tick, seq: e.seq });
