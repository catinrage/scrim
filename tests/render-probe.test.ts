/**
 * A program's first draw, made as it is built, and the GL errors read (defect E1: render/program-probe.ts,
 * render/gl-errors.ts). For a day every draw of the occlusion program failed on Windows (ANGLE's D3D11 backend: FXC
 * rejected its pixel shader at the first draw, after a link that reported success) and nothing read the error. The
 * probe must also never call a healthy program broken: its draw is valid for every program the renderer registers.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ContextLostError, GlErrorLog, glErrorName, PassErrors, type GlErrorEntry } from "../src/render/gl-errors";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { COMPOSITE_FS, SHOCK_FS } from "../src/render/glsl/post";
import { ProgramProbe } from "../src/render/program-probe";
import { ProgramFailedError } from "../src/render/program-builds";
import { fakeGl, fakeRenderer, pumpToIdle } from "./fake-gl";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

const VULKAN = "ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA-560.94.0.0)";
const INVALID_OPERATION = 0x0502;
const OUT_OF_MEMORY = 0x0505;

let consoleErrors: string[] = [];
const realConsoleError = console.error;
beforeEach(() => {
  consoleErrors = [];
  console.error = (...args: unknown[]) => void consoleErrors.push(args.map(String).join(" "));
});
afterEach(() => {
  console.error = realConsoleError;
});

describe("reading GL errors (render/gl-errors.ts)", () => {
  test("a read empties every error raised since the last one, by name", () => {
    const fake = fakeGl();
    const log = new GlErrorLog(fake.gl);
    expect(log.read()).toEqual([]);
    fake.pending.push(INVALID_OPERATION, OUT_OF_MEMORY);
    expect(log.read()).toEqual(["INVALID_OPERATION", "OUT_OF_MEMORY"]);
    expect(log.read()).toEqual([]);
    expect(glErrorName(0x0506)).toBe("INVALID_FRAMEBUFFER_OPERATION");
    expect(glErrorName(0x1234)).toBe("0x1234");
  });

  test("a context that never stops answering with an error does not hang the read", () => {
    const log = new GlErrorLog({ getError: () => INVALID_OPERATION, isContextLost: () => false });
    expect(log.read().length).toBeLessThanOrEqual(8);
  });

  test("the log keeps each place and kind once, counting; a new one is heard once", () => {
    const fake = fakeGl();
    const heard: GlErrorEntry[] = [];
    const log = new GlErrorLog(fake.gl, (e) => heard.push({ ...e }));
    expect(log.check('pass "scene"')).toBe(true);
    for (let i = 0; i < 3; i++) {
      fake.pending.push(INVALID_OPERATION);
      expect(log.check('pass "occlusion"')).toBe(false);
    }
    fake.pending.push(OUT_OF_MEMORY);
    log.check('pass "bloom"');
    expect(log.list()).toEqual([
      { where: 'pass "occlusion"', error: "INVALID_OPERATION", count: 3 },
      { where: 'pass "bloom"', error: "OUT_OF_MEMORY", count: 1 },
    ]);
    expect(heard.map((e) => e.where)).toEqual(['pass "occlusion"', 'pass "bloom"']);
  });

  test("a lost context is not an error of a call: reading throws ContextLostError", () => {
    const fake = fakeGl();
    const log = new GlErrorLog(fake.gl);
    fake.lose();
    expect(() => log.read()).toThrow(ContextLostError);
    expect(() => log.check("a frame")).toThrow("The graphics context was lost");
    expect(log.list()).toEqual([]);
    // (A context that says so only through getError.)
    const late = new GlErrorLog({ getError: () => 0x9242, isContextLost: () => false });
    expect(() => late.read()).toThrow(ContextLostError);
  });

  test("?gldebug=1: the errors are read after every pass and logged under the pass that raised them", () => {
    const fake = fakeGl();
    const log = new GlErrorLog(fake.gl);
    const passes = new PassErrors(log, true);
    fake.pending.push(INVALID_OPERATION);
    passes.begin("occlusion");
    passes.begin("scene");
    fake.pending.push(INVALID_OPERATION);
    passes.begin("shock");
    passes.end();
    passes.end();
    expect(log.list().map((e) => `${e.where}: ${e.error}`)).toEqual(['before pass "occlusion": INVALID_OPERATION', 'pass "scene": INVALID_OPERATION']);
    // Off (the default): nothing is read.
    const off = fakeGl();
    const quiet = new PassErrors(new GlErrorLog(off.gl), false);
    quiet.begin("occlusion");
    quiet.end();
    expect(off.named("getError")).toHaveLength(0);
  });
});

describe("a program's first draw (render/program-probe.ts)", () => {
  function probe() {
    const fake = fakeGl();
    const log = new GlErrorLog(fake.gl);
    const vao = { vao: true } as unknown as WebGLVertexArrayObject;
    const ubo = { ubo: true } as unknown as WebGLBuffer;
    const made = fake.calls.length;
    const p = new ProgramProbe(fake.gl, log, vao, ubo);
    return { fake, log, vao, ubo, p, setup: fake.calls.slice(made) };
  }

  test("is a valid draw for any program: its own float texel, a vertex array, the Frame block's buffer", () => {
    const { fake, vao, ubo, p } = probe();
    const program = { program: "occlusion" } as unknown as WebGLProgram;
    const from = fake.calls.length;
    p.draw(program, "occlusion");
    const calls = fake.calls.slice(from).map((c) => [c.name, ...c.args]);
    const fbo = calls.find((c) => c[0] === "bindFramebuffer")![2];
    expect(fbo).not.toBeNull();
    expect(calls).toEqual([
      // Errors raised before are read first: they are not this program's.
      ["isContextLost"],
      ["getError"],
      ["bindFramebuffer", fake.enumOf("FRAMEBUFFER"), fbo],
      ["viewport", 0, 0, 1, 1],
      ["bindVertexArray", vao],
      ["bindBufferBase", fake.enumOf("UNIFORM_BUFFER"), 0, ubo],
      ["useProgram", program],
      ["drawArrays", fake.enumOf("TRIANGLES"), 0, 3],
      ["isContextLost"],
      ["getError"],
      ["bindVertexArray", null],
      ["bindFramebuffer", fake.enumOf("FRAMEBUFFER"), null],
    ]);
    expect(p.drawn).toBe(1);
  });

  test("its texel is one RGBA16F texel bound to no texture unit (no program can sample what it draws into)", () => {
    const { fake, setup } = probe();
    const names = setup.map((c) => c.name);
    const image = setup.find((c) => c.name === "texImage2D")!;
    expect(image.args.slice(2, 5)).toEqual([fake.enumOf("RGBA16F"), 1, 1]);
    const texture = setup.find((c) => c.name === "bindTexture")!.args[1];
    // The last texture binding of its making: nothing.
    const binds = setup.filter((c) => c.name === "bindTexture");
    expect(binds[0]!.args[1]).toBe(texture);
    expect(binds[binds.length - 1]!.args).toEqual([fake.enumOf("TEXTURE_2D"), null]);
    expect(names.indexOf("framebufferTexture2D")).toBeLessThan(names.lastIndexOf("bindTexture"));
  });

  test("a draw that raises a GL error throws, naming the error; a clean one does not", () => {
    const { fake, log, p } = probe();
    const program = { shaders: [{ type: fake.enumOf("FRAGMENT_SHADER"), src: "broken" }] } as unknown as WebGLProgram;
    p.draw(program, "fine");
    fake.failDraw.add("broken");
    expect(() => p.draw(program, "occlusion")).toThrow("its first draw raised INVALID_OPERATION (the link had reported success)");
    // The program's own failure is the build's to report, not the log's.
    expect(log.list()).toEqual([]);
    expect(p.drawn).toBe(2);
  });

  test("errors raised before the draw are logged as their own, never blamed on the program", () => {
    const { fake, log, p } = probe();
    fake.pending.push(INVALID_OPERATION);
    p.draw({} as WebGLProgram, "scene");
    expect(log.list()).toEqual([{ where: "before the first draw of scene", error: "INVALID_OPERATION", count: 1 }]);
  });

  test("a lost context is not a failed program", () => {
    const { fake, p } = probe();
    fake.lose();
    expect(() => p.draw({} as WebGLProgram, "scene")).toThrow(ContextLostError);
  });
});

describe("the renderer probes every program once, as it is built (E1)", () => {
  test("once per program, after its samplers are bound, and never per frame", () => {
    const { renderer, fake } = fakeRenderer({ eager: true }, { renderer: VULKAN });
    const madeBefore = fake.named("getError").length;
    pumpToIdle(renderer);
    const programs = fake.named("createProgram").length;
    expect(programs).toBe(renderer.programSpecs().length);
    expect(renderer.probed).toBe(programs);
    // Two reads a program: what was raised before its draw, then its draw's.
    expect(fake.named("getError").length - madeBefore).toBe(programs * 2);
    // Each program's draw comes after its samplers were bound (two sampler types on one unit would be an error).
    let current: unknown = null;
    const bound = new Set<unknown>();
    const drawnUnbound: unknown[] = [];
    for (const c of fake.calls) {
      if (c.name === "useProgram") current = c.args[0];
      else if (c.name === "uniform1i") bound.add(current);
      else if (c.name === "drawArrays" && !bound.has(current)) drawnUnbound.push(current);
    }
    expect(drawnUnbound).toEqual([]);
    // Built: nothing is probed or read again, pump after pump.
    const reads = fake.named("getError").length;
    const draws = fake.named("drawArrays").length;
    for (let i = 0; i < 20; i++) renderer.pump();
    expect(fake.named("getError")).toHaveLength(reads);
    expect(fake.named("drawArrays")).toHaveLength(draws);
  });

  test("a required program whose first draw fails stops the game, though its link reported success", () => {
    const { renderer } = fakeRenderer({ eager: true }, { renderer: D3D11_RENDERER, failDraw: [OCCLUSION_FS] });
    let thrown: unknown = null;
    try {
      pumpToIdle(renderer);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ProgramFailedError);
    const err = thrown as ProgramFailedError;
    expect(err.label).toBe("occlusion");
    expect(err.message).toContain(`The shader program "occlusion" failed on ${D3D11_RENDERER}`);
    expect(err.detail).toBe("its first draw raised INVALID_OPERATION (the link had reported success)");
    expect(consoleErrors.some((l) => l.includes('shader program "occlusion" failed on') && l.includes("Direct3D11"))).toBe(true);
  });

  test("an optional program whose first draw fails is skipped", () => {
    const { renderer } = fakeRenderer({ eager: true }, { renderer: VULKAN, failDraw: [SHOCK_FS] });
    pumpToIdle(renderer);
    expect(renderer.programFailures()).toEqual([{ label: "shock", error: "its first draw raised INVALID_OPERATION (the link had reported success)", required: false, fatal: false }]);
  });

  test("the probe can be switched off (?glprobe=0): the link is trusted, nothing is drawn or read", () => {
    const { renderer, fake } = fakeRenderer({ eager: true, probe: false }, { renderer: VULKAN, failDraw: [OCCLUSION_FS, COMPOSITE_FS] });
    pumpToIdle(renderer);
    expect(renderer.programFailures()).toEqual([]);
    expect(renderer.probed).toBe(0);
    expect(fake.named("getError")).toHaveLength(0);
  });
});

describe("the probe's draw is valid for every program the renderer registers", () => {
  const sets = [rendererPrograms(VULKAN), rendererPrograms(D3D11_RENDERER)];
  /** The shader without its comments. */
  const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

  test("every vertex attribute is a float (the probe's vertex array feeds floats)", () => {
    for (const specs of sets) {
      for (const { label, vs } of specs) {
        const attributes = [...code(vs).matchAll(/^\s*(?:layout\s*\([^)]*\)\s*)?in\s+(?:highp\s+|mediump\s+|lowp\s+)?(\w+)\s+\w+\s*;/gm)].map((m) => m[1]!);
        expect({ label, attributes: attributes.filter((t) => !/^(float|vec[234])$/.test(t)) }).toEqual({ label, attributes: [] });
      }
    }
  });

  test("every fragment shader writes floats, one of them to location 0 (the probe's target is one float texel)", () => {
    for (const specs of sets) {
      for (const { label, fs } of specs) {
        const outs = [...code(fs).matchAll(/^\s*(?:layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*)?out\s+(?:highp\s+|mediump\s+|lowp\s+)?(\w+)\s+\w+\s*;/gm)].map((m) => ({ location: Number(m[1] ?? 0), type: m[2]! }));
        expect({ label, outputs: outs.length > 0 }).toEqual({ label, outputs: true });
        expect({ label, notFloat: outs.filter((o) => !/^(float|vec[234])$/.test(o.type)) }).toEqual({ label, notFloat: [] });
        expect({ label, atZero: outs.some((o) => o.location === 0) }).toEqual({ label, atZero: true });
      }
    }
  });

  test("the Frame block is the only uniform block (the probe binds its buffer), and the body scratch the only sampler that is not a sampler2D (the world's samplers put it on a unit of its own)", () => {
    for (const specs of sets) {
      for (const { label, vs, fs } of specs) {
        for (const src of [vs, fs]) {
          const blocks = [...code(src).matchAll(/\buniform\s+(\w+)\s*\{/g)].map((m) => m[1]!);
          expect({ label, blocks: blocks.filter((b) => b !== "Frame") }).toEqual({ label, blocks: [] });
          const samplers = [...code(src).matchAll(/\buniform\s+(?:highp\s+|mediump\s+|lowp\s+)?([iu]?sampler\w+)\s+(\w+)/g)].map((m) => `${m[1]} ${m[2]}`);
          expect({ label, samplers: samplers.filter((x) => !x.startsWith("sampler2D ") && x !== "sampler2DArray uBodyScratch") }).toEqual({ label, samplers: [] });
        }
      }
    }
  });
});
