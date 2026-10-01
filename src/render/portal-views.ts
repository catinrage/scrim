/**
 * Portals' windows (the portal gun, docs/tracks/portal.md): each window on
 * screen (FrameView.windows, at most MAX_WINDOWS: client/sub-views.ts) is the
 * live view round the other end of its pair, rendered before the frame into
 * a small target of its own — the whole world pass (its own occlusion rows:
 * the fog of war from where that end looks out, its lights' shadows; the
 * scene, entities, particles) at WINDOW_RES², the renderer's `drawSubView` —
 * then laid on the floor of the frame just after its scene (`composite`:
 * glsl/portal-window.ts), under the entities.
 *
 * Cost: nothing without a window; a window is a 320² world pass (about a
 * twentieth of a 1080p frame's scene) plus its rows and a quad.
 */
import { Program, RenderTarget, type GL } from "./gl";
import type { WindowView } from "./frame";
import { WINDOW_FS, WINDOW_VS } from "./glsl/portal-window";
import type { ProgramRegistry } from "./renderer";
import type { ProgramBuild } from "./program-builds";

/** Where a window without a view "looks" (nothing is read). */
const NO_CAMERA = { x: 0, y: 0, viewHeight: 2, height: 20 } as const;

/** A window's view is rendered this many pixels square. */
export const WINDOW_RES = 320;
/** The texture unit a window's view is read from (TEX_UNIT's are 0–11; 12+ free for hooks). */
export const WINDOW_UNIT = 12;

export class PortalViews {
  private readonly targets: RenderTarget[] = [];
  /** Built when the first window shows (or pre-warmed after the first frame): until then the windows wait, whole. */
  private readonly build: ProgramBuild<Program>;
  private none: WebGLTexture | null = null;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    // (Optional: the portal itself is an entity look, which is required; this is the view through it.)
    this.build = programs.request("portal-window", WINDOW_VS, WINDOW_FS, () => {}, "use", "optional", "the view through portals");
  }

  /** The windows' program once built; else null (and it is wanted now). */
  program(): Program | null {
    return this.build.get();
  }

  /** The i-th live window's target (made on first use): its view is rendered into it. */
  target(i: number): RenderTarget {
    const { gl } = this;
    let t = this.targets[i];
    if (!t) {
      t = new RenderTarget(gl, WINDOW_RES, WINDOW_RES, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
      this.targets[i] = t;
    }
    return t;
  }

  /**
   * Lay the windows on the floor of the frame being drawn (its framebuffer bound, its frame block uploaded, depth
   * testing on and writing off, premultiplied blending): one quad each, reading its view's target.
   */
  composite(windows: readonly WindowView[], quadVao: WebGLVertexArrayObject): void {
    const { gl } = this;
    const p = this.build.program;
    if (!p || windows.length === 0) return;
    gl.bindVertexArray(quadVao);
    p.use().i("uView", WINDOW_UNIT);
    let live = 0;
    for (const w of windows) {
      // A live window reads its view's target (in the order they were drawn); one that only swirls shows none of it.
      const t = w.view ? this.targets[live++] : undefined;
      gl.activeTexture(gl.TEXTURE0 + WINDOW_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, t ? t.texture : this.blank());
      const cam = w.view?.camera ?? NO_CAMERA;
      p.f4("uWin", w.x, w.y, w.nx, w.ny)
        .f4("uFrom", w.fromX, w.fromY, w.fromNx, w.fromNy)
        .f4("uSize", w.reach, w.wide, w.open, t ? w.shows : 0)
        .f4("uSub", cam.x, cam.y, cam.viewHeight / 2, w.seed)
        .f4("uRim", w.rim[0], w.rim[1], w.rim[2], 0)
        .f4("uCore", w.core[0], w.core[1], w.core[2], 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.activeTexture(gl.TEXTURE0 + WINDOW_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** A 1 × 1 black texture: what a window without a view reads (a sampler must have something bound). */
  private blank(): WebGLTexture {
    if (this.none) return this.none;
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    this.none = tex;
    return tex;
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    this.targets.length = 0;
    if (this.none) this.gl.deleteTexture(this.none);
    this.none = null;
  }
}
