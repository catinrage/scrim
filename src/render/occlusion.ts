/**
 * Occlusion rows (PLAN §3 "Light"): a tiny RGBA16F texture, OCC_ANGLES wide
 * and OCC_TEX_ROWS tall, rebuilt every frame by one fullscreen pass
 * (glsl/occlusion.ts). Row 0 is the local player's line of sight from eye
 * height (fog of war; smoke blocks it); row 1 + i is light i's shadow reach;
 * above them, the smoke rows of the lights whose light crosses smoke
 * (smoke-lights round, glsl/smoke-light.ts).
 * The layout of a texel is documented in occlusion-layout.ts; LIGHTING reads
 * the rows through occRow() / lightShadow() / visibility().
 *
 * The rows fail closed (defect E1): they hold "everything blocked" (OCC_BLOCKED) from the start, and every update
 * clears them to it before the pass draws them. So when the pass cannot draw — its program unusable, its draw
 * failing on the GPU — no light shines through a wall and the fog of war hides everything, instead of the reverse.
 *
 * Owned by the world+light track.
 */
import { Program, RenderTarget, type GL } from "./gl";
import type { FrameView } from "./frame";
import type { LevelTextures } from "./level-textures";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer";
import { TEX_UNIT } from "./glsl/common";
import { OCCLUSION_FS } from "./glsl/occlusion";
import { FULLSCREEN_VS } from "./glsl/scene";
import { lightsCrossSmoke } from "./weather-free";
import { OCC_ANGLES, OCC_BLOCKED, OCC_ROWS, OCC_TEX_ROWS, SMOKE_ROW0, SMOKE_ROW_TEXELS } from "./occlusion-layout";

export { OCC_ANGLES, OCC_BLOCKED, OCC_FAR, OCC_ROWS } from "./occlusion-layout";

export class OcclusionMap {
  readonly target: RenderTarget;
  /** Required (render/renderer-programs.ts): without the rows there is no fog of war and no shadow. */
  private readonly build: ProgramBuild<Program>;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.target = new RenderTarget(gl, OCC_ANGLES, OCC_TEX_ROWS, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, false, gl.LINEAR);
    // Angles wrap around: interpolate across the seam at ±π instead of clamping.
    gl.bindTexture(gl.TEXTURE_2D, this.target.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.target.bind();
    this.clearBlocked();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.build = programs.request("occlusion", FULLSCREEN_VS, OCCLUSION_FS, () => {}, "boot", "required");
  }

  get texture(): WebGLTexture {
    return this.target.texture;
  }

  /**
   * Rebuild every row for this frame's eye and lights. Called by the renderer
   * after the frame block is uploaded, with the empty VAO bound and blending
   * and depth off (no scissor, every colour channel written).
   */
  update(view: FrameView, level: LevelTextures): void {
    const { gl } = this;
    const program = this.build.program;
    // Never sample the texture being drawn; the pass reads the tiles.
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.occlusion);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.tiles);
    gl.bindTexture(gl.TEXTURE_2D, level.tiles);
    this.target.bind();
    // Fail closed: blocked first, so rows the pass does not draw (no program, a draw the GPU refused) never read as
    // the last frame's, or as open.
    this.clearBlocked();
    if (!program) return;
    // Skip the smoke and shared-eye rows when neither is active this frame.
    const hasShared = (view.fog?.enabled ?? 0) > 0 && (view.fog?.sharedEyes?.length ?? 0) > 0;
    if (!lightsCrossSmoke(view.lights) && !hasShared) gl.viewport(0, 0, OCC_ANGLES, OCC_ROWS);
    program.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Every texel of the bound target to "everything blocked" (the rows, and the smoke rows to none). */
  private clearBlocked(): void {
    const { gl } = this;
    gl.clearColor(OCC_BLOCKED, OCC_BLOCKED, OCC_BLOCKED, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 1);
  }

  /**
   * Debug / shot harness: read the rows back (OCC_ANGLES × OCC_ROWS × RGBA
   * floats, row-major from row 0). Stalls the GPU; never call per frame.
   */
  readRows(): Float32Array {
    const { gl } = this;
    const out = new Float32Array(OCC_ANGLES * OCC_ROWS * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.fbo);
    gl.readPixels(0, 0, OCC_ANGLES, OCC_ROWS, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  /**
   * Debug / shot harness: read light `light`'s smoke rows back (OCC_ANGLES × SMOKE_ROW_TEXELS × RGBA
   * floats, texel 0 of every angle first; glsl/smoke-light.ts). Stalls the GPU; never call per frame.
   */
  readSmokeRows(light: number): Float32Array {
    const { gl } = this;
    const out = new Float32Array(OCC_ANGLES * SMOKE_ROW_TEXELS * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.fbo);
    gl.readPixels(0, SMOKE_ROW0 + SMOKE_ROW_TEXELS * light, OCC_ANGLES, SMOKE_ROW_TEXELS, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  dispose(): void {
    this.target.dispose();
  }
}
