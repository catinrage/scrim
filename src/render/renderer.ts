/**
 * WebGL2 renderer (adapted from Sonic Sense). Kept: the parallel shader build
 * queue, adaptive resolution (renderScale), the HDR target, entity and
 * particle plumbing, six-level bloom, the shock pass and the composite.
 * Dropped: sound fields and memory. Added: lights in the frame block, the
 * occlusion-row and decal hooks, lit particles and the flashbang afterimage.
 *
 * Per frame: occlusion rows → decal stamps → scene → entities (alpha) →
 * lit particles → entities (additive) + glow particles → the overhead layer
 * (canopies and roofs, over the particles under them) and the particles above
 * it → weather (rain, splashes, snow) → afterimage capture → shock → bloom →
 * composite.
 */
import { Program, RenderTarget, type GL } from "./gl";
import type { CameraView, EntityDraw, FrameView, ParticleBatch } from "./frame";
import { packFrame, UBO_FLOATS } from "./frame-uniforms";
import { TEX_UNIT } from "./glsl/common";
import { FULLSCREEN_VS, SCENE_CLEAR_FS, SCENE_FS } from "./glsl/scene";
import { BLOOM_DOWN_FS, BLOOM_UP_FS, COMPOSITE_FS, SHOCK_FS } from "./glsl/post";
import { LIT_PARTICLE_FS, LIT_PARTICLE_VS, PARTICLE_FS, PARTICLE_VS } from "./glsl/particles";
import { ENTITY_SHADERS, ENTITY_VS, type EntityShaderId } from "./glsl/entities";
import type { LevelTextures } from "./level-textures";
import { OcclusionMap } from "./occlusion";
import { DecalMap } from "./decals";
import { WeatherPass, weatherOnScene } from "./weather";
import { clearLabel, lightsCrossSmoke, WeatherFreePrograms, withoutWeather } from "./weather-free";
import { GpuTimer, type GpuPass } from "./gpu-timer";
import { ModelAtlas, packAtlas } from "./model-atlas";
import { MATERIALS, MODELS } from "../client/looks/models";
import { ENTITY_GROUP, entityGroup as entityGroupOf, visibleEntities, type EntityGroup } from "./entity-list";
import { ElementSize } from "../core/element-size";
import { PortalViews } from "./portal-views";
import { MeltMap } from "./melt";
import { trackGpuMemory, type GpuMemory } from "./gpu-memory";
import type { ProgramTiming } from "../client/boot/timeline";

export type { CameraView, EntityDraw, FrameView, ParticleBatch, PostParams } from "./frame";

const BLOOM_LEVELS = 6;
/** No portal windows this frame. */
const NO_WINDOWS: readonly import("./frame").WindowView[] = [];
/** Each entity group's GPU pass, and its tag in a detailed timing (render/gpu-timer.ts). */
const GROUP_PASS = ["entities", "glow", "overhead"] as const;
const GROUP_TAG = ["ent", "add", "top"] as const;
/** Internal resolution cap: the scene shader is heavy, so never shade more than ~1080p. */
const MAX_RENDER_PIXELS = 1920 * 1080;
const PARTICLE_FLOATS = 12;

/**
 * Lets render hooks (occlusion rows, decals, future passes) queue their own
 * programs on the shared parallel build, without editing this file.
 */
export interface ProgramRegistry {
  /** Queue a program; `assign` receives it at once, and it is finalized before the first frame. */
  request(label: string, vs: string, fs: string, assign: (p: Program) => void): void;
}

interface ProgramSpec {
  label: string;
  vs: string;
  fs: string;
  assign: (p: Program) => void;
}

/** A dynamic instance buffer + VAO for one particle batch. */
interface ParticleStream {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  capacity: number;
}

export class Renderer implements ProgramRegistry {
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

  private scene!: Program;
  /**
   * Weather-free copies of the scene, the entities and the particles, built with the rest and drawn
   * whenever the weather does not show (render/weather-free.ts); `enabled` false always draws the full
   * programs (perf proof).
   */
  readonly weatherFree = new WeatherFreePrograms();
  /** Does the weather show this frame (render/weather.ts weatherOnScene)? */
  private weatherShows = false;
  private bloomDown!: Program;
  private bloomUp!: Program;
  private composite!: Program;
  private shock!: Program;
  private glowParticles!: Program;
  private litParticles!: Program;
  private readonly entityPrograms = new Map<EntityShaderId, Program>();
  /** Programs not yet handed to the driver (only used without parallel compilation). */
  private readonly programQueue: ProgramSpec[] = [];
  private readonly builtPrograms: Program[] = [];
  private readonly parallel: KHR_parallel_shader_compile | null;
  private programsReady = false;

  private readonly hdr: RenderTarget;
  private readonly shockTarget: RenderTarget;
  private readonly afterimage: RenderTarget;
  private bloom: RenderTarget[] = [];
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
  private level: LevelTextures | null = null;
  width = 1;
  height = 1;
  /** Adaptive resolution factor (0.5..1), lowered by the client when frames run long. */
  renderScale = 1;
  /** Bloom levels drawn (graphics quality; 1..BLOOM_LEVELS): fewer, a tighter glow. */
  bloomLevels = BLOOM_LEVELS;
  /** The bloom's bright pass this frame (PostParams.bloomThreshold: 1, lower under night vision). */
  private bloomThreshold = 1;
  /** Per-pass GPU timings (debug; off by default and free when off): `__echo.ext.perf`. */
  readonly timer: GpuTimer;
  /** Debug (perf experiments): entity shaders not to draw. */
  skipEntities: ReadonlySet<string> | null = null;
  /** Debug (perf experiments): a variant of the scene program drawn instead (see sceneVariant). */
  private sceneOverride: Program | null = null;
  private readonly sceneVariants = new Map<string, Program>();
  /** The entities drawn in one blend pass (reused every frame). */
  private readonly entityList: EntityDraw[] = [];
  /** Entities skipped last frame because their quad misses the view (debug). */
  culledEntities = 0;
  /** Debug (perf proof): false draws every entity quad, as before the culling. */
  cullEntities = true;
  /** Every byte of GPU memory allocated through the context (the boot report: render/gpu-memory.ts). */
  readonly gpuMemory: GpuMemory;

  constructor(canvas: HTMLCanvasElement) {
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
    this.gpuMemory = trackGpuMemory(gl);
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("This GPU/browser lacks EXT_color_buffer_float (floating point render targets).");
    }
    gl.getExtension("OES_texture_float_linear");
    this.parallel = gl.getExtension("KHR_parallel_shader_compile");
    this.gl = gl;
    this.timer = new GpuTimer(gl);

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
    this.glowStream = this.createParticleStream();
    this.litStream = this.createParticleStream();

    const q = this.programQueue;
    q.push({ label: "scene", vs: FULLSCREEN_VS, fs: SCENE_FS, assign: (p) => (this.scene = p) });
    this.queueWeatherFree("scene", FULLSCREEN_VS, SCENE_CLEAR_FS);
    q.push({ label: "bloomDown", vs: FULLSCREEN_VS, fs: BLOOM_DOWN_FS, assign: (p) => (this.bloomDown = p) });
    q.push({ label: "bloomUp", vs: FULLSCREEN_VS, fs: BLOOM_UP_FS, assign: (p) => (this.bloomUp = p) });
    q.push({ label: "composite", vs: FULLSCREEN_VS, fs: COMPOSITE_FS, assign: (p) => (this.composite = p) });
    q.push({ label: "shock", vs: FULLSCREEN_VS, fs: SHOCK_FS, assign: (p) => (this.shock = p) });
    q.push({ label: "glowParticles", vs: PARTICLE_VS, fs: PARTICLE_FS, assign: (p) => (this.glowParticles = p) });
    this.queueWeatherFree("glowParticles", withoutWeather(PARTICLE_VS), withoutWeather(PARTICLE_FS));
    q.push({ label: "litParticles", vs: LIT_PARTICLE_VS, fs: LIT_PARTICLE_FS, assign: (p) => (this.litParticles = p) });
    this.queueWeatherFree("litParticles", withoutWeather(LIT_PARTICLE_VS), withoutWeather(LIT_PARTICLE_FS));
    for (const [id, fs] of Object.entries(ENTITY_SHADERS)) {
      q.push({ label: `entity:${id}`, vs: ENTITY_VS, fs, assign: (p) => this.entityPrograms.set(id as EntityShaderId, p) });
      this.queueWeatherFree(`entity:${id}`, ENTITY_VS, withoutWeather(fs));
    }
    // Hooks queue their own programs here.
    this.occlusion = new OcclusionMap(gl, this);
    this.decals = new DecalMap(gl, this);
    this.weather = new WeatherPass(gl, this);
    this.portals = new PortalViews(gl, this);
    this.melt = new MeltMap(gl, this);
    this.models = new ModelAtlas(gl, packAtlas(MODELS.all, MATERIALS.all));
    // With parallel compilation the driver builds everything in the background at once.
    if (this.parallel) while (q.length > 0) this.buildNextProgram();

    this.hdr = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
    // The rings' offset (rg) and the heat haze's (ba): the composite applies them apart (glsl/post.ts).
    this.shockTarget = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    this.afterimage = new RenderTarget(gl, 1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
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
    const { gl } = this;
    this.hdr.resize(w, h);
    this.afterimage.resize(w, h);
    this.shockTarget.resize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    for (const t of this.bloom) t.dispose();
    this.bloom = [];
    let bw = w;
    let bh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloom.push(new RenderTarget(gl, bw, bh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT));
    }
  }

  request(label: string, vs: string, fs: string, assign: (p: Program) => void): void {
    if (this.programsReady) throw new Error(`[${label}] programs must be requested before the renderer is ready`);
    this.programQueue.push({ label, vs, fs, assign });
  }

  /** Bind the map's textures and size its decal map. */
  setLevel(level: LevelTextures): void {
    this.level = level;
    this.decals.resize(level.w, level.h);
    this.melt.resize(level.w, level.h);
  }

  /**
   * True once every shader program is built. Non-blocking while the driver
   * compiles in the background; throws if a program failed to compile.
   */
  get ready(): boolean {
    if (this.programsReady) return true;
    if (this.programQueue.length > 0) {
      // No parallel compilation: build one program per frame so the page never locks up.
      this.buildNextProgram().finalize();
      return false;
    }
    const all = this.builtPrograms;
    // Every program asked each time (not up to the first still building): each one's completion time is its own.
    let complete = 0;
    for (const p of all) if (p.isComplete(this.parallel)) complete++;
    if (complete < all.length) return false;
    for (const p of all) p.finalize();
    this.bindSamplers();
    this.programsReady = true;
    return true;
  }

  /** How far shader building has come, for a loading screen. */
  get buildStatus(): { done: number; total: number; building: string } {
    const total = this.builtPrograms.length + this.programQueue.length;
    if (this.programsReady) return { done: total, total, building: "" };
    let done = 0;
    let building = this.programQueue[0]?.label ?? "";
    for (const p of this.builtPrograms) {
      if (p.isComplete(this.parallel)) done++;
      else if (!building) building = p.label;
    }
    return { done, total, building };
  }

  /** The GPU and driver (WEBGL_debug_renderer_info's unmasked strings where the browser gives them), for the boot report. */
  glInfo(): { renderer: string; vendor: string; parallelCompile: boolean } {
    const { gl } = this;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    const vendor = String(gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? "");
    return { renderer, vendor, parallelCompile: this.parallel !== null };
  }

  /** Every program's build so far, for the boot report (client/boot/timeline.ts). */
  programTimings(): ProgramTiming[] {
    // Non-blocking: a program the driver has finished since the last look gets its completion time now.
    for (const p of this.builtPrograms) p.isComplete(this.parallel);
    const out: ProgramTiming[] = this.builtPrograms.map((p) => ({ label: p.label, ...p.timing, firstFrame: true }));
    for (const spec of this.programQueue) out.push({ label: spec.label, submittedAt: -1, submitMs: 0, completedAt: -1, readyAt: -1, finalizeMs: 0, firstFrame: true });
    return out;
  }

  private buildNextProgram(): Program {
    const spec = this.programQueue.shift()!;
    const program = new Program(this.gl, spec.vs, spec.fs, spec.label);
    spec.assign(program);
    this.builtPrograms.push(program);
    return program;
  }

  render(view: FrameView): void {
    const level = this.level;
    const decals = this.decals;
    if (!level || !this.ready) return;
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
    timer.begin("occlusion");
    this.occlusion.update(view, level);
    timer.begin("decals");
    if (view.clearDecals) decals.clear();
    decals.stamp(view.decals, level);
    // Heat on the snow (the fix round): this frame's melt, wiped with the decals after a restart.
    this.melt.update(view.melt, view.clearDecals);
    this.bindWorldTextures(level, decals);

    // 3–6. The world, with the weather-free copies of its programs while the weather does not show and no
    // light crosses smoke (render/weather-free.ts).
    this.weatherShows = weatherOnScene(view.weather) || lightsCrossSmoke(view.lights);
    // The particle batches, once a frame: the windows' views and the frame's world all draw from them.
    this.uploadParticles(view.lit, this.litStream);
    this.uploadParticles(view.glow, this.glowStream);
    // Portals' windows (the portal gun): each one's view first, into its own target — then the frame's own block
    // and rows again — and each laid on the floor once the frame's scene is drawn (render/portal-views.ts).
    const windows = view.windows ?? NO_WINDOWS;
    if (windows.some((w) => w.view)) {
      timer.begin("portals");
      let live = 0;
      for (const w of windows) if (w.view) this.drawSubView(w.view, this.portals.target(live++), level);
      this.uploadFrame(view, level, this.width, this.height);
      gl.bindVertexArray(this.emptyVao);
      this.occlusion.update(view, level);
      this.bindWorldTextures(level, decals);
    }
    this.drawWorld(view, this.hdr, windows.length > 0 ? () => this.portals.composite(windows, this.quadVao) : null, true);

    if (view.post.captureAfterimage) {
      timer.begin("afterimage");
      this.captureAfterimage();
    }

    // 7. Shock distortion + bloom (night vision lowers the bright pass: lights bloom hard through the tube).
    this.bloomThreshold = view.post.bloomThreshold ?? 1;
    timer.begin("shock");
    gl.bindVertexArray(this.emptyVao);
    this.shockTarget.bind();
    this.shock.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    timer.begin("bloom");
    this.renderBloom();

    // 8. Composite to screen.
    timer.begin("composite");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    this.bindTex(TEX_UNIT.scene, this.hdr.texture);
    this.bindTex(TEX_UNIT.bloom, this.bloom[0]!.texture);
    this.bindTex(TEX_UNIT.shock, this.shockTarget.texture);
    this.bindTex(TEX_UNIT.afterimage, this.afterimage.texture);
    const p = view.post;
    this.composite
      .use()
      .f4("uPost", p.exposure, p.bloom, p.chromatic, p.grain)
      .f4("uPost2", p.vignette, p.fade, p.lowHp, p.damage)
      .f4("uPost3", p.flash[0], p.flash[1], p.flash[2], p.flash[3])
      .f4("uPost4", p.whiteout, p.afterimage, p.damageDir, p.scope)
      .f4("uPost5", p.scopeRadius, p.scopeX, p.scopeY, p.scopeBlur ?? 0)
      .f4("uPost6", p.scopeFromX ?? 0.5, p.scopeFromY ?? 0.5, p.scopeLane ?? 0, 0)
      .f4("uPost7", p.nv ?? 0, p.mask ?? 0, p.burn ?? 0, p.gas ?? 0)
      .f4("uPost8", p.bleed ?? 0, p.nvFlare ?? 0, p.nvGain ?? 1, 0)
      .f4("uPost9", p.feed ?? 0, p.feedStatic ?? 0, p.feedGain ?? 0, p.feedCut ?? 0)
      .f2("uRes", this.width, this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    timer.endFrame();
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
   * particles above it, then the weather (`weather`: the frame's own, not a window's) — into `target`. The particle
   * batches are uploaded once a frame, before (`render`).
   */
  private drawWorld(view: FrameView, target: RenderTarget, afterScene: (() => void) | null, weather: boolean): void {
    const { gl, timer } = this;
    const main = target === this.hdr;
    if (main) timer.begin("scene");
    target.bind();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(this.emptyVao);
    (this.sceneOverride ?? this.weatherFree.pick(this.scene, this.weatherShows)).use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Everything else is depth-tested and blended: premultiplied (alpha) or added (glow).
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    const alpha = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const add = () => gl.blendFunc(gl.ONE, gl.ONE);
    const lit = this.weatherFree.pick(this.litParticles, this.weatherShows);
    const glow = this.weatherFree.pick(this.glowParticles, this.weatherShows);
    const litLow = Math.min(view.lit.low ?? view.lit.count, view.lit.count);
    const glowLow = Math.min(view.glow.low ?? view.glow.count, view.glow.count);
    // A window's view is timed as the "portals" pass as a whole: only the frame's own passes begin their queries.
    const pass = (name: GpuPass): void => {
      if (main) timer.begin(name);
    };
    alpha();
    if (afterScene) {
      pass("windows");
      afterScene();
    }
    const aspect = target.width / Math.max(1, target.height);
    pass("entities");
    if (main) this.culledEntities = 0;
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.alpha, aspect, main, view.hide);
    pass("lit");
    this.drawParticles(this.litStream, lit, 0, litLow);
    add();
    pass("glow");
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.additive, aspect, main, view.hide);
    this.drawParticles(this.glowStream, glow, 0, glowLow);
    alpha();
    pass("overhead");
    this.drawEntities(view.entities, view.camera, ENTITY_GROUP.overhead, aspect, main, view.hide);
    // (A detailed timing gave each entity its own query: what flies above is the pass's own again.)
    if (timer.detailed) pass("overhead");
    this.drawParticles(this.litStream, lit, litLow, view.lit.count - litLow);
    add();
    this.drawParticles(this.glowStream, glow, glowLow, view.glow.count - glowLow);
    alpha();
    if (weather) {
      timer.begin("weather");
      this.weather.draw(view.weather, view.camera.viewHeight * aspect, view.camera.viewHeight, this.quadVao);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  /**
   * Debug (perf experiments): draw the scene with this fragment shader
   * instead (built at once, blocking, and kept for the next switch to the same
   * source), or null for the real one again. Drivers may optimise a new
   * program in the background for seconds: let it run before timing it.
   */
  sceneVariant(fs: string | null): void {
    if (fs === null) {
      this.sceneOverride = null;
      return;
    }
    let p = this.sceneVariants.get(fs);
    if (!p) {
      p = new Program(this.gl, FULLSCREEN_VS, fs, "scene-variant");
      p.finalize();
      this.bindWorldSamplers(p);
      this.sceneVariants.set(fs, p);
    }
    this.sceneOverride = p;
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
      .i("uMeltMap", TEX_UNIT.melt);
  }

  /** Queue the weather-free copy of the program labelled `label` (render/weather-free.ts). */
  private queueWeatherFree(label: string, vs: string, fs: string): void {
    this.programQueue.push({ label: clearLabel(label), vs, fs, assign: (p) => this.weatherFree.set(label, p) });
  }

  private bindSamplers(): void {
    // Every program may read the world.
    for (const p of this.builtPrograms) this.bindWorldSamplers(p);
    this.composite
      .use()
      .i("uScene", TEX_UNIT.scene)
      .i("uBloom", TEX_UNIT.bloom)
      .i("uShock", TEX_UNIT.shock)
      .i("uAfterimage", TEX_UNIT.afterimage);
    this.bloomDown.use().i("uSrc", TEX_UNIT.source);
    this.bloomUp.use().i("uSrc", TEX_UNIT.source);
  }

  /** Freeze the current HDR image as the flashbang afterimage. */
  private captureAfterimage(): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdr.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.afterimage.fbo);
    gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private renderBloom(): void {
    const { gl } = this;
    let src = this.hdr;
    const levels = Math.max(1, Math.min(this.bloom.length, Math.floor(this.bloomLevels)));
    gl.activeTexture(gl.TEXTURE0 + TEX_UNIT.source);
    for (let i = 0; i < levels; i++) {
      const dst = this.bloom[i]!;
      dst.bind();
      gl.bindTexture(gl.TEXTURE_2D, src.texture);
      this.bloomDown
        .use()
        .f2("uTexel", 1 / src.width, 1 / src.height)
        .f("uThreshold", this.bloomThreshold)
        .i("uPrefilter", i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = dst;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = levels - 1; i > 0; i--) {
      const s = this.bloom[i]!;
      const dst = this.bloom[i - 1]!;
      dst.bind();
      gl.bindTexture(gl.TEXTURE_2D, s.texture);
      this.bloomUp
        .use()
        .f2("uTexel", 0.5 / s.width, 0.5 / s.height)
        .f("uWeight", 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }

  /** The entities of one group on screen, in order; `hide`: an entity left out (FrameView.hide). */
  private drawEntities(entities: readonly EntityDraw[], cam: CameraView, group: EntityGroup, aspect: number, main = true, hide?: number): void {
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
    const additive = group === ENTITY_GROUP.additive;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      const full = this.entityPrograms.get(e.shader);
      if (!full || skip?.has(e.shader) || (hide !== undefined && e.entityId === hide)) continue;
      const prog = this.weatherFree.pick(full, this.weatherShows);
      if (detail) this.timer.begin(GROUP_PASS[group], `${GROUP_TAG[group]}:${e.shader}`);
      prog.use();
      prog.f4("uEnt", e.x, e.y, e.z, e.rot).f2("uHalf", e.hw, e.hh).f4v("uP[0]", e.params);
      if (e.extra) prog.f4v("uExtra[0]", e.extra);
      gl.depthMask(!additive && e.depth === true);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(false);
  }

  /** Copy a particle batch into its stream's buffer (once a frame: both of its draws read it). */
  private uploadParticles(batch: ParticleBatch, stream: ParticleStream): void {
    if (batch.count === 0) return;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer);
    const floats = batch.count * PARTICLE_FLOATS;
    if (floats > stream.capacity) {
      stream.capacity = Math.max(floats, stream.capacity * 2);
      gl.bufferData(gl.ARRAY_BUFFER, stream.capacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data, 0, floats);
  }

  /** Draw `count` particles of the uploaded batch from `first` on (its instances read from there). */
  private drawParticles(stream: ParticleStream, program: Program, first: number, count: number): void {
    if (count <= 0) return;
    const { gl } = this;
    gl.bindVertexArray(stream.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, PARTICLE_FLOATS * 4, (first * PARTICLE_FLOATS + i * 4) * 4);
    program.use();
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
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

  private createParticleStream(): ParticleStream {
    const { gl } = this;
    const buffer = gl.createBuffer()!;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    this.bindQuadCorners();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, PARTICLE_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, buffer, capacity: 0 };
  }
}
