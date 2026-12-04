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

/**
 * The frame held behind a menu (PostParams.hold): the chain then carries the whole frame, out of focus — no bright
 * pass —, and its levels are weighed so the middle ones speak: a blur about a sixtieth of the screen wide, smooth
 * (every level is a filtered half of the one before), with a little of the wider ones for depth. `HELD_WEIGHTS[i]`
 * is what level i adds to the one above it (level 0's own share is 1).
 */
export const HELD_WEIGHTS: readonly number[] = [1, 4, 3, 1.5, 0.5, 0.3];
/** A held frame is drawn through at least this many levels, whatever the bloom's quality (off included). */
export const HELD_LEVELS = 4;

export interface HeldChain {
  /** Levels drawn. */
  readonly levels: number;
  /** The bright pass: the bloom's own at rest, none (0) when held. */
  readonly threshold: number;
  /** What each level adds to the one above it (index: the level added). */
  readonly weights: readonly number[];
  /** What the first level's sum must be multiplied by to be the frame again (1 / the weights' total): the composite's. */
  readonly share: number;
}

/**
 * The chain for a frame held by `hold` (0: the bloom as it is — `levels`, `threshold`, every weight 1; 1: the whole
 * frame out of focus); between the two it is eased, so a menu comes up without a jump.
 */
export function heldChain(hold: number, levels: number, threshold: number, out: number[] = []): HeldChain {
  const h = Math.min(1, Math.max(0, hold));
  const n = Math.max(1, Math.min(BLOOM_LEVELS, Math.floor(h > 0 ? Math.max(levels, HELD_LEVELS) : levels)));
  out.length = 0;
  let total = 1;
  let product = 1;
  for (let i = 0; i < n; i++) {
    const w = i === 0 ? 1 : 1 - h + (HELD_WEIGHTS[i] ?? 1) * h;
    out.push(w);
    if (i > 0) {
      product *= w;
      total += product;
    }
  }
  return { levels: n, threshold: threshold * (1 - h), weights: out, share: 1 / total };
}

export class BloomChain {
  private levels: RenderTarget[] = [];

  constructor(private readonly gl: GL) {}

  /** Its levels for a frame of w × h pixels (resized in place when already built: empty until drawn). */
  resize(w: number, h: number): void {
    const { gl } = this;
    let bw = w;
    let bh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      const existing = this.levels[i];
      if (existing) existing.resize(bw, bh);
      else this.levels.push(new RenderTarget(gl, bw, bh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT));
    }
  }

  /** What the composite adds to the frame: the first level. */
  get texture(): WebGLTexture {
    return this.levels[0]!.texture;
  }

  /**
   * `src`'s bloom through `count` levels (1..BLOOM_LEVELS), bright above `threshold`; `weights[i]`: what level i adds
   * to the one above it (absent: 1 — the bloom's own; a held frame's are `heldChain`'s). Expects blending off and a
   * vertex array for a fullscreen triangle bound; leaves blending off. Nothing without both programs.
   */
  draw(src: RenderTarget, down: Program | null, up: Program | null, count: number, threshold: number, weights?: readonly number[]): void {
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
      up.use().f2("uTexel", 0.5 / s.width, 0.5 / s.height).f("uWeight", weights?.[i] ?? 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }
}
