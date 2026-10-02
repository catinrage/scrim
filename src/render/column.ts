/**
 * Columns of light as volumes (light and shadow; glsl/column.ts has the look, a system fills FrameView.columns:
 * client/systems/arcana/column-fx.ts): each drawn as COLUMN_SLICES sheets stacked up it — one instanced quad over
 * its disc — after the bodies, the particles and the darkness under the overhead layer (it is the one light a
 * darkness cannot swallow: it shows through it), depth-tested and added to what is there. Its own program, built
 * when a column is first drawn or pre-warmed in the background after the first frame.
 */
import type { ColumnView } from "./frame";
import type { GL, Program } from "./gl";
import { COLUMN_FS, COLUMN_SLICES, COLUMN_VS } from "./glsl/column";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";

export class ColumnPass {
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    // Required: without it what burns whoever stands in it would be all but unseen.
    this.build = programs.request("column", COLUMN_VS, COLUMN_FS, () => {}, "use", "required");
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /**
   * Draw the frame's columns (in the world pass: depth-tested, not written; the caller's blending is put back by the
   * caller). Each waits, whole, while its program builds (asked for now).
   */
  draw(columns: readonly ColumnView[] | undefined): void {
    if (!columns || columns.length === 0) return;
    const p = this.build.get();
    if (!p) return;
    const { gl } = this;
    p.use();
    gl.bindVertexArray(this.vao);
    // Light adds; the picture's coverage (alpha) is left as it was.
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    for (const c of columns) {
      if (!(c.radius > 0) || !(c.strength > 0)) continue;
      p.f4("uColA", c.x, c.y, c.radius, c.ground)
        .f4("uColB", c.shaft[0], c.shaft[1], c.shaft[2], c.strength)
        .f4("uColC", c.heart[0], c.heart[1], c.heart[2], c.height)
        .f4("uColD", c.seed, c.dust, c.foot ?? 1, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COLUMN_SLICES);
    }
    gl.bindVertexArray(null);
  }
}
