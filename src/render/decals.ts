/**
 * World-space decal map (PLAN §3): blood, scorch marks, bullet holes and
 * footprints stamped at DECAL_RES texels per tile. The scene shader reads it
 * for floors and roofs (`applyDecals` in glsl/materials.ts).
 *
 * HOOK (effects track, M3): request a stamp program through the
 * ProgramRegistry in the constructor, then splat FrameView.decals into the map
 * in `stamp()` with a small instanced pass (premultiplied RGBA, blended over).
 * M0 only allocates the cleared map.
 */
import { RenderTarget, type GL } from "./gl";
import type { DecalStamp } from "./frame";
import type { LevelTextures } from "./level-textures";
import type { ProgramRegistry } from "./renderer";

export const DECAL_RES = 16;

/** Decal shapes. APPEND-ONLY. */
export const DECAL_KIND = { Blood: 0, Scorch: 1, BulletHole: 2, Footprint: 3, BloodPool: 4 } as const;

export class DecalMap {
  readonly target: RenderTarget;
  mapW = 1;
  mapH = 1;

  constructor(
    private readonly gl: GL,
    _programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, DECAL_RES, DECAL_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    this.clear();
  }

  /** Size the map for a level (clears it). */
  resize(mapW: number, mapH: number): void {
    this.mapW = mapW;
    this.mapH = mapH;
    this.target.resize(mapW * DECAL_RES, mapH * DECAL_RES);
    this.clear();
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  clear(): void {
    const { gl } = this;
    this.target.bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
  }

  /** Splat new decals (M3). */
  stamp(_stamps: readonly DecalStamp[], _level: LevelTextures): void {}

  dispose(): void {
    this.target.dispose();
  }
}
