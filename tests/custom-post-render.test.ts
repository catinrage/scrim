/**
 * WebGL2 CustomPostPass tests: zero overhead when inactive, Tier 1 grade pass, Tier 4 lazy custom shader
 * compilation & uniform packing, ping-pong when both active, compile-error isolation, frame-time watchdog,
 * package shader cleanup, and FXC shader cost verification.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  clearInstalledCustomShaders,
  installCustomShaders,
  parsePackageShaders,
} from "../src/packages/shaders";
import {
  CUSTOM_SHADER_WATCHDOG_STRIKES,
  CustomPostPass,
  isCustomGradeActive,
  packCustomUniforms,
} from "../src/render/custom-post";
import type { CustomPostView, FrameView } from "../src/render/frame";
import type { GL, Program } from "../src/render/gl";
import { CUSTOM_GRADE_FS } from "../src/render/glsl/custom-post";
import type { ProgramBuild } from "../src/render/program-builds";
import type { ProgramRegistry } from "../src/render/renderer-programs";
import { fxcSeconds, glslCost } from "../tools/glsl-cost";
import { BUDGET_S } from "../tools/shader-budgets";

const enc = new TextEncoder();

interface FakeGlLog {
  drawArrays: number;
  bindFramebufferCalls: (WebGLFramebuffer | null)[];
  useProgramCalls: (WebGLProgram | null)[];
  uniform4fvCalls: { data: number[] }[];
  failNextLink: boolean;
}

function createFakeGl(): { gl: GL; log: FakeGlLog } {
  const log: FakeGlLog = {
    drawArrays: 0,
    bindFramebufferCalls: [],
    useProgramCalls: [],
    uniform4fvCalls: [],
    failNextLink: false,
  };
  let nextId = 1;
  const failedPrograms = new Set<object>();

  const glObj: Record<string, unknown> = {
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    UNPACK_ALIGNMENT: 0x0cf5,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    LINK_STATUS: 0x8b82,
    COMPILE_STATUS: 0x8b81,
    TRIANGLES: 4,
    BLEND: 0x0be2,
    DEPTH_TEST: 0x0b71,
    createTexture: () => ({ id: nextId++, kind: "tex" }),
    deleteTexture: () => {},
    createFramebuffer: () => ({ id: nextId++, kind: "fbo" }),
    deleteFramebuffer: () => {},
    bindFramebuffer: (_t: number, fb: WebGLFramebuffer | null) => log.bindFramebufferCalls.push(fb),
    framebufferTexture2D: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    activeTexture: () => {},
    bindTexture: () => {},
    pixelStorei: () => {},
    texImage2D: () => {},
    texParameteri: () => {},
    viewport: () => {},
    bindVertexArray: () => {},
    disable: () => {},
    createProgram: () => ({ id: nextId++, kind: "prog" }),
    deleteProgram: () => {},
    createShader: () => ({ id: nextId++, kind: "shader" }),
    deleteShader: () => {},
    shaderSource: () => {},
    compileShader: () => {},
    attachShader: () => {},
    linkProgram: (p: object) => {
      if (log.failNextLink) {
        log.failNextLink = false;
        failedPrograms.add(p);
      }
    },
    getProgramParameter: (p: object, pname: number) => (pname === 0x8b82 ? !failedPrograms.has(p) : true),
    getShaderParameter: () => true,
    getShaderInfoLog: () => "mock compile error",
    getProgramInfoLog: () => "mock link error",
    isContextLost: () => false,
    useProgram: (p: WebGLProgram | null) => log.useProgramCalls.push(p),
    getUniformLocation: (_p: WebGLProgram, name: string) => ({ name }),
    uniform1i: () => {},
    uniform1f: () => {},
    uniform2f: () => {},
    uniform3f: () => {},
    uniform4f: () => {},
    uniform4fv: (_loc: unknown, data: Float32Array) => log.uniform4fvCalls.push({ data: [...data] }),
    drawArrays: () => { log.drawArrays++; },
  };
  return { gl: glObj as unknown as GL, log };
}

function createFakeProgram(gl: GL): Program {
  const handle = gl.createProgram()!;
  return {
    handle,
    label: "custom-grade",
    use() { gl.useProgram(handle); return this; },
    i() { return this; },
    f() { return this; },
    f2() { return this; },
    f3() { return this; },
    f4() { return this; },
    f4v() { return this; },
    dispose() {},
  } as unknown as Program;
}

function createFakeRegistry(gl: GL): ProgramRegistry {
  return {
    request(_label, _vs, _fs, setup) {
      const prog = createFakeProgram(gl);
      setup(prog);
      return {
        label: "custom-grade",
        program: prog,
        ready: true,
        failed: false,
        retired: false,
        get: () => prog,
      } as unknown as ProgramBuild<Program>;
    },
  } as ProgramRegistry;
}

function baseView(overrides: Partial<FrameView> = {}): FrameView {
  return {
    time: 1.5,
    dt: 0.016,
    ...overrides,
  } as FrameView;
}

function noirPost(): CustomPostView {
  return {
    saturation: 0,
    contrast: 1.3,
    brightness: 0,
    exposure: 1,
    tint: [1, 1, 1],
    tintStrength: 0,
    shadowTint: [1, 1, 1],
    highlightTint: [1, 1, 1],
    splitToneStrength: 0,
    hueShift: 0,
    sepia: 0,
    invert: 0,
    posterize: 0,
    pixelate: 0,
    scanlines: 0,
    vignette: 0.3,
    grain: 0,
    chromaticAberration: 0,
    blur: 0,
    bloom: 1,
    roll: 0,
    fogColor: [0, 0, 0],
    fogDensity: 0,
  };
}

const VALID_CUSTOM_FRAG = `
// @uniform strength 2
vec4 scrimPost(vec2 uv, vec4 color) {
  return vec4(mix(color.rgb, vec3(1.0) - color.rgb, strength.x), 1.0);
}
`;

afterEach(() => {
  clearInstalledCustomShaders();
});

describe("CustomPostPass WebGL2 pipeline and safety", () => {
  test("CUSTOM_GRADE_FS stays far below the FXC shader budget", () => {
    const est = fxcSeconds(glslCost(CUSTOM_GRADE_FS));
    expect(est).toBeLessThan(1.5);
    expect(est).toBeLessThan(BUDGET_S);
  });

  test("does zero extra draw calls when neither customPost nor customShader is active", () => {
    const { gl, log } = createFakeGl();
    const pass = new CustomPostPass(gl, createFakeRegistry(gl));
    const view = baseView();
    expect(isCustomGradeActive(undefined)).toBe(false);
    expect(pass.beginComposite(view, 1280, 720)).toBeNull();
    pass.finish(view, {} as WebGLVertexArrayObject, {} as WebGLTexture, 1280, 720);
    expect(log.drawArrays).toBe(0);
    pass.dispose();
  });

  test("runs Tier 1 grade pass, Tier 4 custom shader pass, and ping-pong when both are active", () => {
    const { gl, log } = createFakeGl();
    const pass = new CustomPostPass(gl, createFakeRegistry(gl));
    const reg = pass.registerShader("invert-fx", VALID_CUSTOM_FRAG);
    expect(reg.ok).toBe(true);

    // 1. Tier 1 grade only -> 1 draw directly to screen (null framebuffer)
    const gradeOnly = baseView({ customPost: noirPost() });
    const target1 = pass.beginComposite(gradeOnly, 1280, 720);
    expect(target1).not.toBeNull();
    pass.finish(gradeOnly, {} as WebGLVertexArrayObject, {} as WebGLTexture, 1280, 720);
    expect(log.drawArrays).toBe(1);
    expect(log.bindFramebufferCalls[log.bindFramebufferCalls.length - 1]).toBeNull();

    // 2. Tier 4 custom shader disabled via Settings -> 0 draws!
    log.drawArrays = 0;
    const disabledShader = baseView({ customShader: { id: "invert-fx", uniforms: { strength: 0.5 }, enabled: false } });
    expect(pass.beginComposite(disabledShader, 1280, 720)).toBeNull();
    expect(log.drawArrays).toBe(0);

    // 3. Both Tier 1 grade + Tier 4 custom shader -> 2 draws (targetA -> targetB -> screen) and uniform slot 2 packed!
    log.drawArrays = 0;
    log.uniform4fvCalls.length = 0;
    const both = baseView({
      customPost: noirPost(),
      customShader: { id: "invert-fx", uniforms: { strength: 0.75, uCustom0: [0.1, 0.2, 0.3, 0.4] }, enabled: true },
    });
    expect(pass.beginComposite(both, 1280, 720)).not.toBeNull();
    pass.finish(both, {} as WebGLVertexArrayObject, {} as WebGLTexture, 1280, 720);
    expect(log.drawArrays).toBe(2);
    expect(log.bindFramebufferCalls[log.bindFramebufferCalls.length - 1]).toBeNull();
    expect(log.uniform4fvCalls).toHaveLength(1);
    const packed = log.uniform4fvCalls[0]!.data;
    expect(packed[0]).toBeCloseTo(0.1, 5);
    expect(packed[8]).toBeCloseTo(0.75, 5); // slot 2 (`strength`) = offset 8
    pass.dispose();
  });

  test("catches shader compile/link failure gracefully and disables via frame-time watchdog without crashing", () => {
    const { gl, log } = createFakeGl();
    const pass = new CustomPostPass(gl, createFakeRegistry(gl));
    const notices: string[] = [];
    pass.onNotice = (m) => notices.push(m);

    // Compile/link failure
    pass.registerShader("broken-fx", VALID_CUSTOM_FRAG);
    log.failNextLink = true;
    const brokenView = baseView({ customShader: { id: "broken-fx", uniforms: {}, enabled: true } });
    expect(pass.beginComposite(brokenView, 640, 360)).toBeNull();
    expect(pass.disabledShaders()).toContain("broken-fx");
    expect(notices.length).toBe(1);
    // Subsequent frames skip cleanly without emitting duplicate notices.
    expect(pass.beginComposite(brokenView, 640, 360)).toBeNull();
    expect(notices.length).toBe(1);

    // Watchdog trips after sustained slow frames
    pass.registerShader("slow-fx", VALID_CUSTOM_FRAG);
    const slowView = baseView({ customShader: { id: "slow-fx", uniforms: {}, enabled: true } });
    expect(pass.beginComposite(slowView, 640, 360)).not.toBeNull();
    pass.finish(slowView, {} as WebGLVertexArrayObject, {} as WebGLTexture, 640, 360);
    for (let i = 0; i < CUSTOM_SHADER_WATCHDOG_STRIKES; i++) {
      pass.recordShaderTiming("slow-fx", 20, 0.05);
    }
    expect(pass.disabledShaders()).toContain("slow-fx");
    expect(pass.beginComposite(slowView, 640, 360)).toBeNull();
    pass.dispose();
  });

  test("installCustomShaders installs package shaders and cleans them up on unload", () => {
    const { gl } = createFakeGl();
    const pass = new CustomPostPass(gl, createFakeRegistry(gl));
    const shaders = parsePackageShaders(new Map([["shaders/pkg-fx.frag", enc.encode(VALID_CUSTOM_FRAG)]]));
    const uninstall = installCustomShaders(shaders);
    const view = baseView({ customShader: { id: "pkg-fx", uniforms: { strength: 0.4 }, enabled: true } });

    expect(pass.beginComposite(view, 640, 360)).not.toBeNull();
    pass.finish(view, {} as WebGLVertexArrayObject, {} as WebGLTexture, 640, 360);

    // Unload package -> shader no longer resolves
    uninstall();
    expect(pass.beginComposite(view, 640, 360)).toBeNull();
    pass.dispose();
  });

  test("packCustomUniforms maps @uniform slots, uCustom0..15, and arbitrary named uniforms deterministically", () => {
    const buf = new Float32Array(64);
    const slots = new Map<string, number>([["intensity", 3]]);
    packCustomUniforms({ intensity: 0.9, uCustom1: [1, 2, 3, 4], alpha: 0.25, beta: [5, 6] }, slots, buf);
    // alpha -> slot 0, uCustom1 -> slot 1, beta -> slot 2, intensity -> slot 3
    expect(buf[0]).toBeCloseTo(0.25, 5);
    expect(buf[4]).toBe(1);
    expect(buf[5]).toBe(2);
    expect(buf[6]).toBe(3);
    expect(buf[7]).toBe(4);
    expect(buf[8]).toBe(5);
    expect(buf[9]).toBe(6);
    expect(buf[12]).toBeCloseTo(0.9, 5);
  });
});
