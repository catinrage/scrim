/**
 * The real `Game` on a link that takes time (`GameOptions.net`, `?ping=…`:
 * client/net/lag.ts) — its server still in the page, on real time — and the
 * same game alone, where nothing of the client's timing runs (docs/plan M8a:
 * "alone, nothing changes"):
 *
 * - alone the driver keeps no time of its own: no buffer, no prediction, no
 *   net stats (that its picture is the local sim's frame for frame is
 *   tests/loopback-game.test.ts);
 * - at ping 100 ± 10 the player's own soldier moves in the frame its key
 *   goes down and the camera follows it, while the server's is still a round
 *   trip away; its shot is heard, and its round gone from the magazine, in
 *   the frame of the trigger (its hands are predicted too);
 * - what stops the prediction (death) and starts it again (a respawn, a body
 *   taken over), the match's pace (pause) and a restart all go through the
 *   link and come back.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import { STAND_IN_IDS } from "../src/client/net/prediction-stand-ins";
import { PREDICTED } from "../src/client/replica-driver";
import { mapById } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { gamesToEnd, type ScriptedInput } from "./game-fixtures";
import { knownState } from "../src/net/state-plan";
import { hashValue } from "../src/sim/hash";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;
const YARD = { map: mapById("dust-yard"), seed: 3, prefs: {} } as const;

function lagged(settings: Record<string, unknown> = {}, bots: readonly number[] = [0, 1]) {
  const made = games.make({ ...YARD, bots, settings: { botsAi: false, ...settings }, net: { ping: 100, jitter: 10 } });
  made.input.mouseInside = true;
  return made;
}

function frames(game: Game, n: number, renderer: { frames: unknown[] }): void {
  for (let f = 0; f < n; f++) {
    game.advance(1 / FPS);
    renderer.frames.length = 0;
  }
}

/** Where the picture has the player's soldier this frame. */
function drawn(game: Game): { x: number; y: number } {
  const me = game.sim.soldier(game.localId)!;
  const p = game.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
  return { x: p.x, y: p.y };
}

/** Frames from now until `done()` holds (at most `most`). */
function framesUntil(game: Game, renderer: { frames: unknown[] }, done: () => boolean, most = 120): number {
  for (let f = 0; f < most; f++) {
    frames(game, 1, renderer);
    if (done()) return f;
  }
  return most;
}

describe("alone, nothing changes", () => {
  test("a server in the page is stepped by the frame: the driver keeps no time of its own, predicts nothing and has nothing to say of its link", () => {
    const { game, renderer, input } = games.make({ ...YARD, settings: { botsAi: true } });
    input.move = { x: 1, y: 0 };
    frames(game, 30, renderer);
    expect(game.driver.buffered).toBe(false);
    expect(game.driver.own ?? null).toBeNull();
    expect(game.net()).toBeNull();
    expect(game.interp.own).toBeNull();
    expect(game.netGraph).toBeUndefined();
    // The replica is the server's state of this very frame.
    expect(game.sim.state.tick).toBe(game.authority.state.tick);
    expect(game.sim.stateHash()).toBe(hashValue(knownState(game.authority.state)));
  }, 60_000);
});

describe("a game on a link of ping 100 ± 10", () => {
  test("the player's own soldier moves in the frame its key goes down, and the camera with it; the server's follows a round trip later", () => {
    const { game, renderer, input } = lagged();
    frames(game, 90, renderer);
    expect(game.driver.buffered).toBe(true);
    /** Its own footsteps, as the game's listeners hear them: each with who said it (the prediction, or the server). */
    const steps: number[] = [];
    game.sim.events.on("step", (e, at) => {
      if (e.soldierId === game.localId) steps.push(at.seq);
    });
    const was = drawn(game);
    const camera = game.camera.x;
    const server = game.authority.soldier(game.localId)!.x;
    input.move = { x: 1, y: 0 };
    let serverMoved = -1;
    const moved = framesUntil(game, renderer, () => {
      if (serverMoved < 0 && game.authority.soldier(game.localId)!.x !== server) serverMoved = 0;
      return drawn(game).x - was.x > 1e-6;
    });
    // In the frame of the key, or the one after (the key fell between two of the command clock's ticks).
    expect(moved).toBeLessThanOrEqual(1);
    expect(serverMoved).toBe(-1);
    expect(game.camera.x).toBeGreaterThan(camera);
    const late = framesUntil(game, renderer, () => game.authority.soldier(game.localId)!.x !== server);
    // The command was stamped a round trip and a little ahead, and the server took it on its tick: 4 to 9 frames on.
    expect(late).toBeGreaterThanOrEqual(3);
    expect(late).toBeLessThanOrEqual(9);
    // A second of running: the picture's soldier is ahead of the server's by what it runs in the lead's time.
    frames(game, 60, renderer);
    const ahead = game.sim.soldier(game.localId)!.x - game.authority.soldier(game.localId)!.x;
    const net = game.net()!;
    expect(ahead).toBeGreaterThan(0.2);
    expect(ahead).toBeLessThan(1);
    expect(net.exact).toBeGreaterThan(0.98);
    expect(net.ping).toBeGreaterThan(85);
    expect(net.ping).toBeLessThan(105);
    expect(net.held).toBe(0);
    expect(game.netGraph).toBe(true);
    // Its feet are heard as the picture lands them: every footstep is the prediction's own, none the server's again.
    expect(steps.length).toBeGreaterThan(4);
    expect(steps.every((seq) => seq === PREDICTED)).toBe(true);
  }, 60_000);

  test("its shot answers the trigger: the flash, the sound and the rounds off the magazine in the frame of the click — and the server's copy is not heard again", () => {
    const { game, renderer, input } = lagged({ godMode: true });
    frames(game, 90, renderer);
    const me = game.localId;
    /** Its own shots as the game's listeners hear them: who said each (the prediction, or the server), and on which frame. */
    const shots: { seq: number; frame: number }[] = [];
    let frame = 0;
    game.sim.events.on("shot", (e, at) => {
      if (e.soldierId === me) shots.push({ seq: at.seq, frame });
    });
    let made = 0;
    game.authority.events.on("shot", (e) => {
      if (e.soldierId === me) made++;
    });
    const mag = (): number => game.sim.soldier(me)!.items.find((it) => it.uid === game.sim.soldier(me)!.hand)!.mag;
    const full = mag();
    input.down.add("fire");
    const heard = framesUntil(game, renderer, () => (frame++, shots.length > 0));
    // The frame of the click, or the one after (the click fell between two of the command clock's ticks).
    expect(heard).toBeLessThanOrEqual(1);
    expect(shots[0]!.seq).toBe(PREDICTED);
    // The HUD's count is the prediction's too: a round is gone from the magazine, and the server has made no shot yet.
    expect(mag()).toBe(full - 1);
    expect(made).toBe(0);
    // A burst of a third of a second, then nothing: every round the server makes was heard once, as it was predicted.
    for (let f = 0; f < 20; f++) (frames(game, 1, renderer), frame++);
    input.down.delete("fire");
    for (let f = 0; f < 60; f++) (frames(game, 1, renderer), frame++);
    expect(made).toBeGreaterThanOrEqual(3);
    expect(shots.length).toBe(made);
    expect(shots.every((shot) => shot.seq === PREDICTED)).toBe(true);
    // The magazine is the server's count, and the prediction agrees with it.
    expect(mag()).toBe(full - made);
    expect(game.authority.soldier(me)!.items.find((it) => it.uid === game.authority.soldier(me)!.hand)!.mag).toBe(full - made);
    expect(game.net()!.exact).toBeGreaterThan(0.98);
  }, 60_000);

  test("a grenade leaves the hand in the frame of the throw: a stand-in in the game's world, drawn with everything else, until the server's own takes its place", () => {
    const { game, renderer, input } = lagged();
    frames(game, 90, renderer);
    const me = game.localId;
    const mine = (): number[] => game.sim.state.entities.filter((e) => e.kind === "projectile" && e.owner === me).map((e) => e.id);
    // Key 4, then the pin (held half a second) and the throw.
    input.pressedNow.add("slot4");
    frames(game, 40, renderer);
    input.down.add("fire");
    frames(game, 30, renderer);
    expect(mine()).toEqual([]);
    input.down.delete("fire");
    const left = framesUntil(game, renderer, () => mine().length > 0);
    // The frame the hand lets go, or the one after: and the server has thrown nothing yet.
    expect(left).toBeLessThanOrEqual(1);
    expect(mine()[0]).toBeGreaterThanOrEqual(STAND_IN_IDS);
    expect(game.authority.state.entities.some((e) => e.kind === "projectile")).toBe(false);
    // The game draws on, frame after frame, with one grenade of the player's in its world: the stand-in, then the
    // server's own under its own id — drawn ahead of the world for a while, then as it is.
    const ids = new Set<number>();
    let ahead = 0;
    for (let f = 0; f < 110; f++) {
      frames(game, 1, renderer);
      const now = mine();
      if (now.length === 0) break;
      expect(now.length).toBe(1);
      ids.add(now[0]!);
      if (game.interp.ahead?.has(now[0]!)) ahead++;
    }
    const real = [...ids].filter((id) => id < STAND_IN_IDS);
    expect([ids.size, real.length]).toEqual([2, 1]);
    expect(game.authority.world.get(real[0]!)?.kind ?? "gone").toMatch(/projectile|gone/);
    expect(ahead).toBeGreaterThan(20);
    // It goes off by the server's word, and nothing of it is left in the picture.
    frames(game, 200, renderer);
    expect(mine()).toEqual([]);
    expect(game.interp.ahead).toBeNull();
  }, 60_000);

  test("down, the body is the server's; standing up again, and in a body taken over, it is predicted again", () => {
    const { game, renderer, input } = lagged({}, [1, 1]);
    frames(game, 90, renderer);
    const me = game.localId;
    expect(game.interp.own?.predicted).toBe(true);
    applyDamage(game.authority, me, blow({ damage: 500 }));
    frames(game, 30, renderer);
    expect(game.sim.soldier(me)!.alive).toBe(false);
    expect(game.interp.own?.predicted ?? false).toBe(false);
    // Space: up again at a spawn point, and predicted from there.
    input.down.add("respawn");
    const up = framesUntil(game, renderer, () => game.sim.soldier(me)!.alive, 400);
    input.down.delete("respawn");
    expect(up).toBeLessThan(400);
    frames(game, 20, renderer);
    expect(game.interp.own).toMatchObject({ id: me, predicted: true });
    // The sandbox's take-over: asked of the server, and once its word is shown the other body is the player's — and predicted.
    const mate = game.sim.state.soldiers.find((s) => s.isBot && s.team === game.sim.soldier(me)!.team)!.id;
    game.takeControl(mate);
    const taken = framesUntil(game, renderer, () => game.localId === mate);
    expect(taken).toBeLessThan(30);
    frames(game, 10, renderer);
    expect(game.interp.own).toMatchObject({ id: mate, predicted: true });
    input.move = { x: 0, y: 1 };
    const was = drawn(game);
    expect(framesUntil(game, renderer, () => drawn(game).y - was.y > 1e-6)).toBeLessThanOrEqual(1);
  }, 60_000);

  test("a pause and a restart are asked of the server and come back: the world stands, whole, and plays on", () => {
    const { game, renderer, input } = lagged({ botsAi: true }, [1, 2]);
    input.move = { x: 1, y: 0 };
    frames(game, 120, renderer);
    game.setPaused(true);
    frames(game, 30, renderer);
    // Standing still, everything the server sent is shown: the replica is the server's state.
    const tick = game.authority.state.tick;
    expect(game.driver.timeScale).toBe(0);
    expect(game.sim.state.tick).toBe(tick);
    frames(game, 30, renderer);
    expect(game.authority.state.tick).toBe(tick);
    game.setPaused(false);
    frames(game, 120, renderer);
    expect(game.authority.state.tick).toBeGreaterThan(tick + 90);
    expect(game.net()!.held).toBeLessThanOrEqual(2);
    // A restart: the sim's ticks start again, the server's count goes on, and so do the clocks.
    game.restart();
    frames(game, 120, renderer);
    expect(game.authority.state.tick).toBeLessThan(130);
    expect(game.authority.state.tick - game.sim.state.tick).toBeLessThanOrEqual(12);
    expect(game.interp.own?.predicted).toBe(true);
    frames(game, 120, renderer);
    expect(game.net()!.held).toBe(0);
    expect(game.net()!.exact).toBeGreaterThan(0.9);
  }, 60_000);
});
