/**
 * A recording fake WebGL2 context (not a test file itself), for tests of what the renderer asks of GL without a
 * browser: every call is recorded in order; programs know their sources, so a test can make one fail to link, or make
 * every draw with one raise a GL error (as ANGLE's D3D11 backend does when FXC rejects a pixel shader at its first
 * draw); `getError` hands the raised errors back one read at a time, as WebGL does; the context can be lost.
 * `fakeRenderer` builds the real Renderer over it (tests/null-renderer.ts is the one that records nothing).
 */
import { Renderer, type RendererOptions } from "../src/render/renderer";

/** WebGL's own values for the enums the tests tell apart; every other constant reads as a number of its own. */
const ENUMS: Readonly<Record<string, number>> = {
  NO_ERROR: 0,
  INVALID_ENUM: 0x0500,
  INVALID_VALUE: 0x0501,
  INVALID_OPERATION: 0x0502,
  OUT_OF_MEMORY: 0x0505,
  CONTEXT_LOST_WEBGL: 0x9242,
  TRIANGLES: 4,
  TRIANGLE_STRIP: 5,
  COLOR_BUFFER_BIT: 0x4000,
  DEPTH_BUFFER_BIT: 0x0100,
  FRAMEBUFFER: 0x8d40,
  FRAMEBUFFER_COMPLETE: 0x8cd5,
  TEXTURE_2D: 0x0de1,
  TEXTURE0: 0x84c0,
  UNIFORM_BUFFER: 0x8a11,
  LINK_STATUS: 0x8b82,
  COMPILE_STATUS: 0x8b81,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  RGBA16F: 0x881a,
  RGBA8: 0x8058,
  RG16F: 0x822f,
  MAX_TEXTURE_SIZE: 0x0d33,
};

const COMPLETION_STATUS_KHR = 0x91b1;
const UNMASKED_VENDOR_WEBGL = 0x9245;
const UNMASKED_RENDERER_WEBGL = 0x9246;

export interface GlCall {
  readonly name: string;
  readonly args: readonly unknown[];
}

interface FakeShader {
  readonly type: number;
  src: string;
}

export interface FakeProgram {
  readonly shaders: FakeShader[];
  deleted: boolean;
}

export interface FakeGlOptions {
  /** The GPU and driver the context reports (WEBGL_debug_renderer_info's unmasked renderer). */
  readonly renderer?: string;
  /** KHR_parallel_shader_compile (default: there). */
  readonly parallel?: boolean;
  /** Fragment sources whose program fails to link. */
  readonly failLink?: readonly string[];
  /** Fragment sources whose program raises INVALID_OPERATION at every draw (the link reports success). */
  readonly failDraw?: readonly string[];
  /** Reported GL_MAX_TEXTURE_SIZE (default: 8192). */
  readonly maxTextureSize?: number;
  /** Extensions that return null (e.g. "EXT_color_buffer_float" to test restore failure). */
  readonly failExt?: readonly string[];
}

export interface FakeGl {
  readonly gl: WebGL2RenderingContext;
  /** Every call made, in order. */
  readonly calls: GlCall[];
  /** Errors raised and not read yet (push a code to raise one from outside a draw). */
  readonly pending: number[];
  /** The fragment sources whose program raises INVALID_OPERATION at every draw (add one to break a program later). */
  readonly failDraw: Set<string>;
  /** Lose the context: every question answers null from now on, `getError` says so once. */
  lose(): void;
  /** Restore a lost context (for `webglcontextrestored` tests). */
  restore(): void;
  /** Extensions to fail dynamically (mutate between lose/restore to test failed restoration). */
  readonly failExt: Set<string>;
  /** The calls named `name`. */
  named(name: string): GlCall[];
  /** The fragment source of the program in use (""), and of a program object. */
  fragmentOf(program: unknown): string;
  /** A GL constant's value in this fake. */
  enumOf(name: string): number;
  /** GL objects made and not freed, by kind ("Texture", "Framebuffer", "Buffer", "Program", "Shader" …), and in all. */
  objects(): { readonly total: number; readonly byKind: Readonly<Record<string, number>> };
}

export function fakeGl(options: FakeGlOptions = {}): FakeGl {
  const calls: GlCall[] = [];
  const pending: number[] = [];
  const failDraw = new Set(options.failDraw ?? []);
  const failExt = new Set(options.failExt ?? []);
  const ids = new Map<string, number>();
  let lost = false;
  let lostSaid = false;
  let current: FakeProgram | null = null;
  const enumOf = (name: string): number => {
    const known = ENUMS[name];
    if (known !== undefined) return known;
    let id = ids.get(name);
    if (id === undefined) {
      id = 0x100000 + ids.size;
      ids.set(name, id);
    }
    return id;
  };
  const fragmentOf = (program: unknown): string => (program as FakeProgram | null)?.shaders?.find((s) => s.type === ENUMS.FRAGMENT_SHADER)?.src ?? "";
  const draw = (): void => {
    // (WebGL keeps one flag per kind of error until it is read, however many calls raised it.)
    if (!lost && current && failDraw.has(fragmentOf(current)) && !pending.includes(ENUMS.INVALID_OPERATION!)) pending.push(ENUMS.INVALID_OPERATION!);
  };
  const own: Record<string, (...args: never[]) => unknown> = {
    getExtension: (name: string) => {
      if (failExt.has(name)) return null;
      if (name === "KHR_parallel_shader_compile") return options.parallel === false ? null : { COMPLETION_STATUS_KHR };
      if (name === "WEBGL_debug_renderer_info") return { UNMASKED_VENDOR_WEBGL, UNMASKED_RENDERER_WEBGL };
      if (name === "EXT_disjoint_timer_query_webgl2") return null;
      return {};
    },
    getParameter: (p: number) =>
      p === UNMASKED_RENDERER_WEBGL
        ? (options.renderer ?? "Fake GL")
        : p === UNMASKED_VENDOR_WEBGL
          ? "Fake vendor"
          : p === ENUMS.MAX_TEXTURE_SIZE
            ? (options.maxTextureSize ?? 8192)
            : 16,
    checkFramebufferStatus: () => ENUMS.FRAMEBUFFER_COMPLETE,
    isContextLost: () => lost,
    getError: () => {
      if (lost) {
        const first = !lostSaid;
        lostSaid = true;
        return first ? ENUMS.CONTEXT_LOST_WEBGL : ENUMS.NO_ERROR;
      }
      return pending.shift() ?? ENUMS.NO_ERROR;
    },
    createProgram: () => ({ shaders: [], deleted: false }) satisfies FakeProgram,
    createShader: (type: number) => ({ type, src: "" }) satisfies FakeShader,
    shaderSource: (shader: FakeShader, src: string) => {
      shader.src = src;
    },
    attachShader: (program: FakeProgram, shader: FakeShader) => {
      program.shaders.push(shader);
    },
    deleteProgram: (program: FakeProgram) => {
      program.deleted = true;
    },
    getProgramParameter: (program: FakeProgram, pname: number) => {
      if (lost) return null;
      if (pname === COMPLETION_STATUS_KHR) return true;
      if (pname === ENUMS.LINK_STATUS) return !options.failLink?.includes(fragmentOf(program));
      return true;
    },
    getShaderParameter: () => (lost ? null : true),
    getShaderInfoLog: () => "",
    getProgramInfoLog: () => "the fake's link error",
    getUniformLocation: (_program: FakeProgram, name: string) => ({ name }),
    useProgram: (program: FakeProgram | null) => {
      current = program;
    },
    drawArrays: draw,
    drawArraysInstanced: draw,
    drawElements: draw,
    drawElementsInstanced: draw,
  };
  /** Objects alive by kind: every `createX` counts one, every `deleteX` of an object takes one. */
  const alive = new Map<string, number>();
  const count = (name: string, args: readonly unknown[]): void => {
    if (name.startsWith("create")) alive.set(name.slice(6), (alive.get(name.slice(6)) ?? 0) + 1);
    else if (name.startsWith("delete") && args[0]) alive.set(name.slice(6), (alive.get(name.slice(6)) ?? 0) - 1);
  };
  const recorded = new Map<string, (...args: unknown[]) => unknown>();
  const target: Record<string, unknown> = {};
  const gl = new Proxy(target, {
    get: (t, key) => {
      if (typeof key !== "string") return undefined;
      // (What a wrapper put on the context — render/gpu-memory.ts — is the context's own.)
      if (key in t) return t[key];
      if (/^[A-Z_0-9]+$/.test(key)) return enumOf(key);
      let fn = recorded.get(key);
      if (!fn) {
        const impl = own[key] as ((...args: unknown[]) => unknown) | undefined;
        fn = (...args: unknown[]) => {
          calls.push({ name: key, args });
          count(key, args);
          return impl ? impl(...args) : {};
        };
        recorded.set(key, fn);
      }
      return fn;
    },
  }) as unknown as WebGL2RenderingContext;
  return {
    gl,
    calls,
    pending,
    failDraw,
    failExt,
    lose: () => {
      lost = true;
    },
    restore: () => {
      lost = false;
      lostSaid = false;
      pending.length = 0;
      current = null;
    },
    named: (name) => calls.filter((c) => c.name === name),
    fragmentOf,
    enumOf,
    objects: () => {
      const byKind = Object.fromEntries(alive);
      return { total: Object.values(byKind).reduce((a, b) => a + b, 0), byKind };
    },
  };
}

/**
 * Run `fn` with a `window` to read (the renderer reads its devicePixelRatio as it is made and as it draws a frame),
 * and put things back as they were: gone again when there was none (never left as `undefined` for the next file in
 * the same process).
 */
export function withWindow<T>(fn: () => T): T {
  const g = globalThis as Record<string, unknown>;
  const stub = g.window === undefined;
  if (stub) g.window = { devicePixelRatio: 1, addEventListener() {} };
  try {
    return fn();
  } finally {
    if (stub) delete g.window;
  }
}

/** The real Renderer over a fake context (a 1280 × 720 canvas), and the fake. Draw its frames inside `withWindow`. */
export function fakeRenderer(options: RendererOptions = {}, glOptions: FakeGlOptions = {}): { renderer: Renderer; fake: FakeGl } {
  const fake = fakeGl(glOptions);
  const canvas = { getContext: () => fake.gl, clientWidth: 1280, clientHeight: 720, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { renderer: withWindow(() => new Renderer(canvas, options)), fake };
}

/** Pump the renderer's builds until none is queued or building (throws what the builds throw). */
export function pumpToIdle(renderer: Renderer, max = 400): void {
  for (let i = 0; i < max; i++) {
    renderer.pump();
    if (renderer.buildsIdle && i > 0) return;
  }
  throw new Error("the builds never went idle");
}
