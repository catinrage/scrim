/**
 * A lost WebGL context (defect E4, the minimal part): the game stops cleanly on its own screen — "The graphics context
 * was lost — press F5 to reload" — not on a bogus shader error (a lost context answers null to every question, which
 * used to read as a program that failed to compile), and nothing is reported as a failed program.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { CONTEXT_LOST_MESSAGE, ContextLostError } from "../src/render/gl-errors";
import { ProgramFailedError } from "../src/render/program-builds";
import { fatalScreenHtml, fatalView } from "../src/ui/fatal-screen";
import { fakeRenderer, pumpToIdle } from "./fake-gl";
import { headlessGame } from "./game-fixtures";

type Raf = (cb: (now: number) => void) => number;
const g = globalThis as unknown as { requestAnimationFrame?: Raf };
const realRaf = g.requestAnimationFrame;
const realDispose = AudioDirector.prototype.dispose;
const realConsoleError = console.error;
const quiet = (): void => void (console.error = () => {});

afterEach(() => {
  // As it was: gone again when it was not there (never left as `undefined` for the next file in the same process).
  if (realRaf === undefined) delete g.requestAnimationFrame;
  else g.requestAnimationFrame = realRaf;
  AudioDirector.prototype.dispose = realDispose;
  console.error = realConsoleError;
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

describe("a lost context in the renderer", () => {
  test("while programs build: the builds stop on the loss, and no program is called broken", () => {
    const lines: string[] = [];
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    const { renderer, fake } = fakeRenderer({ eager: true });
    renderer.pump();
    renderer.pump();
    fake.lose();
    expect(() => pumpToIdle(renderer)).toThrow(ContextLostError);
    expect(renderer.programFailures()).toEqual([]);
    expect(lines).toEqual([]);
  });

  test("in play: the next pump says so (asked of the context itself, no GPU round trip)", () => {
    const { renderer, fake } = fakeRenderer({ eager: true });
    pumpToIdle(renderer);
    const reads = fake.named("getError").length;
    renderer.pump();
    fake.lose();
    expect(() => renderer.pump()).toThrow(CONTEXT_LOST_MESSAGE);
    expect(fake.named("getError")).toHaveLength(reads);
  });
});

describe("a lost context in the game", () => {
  test("the loop stops cleanly, everything is disposed, and the screen gets the loss itself — no stack, no shader error", () => {
    let audioDisposed = 0;
    AudioDirector.prototype.dispose = function (this: AudioDirector) {
      audioDisposed++;
      realDispose.call(this);
    };
    const raf = manualRaf();
    const { game, renderer } = headlessGame({ settings: { botsAi: true } });
    const fatal: { message: string; cause: unknown }[] = [];
    game.onFatal = (message, cause) => fatal.push({ message, cause });
    game.start();
    for (let i = 0; i < 20; i++) raf.pump();
    renderer.pump = () => {
      throw new ContextLostError();
    };
    raf.pump();
    expect(game.halted).toBe(true);
    expect(fatal).toHaveLength(1);
    expect(fatal[0]!.message).toBe("The graphics context was lost — press F5 to reload");
    expect(fatal[0]!.cause).toBeInstanceOf(ContextLostError);
    expect(audioDisposed).toBe(1);
    expect(raf.pending).toBe(0);
    const tick = game.sim.state.tick;
    for (let i = 0; i < 5; i++) raf.pump();
    expect(game.sim.state.tick).toBe(tick);
    // The browser's own event comes later: the game has stopped already, and says nothing twice.
    game.haltOn(new ContextLostError());
    expect(fatal).toHaveLength(1);
  });

  test("any other error thrown by a frame still carries where it was thrown", () => {
    const raf = manualRaf();
    const { game, renderer } = headlessGame();
    const fatal: string[] = [];
    game.onFatal = (m) => fatal.push(m);
    game.start();
    raf.pump();
    renderer.failWith = new Error("shader exploded");
    raf.pump();
    // The message, then its stack: this file is where the error was made. (Not a word a checkout's path may hold.)
    const [first, ...stack] = fatal[0]!.split("\n");
    expect(first).toBe("shader exploded");
    expect(stack.join("\n")).toContain("context-lost.test.ts");
  });
});

describe("the error screen (ui/fatal-screen.ts)", () => {
  test("a lost context: what happened and what to do, nothing else", () => {
    const lost = new ContextLostError();
    const view = fatalView(lost.message, lost);
    expect(view.title).toBe("The graphics context was lost");
    expect(view.hint).toBe("F5");
    expect(view.detail).toBe("");
    const html = fatalScreenHtml(view);
    expect(html).toContain("The graphics context was lost");
    expect(html).toContain("Press <kbd>F5</kbd> to reload");
    expect(html).not.toContain("<pre");
  });

  test("a program the game cannot draw without: the program and the backend are named, the log follows", () => {
    const err = new ProgramFailedError("occlusion", "ANGLE (NVIDIA, <RTX 3070> Direct3D11 vs_5_0 ps_5_0, D3D11)", "its first draw raised INVALID_OPERATION (the link had reported success)");
    const view = fatalView(err.message, err);
    expect(view.title).toBe("A shader program failed");
    expect(view.note).toBe('"occlusion" could not be used on ANGLE (NVIDIA, <RTX 3070> Direct3D11 vs_5_0 ps_5_0, D3D11)');
    expect(view.detail).toBe("its first draw raised INVALID_OPERATION (the link had reported success)");
    const html = fatalScreenHtml(view);
    // (The GPU's strings come from the driver: escaped.)
    expect(html).toContain("&quot;occlusion&quot; could not be used on ANGLE (NVIDIA, &lt;RTX 3070&gt; Direct3D11");
    expect(html).toContain('<pre class="fatal-detail">its first draw raised INVALID_OPERATION');
  });

  test("anything else: its first line as the note, the rest (the stack) as the detail", () => {
    const view = fatalView("Cannot read properties of undefined (reading 'x')\n    at Game.frame (game.ts:470)\n    at tick");
    expect(view.title).toBe("Scrim stopped on an error");
    expect(view.note).toBe("Cannot read properties of undefined (reading 'x')");
    expect(view.detail).toBe("at Game.frame (game.ts:470)\n    at tick");
    expect(fatalView("WebGL2 is not available in this browser.").detail).toBe("");
  });
});

describe("the report's read of GL errors on a lost context", () => {
  test("has nothing more to read and does not throw: what was logged before stands", () => {
    quiet();
    const { renderer, fake } = fakeRenderer({ eager: true });
    pumpToIdle(renderer);
    fake.pending.push(0x0502);
    expect(renderer.glErrors()).toHaveLength(1);
    fake.lose();
    expect(renderer.glErrors()).toHaveLength(1);
  });
});
