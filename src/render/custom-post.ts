/**
 * Dedicated optional WebGL2 post-processing pass for Tier 1 scriptable grading & Tier 4 custom GLSL shaders.
 *
 * - Zero draw calls and zero extra FBO memory when neither custom grade nor custom shader is active.
 * - Lazily allocates RGBA8 ping-pong targets on first active frame.
 * - Compiles validated Tier 4 package shaders lazily on first use, catching compile/link errors gracefully
 *   (marking broken shaders and reporting once without crashing the renderer).
 * - Includes a frame-time watchdog that cleanly disables runaway custom shaders if they repeatedly exceed
 *   the safe frame budget.
 */
import {
  customShaderRegistryVersion,
  getInstalledCustomShader,
  type ValidatedPackageShader,
} from "../packages/shaders";
import type { CustomPostView, CustomShaderView, FrameView } from "./frame";
import { type GL, Program, RenderTarget } from "./gl";
import { TEX_UNIT } from "./glsl/common";
import { CUSTOM_GRADE_FS } from "./glsl/custom-post";
import { FULLSCREEN_VS } from "./glsl/scene";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";
import { MAX_CUSTOM_UNIFORM_SLOTS, validateCustomPostShader } from "./shader-validator";

/** Per-draw CPU/sync threshold (ms) considered slow for the custom shader watchdog. */
export const CUSTOM_SHADER_SLOW_DRAW_MS = 12;
/** Sustained frame dt threshold (s) considered too slow while a custom shader is active. */
export const CUSTOM_SHADER_SLOW_FRAME_DT = 0.04;
/** Consecutive slow frames before the watchdog disables a custom shader. */
export const CUSTOM_SHADER_WATCHDOG_STRIKES = 10;

const DEG_TO_RAD = Math.PI / 180;

interface CachedCustomShader {
  readonly id: string;
  readonly wrappedSource: string;
  readonly uniformSlots: ReadonlyMap<string, number>;
  program: Program | null;
  broken: boolean;
  watchdogTripped: boolean;
  slowFrames: number;
  error: string;
}

/** True when `p` carries any non-identity Tier 1 grade, roll, or atmospheric fog tint. */
export function isCustomGradeActive(p: CustomPostView | undefined): p is CustomPostView {
  if (!p) return false;
  return (
    Math.abs(p.saturation - 1) > 1e-4 ||
    Math.abs(p.contrast - 1) > 1e-4 ||
    Math.abs(p.brightness) > 1e-4 ||
    Math.abs(p.exposure - 1) > 1e-4 ||
    p.tintStrength > 1e-4 ||
    p.splitToneStrength > 1e-4 ||
    Math.abs(p.hueShift) > 1e-3 ||
    p.sepia > 1e-4 ||
    p.invert > 1e-4 ||
    p.posterize >= 1.5 ||
    p.pixelate >= 1.5 ||
    p.scanlines > 1e-4 ||
    p.vignette > 1e-4 ||
    p.grain > 1e-4 ||
    p.chromaticAberration > 1e-4 ||
    p.blur > 1e-4 ||
    Math.abs(p.roll) > 1e-4 ||
    p.fogDensity > 1e-4
  );
}

/**
 * Pack named or indexed custom uniforms into a 64-float (`16 × vec4`) buffer matching `uniform vec4 uCustom[16]`.
 * Priority: explicit `// @uniform <name> <slot>` metadata > `uCustom0..15` / `0..15` > sorted remaining keys.
 */
export function packCustomUniforms(
  uniforms: Readonly<Record<string, number | readonly number[]>>,
  uniformSlots: ReadonlyMap<string, number>,
  out: Float32Array,
): void {
  out.fill(0);
  const used = new Uint8Array(MAX_CUSTOM_UNIFORM_SLOTS);
  const deferred: [string, number | readonly number[]][] = [];

  const writeSlot = (slot: number, val: number | readonly number[]): void => {
    if (slot < 0 || slot >= MAX_CUSTOM_UNIFORM_SLOTS) return;
    used[slot] = 1;
    const base = slot * 4;
    if (typeof val === "number") {
      out[base] = Number.isFinite(val) ? val : 0;
    } else {
      for (let i = 0; i < Math.min(4, val.length); i++) {
        const v = val[i]!;
        out[base + i] = Number.isFinite(v) ? v : 0;
      }
    }
  };

  for (const [k, v] of Object.entries(uniforms)) {
    const mapped = uniformSlots.get(k);
    if (mapped !== undefined) {
      writeSlot(mapped, v);
      continue;
    }
    const idxMatch = /^(?:u?[Cc]ustom)?(\d+)$/.exec(k);
    if (idxMatch) {
      const slot = Number(idxMatch[1]!);
      if (slot >= 0 && slot < MAX_CUSTOM_UNIFORM_SLOTS) {
        writeSlot(slot, v);
        continue;
      }
    }
    deferred.push([k, v]);
  }

  deferred.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let cursor = 0;
  for (const [, v] of deferred) {
    while (cursor < MAX_CUSTOM_UNIFORM_SLOTS && used[cursor] === 1) cursor++;
    if (cursor >= MAX_CUSTOM_UNIFORM_SLOTS) break;
    writeSlot(cursor++, v);
  }
}

export class CustomPostPass {
  private readonly gradeBuild: ProgramBuild<Program>;
  private targetA: RenderTarget | null = null;
  private targetB: RenderTarget | null = null;
  private readonly localShaders = new Map<string, ValidatedPackageShader>();
  private readonly cache = new Map<string, CachedCustomShader>();
  private readonly uniformBuf = new Float32Array(MAX_CUSTOM_UNIFORM_SLOTS * 4);
  private registryVersion = -1;
  private pendingGrade = false;
  private pendingShader: CachedCustomShader | null = null;
  /** Optional one-time notice callback when a custom shader fails compilation or trips the watchdog. */
  onNotice: ((message: string) => void) | null = null;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.gradeBuild = programs.request(
      "custom-grade",
      FULLSCREEN_VS,
      CUSTOM_GRADE_FS,
      (p) => p.use().i("uScene", TEX_UNIT.source),
      "use",
      "optional",
      "custom post-processing",
    );
  }

  /** Register a raw modder fragment shader directly on this renderer (validated via `validateCustomPostShader`). */
  registerShader(id: string, rawSource: string): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    const res = validateCustomPostShader(rawSource);
    if (!res.ok) return { ok: false, error: res.error };
    this.dropCached(id);
    this.localShaders.set(id, {
      id,
      path: `shaders/${id}.frag`,
      wrappedSource: res.wrappedSource,
      uniformSlots: res.uniformSlots,
      textureFetches: res.textureFetches,
      maxLoopDepth: res.maxLoopDepth,
    });
    return { ok: true };
  }

  /** Remove all cached/registered custom shaders and free their GL programs. */
  clearCustomShaders(): void {
    this.localShaders.clear();
    for (const entry of this.cache.values()) entry.program?.dispose();
    this.cache.clear();
  }

  /** IDs of custom shaders that failed compile/link or tripped the runtime watchdog. */
  disabledShaders(): string[] {
    const out: string[] = [];
    for (const e of this.cache.values()) if (e.broken || e.watchdogTripped) out.push(e.id);
    return out;
  }

  /** Record a draw/frame time sample for shader `id` (watchdog trips after sustained over-budget frames). */
  recordShaderTiming(id: string, drawMs: number, frameDt: number): boolean {
    const entry = this.cache.get(id);
    if (!entry || entry.broken || entry.watchdogTripped) return false;
    if (drawMs > CUSTOM_SHADER_SLOW_DRAW_MS || frameDt > CUSTOM_SHADER_SLOW_FRAME_DT) {
      entry.slowFrames++;
      if (entry.slowFrames >= CUSTOM_SHADER_WATCHDOG_STRIKES) {
        entry.watchdogTripped = true;
        entry.error = `Custom shader "${id}" exceeded frame budget (${entry.slowFrames} consecutive slow frames) and was disabled.`;
        this.emitNotice(entry.error);
        return true;
      }
    } else {
      entry.slowFrames = Math.max(0, entry.slowFrames - 1);
    }
    return false;
  }

  /**
   * Called right before `composite` draws. Returns an offscreen `RenderTarget` for `composite` to render into
   * when any Tier 1 grade or Tier 4 custom shader is active; returns `null` when inactive (zero overhead!).
   */
  beginComposite(view: FrameView, width: number, height: number): RenderTarget | null {
    this.syncRegistryVersion();
    const wantGrade = isCustomGradeActive(view.customPost);
    const gradeProg = wantGrade ? this.gradeBuild.get() : null;
    const shaderEntry = this.resolveShader(view.customShader);
    this.pendingGrade = gradeProg !== null;
    this.pendingShader = shaderEntry;
    if (!this.pendingGrade && !this.pendingShader) return null;
    return this.ensureTarget("a", width, height);
  }

  /**
   * Run the active Tier 1 grade and/or Tier 4 custom shader pass(es), outputting to the default framebuffer.
   */
  finish(view: FrameView, emptyVao: WebGLVertexArrayObject, bloomTex: WebGLTexture, width: number, height: number): void {
    const { gl } = this;
    const doGrade = this.pendingGrade && view.customPost !== undefined;
    const shader = this.pendingShader;
    this.pendingGrade = false;
    this.pendingShader = null;
    if (!doGrade && !shader) return;

    const srcA = this.targetA;
    if (!srcA) return;
    gl.bindVertexArray(emptyVao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    let customInputTex = srcA.texture;

    if (doGrade) {
      const gradeProg = this.gradeBuild.program;
      if (gradeProg) {
        if (shader) {
          const dstB = this.ensureTarget("b", width, height);
          dstB.bind();
          customInputTex = dstB.texture;
        } else {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, width, height);
        }
        this.drawGrade(gradeProg, srcA.texture, view.customPost!, view.time, width, height);
      }
    }

    if (shader && shader.program) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      const t0 = performance.now();
      try {
        this.drawCustomShader(shader, customInputTex, bloomTex, view.customShader!, view.time, width, height);
        const drawMs = performance.now() - t0;
        this.recordShaderTiming(shader.id, drawMs, view.dt);
      } catch (err) {
        this.markBroken(shader, err instanceof Error ? err.message : String(err));
        // Fall back to copying the graded/composited texture if custom shader draw threw.
        const gradeProg = this.gradeBuild.program;
        if (gradeProg) this.drawPassthrough(gradeProg, customInputTex, width, height);
      }
    }
  }

  dispose(): void {
    this.targetA?.dispose();
    this.targetB?.dispose();
    this.targetA = null;
    this.targetB = null;
    this.clearCustomShaders();
  }

  private drawGrade(prog: Program, srcTex: WebGLTexture, p: CustomPostView, time: number, width: number, height: number): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.source);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    const hueRad = p.hueShift * DEG_TO_RAD;
    const rollRad = p.roll;
    prog
      .use()
      .f2("uRes", width, height)
      .f("uTime", time)
      .f4("uGradeA", p.saturation, p.contrast, p.brightness, p.exposure)
      .f4("uGradeB", p.tint[0], p.tint[1], p.tint[2], p.tintStrength)
      .f4("uGradeC", p.shadowTint[0], p.shadowTint[1], p.shadowTint[2], p.splitToneStrength)
      .f4("uGradeD", p.highlightTint[0], p.highlightTint[1], p.highlightTint[2], Math.cos(hueRad))
      .f4("uGradeE", Math.sin(hueRad), p.sepia, p.invert, p.posterize)
      .f4("uGradeF", p.pixelate, p.scanlines, p.vignette, p.grain)
      .f4("uGradeG", p.chromaticAberration, p.blur, Math.cos(rollRad), Math.sin(rollRad))
      .f4("uGradeH", p.fogColor[0], p.fogColor[1], p.fogColor[2], p.fogDensity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawPassthrough(prog: Program, srcTex: WebGLTexture, width: number, height: number): void {
    this.drawGrade(
      prog,
      srcTex,
      {
        saturation: 1, contrast: 1, brightness: 0, exposure: 1,
        tint: [1, 1, 1], tintStrength: 0, shadowTint: [1, 1, 1], highlightTint: [1, 1, 1], splitToneStrength: 0,
        hueShift: 0, sepia: 0, invert: 0, posterize: 0, pixelate: 0, scanlines: 0, vignette: 0, grain: 0,
        chromaticAberration: 0, blur: 0, bloom: 1, roll: 0, fogColor: [0, 0, 0], fogDensity: 0,
      },
      0,
      width,
      height,
    );
  }

  private drawCustomShader(
    entry: CachedCustomShader,
    sceneTex: WebGLTexture,
    bloomTex: WebGLTexture,
    spec: CustomShaderView,
    time: number,
    width: number,
    height: number,
  ): void {
    const { gl } = this;
    const prog = entry.program!;
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.scene);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.bloom);
    gl.bindTexture(gl.TEXTURE_2D, bloomTex);
    packCustomUniforms(spec.uniforms, entry.uniformSlots, this.uniformBuf);
    prog
      .use()
      .i("uScene", TEX_UNIT.scene)
      .i("uBloom", TEX_UNIT.bloom)
      .f("uTime", time)
      .f2("uRes", width, height)
      .f4v("uCustom", this.uniformBuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private resolveShader(spec: CustomShaderView | undefined): CachedCustomShader | null {
    if (!spec || !spec.enabled || !spec.id) return null;
    const def = this.localShaders.get(spec.id) ?? getInstalledCustomShader(spec.id);
    if (!def) return null;

    let entry = this.cache.get(spec.id);
    if (entry && entry.wrappedSource !== def.wrappedSource) {
      this.dropCached(spec.id);
      entry = undefined;
    }
    if (!entry) {
      entry = {
        id: spec.id,
        wrappedSource: def.wrappedSource,
        uniformSlots: def.uniformSlots,
        program: null,
        broken: false,
        watchdogTripped: false,
        slowFrames: 0,
        error: "",
      };
      this.cache.set(spec.id, entry);
    }
    if (entry.broken || entry.watchdogTripped) return null;
    if (!entry.program) {
      try {
        const p = new Program(this.gl, FULLSCREEN_VS, entry.wrappedSource, `custom-shader:${entry.id}`);
        p.finalize();
        entry.program = p;
      } catch (err) {
        this.markBroken(entry, err instanceof Error ? err.message : String(err));
        return null;
      }
    }
    return entry;
  }

  private markBroken(entry: CachedCustomShader, reason: string): void {
    entry.broken = true;
    entry.error = reason;
    entry.program?.dispose();
    entry.program = null;
    this.emitNotice(`Custom shader "${entry.id}" failed and was disabled: ${reason.slice(0, 200)}`);
  }

  private emitNotice(msg: string): void {
    console.warn(`[render] ${msg}`);
    this.onNotice?.(msg);
  }

  private dropCached(id: string): void {
    const prev = this.cache.get(id);
    if (!prev) return;
    prev.program?.dispose();
    this.cache.delete(id);
  }

  private syncRegistryVersion(): void {
    const v = customShaderRegistryVersion();
    if (v === this.registryVersion) return;
    this.registryVersion = v;
    for (const [id, entry] of this.cache) {
      if (this.localShaders.has(id)) continue;
      const live = getInstalledCustomShader(id);
      if (!live || live.wrappedSource !== entry.wrappedSource) this.dropCached(id);
    }
  }

  private ensureTarget(slot: "a" | "b", width: number, height: number): RenderTarget {
    const cur = slot === "a" ? this.targetA : this.targetB;
    if (cur) {
      cur.resize(width, height);
      return cur;
    }
    const { gl } = this;
    const made = new RenderTarget(gl, width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, false, gl.LINEAR);
    if (slot === "a") this.targetA = made;
    else this.targetB = made;
    return made;
  }
}
