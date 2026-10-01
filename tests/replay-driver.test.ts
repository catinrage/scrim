/**
 * A replay in the page (client/replay-driver.ts; docs/plan M3.10, D23): a
 * game records its match as it is played (`GameOptions.record`), and another
 * game plays the file back through a `ReplayDriver` — the real `Game`, its
 * systems and its frames, headless here — to the recorded hashes, whatever
 * the page's own input and settings do meanwhile.
 */
import { describe, expect, test } from "bun:test";
import { LocalDriver } from "../src/client/driver";
import { ReplayDriver, replayFromQuery, replayOptions } from "../src/client/replay-driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import { encodeReplay, parseReplay, type Replay } from "../src/sim/replay";
import { TICK_DT } from "../src/sim/types";
import { headlessGame } from "./game-fixtures";

/** A frame of the page: a sixtieth of a second (the sim's ticks are 1/64 s: some frames make one, some two). */
const FRAME = 1 / 60;

/** A sandbox on Dust Yard played for `frames` frames by a player who runs about, turns the mouse and fires; its replay. */
function recorded(frames: number, change?: (game: ReturnType<typeof headlessGame>["game"], frame: number) => void): { replay: Replay; hash: number; ticks: number; localId: number } {
  const { game, input } = headlessGame({ map: DUST_YARD, bots: [1, 2], seed: 12, record: true, prefs: {}, settings: { botsAi: true } });
  input.mouseInside = true;
  for (let f = 0; f < frames; f++) {
    input.move = { x: Math.cos(f * 0.02), y: Math.sin(f * 0.031) };
    input.mouseX = 640 + 300 * Math.cos(f * 0.05);
    input.mouseY = 360 + 200 * Math.sin(f * 0.04);
    if (f % 90 < 40) input.down.add("fire");
    else input.down.delete("fire");
    change?.(game, f);
    game.advance(FRAME, false);
  }
  const replay = game.replay()!;
  return { replay, hash: game.sim.stateHash(), ticks: game.sim.state.tick, localId: game.localId };
}

describe("a match recorded by the game and played back by another", () => {
  test("the game records what its driver steps: the recipe it was made from, the player's commands, the actions of its panels", () => {
    const { replay, hash, ticks } = recorded(600, (game, f) => {
      if (f === 200) game.dispatch({ type: "give", id: game.localId, item: "scattergun" });
      if (f === 400) game.dispatch({ type: "setRules", rules: { friendlyFire: true } });
    });
    expect(replay.steps).toBe(ticks);
    expect(replay.steps).toBeGreaterThan(600);
    expect(replay.final).toBe(hash);
    expect(replay.recipe).toMatchObject({ mode: "sandbox", map: "dust-yard", bots: [1, 2], seed: 12 });
    expect(replay.recipe.options?.players).toHaveLength(1);
    expect(replay.commands.length).toBeGreaterThan(300);
    expect(replay.actions.map(([, a]) => a.type)).toEqual(expect.arrayContaining(["give", "setRules"]));
    // A game that is not asked to keeps no replay.
    expect(headlessGame({ map: DUST_YARD }).game.replay()).toBeNull();
  }, 60_000);

  test("played back in a game: the same state at the end, every recorded hash on the way, the player's soldier followed", () => {
    const made = recorded(600, (game, f) => {
      if (f === 200) game.dispatch({ type: "give", id: game.localId, item: "scattergun" });
    });
    const replay = parseReplay(encodeReplay(made.replay));
    const { game, input, renderer } = headlessGame(replayOptions(replay));
    const driver = game.driver as ReplayDriver;
    expect(driver).toBeInstanceOf(ReplayDriver);
    expect(driver.problems).toEqual([]);
    expect(game.localId).toBe(made.localId);
    input.mouseInside = true;
    let frames = 0;
    while (!driver.over && frames < 2000) {
      // The page's own keys and mouse are pressed all the while: a replay takes none of it.
      input.move = { x: -1, y: 1 };
      input.down.add("fire");
      // Nor what its panels ask of the match.
      if (frames === 50) expect(game.dispatch({ type: "setRules", rules: { godMode: true } })).toBe(false);
      game.advance(FRAME);
      frames++;
    }
    expect(driver.over).toBe(true);
    expect([driver.step, driver.differsAt]).toEqual([replay.steps, -1]);
    expect(game.sim.stateHash()).toBe(made.hash);
    expect(game.sim.rules.godMode).toBe(false);
    // It was shown as a live match is: a frame drawn for every frame advanced.
    expect(renderer.frames.length).toBe(frames);
    // Over: the world stands, however long the page stays open.
    const tick = game.sim.state.tick;
    for (let f = 0; f < 30; f++) game.advance(FRAME);
    expect(game.sim.state.tick).toBe(tick);
    expect(driver.alpha).toBe(1);
  }, 60_000);

  test("a match nobody played is watched over its first soldier's shoulder; slow motion and pause are the viewer's", () => {
    const { game: source } = headlessGame({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 3, record: true, prefs: {}, backdrop: true });
    for (let f = 0; f < 200; f++) source.advance(FRAME, false);
    const replay = source.replay()!;
    expect(replay.recipe.options?.players).toEqual([]);
    const { game } = headlessGame(replayOptions(replay));
    const driver = game.driver as ReplayDriver;
    expect(game.localId).toBe(game.sim.state.soldiers[0]!.id);
    const frames = (n: number): void => {
      for (let f = 0; f < n; f++) game.advance(TICK_DT, false);
    };
    frames(10);
    expect(driver.step).toBe(10);
    driver.timeScale = 0.5;
    frames(10);
    expect(driver.step).toBe(15);
    driver.timeScale = 0;
    frames(10);
    expect(driver.step).toBe(15);
    driver.timeScale = 1;
    while (!driver.over) game.advance(FRAME, false);
    expect(driver.differsAt).toBe(-1);
    expect(game.sim.stateHash()).toBe(source.sim.stateHash());
  }, 60_000);

  test("a replay that is not what this build plays is told: the first step whose hash differs", () => {
    const { replay } = recorded(300);
    const other: Replay = { ...replay, hashes: replay.hashes.map((h, i) => (i === 2 ? h ^ 1 : h)) };
    const { game } = headlessGame(replayOptions(other));
    const driver = game.driver as ReplayDriver;
    while (!driver.over) game.advance(FRAME, false);
    expect(driver.differsAt).toBe(3 * other.hashEvery);
  }, 60_000);

  test("the recorder sits in the local driver: a step it makes is a step recorded, and an action is never trimmed away under it", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 1], seed: 2, record: true, prefs: {} });
    const driver = game.driver as LocalDriver;
    expect(driver.recorder).not.toBeNull();
    // Far more actions than the driver keeps, and no tick yet: none is lost before the step that records them.
    for (let i = 0; i < 5000; i++) game.dispatch({ type: "refill", id: game.localId });
    game.advance(TICK_DT / 4, false);
    game.advance(TICK_DT, false);
    const replay = game.replay()!;
    expect(replay.steps).toBe(1);
    expect(replay.actions.filter(([step, a]) => step === 1 && a.type === "refill")).toHaveLength(5000);
    expect(game.sim.actionLog.length).toBeLessThanOrEqual(2048);
  });

  test("`?replay=<file>`: none asked, none fetched", async () => {
    expect(await replayFromQuery(new URLSearchParams("map=dust-yard"))).toBeNull();
  });
});
