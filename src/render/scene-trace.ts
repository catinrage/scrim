/**
 * The scene trace (FXC's backend only: render/backend.ts). There the scene is drawn by one program per part
 * (glsl/scene-parts.ts: each small enough for FXC to build in seconds). One pass casts each pixel's ray once
 * (glsl/scene.ts SCENE_TRACE_FS) and writes the part its ray meets as the pixel's depth — part k at (k + 1) / 16 —
 * and the scene's own depth into a float target. Each part's program is then drawn at its part's depth, tested for
 * equality: the GPU shades only that part's pixels (no pixel of another part runs it, not even to discard itself) —
 * into the view's lit target, RGBA32F: the surface as its part lit it, exactly. Last, the air pass (glsl/scene.ts
 * sceneAirFs) reads that, puts the air over it — the fog of war, the mist, the smoke's glow: the same for every
 * part, so built once and not in each of them — into the view's own target, and writes the scene's depth the trace
 * kept, as the whole scene's program writes it, for what is drawn over the scene.
 *
 * A view's trace and lit targets share the view's own depth buffer: one of each per target drawn into (the frame's,
 * a portal window's), made again when the target is.
 */
import type { GL, Program, RenderTarget } from "./gl";
import { TEX_UNIT } from "./glsl/common";

/** The depth part k is written at by the trace and drawn at by its program: exact in a float and in 24-bit depth. */
export function partDepth(k: number): number {
  return (k + 1) / 16;
}

interface Trace {
  /** The scene's depth, as the trace wrote it (R32F). */
  readonly texture: WebGLTexture;
  readonly fbo: WebGLFramebuffer;
  /** The parts' lit colour, and how sunlit each point is (RGBA32F). */
  readonly lit: WebGLTexture;
  readonly litFbo: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
  readonly depth: WebGLRenderbuffer;
}

export class SceneTrace {
  private readonly traces = new Map<RenderTarget, Trace>();

  constructor(private readonly gl: GL) {}

  /**
   * Draw the scene into `target` (each program a fullscreen triangle; the depth test is on): the trace casts each
   * pixel's ray once, writing its part as its depth and keeping the scene's depth; each part's program is drawn at
   * its part's depth, tested for equality (only its own pixels are shaded), into the view's lit target; then the air
   * pass puts the air over what they lit, into `target`, and writes the scene's depth. Leaves `target` bound.
   */
  draw(target: RenderTarget, trace: Program, parts: readonly Program[], air: Program): void {
    const { gl } = this;
    const depths = this.begin(target);
    trace.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const lit = this.parts(target);
    gl.depthFunc(gl.EQUAL);
    gl.depthMask(false);
    parts.forEach((p, k) => {
      gl.depthRange(partDepth(k), partDepth(k));
      p.use();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.depthRange(0, 1);
    target.bind();
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.sceneTrace);
    gl.bindTexture(gl.TEXTURE_2D, depths);
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.source);
    gl.bindTexture(gl.TEXTURE_2D, lit);
    air.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Bind the trace's framebuffer for `target` (its size, its depth buffer); the scene's depth texture it fills. */
  private begin(target: RenderTarget): WebGLTexture {
    const { gl } = this;
    const t = this.traceFor(target);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.width, t.height);
    return t.texture;
  }

  /** Bind the lit target of `target` for the parts (the same size and depth buffer); the texture they fill. */
  private parts(target: RenderTarget): WebGLTexture {
    const { gl } = this;
    const t = this.traceFor(target);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.litFbo);
    gl.viewport(0, 0, t.width, t.height);
    return t.lit;
  }

  private traceFor(target: RenderTarget): Trace {
    const known = this.traces.get(target);
    if (known && known.width === target.width && known.height === target.height && known.depth === target.depth) return known;
    const { gl } = this;
    if (known) {
      gl.deleteTexture(known.texture);
      gl.deleteFramebuffer(known.fbo);
      gl.deleteTexture(known.lit);
      gl.deleteFramebuffer(known.litFbo);
    }
    const depth = target.depth;
    if (!depth) throw new Error("SceneTrace: the target has no depth buffer");
    // A float texture as a framebuffer's colour, with the target's depth buffer. (EXT_color_buffer_float, which the
    // renderer requires. No status query: it would wait for every program being compiled.)
    const attach = (format: number): { texture: WebGLTexture; fbo: WebGLFramebuffer } => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, target.width, target.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      return { texture, fbo };
    };
    const scene = attach(gl.R32F);
    const lit = attach(gl.RGBA32F);
    const trace = { texture: scene.texture, fbo: scene.fbo, lit: lit.texture, litFbo: lit.fbo, width: target.width, height: target.height, depth };
    this.traces.set(target, trace);
    return trace;
  }
}
