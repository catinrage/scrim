import { describe, expect, test } from "bun:test";
import { KEY_BINDINGS } from "../src/core/input";
import { nextLayer } from "../src/ui/layers";
import { fpsSeries, framesScript, frameStats, GPU_SHARE, GPU_TIMER_READ, GPU_TIMER_START, keyScript, LAYER_SCRIPT, OVERLAY_KEYS, PRESENT_SHARE, presentProblem } from "../desktop/frames";

const read = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

/** Run a page script with the globals it names (the app runs it in the game's page). */
function run(script: string, globals: Readonly<Record<string, unknown>>): unknown {
  return new Function(...Object.keys(globals), `return ${script};`)(...Object.values(globals));
}

describe("how fast the app presents (desktop/frames.ts)", () => {
  test("frame statistics: the rate is that of the mean interval; the median and the 99th percentile are intervals that happened", () => {
    // 165 Hz, with one frame in ten missed.
    const stamps: number[] = [0];
    for (let i = 1; i <= 100; i++) stamps.push(stamps[i - 1]! + (i % 10 === 0 ? 12.12 : 6.06));
    const s = frameStats(stamps)!;
    expect(s.frames).toBe(100);
    expect(s.meanMs).toBeCloseTo(6.67, 2);
    expect(s.fps).toBeCloseTo(150, 0);
    expect(s.p50Ms).toBeCloseTo(6.06, 2);
    expect(s.p99Ms).toBeCloseTo(12.12, 2);
    expect(s.maxMs).toBeCloseTo(12.12, 2);
  });

  test("a steady 30 fps reads as 30 fps; fewer than two frames are no statistics", () => {
    const s = frameStats(Array.from({ length: 31 }, (_, i) => i * (1000 / 30)))!;
    expect(s.fps).toBe(30);
    expect(s.p99Ms).toBeCloseTo(33.33, 2);
    expect(frameStats([])).toBeNull();
    expect(frameStats([12])).toBeNull();
  });

  test("the frame rate by half second shows where a run was slow", () => {
    // 165 Hz for a second, then half of that for a second.
    const stamps: number[] = [0];
    while (stamps[stamps.length - 1]! < 1000) stamps.push(stamps[stamps.length - 1]! + 1000 / 165);
    while (stamps[stamps.length - 1]! < 2000) stamps.push(stamps[stamps.length - 1]! + 2000 / 165);
    const series = fpsSeries(stamps);
    expect(series.length).toBe(4);
    for (const fps of series.slice(0, 2)) expect(Math.abs(fps - 165)).toBeLessThanOrEqual(2);
    for (const fps of series.slice(2)) expect(Math.abs(fps - 82)).toBeLessThanOrEqual(2);
    // A last half second cut short is left out; fewer than two frames are no series.
    expect(fpsSeries([0, 100, 200, 300, 400, 500, 600])).toEqual([10]);
    expect(fpsSeries([5])).toEqual([]);
  });

  test("the frames script hands back the time of every frame until its time is up", async () => {
    let now = 0;
    const performance = { now: () => now };
    // Each frame comes 10 ms after it was asked for, stamped with the time it began.
    const requestAnimationFrame = (step: (t: number) => void): void => {
      now += 10;
      step(now - 1);
    };
    const stamps = (await run(framesScript(50), { performance, requestAnimationFrame })) as number[];
    expect(stamps).toEqual([9, 19, 29, 39, 49]);
  });

  test("slow presenting is a problem only while the GPU has time to spare", () => {
    // What the owner saw: 30 fps on a 165 Hz display with 10.65 ms of GPU work a frame.
    const seen = presentProblem({ fps: 30.5, refreshHz: 165, gpuMs: 10.65 });
    expect(seen).toContain("31 fps on a 165 Hz display");
    expect(seen).toContain("10.7 ms of GPU work");
    // As fast as the display, or near it: fine.
    expect(presentProblem({ fps: 165, refreshHz: 165, gpuMs: 4 })).toBeNull();
    expect(presentProblem({ fps: 165 * PRESENT_SHARE, refreshHz: 165, gpuMs: 1 })).toBeNull();
    expect(presentProblem({ fps: 165 * PRESENT_SHARE - 1, refreshHz: 165, gpuMs: 1 })).not.toBeNull();
    // Slow because the GPU is: its work fills the frame (or at least GPU_SHARE of it).
    expect(presentProblem({ fps: 50, refreshHz: 165, gpuMs: 19 })).toBeNull();
    expect(presentProblem({ fps: 50, refreshHz: 165, gpuMs: 20 * GPU_SHARE })).toBeNull();
    expect(presentProblem({ fps: 50, refreshHz: 165, gpuMs: 20 * GPU_SHARE - 0.5 })).not.toBeNull();
    // A 60 Hz display asks for less.
    expect(presentProblem({ fps: 58, refreshHz: 60, gpuMs: 2 })).toBeNull();
    expect(presentProblem({ fps: 30, refreshHz: 60, gpuMs: 2 })).not.toBeNull();
  });

  test("nothing is judged without a GPU time, a refresh rate or a frame rate", () => {
    expect(presentProblem({ fps: 20, refreshHz: 165, gpuMs: null })).toBeNull();
    expect(presentProblem({ fps: 20, refreshHz: 0, gpuMs: 2 })).toBeNull();
    expect(presentProblem({ fps: 0, refreshHz: 165, gpuMs: 2 })).toBeNull();
  });

  test("the menus are opened with the keys the game binds to them", () => {
    expect(KEY_BINDINGS[OVERLAY_KEYS.panel]).toContain("panel");
    expect(KEY_BINDINGS[OVERLAY_KEYS.pause]).toContain("pause");
    // The same key leaves each menu again.
    expect(nextLayer(nextLayer("none", "panel"), "panel")).toBe("none");
    expect(nextLayer(nextLayer("none", "pause"), "pause")).toBe("none");
  });

  test("a key is pressed and let go on the window, where the game's input listens", async () => {
    const seen: string[] = [];
    class KeyboardEvent {
      constructor(
        readonly type: string,
        readonly init: { code: string },
      ) {}
    }
    const window = { dispatchEvent: (e: KeyboardEvent) => seen.push(`${e.type} ${e.init.code}`) };
    run(keyScript("F1"), { window, KeyboardEvent });
    expect(seen).toEqual(["keydown F1", "keyup F1"]);
    expect(await read("src/core/input.ts")).toContain('window.addEventListener("keydown", this.onKeyDown)');
  });

  test("the layer script names the menu that is up, from what the game's UI marks in the page", async () => {
    const page = (o: { panel?: boolean; shown?: string; cursor?: boolean }) => ({
      getElementById: (id: string) => (id === "ui" ? { classList: { contains: (c: string) => c === "has-panel" && !!o.panel } } : null),
      querySelector: (q: string) => ({ hidden: q !== `[data-ui="${o.shown}"]` }),
      body: { classList: { contains: (c: string) => c === "ui-cursor" && !!o.cursor } },
    });
    expect(run(LAYER_SCRIPT, { document: page({}) })).toBe("none");
    expect(run(LAYER_SCRIPT, { document: page({ panel: true, cursor: true }) })).toBe("panel");
    expect(run(LAYER_SCRIPT, { document: page({ shown: "pause", cursor: true }) })).toBe("pause");
    expect(run(LAYER_SCRIPT, { document: page({ shown: "settings", cursor: true }) })).toBe("settings");
    expect(run(LAYER_SCRIPT, { document: page({ cursor: true }) })).toBe("other");
    // The marks themselves, in the game's source.
    const ui = await read("src/ui/game-ui.ts");
    const claims = await read("src/ui/cursor-claim.ts");
    expect(ui).toContain('classList.toggle("has-panel", layer === "panel")');
    expect(ui).toContain('setCursor(this.claimOwner, layer !== "none")');
    expect(claims).toContain('classList.toggle("ui-cursor"');
    for (const name of ["pause", "settings"]) expect(await read(`src/ui/${name}/view.ts`)).toContain(`root.dataset.ui = "${name}"`);
    expect(await read("src/index.html")).toContain('<div id="ui">');
  });

  test("the GPU timer scripts use the game's perf helpers by the names they have", async () => {
    const calls: string[] = [];
    const perf = {
      gpu: (on: boolean) => (calls.push(`gpu ${on}`), { supported: true, enabled: on }),
      reset: () => calls.push("reset"),
      timings: () => ({ frames: 90, total: 3.5, median: 3.4, passes: { scene: 1.5 } }),
      info: () => ({ width: 1600, height: 900, renderScale: 1 }),
    };
    const window = { __scrim: { ext: { perf }, game: { stats: { ticks: 1 } } } };
    expect(run(GPU_TIMER_START, { window })).toBe(true);
    expect(run(GPU_TIMER_READ, { window, devicePixelRatio: 1.5 })).toEqual({ frames: 90, totalMs: 3.5, medianMs: 3.4, passes: { scene: 1.5 }, width: 1600, height: 900, renderScale: 1, ticks: 1, dpr: 1.5 });
    expect(calls).toEqual(["gpu true", "reset", "gpu false"]);
    expect(run(GPU_TIMER_START, { window: {} })).toBe(false);
    // The helpers, in the game's source: registered as `perf`, with these names.
    const src = await read("src/client/perf-debug.ts");
    expect(src).toContain('registerDebug("perf", {');
    for (const name of ["gpu: (", "reset: (", "timings,", "info: ("]) expect(src).toContain(name);
    const global = /window\.(__\w+) = createDebugApi\(/.exec(await read("src/main.ts"))?.[1];
    for (const script of [GPU_TIMER_START, GPU_TIMER_READ]) expect(script.match(/window\.__\w+/g)?.every((name) => name === `window.${global}`)).toBe(true);
  });
});
