/**
 * The heat map (thermal goggles; a drone's thermal camera): what is hot this frame (FrameView.heat,
 * client/thermal-heat.ts), drawn into a small screen target — half the frame's size, two half floats a texel: red
 * the heat on everything, green a body's heat (it shows where the scene drew something: its coverage) — with an
 * additive blend, one instanced draw. The composite's thermal view reads it (glsl/post.ts thermalView, texture unit
 * TEX_UNIT.heat). Nothing is drawn, allocated past a texel or built until the thermal view is first used: its program
 * is asked for then (the view waits, whole, until it is built).
 */
import { RenderTarget, type GL, type Program } from "./gl";
import type { HeatStamp } from "./frame";
import type { ProgramRegistry } from "./renderer-programs";
import type { ProgramBuild } from "./program-builds";
import { HEAT_FS, HEAT_VS } from "./glsl/heat";

/** Floats per packed stamp: the segment's ends, then r, heat, z, body. */
const STAMP_FLOATS = 8;
/** Stamps drawn per frame at most (a busy frame's heat is a few hundred). */
export const MAX_HEAT_STAMPS = 1024;

export class HeatMap {
  readonly target: RenderTarget;
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly packed = new Float32Array(MAX_HEAT_STAMPS * STAMP_FLOATS);
  /** Stamps drawn last frame (debug). */
  stamped = 0;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, 1, 1, gl.RG16F, gl.RG, gl.HALF_FLOAT, false, gl.LINEAR);
    this.buffer = gl.createBuffer()!;
    this.vao = this.createVao();
    this.build = programs.request("heat", HEAT_VS, HEAT_FS, () => {}, "use", "optional", "the thermal view");
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /**
   * This frame's heat into the map, sized for a frame of `width` × `height` (the frame's block bound: the camera).
   * False while its program is still building (asked for now). Leaves blending off and no framebuffer bound.
   */
  draw(stamps: readonly HeatStamp[], width: number, height: number): boolean {
    const program = this.build.get();
    if (!program) return false;
    const { gl } = this;
    this.target.resize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    this.target.bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const n = this.pack(stamps);
    this.stamped = n;
    if (n > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      program.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, n * STAMP_FLOATS), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  dispose(): void {
    this.target.dispose();
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }

  private pack(stamps: readonly HeatStamp[]): number {
    let n = 0;
    for (const s of stamps) {
      if (n >= MAX_HEAT_STAMPS) break;
      if (!(s.r > 0) || s.heat === 0 || !Number.isFinite(s.x + s.y + s.x2 + s.y2 + s.z + s.heat)) continue;
      const o = n++ * STAMP_FLOATS;
      const P = this.packed;
      P[o] = s.x;
      P[o + 1] = s.y;
      P[o + 2] = s.x2;
      P[o + 3] = s.y2;
      P[o + 4] = s.r;
      P[o + 5] = s.heat;
      P[o + 6] = s.z;
      P[o + 7] = s.body ? 1 : 0;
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
