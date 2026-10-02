/**
 * The client's timing over a real socket (client/net/timeline.ts on
 * net/ws-link.ts, against server/dedicated.ts behind server/ws-host.ts): a
 * client whose driver keeps time of its own joins a dedicated server on this
 * machine through a WebSocket, is seated, and plays.
 *
 * **No clock of the machine's is read.** Time is the test's (`World.ms`): the
 * client's driver is handed it as its clock, the server is fed it a
 * millisecond at a time, and a millisecond passes only once everything the
 * socket carries has arrived — what was sent is waited for, never slept for.
 * The way there and back is the test's too: the client's end of the socket
 * stands behind a delay line (`Delayed`) that holds every message `EACH`
 * milliseconds of that same clock, each way. So the latency the client
 * measures is the one that was set, on a machine of any speed and however
 * busy, and what is asked of it is exact: the clocks find the set round trip,
 * the world is shown a little behind the server, every command is there for
 * its tick, and the player's own soldier is predicted. (The only limits by
 * the machine's clock are how long one delivery and the whole test may take:
 * `DELIVERY_MS`, the test's timeout — far beyond a busy machine's.)
 *
 * What the timing does on links that jitter and lose, to the millimetre, is
 * tests/net-timing.test.ts (links with a clock of their own, no socket).
 *
 * One more check runs **on the machine's own clock** — the server's ticks as
 * real time makes them, the client's frames sixty a second, the driver on
 * `performance.now()`: what a player's page does. Its numbers are the
 * machine's, and a machine busy with other work stalls it, so it is run on
 * request only (`SCRIM_REAL_TIME=1 bun test tests/net-socket-timing.test.ts`,
 * on a quiet machine); the merge gate never asks.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { JoinLink } from "../src/client/join/join";
import type { Closing, Lane } from "../src/net/link";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import { wsClient, type WsClientEnd } from "../src/net/ws-link";
import { HeadlessClient, wander, type BotScript } from "../tools/net-client";
import { stopHosts, testServer, until, type TestServer } from "./net-fixtures";

type Up = ClientMessage | JoinMessage;
type Down = ServerMessage | RefusedMessage;

/** Each way of the link, ms of the test's clock: a round trip of 60. */
const EACH = 30;
const FRAME_MS = 1000 / 60;
/**
 * How long one delivery over the socket is waited for, by the machine's clock, before the test gives up: a message
 * that never came, not a slow machine — a socket on this machine hands a message over in well under a millisecond.
 */
const DELIVERY_MS = 30_000;

const clients: HeadlessClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

interface Held<M> {
  readonly due: number;
  readonly message: M;
  readonly lane: Lane;
}

/**
 * The client's end of a socket behind a delay of the test's own: what the client sends sets out on the socket `each`
 * ms later (`depart`), and what the socket brings is handed to the client `each` ms after it came (`arrive`) — by the
 * clock it is given, in the order it was sent.
 */
class Delayed implements JoinLink {
  private readonly up: Held<Up>[] = [];
  private readonly down: Held<Down>[] = [];
  private handler: ((message: Down, lane: Lane) => void) | null = null;

  constructor(
    /** The socket. */
    readonly end: WsClientEnd<Up, Down>,
    private readonly each: number,
    private readonly now: () => number,
  ) {
    end.receive((message, lane) => void this.down.push({ due: this.now() + this.each, message, lane }));
  }

  get open(): boolean {
    return this.end.open;
  }

  get connected(): boolean {
    return this.end.connected;
  }

  send(message: Up, lane: Lane = "reliable"): void {
    this.up.push({ due: this.now() + this.each, message, lane });
  }

  receive(handler: (message: Down, lane: Lane) => void): void {
    this.handler = handler;
  }

  onClose(handler: (why: Closing) => void): void {
    this.end.onClose(handler);
  }

  close(why?: Closing): void {
    this.up.length = this.down.length = 0;
    this.end.close(why);
  }

  /** What has waited its time sets out on the socket. */
  depart(): void {
    const now = this.now();
    while (this.up.length > 0 && this.up[0]!.due <= now) {
      const held = this.up.shift()!;
      this.end.send(held.message, held.lane);
    }
  }

  /** What has waited its time is handed to the client. */
  arrive(): void {
    const now = this.now();
    while (this.handler && this.down.length > 0 && this.down[0]!.due <= now) {
      const held = this.down.shift()!;
      this.handler(held.message, held.lane);
    }
  }
}

/** A dedicated server behind a real socket and one client of it, on the test's own clock (see the header). */
class World {
  /** The time, ms: the server's, the link's and the client's. */
  ms = 0;
  line: Delayed | null = null;
  client: HeadlessClient | null = null;
  /** What the client's player does, and what is noted after each of its frames. */
  script: BotScript | undefined;
  drawn: ((client: HeadlessClient) => void) | null = null;
  private nextFrame = 0;

  constructor(readonly s: TestServer) {}

  /**
   * A millisecond passes: what the client sent a way's time ago reaches the server, the server makes the ticks now
   * due, what it sent reaches the client's end of the socket, what came a way's time ago is handed to the client, and
   * the client draws its frame when one is due. Each delivery is waited for before the clock moves on.
   */
  async step(): Promise<void> {
    this.ms += 1;
    const { s, line } = this;
    if (line) {
      line.depart();
      await until(() => !line.open || s.host.traffic.received >= line.end.stats.sent, "what the client sent to reach the server", DELIVERY_MS);
    }
    s.dedicated.advance(0.001);
    if (line) {
      await until(() => !line.open || line.end.stats.received >= s.host.traffic.sent, "what the server sent to reach the client", DELIVERY_MS);
      line.arrive();
    }
    const client = this.client;
    if (!client || this.ms < this.nextFrame) return;
    client.advance(FRAME_MS / 1000, this.script);
    this.nextFrame += FRAME_MS;
    this.drawn?.(client);
  }

  async run(ms: number): Promise<void> {
    for (const end = this.ms + ms; this.ms < end; ) await this.step();
  }

  /** A client joins as `name`: its hello goes up and the server's comes down, each a way's time. */
  async join(name: string): Promise<HeadlessClient> {
    let failed: unknown = null;
    const now = (): number => this.ms;
    const link = (url: string): JoinLink => (this.line = new Delayed(wsClient<Up, Down>(url), EACH, now));
    // (No wait of the join's is timed by the machine's clock: the test's own steps bound it.)
    const env = { timed: true, now, later: () => () => {}, link };
    HeadlessClient.join(this.s.url, name, { env }).then(
      (c) => void (this.client = c),
      (err: unknown) => void (failed = err ?? new Error("the join failed")),
    );
    for (let i = 0; !this.client && !failed && i < 2000; i++) await this.step();
    const client = this.client;
    if (!client) throw failed ?? new Error("The server's hello never came");
    clients.push(client);
    this.nextFrame = this.ms + FRAME_MS;
    return client;
  }
}

describe("a client that keeps time, over a real socket, on the test's own clock", () => {
  test("it finds the round trip that was set, shows the world a little behind the server, has every command there for its tick, and predicts its own soldier", async () => {
    // (Nobody dies of it: what is asked here is the clocks and the player's own body, whatever the fight does.)
    const s = testServer({ bots: "2v2", maxPlayers: 2, mode: "tdm", rules: { godMode: true } });
    const w = new World(s);
    const match = s.dedicated.match;
    const c = await w.join("Ada");
    // The hello took its way down, and the client's own hello its way up before it: a round trip, to the millisecond.
    expect(w.ms).toBeGreaterThanOrEqual(2 * EACH);
    expect(w.ms).toBeLessThanOrEqual(2 * EACH + 2);
    c.enter();
    w.script = wander(3);
    let frames = 0;
    let alive = 0;
    let predicted = 0;
    w.drawn = () => {
      frames++;
      if (!c.me?.alive) return;
      alive++;
      if (c.driver.own?.predicted) predicted++;
    };
    await w.run(1000);
    const commands = match.commandsOf(s.seat("Ada"))!;
    // Its clock starts ten ticks ahead of the hello's — more than this link needs —, so the ticks between its first
    // command's arrival and the tick that command was for went without one. Nobody was at the controls yet.
    const atFirst = commands.held;
    expect(atFirst).toBeLessThan(10);
    await w.run(3000);
    expect(c.lost).toBeNull();
    expect(c.you).toBeGreaterThanOrEqual(0);
    expect(frames).toBe(240);
    const net = c.driver.net!()!;
    // The clocks found each other: the round trip is the one that was set (and the quickest command waited no frame).
    expect(net.ping).toBeGreaterThan(2 * EACH - 2);
    expect(net.ping).toBeLessThan(2 * EACH + 8);
    // Every state came, a tick apart, none late: the world is shown two ticks behind the server's clock as seen from
    // here — the way down (two ticks) and those two behind the server itself.
    expect(net.states).toBeGreaterThanOrEqual(63);
    expect(net.jitter).toBeLessThan(2);
    expect(net.behind).toBeLessThan(34);
    const behind = match.sim.state.tick - c.sim.state.tick;
    expect(behind).toBeGreaterThanOrEqual(3);
    expect(behind).toBeLessThanOrEqual(5);
    // Its commands were stamped far enough ahead: none came after its tick, and from its first second on no tick went
    // without (each message repeats the two ticks before: two copies of every command were dropped as seen).
    expect(commands.late).toBe(0);
    expect(commands.held).toBe(atFirst);
    expect(commands.refused).toBe(0);
    expect(commands.copies).toBeGreaterThan(400);
    expect(commands.ack).toBeGreaterThanOrEqual(match.steps - 1);
    expect(net.held).toBe(0);
    // Ahead of the server's clock as seen from here by the round trip, a frame's wait and a little: 5 to 7 ticks.
    expect(net.lead).toBeGreaterThan(2 * EACH + 8);
    expect(net.lead).toBeLessThan(2 * EACH + 50);
    // The player's own soldier is predicted from the frame it is seated, and what the server answers agrees.
    expect(alive).toBeGreaterThan(200);
    expect(predicted).toBe(alive);
    expect(net.exact).toBeGreaterThan(0.95);
  }, 120_000);
});

/** The next turn of the event loop: what the sockets brought meanwhile has been handed over. */
const turn = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

describe("a client that keeps time, over a real socket, on the machine's own clock (SCRIM_REAL_TIME=1)", () => {
  test.skipIf(process.env.SCRIM_REAL_TIME !== "1")(
    "it finds the server's clock, shows the world a little behind it, and its own soldier is predicted — its commands in time",
    async () => {
      const s = testServer({ bots: "2v2", maxPlayers: 2, mode: "tdm", rules: { godMode: true } });
      const c = await HeadlessClient.join(s.url, "Ada", { env: { timed: true } });
      clients.push(c);
      c.enter();
      const script = wander(3);
      const match = s.dedicated.match;
      const start = performance.now();
      let server = start;
      let frame = start;
      let frames = 0;
      let predicted = 0;
      let alive = 0;
      while (performance.now() - start < 3000) {
        await turn();
        const now = performance.now();
        // The server's clock: real time, fed as it passes (its ticks made as they fall due).
        s.dedicated.advance((now - server) / 1000);
        server = now;
        if (now - frame < FRAME_MS) continue;
        c.advance((now - frame) / 1000, script);
        frame = now;
        frames++;
        if (c.me?.alive) {
          alive++;
          if (c.driver.own?.predicted) predicted++;
        }
      }
      expect(c.lost).toBeNull();
      expect(c.you).toBeGreaterThanOrEqual(0);
      const net = c.driver.net!()!;
      const ticks = match.sim.state.tick;
      // (A quiet machine's numbers: see the header.)
      expect(ticks).toBeGreaterThan(150);
      expect(ticks - c.sim.state.tick).toBeGreaterThanOrEqual(1);
      expect(ticks - c.sim.state.tick).toBeLessThan(16);
      expect(net.states).toBeGreaterThan(50);
      // This machine's own socket: a round trip of a few milliseconds.
      expect(net.ping).toBeLessThan(40);
      expect(alive).toBeGreaterThan(frames / 2);
      expect(predicted / alive).toBeGreaterThan(0.9);
      expect(net.exact).toBeGreaterThan(0.8);
      const commands = match.commandsOf(s.seat("Ada"))!;
      expect(commands.ack).toBeGreaterThan(ticks - 20);
      expect(commands.held).toBeLessThan(ticks * 0.1);
    },
    20_000,
  );
});
