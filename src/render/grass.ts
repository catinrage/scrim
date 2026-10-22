/**
 * Grass that grows (glsl/grass.ts has the look; client/systems/grass.ts sends FrameView.grass): blades on the grass
 * tiles in view, drawn after the scene and before the bodies — one instanced draw, a tile an instance — depth-tested,
 * blended over the ground and keeping its alpha (the world's own: the heat haze still shows over it).
 *
 * A frame, before the world pass (`prepare`): the bend field's cells under the view uploaded (client/grass-field.ts:
 * the whole of it when it was made again), and the light at the foot of the grass drawn into a small target over the
 * view (GRASS_LIGHT_FS). Then (`draw`) the blades, as many to a tile as the pixels show (fewer zoomed out, or at a
 * lower resolution). Its own programs, built when grass is first shown or pre-warmed after the first frame: with
 * either missing nothing is drawn, and the ground's own turf shows as before.
 */
import { RenderTarget, type GL, type Program } from "./gl";
import type { FrameView, GrassView } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";
import { GRASS_BLADE_VERTICES, GRASS_FS, GRASS_LIGHT_FS, GRASS_VS } from "./glsl/grass";
import { FULLSCREEN_VS } from "./glsl/scene";
import { TEX_UNIT } from "./glsl/common";

/** The light target's texels (over the view and its margin, whatever it shows). */
const LIGHT_W = 384;
const LIGHT_H = 224;
/** The ground past the view's edge the light covers (m): a blade leans over it. */
const LIGHT_MARGIN = 1.5;
/** Blades a tile at the pixels a metre the game was made at (15 m over 1080 px), and the fewest and most. */
const BLADES = 200;
const REF_PX = 15 / 1080;
const MIN_BLADES = 48;
const MAX_BLADES = 280;

/** Blades a tile at `px` m a pixel: as many as the pixels show (fewer zoomed out), within bounds. */
export function bladesPerTile(px: number): number {
  if (!(px > 0)) return BLADES;
  return Math.max(MIN_BLADES, Math.min(MAX_BLADES, Math.round((BLADES * REF_PX) / px)));
}

export class GrassPass {
  private readonly lightBuild: ProgramBuild<Program>;
  private readonly bladeBuild: ProgramBuild<Program>;
  private readonly light: RenderTarget;
  private readonly empty: WebGLVertexArrayObject;
  private readonly vao: WebGLVertexArrayObject;
  private readonly tiles: WebGLBuffer;
  private tileCapacity = 0;
  private bend: WebGLTexture;
  private bendW = 0;
  private bendH = 0;
  private bendVersion = -1;
  /** The ground the light target covers this frame: corner x, y, size (m); null: nothing to draw. */
  private readonly area = new Float32Array(4);
  private ready = false;
  /** Blades a tile drawn last (debug). */
  blades = 0;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.lightBuild = programs.request("grass-light", FULLSCREEN_VS, GRASS_LIGHT_FS, (p) => p.use(), "use", "optional", "grass blades");
    this.bladeBuild = programs.request(
      "grass",
      GRASS_VS,
      GRASS_FS,
      (p) => p.use().i("uGrassBend", TEX_UNIT.grassBend).i("uGrassLight", TEX_UNIT.grassLight),
      "use",
      "optional",
      "grass blades",
    );
    this.light = new RenderTarget(gl, LIGHT_W, LIGHT_H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, false, gl.LINEAR);
    this.empty = gl.createVertexArray()!;
    this.vao = gl.createVertexArray()!;
    this.tiles = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    this.bend = this.makeBend(1, 1);
  }

  /**
   * Before the world pass (the frame block uploaded, the world's textures bound): the bend field under the view, and
   * the light at the grass's foot. Leaves the framebuffer the light target's: the world pass binds its own.
   */
  prepare(view: FrameView, width: number, height: number): void {
    this.ready = false;
    const g = view.grass;
    if (!g || g.count === 0) return;
    const light = this.lightBuild.get();
    const blades = this.bladeBuild.get();
    if (!light || !blades) return;
    const { gl } = this;
    const cam = view.camera;
    const halfH = cam.viewHeight / 2 + LIGHT_MARGIN;
    const halfW = (cam.viewHeight / 2) * (width / Math.max(1, height)) + LIGHT_MARGIN;
    const a = this.area;
    // On the target's texel grid, so the light under a still camera never swims as the view's edge moves.
    const tx = (halfW * 2) / LIGHT_W;
    const ty = (halfH * 2) / LIGHT_H;
    a[0] = Math.floor((cam.x - halfW) / tx) * tx;
    a[1] = Math.floor((cam.y - halfH) / ty) * ty;
    a[2] = halfW * 2;
    a[3] = halfH * 2;
    this.upload(g, a);
    this.light.bind();
    gl.bindVertexArray(this.empty);
    light.use().f4("uGrassArea", a[0]!, a[1]!, a[2]!, a[3]!);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.ready = true;
  }

  /** The blades (in the world pass: depth-tested, not written; blending premultiplied). */
  draw(view: FrameView, height: number): void {
    const g = view.grass;
    if (!this.ready || !g || g.count === 0) return;
    const p = this.bladeBuild.get();
    if (!p) return;
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.grassBend);
    gl.bindTexture(gl.TEXTURE_2D, this.bend);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.grassLight);
    gl.bindTexture(gl.TEXTURE_2D, this.light.texture);
    const n = bladesPerTile(view.camera.viewHeight / Math.max(1, height));
    this.blades = n;
    const a = this.area;
    p.use()
      .f4("uGrassField", g.w, g.h, g.res, n)
      .f4("uGrassWin", a[0]!, a[1]!, 1 / a[2]!, 1 / a[3]!);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tiles);
    const floats = g.count * 4;
    if (floats > this.tileCapacity) {
      this.tileCapacity = Math.max(floats, this.tileCapacity * 2, 1024);
      gl.bufferData(gl.ARRAY_BUFFER, this.tileCapacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, g.tiles, 0, floats);
    // The world's alpha kept (the composite reads it: the heat haze over the world, not over what stands on it).
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, n * GRASS_BLADE_VERTICES, g.count);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(null);
  }

  /** The field's cells under `area` (all of it when it was made again). */
  private upload(g: GrassView, area: Float32Array): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.grassBend);
    if (g.w !== this.bendW || g.h !== this.bendH) {
      gl.deleteTexture(this.bend);
      this.bend = this.makeBend(g.w, g.h);
      this.bendVersion = -1;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.bend);
    let x0 = 0;
    let y0 = 0;
    let x1 = g.w;
    let y1 = g.h;
    if (g.version === this.bendVersion) {
      x0 = Math.max(0, Math.floor(area[0]! * g.res));
      y0 = Math.max(0, Math.floor(area[1]! * g.res));
      x1 = Math.min(g.w, Math.ceil((area[0]! + area[2]!) * g.res));
      y1 = Math.min(g.h, Math.ceil((area[1]! + area[3]!) * g.res));
    }
    this.bendVersion = g.version;
    if (x1 <= x0 || y1 <= y0) return;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, g.w);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, g.field);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  private makeBend(w: number, h: number): WebGLTexture {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.grassBend);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.bendW = w;
    this.bendH = h;
    return tex;
  }
}
