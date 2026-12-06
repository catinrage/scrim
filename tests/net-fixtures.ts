/**
 * Real sockets on this machine, for the tests of the WebSocket link and of a
 * server behind it (not a test file itself): a host on a port of the
 * system's choosing, and the way to wait for what a socket brings — a later
 * turn of the event loop, never a fixed sleep.
 */
import { configOf } from "../server/config";
import { Dedicated, type DedicatedOptions } from "../server/dedicated";
import { listenWs, type Peer, type WsHost, type WsHostOptions, type WsServerEnd } from "../server/ws-host";
import { DEFAULT_ORIGINS, type DoorEnd } from "../src/server/door";
import type { SeatView } from "../src/server/seat";
import { TICK_DT } from "../src/sim/types";
import type { BotScript, HeadlessClient } from "../tools/net-client";

/** The next turn of the event loop: what the sockets brought meanwhile has been handed over. */
const turn = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

/** Wait until `done()` holds (asked every turn of the event loop); throws, saying `what`, after `ms`. */
export async function until(done: () => boolean, what = "what was waited for", ms = 5000): Promise<void> {
  const t0 = performance.now();
  while (!done()) {
    if (performance.now() - t0 > ms) throw new Error(`Timed out after ${ms} ms waiting for ${what}`);
    await turn();
  }
}

/** A few turns of the event loop, and a moment: what is on its way between two sockets of this process has arrived. */
export async function settle(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export interface TestHost {
  readonly host: WsHost;
  readonly url: string;
  /** Every link that opened, in order, with where it came from. */
  readonly links: { readonly end: WsServerEnd; readonly peer: Peer }[];
}

const hosts: WsHost[] = [];

/** A host on a free port of this machine; `onLink` hears each link as well as `links` keeps it. */
export function testHost(o: Partial<WsHostOptions> = {}): TestHost {
  const links: TestHost["links"] = [];
  const host = listenWs({
    port: 0,
    hostname: "127.0.0.1",
    origins: DEFAULT_ORIGINS,
    ...o,
    onLink: (end, peer) => {
      links.push({ end, peer });
      o.onLink?.(end, peer);
    },
  });
  hosts.push(host);
  return { host, url: `ws://127.0.0.1:${host.port}`, links };
}

/** Stop every host a test made (a test file's `afterEach`). */
export function stopHosts(): void {
  for (const host of hosts.splice(0)) host.stop();
}

/** A dedicated server on a free port of this machine, with no clock: a test makes its ticks (`round`, or `dedicated.advance`). */
export interface TestServer {
  readonly dedicated: Dedicated;
  readonly host: WsHost;
  readonly url: string;
  /** Every line of its log. */
  readonly log: string[];
  /** The seat of the client that joined as `name` (it must be there). */
  seat(name: string): SeatView;
  /** Every link that opened, in order, with where it came from. */
  readonly links: TestHost["links"];
}

/** The socket under a server's end of a link is cut, as a cable pulled: no close frame, the client hears its socket's 1006. */
export function cut(end: WsServerEnd): void {
  // (The host's socket, as Bun keeps it: a test reaches under the end for what no server does on purpose.)
  (end as unknown as { readonly socket: { terminate(): void } }).socket.terminate();
}

/** A test's clients play faster than the clock: no rate a real client keeps to holds them (the limit itself: tests/net-ws.test.ts). */
const NO_LIMIT = { perSecond: 1e9, burst: 1e9 } as const;

/**
 * A server as `bun run server` makes one (server/dedicated.ts behind server/ws-host.ts): its configuration is the
 * defaults under `config`, a configuration file's content (`{ bots: "3v3", maxPlayers: 4 }`).
 */
export function testServer(config: Readonly<Record<string, unknown>> = {}, host: Partial<WsHostOptions> = {}, dedicatedOpts: Partial<DedicatedOptions> = {}): TestServer {
  const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, seed: 7, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), ...dedicatedOpts });
  const h = testHost({ origins: made.config.origins, rate: NO_LIMIT, fetch: (req) => dedicated.downloadPack(req) ?? dedicated.downloadMap(req), ...host, onLink: (end, peer) => dedicated.open(end as unknown as DoorEnd, peer.address) });
  return {
    dedicated,
    host: h.host,
    url: h.url,
    log,
    links: h.links,
    seat(name) {
      const seat = dedicated.match.joined.find((s) => s.name === name);
      if (!seat) throw new Error(`No client "${name}" on the server (${dedicated.match.joined.map((s) => s.name).join(", ")})`);
      return seat;
    },
  };
}

/**
 * One tick of a server and its clients, in step: each client's own tick first — its script's command goes out, and
 * is waited for (one that watches sends none) —, then the server's tick, then every client whose player is in the match
 * — or that watches it — is shown it. So what a
 * test reads after a round is the same on both ends of every socket, tick after tick, on a machine of any speed.
 */
export async function round(server: TestServer, clients: readonly (readonly [HeadlessClient, BotScript?])[]): Promise<void> {
  const match = server.dedicated.match;
  // (One that watches commands nobody: it sends nothing a tick — net/protocol.ts "Watching".)
  const want = server.host.traffic.received + clients.filter(([c]) => !c.driver.watcher).length;
  for (const [client, play] of clients) client.advance(TICK_DT, play);
  await until(() => server.host.traffic.received >= want, "the clients' commands");
  server.dedicated.advance(TICK_DT);
  const tick = match.sim.state.tick;
  await until(() => clients.every(([c]) => (c.you < 0 && !c.driver.watcher) || c.sim.state.tick === tick || c.lost !== null), `tick ${tick} at every client`);
}
