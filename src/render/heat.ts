/**
 * The heat map (thermal goggles; a drone's thermal camera): what is hot this frame (FrameView.heat,
 * client/thermal-heat.ts), drawn into a full-resolution screen target (`RGBA16F` + `DEPTH_COMPONENT24`):
 *  - R: ambient / world heat (fires, blasts, footprints, exhaust, smoke haze, frost), blended additively;
 *  - G: 3D articulated body / weapon / vehicle thermal delta, depth-tested against both the blitted scene depth
 *       (walls, crates, roofs) and other body parts;
 *  - B: crisp outer anti-aliased body coverage (0..1);
 *  - A: 3D cylindrical surface thickness factor (0..1).
 * The composite's thermal view reads it (glsl/post.ts thermalView, texture unit TEX_UNIT.heat). Nothing is drawn,
 * allocated past a texel, or built until the thermal view is first used.
 */
import { RenderTarget, type GL, type Program } from "./gl";
import type { HeatStamp } from "./frame";
import type { ProgramRegistry } from "./renderer-programs";
import type { ProgramBuild } from "./program-builds";
import { HEAT_FS, HEAT_VS } from "./glsl/heat";

/** Floats per packed stamp: EndA (x,y,z,r), EndB (x2,y2,z2,r2), Val (heat,body,0,0). */
const STAMP_FLOATS = 12;
/** Stamps drawn per frame at most (articulated soldiers + corpses + blasts + fires + footprints). */
export const MAX_HEAT_STAMPS = 2048;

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
    this.target = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true, gl.LINEAR);
    this.buffer = gl.createBuffer()!;
    this.vao = this.createVao();
    this.build = programs.request("heat", HEAT_VS, HEAT_FS, () => {}, "use", "optional", "the thermal view");
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /**
   * Draw this frame's heat into the full-resolution heat target (`width` × `height`).
   * If `depthSource` is provided (`gpu.hdr`), its depth buffer is blitted so walls, cover, and roofs occlude body heat.
   * Returns false while its program is still building. Leaves blend/depth/colorMask restored and no framebuffer bound.
   */
  draw(stamps: readonly HeatStamp[], width: number, height: number, depthSource?: RenderTarget): boolean {
    const program = this.build.get();
    if (!program) return false;
    const { gl } = this;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.target.resize(w, h);
    this.target.bind();
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (depthSource && depthSource.depth && depthSource.width === w && depthSource.height === h) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, depthSource.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.target.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      this.target.bind();
    }
    const { ambient, bodies } = this.pack(stamps);
    const total = ambient + bodies;
    this.stamped = total;
    if (total > 0) {
      program.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, total * STAMP_FLOATS), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vao);
      // Pass 1: ambient / world heat (additive into R only, no depth test).
      if (ambient > 0) {
        gl.colorMask(true, false, false, false);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ambient);
      }
      // Pass 2: 3D articulated body / weapon / vehicle heat (depth-tested into G/B/A, no blend).
      if (bodies > 0) {
        gl.colorMask(false, true, true, true);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        // Re-point instanced attributes to the body sub-range starting at `ambient`.
        if (ambient > 0) this.bindInstanceOffset(ambient * STAMP_FLOATS * 4);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bodies);
        if (ambient > 0) this.bindInstanceOffset(0);
      }
      gl.bindVertexArray(null);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  dispose(): void {
    this.target.dispose();
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }

  /** Pack ambient stamps first, then body stamps, into `this.packed`. */
  private pack(stamps: readonly HeatStamp[]): { ambient: number; bodies: number } {
    const P = this.packed;
    let ambient = 0;
    let bodies = 0;
    const write = (idx: number, s: HeatStamp): void => {
      const o = idx * STAMP_FLOATS;
      const z2 = s.z2 ?? s.z;
      const r2 = s.r2 ?? s.r;
      P[o] = s.x;
      P[o + 1] = s.y;
      P[o + 2] = s.z;
      P[o + 3] = s.r;
      P[o + 4] = s.x2;
      P[o + 5] = s.y2;
      P[o + 6] = z2;
      P[o + 7] = r2;
      P[o + 8] = s.heat;
      P[o + 9] = s.body ? 1 : 0;
      P[o + 10] = 0;
      P[o + 11] = 0;
    };
    const valid = (s: HeatStamp): boolean => {
      const z2 = s.z2 ?? s.z;
      const r2 = s.r2 ?? s.r;
      return s.r > 0 && r2 > 0 && s.heat !== 0 && Number.isFinite(s.x + s.y + s.x2 + s.y2 + s.z + z2 + s.r + r2 + s.heat);
    };
    for (const s of stamps) {
      if (s.body || !valid(s)) continue;
      if (ambient >= MAX_HEAT_STAMPS) break;
      write(ambient++, s);
    }
    for (const s of stamps) {
      if (!s.body || !valid(s)) continue;
      if (ambient + bodies >= MAX_HEAT_STAMPS) break;
      write(ambient + bodies++, s);
    }
    return { ambient, bodies };
  }

  private bindInstanceOffset(byteOffset: number): void {
    const { gl } = this;
    for (let i = 0; i < 3; i++) {
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STAMP_FLOATS * 4, byteOffset + i * 16);
    }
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
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STAMP_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }
}
