/**
 * WebGL2 renderer (adapted from Sonic Sense). Kept: the parallel shader build
 * queue, adaptive resolution (renderScale), the HDR target, entity and
 * particle plumbing, six-level bloom, the shock pass and the composite.
 * Dropped: sound fields and memory. Added: lights in the frame block, the
 * occlusion-row and decal hooks, lit particles and the flashbang afterimage.
 *
 * Per frame: occlusion rows → decal stamps → scene → frost on the ground (render/frost.ts) → entities (alpha) →
 * toxic clouds (render/gas.ts) → lit particles → entities (additive) + glow particles → darkness (render/dark.ts) →
 * the overhead layer
 * (canopies and roofs, over the particles under them) and the particles above
 * it → entities aloft (a drone in the air, over all of it) → weather (rain, splashes, snow) → afterimage capture →
 * shock → bloom → (the thermal view's heat) → composite.
 */
import { Program, RenderTarget, setGlDebug, type GL } from "./gl";
import type { CameraView, EntityDraw, FrameView } from "./frame";
import { packFrame, UBO_FLOATS } from "./frame-uniforms";
import { TEX_UNIT } from "./glsl/common";
import { FULLSCREEN_VS } from "./glsl/scene";
import { levelFor, type LevelOptions, type LevelTextures, type TileSource } from "./level-textures";
import { OcclusionMap } from "./occlusion";
import { DecalMap } from "./decals";
import { WeatherPass, weatherOnScene } from "./weather";
import { lightsCrossSmoke, type WeatherFreePrograms } from "./weather-free";
import { RendererPrograms, type ProgramRegistry, type RendererOptions } from "./renderer-programs";
import type { BuildFailure, ProgramBuild } from "./program-builds";
import { GpuTimer, type GpuPass } from "./gpu-timer";
import { ModelAtlas } from "./model-atlas";
import { MATERIALS, MODELS } from "../client/looks/models";
import { ENTITY_GROUP, entityGroup as entityGroupOf, visibleEntities, type EntityGroup } from "./entity-list";
import { ElementSize } from "../core/element-size";
import { PortalViews } from "./portal-views";
import { MeltMap } from "./melt";
import { GrassPass } from "./grass";
import { GasPass } from "./gas";
import { DarkPass } from "./dark";
import { ColumnPass } from "./column";
import { FrostPass } from "./frost";
import { HeatMap } from "./heat";
import { GpuMemory, trackGpuMemory } from "./gpu-memory";
import { BodyScratch, drawPrePasses, type PixelBox } from "./body-scratch";
import { compilesWithFxc } from "./backend";
import { SceneTrace } from "./scene-trace";
import { SceneVariants } from "./scene-variants";
import { ContextLostError, GlErrorLog, PassErrors, type GlErrorEntry } from "./gl-errors";
import { ProgramProbe } from "./program-probe";
import { BLOOM_LEVELS, BloomChain, heldChain } from "./bloom";
import { createParticleStream, drawParticles, uploadParticles, type ParticleStream } from "./particle-streams";
import type { ProgramTiming } from "../client/boot/timeline";

export type { CameraView, EntityDraw, FrameView, ParticleBatch, PostParams } from "./frame";
export type { ProgramRegistry, RendererOptions } from "./renderer-programs";

/** Nothing hot this frame. */
const NO_HEAT: readonly import("./frame").HeatStamp[] = [];
/** No portal windows this frame. */
const NO_WINDOWS: readonly import("./frame").WindowView[] = [];
/** Each entity group's GPU pass, and its tag in a detailed timing (render/gpu-timer.ts). */
const GROUP_PASS = ["entities", "glow", "overhead", "overhead"] as const;
const GROUP_TAG = ["ent", "add", "top", "air"] as const;
/** Internal resolution cap: the scene shader is heavy, so never shade more than ~1080p. */
const MAX_RENDER_PIXELS = 1920 * 1080;

export class Renderer {
  readonly gl: GL;
  private readonly canvas: HTMLCanvasElement;
  /** The canvas' CSS size, measured only after it changes (no forced layout per frame). */
  private readonly cssSize: ElementSize;
  private readonly ubo: WebGLBuffer;
  private readonly uboData = new Float32Array(UBO_FLOATS);
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly quadVao: WebGLVertexArrayObject;
  private readonly quadBuffer: WebGLBuffer;
  private readonly glowStream: ParticleStream;
  private readonly litStream: ParticleStream;

  /**
   * Every program, built when wanted (render/program-builds.ts): the first frame's as the page loads, the rest
   * pre-warmed in the background right after it (render/renderer-programs.ts).
   */
  private readonly programs: RendererPrograms;
  /** Does the weather show this frame (render/weather.ts weatherOnScene) — and are its programs all built? */
  private weatherShows = false;
  private readonly parallel: KHR_parallel_shader_compile | null;
  /** The GL errors read so far (render/gl-errors.ts): at each program's first draw, when asked (glErrors), after every pass under `?gldebug=1`. */
  private readonly errors: GlErrorLog;
  private readonly passErrors: PassErrors;
  /** Each program's first draw, as it is built (render/program-probe.ts); null when switched off (`?glprobe=0`). */
  private readonly probe: ProgramProbe | null;
  /**
   * Did the last frame draw with every program it needed (none still building) — and is every program built that
   * must be before the page plays (all of them where a build would block a frame of play: render/renderer-programs.ts)?
   */
  frameWhole = false;

  private readonly hdr: RenderTarget;
  private readonly shockTarget: RenderTarget;
  private readonly afterimage: RenderTarget;
  private readonly bloom: BloomChain;
  private readonly occlusion: OcclusionMap;
  private readonly decals: DecalMap;
  /** Every model's parts and every material (P7b), on TEX_UNIT.models: the soldiers' guns, weapons on the floor. */
  private readonly models: ModelAtlas;
  /** Rain, splashes and snow (weather round): instanced, after the lit particles. */
  private readonly weather: WeatherPass;
  /** Portals' windows (the portal gun): each one's view rendered first, then laid on the floor (render/portal-views.ts). */
  private readonly portals: PortalViews;
  /** Where heat melted the snow (the fix round: render/melt.ts). */
  private readonly melt: MeltMap;
  /** Grass that grows on the grass tiles (render/grass.ts). */
  private readonly grass: GrassPass;
  /** Toxic clouds as thin lit volumes (the gas round: render/gas.ts). */
  private readonly gas: GasPass;
  /** Darkness as volumes of black over the clouds that swallow light (light and shadow: render/dark.ts). */
  private readonly dark: DarkPass;
  /** Columns of light as volumes: a shaft from the sky and its footprint (light and shadow: render/column.ts). */
  private readonly column: ColumnPass;
  /** Frost on the ground and the foot of the walls (the freeze grenade: render/frost.ts). */
  private readonly frost: FrostPass;
  /** What is hot this frame, for the thermal view (thermal goggles: render/heat.ts). */
  private readonly heat: HeatMap;
  /** A body drawn in passes hands its surface on through it (the soldier: render/body-scratch.ts). */
  private readonly bodyScratch: BodyScratch;
  /** The pixel box of the body being drawn in passes (reused). */
  private readonly bodyBox: PixelBox = { x: 0, y: 0, w: 0, h: 0 };
  /** FXC's backend: the part each pixel's ray meets, cast once for the scene's parts (render/scene-trace.ts). */
  private readonly sceneTrace: SceneTrace;
  private level: LevelTextures | null = null;
  width = 1;
  height = 1;
  /** Adaptive resolution factor (0.5..1), lowered by the client when frames run long. */
  renderScale = 1;
  /** Bloom levels drawn (graphics quality; 1..BLOOM_LEVELS): fewer, a tighter glow. */
  bloomLevels = BLOOM_LEVELS;
  /** The bloom's bright pass this frame (PostParams.bloomThreshold: 1, lower under night vision). */
  private bloomThreshold = 1;
  /** What each level of the bloom's chain adds to the one above it this frame (reused). */
  private readonly bloomWeights: number[] = [];
  /** Per-pass GPU timings (debug; off by default and free when off): `__scrim.ext.perf`. */
  readonly timer: GpuTimer;
  /** Debug (perf experiments): entity shaders not to draw. */
  skipEntities: ReadonlySet<string> | null = null;
  /** Debug (perf experiments): a variant of the scene program drawn instead (see sceneVariant). */
  private sceneOverride: Program | null = null;
  private readonly sceneVariants: SceneVariants;
  /** The scene programs this frame draws with, one per part (render: the weather's variants, or the debug override). */
  private readonly scenePrograms: Program[] = [];
  /** The air pass's program this frame, where the scene is drawn in parts (render/scene-trace.ts); else null. */
  private sceneAir: Program | null = null;
  /** The entities drawn in one blend pass (reused every frame). */
  private readonly entityList: EntityDraw[] = [];
  /** Entities skipped last frame because their quad misses the view (debug). */
  culledEntities = 0;
  /** Debug (perf proof): false draws every entity quad, as before the culling. */
  cullEntities = true;
  /** Every byte of GPU memory allocated through the context (the boot report: render/gpu-memory.ts). */
  readonly gpuMemory: GpuMemory;
  /**
   * The GPU and driver, read once as the context is made: reading them asks the GPU process, and a question waits for
   * everything queued before it (a program being compiled, on some drivers).
   */
  private readonly info: { renderer: string; vendor: string; parallelCompile: boolean };

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    this.cssSize = new ElementSize(canvas);
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is not available in this browser.");
    this.gpuMemory = globalThis.SCRIM_DEBUG_API !== false ? trackGpuMemory(gl) : new GpuMemory();
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("This GPU/browser lacks EXT_color_buffer_float (floating point render targets).");
    }
    gl.getExtension("OES_texture_float_linear");
    this.parallel = gl.getExtension("KHR_parallel_shader_compile");
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    this.info = {
      renderer: String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ""),
      vendor: String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? ""),
      parallelCompile: this.parallel !== null,
    };
    this.gl = gl;
    this.timer = new GpuTimer(gl);
    this.errors = new GlErrorLog(gl, (e) => console.error(`[render] GL error ${e.error} at ${e.where} on ${this.info.renderer}`));
    this.passErrors = new PassErrors(this.errors, options.glDebug === true);
    setGlDebug(gl, options.glDebug === true);

    const ubo = gl.createBuffer();
    if (!ubo) throw new Error("Could not create uniform buffer");
    this.ubo = ubo;
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.uboData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);

    this.emptyVao = gl.createVertexArray()!;
    this.quadBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quadVao = this.createQuadVao();
    this.glowStream = createParticleStream(gl, () => this.bindQuadCorners());
    this.litStream = createParticleStream(gl, () => this.bindQuadCorners());

    // The program set by the compiler that builds it (render/backend.ts): small programs for FXC, whole ones elsewhere.
    const probe = options.probe === false ? null : new ProgramProbe(gl, this.errors, this.quadVao, ubo);
    this.probe = probe;
    this.programs = new RendererPrograms(
      {
        gl,
        parallel: this.parallel,
        backend: this.info.renderer,
        fxc: options.fxc ?? compilesWithFxc(this.info.renderer),
        bindWorldSamplers: (p) => this.bindWorldSamplers(p),
        probe: probe ? (p) => probe.draw(p.handle, p.label) : null,
      },
      options,
    );
    // Hooks register their own programs here.
    const registry: ProgramRegistry = this.programs;
    this.occlusion = new OcclusionMap(gl, registry);
    this.decals = new DecalMap(gl, registry);
    this.weather = new WeatherPass(gl, registry);
    this.portals = new PortalViews(gl, registry);
    this.melt = new MeltMap(gl, registry);
    this.grass = new GrassPass(gl, registry);
    this.gas = new GasPass(gl, registry);
    this.dark = new DarkPass(gl, registry);
    this.column = new ColumnPass(gl, registry);
    this.frost = new FrostPass(gl, registry);
    this.heat = new HeatMap(gl, registry);
    this.models = new ModelAtlas(gl, MODELS.all, MATERIALS.all);
    this.bodyScratch = new BodyScratch(gl);
    this.sceneVariants = new SceneVariants(gl, (p) => this.bindWorldSamplers(p));
    this.sceneTrace = new SceneTrace(gl);
    this.programs.start();

    this.hdr = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
    // The rings' offset (rg) and the heat haze's (ba): the composite applies them apart (glsl/post.ts).
    this.shockTarget = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    this.afterimage = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    this.bloom = new BloomChain(gl);
    this.resize();
  }

  /**
   * Match the drawing buffer to the canvas' CSS size (capped for performance).
   * `measure`: read the size again now (after a viewport change the observers
   * have not reported yet, e.g. from the shot harness).
   */
  resize(measure = false): void {
    if (measure) this.cssSize.invalidate();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cssW = this.cssSize.width;
    const cssH = this.cssSize.height;
    let w = Math.round(cssW * dpr);
    let h = Math.round(cssH * dpr);
    const scale = Math.min(1, Math.sqrt(MAX_RENDER_PIXELS / (w * h))) * this.renderScale;
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.gpuMemory.setDrawingBuffer(w, h);
    this.hdr.resize(w, h);
    this.afterimage.resize(w, h);
    this.shockTarget.resize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.bloom.resize(w, h);
  }

  /** Bind the map's textures and size its decal map (which wipes it, and the melt map). */
  setLevel(level: LevelTextures): void {
    this.level = level;
    this.decals.resize(level.w, level.h);
    this.melt.resize(level.w, level.h);
  }

  /**
   * The level a match is drawn on, the renderer's to keep from one match to the next: the last one's textures when
   * they serve, else new ones (render/level-textures.ts `levelFor`). What was left on the ground goes either way.
   */
  useLevel(tiles: TileSource, options?: LevelOptions): LevelTextures {
    const level = levelFor(this.gl, this.level, tiles, options);
    this.setLevel(level);
    return level;
  }

  /** True once the page plays: the first whole frame is drawn (markBooted) — and, where everything is built up front, every program is built. */
  get ready(): boolean {
    return this.programs.ready;
  }

  /**
   * Advance the program builds (once a frame, before render). Non-blocking with KHR_parallel_shader_compile. Throws a
   * ProgramFailedError (render/program-builds.ts) when a program the game cannot draw without failed to build or to
   * draw, and a ContextLostError (render/gl-errors.ts) once the context is lost.
   */
  pump(): void {
    // A lost context answers nothing from now on: the game stops on the loss itself (client/game.ts haltOn), not on
    // whatever fails next. (Asked of the context's own state: no round trip.)
    if (this.gl.isContextLost()) throw new ContextLostError();
    this.programs.pump();
  }

  /** The programs that failed to build or to draw (the boot report's): the required ones stopped the game, the others' features are skipped. */
  programFailures(): BuildFailure[] {
    return this.programs.failures();
  }

  /**
   * The effects that are off because their (optional) programs failed, in the player's words: what the page's notice
   * names (ui/skipped-notice.ts; render/renderer-programs.ts `skippedEffects`).
   */
  skippedEffects(): string[] {
    return this.programs.skippedEffects();
  }

  /** Programs that have drawn once as they were built (render/program-probe.ts); 0 with the probe off. */
  get probed(): number {
    return this.probe?.drawn ?? 0;
  }

  /**
   * The GL errors raised so far (the boot report's; the tools fail on any): reads what any call raised since the last
   * read — a round trip to the GPU process, so for the report and the tools, never per frame — and returns the log.
   * `?gldebug=1` names the pass that raised each. (On a lost context there is nothing more to read: what was logged
   * before it stands.)
   */
  glErrors(): readonly GlErrorEntry[] {
    try {
      this.errors.check(this.passErrors.enabled ? "outside the frame's passes" : "a frame (?gldebug=1 names the pass)");
    } catch (err) {
      if (!(err instanceof ContextLostError)) throw err;
    }
    return this.errors.list();
  }

  /**
   * The first whole frame is drawn: the page plays. Every program not built yet is pre-warmed in the background from
   * now on, so each is ready before it is first needed.
   */
  markBooted(): void {
    this.programs.markBooted();
  }

  /** How far the builds have come (the loading screen): built / asked for so far, of all; `pending`: the ones the page waits for before its next screen. */
  buildProgress(): { ready: number; wanted: number; total: number; building: string; pending: number } {
    return { ...this.programs.progress(), pending: this.programs.pending };
  }

  /** A match is about to play: where builds block, whatever was left for the menu's time is wanted now (render/renderer-programs.ts `requireAll`). */
  requireAll(): void {
    this.programs.requireAll();
  }

  /**
   * What the world about to be drawn can show (render/shader-features.ts; null: everything): where FXC compiles, a
   * page's first world is drawn with programs built without the rest, and a later one that shows more with the whole
   * programs (render/renderer-programs.ts `setFeatures`). Every other backend draws with whole programs always.
   */
  setFeatures(has: ReadonlySet<string> | null): void {
    this.programs.setFeatures(has);
  }

  /**
   * The world shows a feature after all (its content did not say so: client/shader-needs.ts): the programs that hold
   * it are built now — in the background where FXC compiles (what they draw waits, whole, as for any program still
   * building) — and it is said in the console: a match's features are its content's to declare.
   */
  needFeature(id: string): void {
    if (this.programs.addFeature(id)) console.warn(`[render] the match shows shader feature ${id}, which its content did not declare: the programs that hold it are built now`);
  }

  /** The features the programs are built for (null: every one — whole programs). */
  get features(): ReadonlySet<string> | null {
    return this.programs.featureSet;
  }

  /** The programs being built now, and since when (performance.now() ms): the boot overlay's "compiling …". */
  compiling(): { label: string; since: number }[] {
    return this.programs.compiling();
  }

  /** No program is waiting to be built or building. */
  get buildsIdle(): boolean {
    return this.programs.idle;
  }

  /** Weather-free copies of the programs (render/weather-free.ts; debug: `enabled`, `count`). */
  get weatherFree(): WeatherFreePrograms {
    return this.programs.weatherFree;
  }

  /** The GPU and driver (WEBGL_debug_renderer_info's unmasked strings where the browser gives them), for the boot report. */
  glInfo(): { renderer: string; vendor: string; parallelCompile: boolean } {
    return this.info;
  }

  /** Every registered program's sources (the shader bench, `?shaderbench=1`: client/boot/shader-bench.ts), whether it is required, and its name for the player. */
  programSpecs(): { label: string; vs: string; fs: string; required: boolean; effect: string }[] {
    return this.programs.specs();
  }

  /** Every program's build so far, for the boot report (client/boot/timeline.ts). */
  programTimings(): ProgramTiming[] {
    return this.programs.timings();
  }

  render(view: FrameView): void {
    const level = this.level;
    const decals = this.decals;
    this.frameWhole = false;
    if (!level) return;
    // (A model added since the last frame — a scenario's own — is in the atlas before anything draws it.)
    this.models.sync(MODELS.all, MATERIALS.all);
    const programs = this.programs;
    const misses = programs.misses;
    // Nothing is drawn until the frame's core programs (the post chain, the hooks' passes) and a scene are built.
    const core = programs.coreReady();
    // The weather (or a light crossing smoke) shows only once every program it needs this frame is built: until
    // then it waits, whole (the weather-free programs draw the frame).
    const weather = weatherOnScene(view.weather) || lightsCrossSmoke(view.lights);
    this.weatherShows = weather && programs.weatherReady(view, this.weather.programsFor(view.weather));
    // What is stamped on the ground (an ice sheet, standing water: render/melt.ts) lies in the weather's layers: its
    // programs draw it, under any sky.
    if (view.melt?.frostAny === true) this.needFeature("STAMPS");
    if (!weather && view.melt?.frostAny === true) this.weatherShows = programs.weatherReady(view, this.weather.programsFor(view.weather));
    // Every part of the scene (glsl/scene-parts.ts), or the debug override alone.
    const scenes = this.scenePrograms;
    scenes.length = 0;
    if (this.sceneOverride) scenes.push(this.sceneOverride);
    else for (const pair of programs.scenes) {
      const p = programs.weatherFree.pick(pair, this.weatherShows);
      if (p) scenes.push(p);
    }
    // (The air over the scene's parts, where it is drawn in parts: with the weather's code when they all are.)
    const fullParts = programs.scenes.every((pair) => programs.weatherFree.picksFull(pair, this.weatherShows));
    this.sceneAir = !this.sceneOverride && programs.sceneAir ? programs.weatherFree.pick(programs.sceneAir, fullParts) : null;
    const scene = scenes.length === (this.sceneOverride ? 1 : programs.scenes.length) && (this.sceneOverride !== null || programs.sceneAir === null || this.sceneAir !== null);
    // (The composite is required. The shock pass and the bloom are optional: null when they failed, and skipped.)
    const shock = programs.shock.program;
    const composite = programs.composite.program;
    if (!core || !scene || !composite) {
      // Ask for what the frame shows, so it builds meanwhile.
      const halfH = view.camera.viewHeight / 2;
      programs.discover(view, halfH * (this.width / Math.max(1, this.height)), halfH, this.weatherShows);
      if ((view.windows?.length ?? 0) > 0) this.portals.program();
      return;
    }
    const { gl } = this;
    this.resize();
    level.sync(gl);
    packFrame(view, this.uboData, { width: this.width, height: this.height, mapW: level.w, mapH: level.h });
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboData);

    gl.bindVertexArray(this.emptyVao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const timer = this.timer;
    timer.beginFrame();

    // 1–2. Hooks: occlusion rows (M1/M6) and decal stamps (M3).
    this.pass("occlusion");
    this.occlusion.update(view, level);
    this.pass("decals");
    if (view.clearDecals) decals.clear();
    decals.stamp(view.decals, level);
    // Heat on the snow (the fix round): this frame's melt, wiped with the decals after a restart.
    this.melt.update(view.melt, view.clearDecals);
    this.bindWorldTextures(level, decals);

    // 3–6. The world, with the weather-free copies of its programs while the weather does not show and no
    // light crosses smoke (render/weather-free.ts; this.weatherShows, above).
    // The particle batches, once a frame: the windows' views and the frame's world all draw from them.
    uploadParticles(gl, view.lit, this.litStream);
    uploadParticles(gl, view.glow, this.glowStream);
    // Portals' windows (the portal gun): each one's view first, into its own target — then the frame's own block
    // and rows again — and each laid on the floor once the frame's scene is drawn (render/portal-views.ts). They wait,
    // whole, until their program is built.
    const asked = view.windows ?? NO_WINDOWS;
    const windows = asked.length > 0 && !this.portals.program() ? NO_WINDOWS : asked;
    if (windows.some((w) => w.view)) {
      this.pass("portals");
      let live = 0;
      for (const w of windows) if (w.view) this.drawSubView(w.view, this.portals.target(live++), level);
      this.uploadFrame(view, level, this.width, this.height);
      gl.bindVertexArray(this.emptyVao);
      this.occlusion.update(view, level);
      this.bindWorldTextures(level, decals);
    }
    // The grass's field and the light at its foot (render/grass.ts), before the world pass binds its target.
    if (view.grass) {
      this.pass("grass");
      this.grass.prepare(view, this.width, this.height);
      gl.bindVertexArray(this.emptyVao);
    }
    this.drawWorld(view, this.hdr, windows.length > 0 ? () => this.portals.composite(windows, this.quadVao) : null, true);

    if (view.post.captureAfterimage) {
      this.pass("afterimage");
      this.captureAfterimage();
    }

    // 7. Shock distortion + bloom (night vision lowers the bright pass: lights bloom hard through the tube).
    this.bloomThreshold = view.post.bloomThreshold ?? 1;
    this.pass("shock");
    gl.bindVertexArray(this.emptyVao);
    if (shock) {
      this.shockTarget.bind();
      shock.use();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.pass("bloom");
    // A frame held behind a menu (PostParams.hold) goes through the chain whole, out of focus (render/bloom.ts
    // `heldChain`); only without both of the chain's programs is it shown as it is.
    const canBlur = programs.bloomDown.program !== null && programs.bloomUp.program !== null;
    const hold = canBlur ? Math.min(1, Math.max(0, view.post.hold ?? 0)) : 0;
    // (No levels — the settings' bloom is off —: the chain is not drawn, and the composite adds none of it.)
    const bloomOn = this.bloomLevels > 0 || hold > 0;
    const chain = heldChain(hold, this.bloomLevels, this.bloomThreshold, this.bloomWeights);
    if (bloomOn) this.bloom.draw(this.hdr, programs.bloomDown.program, programs.bloomUp.program, chain.levels, chain.threshold, chain.weights);

    // 8. Composite to screen — with the thermal view, its heat first (render/heat.ts; it waits, whole, until built).
    this.pass("composite");
    const p = view.post;
    const thermal = (p.thermal ?? 0) > 0.001 && this.heat.draw(view.heat ?? NO_HEAT, this.width, this.height) ? p.thermal! : 0;
    gl.bindVertexArray(this.emptyVao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    this.bindTex(TEX_UNIT.scene, this.hdr.texture);
    this.bindTex(TEX_UNIT.bloom, this.bloom.texture);
    this.bindTex(TEX_UNIT.shock, this.shockTarget.texture);
    this.bindTex(TEX_UNIT.afterimage, this.afterimage.texture);
    this.bindTex(TEX_UNIT.heat, this.heat.texture);
    composite
      .use()
      .f4("uPost", p.exposure, this.bloomLevels > 0 ? p.bloom : 0, p.chromatic, p.grain)
      .f4("uPost2", p.vignette, p.fade, p.lowHp, p.damage)
      .f4("uPost3", p.flash[0], p.flash[1], p.flash[2], p.flash[3])
      .f4("uPost4", p.whiteout, p.afterimage, p.damageDir, p.scope)
      .f4("uPost5", p.scopeRadius, p.scopeX, p.scopeY, p.scopeBlur ?? 0)
      .f4("uPost6", p.scopeFromX ?? 0.5, p.scopeFromY ?? 0.5, p.scopeLane ?? 0, p.scopeShape ?? 0)
      .f4("uPost7", p.nv ?? 0, p.mask ?? 0, p.burn ?? 0, p.gas ?? 0)
      .f4("uPost8", p.bleed ?? 0, p.nvFlare ?? 0, p.nvGain ?? 1, p.darkGlare ?? 0)
      .f4("uPost9", p.feed ?? 0, p.feedStatic ?? 0, p.feedGain ?? 0, p.feedCut ?? 0)
      .f4("uPost10", thermal, thermal > 0 ? (p.thermalFlare ?? 0) : 0, hold, chain.share)
      .f2("uRes", this.width, this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    timer.endFrame();
    this.passErrors.end();
    // Whole: nothing it needed was still building (an entity or a feature waiting for its program leaves it out) —
    // and, where everything is built before the page plays (E3), nothing at all is.
    this.frameWhole = programs.misses === misses && programs.loaded;
  }

  /** Upload the frame block for `view`, drawn at width × height pixels. */
  private uploadFrame(view: FrameView, level: LevelTextures, width: number, height: number): void {
    const { gl } = this;
    packFrame(view, this.uboData, { width, height, mapW: level.w, mapH: level.h });
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboData);
  }

  /** A window's view (the portal gun): its own frame block and occlusion rows, then the world into its target (no weather pass). */
  private drawSubView(view: FrameView, target: RenderTarget, level: LevelTextures): void {
    const { gl } = this;
    this.uploadFrame(view, level, target.width, target.height);
    gl.bindVertexArray(this.emptyVao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    this.occlusion.update(view, level);
    this.bindWorldTextures(level, this.decals);
    this.drawWorld(view, target, null, false);
  }

  /**
   * Scene (writes depth), then `afterScene` (the portals' windows on its floor), entities, the particles under the
   * overhead layer (lit, then additive entities and glows), the overhead layer — palm crowns, awnings, the roof
   * layer, lanterns under roofs: over whatever flies under them, as over the soldiers (overhead round) — and the
   * particles above it, the entities aloft (a drone in the air: over all of it), then the weather (`weather`: the
   * frame's own, not a window's) — into `target`. The particle batches are uploaded once a frame, before (`render`).
   * The particles are depth-tested against the bodies drawn before them; smoke, dust, gas and fire at the top of their
   * ball, so they veil whoever stands in them (glsl/particle-volume.ts).
   */
  private drawWorld(view: FrameView, target: RenderTarget, afterScene: (() => void) | null, weather: boolean): void {
    const { gl, timer } = this;
    const main = target === this.hdr;
    if (main) this.pass("scene");
    gl.bindVertexArray(this.emptyVao);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    const trace = this.scenePrograms.length > 1 ? this.programs.sceneTrace?.program : null;
    // (FXC's backend: the trace, each part into the view's lit target, the air over them — render/scene-trace.ts.)
    if (trace && this.sceneAir) this.sceneTrace.draw(target, trace, this.scenePrograms, this.sceneAir);
    else {
      // The whole scene in one program (every backend but FXC's; or perf-debug's variant): it writes its depth.
      target.bind();
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      for (const p of this.scenePrograms) {
        p.use();
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    // Everything else is depth-tested and blended: premultiplied (alpha) or added (glow).
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    const alpha = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const add = () => gl.blendFunc(gl.ONE, gl.ONE);
    const lit = this.programs.weatherFree.pick(this.programs.litParticles, this.weatherShows);
    const glow = this.programs.weatherFree.pick(this.programs.glowParticles, this.weatherShows);
    // (Either still building: those particles wait, whole — drawParticles skips a null program.)
    const litLow = Math.min(view.lit.low ?? view.lit.count, view.lit.count);
    const glowLow = Math.min(view.glow.low ?? view.glow.count, view.glow.count);
    // A window's view is timed as the "portals" pass as a whole: only the frame's own passes begin their queries.
    const pass = (name: GpuPass): void => {
      if (main) this.pass(name);
    };
    alpha();
    if (afterScene) {
      pass("windows");
      afterScene();
    }
    const aspect = target.width / Math.max(1, target.height);
    // Grass on the grass tiles, under the bodies standing in it (the frame's own view only).
    if (main && view.grass) {
      pass("grass");
      this.grass.draw(view, this.height);
    }
    pass("entities");
    // Frost on the ground under the bodies standing on it (the freeze grenade).
    this.frost.draw(view.frosts);
    if (main) this.culledEntities = 0;
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.alpha, aspect, target, main, view.hide);
    pass("lit");
    // Toxic clouds over the bodies in them (hazed where the gas is over them), under the particles.
    this.gas.draw(view.gases);
    drawParticles(gl, this.litStream, lit, 0, litLow);
    add();
    pass("glow");
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.additive, aspect, target, main, view.hide);
    drawParticles(gl, this.glowStream, glow, 0, glowLow);
    // Darkness over whatever stands, burns or glows in it (light and shadow: render/dark.ts), under the overhead layer.
    this.dark.draw(view.smokes);
    // Columns of light over that: the one light a darkness does not swallow (render/column.ts).
    this.column.draw(view.columns);
    alpha();
    pass("overhead");
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.overhead, aspect, target, main, view.hide);
    // (A detailed timing gave each entity its own query: what flies above is the pass's own again.)
    if (timer.detailed) pass("overhead");
    drawParticles(gl, this.litStream, lit, litLow, view.lit.count - litLow);
    add();
    drawParticles(gl, this.glowStream, glow, glowLow, view.glow.count - glowLow);
    alpha();
    // What flies over all of it (a drone in the air: EntityDraw.aloft), at its own height: no wall, roof, canopy or
    // particle under it covers it.
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.aloft, aspect, target, main, view.hide);
    alpha();
    // The precipitation waits, whole, with the rest of the weather (render: weatherShows) while its programs build.
    if (weather && (this.weatherShows || !weatherOnScene(view.weather))) {
      this.pass("weather");
      this.weather.draw(view.weather, view.camera.viewHeight * aspect, view.camera.viewHeight, this.quadVao);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  /** Debug (perf experiments): draw the scene with this fragment shader instead, or null for the real one again (render/scene-variants.ts). */
  sceneVariant(fs: string | null): void {
    this.sceneOverride = fs === null ? null : this.sceneVariants.get(fs);
  }

  /**
   * A pass begins: its GPU timing (render/gpu-timer.ts) — and, under `?gldebug=1`, the GL errors of the pass before it
   * are read and logged under its name (render/gl-errors.ts).
   */
  private pass(name: GpuPass): void {
    this.passErrors.begin(name);
    this.timer.begin(name);
  }

  private bindTex(unit: number, tex: WebGLTexture): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  private bindWorldTextures(level: LevelTextures, decals: DecalMap): void {
    this.bindTex(TEX_UNIT.tiles, level.tiles);
    this.bindTex(TEX_UNIT.wallDist, level.wallDist);
    this.bindTex(TEX_UNIT.occlusion, this.occlusion.texture);
    this.bindTex(TEX_UNIT.decals, decals.texture);
    this.bindTex(TEX_UNIT.faceSlots, decals.faces.lookup);
    this.bindTex(TEX_UNIT.faceAtlas, decals.faces.atlas.texture);
    this.bindTex(TEX_UNIT.models, this.models.texture);
    this.bindTex(TEX_UNIT.melt, this.melt.texture);
  }

  /** A program's world samplers (unused sampler uniforms are simply absent). */
  private bindWorldSamplers(p: Program): void {
    p.use()
      .i("uTiles", TEX_UNIT.tiles)
      .i("uWallDist", TEX_UNIT.wallDist)
      .i("uOcclusion", TEX_UNIT.occlusion)
      .i("uDecals", TEX_UNIT.decals)
      .i("uFaceSlots", TEX_UNIT.faceSlots)
      .i("uFaceAtlas", TEX_UNIT.faceAtlas)
      .i("uModels", TEX_UNIT.models)
      .i("uMeltMap", TEX_UNIT.melt)
      .i("uBodyScratch", TEX_UNIT.bodyScratch);
  }

  /** Freeze the current HDR image as the flashbang afterimage. */
  private captureAfterimage(): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdr.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.afterimage.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** The entities of one group on screen, in order; `hide`: an entity left out (FrameView.hide). */
  private drawEntities(entities: readonly EntityDraw[], cam: CameraView, group: EntityGroup, aspect: number, target: RenderTarget, main = true, hide?: number): void {
    const { gl } = this;
    const halfH = this.cullEntities ? cam.viewHeight / 2 : Infinity;
    const halfW = halfH * aspect;
    const list = visibleEntities(entities, group, cam, halfW, halfH, this.entityList);
    if (main) {
      let kind = 0;
      for (let i = 0; i < entities.length; i++) if (entityGroupOf(entities[i]!) === group) kind++;
      this.culledEntities += kind - list.length;
    }
    if (list.length === 0) return;
    gl.bindVertexArray(this.quadVao);
    const detail = main && this.timer.detailed && this.timer.enabled;
    const skip = this.skipEntities;
    const aloft = group === ENTITY_GROUP.aloft;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      const pair = this.programs.entityPrograms.get(e.shader);
      if (!pair || skip?.has(e.shader) || (hide !== undefined && e.entityId === hide)) continue;
      // Its look still building (a first grenade before the pre-warm reached it): it waits, whole.
      const prog = this.programs.weatherFree.pick(pair, this.weatherShows);
      const passes = this.programs.entityPrePasses.get(e.shader);
      // Its passes are asked for with its own program, so they all build at once.
      if (passes) for (const pass of passes) pass.get();
      if (!prog) continue;
      if (passes && !drawPrePasses(gl, this.bodyScratch, e, passes, cam, aspect, target, this.bodyBox)) continue;
      if (detail) this.timer.begin(GROUP_PASS[group], `${GROUP_TAG[group]}:${e.shader}`);
      prog.use();
      prog.f4("uEnt", e.x, e.y, e.z, e.rot).f2("uHalf", e.hw, e.hh).f4v("uP[0]", e.params);
      prog.f2("uVisual", (e.visualScale ?? 1) - 1, (e.opacity ?? 1) - 1);
      if (e.extra) prog.f4v("uExtra[0]", e.extra);
      if (passes) prog.f2("uScratchOrigin", this.bodyBox.x, this.bodyBox.y);
      // (Only the aloft group mixes the two blendings: a light's halo is added there too.)
      if (aloft) gl.blendFunc(gl.ONE, e.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(!e.additive && e.depth === true);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(false);
  }

  private bindQuadCorners(): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private createQuadVao(): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    this.bindQuadCorners();
    gl.bindVertexArray(null);
    return vao;
  }
}
