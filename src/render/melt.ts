/**
 * The melt map (heat melts the snow, the fix round): where heat has melted
 * the lying snow, one half float per texel over the whole map (MELT_RES a
 * metre; the model in render/melt-layout.ts). The client's heat stamps
 * (FrameView.melt, client/snow-melt.ts) are drawn in with a MAX blend, one
 * instanced draw a frame; the scene's snow reads it (glsl/weather-surface.ts
 * `meltAt`, texture unit TEX_UNIT.melt) against the clock (`uMelt`). Nothing
 * is drawn and nothing read while no heat has touched the snow.
 *
 * Its second channel holds frost the same way (appended, surfaces: an ice
 * pool stamped into the snow layer — FrameView.melt.frost,
 * client/frost-stamps.ts; `rimeAt` reads it), against the frost's own clock:
 * the same stamps, drawn in the same instanced draw, the same max and rebase.
 */
import { Program, RenderTarget, type GL } from "./gl";
import type { MeltStamp, MeltView } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { TEX_UNIT } from "./glsl/common";
import { MELT_FS, MELT_SHIFT_FS, MELT_VS } from "./glsl/melt";
import { FULLSCREEN_VS } from "./glsl/scene";
import { MELT_EMPTY, MELT_RES, meltBase } from "./melt-layout";

/** The map's channels: where heat melted the snow, and where frost was stamped. */
const HEAT = 0;
const FROST = 1;

/** Floats per packed stamp: the segment's ends, then r, melt (or how iced over), its channel (0 heat, 1 frost), 0. */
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
  /** The part of each clock already taken off every stored value of its channel (melt-layout.ts meltBase): the melt's, the frost's. */
  private readonly base = [0, 0];
  /** Nothing stamped into a channel since its last clear (a rebase has nothing to lower). */
  private readonly blank = [true, true];
  mapW = 1;
  mapH = 1;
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
    this.stampBuild = programs.request("melt", MELT_VS, MELT_FS, () => {}, "boot", "optional", "melting snow");
    this.shiftBuild = programs.request("melt-shift", FULLSCREEN_VS, MELT_SHIFT_FS, () => {}, "boot", "optional", "melting snow");
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /** Size the map for a level (clears it). */
  resize(mapW: number, mapH: number): void {
    this.mapW = mapW;
    this.mapH = mapH;
    this.target.resize(Math.max(1, Math.round(mapW * MELT_RES)), Math.max(1, Math.round(mapH * MELT_RES)));
    this.clear();
  }

  /** Nothing melted anywhere, and no frost: both channels empty. */
  clear(): void {
    this.wipe(true, true);
  }

  /** Empty the channels named (the melt's, the frost's), the other left as it is. */
  private wipe(heat: boolean, frost: boolean): void {
    const { gl } = this;
    this.target.bind();
    gl.colorMask(heat, frost, false, false);
    gl.clearColor(MELT_EMPTY, MELT_EMPTY, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (heat) this.blank[HEAT] = true;
    if (frost) this.blank[FROST] = true;
  }

  /**
   * This frame's heat and frost (`wipe`: a restart's clear too). Called by the renderer with blending and depth off,
   * before it binds the world's textures (the map is unbound while drawn into); leaves blending off.
   */
  update(melt: MeltView | undefined, wipe: boolean): void {
    if (wipe) this.clear();
    else if (melt?.clear) this.wipe(true, false);
    if (!melt) return;
    const { gl } = this;
    const stampProgram = this.stampBuild.program;
    const shiftProgram = this.shiftBuild.program;
    const frostClock = melt.frostClock ?? 0;
    const base = meltBase(melt.clock);
    const frostBase = meltBase(frostClock);
    const shiftHeat = base !== this.base[HEAT] && !this.blank[HEAT];
    const shiftFrost = frostBase !== this.base[FROST] && !this.blank[FROST];
    const frost = melt.frost;
    if (!shiftHeat && !shiftFrost && melt.stamps.length === 0 && (frost === undefined || frost.length === 0)) {
      this.base[HEAT] = base;
      this.base[FROST] = frostBase;
      return;
    }
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.melt);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.target.bind();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if ((shiftHeat || shiftFrost) && shiftProgram) {
      // A clock passed a rebase: every stored value of its channel drops with it (added: blend ONE, ONE).
      gl.blendEquation(gl.FUNC_ADD);
      shiftProgram.use().f2("uShift", shiftHeat ? this.base[HEAT]! - base : 0, shiftFrost ? this.base[FROST]! - frostBase : 0);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.base[HEAT] = base;
    this.base[FROST] = frostBase;
    const heat = this.pack(melt.stamps, HEAT, 0);
    const n = frost ? this.pack(frost, FROST, heat) : heat;
    if (n > 0 && stampProgram) {
      gl.blendEquation(gl.MAX);
      stampProgram.use().f2("uMapSize", this.mapW, this.mapH).f2("uClock", melt.clock - base, frostClock - frostBase);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, n * STAMP_FLOATS), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      this.stamped += n;
      if (heat > 0) this.blank[HEAT] = false;
      if (n > heat) this.blank[FROST] = false;
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    this.target.dispose();
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteVertexArray(this.empty);
  }

  /** Pack `stamps` of `channel` from slot `n` on; the slots filled so far. */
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
