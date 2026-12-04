/**
 * World-space decal map (PLAN §3): blood, scorch marks, bullet holes and
 * footprints stamped at DECAL_RES texels per tile. The scene shader reads it
 * for floors and roofs (`applyDecals` in glsl/materials.ts). Effects track.
 *
 * Two layers, both RGBA8 premultiplied colour over the whole map:
 *  - permanent: blood, pools, scorch and holes accumulate here and stay;
 *  - the map the scene reads: the permanent marks plus footprints. Footprints
 *    fade, so they are never baked in: a `FadeLayer` control stamp copies the
 *    permanent layer back and the live footprints are drawn again at their
 *    current strength (the effects system sends one every half second while
 *    prints fade). New marks go into both layers.
 * Stamps arrive only when new (FrameView.decals), as one instanced draw each.
 * Stamps on wall faces (DecalStamp.face) go to the face atlas instead
 * (render/face-decals.ts), which the scene reads where it shades a face.
 */
import { fitMapRes, maxTextureSize, Program, RenderTarget, type GL } from "./gl";
import type { DecalStamp } from "./frame";
import type { LevelTextures } from "./level-textures";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { DECAL_KIND, DECAL_MAX_SIDE, DECAL_MAX_TEXELS, DECAL_RES } from "./decal-layout";
import { TEX_UNIT } from "./glsl/common";
import { DECAL_FS, DECAL_VS } from "./glsl/decals";
import { FaceDecals } from "./face-decals";

export { DECAL_KIND, DECAL_MAX_SIDE, DECAL_MAX_TEXELS, DECAL_RES } from "./decal-layout";

/**
 * Floats per packed stamp: x, y, drawn radius, rot · rgb, alpha · kind, seed, radius, surface height (−1: any) ·
 * the shape's parameters (DecalStamp.p: four, 0 when absent).
 */
export const STAMP_FLOATS = 16;
/** Stamps drawn per frame at most (the effects system queues the rest). */
export const MAX_STAMPS = 2048;

/** How far past its radius a stamp's quad reaches (satellite droplets). */
const DRAW_SCALE = 1.3;

/**
 * Pack stamps for the instanced draw (pure: no GL). Control stamps are
 * skipped; returns how many were written (at most `out.length / STAMP_FLOATS`).
 */
export function packStamps(
  stamps: readonly DecalStamp[],
  out: Float32Array,
  include: (s: DecalStamp) => boolean = () => true,
  res = DECAL_RES,
): number {
  const minDraw = 1.5 / Math.max(1, res);
  const max = Math.floor(out.length / STAMP_FLOATS);
  let n = 0;
  for (const s of stamps) {
    if (n >= max) break;
    if (s.kind === DECAL_KIND.FadeLayer || s.face || !include(s)) continue;
    if (!(s.radius > 0) || !Number.isFinite(s.x + s.y + s.rot)) continue;
    const o = n++ * STAMP_FLOATS;
    out[o] = s.x;
    out[o + 1] = s.y;
    out[o + 2] = Math.max(s.radius * DRAW_SCALE, s.radius + minDraw);
    out[o + 3] = s.rot;
    out[o + 4] = s.color[0];
    out[o + 5] = s.color[1];
    out[o + 6] = s.color[2];
    out[o + 7] = Math.min(1, Math.max(0, s.alpha));
    out[o + 8] = s.kind;
    out[o + 9] = s.seed;
    out[o + 10] = s.radius;
    out[o + 11] = s.z !== undefined && Number.isFinite(s.z) ? Math.max(0, s.z) : -1;
    for (let k = 0; k < 4; k++) out[o + 12 + k] = s.p?.[k] ?? 0;
  }
  return n;
}

const isPrint = (s: DecalStamp): boolean => s.kind === DECAL_KIND.Footprint;
const isMark = (s: DecalStamp): boolean => s.kind !== DECAL_KIND.Footprint;

export class DecalMap {
  readonly target: RenderTarget;
  /** The marks that stay (no footprints). */
  private readonly permanent: RenderTarget;
  /** Optional: if it failed to build, the floor keeps no marks (the wall faces' are their own program). */
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly packed = new Float32Array(MAX_STAMPS * STAMP_FLOATS);
  /** Marks on wall faces (the face atlas and its lookup). */
  readonly faces: FaceDecals;
  mapW = 1;
  mapH = 1;
  /** Effective texels per tile (DECAL_RES on normal maps; scaled down on huge worlds to fit VRAM and GL_MAX_TEXTURE_SIZE). */
  res = DECAL_RES;
  /** Stamps drawn so far (debug). */
  stamped = 0;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, DECAL_RES, DECAL_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    this.permanent = new RenderTarget(gl, DECAL_RES, DECAL_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    this.buffer = gl.createBuffer()!;
    this.vao = this.createVao();
    this.faces = new FaceDecals(gl, programs);
    this.clear();
    this.build = programs.request("decals", DECAL_VS, DECAL_FS, (p) => p.use().f("uTexel", 1 / this.res), "boot", "optional", "marks on the ground");
  }

  /** Size the map for a level (clears it), enforcing GL_MAX_TEXTURE_SIZE and the VRAM budget. */
  resize(mapW: number, mapH: number): void {
    this.mapW = mapW;
    this.mapH = mapH;
    const maxSide = Math.min(maxTextureSize(this.gl), DECAL_MAX_SIDE);
    this.res = fitMapRes(mapW, mapH, DECAL_RES, maxSide, DECAL_MAX_TEXELS);
    const w = Math.min(maxSide, Math.max(1, Math.round(mapW * this.res)));
    const h = Math.min(maxSide, Math.max(1, Math.round(mapH * this.res)));
    this.target.resize(w, h);
    this.permanent.resize(w, h);
    this.faces.resize(mapW, mapH);
    this.clear();
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  clear(): void {
    const { gl } = this;
    gl.clearColor(0, 0, 0, 0);
    for (const t of [this.target, this.permanent]) {
      t.bind();
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.clearColor(0, 0, 0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.faces.clear();
  }

  /**
   * Splat this frame's new decals. Called by the renderer after the frame
   * block is uploaded, with blending and depth off; leaves blending off.
   */
  stamp(stamps: readonly DecalStamp[], level: LevelTextures): void {
    if (stamps.length === 0) return;
    const program = this.build.program;
    if (program) this.stampFloor(program, stamps, level);
    this.faces.stamp(stamps);
  }

  /** The stamps on floors and roofs, into both layers (the wall faces' are `faces.stamp`'s). */
  private stampFloor(program: Program, stamps: readonly DecalStamp[], level: LevelTextures): void {
    const { gl } = this;
    const refade = stamps.some((s) => s.kind === DECAL_KIND.FadeLayer);
    // Never sample the map while drawing into it; the tiles tell each texel its ground height.
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.decals);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.tiles);
    gl.bindTexture(gl.TEXTURE_2D, level.tiles);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    program.use().f("uTexel", 1 / this.res);
    gl.bindVertexArray(this.vao);
    const marks = this.upload(stamps, isMark);
    if (marks > 0) this.draw(this.permanent, marks);
    if (refade) this.copyPermanent();
    else if (marks > 0) this.draw(this.target, marks);
    const prints = this.upload(stamps, isPrint);
    if (prints > 0) this.draw(this.target, prints);
    this.stamped += marks + prints;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    this.target.dispose();
    this.permanent.dispose();
    this.faces.dispose();
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }

  private upload(stamps: readonly DecalStamp[], include: (s: DecalStamp) => boolean): number {
    const { gl } = this;
    const n = packStamps(stamps, this.packed, include, this.res);
    if (n > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, n * STAMP_FLOATS), gl.DYNAMIC_DRAW);
    }
    return n;
  }

  private draw(target: RenderTarget, count: number): void {
    target.bind();
    this.gl.drawArraysInstanced(this.gl.TRIANGLE_STRIP, 0, 4, count);
  }

  /** The scene's map = the permanent marks (footprints are drawn again over them). */
  private copyPermanent(): void {
    const { gl } = this;
    const w = this.target.width;
    const h = this.target.height;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.permanent.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.target.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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
    for (let i = 0; i < STAMP_FLOATS / 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STAMP_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }
}
