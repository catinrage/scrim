/**
 * The bloom's chain (adapted from Sonic Sense): the frame's bright parts taken down through BLOOM_LEVELS targets, each
 * half the one before (the first prefiltered: `uThreshold`, lower under night vision), then added back up; the
 * composite adds the first level to the frame (glsl/post.ts). Its two programs are optional
 * (render/renderer-programs.ts): without both nothing is drawn, and the levels stay as they were made, empty.
 */
import { RenderTarget, type GL, type Program } from "./gl";
import { TEX_UNIT } from "./glsl/common";

/** Levels of the chain at most (graphics quality draws fewer: a tighter glow). */
export const BLOOM_LEVELS = 6;

export class BloomChain {
  private levels: RenderTarget[] = [];

  constructor(private readonly gl: GL) {}

  /** Its levels for a frame of w × h pixels (made again: empty until drawn). */
  resize(w: number, h: number): void {
    const { gl } = this;
    for (const t of this.levels) t.dispose();
    this.levels = [];
    let bw = w;
    let bh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.levels.push(new RenderTarget(gl, bw, bh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT));
    }
  }

  /** What the composite adds to the frame: the first level. */
  get texture(): WebGLTexture {
    return this.levels[0]!.texture;
  }

  /**
   * `src`'s bloom through `count` levels (1..BLOOM_LEVELS), bright above `threshold`. Expects blending off and a
   * vertex array for a fullscreen triangle bound; leaves blending off. Nothing without both programs.
   */
  draw(src: RenderTarget, down: Program | null, up: Program | null, count: number, threshold: number): void {
    if (!down || !up) return;
    const { gl } = this;
    const levels = Math.max(1, Math.min(this.levels.length, Math.floor(count)));
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.source);
    for (let i = 0; i < levels; i++) {
      const dst = this.levels[i]!;
      dst.bind();
      gl.bindTexture(gl.TEXTURE_2D, src.texture);
      down
        .use()
        .f2("uTexel", 1 / src.width, 1 / src.height)
        .f("uThreshold", threshold)
        .i("uPrefilter", i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = dst;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = levels - 1; i > 0; i--) {
      const s = this.levels[i]!;
      const dst = this.levels[i - 1]!;
      dst.bind();
      gl.bindTexture(gl.TEXTURE_2D, s.texture);
      up.use().f2("uTexel", 0.5 / s.width, 0.5 / s.height).f("uWeight", 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }
}
