/**
 * The client's timing over a real socket (client/net/timeline.ts on
 * net/ws-link.ts, against server/dedicated.ts): a client whose driver keeps
 * time of its own joins a dedicated server on this machine, and both run on
 * real time for a few seconds — the server's ticks as its loop makes them,
 * the client's frames sixty a second. The numbers are a busy machine's, so
 * what is asked of them is loose: that the clocks find each other, the world
 * is shown a little behind the server, the commands come in time, and the
 * player's own soldier is predicted and mostly exact. (What the timing does,
 * to the millimetre, is tests/net-timing.test.ts on links with a clock of
 * their own.)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { HeadlessClient, wander } from "../tools/net-client";
import { stopHosts, testServer } from "./net-fixtures";

const clients: HeadlessClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

/** The next turn of the event loop: what the sockets brought meanwhile has been handed over. */
const turn = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

describe("a client that keeps time, over a real socket", () => {
  test("it finds the server's clock, shows the world a little behind it, and its own soldier is predicted — its commands in time", async () => {
    const s = testServer({ bots: "2v2", maxPlayers: 2, mode: "tdm" });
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
      if (now - frame < 1000 / 60) continue;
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
    expect(ticks).toBeGreaterThan(120);
    // The world is shown, a little behind: within a third of a second of the server's own tick.
    expect(ticks - c.sim.state.tick).toBeGreaterThanOrEqual(1);
    expect(ticks - c.sim.state.tick).toBeLessThan(22);
    expect(net.states).toBeGreaterThan(30);
    // This machine's own socket: a round trip of a few milliseconds.
    expect(net.ping).toBeLessThan(60);
    // The player's own soldier is predicted while it stands, and what the server answers mostly agrees.
    expect(alive).toBeGreaterThan(frames / 3);
    expect(predicted / alive).toBeGreaterThan(0.9);
    expect(net.exact).toBeGreaterThan(0.7);
    // Its commands came for their ticks: the server held the soldier's last for a small share of them at most.
    const commands = match.commandsOf(s.seat("Ada"))!;
    expect(commands.ack).toBeGreaterThan(ticks - 30);
    expect(commands.held).toBeLessThan(ticks * 0.4);
  }, 20_000);
});
