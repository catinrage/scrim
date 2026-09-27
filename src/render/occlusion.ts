/**
 * Occlusion rows (PLAN §3 "Light"): a tiny texture, OCC_ANGLES wide and
 * OCC_ROWS tall. Row 0 is the local player's line of sight from eye height
 * (fog of war, M6); row 1 + i is light i's shadow reach. Each texel holds how
 * far (metres) light travels in that direction before a wall.
 *
 * HOOK (world+light track, M1): request an occlusion program through the
 * ProgramRegistry in the constructor, then render the rows in `update()` with
 * a fullscreen pass over this target (a DDA through uTiles per texel, one row
 * per light from FrameView.lights[i].shadowRow). Unbind this texture from its
 * unit while rendering into it. M0 clears every row to OCC_FAR, so lights are
 * unshadowed and everything is visible.
 */
import { RenderTarget, type GL } from "./gl";
import { MAX_LIGHTS } from "./frame-uniforms";
import type { FrameView } from "./frame";
import type { LevelTextures } from "./level-textures";
import type { ProgramRegistry } from "./renderer";

export const OCC_ANGLES = 512;
export const OCC_ROWS = 1 + MAX_LIGHTS;
/** "Nothing in the way" reach. */
export const OCC_FAR = 1000;

export class OcclusionMap {
  readonly target: RenderTarget;
  private cleared = false;

  constructor(
    private readonly gl: GL,
    _programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, OCC_ANGLES, OCC_ROWS, gl.R16F, gl.RED, gl.HALF_FLOAT, false, gl.LINEAR);
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /** Refresh the rows for this frame's eye and lights. M0: a one-time clear to OCC_FAR. */
  update(_view: FrameView, _level: LevelTextures): void {
    if (this.cleared) return;
    const { gl } = this;
    this.target.bind();
    gl.clearColor(OCC_FAR, OCC_FAR, OCC_FAR, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
    this.cleared = true;
  }

  dispose(): void {
    this.target.dispose();
  }
}
