/**
 * Late commands are run, not dropped (server/command-buffer.ts, as CS runs a player's usercmds; the owner, 2026-10-07:
 * "when ping is high … even the client's own things feel slow"). On one stream — a WebSocket, where a lost segment
 * holds up everything behind it for a round trip and more — a player's commands come in bursts: the server waits for
 * them and runs them as they come, a few a tick, so the player's own prediction is what the server does.
 *
 * - **one stream, 2 % loss, ping 250 and 400**: (almost) no tick runs on a held command, the prediction is exact on
 *   95 % of the states and more, and no press of the player's is taken back or heard twice in 30 s. (Measured before:
 *   31 % and 43 % of the ticks held, 68 % and 57 % exact, 8 and 12 presses taken back.)
 * - **datagrams**: nothing changes — each tick runs its own commands on time, one a tick; nothing waits.
 * - **a burst gains nothing**: a client that holds its commands back and sends them all at once (and more, far ahead)
 *   has them run a few a tick, never more than the ticks made, and its soldier ends where an honest one's does —
 *   never ahead of it on the way.
 */
import { describe, expect, test } from "bun:test";
import type { LagOptions } from "../src/client/net/lag";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { AHEAD_MOST, CATCH_UP_MOST } from "../src/server/command-buffer";
import { MatchServer } from "../src/server/match-server";
import { idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { busy, playHands, type HandsResult } from "./hands-fixtures";
import { NetWorld } from "./lag-fixtures";

const KINDS = ["shot", "reload", "switch", "throw"] as const;
const sum = (r: HandsResult, key: "never" | "twice" | "late"): number => KINDS.reduce((n, kind) => n + r.heard[kind]![key], 0);

describe("one stream that loses 2 %: the late commands run, and the player's own prediction is the server's", () => {
  for (const [name, lag] of [
    ["ping 250 ± 20", { ping: 250, jitter: 20, loss: 0.02 }],
    ["ping 400 ± 40", { ping: 400, jitter: 40, loss: 0.02 }],
  ] as const) {
    test(`${name}: almost no tick held, the prediction exact on 95 % of the states and more, no press taken back or heard twice in 30 s`, () => {
      const r = playHands(lag, 30);
      expect(r.held / r.ticks).toBeLessThan(0.01);
      expect(r.net!.exact).toBeGreaterThanOrEqual(0.95);
      expect([sum(r, "never"), sum(r, "twice"), sum(r, "late")]).toEqual([0, 0, 0]);
      // Its hands were the server's on every one of its ticks the server ran.
      expect([r.item, r.rounds, r.reload]).toEqual([r.ticks, r.ticks, r.ticks]);
      expect(r.heard.shot!.made).toBeGreaterThan(40);
    }, 60_000);
  }
});

/** A busy player's `seconds` on a link: what the server's buffer counted of its commands, and how many ticks ran more than one of them, or none. */
function counted(lag: LagOptions, seconds: number) {
  // (Seed picked so bots seldom bump the player's lane during the 30 s run after `linePosts` low-prop cover.)
  const world = new NetWorld({ mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 13, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true, godMode: true } } });
  const client = world.join({ lag: { seed: 41, ...lag }, play: (tick) => busy(tick) });
  let carried = 0;
  const step = world.server.sim.step.bind(world.server.sim);
  world.server.sim.step = (commands: CommandSet, actions) => {
    if (commands.get(client.you)?.steps) carried++;
    step(commands, actions);
  };
  world.run(seconds * 1000);
  const stats = { ...world.server.commandsOf(client.seat)!, pending: world.server.commandsOf(client.seat)!.pending, carried, exact: client.driver.net()!.exact };
  world.close();
  return stats;
}

describe("datagrams: unchanged", () => {
  test("ping 250 ± 20 with 2 % lost as datagrams: every tick runs its own commands on time, one a tick — nothing waits, nothing is caught up", () => {
    const c = counted({ ping: 250, jitter: 20, loss: 0.02, lanes: "datagram" }, 30);
    expect([c.waited, c.late, c.dropped, c.carried, c.pending]).toEqual([0, 0, 0, 0, 0]);
    // (A few ticks at the start, while the first commands are on their way, and a lost message no repeat made up for.)
    expect(c.held).toBeLessThanOrEqual(6);
    expect(c.exact).toBeGreaterThan(0.97);
  }, 60_000);
});

describe("a client that sends in bursts gains nothing", () => {
  const RANGE: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };
  /** Its command for tick `t`: running back and forth, turning (a mark of its tick in `aimDist`). */
  const run = (t: number): Command => ({ ...idleCommand(), moveX: Math.floor(t / 40) % 2 === 0 ? 1 : -1, moveY: Math.floor(t / 70) % 2 === 0 ? 0.5 : -0.5, aimAngle: t * 0.05, aimDist: 4 + (t % 64) / 16 });

  /** A server and one client that sends, as tick `tick` is about to be made, the commands of the ticks `send(tick)` names. */
  function server(send: (tick: number) => readonly number[]) {
    const server = new MatchServer(RANGE);
    const me = server.players[0]!;
    const link = loopback<ClientMessage, ServerMessage>();
    const seat = server.connect(link.server, { soldier: me, operator: false });
    /** Of each tick: how many steps the soldier took (a command alone, or the steps it carries), and where it was after it. */
    const ticks: { steps: number; x: number; y: number }[] = [];
    const step = server.sim.step.bind(server.sim);
    server.sim.step = (commands: CommandSet, actions) => {
      const c = commands.get(me);
      step(commands, actions);
      const s = server.sim.soldier(me)!;
      ticks.push({ steps: c?.steps ? c.steps.length : 1, x: s.x, y: s.y });
    };
    for (let tick = 1; tick <= 64 * 4; tick++) {
      for (const t of send(tick)) link.client.send({ t: "cmd", tick: t, commands: [[me, run(t)]] }, "unreliable");
      server.step();
    }
    return { ticks, stats: server.commandsOf(seat)! };
  }

  test("held back for 30 ticks, then sent at once with 30 more ahead: run four a tick, never more than the ticks made — the honest path, only later", () => {
    const honest = server((tick) => [tick]);
    // On time for a second; nothing for 30 ticks; then those, its own and the next 30 at once; then on time again.
    const liar = server((tick) => (tick <= 64 || tick > 124 ? [tick] : tick === 94 ? Array.from({ length: 60 }, (_, i) => 65 + i) : []));
    let ran = 0;
    for (let i = 0; i < liar.ticks.length; i++) {
      const t = liar.ticks[i]!;
      expect(t.steps).toBeLessThanOrEqual(CATCH_UP_MOST);
      ran += t.steps;
      // Never more of its ticks than the ticks made; and after `ran` of them it is where the honest one was after as many.
      expect(ran).toBeLessThanOrEqual(i + 1);
      const h = honest.ticks[ran - 1];
      if (h) expect([t.x, t.y]).toEqual([h.x, h.y]);
    }
    expect(liar.ticks.filter((t) => t.steps === CATCH_UP_MOST).length).toBeGreaterThan(5);
    expect(liar.ticks.filter((t) => t.steps === 0).length).toBe(29);
    // Caught up: where the honest one is, its every tick run once.
    expect(ran).toBe(liar.ticks.length);
    expect(liar.stats).toMatchObject({ held: 0, dropped: 0, late: 29, refused: 0 });
  });

  test("stamped further ahead than AHEAD_MOST: refused — a tick that never came, run as one that brought none", () => {
    const liar = server((tick) => (tick === 64 ? Array.from({ length: 64 }, (_, i) => 64 + i) : tick > 64 && tick < 128 ? [] : [tick]));
    expect(liar.stats.refused).toBe(64 - AHEAD_MOST);
    expect(liar.ticks.every((t) => t.steps <= CATCH_UP_MOST)).toBe(true);
    expect(liar.ticks.reduce((n, t) => n + t.steps, 0)).toBeLessThanOrEqual(liar.ticks.length);
  });
});
