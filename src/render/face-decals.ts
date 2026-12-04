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
import { createTexture, maxTextureSize, Program, RenderTarget, type GL } from "./gl";
import type { DecalStamp } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { FACE_ATLAS_H, FACE_ATLAS_W, FACE_SLOTS, FACE_SLOT_H, FACE_SLOT_W, slotOrigin } from "./face-layout";
import { FaceSlots } from "./face-slots";
import { MAX_TILE_HEIGHT } from "../sim/map-types";
import { FACE_PARAMS, FACE_STAMP_FS, FACE_STAMP_VS } from "./glsl/face-decals";

/** Floats per packed face stamp: slot origin, kind, seed · quad · rgb, alpha · FACE_PARAMS. */
export const FACE_STAMP_FLOATS = 12 + FACE_PARAMS;
/** Face stamps drawn per frame at most (the rest of a frame's are dropped). */
export const MAX_FACE_STAMPS = 1024;
/** Up to this many dirty lookup tiles in a frame go up as individual 1×1 texels; more coalesce into one dirty rect. */
const DIRTY_TEXEL_LIMIT = 64;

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
  /** Which tile currently owns each atlas slot (−1: free), so an eviction marks the old tile dirty too. */
  private readonly ownerTx = new Int32Array(FACE_SLOTS).fill(-1);
  private readonly ownerTy = new Int32Array(FACE_SLOTS).fill(-1);
  /** Lookup tile indices (ty * mapW + tx) changed since the last upload. */
  private readonly dirtyTiles = new Set<number>();
  /** True after resize/clear: upload the full lookup once. */
  private fullDirty = true;
  /** Reusable scratch for coalesced dirty-rect lookup uploads. */
  private part = new Uint8Array(0);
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
    const maxTex = maxTextureSize(this.gl);
    const w = Math.min(maxTex, Math.max(1, mapW));
    const h = Math.min(maxTex, Math.max(1, mapH));
    this.gl.deleteTexture(this.lookupTex);
    this.lookupTex = this.makeLookup(w, h);
    this.slots.resize(w, h);
    this.ownerTx.fill(-1);
    this.ownerTy.fill(-1);
    this.dirtyTiles.clear();
    this.fullDirty = true;
    this.clearAtlas();
    this.uploadLookup();
  }

  /** Wipe every mark (a restart). */
  clear(): void {
    this.slots.clear();
    this.ownerTx.fill(-1);
    this.ownerTy.fill(-1);
    this.dirtyTiles.clear();
    this.fullDirty = true;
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
      const { tx, ty, side } = s.face;
      const had = slots.find(tx, ty, side);
      const g = slots.acquire(tx, ty, side);
      if (!g) continue;
      if (g.reused) {
        const oldTx = this.ownerTx[g.slot]!;
        const oldTy = this.ownerTy[g.slot]!;
        if (oldTx >= 0 && oldTy >= 0) this.dirtyTiles.add(oldTy * slots.mapW + oldTx);
        wipe.push(g.slot);
      }
      if (had < 0) {
        this.ownerTx[g.slot] = tx;
        this.ownerTy[g.slot] = ty;
        this.dirtyTiles.add(ty * slots.mapW + tx);
      }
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

  /** Upload only the changed lookup texels (1×1 per tile for small updates, tight dirty rect for bursts, full on resize/clear). */
  private uploadLookup(): void {
    const { gl, slots } = this;
    if (!slots.dirty) return;
    gl.bindTexture(gl.TEXTURE_2D, this.lookupTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const n = this.dirtyTiles.size;
    if (this.fullDirty || n === 0) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, slots.mapW, slots.mapH, gl.RGBA, gl.UNSIGNED_BYTE, slots.lookup);
    } else if (n <= DIRTY_TEXEL_LIMIT) {
      const mapW = slots.mapW;
      for (const idx of this.dirtyTiles) {
        const tx = idx % mapW;
        const ty = (idx - tx) / mapW;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, tx, ty, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, slots.lookup, idx * 4);
      }
    } else {
      const mapW = slots.mapW;
      let x0 = mapW;
      let y0 = slots.mapH;
      let x1 = 0;
      let y1 = 0;
      for (const idx of this.dirtyTiles) {
        const tx = idx % mapW;
        const ty = (idx - tx) / mapW;
        if (tx < x0) x0 = tx;
        if (tx > x1) x1 = tx;
        if (ty < y0) y0 = ty;
        if (ty > y1) y1 = ty;
      }
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      if (w >= mapW && h >= slots.mapH) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, mapW, slots.mapH, gl.RGBA, gl.UNSIGNED_BYTE, slots.lookup);
      } else {
        if (this.part.length < w * h * 4) this.part = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) {
          const from = ((y0 + y) * mapW + x0) * 4;
          this.part.set(slots.lookup.subarray(from, from + w * 4), y * w * 4);
        }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.part, 0);
      }
    }
    this.dirtyTiles.clear();
    this.fullDirty = false;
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
