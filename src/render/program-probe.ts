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
import { invalidateBoundProgram, RenderTarget, type GL } from "./gl";
import type { GlErrorLog } from "./gl-errors";

/** Optional pipeline hints so ANGLE Vulkan warms realistic VkPipeline states during the first-draw probe. */
export interface ProbeHint {
  /** Primitive topology drawn with this program (default: "triangles"). */
  readonly topology?: "triangles" | "strip";
  /** Blend state (default: "none"). */
  readonly blend?: "none" | "alpha" | "alpha-keep" | "add" | "add-keep" | "max";
  /** Depth test / write state (default: "none"). */
  readonly depth?: "none" | "write" | "test" | "test-write";
  /** Target colour/depth attachment layout (default: "rgba16f"). */
  readonly target?: "rgba16f" | "rgba16f-depth" | "rgba8" | "rg16f";
}

type ProbeTargetKind = NonNullable<ProbeHint["target"]>;

const ADDITIVE_ENTITIES = new Set(["entity:fire", "entity:portal", "entity:light-shadow"]);
const NO_DEPTH_ENTITIES = new Set(["entity:soldier-shadow", "entity:pool"]);

/**
 * Default pipeline state hint for a renderer program label (strips `:clear` and `!variant` suffixes),
 * matching the blend, depth, topology and render-target format used when the program draws in play.
 */
export function probeHintFor(label: string): ProbeHint {
  const base = label.split("!")[0]!.replace(/:clear$/, "");
  if (base === "composite" || base === "custom-grade") return { topology: "triangles", blend: "none", depth: "none", target: "rgba8" };
  if (base === "bloomDown" || base === "shock" || base === "occlusion" || base === "grass-light") {
    return { topology: "triangles", blend: "none", depth: "none", target: "rgba16f" };
  }
  if (base === "bloomUp") return { topology: "triangles", blend: "add", depth: "none", target: "rgba16f" };
  if (base === "scene" || base === "scene-trace" || base === "scene-air") {
    return { topology: "triangles", blend: "none", depth: "write", target: "rgba16f-depth" };
  }
  if (base.startsWith("scene-")) return { topology: "triangles", blend: "none", depth: "test", target: "rgba16f-depth" };
  if (base === "glowParticles") return { topology: "strip", blend: "add", depth: "test", target: "rgba16f-depth" };
  if (base === "litParticles") return { topology: "strip", blend: "alpha", depth: "test", target: "rgba16f-depth" };
  if (base === "decals" || base === "faceDecals") return { topology: "strip", blend: "alpha", depth: "none", target: "rgba8" };
  if (base === "melt") return { topology: "strip", blend: "max", depth: "none", target: "rg16f" };
  if (base === "melt-shift") return { topology: "triangles", blend: "add", depth: "none", target: "rg16f" };
  if (base === "heat") return { topology: "strip", blend: "add", depth: "none", target: "rg16f" };
  if (base === "grass") return { topology: "triangles", blend: "alpha-keep", depth: "test", target: "rgba16f-depth" };
  if (base === "gas" || base === "frost") return { topology: "triangles", blend: "alpha", depth: "test", target: "rgba16f-depth" };
  if (base === "dark") return { topology: "strip", blend: "alpha-keep", depth: "test", target: "rgba16f-depth" };
  if (base === "column") return { topology: "strip", blend: "add-keep", depth: "test", target: "rgba16f-depth" };
  if (base === "portal-window" || base.startsWith("weather-")) {
    return { topology: "strip", blend: "alpha", depth: "test", target: "rgba16f-depth" };
  }
  if (base.startsWith("entity:")) {
    if (/#\d+$/.test(base)) return { topology: "strip", blend: "none", depth: "none", target: "rgba16f" };
    if (ADDITIVE_ENTITIES.has(base)) return { topology: "strip", blend: "add", depth: "test", target: "rgba16f-depth" };
    if (NO_DEPTH_ENTITIES.has(base)) return { topology: "strip", blend: "alpha", depth: "test", target: "rgba16f-depth" };
    return { topology: "strip", blend: "alpha", depth: "test-write", target: "rgba16f-depth" };
  }
  return { topology: "triangles", blend: "none", depth: "none", target: "rgba16f" };
}

export class ProgramProbe {
  private readonly target: RenderTarget;
  /** Lazily created 1×1 scratch targets matching additional formats (rgba16f+depth, rgba8, rg16f). */
  private readonly extras = new Map<ProbeTargetKind, RenderTarget>();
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
   * and a ContextLostError when the context is gone. Leaves no vertex array, blend/depth state, or framebuffer bound.
   * When `hint` is provided, configures the matching target format, blend, depth and topology so ANGLE Vulkan warms
   * the pipeline actually used in play.
   */
  draw(program: WebGLProgram, label: string, hint?: ProbeHint): void {
    const { gl, errors } = this;
    errors.check(`before the first draw of ${label}`);
    const target = hint?.target ? this.targetFor(hint.target) : this.target;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, 1, 1);
    gl.bindVertexArray(this.vao);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.frameBlock);
    if (hint) this.applyState(hint);
    gl.useProgram(program);
    invalidateBoundProgram(gl, program);
    if (hint?.topology === "strip") gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    else gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawn++;
    let raised: string[];
    try {
      raised = errors.read();
    } finally {
      if (hint) this.resetState(hint);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    if (raised.length > 0) throw new Error(`its first draw raised ${raised.join(", ")} (the link had reported success)`);
  }

  dispose(): void {
    this.target.dispose();
    for (const t of this.extras.values()) t.dispose();
    this.extras.clear();
  }

  private targetFor(kind: ProbeTargetKind): RenderTarget {
    if (kind === "rgba16f") return this.target;
    let made = this.extras.get(kind);
    if (!made) {
      const { gl } = this;
      if (kind === "rgba16f-depth") made = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
      else if (kind === "rgba8") made = new RenderTarget(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
      else made = new RenderTarget(gl, 1, 1, gl.RG16F, gl.RG, gl.HALF_FLOAT);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.extras.set(kind, made);
    }
    return made;
  }

  private applyState(hint: ProbeHint): void {
    const { gl } = this;
    const blend = hint.blend ?? "none";
    if (blend !== "none") {
      gl.enable(gl.BLEND);
      if (blend === "alpha") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      else if (blend === "alpha-keep") gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      else if (blend === "add") gl.blendFunc(gl.ONE, gl.ONE);
      else if (blend === "add-keep") gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      else if (blend === "max") {
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.blendEquation(gl.MAX);
      }
    }
    const depth = hint.depth ?? "none";
    if (depth !== "none") {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(depth === "write" ? gl.ALWAYS : gl.LEQUAL);
      gl.depthMask(depth === "write" || depth === "test-write");
    }
  }

  private resetState(hint: ProbeHint): void {
    const { gl } = this;
    if (hint.blend === "max") gl.blendEquation(gl.FUNC_ADD);
    if (hint.blend && hint.blend !== "none") gl.disable(gl.BLEND);
    if (hint.depth && hint.depth !== "none") {
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }
  }
}
