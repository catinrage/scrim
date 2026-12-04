/**
 * The melt map (heat melts the snow, the fix round): where heat has melted
 * the lying snow, one half float per texel over the whole map (MELT_RES a
 * metre; the model in render/melt-layout.ts). The client's heat stamps
 * (FrameView.melt, client/snow-melt.ts) are drawn in with a MAX blend, one
 * instanced draw a frame; the scene's snow reads it (glsl/weather-surface.ts
 * `meltAt`, texture unit TEX_UNIT.melt) against the clock (`uMelt`). Nothing
 * is drawn and nothing read while no heat has touched the snow.
 *
 * Its second channel holds what an area left on the ground under any sky
 * (appended, surfaces: FrameView.melt.frost and .water, client/frost-stamps.ts;
 * the scene's `stampAt` reads it), against the frost's own clock: an ice
 * pool's frost above zero — the same stamps, in the same instanced draw, the
 * same max — and standing water below zero, drawn after it with a min blend
 * (water lies over ice). That clock is the client's to restart (`frostWipe`:
 * the channel is wiped with it): it is never rebased.
 */
import { fitMapRes, maxTextureSize, Program, RenderTarget, type GL } from "./gl";
import type { MeltStamp, MeltView } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { TEX_UNIT } from "./glsl/common";
import { MELT_FS, MELT_SHIFT_FS, MELT_VS } from "./glsl/melt";
import { FULLSCREEN_VS } from "./glsl/scene";
import { GROUND_EMPTY, MELT_EMPTY, MELT_MAX_SIDE, MELT_MAX_TEXELS, MELT_RES, meltBase } from "./melt-layout";

/** A stamp's kind (its packed third value: glsl/melt.ts): heat on the snow, frost, standing water. */
const HEAT = 0;
const FROST = 1;
const WATER = 2;

/** Floats per packed stamp: the segment's ends, then r, melt (or how iced over, or how deep), its kind (0 heat, 1 frost, 2 water), 0. */
const STAMP_FLOATS = 8;
/** Stamps drawn per frame at most (a frame's heat is a few dozen). */
const MAX_MELT_STAMPS = 512;

export class MeltMap {
  readonly target: RenderTarget;
  /** Optional: if one failed to build, heat melts no snow (the map stays as it is). */
  private readonly stampBuild: ProgramBuild<Program>;
  private readonly shiftBuild: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly empty: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly packed = new Float32Array(MAX_MELT_STAMPS * STAMP_FLOATS);
  /** The part of the clock already taken off every stored value (melt-layout.ts meltBase). */
  private base = 0;
  /** Nothing melted since the last clear (a rebase has nothing to lower). */
  private blank = true;
  mapW = 1;
  mapH = 1;
  /** Effective texels per metre (MELT_RES on normal maps; scaled down on big worlds to fit VRAM and GL_MAX_TEXTURE_SIZE). */
  res = MELT_RES;
  /** Stamps drawn so far (debug). */
  stamped = 0;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, 1, 1, gl.RG16F, gl.RG, gl.HALF_FLOAT, false, gl.LINEAR);
    this.buffer = gl.createBuffer()!;
    this.vao = this.createVao();
    this.empty = gl.createVertexArray()!;
    this.clear();
    this.stampBuild = programs.request("melt", MELT_VS, MELT_FS, (p) => p.use().f("uTexel", 1 / this.res), "boot", "optional", "melting snow");
    this.shiftBuild = programs.request("melt-shift", FULLSCREEN_VS, MELT_SHIFT_FS, () => {}, "boot", "optional", "melting snow");
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /** Size the map for a level (clears it), enforcing GL_MAX_TEXTURE_SIZE and the VRAM budget. */
  resize(mapW: number, mapH: number): void {
    this.mapW = mapW;
    this.mapH = mapH;
    const maxSide = Math.min(maxTextureSize(this.gl), MELT_MAX_SIDE);
    this.res = fitMapRes(mapW, mapH, MELT_RES, maxSide, MELT_MAX_TEXELS);
    const w = Math.min(maxSide, Math.max(1, Math.round(mapW * this.res)));
    const h = Math.min(maxSide, Math.max(1, Math.round(mapH * this.res)));
    this.target.resize(w, h);
    this.clear();
  }

  /** Nothing melted anywhere, nothing frozen, no water: both channels empty. */
  clear(): void {
    this.wipe(true, true);
  }

  /** Empty the channels named (the melt's; the frost's and water's), the other left as it is. */
  private wipe(heat: boolean, ground: boolean): void {
    const { gl } = this;
    this.target.bind();
    gl.colorMask(heat, ground, false, false);
    gl.clearColor(MELT_EMPTY, GROUND_EMPTY, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (heat) this.blank = true;
  }

  /**
   * This frame's heat, frost and water (`wipe`: a restart's clear too). Called by the renderer with blending and depth
   * off, before it binds the world's textures (the map is unbound while drawn into); leaves blending off.
   */
  update(melt: MeltView | undefined, wipe: boolean): void {
    if (wipe) this.clear();
    else if (melt?.clear || melt?.frostWipe) this.wipe(melt.clear, melt.frostWipe === true);
    if (!melt) return;
    const { gl } = this;
    const stampProgram = this.stampBuild.program;
    const shiftProgram = this.shiftBuild.program;
    const base = meltBase(melt.clock);
    const shift = base !== this.base && !this.blank;
    const frost = melt.frost?.length ?? 0;
    const water = melt.water?.length ?? 0;
    if (!shift && melt.stamps.length === 0 && frost === 0 && water === 0) {
      this.base = base;
      return;
    }
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.melt);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.target.bind();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (shift && shiftProgram) {
      // The clock passed a rebase: every stored value of the melt's channel drops with it (added: blend ONE, ONE).
      gl.blendEquation(gl.FUNC_ADD);
      shiftProgram.use().f("uShift", this.base - base);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.base = base;
    if (stampProgram) {
      stampProgram.use().f2("uMapSize", this.mapW, this.mapH).f2("uClock", melt.clock - base, melt.frostClock ?? 0).f("uTexel", 1 / this.res);
      // Heat and frost keep the larger of what was there and themselves; then water, below zero, the smaller.
      const heat = this.pack(melt.stamps, HEAT, 0);
      const n = melt.frost ? this.pack(melt.frost, FROST, heat) : heat;
      this.stamp(n, gl.MAX);
      if (heat > 0) this.blank = false;
      if (melt.water) this.stamp(this.pack(melt.water, WATER, 0), gl.MIN);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Draw the first `n` packed stamps under blend equation `equation` (the stamp program in use, the map bound). */
  private stamp(n: number, equation: number): void {
    if (n <= 0) return;
    const { gl } = this;
    gl.blendEquation(equation);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, n * STAMP_FLOATS), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    this.stamped += n;
  }

  dispose(): void {
    this.target.dispose();
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteVertexArray(this.empty);
  }

  /** Pack `stamps` of kind `channel` from slot `n` on; the slots filled so far. */
  private pack(stamps: readonly MeltStamp[], channel: number, n: number): number {
    for (const s of stamps) {
      if (n >= MAX_MELT_STAMPS) break;
      if (!(s.r > 0) || !(s.melt > 0) || !Number.isFinite(s.x + s.y + s.x2 + s.y2)) continue;
      this.packed.set([s.x, s.y, s.x2, s.y2, s.r, s.melt, channel, 0], n++ * STAMP_FLOATS);
    }
    return n;
  }

  private createVao(): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STAMP_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }
}
