/**
 * A program's first draw, made as it is built (defect E1). A link that reports success does not mean the program
 * draws: ANGLE's Direct3D 11 backend compiles a pixel shader for good at its first draw ("Error compiling dynamic
 * pixel executable"), and when FXC rejected it there, every draw with the program raised a GL error nobody read — for
 * a day the occlusion rows were never drawn on Windows. So each program draws once here, right after it is linked
 * and set up, into a scratch texel, and the GL errors are read: once per program, never per frame. The builds treat a
 * draw that raised one as a failed build (render/program-builds.ts).
 *
 * What the draw costs depends on the backend. On FXC's the link has compiled everything: the draw of a healthy
 * program compiles nothing. Elsewhere a first draw is where the driver compiles the program for good (Vulkan's
 * pipelines; Mesa over D3D12, the shot harness's backend, takes seconds a program): fine behind the loading bar — the
 * desktop app builds every program there, and so makes its pipelines there too, not at their first frame in play —
 * but it would block a frame of play, so the builds probe a program built in play only on FXC's backend
 * (render/program-builds.ts `probeInPlay`).
 *
 * The draw is valid for every program the renderer registers, so that a healthy one is never called broken:
 *  - the Frame block (the only uniform block, binding 0) is backed by the renderer's buffer, bound again here;
 *  - a vertex array is bound: the quad's corners in attribute 0, floats like every program's attributes; the other
 *    attributes read their constant value (floats too);
 *  - the target is one RGBA16F texel (every fragment shader writes a float to location 0; other outputs go nowhere),
 *    bound to no texture unit, so nothing samples what is drawn into; no other state can make the draw invalid
 *    (blending a half-float target is allowed, a missing depth buffer only switches the depth test off);
 *  - the program's samplers are on their units already (two sampler types on one unit would be an error): the builds
 *    probe after the setup;
 *  - errors raised before the draw are read first and logged as their own, never blamed on the program.
 * tests/render-probe.test.ts holds every registered program to these.
 */
import { RenderTarget, type GL } from "./gl";
import type { GlErrorLog } from "./gl-errors";

export class ProgramProbe {
  private readonly target: RenderTarget;
  /** Programs drawn so far (the boot report's). */
  drawn = 0;

  constructor(
    private readonly gl: GL,
    private readonly errors: GlErrorLog,
    /** A vertex array with a float buffer in attribute 0 (the renderer's quad). */
    private readonly vao: WebGLVertexArrayObject,
    /** The Frame block's buffer (binding 0). */
    private readonly frameBlock: WebGLBuffer,
  ) {
    this.target = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    // Made on the active unit and left bound there: off it, so no program can sample the texel it draws into.
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * Draw once with `program` (linked, its samplers bound) and read the GL errors. Throws when the draw raised one —
   * and a ContextLostError when the context is gone. Leaves no vertex array and no framebuffer bound.
   */
  draw(program: WebGLProgram, label: string): void {
    const { gl, errors } = this;
    errors.check(`before the first draw of ${label}`);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.fbo);
    gl.viewport(0, 0, 1, 1);
    gl.bindVertexArray(this.vao);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.frameBlock);
    gl.useProgram(program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawn++;
    let raised: string[];
    try {
      raised = errors.read();
    } finally {
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    if (raised.length > 0) throw new Error(`its first draw raised ${raised.join(", ")} (the link had reported success)`);
  }

  dispose(): void {
    this.target.dispose();
  }
}
