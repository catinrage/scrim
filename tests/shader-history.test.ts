/**
 * The loading state says so when shaders are being prepared for the first time (src/client/boot/shader-history.ts,
 * src/ui/loading-screen.ts; docs/plan/milestones/shell.md SH.6): a machine that has built the game's programs before
 * is remembered by a mark for each of them — its sources and the GPU's own name —, it is a first time while most of
 * them have none, and where nothing can be remembered nothing is claimed. The page's first loading screen prints the
 * line, and the session hands it to the curtain when a match waits for its shaders.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { FIRST_TIME_SHARE, MAX_MARKS, shaderMark, ShaderHistory, SHADERS_KEY, type ShaderSources, type ShaderStorage } from "../src/client/boot/shader-history";
import { FIRST_TIME, LoadingScreen } from "../src/ui/loading-screen";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { endSessions, headlessSession } from "./session-fixtures";

class MemoryStorage implements ShaderStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const GPU = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Vulkan 1.3.277, NVIDIA-566.36)";
const programs = (n: number, version = "1"): ShaderSources[] => Array.from({ length: n }, (_, i) => ({ vs: `#version 300 es // vertex ${i}`, fs: `#version 300 es // fragment ${i} v${version}` }));

describe("has this machine prepared the shaders before?", () => {
  test("a mark is a program's two sources and the GPU's name: eight hex digits, another for any of the three", () => {
    const [a, b] = programs(2);
    const mark = shaderMark(a!, GPU);
    expect(mark).toMatch(/^[0-9a-f]{8}$/);
    expect(shaderMark(a!, GPU)).toBe(mark);
    expect(shaderMark(b!, GPU)).not.toBe(mark);
    expect(shaderMark({ vs: a!.vs, fs: `${a!.fs} ` }, GPU)).not.toBe(mark);
    expect(shaderMark({ vs: `${a!.vs} `, fs: a!.fs }, GPU)).not.toBe(mark);
    // A new driver's first time is a first time again: the GPU's name names it.
    expect(shaderMark(a!, GPU.replace("566.36", "572.16"))).not.toBe(mark);
  });

  test("a fresh profile: the first time — until every program is built, and from the next start on it is not", () => {
    const storage = new MemoryStorage();
    const first = new ShaderHistory(storage, programs(56), GPU);
    expect(first.firstTime).toBe(true);
    // Still the first time while this start lasts (a match begun from the menu waits for the rest).
    first.done();
    expect(first.firstTime).toBe(true);
    expect(JSON.parse(storage.data.get(SHADERS_KEY)!)).toHaveLength(56);
    expect(new ShaderHistory(storage, programs(56), GPU).firstTime).toBe(false);
  });

  test("a start that never built them all is a first time again", () => {
    const storage = new MemoryStorage();
    expect(new ShaderHistory(storage, programs(56), GPU).firstTime).toBe(true);
    expect(new ShaderHistory(storage, programs(56), GPU).firstTime).toBe(true);
  });

  test("a new build that changes a few shaders is not a first time; one that changes most of them is", () => {
    const storage = new MemoryStorage();
    new ShaderHistory(storage, programs(40), GPU).done();
    const few = [...programs(36), ...programs(40, "2").slice(36)];
    expect(new ShaderHistory(storage, few, GPU).firstTime).toBe(false);
    // Half and no more: not most.
    const half = [...programs(20), ...programs(40, "2").slice(20)];
    expect(FIRST_TIME_SHARE).toBe(0.5);
    expect(new ShaderHistory(storage, half, GPU).firstTime).toBe(false);
    const most = [...programs(19), ...programs(40, "2").slice(19)];
    expect(new ShaderHistory(storage, most, GPU).firstTime).toBe(true);
    expect(new ShaderHistory(storage, programs(40, "2"), GPU).firstTime).toBe(true);
  });

  test("another GPU, or its new driver, prepares them for the first time", () => {
    const storage = new MemoryStorage();
    new ShaderHistory(storage, programs(30), GPU).done();
    expect(new ShaderHistory(storage, programs(30), "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)").firstTime).toBe(true);
    expect(new ShaderHistory(storage, programs(30), GPU).firstTime).toBe(false);
  });

  test("a machine with two GPUs keeps both: switching back to one is not a first time again", () => {
    const storage = new MemoryStorage();
    const other = "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Vulkan 1.3.215)";
    new ShaderHistory(storage, programs(30), GPU).done();
    const onOther = new ShaderHistory(storage, programs(30), other);
    expect(onOther.firstTime).toBe(true);
    onOther.done();
    expect(new ShaderHistory(storage, programs(30), GPU).firstTime).toBe(false);
    expect(new ShaderHistory(storage, programs(30), other).firstTime).toBe(false);
    // What is kept is bounded: this build's first, the oldest falling off.
    for (let build = 0; build < 40; build++) new ShaderHistory(storage, programs(30, `b${build}`), GPU).done();
    const kept = JSON.parse(storage.data.get(SHADERS_KEY)!) as string[];
    expect(kept.length).toBe(MAX_MARKS);
    expect(new ShaderHistory(storage, programs(30, "b39"), GPU).firstTime).toBe(false);
  });

  test("where nothing is remembered, nothing is claimed: no storage (the shot harness's page), no programs", () => {
    const none = new ShaderHistory(null, programs(30), GPU);
    expect(none.firstTime).toBe(false);
    expect(() => none.done()).not.toThrow();
    expect(new ShaderHistory(new MemoryStorage(), [], GPU).firstTime).toBe(false);
  });

  test("what storage holds is never trusted, and a storage that refuses is not a failure", () => {
    for (const junk of ["{not json", "42", '{"a":1}', "[1, 2, null]", '""']) {
      const storage = new MemoryStorage();
      storage.data.set(SHADERS_KEY, junk);
      expect(new ShaderHistory(storage, programs(10), GPU).firstTime).toBe(true);
    }
    const refusing: ShaderStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    const history = new ShaderHistory(refusing, programs(10), GPU);
    expect(history.firstTime).toBe(true);
    expect(() => history.done()).not.toThrow();
  });

  test("marked once: a second `done` writes nothing more", () => {
    let writes = 0;
    const storage: ShaderStorage = { getItem: () => null, setItem: () => void writes++ };
    const history = new ShaderHistory(storage, programs(5), GPU);
    history.done();
    history.done();
    expect(writes).toBe(1);
  });
});

describe("the loading states say so", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("the line is a heading and a sentence, the same on both", () => {
    expect(FIRST_TIME.heading).toBe("First start");
    expect(FIRST_TIME.text).toMatch(/shaders .* prepared .* once/);
  });

  test("the page's first loading screen shows its line only the first time, and keeps its step and its rule", () => {
    dom = installFakeDom();
    const root = dom.document.getElementById("loading") as unknown as FakeElement;
    const line = root.querySelector(".loading-first") as unknown as FakeElement;
    const screen = new LoadingScreen(root as unknown as HTMLElement);
    expect(line.hidden).toBe(true);
    screen.firstTime(true);
    expect(line.hidden).toBe(false);
    screen.show("Compiling shaders 3/40…", 0.3, "water");
    expect([root.querySelector(".loading-note")!.textContent, root.querySelector(".loading-detail")!.textContent]).toEqual(["Compiling shaders 3/40…", "water"]);
    screen.firstTime(false);
    expect(line.hidden).toBe(true);
    // A page without the screen (a test's) is not a failure.
    expect(() => new LoadingScreen(null).firstTime(true)).not.toThrow();
  });

  test("the page's own markup has the line, hidden, in the kit's print", async () => {
    const html = await Bun.file(new URL("../src/index.html", import.meta.url)).text();
    expect(html).toContain('<div id="loading" class="kit loading"');
    expect(html).toContain(`<p class="loading-first" hidden><b>${FIRST_TIME.heading}</b>${FIRST_TIME.text}</p>`);
    for (const part of ["loading-logo", "loading-wordmark", "loading-title", "loading-bar", "loading-note", "loading-detail"]) expect(html).toContain(`class="${part}`);
  });

  test("a match that waits for its shaders on such a machine: the session says so to the curtain, and only while it waits for them", () => {
    let first = true;
    dom = installFakeDom("?manual");
    const h = headlessSession({ firstShaders: () => first });
    h.session.boot();
    expect(h.session.started).toBe(true);
    const idle = h.renderer.buildProgress;
    h.renderer.buildProgress = () => ({ ready: 3, wanted: 12, total: 40, building: "water", pending: 9 });
    expect(h.session.progress()).toEqual({ step: "Preparing shaders 3/12", fraction: 0.625, detail: "water", first: true });
    first = false;
    expect(h.session.progress()).toEqual({ step: "Preparing shaders 3/12", fraction: 0.625, detail: "water" });
    first = true;
    h.renderer.buildProgress = idle;
    expect(h.session.progress().first).toBeUndefined();
    endSessions();
  });
});
