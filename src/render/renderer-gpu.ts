/**
 * WebGL2 resource creation for `Renderer` (render/renderer.ts): one single path used both at initial construction
 * and on `webglcontextrestored` recovery so every buffer, VAO, texture, render target, hook pass and shader program
 * is rebuilt cleanly with zero stale handles.
 */
import { type GL, type Program, RenderTarget, setGlDebug } from "./gl";
import { getActiveMaterials, getActiveModels, getModelAtlasVersion } from "./model-source";
import { compilesWithFxc } from "./backend";
import { BloomChain } from "./bloom";
import { BodyScratch } from "./body-scratch";
import { ColumnPass } from "./column";
import { CustomPostPass } from "./custom-post";
import { DarkPass } from "./dark";
import { DecalMap } from "./decals";
import { FrostPass } from "./frost";
import { GasPass } from "./gas";
import { GlErrorLog, PassErrors } from "./gl-errors";
import { GpuTimer } from "./gpu-timer";
import { GrassPass } from "./grass";
import { HeatMap } from "./heat";
import { MeltMap } from "./melt";
import { ModelAtlas } from "./model-atlas";
import { OcclusionMap } from "./occlusion";
import { createParticleStream, type ParticleStream } from "./particle-streams";
import { PortalViews } from "./portal-views";
import { ProgramProbe } from "./program-probe";
import { RendererPrograms, type ProgramRegistry, type RendererOptions } from "./renderer-programs";
import { SceneTrace } from "./scene-trace";
import { SceneVariants } from "./scene-variants";
import { WeatherPass } from "./weather";

export interface RendererInfo {
  readonly renderer: string;
  readonly vendor: string;
  readonly parallelCompile: boolean;
}

export interface RendererGpu {
  readonly parallel: KHR_parallel_shader_compile | null;
  readonly info: RendererInfo;
  readonly timer: GpuTimer;
  readonly errors: GlErrorLog;
  readonly passErrors: PassErrors;
  readonly ubo: WebGLBuffer;
  readonly emptyVao: WebGLVertexArrayObject;
  readonly quadVao: WebGLVertexArrayObject;
  readonly quadBuffer: WebGLBuffer;
  readonly glowStream: ParticleStream;
  readonly litStream: ParticleStream;
  readonly probe: ProgramProbe | null;
  readonly programs: RendererPrograms;
  readonly occlusion: OcclusionMap;
  readonly decals: DecalMap;
  readonly weather: WeatherPass;
  readonly portals: PortalViews;
  readonly melt: MeltMap;
  readonly grass: GrassPass;
  readonly gas: GasPass;
  readonly dark: DarkPass;
  readonly column: ColumnPass;
  readonly frost: FrostPass;
  readonly heat: HeatMap;
  readonly models: ModelAtlas;
  readonly bodyScratch: BodyScratch;
  readonly sceneVariants: SceneVariants;
  readonly sceneTrace: SceneTrace;
  readonly hdr: RenderTarget;
  readonly shockTarget: RenderTarget;
  readonly afterimage: RenderTarget;
  readonly bloom: BloomChain;
  readonly customPost: CustomPostPass;
}

/** Build every GL object, pass, render target and program registry on `gl`. */
export function createRendererGpu(
  gl: GL,
  options: RendererOptions,
  uboByteLength: number,
  bindWorldSamplers: (p: Program) => void,
): RendererGpu {
  if (!gl.getExtension("EXT_color_buffer_float")) {
    throw new Error("This GPU/browser lacks EXT_color_buffer_float (floating point render targets).");
  }
  gl.getExtension("OES_texture_float_linear");
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const info: RendererInfo = {
    renderer: String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ""),
    vendor: String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? ""),
    parallelCompile: parallel !== null,
  };
  const timer = new GpuTimer(gl);
  const errors = new GlErrorLog(gl, (e) => console.error(`[render] GL error ${e.error} at ${e.where} on ${info.renderer}`));
  const passErrors = new PassErrors(errors, options.glDebug === true);
  setGlDebug(gl, options.glDebug === true);

  const ubo = gl.createBuffer();
  if (!ubo) throw new Error("Could not create uniform buffer");
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
  gl.bufferData(gl.UNIFORM_BUFFER, uboByteLength, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);

  const emptyVao = gl.createVertexArray()!;
  const quadBuffer = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const bindQuadCorners = (): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  };
  const quadVao = gl.createVertexArray()!;
  gl.bindVertexArray(quadVao);
  bindQuadCorners();
  gl.bindVertexArray(null);
  const glowStream = createParticleStream(gl, bindQuadCorners);
  const litStream = createParticleStream(gl, bindQuadCorners);

  // The program set by the compiler that builds it (render/backend.ts): small programs for FXC, whole ones elsewhere.
  const probe = options.probe === false ? null : new ProgramProbe(gl, errors, quadVao, ubo);
  const programs = new RendererPrograms(
    {
      gl,
      parallel,
      backend: info.renderer,
      fxc: options.fxc ?? compilesWithFxc(info.renderer),
      bindWorldSamplers,
      probe: probe ? (p, hint) => probe.draw(p.handle, p.label, hint) : null,
    },
    options,
  );
  // Hooks register their own programs here.
  const registry: ProgramRegistry = programs;
  const occlusion = new OcclusionMap(gl, registry);
  const decals = new DecalMap(gl, registry);
  const weather = new WeatherPass(gl, registry);
  const portals = new PortalViews(gl, registry);
  const melt = new MeltMap(gl, registry);
  const grass = new GrassPass(gl, registry);
  const gas = new GasPass(gl, registry);
  const dark = new DarkPass(gl, registry);
  const column = new ColumnPass(gl, registry);
  const frost = new FrostPass(gl, registry);
  const heat = new HeatMap(gl, registry);
  const customPost = new CustomPostPass(gl, registry);
  const models = new ModelAtlas(gl, getActiveModels(), getActiveMaterials(), getModelAtlasVersion());
  const bodyScratch = new BodyScratch(gl);
  const sceneVariants = new SceneVariants(gl, bindWorldSamplers);
  const sceneTrace = new SceneTrace(gl);
  programs.start();

  const hdr = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
  // The rings' offset (rg) and the heat haze's (ba): the composite applies them apart (glsl/post.ts).
  const shockTarget = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  const afterimage = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  const bloom = new BloomChain(gl);

  return {
    parallel,
    info,
    timer,
    errors,
    passErrors,
    ubo,
    emptyVao,
    quadVao,
    quadBuffer,
    glowStream,
    litStream,
    probe,
    programs,
    occlusion,
    decals,
    weather,
    portals,
    melt,
    grass,
    gas,
    dark,
    column,
    frost,
    heat,
    models,
    bodyScratch,
    sceneVariants,
    sceneTrace,
    hdr,
    shockTarget,
    afterimage,
    bloom,
    customPost,
  };
}
