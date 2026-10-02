/**
 * A flashbang's whiteout on the radar (the user: "the whiteout effect should
 * apply to the radar too — make it look nice"). The disc washes out with the
 * local player's blindness — `blindness(s)`, the very number the world's
 * whiteout shows (client/systems/effects-post.ts) — as the world does:
 *
 * - what it shows **bleaches** — its colour drains, it brightens and softens
 *   — under a **glowing white wash**: pure white at a full whiteout, like the
 *   world's, partly through a partial flash;
 * - an **afterimage** of what it showed at the flash shows through — that
 *   frame, captured on the frame the whiteout rose (as the world freezes its
 *   frame of the bang), brighter and soft over the live one, its bright
 *   marks burnt in with a glow — and fades with the whiteout;
 * - a soft **bloom** spills round the disc and its labels and sweep bleach
 *   with it (CSS, `--glare` on the radar: ui/css/radar.css).
 *
 * It recovers as the whiteout fades; with none nothing is drawn. Drawn over
 * the finished radar each frame, in device pixels.
 */
import type { Writer } from "./dom";

/** A rise of the whiteout at least this big since the last frame is a new flash: the afterimage is captured. */
export const GLARE_RISE = 0.02;
/** Below this the radar is clear. */
export const GLARE_CLEAR = 0.004;

/** How the radar washes out at a whiteout `b` (0..1), each part 0..1. */
export interface GlareLook {
  /** The white wash over everything: the whiteout as it is (the world's). */
  wash: number;
  /** How far what it shows is drained of colour, brightened and softened under the wash. */
  bleach: number;
  /** The afterimage's strength (0 with none captured): slight, under the world's frozen frame (min(0.85, 1.3 b)). */
  burn: number;
  /** The halo round the disc. */
  bloom: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function glareLook(b: number, afterimage: boolean): GlareLook {
  const k = clamp01(b);
  return {
    wash: k,
    bleach: Math.min(1, k * 1.6),
    burn: afterimage ? Math.min(0.6, k * 1.2) : 0,
    bloom: k,
  };
}

/** The radar's whiteout: the afterimage it keeps, and the wash drawn over each frame. */
export class RadarGlare {
  /** The frame captured at the flash, and a scratch copy of the live one (only made once a flash comes). */
  private after: HTMLCanvasElement | null = null;
  private scratch: HTMLCanvasElement | null = null;
  private last = 0;
  /** An afterimage was captured and the whiteout has not yet faded. */
  private burning = false;

  /** Whether an afterimage is showing (scenarios, tests). */
  get afterimage(): boolean {
    return this.burning;
  }

  /**
   * Over the radar `canvas` (finished and clean this frame, `g` its context,
   * `size` px square), at whiteout `b`; the bloom goes on `root` as `--glare`.
   * `dark`: the player's weaker flashes — the disc goes dark instead of white, as the world does, and nothing glows.
   */
  apply(g: CanvasRenderingContext2D, canvas: HTMLCanvasElement, size: number, root: HTMLElement, write: Writer, b: number, dark = false): void {
    const rose = b > this.last + GLARE_RISE;
    this.last = b;
    if (b <= GLARE_CLEAR) {
      this.burning = false;
      write.prop(root, "--glare", "0");
      write.prop(root, "--glare-glow", "0");
      return;
    }
    if (rose) this.capture(canvas, size);
    const look = glareLook(b, this.burning);
    const k = size / 168;
    const half = size / 2;
    // The whole canvas: the radar's round frame (ui/css/radar.css) clips it, so the rim washes out too.
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    // What it shows, bleaching: drained, brightened and softened in place (from a copy of this frame).
    const live = this.copy(canvas, size);
    if (live) {
      g.globalCompositeOperation = "copy";
      g.filter = `saturate(${(1 - 0.85 * look.bleach).toFixed(3)}) brightness(${(dark ? 1 - 0.6 * look.bleach : 1 + 1.1 * look.bleach).toFixed(3)}) blur(${(0.7 * look.bleach * k).toFixed(2)}px)`;
      g.drawImage(live, 0, 0);
    }
    // The afterimage: what it showed at the flash over what it shows now, brighter and soft (as the world's frozen
    // frame shows through its whiteout) — and burnt in: its bright marks glow.
    if (look.burn > 0 && this.after) {
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = look.burn;
      g.filter = `blur(${(0.6 * k).toFixed(2)}px) saturate(0.5) brightness(${dark ? 0.7 : 1.4})`;
      g.drawImage(this.after, 0, 0);
      if (!dark) {
        g.globalCompositeOperation = "lighter";
        g.globalAlpha = look.burn * 0.5;
        g.filter = `blur(${(2.2 * k).toFixed(2)}px) saturate(0.35) brightness(1.6)`;
        g.drawImage(this.after, 0, 0);
      }
    }
    // The wash: glowing white, a touch warm at the rim where the bezel glows.
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.filter = "none";
    const w = look.wash;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    if (dark) {
      grad.addColorStop(0, `rgba(9, 8, 7, ${w.toFixed(3)})`);
      grad.addColorStop(1, `rgba(12, 9, 6, ${(w * 0.94).toFixed(3)})`);
    } else {
      grad.addColorStop(0, `rgba(255, 255, 255, ${w.toFixed(3)})`);
      grad.addColorStop(0.72, `rgba(255, 254, 250, ${w.toFixed(3)})`);
      grad.addColorStop(1, `rgba(255, 246, 232, ${(w * 0.94).toFixed(3)})`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    g.restore();
    // The labels go with the disc either way; the white bloom round it only with a white wash.
    write.prop(root, "--glare", look.bloom.toFixed(3));
    write.prop(root, "--glare-glow", dark ? "0" : look.bloom.toFixed(3));
  }

  /** Keep this frame as the afterimage. */
  private capture(canvas: HTMLCanvasElement, size: number): void {
    const after = (this.after = fitted(this.after, size));
    const a = after.getContext("2d");
    if (!a) return;
    a.globalCompositeOperation = "copy";
    a.drawImage(canvas, 0, 0);
    this.burning = true;
  }

  /** A copy of the live frame (the canvas is redrawn from it, filtered). */
  private copy(canvas: HTMLCanvasElement, size: number): HTMLCanvasElement | null {
    const scratch = (this.scratch = fitted(this.scratch, size));
    const s = scratch.getContext("2d");
    if (!s) return null;
    s.globalCompositeOperation = "copy";
    s.drawImage(canvas, 0, 0);
    return scratch;
  }
}

/** `c` at `size` px square (made, or resized: a resize clears it). */
function fitted(c: HTMLCanvasElement | null, size: number): HTMLCanvasElement {
  const out = c ?? document.createElement("canvas");
  if (out.width !== size || out.height !== size) {
    out.width = size;
    out.height = size;
  }
  return out;
}
