/**
 * Toxic clouds as volumes (the gas round; glsl/gas.ts has the look, client/systems/area-gas.ts sends FrameView.gases):
 * each cloud drawn as GAS_SLICES sheets stacked up it — one instanced draw of a world-fixed grid over its square —
 * after the bodies and before the lit particles, depth-tested (so a sheet under a soldier's head is hidden by him)
 * and blended over what is there. Its own program, built when a cloud is first drawn or pre-warmed in the background
 * after the first frame (render/program-builds.ts): the frame's other programs are untouched by it.
 */
import type { Program, GL } from "./gl";
import type { GasView } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";
import { GAS_CELL, GAS_FS, GAS_GRID, GAS_SLICES, GAS_SWIRL, GAS_TOP, GAS_VS } from "./glsl/gas";

/** The grid's side (m): the widest cloud's square, whatever its drift inside it. */
const SIDE = GAS_GRID * GAS_CELL;

export class GasPass {
  private readonly build: ProgramBuild<Program>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly count: number;
  private readonly rows = new Float32Array(16);

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    // Required: a cloud nobody can see still poisons whoever walks into it.
    this.build = programs.request("gas", GAS_VS, GAS_FS, () => {}, "use", "required");
    const n = GAS_GRID + 1;
    const corners = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) corners.set([i / GAS_GRID, j / GAS_GRID], (j * n + i) * 2);
    const index = new Uint16Array(GAS_GRID * GAS_GRID * 6);
    let k = 0;
    for (let j = 0; j < GAS_GRID; j++) {
      for (let i = 0; i < GAS_GRID; i++) {
        const a = j * n + i;
        index.set([a, a + 1, a + n, a + 1, a + n + 1, a + n], k);
        k += 6;
      }
    }
    this.count = index.length;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  /**
   * Draw the clouds (in the world pass, blending premultiplied, depth-tested, not written). A cloud waits, whole,
   * while its program builds (asked for now).
   */
  draw(gases: readonly GasView[] | undefined): void {
    if (!gases || gases.length === 0) return;
    const p = this.build.get();
    if (!p) return;
    const { gl } = this;
    p.use();
    gl.bindVertexArray(this.vao);
    for (const g of gases) {
      if (!(g.radius > 0) || !(g.density > 0)) continue;
      // The grid is fixed to the world (its corners on the GAS_CELL lattice): the light it carries never swims.
      const x0 = Math.floor((g.x - SIDE / 2) / GAS_CELL) * GAS_CELL;
      const y0 = Math.floor((g.y - SIDE / 2) / GAS_CELL) * GAS_CELL;
      const f = g.flood;
      this.rows.fill(0);
      if (f) for (let j = 0; j < Math.min(16, f.h); j++) this.rows[j] = f.rows[j] ?? 0;
      p.f4("uGasA", g.x, g.y, g.radius, g.density)
        .f4("uGasB", x0, y0, g.ground, g.seed)
        .f4("uGasC", g.color[0], g.color[1], g.color[2], g.opacity)
        .f4("uGasD", g.age, g.top ?? GAS_TOP, g.roll ?? 0, g.swirl ?? GAS_SWIRL)
        .f4("uGasFloodA", f?.x0 ?? 0, f?.y0 ?? 0, f?.w ?? 0, f?.h ?? 0)
        .f4v("uGasFloodB[0]", this.rows);
      gl.drawElementsInstanced(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0, GAS_SLICES);
    }
    gl.bindVertexArray(null);
  }
}
