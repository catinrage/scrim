/**
 * Darkness as a volume (light and shadow; glsl/dark.ts has the look, the FrameBuilder marks the clouds: a
 * FrameView.smokes entry with a `dark` view): each drawn as DARK_SLICES sheets stacked up it — one instanced quad over
 * the cloud's square — after the bodies and the particles under the overhead layer, so whatever stands, burns or glows
 * in it is under it, depth-tested (a wall taller than it stands out of it, a body's head covers the sheets below it) and
 * blended over what is there. It leaves the picture's coverage as it was (the composite's heat haze and the thermal
 * view read it: darkness is no body). Its own program, built when a darkness is first drawn or pre-warmed in the
 * background after the first frame: the frame's other programs are untouched by it.
 */
import type { Program, GL } from "./gl";
import type { SmokeView } from "./frame";
import { MAX_SMOKES } from "./frame-uniforms";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";
import { DARK_FS, DARK_SLICES, DARK_VS } from "./glsl/dark";

export class DarkPass {
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    // Required: without it a darkness would hide the bodies in it (the veil) and show nothing of itself.
    this.build = programs.request("dark", DARK_VS, DARK_FS, () => {}, "use", "required");
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Is any of the frame's clouds a darkness (so its program is asked for)? */
  static any(smokes: readonly SmokeView[]): boolean {
    for (let i = 0; i < smokes.length && i < MAX_SMOKES; i++) if (smokes[i]!.dark) return true;
    return false;
  }

  /**
   * Draw the frame's darknesses (in the world pass: depth-tested, not written; the caller's blending is put back by
   * the caller). Each waits, whole, while its program builds (asked for now).
   */
  draw(smokes: readonly SmokeView[]): void {
    if (!DarkPass.any(smokes)) return;
    const p = this.build.get();
    if (!p) return;
    const { gl } = this;
    p.use();
    gl.bindVertexArray(this.vao);
    // Over what is there, the picture's coverage (alpha) left as it was.
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (let i = 0; i < smokes.length && i < MAX_SMOKES; i++) {
      const s = smokes[i]!;
      const d = s.dark;
      if (!d || !(s.radius > 0) || !(s.density > 0)) continue;
      p.f4("uDarkA", i, d.seed, d.age, d.ground)
        .f4("uDarkB", d.tint[0], d.tint[1], d.tint[2], d.tendrils)
        .f4("uDarkC", d.ember[0], d.ember[1], d.ember[2], d.halo)
        .f4("uDarkD", d.dim, d.crawl, d.veins, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, DARK_SLICES);
    }
    gl.bindVertexArray(null);
  }
}
