/**
 * The wall-face decal layer (effects track; PLAN §3's per-face atlas): marks
 * on the faces of solid tiles — blood spatter and the drips running from it,
 * bullet holes, soot — that the world decal map (floors and roofs) cannot
 * hold. render/decals.ts hands it the face stamps (DecalStamp.face).
 *
 *  - atlas:  RGBA8 premultiplied marks, FACE_SLOTS slots of one face each
 *            (1 m across × MAX_TILE_HEIGHT, render/face-layout.ts);
 *  - lookup: RGBA8, a texel per tile, a channel per side: slot + 1 (0: none).
 * A face takes a slot only when first marked; when all are taken the one
 * marked least recently is wiped and reused (render/face-slots.ts). The scene
 * reads the lookup where it shades a face and the atlas only for marked ones.
 * Stamps are drawn once, when new; drying stamps darken what is there.
 */
import { createTexture, Program, RenderTarget, type GL } from "./gl";
import type { DecalStamp } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { FACE_ATLAS_H, FACE_ATLAS_W, FACE_SLOT_H, FACE_SLOT_W, slotOrigin } from "./face-layout";
import { FaceSlots } from "./face-slots";
import { MAX_TILE_HEIGHT } from "../sim/map-types";
import { FACE_PARAMS, FACE_STAMP_FS, FACE_STAMP_VS } from "./glsl/face-decals";

/** Floats per packed face stamp: slot origin, kind, seed · quad · rgb, alpha · FACE_PARAMS. */
export const FACE_STAMP_FLOATS = 12 + FACE_PARAMS;
/** Face stamps drawn per frame at most (the rest of a frame's are dropped). */
export const MAX_FACE_STAMPS = 1024;

/**
 * Pack the face stamps of one pass (`dry` or not) for the instanced draw
 * (pure: no GL). `slotAt` gives each stamp's slot (−1: skip it). Returns how
 * many were written.
 */
export function packFaceStamps(stamps: readonly DecalStamp[], slotAt: (s: DecalStamp) => number, out: Float32Array, dry: boolean): number {
  const max = Math.floor(out.length / FACE_STAMP_FLOATS);
  let n = 0;
  for (const s of stamps) {
    const f = s.face;
    if (!f || !!f.dry !== dry || n >= max) continue;
    const u0 = Math.max(0, f.u0);
    const u1 = Math.min(1, f.u1);
    const z0 = Math.max(0, f.z0);
    const z1 = Math.min(MAX_TILE_HEIGHT, f.z1);
    if (!(u1 > u0) || !(z1 > z0)) continue;
    const slot = slotAt(s);
    if (slot < 0) continue;
    const [ox, oy] = slotOrigin(slot);
    const o = n++ * FACE_STAMP_FLOATS;
    out[o] = ox;
    out[o + 1] = oy;
    out[o + 2] = s.kind;
    out[o + 3] = s.seed;
    out[o + 4] = u0;
    out[o + 5] = z0;
    out[o + 6] = u1;
    out[o + 7] = z1;
    out[o + 8] = s.color[0];
    out[o + 9] = s.color[1];
    out[o + 10] = s.color[2];
    out[o + 11] = Math.min(1, Math.max(0, s.alpha));
    for (let i = 0; i < FACE_PARAMS; i++) {
      const v = f.p[i] ?? 0;
      out[o + 12 + i] = Number.isFinite(v) ? v : 0;
    }
  }
  return n;
}

export class FaceDecals {
  readonly atlas: RenderTarget;
  private lookupTex: WebGLTexture;
  readonly slots = new FaceSlots();
  /** Optional: if it failed to build, the wall faces keep no marks. */
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly packed = new Float32Array(MAX_FACE_STAMPS * FACE_STAMP_FLOATS);
  /** Face stamps drawn so far (debug). */
  stamped = 0;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.atlas = new RenderTarget(gl, FACE_ATLAS_W, FACE_ATLAS_H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    this.lookupTex = this.makeLookup(1, 1);
    this.buffer = gl.createBuffer()!;
    this.vao = this.createVao();
    this.clearAtlas();
    this.build = programs.request("faceDecals", FACE_STAMP_VS, FACE_STAMP_FS, () => {}, "boot", "optional", "marks on walls");
  }

  /** The scene's lookup texture (a texel per tile). */
  get lookup(): WebGLTexture {
    return this.lookupTex;
  }

  /** Size the lookup for a level (forgets every mark). */
  resize(mapW: number, mapH: number): void {
    this.gl.deleteTexture(this.lookupTex);
    this.lookupTex = this.makeLookup(mapW, mapH);
    this.slots.resize(mapW, mapH);
    this.clearAtlas();
    this.uploadLookup();
  }

  /** Wipe every mark (a restart). */
  clear(): void {
    this.slots.clear();
    this.clearAtlas();
    this.uploadLookup();
  }

  /**
   * Draw this frame's face stamps (the others are the floor map's): drying
   * first (only on faces that still hold their slot), then new marks, each
   * face getting a slot as it is first marked. Leaves blending off.
   */
  stamp(stamps: readonly DecalStamp[]): void {
    const { gl } = this;
    const program = this.build.program;
    if (!program || !stamps.some((s) => s.face)) return;
    const slots = this.slots;
    // New marks take their slots first; a slot taken from another face is wiped before anything is drawn.
    const wipe: number[] = [];
    for (const s of stamps) {
      if (!s.face || s.face.dry) continue;
      const g = slots.acquire(s.face.tx, s.face.ty, s.face.side);
      if (g?.reused) wipe.push(g.slot);
    }
    this.atlas.bind();
    for (const slot of wipe) this.clearSlot(slot);
    program.use();
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    const find = (s: DecalStamp) => slots.find(s.face!.tx, s.face!.ty, s.face!.side);
    const dry = this.send(packFaceStamps(stamps, find, this.packed, true));
    if (dry > 0) {
      // rgb × the stamp's colour where the shape lies; alpha kept.
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
      program.f("uDry", 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dry);
    }
    const marks = this.send(packFaceStamps(stamps, find, this.packed, false));
    if (marks > 0) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      program.f("uDry", 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, marks);
    }
    this.stamped += dry + marks;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.uploadLookup();
  }

  dispose(): void {
    this.atlas.dispose();
    this.gl.deleteTexture(this.lookupTex);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }

  /** Upload the lookup if a face gained or lost its slot. */
  private uploadLookup(): void {
    const { gl, slots } = this;
    if (!slots.dirty) return;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, slots.mapW, slots.mapH, gl.RGBA, gl.UNSIGNED_BYTE, slots.lookup);
    slots.dirty = false;
  }

  /** Hand the first n packed stamps to the instance buffer. */
  private send(n: number): number {
    if (n > 0) {
      const { gl } = this;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.packed.subarray(0, n * FACE_STAMP_FLOATS), gl.DYNAMIC_DRAW);
    }
    return n;
  }

  private clearAtlas(): void {
    const { gl } = this;
    this.atlas.bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Wipe one slot (the atlas bound). */
  private clearSlot(slot: number): void {
    const { gl } = this;
    const [x, y] = slotOrigin(slot);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, FACE_SLOT_W, FACE_SLOT_H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
    gl.disable(gl.SCISSOR_TEST);
  }

  private makeLookup(w: number, h: number): WebGLTexture {
    const { gl } = this;
    return createTexture(gl, { width: Math.max(1, w), height: Math.max(1, h), internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST });
  }

  private createVao(): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 6; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FACE_STAMP_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }
}
