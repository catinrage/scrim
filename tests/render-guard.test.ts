/**
 * The renderer guard (defects E1–E3), on the real Renderer over a recording fake GL (tests/fake-gl.ts): which programs
 * the game cannot draw a frame without, what a failed one does (the optional ones are skipped, the frame still drawn;
 * a required one stops the game with an error that names it and the backend).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { FrameView } from "../src/render/frame";
import { LevelTextures } from "../src/render/level-textures";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { BLOOM_DOWN_FS, COMPOSITE_FS, SHOCK_FS } from "../src/render/glsl/post";
import { SCENE_CLEAR_FS, SCENE_FS, SCENE_PART_NAMES } from "../src/render/glsl/scene";
import { ProgramFailedError } from "../src/render/program-builds";
import type { Renderer } from "../src/render/renderer";
import { DUST_YARD } from "../src/maps/dust-yard";
import { parseMap } from "../src/sim/map-parser";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { createPost } from "../src/client/post";
import { fakeRenderer, pumpToIdle, withWindow, type FakeGl } from "./fake-gl";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

const VULKAN = "ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA-560.94.0.0)";

const MAP = parseMap(DUST_YARD);

/** The console's error lines of the test under way (a failed program says so there, once). */
let consoleErrors: string[] = [];
const realConsoleError = console.error;
beforeEach(() => {
  consoleErrors = [];
  console.error = (...args: unknown[]) => void consoleErrors.push(args.map(String).join(" "));
});
afterEach(() => {
  console.error = realConsoleError;
});

function view(): FrameView {
  return {
    time: 3.5,
    dt: 1 / 60,
    camera: { x: 20, y: 12, viewHeight: 15, height: 20.4 },
    sky: skyAt(TIME_PRESETS.golden),
    fog: { enabled: 1, eyeX: 20, eyeY: 12, eyeZ: 1.6, outsideDim: 0.5, desaturate: 0.6, cool: 0.4, aim: 0.3, focusCos: 0.26, focusDim: 0.2 },
    lights: [{ x: 4, y: 6, z: 2, color: [1, 0.5, 0.25], radius: 5, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: 1 }],
    shocks: [],
    smokes: [],
    entities: [],
    glow: { count: 0, data: new Float32Array(0) },
    lit: { count: 0, data: new Float32Array(0) },
    decals: [],
    clearDecals: false,
    post: createPost(),
  };
}

/** A renderer with its level, every program built (eager, as the shot harness's): throws what the builds throw. */
function built(glOptions: Parameters<typeof fakeRenderer>[1] = {}, options: Parameters<typeof fakeRenderer>[0] = { eager: true }): { renderer: Renderer; fake: FakeGl } {
  const made = fakeRenderer(options, { renderer: VULKAN, ...glOptions });
  // (Its distance field is left unbuilt: nothing here reads a texel.)
  made.renderer.setLevel(new LevelTextures(made.fake.gl, MAP, { deferDistances: true }));
  pumpToIdle(made.renderer);
  return made;
}

/** Draw a frame; the fragment sources of the programs it drew with, in order. */
function frame(renderer: Renderer, fake: FakeGl, v = view()): string[] {
  const from = fake.calls.length;
  withWindow(() => renderer.render(v));
  const drawn: string[] = [];
  let current = "";
  for (const c of fake.calls.slice(from)) {
    if (c.name === "useProgram") current = fake.fragmentOf(c.args[0]);
    else if (c.name.startsWith("draw")) drawn.push(current);
  }
  return drawn;
}

describe("which programs the game cannot go on without (E2)", () => {
  const required = (renderer: string): string[] => rendererPrograms(renderer).filter((s) => s.required).map((s) => s.label);
  const optional = (renderer: string): string[] => rendererPrograms(renderer).filter((s) => !s.required).map((s) => s.label);
  const both = (label: string): string[] => [label, `${label}:clear`];

  /** Everything whose absence would hide gameplay information from the player. */
  const INFORMATION = [
    ...both("glowParticles"), // tracers, muzzle flashes, blasts
    ...both("litParticles"), // smoke, dust, debris
    ...both("entity:palm"), // a trunk blocks the way, bullets and sight
    ...both("entity:lamp"), // the floodlight's pole does too
    ...both("entity:prop"), // drums, the well, weapon racks
    ...both("entity:streetlight"),
    ...both("entity:soldier"),
    ...both("entity:dummy"),
    ...both("entity:grenade"), // grenades and shells in flight
    ...both("entity:ice"), // a frozen body
    ...both("entity:fire"), // fire as a volume
    ...both("entity:model"), // weapons, vehicles, mines, deployables, drones
    ...both("entity:portal"),
    ...both("entity:drone"),
    "occlusion",
    "gas",
    "dark", // darkness that swallows light: without it what stands in it is hidden and nothing shows why
    "column", // a column of light that burns whoever stands in it
  ];
  /** What is cosmetic: the game goes on without it, and says so once (the notice). */
  const COSMETIC = [
    "bloomDown",
    "bloomUp",
    "shock",
    ...both("entity:roof-prop"),
    ...both("entity:awning"),
    ...both("entity:roof-layer"),
    ...both("entity:soldier-custom"), // the legacy looks
    ...both("entity:soldier-shadow"),
    ...both("entity:light-shadow"),
    ...both("entity:pool"),
    ...both("entity:model-custom"),
    ...both("entity:model-paged"), // a model of more than a page of the atlas: no shipped model is one
    ...both("entity:tent"), // a tent's canvas
    ...both("entity:flag-cloth"), // a flag's cloth (its pole and stand are models, its marker says where it is)
    "faceDecals",
    "decals",
    "weather-rain",
    "weather-splash",
    "weather-snow",
    "portal-window",
    "melt",
    "melt-shift",
    "grass-light", // grass that grows: without it the ground's own turf shows
    "grass",
    "frost",
    "heat",
    "custom-grade",
  ];

  test("required: the composite, the scene, the occlusion rows, and every look that shows gameplay information", () => {
    expect(required(VULKAN)).toEqual(["composite", ...both("scene"), ...INFORMATION]);
  });

  test("optional: what is cosmetic — bloom, shock, marks, melt, the weather's own, frost, the thermal view, a portal's window, roof details, shadows, the legacy looks", () => {
    expect(optional(VULKAN)).toEqual(COSMETIC);
    // Every program is one or the other.
    expect(required(VULKAN).length + optional(VULKAN).length).toBe(rendererPrograms(VULKAN).length);
  });

  test("on FXC's backend: the scene's trace, every part and the air over them, the soldier's and the model's passes, the bodies' lighting", () => {
    const parts = SCENE_PART_NAMES.flatMap((name) => both(`scene-${name}`));
    const labels = required(D3D11_RENDERER);
    for (const label of ["composite", "scene-trace", ...both("scene-air"), ...parts, ...both("entity:body-light"), "entity:soldier#0", "entity:soldier#1", "entity:soldier#2", "entity:model#0", "occlusion", "gas"]) {
      expect({ label, required: labels.includes(label) }).toEqual({ label, required: true });
    }
    // The legacy looks cost a pass each there (the one with the custom parts), not a whole body and its copy; and a
    // model of more than a page its surface's pass, as the model does.
    const passes: Record<string, string> = { "entity:soldier-custom": "entity:soldier-custom#1", "entity:model-custom": "entity:model-custom#0", "entity:model-paged": "entity:model-paged#0" };
    expect(optional(D3D11_RENDERER)).toEqual(COSMETIC.filter((l) => !/-(custom|paged):clear$/.test(l)).map((l) => passes[l] ?? l));
  });
});

describe("a failed program (E2)", () => {
  test("nothing failed: every frame is whole and no failure is reported", () => {
    const { renderer, fake } = built();
    expect(renderer.programFailures()).toEqual([]);
    const drawn = frame(renderer, fake);
    expect(renderer.frameWhole).toBe(true);
    for (const fs of [OCCLUSION_FS, SCENE_CLEAR_FS, SHOCK_FS, BLOOM_DOWN_FS, COMPOSITE_FS]) expect(drawn).toContain(fs);
  });

  test("an optional one is skipped: the frame is drawn whole without its pass, the failure is reported", () => {
    for (const [fs, label] of [[SHOCK_FS, "shock"], [BLOOM_DOWN_FS, "bloomDown"]] as const) {
      consoleErrors = [];
      const { renderer, fake } = built({ failLink: [fs] });
      expect(renderer.programFailures().map((f) => [f.label, f.required, f.fatal])).toEqual([[label, false, false]]);
      // One clear line in the console: the program, the backend, what it means, why.
      expect(consoleErrors).toEqual([`[render] shader program "${label}" failed on ${VULKAN} (optional: its feature is skipped): [${label}] program failed to link: the fake's link error`]);
      const drawn = frame(renderer, fake);
      expect(renderer.frameWhole).toBe(true);
      expect(drawn).not.toContain(fs);
      expect(drawn).toContain(COMPOSITE_FS);
      expect(drawn).toContain(OCCLUSION_FS);
      // (No bloom without both of its programs: no half of it is drawn.)
      if (label === "bloomDown") expect(drawn.filter((d) => d.includes("uTexel"))).toEqual([]);
    }
  });

  test("a required one stops the game: the error names the program and the backend", () => {
    let thrown: unknown = null;
    try {
      built({ failLink: [OCCLUSION_FS] });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ProgramFailedError);
    const err = thrown as ProgramFailedError;
    expect(err.label).toBe("occlusion");
    expect(err.backend).toBe(VULKAN);
    expect(err.message).toContain(`The shader program "occlusion" failed on ${VULKAN}`);
    expect(err.detail).toContain("program failed to link");
    expect(consoleErrors).toHaveLength(1);
    expect(consoleErrors[0]).toContain(`shader program "occlusion" failed on ${VULKAN} (the game cannot draw without it)`);
  });

  test("the scene's weather-free copy failed: the full program draws the frame; both failed: the game stops", () => {
    const { renderer, fake } = built({ failLink: [SCENE_CLEAR_FS] });
    expect(renderer.programFailures().map((f) => [f.label, f.required, f.fatal])).toEqual([["scene:clear", true, false]]);
    const drawn = frame(renderer, fake);
    expect(renderer.frameWhole).toBe(true);
    expect(drawn).toContain(SCENE_FS);
    expect(drawn).not.toContain(SCENE_CLEAR_FS);
    expect(() => built({ failLink: [SCENE_CLEAR_FS, SCENE_FS] })).toThrow(/The shader program "scene(:clear)?" failed on ANGLE/);
  });

  test("a failed program is freed, and never built again", () => {
    const { renderer, fake } = built({ failLink: [SHOCK_FS] });
    const made = fake.named("createProgram").length;
    for (let i = 0; i < 5; i++) {
      renderer.pump();
      frame(renderer, fake);
    }
    expect(fake.named("createProgram")).toHaveLength(made);
    const freed = fake.named("deleteProgram").map((c) => fake.fragmentOf(c.args[0]));
    expect(freed).toEqual([SHOCK_FS]);
  });
});

describe("GL errors raised by a frame (E1)", () => {
  test("in play nothing reads them per frame; whoever reads the report finds them", () => {
    const { renderer, fake } = built();
    // The shock program breaks after it was built (its first draw was fine).
    fake.failDraw.add(SHOCK_FS);
    const reads = fake.named("getError").length;
    for (let i = 0; i < 3; i++) frame(renderer, fake);
    expect(fake.named("getError")).toHaveLength(reads);
    expect(renderer.glErrors()).toEqual([{ where: "a frame (?gldebug=1 names the pass)", error: "INVALID_OPERATION", count: 1 }]);
    expect(consoleErrors).toEqual([`[render] GL error INVALID_OPERATION at a frame (?gldebug=1 names the pass) on ${VULKAN}`]);
  });

  test("?gldebug=1: they are read after every pass, and the pass that raised one is named, once in the console", () => {
    const { renderer, fake } = built({}, { eager: true, glDebug: true });
    fake.failDraw.add(SHOCK_FS);
    for (let i = 0; i < 3; i++) frame(renderer, fake);
    expect(renderer.glErrors()).toEqual([{ where: 'pass "shock"', error: "INVALID_OPERATION", count: 3 }]);
    expect(consoleErrors).toEqual([`[render] GL error INVALID_OPERATION at pass "shock" on ${VULKAN}`]);
    // A clean renderer under ?gldebug=1 logs nothing.
    const clean = built({}, { eager: true, glDebug: true });
    frame(clean.renderer, clean.fake);
    expect(clean.renderer.glErrors()).toEqual([]);
  });
});

describe("no build during play where a build blocks (E3)", () => {
  const MESA = "ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3070 Laptop GPU), OpenGL 4.6)";

  /** Load as the game does (client/game.ts loadFrame): pump and draw until a frame is whole; then the page plays. */
  function load(renderer: string, parallel: boolean) {
    const made = fakeRenderer({}, { renderer, parallel });
    made.renderer.setLevel(new LevelTextures(made.fake.gl, MAP, { deferDistances: true }));
    let frames = 0;
    do {
      made.renderer.pump();
      frame(made.renderer, made.fake);
      if (++frames > 2000) throw new Error("no whole frame");
    } while (!made.renderer.frameWhole);
    const atFirstFrame = made.renderer.buildProgress();
    made.renderer.markBooted();
    // (The on-demand programs — the legacy looks', the paged model's — are built only when something draws one, which nothing shipped does.)
    const prewarmed = atFirstFrame.total - made.renderer.programSpecs().filter((s) => /-custom|-paged/.test(s.label)).length;
    return { ...made, atFirstFrame, prewarmed, frames };
  }

  /** Play on: frames that show the weather too (programs the first frame never drew with). Programs handed to the driver meanwhile. */
  function play(renderer: Renderer, fake: FakeGl, frames = 40): number {
    const before = fake.named("linkProgram").length;
    const rain = { ...view(), weather: { extinction: 0.02, wet: 0.6, puddles: 0.3, snowCover: 0, dust: 0, blowingSnow: 0, drops: 900, splashes: 300, flakes: 0 } } as unknown as FrameView;
    for (let i = 0; i < frames; i++) {
      renderer.pump();
      frame(renderer, fake, i % 2 ? rain : view());
    }
    return fake.named("linkProgram").length - before;
  }

  test("without KHR_parallel_shader_compile (ANGLE's Vulkan backend: the desktop app) everything is built behind the loading bar", () => {
    const { renderer, fake, atFirstFrame, prewarmed, frames } = load(VULKAN, false);
    // One blocking build a pump, and no frame counts as whole until the last is built.
    expect(atFirstFrame.ready).toBe(prewarmed);
    expect(prewarmed).toBe(atFirstFrame.total - 6);
    expect(frames).toBeGreaterThanOrEqual(prewarmed);
    // Each drew once as it was built: its pipeline too is made behind the loading bar.
    expect(renderer.probed).toBe(prewarmed);
    expect(renderer.buildsIdle).toBe(true);
    expect(renderer.ready).toBe(true);
    expect(renderer.programTimings().every((t) => t.firstFrame)).toBe(true);
    // In play: nothing is handed to the driver, whatever the frames show.
    expect(play(renderer, fake)).toBe(0);
    expect(renderer.frameWhole).toBe(true);
    expect(renderer.programFailures()).toEqual([]);
  });

  test("an on-demand program (a legacy look, which nothing shipped draws) is not built up front: only when something draws it", () => {
    const { renderer, fake, prewarmed } = load(VULKAN, false);
    const legacy: FrameView = { ...view(), entities: [{ shader: "model-custom", x: 20, y: 12, z: 0.1, rot: 0, hw: 0.6, hh: 0.3, params: new Float32Array(16), order: 0 }] };
    const linked = fake.named("linkProgram").length;
    const probed = renderer.probed;
    for (let i = 0; i < 6; i++) {
      renderer.pump();
      frame(renderer, fake, legacy);
    }
    // Its two programs (the look and its weather-free copy: the copy is wanted, then drawn) — built now, once.
    expect(fake.named("linkProgram").length - linked).toBeGreaterThanOrEqual(1);
    expect(renderer.buildProgress().ready).toBeGreaterThan(prewarmed);
    expect(renderer.frameWhole).toBe(true);
    // (Built in play off FXC's backend: no probe; its first frame is its first draw.)
    expect(renderer.probed).toBe(probed);
  });

  test("with parallel compilation the rest is pre-warmed in the background, on any backend (Mesa: the shot harness's)", () => {
    const { renderer, fake, atFirstFrame } = load(MESA, true);
    expect(atFirstFrame.ready).toBeLessThan(atFirstFrame.total);
    expect(play(renderer, fake, 200)).toBeGreaterThan(0);
    expect(renderer.buildsIdle).toBe(true);
    // … and without it, everything before the first frame there too.
    const blocking = load(MESA, false);
    expect(blocking.atFirstFrame.ready).toBe(blocking.prewarmed);
    expect(play(blocking.renderer, blocking.fake)).toBe(0);
  });

  /** Run `fn` on a clock the test moves (`performance.now`), and put the real one back. */
  function onClock<T>(fn: (clock: { now: number }) => T): T {
    const real = performance.now;
    const clock = { now: 1000 };
    performance.now = () => clock.now;
    try {
      return fn(clock);
    } finally {
      performance.now = real;
    }
  }

  test("the menu as the first screen (staged), where a build blocks: the required programs before it, the optional ones behind it, the rest before a match — none in play", () => {
    onClock((clock) => {
      const made = fakeRenderer({ staged: true }, { renderer: VULKAN, parallel: false });
      const { renderer, fake } = made;
      renderer.setLevel(new LevelTextures(fake.gl, MAP, { deferDistances: true }));
      const linked = (): number => fake.named("linkProgram").length;
      const specs = renderer.programSpecs();
      const required = specs.filter((s) => s.required).length;
      const prewarmed = specs.length - specs.filter((s) => /-custom|-paged/.test(s.label)).length;
      // Load as the game does: pump and draw until a frame is whole — the menu's own first frame.
      let frames = 0;
      do {
        renderer.pump();
        frame(renderer, fake);
        if (++frames > 2000) throw new Error("no whole frame");
      } while (!renderer.frameWhole);
      const atMenu = renderer.buildProgress();
      // Every program the game cannot draw without, and what this frame itself showed (the bloom, the shock pass …):
      // more than the required ones, fewer than all — and nothing is waited for.
      expect(atMenu.ready).toBeGreaterThan(required);
      expect(atMenu.ready).toBeLessThan(prewarmed);
      expect([atMenu.pending, renderer.buildsIdle]).toEqual([0, true]);
      const failures = renderer.programFailures();
      expect(failures).toEqual([]);
      const builtLabels = new Set(renderer.programTimings().filter((t) => t.readyAt >= 0).map((t) => t.label));
      for (const s of specs) if (s.required) expect({ label: s.label, built: builtLabels.has(s.label) }).toEqual({ label: s.label, built: true });
      renderer.markBooted();
      expect(renderer.ready).toBe(true);

      // Behind the menu: the rest is queued, and held back while the menu comes in — its frames stay whole.
      const left = prewarmed - atMenu.ready;
      expect(renderer.buildProgress()).toMatchObject({ wanted: prewarmed, pending: 0 });
      const before = linked();
      for (let i = 0; i < 30; i++) {
        clock.now += 16;
        renderer.pump();
        frame(renderer, fake);
        expect(renderer.frameWhole).toBe(true);
      }
      expect(linked()).toBe(before);
      // Then one build every few frames, each of them still whole.
      clock.now += 2000;
      for (let i = 0; i < 24; i++) {
        clock.now += 16;
        renderer.pump();
        frame(renderer, fake);
        expect(renderer.frameWhole).toBe(true);
      }
      expect(linked() - before).toBe(4);
      expect(left).toBeGreaterThan(6);
      expect(renderer.ready).toBe(true);

      // Start: whatever is left is wanted now, and the page waits for it — a build a pump, no whole frame until the last.
      renderer.requireAll();
      const waiting = renderer.buildProgress().pending;
      expect(waiting).toBe(left - 4);
      let pumps = 0;
      do {
        renderer.pump();
        frame(renderer, fake);
        if (++pumps > 2000) throw new Error("no whole frame");
      } while (!renderer.frameWhole);
      expect(pumps).toBeGreaterThanOrEqual(waiting);
      expect(renderer.buildProgress()).toMatchObject({ ready: prewarmed, pending: 0 });
      expect([renderer.buildsIdle, renderer.probed]).toEqual([true, prewarmed]);
      // In play: nothing is handed to the driver, whatever the frames show; asking again asks for nothing.
      renderer.requireAll();
      expect(play(renderer, fake)).toBe(0);
      expect(renderer.frameWhole).toBe(true);
    });
  });

  test("staged, the player is quicker than the builds: Start before any optional program was built behind the menu still builds them all first", () => {
    onClock(() => {
      const { renderer, fake } = fakeRenderer({ staged: true }, { renderer: VULKAN, parallel: false });
      renderer.setLevel(new LevelTextures(fake.gl, MAP, { deferDistances: true }));
      do {
        renderer.pump();
        frame(renderer, fake);
      } while (!renderer.frameWhole);
      renderer.markBooted();
      const atMenu = renderer.buildProgress();
      renderer.requireAll();
      expect(renderer.buildProgress().pending).toBe(atMenu.wanted - atMenu.ready);
      // (Read through a function: the loop above left the compiler sure it is true.)
      const whole = (): boolean => renderer.frameWhole;
      frame(renderer, fake);
      expect(whole()).toBe(false);
      pumpToIdle(renderer);
      frame(renderer, fake);
      expect([whole(), play(renderer, fake)]).toEqual([true, 0]);
    });
  });

  test("staging changes nothing where builds do not block a frame, nor on the shot harness's page", () => {
    // With parallel compilation: the first frame's programs, the rest in the background, as without the option.
    const plain = load(MESA, true);
    const staged = fakeRenderer({ staged: true }, { renderer: MESA, parallel: true });
    staged.renderer.setLevel(new LevelTextures(staged.fake.gl, MAP, { deferDistances: true }));
    do {
      staged.renderer.pump();
      frame(staged.renderer, staged.fake);
    } while (!staged.renderer.frameWhole);
    const first = staged.renderer.buildProgress();
    expect([first.ready, first.wanted]).toEqual([plain.atFirstFrame.ready, plain.atFirstFrame.wanted]);
    // (Nothing more is wanted for a match: its builds run in the background, off the frame.)
    staged.renderer.requireAll();
    expect(staged.renderer.buildProgress().wanted).toBe(first.wanted);
    // Eager (`?manual`): every program before the first frame, the on-demand ones too.
    const eager = fakeRenderer({ staged: true, eager: true }, { renderer: VULKAN, parallel: false });
    pumpToIdle(eager.renderer);
    const p = eager.renderer.buildProgress();
    expect([p.ready, p.pending]).toEqual([p.total, 0]);
  });

  test("a program built in play draws its first draw there only on FXC's backend, where that compiles nothing; elsewhere it would block the frame", () => {
    // Mesa, Vulkan with the extension, Metal: the first frame's programs drew once behind the loading bar; the ones
    // pre-warmed in play are not drawn until something shows them (their first draw is where the driver compiles them).
    const mesa = load(MESA, true);
    const probedAtFirstFrame = mesa.renderer.probed;
    expect(probedAtFirstFrame).toBe(mesa.atFirstFrame.ready);
    const reads = mesa.fake.named("getError").length;
    play(mesa.renderer, mesa.fake, 200);
    expect(mesa.renderer.buildProgress().ready).toBeGreaterThan(mesa.atFirstFrame.ready);
    expect(mesa.renderer.probed).toBe(probedAtFirstFrame);
    expect(mesa.fake.named("getError")).toHaveLength(reads);
    // FXC's backend: every program draws once as it is built, in play too (this is where a link lies).
    const fxc = load(D3D11_RENDERER, true);
    play(fxc.renderer, fxc.fake, 200);
    expect(fxc.renderer.probed).toBe(fxc.renderer.buildProgress().ready);
    expect(fxc.renderer.probed).toBeGreaterThan(fxc.atFirstFrame.ready);
  });

  test("FXC with parallel compilation pre-warms in the background: its builds take too long to wait for, and run off the main thread", () => {
    const { renderer, fake, atFirstFrame, prewarmed } = load(D3D11_RENDERER, true);
    expect(atFirstFrame.ready).toBeLessThan(prewarmed);
    expect(renderer.ready).toBe(true);
    // (One at a time while only pre-warming: the game is running.)
    expect(play(renderer, fake, 200)).toBeGreaterThan(0);
    expect(renderer.buildsIdle).toBe(true);
    expect(renderer.buildProgress().ready).toBe(prewarmed);
  });

  test("FXC without parallel compilation: everything before the first frame too (a blocking FXC build would freeze play for seconds)", () => {
    const { renderer, fake, atFirstFrame, prewarmed } = load(D3D11_RENDERER, false);
    expect(atFirstFrame.ready).toBe(prewarmed);
    expect(play(renderer, fake)).toBe(0);
  });
});
