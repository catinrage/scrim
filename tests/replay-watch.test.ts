/**
 * A match that is watched, not played (src/client/spectate.ts; docs/plan
 * D23): on a real headless game that plays a replay — nobody is at anybody's
 * controls; the viewer holds it, sets its pace and puts its head anywhere;
 * the camera follows a soldier of the match, whose own everything local then
 * is, or nobody: a free camera the viewer moves and zooms; and the fog is
 * the followed soldier's eyes, or nobody's.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import { replayOptions } from "../src/client/replay-driver";
import { FREE_CAMERA, SPEEDS } from "../src/client/spectate";
import { replayOf } from "../src/replay/tape";
import { BUTTON } from "../src/sim/command";
import { TICK_RATE } from "../src/sim/types";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(games.end);

/** `seconds` of `game`, sixty frames a second. */
function run(game: Game, seconds: number): void {
  for (let f = 0; f < seconds * 60; f++) game.advance(1 / 60, false);
}

/** A game that plays the tape of a short match: its player walked and fired, its two bots fought. */
function watched(seconds = 6): { game: Game; input: ReturnType<typeof games.make>["input"]; steps: number } {
  const played = games.make({ mode: "tdm", bots: [0, 2], settings: { botsAi: true } });
  played.game.forced = { moveX: 1, buttons: BUTTON.Fire };
  run(played.game, seconds);
  const tape = played.game.tape()!;
  const { game, input } = games.make(replayOptions(replayOf(tape), tape.marks));
  return { game, input, steps: tape.steps };
}

describe("a replay is watched, not played", () => {
  test("nobody is at anybody's controls: the game says it is watched, gives no command, and plays what was recorded", () => {
    const { game, input, steps } = watched();
    const port = game.watch!;
    expect([game.watching !== null, port.length, port.at, port.rate, port.held, port.speed, port.speeds, port.eyes, port.follow === game.localId, game.controlsLive]).toEqual([true, steps, 0, TICK_RATE, false, 1, SPEEDS, true, true, false]);
    // The viewer leans on the keys: nothing of it reaches the match.
    input.move = { x: -1, y: 0 };
    input.down.add("fire");
    game.forced = { moveX: -1, buttons: BUTTON.Fire };
    run(game, 2);
    expect([port.at, port.differsAt]).toEqual([2 * TICK_RATE, -1]);
    run(game, 10);
    expect([port.at, port.differsAt, game.driver.playback?.()?.over]).toEqual([steps, -1, true]);
    // A match that is played has no port.
    expect(games.make().game.watch).toBeUndefined();
  }, 60_000);

  test("the pace is the viewer's: held, slower, faster — and a menu over it holds it too", () => {
    const { game } = watched();
    const port = game.watch!;
    port.hold(true);
    run(game, 1);
    expect([port.at, port.held]).toEqual([0, true]);
    port.hold(false);
    port.setSpeed(2);
    run(game, 1);
    expect([port.at, port.speed]).toEqual([2 * TICK_RATE, 2]);
    port.setSpeed(0.25);
    run(game, 1);
    expect(port.at).toBe(2 * TICK_RATE + TICK_RATE / 4);
    // 8×, at sixty frames a second: eight and a half ticks a frame, none of the time dropped.
    port.setSpeed(8);
    const fast = port.at;
    run(game, 0.25);
    expect([port.speed, port.at - fast]).toEqual([8, 8 * 0.25 * TICK_RATE]);
    // A pace nobody offers is the usual one.
    port.setSpeed(3);
    expect(port.speed).toBe(1);
    const before = port.at;
    game.setPaused(true);
    run(game, 1);
    expect(port.at).toBe(before);
    game.setPaused(false);
    run(game, 1);
    expect(port.at).toBe(before + TICK_RATE);
  }, 60_000);

  test("the head can be put anywhere, held or running, and what is local starts afresh where it lands", () => {
    const { game, steps } = watched();
    const port = game.watch!;
    run(game, 1);
    let resets = 0;
    game.sim.events.on("reset", () => void resets++);
    port.hold(true);
    port.seek!(steps - 32);
    for (let f = 0; f < 600 && port.seeking !== null; f++) game.advance(1 / 60, false);
    expect([port.at, port.seeking, resets, game.sim.state.tick]).toEqual([steps - 32, null, 1, steps - 32]);
    port.seek!(-50);
    for (let f = 0; f < 600 && port.seeking !== null; f++) game.advance(1 / 60, false);
    expect([port.at, game.sim.state.tick]).toEqual([0, 0]);
    // Out of the timeline, or no number at all: held to it, or left alone.
    port.seek!(1e9);
    for (let f = 0; f < 600 && port.seeking !== null; f++) game.advance(1 / 60, false);
    expect(port.at).toBe(steps);
    port.seek!(Number.NaN);
    expect([port.at, port.seeking]).toEqual([steps, null]);
  }, 60_000);

  test("the camera follows a soldier of the match — everything local is its own — or nobody: a free camera the viewer moves and zooms", () => {
    const { game, input } = watched();
    const port = game.watch!;
    run(game, 1);
    const [first, second] = port.players();
    expect(port.follow).toBe(first!.id);
    port.watch(second!.id);
    const body = game.sim.soldier(second!.id)!;
    expect([game.localId, port.follow, Math.hypot(game.camera.x - body.x, game.camera.y - body.y) < 0.01]).toEqual([second!.id, second!.id, true]);
    run(game, 0.5);
    // Its aim is the one it had: never the viewer's pointer.
    const aimed = Math.atan2(game.aim.y - body.y, game.aim.x - body.x);
    expect(Math.abs(Math.atan2(Math.sin(aimed - body.aim), Math.cos(aimed - body.aim)))).toBeLessThan(0.35);
    // Someone who is not in the match: the camera is let go where it stands.
    const at = { x: game.camera.x, y: game.camera.y };
    port.watch(987);
    expect([port.follow, game.localId]).toEqual([FREE_CAMERA, -1]);
    run(game, 0.5);
    expect(Math.hypot(game.camera.x - at.x, game.camera.y - at.y)).toBeLessThan(0.5);
    // The move keys push it, held to the map; the wheel zooms it, within bounds.
    input.move = { x: 1, y: 0 };
    run(game, 1);
    expect(game.camera.x).toBeGreaterThan(at.x + 5);
    input.move = { x: 1, y: 1 };
    run(game, 30);
    const map = game.sim.map.data;
    expect([Math.abs(game.camera.x - map.w) < 0.5, Math.abs(game.camera.y - map.h) < 0.5]).toEqual([true, true]);
    input.move = { x: 0, y: 0 };
    const wide = game.camera.baseViewHeight;
    input.pressedNow.add("next");
    run(game, 0.02);
    expect(game.camera.baseViewHeight).toBeGreaterThan(wide);
    for (let i = 0; i < 60; i++) {
      input.pressedNow.add("prev");
      game.advance(1 / 60, false);
    }
    expect(game.camera.baseViewHeight).toBeCloseTo(8, 5);
    // A menu up: the viewer's keys are the menu's, and the camera rests.
    game.setControlsEnabled(false);
    input.move = { x: -1, y: -1 };
    const rest = { x: game.camera.x, y: game.camera.y };
    run(game, 1);
    expect(Math.hypot(game.camera.x - rest.x, game.camera.y - rest.y)).toBeLessThan(0.5);
    // Back on a soldier.
    game.setControlsEnabled(true);
    input.move = { x: 0, y: 0 };
    port.watch(first!.id);
    expect(game.localId).toBe(first!.id);
  }, 60_000);

  test("the fog is the followed soldier's eyes, or nobody's: then the whole match is seen", () => {
    const { game } = watched();
    const port = game.watch!;
    run(game, 0.5);
    expect([port.eyes, game.visibility.enabled]).toEqual([true, true]);
    port.setEyes(false);
    run(game, 0.1);
    expect([port.eyes, game.visibility.enabled, port.follow >= 0]).toEqual([false, false, true]);
    port.setEyes(true);
    run(game, 0.1);
    expect(game.visibility.enabled).toBe(true);
    // A free camera has no eyes.
    port.watch(FREE_CAMERA);
    run(game, 0.1);
    expect(game.visibility.enabled).toBe(false);
  }, 60_000);
});
