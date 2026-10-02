/**
 * Frost on the ground (the freeze grenade; glsl/frost.ts has the look, client/systems/area-frost.ts sends
 * FrameView.frosts): each frost drawn as a world-fixed grid over its square at the ground's height, then the wall faces
 * at its edge it climbs — after the scene and before the bodies, depth-tested and blended over the ground. Its own
 * program, built when a frost is first drawn or pre-warmed in the background after the first frame: the frame's other
 * programs are untouched by it.
 */
import type { GL, Program } from "./gl";
import type { FrostView } from "./frame";
import type { ProgramBuild } from "./program-builds";
import type { ProgramRegistry } from "./renderer-programs";
import { FROST_CELL, FROST_FS, FROST_GRID, FROST_VS } from "./glsl/frost";

/** The grid's side (m): the widest frost's square. */
const SIDE = FROST_GRID * FROST_CELL;
/** Face corners the face buffer holds at first (it grows as needed). */
const FACE_FLOATS = 6 * 4 * 64;

export class FrostPass {
  private readonly build: ProgramBuild<Program>;
  private readonly floorVao: WebGLVertexArrayObject;
  private readonly faceVao: WebGLVertexArrayObject;
  private readonly faceVbo: WebGLBuffer;
  private faceCapacity = FACE_FLOATS;
  private readonly count: number;
  private readonly rows = new Float32Array(16);

  constructor(
    private readonly gl: GL,
    programs: ProgramRegistry,
  ) {
    this.build = programs.request("frost", FROST_VS, FROST_FS, () => {}, "use", "optional", "frost on the ground");
    const n = FROST_GRID + 1;
    const corners = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) corners.set([i / FROST_GRID, j / FROST_GRID], (j * n + i) * 2);
    const index = new Uint16Array(FROST_GRID * FROST_GRID * 6);
    let k = 0;
    for (let j = 0; j < FROST_GRID; j++) {
      for (let i = 0; i < FROST_GRID; i++) {
        const a = j * n + i;
        index.set([a, a + 1, a + n, a + 1, a + n + 1, a + n], k);
        k += 6;
      }
    }
    this.count = index.length;
    this.floorVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.floorVao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    this.faceVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.faceVao);
    this.faceVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.faceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.faceCapacity * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Draw the frosts (in the world pass, blending premultiplied, depth-tested, not written). Each waits, whole, while its program builds. */
  draw(frosts: readonly FrostView[] | undefined): void {
    if (!frosts || frosts.length === 0) return;
    const p = this.build.get();
    if (!p) return;
    const { gl } = this;
    p.use();
    for (const fr of frosts) {
      if (!(fr.reach > 0) || (fr.left <= 0 && fr.wet <= 0)) continue;
      // The grid is fixed to the world (its corners on the FROST_CELL lattice): the light it carries never swims.
      const x0 = Math.floor((fr.x - SIDE / 2) / FROST_CELL) * FROST_CELL;
      const y0 = Math.floor((fr.y - SIDE / 2) / FROST_CELL) * FROST_CELL;
      const f = fr.flood;
      this.rows.fill(0);
      for (let j = 0; j < Math.min(16, f.h); j++) this.rows[j] = f.rows[j] ?? 0;
      p.f4("uFrostA", fr.x, fr.y, fr.reach, fr.age)
        .f4("uFrostB", x0, y0, fr.ground, fr.seed)
        .f4("uFrostC", fr.color[0], fr.color[1], fr.color[2], fr.left)
        .f4("uFrostD", fr.creep, fr.climb, fr.sparkle, fr.wet)
        .f4("uFrostFloodA", f.x0, f.y0, f.w, f.h)
        .f4v("uFrostFloodB[0]", this.rows)
        .f4("uFrostE", 0, fr.fringe ?? 0, 0, 0);
      gl.bindVertexArray(this.floorVao);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
      if (fr.faces.length === 0) continue;
      gl.bindVertexArray(this.faceVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.faceVbo);
      if (fr.faces.length > this.faceCapacity) {
        this.faceCapacity = fr.faces.length;
        gl.bufferData(gl.ARRAY_BUFFER, this.faceCapacity * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fr.faces);
      p.f4("uFrostE", 1, fr.fringe ?? 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, fr.faces.length / 4);
    }
    gl.bindVertexArray(null);
  }
}
