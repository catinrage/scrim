/**
 * An empty server waits, and a game joins it over a link that takes time
 * (docs/plan M9; server/dedicated.ts `paused`, client/net/timeline.ts): the
 * real `Game` on the driver that keeps time of its own, a dedicated server
 * that makes no tick while nobody plays, and a loopback of ping 100 ± 10 with
 * a clock of its own. However long the player takes to load and to pick its
 * side, its clocks have not run ahead of a server that stood still: seated,
 * its keys answer in the frame they go down, and the server's soldier moves
 * a round trip later — not after as long again as the wait.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import type { Game } from "../src/client/game";
import { joinServer, type JoinFailure, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink } from "../src/client/net/lag";
import type { ReplicaDriver } from "../src/client/replica-driver";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;

/** The word that makes a client the match's operator here. */
const TOKEN = "the host's own word";

/**
 * A dedicated server that waits while nobody plays, and a page's game that joined it as "Ada" over a link of ping
 * 100 ± 10: not ready yet. `operator`: she joined with the admin token — the match's operator, as the host of a game the
 * desktop app hosts is.
 */
function joined(operator = false) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", adminToken: TOKEN, rules: { botsAi: false, spawnProtection: 0 } });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink({ ping: 100, jitter: 10, seed: 11 }), copy: "wire" });
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), now: () => link.now });
  const host = new LagHost({ link, server: dedicated });
  let match: JoinedMatch | null = null;
  let failed: JoinFailure | null = null;
  joinServer(
    { address: "my-host:4500", name: "Ada", ...(operator ? { token: TOKEN } : {}) },
    { joined: (m) => void (match = m), failed: (why) => void (failed = why) },
    {
      link: () => {
        dedicated.open(link.server as DoorEnd, "test");
        return link.client;
      },
      later: () => () => {},
      now: host.now,
    },
  );
  host.pass(0.2);
  const opened = match as JoinedMatch | null;
  if (!opened) throw new Error(`The server's match was not joined: ${(failed as JoinFailure | null)?.message ?? "no answer"}`);
  const { game, renderer, input } = games.make({ map: opened.map, mode: opened.mode, open: opened.open });
  input.mouseInside = true;
  const frames = (n: number): void => {
    for (let f = 0; f < n; f++) {
      host.pass(1 / FPS);
      game.advance(1 / FPS);
      renderer.frames.length = 0;
    }
  };
  const framesUntil = (done: () => boolean, most = 240): number => {
    for (let f = 0; f < most; f++) {
      frames(1);
      if (done()) return f;
    }
    return most;
  };
  return { dedicated, sim: dedicated.match.sim, log, game, input, frames, framesUntil };
}

/** Where the picture has the player's soldier this frame. */
function drawn(game: Game): { x: number; y: number } {
  const me = game.sim.soldier(game.localId)!;
  const p = game.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
  return { x: p.x, y: p.y };
}

describe("a game that joined a server which waits for its first player", () => {
  test("ten seconds to load and to pick: the server made no tick meanwhile — and, seated, the player's keys answer at once, the server's soldier a round trip later", () => {
    const w = joined();
    const { game, input, sim, dedicated } = w;
    // The match stands while the player loads and makes up its mind: its clock is known to stand, too.
    w.frames(FPS * 10);
    expect([sim.state.tick, dedicated.paused, (game.driver as ReplicaDriver).waiting, game.driver.timeScale]).toEqual([0, true, true, 0]);
    game.enter(1);
    const seated = w.framesUntil(() => game.localId >= 0);
    expect(seated).toBeLessThanOrEqual(14);
    w.frames(60);
    const me = game.localId;
    expect([sim.soldier(me)!.name, sim.soldier(me)!.team, dedicated.paused, game.driver.timeScale]).toEqual(["Ada", 1, false, 1]);
    // (A second of play: the match's ticks are the time that passed since she was seated, not since she joined.)
    expect(sim.state.tick).toBeGreaterThan(50);
    expect(sim.state.tick).toBeLessThan(90);
    // Her key: the picture answers in its frame; the server's soldier, once the command has crossed the link.
    const was = drawn(game);
    const server = sim.soldier(me)!.x;
    input.move = { x: 1, y: 0 };
    expect(w.framesUntil(() => drawn(game).x - was.x > 1e-6)).toBeLessThanOrEqual(1);
    const late = w.framesUntil(() => sim.soldier(me)!.x !== server);
    expect(late).toBeGreaterThanOrEqual(2);
    expect(late).toBeLessThanOrEqual(12);
    // Two seconds of running: no tick went without her commands, and the world is shown a little behind the server, no more.
    w.frames(120);
    const net = game.net()!;
    expect(net.held).toBe(0);
    expect(net.exact).toBeGreaterThan(0.95);
    const behind = sim.state.tick - game.sim.state.tick;
    expect(behind).toBeGreaterThanOrEqual(3);
    expect(behind).toBeLessThanOrEqual(8);
  }, 60_000);

  test("the host of the game takes ten seconds too: the pace its game asks for as it starts is not the match's until somebody plays", () => {
    const w = joined(true);
    const { game, input, sim, dedicated } = w;
    expect([game.guest, (game.driver as ReplicaDriver).waiting]).toEqual([false, true]);
    // Its game is the operator's: it asks for the pace its settings name as it is made, and again when they are applied.
    w.frames(FPS * 5);
    game.applySettings();
    w.frames(FPS * 5);
    expect([sim.state.tick, dedicated.paused, dedicated.match.timeScale, game.driver.timeScale]).toEqual([0, true, 0, 0]);
    game.enter(0);
    expect(w.framesUntil(() => game.localId >= 0)).toBeLessThanOrEqual(14);
    w.frames(60);
    expect([dedicated.paused, dedicated.match.timeScale, game.driver.timeScale]).toEqual([false, 1, 1]);
    // Her key: the picture at once, the server's soldier a round trip later — not after as long again as she waited.
    const me = game.localId;
    const was = drawn(game);
    const server = sim.soldier(me)!.x;
    input.move = { x: 1, y: 0 };
    expect(w.framesUntil(() => drawn(game).x - was.x > 1e-6)).toBeLessThanOrEqual(1);
    const late = w.framesUntil(() => sim.soldier(me)!.x !== server);
    expect(late).toBeGreaterThanOrEqual(2);
    expect(late).toBeLessThanOrEqual(12);
    // And the pace is hers to set once the match runs: slow motion is the match's.
    game.settings.slowMotion = 0.5;
    game.applySettings();
    w.frames(30);
    expect([dedicated.match.timeScale, game.driver.timeScale]).toEqual([0.5, 0.5]);
  }, 60_000);

  test("the last player gone, the match waits again — and the next to come finds its clock standing, then running", () => {
    const w = joined();
    w.game.enter();
    w.framesUntil(() => w.game.localId >= 0);
    w.frames(30);
    expect([w.dedicated.paused, w.dedicated.match.timeScale]).toEqual([false, 1]);
    const tick = w.sim.state.tick;
    w.game.dispose();
    w.frames(0);
    for (let i = 0; i < 400; i++) w.dedicated.advance(0.001);
    expect([w.dedicated.paused, w.dedicated.match.timeScale, w.sim.state.tick - tick <= 30]).toEqual([true, 0, true]);
  }, 60_000);
});
