/**
 * The audio holds still with the game (client/systems/audio.ts, audio/engine.ts `AudioCore.hold`): paused, or its tab
 * hidden, the audio context is suspended — its clock stops, so every loop (an engine, a minigun's spin, a fire, the
 * ambience, the ringing) and every tail stays where it is — and it runs again when the game does. A gesture while
 * it is held (a click in the pause menu) does not start it.
 *
 * Over a small fake AudioContext: its state and its suspend / resume are real — and settle a moment later, in the
 * order they were asked, as a browser's do — its nodes do nothing.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { audioSystem } from "../src/client/systems/audio";
import { harness } from "./effects-fixtures";

/** Anything a Web Audio node or param is asked for: a method does nothing (`connect` hands back its target), a value reads 0. */
function fakeNode(): unknown {
  const kept = new Map<PropertyKey, unknown>();
  return new Proxy(function () {}, {
    get(_target, key) {
      if (kept.has(key)) return kept.get(key);
      if (key === "connect") return (to: unknown) => to;
      if (key === "value") return 0;
      if (key === "then" || typeof key === "symbol") return undefined;
      const made = fakeNode();
      kept.set(key, made);
      return made;
    },
    set(_target, key, value) {
      kept.set(key, value);
      return true;
    },
    apply: () => undefined,
  });
}

class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  state: "running" | "suspended" | "closed" = "running";
  readonly currentTime = 0;
  readonly sampleRate = 2000;
  readonly destination = fakeNode();
  suspends = 0;
  resumes = 0;
  /** What it was asked and has not done yet: a state changes when its promise settles, not as it is asked. */
  private pending: Promise<void> = Promise.resolve();

  constructor() {
    FakeAudioContext.made.push(this);
    // Every node it is asked to create is a fake one.
    return new Proxy(this, {
      get: (target, key, receiver) => (typeof key === "string" && key.startsWith("create") && !(key in target) ? () => fakeNode() : Reflect.get(target, key, receiver)),
    });
  }

  private later(state: FakeAudioContext["state"]): Promise<void> {
    this.pending = this.pending.then(() => {
      if (this.state !== "closed") this.state = state;
    });
    return this.pending;
  }

  suspend(): Promise<void> {
    this.suspends++;
    return this.later("suspended");
  }

  resume(): Promise<void> {
    this.resumes++;
    return this.later("running");
  }

  close(): Promise<void> {
    return this.later("closed");
  }

  /** Everything asked so far is done. */
  settled(): Promise<void> {
    return this.pending;
  }

  createBuffer(channels: number, length: number, sampleRate: number): unknown {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c]! };
  }
}

/** A page whose visibility the test flips (the system listens for `visibilitychange`). */
function fakePage() {
  const listeners = new Set<() => void>();
  return {
    hidden: false,
    addEventListener: (_type: "visibilitychange", fn: () => void) => void listeners.add(fn),
    removeEventListener: (_type: "visibilitychange", fn: () => void) => void listeners.delete(fn),
    /** The tab goes to the background, or comes back. */
    show(visible: boolean) {
      this.hidden = !visible;
      for (const fn of listeners) fn();
    },
    get listening() {
      return listeners.size;
    },
  };
}

const globals = globalThis as { AudioContext?: unknown };
const realAudioContext = globals.AudioContext;

afterEach(() => {
  globals.AudioContext = realAudioContext;
  FakeAudioContext.made.length = 0;
});

describe("the audio holds still with the game", () => {
  test("paused or in a hidden tab its context is suspended; it runs again with the game, never on a click meanwhile", async () => {
    globals.AudioContext = FakeAudioContext;
    const h = harness();
    const game = h.ctx as { paused: boolean };
    const page = fakePage();
    const sys = audioSystem(page);
    sys.attach?.(h.ctx);
    const unlock = DEBUG_EXT.audio!.unlock as () => string;
    const frame = () => sys.update?.(h.ctx, h.frame());
    // The first gesture: the context is made and runs; the frame starts the loops (the ambience).
    expect(unlock()).toBe("running");
    const ctx = FakeAudioContext.made[0]!;
    frame();
    expect(ctx.state).toBe("running");
    expect((DEBUG_EXT.audio!.stats as () => { ambience: boolean })().ambience).toBe(true);

    // The pause menu: the context's clock stops, and with it every loop and tail.
    game.paused = true;
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    // A click in the menu is a gesture too: it must not start the sound again.
    unlock();
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    // Back in the game: it runs on from where it stopped.
    game.paused = false;
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("running");

    // The tab hidden: no frame is drawn there, so it is held at once — and let go as the tab comes back.
    page.show(false);
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    unlock();
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    page.show(true);
    await ctx.settled();
    expect(ctx.state).toBe("running");
    // Hidden while paused, then shown: still paused, still silent.
    game.paused = true;
    frame();
    page.show(false);
    page.show(true);
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    game.paused = false;
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("running");
    // It was suspended and resumed as often as the game stopped and went on, not every frame.
    for (let i = 0; i < 5; i++) frame();
    expect([ctx.suspends, ctx.resumes]).toEqual([3, 3]);

    // Paused and back before the context has settled (Esc, Esc): it ends up running, in the order asked.
    game.paused = true;
    frame();
    game.paused = false;
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("running");
    // And the other way round: it ends up held.
    game.paused = true;
    frame();
    game.paused = false;
    frame();
    game.paused = true;
    frame();
    await ctx.settled();
    expect(ctx.state).toBe("suspended");

    sys.dispose?.();
    await ctx.settled();
    expect(page.listening).toBe(0);
    expect(ctx.state).toBe("closed");
  });

  test("made while the game is paused (the first click is in the pause menu), the context waits for the game", async () => {
    globals.AudioContext = FakeAudioContext;
    const h = harness();
    const game = h.ctx as { paused: boolean };
    const sys = audioSystem(fakePage());
    sys.attach?.(h.ctx);
    game.paused = true;
    sys.update?.(h.ctx, h.frame());
    (DEBUG_EXT.audio!.unlock as () => string)();
    const ctx = FakeAudioContext.made[0]!;
    await ctx.settled();
    expect(ctx.state).toBe("suspended");
    game.paused = false;
    sys.update?.(h.ctx, h.frame());
    await ctx.settled();
    expect(ctx.state).toBe("running");
    sys.dispose?.();
  });
});
