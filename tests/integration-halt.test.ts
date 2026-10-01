/**
 * Integration (lead): after a fatal error or a lost GPU context the game stops
 * for good — no more frames or ticks (the sim and the bots stop), and every
 * system is disposed (the audio closes its context: no gunfire or ambience
 * plays on behind the "Please reload" overlay).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { headlessGame } from "./game-fixtures";

type Raf = (cb: (now: number) => void) => number;
const g = globalThis as unknown as { requestAnimationFrame?: Raf };
const realRaf = g.requestAnimationFrame;
const realDispose = AudioDirector.prototype.dispose;

afterEach(() => {
  // As it was: gone again when it was not there (never left as `undefined` for the next file in the same process).
  if (realRaf === undefined) delete g.requestAnimationFrame;
  else g.requestAnimationFrame = realRaf;
  AudioDirector.prototype.dispose = realDispose;
});

/** A manual requestAnimationFrame: `pump(ms)` runs the pending frame callbacks at a later time. */
function manualRaf() {
  let queue: ((now: number) => void)[] = [];
  let now = 0;
  g.requestAnimationFrame = (cb) => {
    queue.push(cb);
    return queue.length;
  };
  return {
    pump(ms = 16) {
      now += ms;
      const run = queue;
      queue = [];
      for (const cb of run) cb(now);
    },
    get pending() {
      return queue.length;
    },
  };
}

describe("halting after a fatal", () => {
  test("a runtime error stops the loop, the sim and the bots, and disposes the audio; the message reaches onFatal once", () => {
    let audioDisposed = 0;
    AudioDirector.prototype.dispose = function (this: AudioDirector) {
      audioDisposed++;
      realDispose.call(this);
    };
    const raf = manualRaf();
    const { game, renderer } = headlessGame({ settings: { botsAi: true } });
    const fatal: string[] = [];
    game.onFatal = (m) => fatal.push(m);
    game.start();
    for (let i = 0; i < 30; i++) raf.pump();
    const tick = game.sim.state.tick;
    expect(tick).toBeGreaterThan(20);
    renderer.failWith = new Error("shader exploded");
    raf.pump();
    expect(fatal).toHaveLength(1);
    expect(fatal[0]).toContain("shader exploded");
    expect(game.halted).toBe(true);
    expect(audioDisposed).toBe(1);
    // Nothing runs any more: no frame is asked for, and a stray one does nothing.
    expect(raf.pending).toBe(0);
    const after = game.sim.state.tick;
    game.advance(1);
    expect(game.sim.state.tick).toBe(after);
    game.halt("again");
    expect(fatal).toHaveLength(1);
  });

  test("a lost GPU context (halt from outside) stops the running loop at its next frame", () => {
    const raf = manualRaf();
    const { game } = headlessGame();
    const fatal: string[] = [];
    game.onFatal = (m) => fatal.push(m);
    game.start();
    for (let i = 0; i < 10; i++) raf.pump();
    game.halt("The graphics context was lost");
    const tick = game.sim.state.tick;
    for (let i = 0; i < 10; i++) raf.pump();
    expect(game.sim.state.tick).toBe(tick);
    expect(raf.pending).toBe(0);
    expect(fatal).toEqual(["The graphics context was lost"]);
  });
});
