/**
 * The body scratch (load performance): a body drawn in passes — the soldier, SOLDIER_PASS_STARTS in
 * glsl/entity-soldier.ts, because the whole soldier in one program took FXC, ANGLE's D3D compiler, minutes — hands
 * its layered surface from one pass to the next here: two RGBA32F texture arrays of four layers (the surface's
 * floats exactly: glsl/body-scratch.ts), used in turn, each as big as the largest body drawn so far (a pass draws
 * only its body's own pixels into it: `begin` shifts the viewport so the body's box starts at the scratch's origin).
 */
import type { CameraView, EntityDraw } from "./frame";
import { maxTextureSize, type GL, type Program, type RenderTarget } from "./gl";
import { TEX_UNIT } from "./glsl/common";
import type { ProgramBuild } from "./program-builds";

/** A pixel box in a target: x0, y0 (bottom left, GL's window origin) and its size. */
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Room round a body's projected quad (pixels): the rasteriser's rounding never reaches outside it. */
const MARGIN = 2;
const LAYERS = 4;
/** Smallest side (pixels) allocated for the body scratch texture arrays. */
export const SCRATCH_MIN = 64;
/** Consecutive frames at <= SCRATCH_SHRINK_RATIO of allocated area before shrinking back down. */
export const SCRATCH_SHRINK_FRAMES = 300;
export const SCRATCH_SHRINK_RATIO = 0.25;

const nextPow2 = (v: number): number => Math.max(SCRATCH_MIN, 1 << Math.ceil(Math.log2(Math.max(1, v))));

/**
 * The pixels entity `e`'s quad covers in a target of w × h pixels (the entity vertex shader's projection:
 * glsl/common.ts projectWorld), grown by MARGIN and clipped to the target; null when it misses it.
 */
export function quadPixels(e: EntityDraw, cam: CameraView, aspect: number, w: number, h: number, out: PixelBox): PixelBox | null {
  const halfH = cam.viewHeight / 2;
  const halfW = halfH * aspect;
  const k = cam.height / (cam.height - e.z);
  const c = Math.cos(e.rot);
  const s = Math.sin(e.rot);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 4; i++) {
    const lx = (i & 1 ? 1 : -1) * e.hw;
    const ly = (i & 2 ? 1 : -1) * e.hh;
    const wx = e.x + c * lx - s * ly;
    const wy = e.y + s * lx + c * ly;
    const sx = ((((wx - cam.x) * k) / halfW + 1) / 2) * w;
    const sy = ((-((wy - cam.y) * k) / halfH + 1) / 2) * h;
    x0 = Math.min(x0, sx);
    y0 = Math.min(y0, sy);
    x1 = Math.max(x1, sx);
    y1 = Math.max(y1, sy);
  }
  const bx0 = Math.max(0, Math.floor(x0) - MARGIN);
  const by0 = Math.max(0, Math.floor(y0) - MARGIN);
  const bx1 = Math.min(w, Math.ceil(x1) + MARGIN);
  const by1 = Math.min(h, Math.ceil(y1) + MARGIN);
  if (bx1 <= bx0 || by1 <= by0) return null;
  out.x = bx0;
  out.y = by0;
  out.w = bx1 - bx0;
  out.h = by1 - by0;
  return out;
}

export class BodyScratch {
  private readonly textures: WebGLTexture[] = [];
  private readonly fbos: WebGLFramebuffer[] = [];
  private width = 0;
  private height = 0;
  private framePeakW = 0;
  private framePeakH = 0;
  private smallFrames = 0;
  private windowPeakW = 0;
  private windowPeakH = 0;

  /** Optional target scissor restored after each scratch pass (fair 16:9 play-box clip in Fog-Masked Fill). */
  restoreScissor: readonly [number, number, number, number] | null = null;

  constructor(private readonly gl: GL) {}

  /** Current allocated scratch dimensions (0 × 0 until first draw). */
  get size(): { readonly width: number; readonly height: number } {
    return { width: this.width, height: this.height };
  }

  /** Scratch `k` (0 or 1): its texture array (four layers). */
  texture(k: number): WebGLTexture {
    return this.textures[k]!;
  }

  /**
   * Draw into scratch `k` a body whose pixels in the target (tw × th) are `box`: its framebuffer bound, the viewport
   * shifted so the box starts at the scratch's origin, the box cleared (scissored). The caller draws, then `end`s.
   */
  begin(k: number, box: PixelBox, tw: number, th: number): void {
    const { gl } = this;
    this.framePeakW = Math.max(this.framePeakW, box.w);
    this.framePeakH = Math.max(this.framePeakH, box.h);
    this.ensure(box.w, box.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[k]!);
    gl.viewport(-box.x, -box.y, tw, th);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, Math.min(box.w, this.width), Math.min(box.h, this.height));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
  }

  end(): void {
    const s = this.restoreScissor;
    if (s) {
      this.gl.enable(this.gl.SCISSOR_TEST);
      this.gl.scissor(s[0], s[1], s[2], s[3]);
    } else {
      this.gl.disable(this.gl.SCISSOR_TEST);
    }
  }

  /**
   * Called once per frame after rendering: if the scratch arrays have stayed oversized (needed area <= 1/4 of
   * allocated area) for SCRATCH_SHRINK_FRAMES consecutive frames, shrink them back to the recent peak so zooming
   * in once does not pin 128 MiB of RGBA32F MRT arrays forever.
   */
  endFrame(): void {
    const pw = this.framePeakW;
    const ph = this.framePeakH;
    this.framePeakW = 0;
    this.framePeakH = 0;
    if (this.width === 0 || this.height === 0) return;
    const maxTex = maxTextureSize(this.gl);
    const needW = Math.min(maxTex, pw > 0 ? nextPow2(pw) : SCRATCH_MIN);
    const needH = Math.min(maxTex, ph > 0 ? nextPow2(ph) : SCRATCH_MIN);
    const curArea = this.width * this.height;
    if (needW * needH <= curArea * SCRATCH_SHRINK_RATIO && (needW < this.width || needH < this.height)) {
      this.smallFrames++;
      this.windowPeakW = Math.max(this.windowPeakW, needW);
      this.windowPeakH = Math.max(this.windowPeakH, needH);
      if (this.smallFrames >= SCRATCH_SHRINK_FRAMES) {
        const targetW = Math.max(SCRATCH_MIN, this.windowPeakW);
        const targetH = Math.max(SCRATCH_MIN, this.windowPeakH);
        this.smallFrames = 0;
        this.windowPeakW = 0;
        this.windowPeakH = 0;
        if (targetW * targetH < curArea) this.allocate(targetW, targetH);
      }
    } else {
      this.smallFrames = 0;
      this.windowPeakW = 0;
      this.windowPeakH = 0;
    }
  }

  dispose(): void {
    const { gl } = this;
    for (const t of this.textures) gl.deleteTexture(t);
    for (const f of this.fbos) gl.deleteFramebuffer(f);
    this.textures.length = 0;
    this.fbos.length = 0;
    this.width = 0;
    this.height = 0;
    this.framePeakW = 0;
    this.framePeakH = 0;
    this.smallFrames = 0;
    this.windowPeakW = 0;
    this.windowPeakH = 0;
  }

  /** Grow both scratches to at least w × h (clamped to GL_MAX_TEXTURE_SIZE). */
  private ensure(w: number, h: number): void {
    const maxTex = maxTextureSize(this.gl);
    const cw = Math.min(maxTex, w);
    const ch = Math.min(maxTex, h);
    if (cw <= this.width && ch <= this.height) return;
    const nw = Math.min(maxTex, Math.max(this.width, nextPow2(cw)));
    const nh = Math.min(maxTex, Math.max(this.height, nextPow2(ch)));
    this.smallFrames = 0;
    this.windowPeakW = 0;
    this.windowPeakH = 0;
    this.allocate(nw, nh);
  }

  private allocate(nw: number, nh: number): void {
    const { gl } = this;
    for (const t of this.textures) gl.deleteTexture(t);
    for (const f of this.fbos) gl.deleteFramebuffer(f);
    this.textures.length = 0;
    this.fbos.length = 0;
    for (let k = 0; k < 2; k++) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA32F, nw, nh, LAYERS, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const buffers: number[] = [];
      for (let layer = 0; layer < LAYERS; layer++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + layer, tex, 0, layer);
        buffers.push(gl.COLOR_ATTACHMENT0 + layer);
      }
      // (RGBA32F colour attachments: EXT_color_buffer_float, which the renderer requires. No status query: it would
      // wait for every program being compiled.)
      gl.drawBuffers(buffers);
      this.textures.push(tex);
      this.fbos.push(fbo);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.width = nw;
    this.height = nh;
  }
}

/** Bind a scratch's texture array where the body programs read it. */
function bindScratch(gl: GL, tex: WebGLTexture): void {
  gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.bodyScratch);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
}

/**
 * The passes before entity `e`'s own (the renderer's, as it draws an entity in passes): each lays its stretch of the
 * body into the scratch over what the one before left there; then the target, its viewport and blending are back,
 * and the last scratch is bound for the look's own program (the last pass) to read — `box` then holds the body's
 * pixels in the target. False when a pass is still building, or the body is off the target: then it is not drawn (it
 * waits, whole).
 */
export function drawPrePasses(gl: GL, scratch: BodyScratch, e: EntityDraw, passes: readonly ProgramBuild<Program>[], cam: CameraView, aspect: number, target: RenderTarget, box: PixelBox): boolean {
  for (const pass of passes) if (!pass.get()) return false;
  if (!quadPixels(e, cam, aspect, target.width, target.height, box)) return false;
  gl.disable(gl.BLEND);
  for (let k = 0; k < passes.length; k++) {
    scratch.begin(k & 1, box, target.width, target.height);
    if (k > 0) bindScratch(gl, scratch.texture((k - 1) & 1));
    const p = passes[k]!.program!;
    p.use();
    p.f4("uEnt", e.x, e.y, e.z, e.rot).f2("uHalf", e.hw, e.hh).f4v("uP[0]", e.params);
    p.f2("uVisual", (e.visualScale ?? 1) - 1, (e.opacity ?? 1) - 1);
    if (e.extra) p.f4v("uExtra[0]", e.extra);
    if (k > 0) p.f2("uScratchOrigin", 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    scratch.end();
  }
  target.bind();
  gl.enable(gl.BLEND);
  bindScratch(gl, scratch.texture((passes.length - 1) & 1));
  return true;
}
