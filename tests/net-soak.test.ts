/**
 * A server's soak (docs/plan M8a: "a server soak of ten minutes with ten bot
 * clients stays within its tick budget and does not grow in memory").
 *
 * Two of them:
 *
 * - **the soak itself** — the real server process on a real port, in real
 *   time, ten clients that play, ten minutes (tools/net-soak.ts). It takes
 *   ten minutes of the clock, so it runs when asked for:
 *
 *     SCRIM_SOAK=1 bun test tests/net-soak.test.ts          (SCRIM_SOAK_MINUTES=2 for a shorter one)
 *
 * - **every time, a short one in step** (no clock: tests/net-fixtures.ts
 *   `round`): ten clients through half a minute of the match, after which
 *   nothing a client could make the server keep has grown — no command waits
 *   beyond the next tick, no client is forgotten or left over — and a tick
 *   costs a small share of its period.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { TICK_MS } from "../server/loop";
import { HeadlessClient, wander, type BotScript } from "../tools/net-client";
import { soak } from "../tools/net-soak";
import { round, stopHosts, testServer, until } from "./net-fixtures";

const clients: HeadlessClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

describe("a server under ten clients", () => {
  test("half a minute in step: nothing waits, nothing is left over, and a tick costs a small share of its period", async () => {
    // Disable reconnect seat holding here so simultaneous 10-socket teardown on Windows loopback releases every seat immediately.
    const s = testServer({ bots: "5v5", maxPlayers: 10, reconnectTime: 0 });
    const plays: [HeadlessClient, BotScript][] = [];
    for (let i = 0; i < 10; i++) {
      const c = await HeadlessClient.join(s.url, `Bot ${i + 1}`, { env: { timed: false } });
      clients.push(c);
      c.enter();
      plays.push([c, wander(i + 1)]);
    }
    await until(() => plays.every(([c]) => c.you >= 0), "ten seats");
    const match = s.dedicated.match;
    // Every seat a player's: the ten bots gave their places.
    expect([match.sim.state.soldiers.length, match.sim.state.soldiers.filter((x) => x.isBot).length]).toEqual([10, 0]);
    const TICKS = 64 * 30;
    /** The most commands any client had waiting after a tick. */
    let deepest = 0;
    for (let t = 0; t < TICKS; t++) {
      await round(s, plays);
      for (const seat of match.joined) deepest = Math.max(deepest, match.commandsOf(seat)!.depth);
    }
    expect(match.sim.state.tick).toBe(TICKS);
    // Each tick took the commands stamped for it, of every client: none held its last, and none had more than the next waiting.
    expect(match.joined.map((seat) => match.commandsOf(seat)!.held)).toEqual(Array.from({ length: 10 }, () => 0));
    expect(deepest).toBeLessThanOrEqual(1);
    expect([match.clients, plays.filter(([c]) => c.lost !== null).length]).toEqual([10, 0]);
    // Every client's replica is at the server's tick, and holds its own soldier.
    expect(plays.every(([c]) => c.sim.state.tick === TICKS && c.me !== undefined)).toBe(true);
    // They leave: every seat is a bot's again, and the server keeps nothing of them.
    for (const [c] of plays) c.leave();
    await until(() => match.clients === 0, "ten leaves");
    expect([match.sim.state.soldiers.length, match.sim.state.soldiers.filter((x) => x.isBot).length]).toEqual([10, 10]);
    expect(s.host.links).toBe(0);
    // What a tick of the server costs with ten clients on it, measured apart from the sockets: well inside its period.
    // (Told to run on: nobody plays it here, and its ticks are what is timed.)
    const again = testServer({ bots: "5v5", maxPlayers: 10, idle: "run" });
    for (let i = 0; i < 300; i++) again.dedicated.advance(TICK_MS / 1000);
    const t0 = performance.now();
    for (let i = 0; i < 640; i++) again.dedicated.advance(TICK_MS / 1000);
    expect((performance.now() - t0) / 640).toBeLessThan(TICK_MS / 2);
  }, 120_000);

  const minutes = Number(process.env.SCRIM_SOAK_MINUTES ?? 10);
  test.skipIf(process.env.SCRIM_SOAK !== "1")(
    `the soak: ${minutes} minutes, ten clients, the real process — within its tick budget, every client kept, no growth`,
    async () => {
      const lines: string[] = [];
      const result = await soak({ minutes, clients: 10, bots: "5v5", port: 4590 + Math.floor(Math.random() * 400), log: (line) => (lines.push(line), console.log(line)) });
      console.log(JSON.stringify({ ...result, samples: result.samples.length }));
      expect(result.problems).toEqual([]);
      expect(result.ownOver).toBe(0);
      expect(result.lost).toBe(0);
    },
    (minutes + 2) * 60_000,
  );
});
