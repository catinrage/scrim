/**
 * WebGL2 renderer (adapted from Sonic Sense). Kept: the parallel shader build
 * queue, adaptive resolution (renderScale), the HDR target, entity and
 * particle plumbing, six-level bloom, the shock pass and the composite.
 * Dropped: sound fields and memory. Added: lights in the frame block, the
 * occlusion-row and decal hooks, lit particles and the flashbang afterimage.
 *
 * Per frame: occlusion rows → decal stamps → scene → frost on the ground (render/frost.ts) → entities (alpha) →
 * toxic clouds (render/gas.ts) → lit particles → entities (additive) + glow particles → darkness (render/dark.ts) →
 * the overhead layer (canopies and roofs, over the particles under them) and the particles above it → entities aloft
 * (a drone in the air, over all of it) → weather (rain, splashes, snow) → afterimage capture → shock → bloom →
 * (the thermal view's heat) → composite.
 */
import { type GL, type Program, type RenderTarget, resetGlState } from "./gl";
import type { FrameView } from "./frame";
import { packFrame, UBO_FLOATS } from "./frame-uniforms";
import { TEX_UNIT } from "./glsl/common";
import { levelFor, type LevelOptions, type LevelTextures, type TileSource } from "./level-textures";
import type { DecalMap } from "./decals";
import { weatherOnScene } from "./weather";
import { lightsCrossSmoke, type WeatherFreePrograms } from "./weather-free";
import type { RendererOptions } from "./renderer-programs";
import type { BuildFailure } from "./program-builds";
import type { GpuPass, GpuTimer } from "./gpu-timer";
import { activeMaterials, activeModels, modelAtlasVersion } from "../client/looks/models";
import { attachModelAtlasTarget } from "../client/looks/custom-models";
import type { AtlasData } from "./model-atlas";
import { ENTITY_GROUP } from "./entity-list";
import { ElementSize } from "../core/element-size";
import { GpuMemory, trackGpuMemory } from "./gpu-memory";
import type { PixelBox } from "./body-scratch";
import { ContextLostError, type GlErrorEntry } from "./gl-errors";
import { BLOOM_LEVELS, heldChain } from "./bloom";
import { drawParticles, uploadParticles } from "./particle-streams";
import { bucketVisibleEntities, createEntityBuckets, drawEntityBucket, type EntityDrawEnv } from "./renderer-entities";
import { playBoxScissor } from "../client/view-box";
import { createRendererGpu, type RendererGpu } from "./renderer-gpu";
import type { ProgramTiming } from "../client/boot/timeline";

export type { CameraView, EntityDraw, FrameView, ParticleBatch, PostParams } from "./frame";
export type { ProgramRegistry, RendererOptions } from "./renderer-programs";

/** Nothing hot this frame. */
const NO_HEAT: readonly import("./frame").HeatStamp[] = [];
/** No portal windows this frame. */
const NO_WINDOWS: readonly import("./frame").WindowView[] = [];
/** Internal resolution cap: the scene shader is heavy, so never shade more than ~1080p. */
const MAX_RENDER_PIXELS = 1920 * 1080;

/** Callbacks wired when the page enables recoverable `webglcontextlost` / `webglcontextrestored` handling. */
export interface ContextRecoveryHooks {
  /** Fired once when the context enters lost state (pauses rendering cleanly instead of throwing). */
  onLost(): void;
  /** Fired once after `restore()` rebuilds GL state and the first restored frame draws whole. */
  onRestored(): void;
}

export class Renderer {
  readonly gl: GL;
  private readonly canvas: HTMLCanvasElement;
  private readonly options: RendererOptions;
  /** The canvas' CSS size, measured only after it changes (no forced layout per frame). */
  private readonly cssSize: ElementSize;
  private readonly uboData = new Float32Array(UBO_FLOATS);
  /** All WebGL2 objects, passes, targets and programs (rebuilt wholesale on `restore()`). */
  private gpu: RendererGpu;
  /** Does the weather show this frame (render/weather.ts weatherOnScene) — and are its programs all built? */
  private weatherShows = false;
  /**
   * Did the last frame draw with every program it needed (none still building) — and is every program built that
   * must be before the page plays (all of them where a build would block a frame of play: render/renderer-programs.ts)?
   */
  frameWhole = false;
  /** The pixel box of the body being drawn in passes (reused). */
  private readonly bodyBox: PixelBox = { x: 0, y: 0, w: 0, h: 0 };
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
  /** Debug (perf experiments): entity shaders not to draw. */
  skipEntities: ReadonlySet<string> | null = null;
  /** Debug (perf experiments): a variant of the scene program drawn instead (see sceneVariant). */
  private sceneOverride: Program | null = null;
  /** The scene programs this frame draws with, one per part (render: the weather's variants, or the debug override). */
  private readonly scenePrograms: Program[] = [];
  /** The air pass's program this frame, where the scene is drawn in parts (render/scene-trace.ts); else null. */
  private sceneAir: Program | null = null;
  /** Pre-allocated per-group entity buckets (main pass and portal sub-views reuse these without allocating). */
  private readonly entityBuckets = createEntityBuckets();
  /** Entities skipped last frame because their quad misses the view (debug). */
  culledEntities = 0;
  /** Debug (perf proof): false draws every entity quad, as before the culling. */
  cullEntities = true;
  /** Every byte of GPU memory allocated through the context (the boot report: render/gpu-memory.ts). */
  readonly gpuMemory: GpuMemory;
  /** Context-loss recovery state (disabled until `enableContextRecovery` is called so non-recoverable callers keep throwing). */
  private recovery: ContextRecoveryHooks | null = null;
  private contextLostFlag = false;
  private restoringFlag = false;
  /** Remembered flags so `restore()` preserves `requireAll()`, `setFeatures()` and `markBooted()` across a driver reset. */
  private requiredAll = false;
  private featuresSet = false;
  private bootedOnce = false;
  /** Reusable environment struct handed to `drawEntityBucket` (zero allocations per frame). */
  private readonly entityEnv: EntityDrawEnv;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    this.options = options;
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
    this.gl = gl;
    this.gpu = createRendererGpu(gl, options, this.uboData.byteLength, (p) => this.bindWorldSamplers(p));
    attachModelAtlasTarget(this);
    this.entityEnv = {
      gl,
      quadVao: this.gpu.quadVao,
      programs: this.gpu.programs,
      bodyScratch: this.gpu.bodyScratch,
      bodyBox: this.bodyBox,
      timer: this.gpu.timer,
      weatherShows: false,
      skipEntities: null,
    };
    this.resize();
  }

  /** Per-pass GPU timings (debug; off by default and free when off): `__scrim.ext.perf`. */
  get timer(): GpuTimer {
    return this.gpu.timer;
  }

  /** True while the WebGL context is currently lost and rendering is paused awaiting `restore()`. */
  get contextLost(): boolean {
    return this.contextLostFlag;
  }

  /** True after `restore()` rebuilt GL state until the first restored frame finishes drawing whole. */
  get restoring(): boolean {
    return this.restoringFlag;
  }

  /** Enable recoverable `webglcontextlost` / `webglcontextrestored` handling (null disables it). */
  enableContextRecovery(hooks: ContextRecoveryHooks | null): void {
    this.recovery = hooks;
  }

  /**
   * Pause rendering cleanly on a lost WebGL context instead of throwing `ContextLostError` (idempotent).
   * Calls `recovery.onLost()` once per loss so the page can show a transient notice and start a fallback timer.
   */
  enterContextLost(): void {
    if (this.contextLostFlag) return;
    this.contextLostFlag = true;
    this.restoringFlag = false;
    this.frameWhole = false;
    resetGlState(this.gl);
    this.recovery?.onLost();
  }

  /**
   * Rebuild every WebGL resource, render target, pass, level texture and shader program after `webglcontextrestored`.
   * Preserves the active `LevelTextures` instance, shader feature selection and weather-free toggle so live matches
   * and network connections continue seamlessly once shaders finish rebuilding.
   */
  restore(): void {
    if (this.gl.isContextLost()) throw new ContextLostError();
    const prevFeatures = this.gpu.programs.featureSet;
    const prevWeatherFree = this.gpu.programs.weatherFree.enabled;
    resetGlState(this.gl);
    this.gpu = createRendererGpu(this.gl, this.options, this.uboData.byteLength, (p) => this.bindWorldSamplers(p));
    this.gpu.programs.weatherFree.enabled = prevWeatherFree;
    if (this.featuresSet) this.gpu.programs.setFeatures(prevFeatures);
    if (this.requiredAll) this.gpu.programs.requireAll();
    this.sceneOverride = null;
    this.syncEntityEnv();
    this.width = 0;
    this.height = 0;
    this.resize(true);
    if (this.level) {
      this.level.restore(this.gl);
      this.gpu.decals.resize(this.level.w, this.level.h);
      this.gpu.melt.resize(this.level.w, this.level.h);
    }
    this.contextLostFlag = false;
    this.restoringFlag = true;
    this.frameWhole = false;
  }

  /**
   * Match the drawing buffer to the canvas' CSS size (capped for performance).
   * `measure`: read the size again now (after a viewport change the observers
   * have not reported yet, e.g. from the shot harness).
   */
  resize(measure = false): void {
    if (this.contextLostFlag) return;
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
    this.gpu.hdr.resize(w, h);
    this.gpu.afterimage.resize(w, h);
    this.gpu.shockTarget.resize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.gpu.bloom.resize(w, h);
  }

  /** Bind the map's textures and size its decal map (which wipes it, and the melt map). */
  setLevel(level: LevelTextures): void {
    this.level = level;
    if (this.contextLostFlag) return;
    this.gpu.decals.resize(level.w, level.h);
    this.gpu.melt.resize(level.w, level.h);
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
    return this.gpu.programs.ready;
  }

  /**
   * Advance the program builds (once a frame, before render). Non-blocking with KHR_parallel_shader_compile. Throws a
   * ProgramFailedError (render/program-builds.ts) when a program the game cannot draw without failed to build or to
   * draw, and a ContextLostError (render/gl-errors.ts) once the context is lost (unless context recovery is active).
   */
  pump(): void {
    if (this.contextLostFlag) return;
    // A lost context answers nothing from now on: enter recovery if enabled, otherwise stop cleanly on the loss itself.
    if (this.gl.isContextLost()) {
      if (this.recovery) {
        this.enterContextLost();
        return;
      }
      throw new ContextLostError();
    }
    try {
      this.gpu.programs.pump();
    } catch (err) {
      if (err instanceof ContextLostError && this.recovery) {
        this.enterContextLost();
        return;
      }
      throw err;
    }
  }

  /** The programs that failed to build or to draw (the boot report's): the required ones stopped the game, the others' features are skipped. */
  programFailures(): BuildFailure[] {
    return this.gpu.programs.failures();
  }

  /**
   * The effects that are off because their (optional) programs failed, in the player's words: what the page's notice
   * names (ui/skipped-notice.ts; render/renderer-programs.ts `skippedEffects`).
   */
  skippedEffects(): string[] {
    return this.gpu.programs.skippedEffects();
  }

  /** Programs that have drawn once as they were built (render/program-probe.ts); 0 with the probe off. */
  get probed(): number {
    return this.gpu.probe?.drawn ?? 0;
  }

  /**
   * The GL errors raised so far (the boot report's; the tools fail on any): reads what any call raised since the last
   * read — a round trip to the GPU process, so for the report and the tools, never per frame — and returns the log.
   * `?gldebug=1` names the pass that raised each. (On a lost context there is nothing more to read: what was logged
   * before it stands.)
   */
  glErrors(): readonly GlErrorEntry[] {
    try {
      this.gpu.errors.check(this.gpu.passErrors.enabled ? "outside the frame's passes" : "a frame (?gldebug=1 names the pass)");
    } catch (err) {
      if (!(err instanceof ContextLostError)) throw err;
    }
    return this.gpu.errors.list();
  }

  /**
   * The first whole frame is drawn: the page plays. Every program not built yet is pre-warmed in the background from
   * now on, so each is ready before it is first needed.
   */
  markBooted(): void {
    this.bootedOnce = true;
    this.gpu.programs.markBooted();
  }

  /** How far the builds have come (the loading screen): built / asked for so far, of all; `pending`: the ones the page waits for before its next screen. */
  buildProgress(): { ready: number; wanted: number; total: number; building: string; pending: number } {
    return { ...this.gpu.programs.progress(), pending: this.gpu.programs.pending };
  }

  /** A match is about to play: where builds block, whatever was left for the menu's time is wanted now (render/renderer-programs.ts `requireAll`). */
  requireAll(): void {
    this.requiredAll = true;
    this.gpu.programs.requireAll();
  }

  /**
   * What the world about to be drawn can show (render/shader-features.ts; null: everything): where FXC compiles, a
   * page's first world is drawn with programs built without the rest, and a later one that shows more with the whole
   * programs (render/renderer-programs.ts `setFeatures`). Every other backend draws with whole programs always.
   */
  setFeatures(has: ReadonlySet<string> | null): void {
    this.featuresSet = true;
    this.gpu.programs.setFeatures(has);
  }

  /**
   * The world shows a feature after all (its content did not say so: client/shader-needs.ts): the programs that hold
   * it are built now — in the background where FXC compiles (what they draw waits, whole, as for any program still
   * building) — and it is said in the console: a match's features are its content's to declare.
   */
  needFeature(id: string): void {
    if (this.gpu.programs.addFeature(id)) console.warn(`[render] the match shows shader feature ${id}, which its content did not declare: the programs that hold it are built now`);
  }

  /** The features the programs are built for (null: every one — whole programs). */
  get features(): ReadonlySet<string> | null {
    return this.gpu.programs.featureSet;
  }

  /** The programs being built now, and since when (performance.now() ms): the boot overlay's "compiling …". */
  compiling(): { label: string; since: number }[] {
    return this.gpu.programs.compiling();
  }

  /** No program is waiting to be built or building. */
  get buildsIdle(): boolean {
    return this.gpu.programs.idle;
  }

  /** Weather-free copies of the programs (render/weather-free.ts; debug: `enabled`, `count`). */
  get weatherFree(): WeatherFreePrograms {
    return this.gpu.programs.weatherFree;
  }

  /** The GPU and driver (WEBGL_debug_renderer_info's unmasked strings where the browser gives them), for the boot report. */
  glInfo(): { renderer: string; vendor: string; parallelCompile: boolean } {
    return this.gpu.info;
  }

  /** Every registered program's sources (the shader bench, `?shaderbench=1`: client/boot/shader-bench.ts), whether it is required, and its name for the player. */
  programSpecs(): { label: string; vs: string; fs: string; required: boolean; effect: string }[] {
    return this.gpu.programs.specs();
  }

  /** Every program's build so far, for the boot report (client/boot/timeline.ts). */
  programTimings(): ProgramTiming[] {
    return this.gpu.programs.timings();
  }

  /** Upload a freshly packed custom/base model atlas texture directly (no-op if context is lost). */
  updateModelAtlas(atlasData: AtlasData): void {
    if (this.contextLostFlag || this.gl.isContextLost()) return;
    this.gpu.models.upload(atlasData, activeModels().length, activeMaterials().length, modelAtlasVersion());
  }

  render(view: FrameView): void {
    const level = this.level;
    this.frameWhole = false;
    if (this.contextLostFlag) return;
    if (this.gl.isContextLost()) {
      if (this.recovery) this.enterContextLost();
      return;
    }
    if (!level) return;
    const gpu = this.gpu;
    const decals = gpu.decals;
    // (A model added or custom package swapped since the last frame is in the atlas before anything draws it.)
    gpu.models.sync(activeModels(), activeMaterials(), modelAtlasVersion());
    const programs = gpu.programs;
    const misses = programs.misses;
    // Nothing is drawn until the frame's core programs (the post chain, the hooks' passes) and a scene are built.
    const core = programs.coreReady();
    // The weather (or a light crossing smoke) shows only once every program it needs this frame is built: until
    // then it waits, whole (the weather-free programs draw the frame).
    const weather = weatherOnScene(view.weather) || lightsCrossSmoke(view.lights);
    this.weatherShows = weather && programs.weatherReady(view, gpu.weather.programsFor(view.weather));
    // What is stamped on the ground (an ice sheet, standing water: render/melt.ts) lies in the weather's layers: its
    // programs draw it, under any sky.
    if (view.melt?.frostAny === true) this.needFeature("STAMPS");
    if (!weather && view.melt?.frostAny === true) this.weatherShows = programs.weatherReady(view, gpu.weather.programsFor(view.weather));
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
      if ((view.windows?.length ?? 0) > 0) gpu.portals.program();
      return;
    }
    const { gl } = this;
    this.resize();
    level.sync(gl);
    packFrame(view, this.uboData, { width: this.width, height: this.height, mapW: level.w, mapH: level.h });
    gl.bindBuffer(gl.UNIFORM_BUFFER, gpu.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboData);

    gl.bindVertexArray(gpu.emptyVao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const timer = gpu.timer;
    timer.beginFrame();

    // 1–2. Hooks: occlusion rows (M1/M6) and decal stamps (M3).
    this.pass("occlusion");
    gpu.occlusion.update(view, level);
    this.pass("decals");
    if (view.clearDecals) decals.clear();
    decals.stamp(view.decals, level);
    // Heat on the snow (the fix round): this frame's melt, wiped with the decals after a restart.
    gpu.melt.update(view.melt, view.clearDecals);
    this.bindWorldTextures(level, decals);

    // 3–6. The world, with the weather-free copies of its programs while the weather does not show and no
    // light crosses smoke (render/weather-free.ts; this.weatherShows, above).
    // The particle batches, once a frame: the windows' views and the frame's world all draw from them.
    uploadParticles(gl, view.lit, gpu.litStream);
    uploadParticles(gl, view.glow, gpu.glowStream);
    // Portals' windows (the portal gun): each one's view first, into its own target — then the frame's own block
    // and rows again — and each laid on the floor once the frame's scene is drawn (render/portal-views.ts). They wait,
    // whole, until their program is built.
    const asked = view.windows ?? NO_WINDOWS;
    const windows = asked.length > 0 && !gpu.portals.program() ? NO_WINDOWS : asked;
    if (windows.some((w) => w.view)) {
      this.pass("portals");
      let live = 0;
      for (const w of windows) if (w.view) this.drawSubView(w.view, gpu.portals.target(live++), level);
      this.uploadFrame(view, level, this.width, this.height);
      gl.bindVertexArray(gpu.emptyVao);
      gpu.occlusion.update(view, level);
      this.bindWorldTextures(level, decals);
    }
    // The grass's field and the light at its foot (render/grass.ts), before the world pass binds its target.
    if (view.grass) {
      this.pass("grass");
      gpu.grass.prepare(view, this.width, this.height);
      gl.bindVertexArray(gpu.emptyVao);
    }
    this.drawWorld(view, gpu.hdr, windows.length > 0 ? () => gpu.portals.composite(windows, gpu.quadVao) : null, true);

    if (view.post.captureAfterimage) {
      this.pass("afterimage");
      this.captureAfterimage();
    }

    // 7. Shock distortion + bloom (night vision lowers the bright pass: lights bloom hard through the tube).
    this.bloomThreshold = view.post.bloomThreshold ?? 1;
    this.pass("shock");
    gl.bindVertexArray(gpu.emptyVao);
    if (shock) {
      gpu.shockTarget.bind();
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
    if (bloomOn) gpu.bloom.draw(gpu.hdr, programs.bloomDown.program, programs.bloomUp.program, chain.levels, chain.threshold, chain.weights);

    // 8. Composite to screen — with the thermal view, its heat first (render/heat.ts; it waits, whole, until built).
    this.pass("composite");
    const p = view.post;
    const thermal = (p.thermal ?? 0) > 0.001 && gpu.heat.draw(view.heat ?? NO_HEAT, this.width, this.height) ? p.thermal! : 0;
    gl.bindVertexArray(gpu.emptyVao);
    const customTarget = gpu.customPost.beginComposite(view, this.width, this.height);
    if (customTarget) customTarget.bind();
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
    }
    this.bindTex(TEX_UNIT.scene, gpu.hdr.texture);
    this.bindTex(TEX_UNIT.bloom, gpu.bloom.texture);
    this.bindTex(TEX_UNIT.shock, gpu.shockTarget.texture);
    this.bindTex(TEX_UNIT.afterimage, gpu.afterimage.texture);
    this.bindTex(TEX_UNIT.heat, gpu.heat.texture);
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
      .f4("uZone", p.zone?.x ?? 0, p.zone?.y ?? 0, p.zone?.radius ?? 0, p.zone ? 1 : 0)
      .f4("uPlayBox", p.playBox?.halfU ?? 0.5, p.playBox?.halfV ?? 0.5, p.playBox ? (p.playBox.mode === "fit" ? 2 : 1) : 0, 0)
      .f2("uRes", this.width, this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (customTarget) {
      this.pass("customPost");
      gpu.customPost.finish(view, gpu.emptyVao, gpu.bloom.texture, this.width, this.height);
    }
    timer.endFrame();
    gpu.bodyScratch.endFrame();
    gpu.passErrors.end();
    // Whole: nothing it needed was still building (an entity or a feature waiting for its program leaves it out) —
    // and, where everything is built before the page plays (E3), nothing at all is.
    this.frameWhole = programs.misses === misses && programs.loaded;
    if (this.restoringFlag && this.frameWhole) {
      if (this.bootedOnce) programs.markBooted();
      this.restoringFlag = false;
      this.recovery?.onRestored();
    }
  }

  /** Upload the frame block for `view`, drawn at width × height pixels. */
  private uploadFrame(view: FrameView, level: LevelTextures, width: number, height: number): void {
    const { gl } = this;
    packFrame(view, this.uboData, { width, height, mapW: level.w, mapH: level.h });
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.gpu.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboData);
  }

  /** A window's view (the portal gun): its own frame block and occlusion rows, then the world into its target (no weather pass). */
  private drawSubView(view: FrameView, target: RenderTarget, level: LevelTextures): void {
    const { gl, gpu } = this;
    this.uploadFrame(view, level, target.width, target.height);
    gl.bindVertexArray(gpu.emptyVao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gpu.occlusion.update(view, level);
    this.bindWorldTextures(level, gpu.decals);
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
    const { gl, gpu } = this;
    const timer = gpu.timer;
    const programs = gpu.programs;
    const main = target === gpu.hdr;
    if (main) this.pass("scene");
    gl.bindVertexArray(gpu.emptyVao);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    const trace = this.scenePrograms.length > 1 ? programs.sceneTrace?.program : null;
    // (FXC's backend: the trace, each part into the view's lit target, the air over them — render/scene-trace.ts.)
    if (trace && this.sceneAir) gpu.sceneTrace.draw(target, trace, this.scenePrograms, this.sceneAir);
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
    const lit = programs.weatherFree.pick(programs.litParticles, this.weatherShows);
    const glow = programs.weatherFree.pick(programs.glowParticles, this.weatherShows);
    // (Either still building: those particles wait, whole — drawParticles skips a null program.)
    const litLow = Math.min(view.lit.low ?? view.lit.count, view.lit.count);
    const glowLow = Math.min(view.glow.low ?? view.glow.count, view.glow.count);
    // A window's view is timed as the "portals" pass as a whole: only the frame's own passes begin their queries.
    const pass = (name: GpuPass): void => {
      if (main) this.pass(name);
    };
    const aspect = target.width / Math.max(1, target.height);
    const pb = main ? view.post.playBox : undefined;
    const playScissor = pb ? playBoxScissor(target.width, target.height, pb.halfU, pb.halfV) : null;
    const setPlayScissor = (on: boolean): void => {
      if (!playScissor) return;
      if (on) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(playScissor[0], playScissor[1], playScissor[2], playScissor[3]);
      } else {
        gl.disable(gl.SCISSOR_TEST);
      }
    };
    this.entityEnv.playScissor = playScissor;
    alpha();
    if (afterScene) {
      setPlayScissor(true);
      pass("windows");
      afterScene();
      setPlayScissor(false);
    }
    // Single-pass bucketing across all four entity groups (counts culled entities in the same pass).
    const halfH = this.cullEntities ? view.camera.viewHeight / 2 : Infinity;
    const culled = bucketVisibleEntities(view.entities, view.camera, halfH * aspect, halfH, this.entityBuckets);
    if (main) this.culledEntities = culled;
    this.syncEntityEnv();
    // Grass on the grass tiles, under the bodies standing in it (the frame's own view only).
    if (main && view.grass) {
      pass("grass");
      gpu.grass.draw(view, this.height);
    }
    pass("entities");
    // Frost on the ground under the bodies standing on it (the freeze grenade).
    setPlayScissor(true);
    gpu.frost.draw(view.frosts);
    setPlayScissor(false);
    drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.alpha], ENTITY_GROUP.alpha, view.camera, aspect, target, main, view.hide);
    pass("lit");
    // Toxic clouds over the bodies in them (hazed where the gas is over them), under the particles.
    setPlayScissor(true);
    gpu.gas.draw(view.gases);
    drawParticles(gl, gpu.litStream, lit, 0, litLow);
    setPlayScissor(false);
    add();
    pass("glow");
    drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.additive], ENTITY_GROUP.additive, view.camera, aspect, target, main, view.hide);
    setPlayScissor(true);
    drawParticles(gl, gpu.glowStream, glow, 0, glowLow);
    // Darkness over whatever stands, burns or glows in it (light and shadow: render/dark.ts), under the overhead layer.
    gpu.dark.draw(view.smokes);
    // Columns of light over that: the one light a darkness does not swallow (render/column.ts).
    gpu.column.draw(view.columns);
    setPlayScissor(false);
    alpha();
    pass("overhead");
    drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.overhead], ENTITY_GROUP.overhead, view.camera, aspect, target, main, view.hide);
    // (A detailed timing gave each entity its own query: what flies above is the pass's own again.)
    if (timer.detailed) pass("overhead");
    setPlayScissor(true);
    drawParticles(gl, gpu.litStream, lit, litLow, view.lit.count - litLow);
    add();
    drawParticles(gl, gpu.glowStream, glow, glowLow, view.glow.count - glowLow);
    setPlayScissor(false);
    alpha();
    // What flies over all of it (a drone in the air: EntityDraw.aloft), at its own height: no wall, roof, canopy or
    // particle under it covers it.
    drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.aloft], ENTITY_GROUP.aloft, view.camera, aspect, target, main, view.hide);
    this.entityEnv.playScissor = null;
    gpu.bodyScratch.restoreScissor = null;
    setPlayScissor(false);
    alpha();
    // The precipitation waits, whole, with the rest of the weather (render: weatherShows) while its programs build.
    if (weather && (this.weatherShows || !weatherOnScene(view.weather))) {
      this.pass("weather");
      gpu.weather.draw(view.weather, view.camera.viewHeight * aspect, view.camera.viewHeight, gpu.quadVao);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  /** Debug (perf experiments): draw the scene with this fragment shader instead, or null for the real one again (render/scene-variants.ts). */
  sceneVariant(fs: string | null): void {
    this.sceneOverride = fs === null ? null : this.gpu.sceneVariants.get(fs);
  }

  /** Access the optional Tier 1 / Tier 4 custom post-processing pass (shader registration, watchdog status). */
  get customPost(): RendererGpu["customPost"] {
    return this.gpu.customPost;
  }

  /**
   * A pass begins: its GPU timing (render/gpu-timer.ts) — and, under `?gldebug=1`, the GL errors of the pass before it
   * are read and logged under its name (render/gl-errors.ts).
   */
  private pass(name: GpuPass): void {
    this.gpu.passErrors.begin(name);
    this.gpu.timer.begin(name);
  }

  private bindTex(unit: number, tex: WebGLTexture): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  private bindWorldTextures(level: LevelTextures, decals: DecalMap): void {
    const { gpu } = this;
    this.bindTex(TEX_UNIT.tiles, level.tiles);
    this.bindTex(TEX_UNIT.wallDist, level.wallDist);
    this.bindTex(TEX_UNIT.occlusion, gpu.occlusion.texture);
    this.bindTex(TEX_UNIT.decals, decals.texture);
    this.bindTex(TEX_UNIT.faceSlots, decals.faces.lookup);
    this.bindTex(TEX_UNIT.faceAtlas, decals.faces.atlas.texture);
    this.bindTex(TEX_UNIT.models, gpu.models.texture);
    this.bindTex(TEX_UNIT.melt, gpu.melt.texture);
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
    const { gl, gpu } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, gpu.hdr.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, gpu.afterimage.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private syncEntityEnv(): void {
    const e = this.entityEnv as {
      quadVao: WebGLVertexArrayObject;
      programs: RendererGpu["programs"];
      bodyScratch: RendererGpu["bodyScratch"];
      timer: GpuTimer;
      weatherShows: boolean;
      skipEntities: ReadonlySet<string> | null;
    };
    e.quadVao = this.gpu.quadVao;
    e.programs = this.gpu.programs;
    e.bodyScratch = this.gpu.bodyScratch;
    e.timer = this.gpu.timer;
    e.weatherShows = this.weatherShows;
    e.skipEntities = this.skipEntities;
  }
}
