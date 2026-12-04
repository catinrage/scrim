/**
 * The datagram lane over real sockets of this machine (docs/plan M8b): a dedicated server with its UDP socket
 * (server/udp-host.ts) beside its WebSocket, and headless clients with one of their own (tools/udp-socket.ts) —
 * the lane comes up, the states travel on it, the server's own conditioner loses some, a client whose datagrams go
 * nowhere plays on the WebSocket, a stranger's datagrams get no answer, a client that roams is followed.
 *
 * The server and the lanes have no clock here: each tick is made by the test, and the lanes' time is the test's
 * to move. What a socket brings is waited for by turns of the event loop, never by a time.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readAnnounce, listeningLine } from "../server/announce";
import { configOf, parseArgs } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { freshToken, listenUdp, type UdpHost } from "../server/udp-host";
import type { ReplicaDriver } from "../src/client/replica-driver";
import { PROBE_SIZE, TOKEN_MOST, writeDatagram } from "../src/net/datagram";
import { LANE, type DatagramSocket } from "../src/net/lane";
import type { DoorEnd } from "../src/server/door";
import type { SeatView } from "../src/server/seat";
import { hashValue } from "../src/sim/hash";
import { TICK_DT } from "../src/sim/types";
import { HeadlessClient, wander, type BotScript } from "../tools/net-client";
import { udpSocket, type UdpClientSocket } from "../tools/udp-socket";
import { stopHosts, testHost, until } from "./net-fixtures";

const NO_LIMIT = { perSecond: 1e9, burst: 1e9 } as const;
const turn = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));
/** Wait for `done()` a number of turns of the event loop at most: what a datagram brings may never come. */
async function soon(done: () => boolean, turns = 60): Promise<boolean> {
  for (let i = 0; i < turns && !done(); i++) await turn();
  return done();
}

/** The lanes' time and their timers: the test's to move. */
class Clock {
  ms = 1000;
  private readonly waiting: { at: number; fn: () => void }[] = [];

  readonly now = (): number => this.ms;

  /** `fn` once `ms` have passed here. */
  readonly later = (fn: () => void, ms: number): (() => void) => {
    const timer = { at: this.ms + ms, fn };
    this.waiting.push(timer);
    return () => void this.waiting.splice(this.waiting.indexOf(timer) >>> 0, 1);
  };

  /** `ms` pass: what was due by then is called, the earliest first. */
  pass(ms: number): void {
    const until = this.ms + ms;
    for (;;) {
      let first = -1;
      for (let i = 0; i < this.waiting.length; i++) if (this.waiting[i]!.at <= until && (first < 0 || this.waiting[i]!.at < this.waiting[first]!.at)) first = i;
      if (first < 0) break;
      const [timer] = this.waiting.splice(first, 1);
      this.ms = Math.max(this.ms, timer!.at);
      timer!.fn();
    }
    this.ms = until;
  }
}

interface Server {
  readonly dedicated: Dedicated;
  readonly udp: UdpHost | null;
  readonly url: string;
  readonly log: string[];
  /** The lanes' time, ms: the test's to move. */
  readonly clock: Clock;
  /** Messages and datagrams the server's sockets have taken. */
  taken(): number;
  seat(name: string): SeatView;
}

const udps: UdpHost[] = [];
const clients: HeadlessClient[] = [];
const sockets: DatagramSocket[] = [];

afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  for (const s of sockets.splice(0)) s.close();
  for (const u of udps.splice(0)) u.stop();
  stopHosts();
});

/** A dedicated server on free ports of this machine, with a datagram socket (`udp: false`: without) that drops `loss` of what it carries. */
async function server(config: Readonly<Record<string, unknown>> = {}, o: { readonly udp?: boolean; readonly loss?: number } = {}): Promise<Server> {
  const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, seed: 7, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const clock = new Clock();
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  let udp: UdpHost | null = null;
  const h = testHost({ origins: made.config.origins, rate: NO_LIMIT, onLink: (end, peer) => dedicated.open((udp ? udp.wrap(end, { peerAddress: peer.address, gated: true }) : end) as unknown as DoorEnd, peer.address, peer.address) });
  if (o.udp !== false) {
    udp = await listenUdp({ port: 0, hostname: "127.0.0.1", now: clock.now, ...(o.loss !== undefined ? { loss: o.loss } : {}) });
    udps.push(udp);
  }
  const made2 = udp;
  return {
    dedicated,
    udp: made2,
    url: h.url,
    log,
    clock,
    taken: () => h.host.traffic.received + (made2?.traffic.received ?? 0),
    seat(name) {
      const seat = dedicated.match.joined.find((s) => s.name === name);
      if (!seat) throw new Error(`No client "${name}" on the server`);
      return seat;
    },
  };
}

interface Client {
  readonly c: HeadlessClient;
  readonly driver: ReplicaDriver;
  readonly socket: UdpClientSocket | null;
}

/** A client joined to `s` and in the match, with a datagram socket of its own (`socket`: another; null: none). */
async function join(s: Server, name: string, socket?: DatagramSocket | null): Promise<Client> {
  const mine = socket === undefined ? udpSocket("127.0.0.1") : null;
  const given = socket === undefined ? mine : socket;
  if (given) sockets.push(given);
  const c = await HeadlessClient.join(s.url, name, { env: { timed: false, now: s.clock.now, later: s.clock.later, ...(given ? { datagrams: () => given } : {}) } });
  clients.push(c);
  c.enter();
  await until(() => c.you >= 0, `${name}'s seat`);
  return { c, driver: c.driver as unknown as ReplicaDriver, socket: mine };
}

/** One tick of the server and its clients, in step (tests/net-fixtures.ts `round`, with datagrams): true when every client was shown the tick. */
async function round(s: Server, plays: readonly (readonly [Client, BotScript?])[]): Promise<boolean> {
  const match = s.dedicated.match;
  const want = s.taken() + plays.length;
  for (const [client, play] of plays) client.c.advance(TICK_DT, play);
  await soon(() => s.taken() >= want);
  s.dedicated.advance(TICK_DT);
  const tick = match.sim.state.tick;
  return soon(() => plays.every(([client]) => client.c.sim.state.tick === tick));
}

const same = (s: Server, client: Client): boolean => hashValue(client.c.sim.state) === hashValue(s.dedicated.match.heldBy(s.seat(client.c.name)));

describe("the datagram lane over real sockets", () => {
  test("comes up for each client as it joins: the states then travel as datagrams, each replica is what its server holds that it has, and the WebSocket carries only what must arrive", async () => {
    // Arrange
    const s = await server({ bots: "2v2", maxPlayers: 4 });
    const a = await join(s, "Ada");
    const b = await join(s, "Bo");
    await until(() => a.driver.lane()?.datagrams === true && b.driver.lane()?.datagrams === true, "both lanes");
    expect(s.udp!.hub.size).toBe(2);
    const plays = [
      [a, wander(1)],
      [b, wander(2)],
    ] as const;

    // Act: five seconds of play, in step.
    const before = { ws: s.dedicated.match.joined.length, sent: s.udp!.traffic.sent };
    let shown = 0;
    const wrong: number[] = [];
    for (let t = 0; t < 320; t++) {
      if (!(await round(s, plays))) continue;
      shown++;
      if (!same(s, a) || !same(s, b)) wrong.push(t);
    }

    // Assert
    expect(wrong).toEqual([]);
    expect(shown).toBeGreaterThan(310);
    // Two states a tick went out as datagrams, and the clients' commands came in as datagrams.
    expect(s.udp!.traffic.sent - before.sent).toBeGreaterThanOrEqual(640);
    expect(a.driver.lane()!.taken).toBeGreaterThanOrEqual(320);
    expect(a.socket!.sent).toBeGreaterThanOrEqual(320);
    expect([a.driver.states.skipped, a.driver.states.stale]).toEqual([0, 0]);
    // The server took every tick's commands of both.
    expect([s.dedicated.match.commandsOf(s.seat("Ada"))!.held, s.dedicated.match.commandsOf(s.seat("Bo"))!.held]).toEqual([0, 0]);
    expect(s.udp!.hub.counts.strangers).toBe(0);
  }, 120_000);

  test("with the server's own conditioner dropping a fifth of the datagrams each way, a replica that holds the newest state is what its server holds that it has, and the match goes on", async () => {
    const s = await server({ bots: "2v2", maxPlayers: 4 }, { loss: 0.2 });
    const a = await join(s, "Ada");
    // (Its probes are dropped as often as anything: a few of them, and the lane is up.)
    for (let i = 0; i < 40 && a.driver.lane()?.datagrams !== true; i++) {
      s.clock.pass(LANE.PROBE_EVERY);
      await soon(() => a.driver.lane()?.datagrams === true, 20);
    }
    expect(a.driver.lane()?.datagrams).toBe(true);
    let shown = 0;
    const wrong: number[] = [];
    for (let t = 0; t < 480; t++) {
      // (The lanes' time moves as the match's does: a tick a round.)
      s.clock.pass(16);
      s.udp!.hub.tick();
      if (!(await round(s, [[a, wander(3)]]))) continue;
      shown++;
      if (!same(s, a)) wrong.push(t);
    }
    expect(wrong).toEqual([]);
    // About four states in five arrived; the rest were passed over, and nothing waited for them.
    expect(shown).toBeGreaterThan(300);
    expect(shown).toBeLessThan(450);
    expect(a.driver.states.skipped).toBeGreaterThan(30);
    expect(s.udp!.traffic.dropped).toBeGreaterThan(100);
    // The lane is still up, and knows it loses.
    expect(a.driver.lane()!.datagrams).toBe(true);
    expect(a.c.lost).toBeNull();
  }, 120_000);

  test("a client whose datagrams go nowhere plays on the WebSocket, and its link says so", async () => {
    const s = await server({ bots: "2v2", maxPlayers: 4 });
    // A socket that sends into the void and hears nothing: a network that blocks UDP.
    let probes = 0;
    const blocked: DatagramSocket = { open: () => undefined, send: () => void probes++, receive: () => undefined, close: () => undefined };
    const a = await join(s, "Ada", blocked);
    let shown = 0;
    for (let t = 0; t < 200; t++) {
      // (Time passes for the lane: it probes, and gives up probing often.)
      s.clock.pass(50);
      if (await round(s, [[a, wander(4)]])) shown++;
      if (!same(s, a)) throw new Error(`tick ${t}: the replica is not what the server holds`);
    }
    expect(shown).toBe(200);
    expect(probes).toBeGreaterThan(8);
    expect(a.driver.lane()).toMatchObject({ datagrams: false, sent: probes, taken: 0 });
    expect(s.udp!.traffic.received).toBe(0);
    expect(s.dedicated.match.commandsOf(s.seat("Ada"))!.held).toBe(0);
  }, 120_000);

  test("a server with no datagram socket: the client asks, nobody answers, and it plays on the WebSocket", async () => {
    const s = await server({ bots: "2v2", maxPlayers: 4 }, { udp: false });
    const a = await join(s, "Ada");
    for (let t = 0; t < 100; t++) {
      s.clock.pass(50);
      expect(await round(s, [[a, wander(5)]])).toBe(true);
    }
    expect(same(s, a)).toBe(true);
    expect(a.driver.lane()).toMatchObject({ datagrams: false, sent: 0 });
    expect(a.socket!.sent).toBe(0);
  }, 60_000);

  test("a stranger's datagrams — anything at all, and probes with tokens nobody has — get no answer and change nothing", async () => {
    const s = await server({ bots: "2v2", maxPlayers: 4 });
    const a = await join(s, "Ada");
    await until(() => a.driver.lane()?.datagrams === true, "the lane");
    // Arrange: a socket of its own, that hears whatever the server sends it.
    let answers = 0;
    const stranger = await Bun.udpSocket({ connect: { hostname: "127.0.0.1", port: s.udp!.port }, socket: { data: () => void answers++ } });
    const before = s.udp!.traffic.sent;

    // Act
    let sent = 0;
    for (let k = 0; k < 300; k++) {
      const junk = new Uint8Array(1 + ((k * 37) % 300)).map((_, i) => (k * 31 + i * 7) & 0xff);
      if (k % 2 === 0) junk[0] = 0xa0 | (k % 16);
      stranger.send(junk);
      stranger.send(writeDatagram(1, false, 1 + ((k * 2654435761) % (TOKEN_MOST - 1)), k + 1, null, null, PROBE_SIZE)!);
      sent += 2;
      // (A few at a time: a socket's buffer holds so many.)
      if (k % 8 === 7) await soon(() => s.udp!.hub.counts.strangers >= sent, 200);
    }
    await soon(() => s.udp!.hub.counts.strangers >= sent, 400);

    // Assert
    expect(s.udp!.hub.counts.strangers).toBe(sent);
    await soon(() => false, 20);
    expect(answers).toBe(0);
    expect(s.udp!.traffic.sent).toBe(before);
    stranger.close();
    // And the match goes on for the one who is no stranger.
    expect(await round(s, [[a, wander(6)]])).toBe(true);
    expect(same(s, a)).toBe(true);
  }, 60_000);

  test("a client that roams — its datagrams come from another port — is followed, and plays on", async () => {
    const s = await server({ bots: "2v2", maxPlayers: 4 });
    const a = await join(s, "Ada");
    await until(() => a.driver.lane()?.datagrams === true, "the lane");
    for (let t = 0; t < 40; t++) await round(s, [[a, wander(7)]]);
    const lane = s.udp!.hub as unknown as { ends: Map<number, { address: { port: number } | null; moved: number }> };
    const end = [...lane.ends.values()][0]!;
    const from = end.address!.port;

    // Act: another socket, another port; the match goes on.
    a.socket!.roam();
    await until(() => a.socket!.ready, "the new socket");
    let shown = 0;
    for (let t = 0; t < 120; t++) if (await round(s, [[a, wander(7)]])) shown++;

    // Assert
    expect(end.address!.port).not.toBe(from);
    expect(end.moved).toBe(1);
    expect(shown).toBeGreaterThan(115);
    expect(same(s, a)).toBe(true);
    expect(a.driver.lane()!.datagrams).toBe(true);
  }, 60_000);
});

describe("the datagram lane's options", () => {
  test("the same port's number as the WebSocket's by default; another, or none; a share to drop on purpose; what a state is made against", () => {
    const of = (...args: string[]) => configOf(undefined, parseArgs(args).values);
    expect(of().config).toMatchObject({ udp: 0, udpLoss: 0, bases: "expected" });
    expect(of("--udp=5001", "--udp-loss=0.05", "--bases=acknowledged").config).toMatchObject({ udp: 5001, udpLoss: 0.05, bases: "acknowledged" });
    expect(of("--udp=off").config.udp).toBeNull();
    expect(configOf({ udp: "off" }).config.udp).toBeNull();
    expect(configOf({ udp: false, udpLoss: 0.5 }).config).toMatchObject({ udp: null, udpLoss: 0.5 });
    expect(of("--udp=70000").errors.join()).toContain("udp");
    expect(of("--udp-loss=2").errors.join()).toContain("udpLoss");
    expect(of("--bases=guessed").errors.join()).toContain("bases");
  });

  test("the server tells whoever started it its datagram port; a token is 48 bits of the system's dice, never 0", () => {
    const line = listeningLine({ port: 4477, addresses: ["192.168.1.20"], udp: 4477 });
    expect(readAnnounce(line)).toEqual({ listening: { port: 4477, addresses: ["192.168.1.20"], udp: 4477 } });
    expect(readAnnounce(listeningLine({ port: 4477, addresses: [] }))).toEqual({ listening: { port: 4477, addresses: [] } });
    expect(readAnnounce('scrim-server listening {"port":4477,"addresses":[],"udp":"x"}')).toEqual({ listening: { port: 4477, addresses: [] } });
    const tokens = new Set(Array.from({ length: 2000 }, freshToken));
    expect(tokens.size).toBe(2000);
    for (const token of tokens) expect(Number.isInteger(token) && token >= 1 && token <= TOKEN_MOST).toBe(true);
    expect([...tokens].some((token) => token > 2 ** 40)).toBe(true);
  });
});
