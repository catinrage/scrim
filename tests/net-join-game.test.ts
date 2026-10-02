/**
 * The real `Game` as a guest of a dedicated server, over a link that takes
 * time — what `?join=…` opens (docs/plan M8a): the game's own join
 * (client/join/join.ts) hands it a driver that keeps time
 * (client/net/timeline.ts), the server (server/dedicated.ts) lets it in to
 * wait, seats its player once the game says it is ready, and sends it its
 * player's share alone, as the wire's bytes. The link is a loopback of ping
 * 100 ± 10 with a clock of its own, so what is asked here is exact:
 *
 * - the player's own soldier is predicted on the share it is sent: it moves
 *   in the frame its key goes down, the server's a round trip later, and the
 *   world is shown a little behind the server;
 * - down, its body is the server's; up again, it is predicted again.
 *
 * (The same driver over a real socket: tests/net-socket-timing.test.ts. The
 * same game with its server in the page: tests/net-game.test.ts.)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import { joinServer, type JoinFailure, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink } from "../src/client/net/lag";
import { PREDICTED, type ReplicaDriver } from "../src/client/replica-driver";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;

/** A dedicated server's match, and a page's game that joined it as "Ada" over a link of ping 100 ± 10: made on the server's hello, and not ready yet (`game.enter()`). */
function joined(rules: Readonly<Record<string, unknown>> = {}) {
  // (Nobody fights, and a soldier can be hurt from the tick it stands up: what is asked here is the player's own body.
  // The server runs on while nobody plays: its ticks are counted from before the player is in.)
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", idle: "run", rules: { botsAi: false, spawnProtection: 0, ...rules } });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  // (Every message as the wire's bytes: what a socket's link does to them.)
  const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink({ ping: 100, jitter: 10, seed: 11 }), copy: "wire" });
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), now: () => link.now });
  // Real time, for the server and the link alike (the page's frames make it pass).
  const host = new LagHost({ link, server: dedicated });
  let match: JoinedMatch | null = null;
  let failed: JoinFailure | null = null;
  joinServer(
    { address: "my-host:4500", name: "Ada" },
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
  // The hello goes up and the server's comes down: a round trip.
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
  /** Frames from now until `done()` holds (at most `most`). */
  const framesUntil = (done: () => boolean, most = 120): number => {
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

describe("a game that joined a server over a link of ping 100 ± 10", () => {
  test("waits while it loads; ready, its player is seated and predicted on the share it is sent — it moves in the frame of its key, the server's a round trip later", () => {
    const w = joined();
    const { game, input, sim } = w;
    expect([game.remote, game.guest, game.driver.buffered]).toEqual([true, true, true]);
    // Loading: the game holds the match as the server's hello brought it — one that waits is sent no more until it is
    // ready —, nobody is at the controls and nothing is predicted. The server plays on.
    const hello = game.sim.state.tick;
    w.frames(30);
    expect([game.localId, (game.driver as ReplicaDriver).waiting, game.interp.own, game.sim.state.tick]).toEqual([-1, true, null, hello]);
    expect(sim.state.soldiers.every((s) => s.isBot)).toBe(true);
    expect(sim.state.tick).toBeGreaterThan(hello + 30);
    // Ready: the server seats Ada, says who she is, and the game follows — her soldier is the predicted one.
    game.enter();
    const seated = w.framesUntil(() => game.localId >= 0);
    // (Up the link, a tick, down the link, the play-out: 8 or 9 frames; and the frame the game follows it in.)
    expect(seated).toBeGreaterThanOrEqual(6);
    expect(seated).toBeLessThanOrEqual(12);
    w.frames(60);
    const me = game.localId;
    expect([game.sim.soldier(me)!.name, sim.soldier(me)!.isBot, game.homeId]).toEqual(["Ada", false, me]);
    expect(game.interp.own).toMatchObject({ id: me, predicted: true });
    // Her share: her own soldier whole; of the match's five, only who she may know of has a body here.
    expect(game.sim.state.soldiers.length).toBeLessThanOrEqual(sim.state.soldiers.length);
    /** Her own footsteps, as the game's listeners hear them: each with who said it. */
    const steps: number[] = [];
    game.sim.events.on("step", (e, at) => {
      if (e.soldierId === me) steps.push(at.seq);
    });
    const was = drawn(game);
    const camera = game.camera.x;
    const server = sim.soldier(me)!.x;
    input.move = { x: 1, y: 0 };
    let serverMoved = -1;
    const moved = w.framesUntil(() => {
      if (serverMoved < 0 && sim.soldier(me)!.x !== server) serverMoved = 0;
      return drawn(game).x - was.x > 1e-6;
    });
    expect(moved).toBeLessThanOrEqual(1);
    expect(serverMoved).toBe(-1);
    expect(game.camera.x).toBeGreaterThan(camera);
    const late = w.framesUntil(() => sim.soldier(me)!.x !== server);
    expect(late).toBeGreaterThanOrEqual(3);
    expect(late).toBeLessThanOrEqual(9);
    // Two seconds of running about: what the server answers is what was predicted, and no command came late.
    w.frames(60);
    input.move = { x: 0, y: 1 };
    w.frames(60);
    const net = game.net()!;
    expect(net.exact).toBeGreaterThan(0.98);
    expect(net.held).toBe(0);
    expect(net.ping).toBeGreaterThan(85);
    expect(net.ping).toBeLessThan(105);
    expect(net.states).toBeGreaterThanOrEqual(62);
    // The world is shown behind the server: the way down (3 ticks) and the play-out (2 and a little).
    const behind = sim.state.tick - game.sim.state.tick;
    expect(behind).toBeGreaterThanOrEqual(4);
    expect(behind).toBeLessThanOrEqual(7);
    // Her feet are heard as the picture lands them: each footstep the prediction's own, none the server's again.
    expect(steps.length).toBeGreaterThan(6);
    expect(steps.every((seq) => seq === PREDICTED)).toBe(true);
  }, 60_000);

  test("down, her body is the server's; up again at a spawn point, it is predicted again", () => {
    const w = joined();
    const { game, input, sim } = w;
    game.enter();
    expect(w.framesUntil(() => game.localId >= 0)).toBeLessThan(20);
    w.frames(60);
    const me = game.localId;
    expect(game.interp.own?.predicted).toBe(true);
    applyDamage(sim, me, blow({ damage: 500 }));
    w.frames(30);
    expect(game.sim.soldier(me)!.alive).toBe(false);
    expect(game.interp.own?.predicted ?? false).toBe(false);
    input.down.add("respawn");
    const up = w.framesUntil(() => game.sim.soldier(me)!.alive, 400);
    input.down.delete("respawn");
    expect(up).toBeLessThan(400);
    w.frames(20);
    expect(game.interp.own).toMatchObject({ id: me, predicted: true });
    // And she answers her keys at once from where she stands now.
    input.move = { x: 0, y: 1 };
    const was = drawn(game);
    expect(w.framesUntil(() => Math.hypot(drawn(game).x - was.x, drawn(game).y - was.y) > 1e-6)).toBeLessThanOrEqual(1);
    w.frames(90);
    expect(game.net()!.held).toBe(0);
    expect(w.log.some((l) => l.startsWith('ready: "Ada"'))).toBe(true);
  }, 60_000);

  test("what her own round struck shows as its tracer gets there from her own muzzle — whoever she cannot see fires in the frame the server's word comes", () => {
    const w = joined();
    const { game, input, sim } = w;
    game.enter();
    expect(w.framesUntil(() => game.localId >= 0)).toBeLessThan(20);
    w.frames(40);
    const me = game.localId;
    // On the yard's sand, its south wall five and a half metres off; an enemy behind that wall: out of her sight, in earshot.
    const foe = sim.state.soldiers.find((s) => s.team !== sim.soldier(me)!.team)!;
    sim.dispatch({ type: "teleport", id: me, x: 22.5, y: 21.5 });
    sim.dispatch({ type: "teleport", id: foe.id, x: 48.5, y: 30.5 });
    game.aimOverride = { x: 19.5, y: 27 };
    w.frames(60);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    // It fires before every tick from here on (said by hand): every state she is sent brings a shot heard and not seen,
    // ahead of whatever the tick itself did — her own round's impact among it.
    const step = sim.step.bind(sim);
    sim.step = (commands, actions) => {
      sim.emit("shot", { soldierId: foe.id, weapon: "carbine", x: 47.9, y: 30.5, z: 1.2, angle: Math.PI, burst: 0, mag: 20 });
      step(commands, actions);
    };
    let frame = 0;
    let heard = 0;
    let struck = -1;
    let unseen = -1;
    game.sim.events.on("sound", (e) => {
      if (e.of === "shot") unseen = frame;
    });
    game.sim.events.on("shot", (e) => {
      if (e.soldierId === me) heard++;
    });
    game.sim.events.on("impact", (e) => {
      if (e.soldierId === me && struck < 0) struck = frame;
    });
    const marks = (): number => (DEBUG_EXT.effects as unknown as { stats(): { wallMarks: number } }).stats().wallMarks;
    w.frames(20);
    expect(unseen).toBe(frame);
    expect(marks()).toBe(0);
    // One round: heard at the click, once.
    input.down.add("fire");
    w.frames(1);
    frame++;
    input.down.delete("fire");
    expect(heard).toBe(1);
    // The server's word of it: a round trip and the buffer later — in a frame that brings the other's shot too.
    let shown = -1;
    for (; frame < 40 && shown < 0; frame++) {
      w.frames(1);
      if (marks() > 0) shown = frame;
    }
    expect(heard).toBe(1);
    expect(struck).toBeGreaterThanOrEqual(6);
    expect(unseen).toBeGreaterThanOrEqual(struck);
    // Its hole is on the wall as the tracer gets there from her muzzle (6 m: under two frames) — not from the unseen
    // shooter's place, thirty metres off (six frames more).
    expect(shown - struck).toBeLessThanOrEqual(2);
  }, 60_000);
});
