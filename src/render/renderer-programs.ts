/**
 * The renderer's programs (load performance): every program it and its hooks draw with, registered on the on-demand
 * builds (render/program-builds.ts) — the post chain, the scene, the particles and every entity look, each with its
 * weather-free copy (render/weather-free.ts), and the hooks' own — and what a frame asks of them: are its core
 * programs built, is everything the weather needs built (it waits, whole, until it is), which programs does a frame
 * still being loaded show (so they build meanwhile).
 *
 * Where FXC compiles, the scene and the entity looks are built as the variants the match in play needs
 * (render/shader-features.ts; `setFeatures`): a program's source without the features the match cannot show. A
 * variant is a program like any other — built behind the loading state or pre-warmed with the rest, probed, required
 * or not as its program is — and the ones a match no longer draws with are set aside, kept for the next match that
 * does. Every other backend builds each program whole, once.
 *
 * Which programs the game cannot go on without (defect E2: `ProgramNeed`). **Required** — everything whose absence
 * would hide gameplay information from the player; its failure stops the game on the error screen: the composite,
 * the scene (on FXC's backend its trace, its depth and every part), the occlusion rows (the fog of war and every
 * light's shadow), both particle batches (tracers, blasts, smoke), the gas, and every entity look but the cosmetic
 * ones (glsl/entities.ts COSMETIC_ENTITY_SHADERS): the soldier, the models (weapons, vehicles, mines, deployables,
 * drones), grenades and shells, fire, with their passes. Of a required program and its weather-free copy one is
 * enough (each is the other's alternative). **Optional** — what is cosmetic: the bloom, the shock rings and heat
 * haze, the marks on the ground and on walls, the melted snow, the weather's own programs and every program's
 * weather variant, the frost, the thermal view, a portal's window, roof details, shadows and the legacy looks. The
 * game goes on without one, and says so: a line in the console and the boot report, and a notice on screen that
 * names what is off in the player's words (`skippedEffects`, ui/skipped-notice.ts) — each optional program is
 * registered with those words (`effect`).
 */
import { Program, type GL } from "./gl";
import type { FrameView } from "./frame";
import { TEX_UNIT } from "./glsl/common";
import { FULLSCREEN_VS, SCENE_CLEAR_FS, SCENE_DEPTH_FS, SCENE_FS, SCENE_PART_CLEAR_FS, SCENE_PART_FS, SCENE_PART_NAMES, SCENE_TRACE_FS } from "./glsl/scene";
import { BLOOM_DOWN_FS, BLOOM_UP_FS, COMPOSITE_FS, SHOCK_FS } from "./glsl/post";
import { LIT_PARTICLE_FS, LIT_PARTICLE_VS, PARTICLE_FS, PARTICLE_VS } from "./glsl/particles";
import { ENTITY_VS, type EntityShaderId } from "./glsl/entities";
import { entityOnScreen } from "./entity-list";
import { entityPlan, type PlannedProgram } from "./entity-programs";
import { clearLabel, WeatherFreePrograms, withoutWeather, type WeatherPair } from "./weather-free";
import { ProgramBuilds, type BuildFailure, type ProgramBuild } from "./program-builds";
import { variantOf } from "./shader-features";
import type { ProgramTiming } from "../client/boot/timeline";

/**
 * Lets render hooks (occlusion rows, decals, future passes) register their own
 * programs on the shared builds (render/program-builds.ts), without editing the renderer.
 */
export interface ProgramRegistry {
  /**
   * Register a program. `assign` receives it once it is linked and the world's samplers are bound, before its first
   * draw: bind its own samplers there, nothing else — draw with the returned build's `program` (null until it is
   * ready, and for good when it failed: the pass is skipped) or `get()` (which asks for it). `when`: "boot" (the
   * default) builds it for the first frame whatever that shows (a pass that runs every frame, or keeps state a lost
   * frame would miss: the occlusion rows, the decal and melt maps); "use" only when first asked for (`get()` on the
   * returned build: the feature waits, whole, until it is built) or pre-warmed in the background after the first
   * frame; "demand" only when first asked for, never pre-warmed (a program for what shipped content never draws).
   * `need`: "optional" (the default: cosmetic — if it fails, the game goes on without it) or "required" (its absence
   * would hide gameplay information: the game stops). `effect`: an optional program's name for the player — what
   * the notice says is off when it is skipped ("bloom", "rain": ui/skipped-notice.ts); every optional program has one
   * (tests/skipped-notice.test.ts).
   */
  request(label: string, vs: string, fs: string, assign: (p: Program) => void, when?: ProgramWhen, need?: ProgramNeed, effect?: string): ProgramBuild<Program>;
}

/** When a program is built (ProgramRegistry.request). */
export type ProgramWhen = "boot" | "use" | "demand";

/**
 * What a program's failure means (defect E2): "required" — without it gameplay information would be hidden from the
 * player (or no frame drawn at all): the game stops on the error screen; "optional" — cosmetic: its effect is
 * skipped, with a line in the console and the boot report and a notice on screen.
 */
export type ProgramNeed = "required" | "optional";

/** What the notice says is off when a program's weather variant failed and its weather-free copy draws instead. */
export const WEATHER_EFFECT = "weather on some surfaces";

/** How the renderer builds its programs. */
export interface RendererOptions {
  /**
   * Build every program before the first frame, all handed to the driver at once (the shot harness's `?manual` pages:
   * deterministic stills never wait for a build). Default: by the backend (RendererPrograms `upFront`): with parallel
   * compilation only what the first frame draws, the rest pre-warmed in the background after it; without, every
   * program before the first frame, one at a time.
   */
  readonly eager?: boolean;
  /**
   * The page's first screen is its main menu (docs/plan/milestones/shell.md SH.6): where builds block, only the
   * programs the game cannot draw without are built before it (and what the menu's own frame shows); the optional
   * ones are built behind the menu, a build every few frames, and whatever is left is built before a match plays
   * (`requireAll`: the loading state shows it) — so nothing is built during play, as ever. No effect with parallel
   * compilation (its builds never block a frame), nor on `eager` pages.
   */
  readonly staged?: boolean;
  /**
   * One program at a time, each named before it is handed to the driver (`?boot=serial`: the boot overlay shows which
   * one is building, so a program the driver chokes on is named on screen even if the browser hangs on it, and each
   * program's time is its own).
   */
  readonly serial?: boolean;
  /** Called as a program is picked to build next (the boot overlay refreshes). */
  readonly onPick?: (label: string) => void;
  /** Called as a program fails, after its line in the console (the page's notice of what is off: ui/skipped-notice.ts). */
  readonly onFail?: () => void;
  /**
   * Draw with the programs for FXC's backend (true: the scene in parts, the soldier and a model in passes) or for
   * every other backend's (false: each in one program) whatever the renderer string says (render/backend.ts; debug:
   * `?fxc=1` or `?fxc=0`, the shot harness proves both sets draw the same picture).
   */
  readonly fxc?: boolean;
  /**
   * Draw once with every program as it is built and read the GL errors (render/program-probe.ts, defect E1) — in
   * play only on FXC's backend, where a first draw compiles nothing. On unless false (`?glprobe=0`: the link is
   * trusted, as before; the shot harness's default, whose backend compiles each program for seconds at its first draw).
   */
  readonly probe?: boolean;
  /**
   * Read the GL errors after every pass of every frame and log the pass that raised one (`?gldebug=1`,
   * render/gl-errors.ts). Off by default: each read waits for the GPU process.
   */
  readonly glDebug?: boolean;
}

/** What the programs are built with and on (the renderer's own). */
export interface ProgramEnv {
  readonly gl: GL;
  readonly parallel: KHR_parallel_shader_compile | null;
  /** The GPU and driver (the renderer string): a failed program's error names it. */
  readonly backend: string;
  /** Build the program set for FXC's backend (render/backend.ts compilesWithFxc, or RendererOptions.fxc). */
  readonly fxc: boolean;
  /** Binds the world's samplers on a program just linked (every program may read the world). */
  readonly bindWorldSamplers: (p: Program) => void;
  /**
   * Draws once with a program just set up and reads the GL errors (render/program-probe.ts): throws when the draw
   * raised one. null: no probe (RendererOptions.probe false).
   */
  readonly probe: ((p: Program) => void) | null;
}

/**
 * Programs handed to the driver at once while the first frame (or a feature) waits: a quarter of the CPU's threads,
 * 2..3 (each is a core for FXC on Windows: three keep the load fast without taking the machine).
 */
function maxInFlight(): number {
  const threads = typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0 ? navigator.hardwareConcurrency : 4;
  return Math.max(2, Math.min(3, Math.round(threads / 4)));
}

type Check = { readonly ready: boolean; readonly failed: boolean; get(): Program | null } | undefined;

/** Staged, behind the menu: a build that blocks starts only this long after the first frame (ms: the menu's entrance plays first) … */
const PREWARM_AFTER_MS = 1600;
/** … and then one every this many pumps (the frames between stay smooth). */
const PREWARM_EVERY = 6;

/** Of a failed program's error, what its line in the console shows (the boot report has it all). */
const FAILURE_LINE_CHARS = 240;

export class RendererPrograms implements ProgramRegistry {
  private readonly builds: ProgramBuilds<Program>;
  /** Programs every frame draws with whatever it shows: the post chain and the hooks' "boot" programs. */
  private readonly core: ProgramBuild<Program>[] = [];
  /**
   * Weather-free copies of the scene, the entities and the particles, drawn whenever the weather does not show
   * (render/weather-free.ts); `enabled` false always draws the full programs (perf proof).
   */
  readonly weatherFree = new WeatherFreePrograms();
  readonly bloomDown: ProgramBuild<Program>;
  readonly bloomUp: ProgramBuild<Program>;
  readonly composite: ProgramBuild<Program>;
  readonly shock: ProgramBuild<Program>;
  /**
   * Is this the program set for FXC's backend (render/backend.ts)? There the scene is drawn in parts and the soldier
   * and a model in passes, each program small enough for FXC; every other backend draws each with one program.
   */
  readonly fxc: boolean;
  /**
   * The scene: on FXC's backend one program per part (glsl/scene-parts.ts), each drawing the surfaces of its own part
   * the scene trace gives it (sceneTrace) and discarding the rest; elsewhere the whole scene in one program. (The
   * variants the match in play needs: `setFeatures`.)
   */
  scenes: readonly WeatherPair<Program>[] = [];
  /**
   * FXC's backend (render/scene-trace.ts): each pixel's ray cast once, its part written as its depth for the parts and
   * the scene's depth kept (sceneTrace), then that depth written after the parts (sceneDepth); else null.
   */
  readonly sceneTrace: ProgramBuild<Program> | null;
  readonly sceneDepth: ProgramBuild<Program> | null;
  glowParticles!: WeatherPair<Program>;
  litParticles!: WeatherPair<Program>;
  readonly entityPrograms = new Map<EntityShaderId, WeatherPair<Program>>();
  /**
   * The passes before an entity look's own (glsl/entities.ts ENTITY_PRE_PASSES: the soldier's), in order. They hold no
   * lighting, so no weather: one program each for both of the look's.
   */
  readonly entityPrePasses = new Map<EntityShaderId, ProgramBuild<Program>[]>();
  /**
   * Every program is built before the first frame, behind the loading bar, and none during play (defect E3): asked
   * for (RendererOptions.eager: the shot harness), or because the backend has no KHR_parallel_shader_compile — its
   * compile and link block (ANGLE's Vulkan backend, the desktop app's: the pre-warm used to build a whole program
   * inside a frame of play, one frame after another). There every program also draws once as it is built
   * (render/program-probe.ts), which is where such a driver compiles it for good: its pipelines too are made behind
   * the loading bar (on a cold driver cache that is most of the load: about 0.8 s a program on the owner's machine,
   * 46 s in all; 1.5 s once the driver has them cached). With the extension the rest is pre-warmed in the background
   * after the first frame, off the main thread (FXC's backend needs that: its builds take seconds to minutes).
   */
  private readonly upFront: boolean;
  /** … the on-demand programs too (RendererOptions.eager: the shot harness draws the legacy looks). */
  private readonly eager: boolean;
  /**
   * Up front, but in two stages (RendererOptions.staged: the page opens on its main menu): the required programs
   * before the first frame, the optional ones behind the menu, all of them before a match (`requireAll`).
   */
  private readonly staged: boolean;
  /** Staged: a match is about to play — every program is wanted now, and the page waits for them all. */
  private finishing = false;
  /** Staged: when the builds behind the menu may begin (performance.now() ms: its entrance plays first), and the pumps since. */
  private prewarmFrom = 0;
  private pumps = 0;
  /** The first whole frame is drawn (markBooted). */
  private booted = false;
  private readonly backend: string;
  private readonly bindWorldSamplers: (p: Program) => void;
  private readonly onFail: () => void;
  /** Each program's name for the player (ProgramRegistry.request `effect`; its label when it was given none). */
  private readonly effects = new Map<ProgramBuild<Program>, string>();
  /** The weather-free copies (`pair`): one that failed takes nothing away while its full program draws. */
  private readonly clearCopies = new Set<ProgramBuild<Program>>();
  /**
   * The features the programs are built for (render/shader-features.ts): the rest is compiled out of them. null:
   * every one — whole programs: a renderer nothing was said to, every backend but FXC's always, and a page that has
   * shown more than one kind of match (`setFeatures`).
   */
  private features: ReadonlySet<string> | null = null;
  /** `setFeatures` has been called: the page's first world has said what it shows. */
  private featuresSaid = false;
  /** The scene's and the looks' programs built so far, by label: every variant, the ones in use and the ones set aside. */
  private readonly assembled = new Map<string, ProgramBuild<Program>>();
  private readonly pairs = new Map<string, WeatherPair<Program>>();

  constructor(env: ProgramEnv, options: RendererOptions) {
    const { gl, parallel, fxc } = env;
    this.fxc = fxc;
    this.backend = env.backend;
    this.bindWorldSamplers = env.bindWorldSamplers;
    this.onFail = options.onFail ?? (() => {});
    const eager = options.eager === true;
    this.eager = eager;
    this.upFront = eager || parallel === null;
    this.staged = options.staged === true && parallel === null && !eager;
    const inFlight = options.serial ? 1 : eager ? Number.POSITIVE_INFINITY : maxInFlight();
    this.builds = new ProgramBuilds<Program>(
      {
        start: (spec) => new Program(gl, spec.vs, spec.fs, spec.label),
        isComplete: (p) => p.isComplete(parallel),
        finalize: (p) => p.finalize(),
        ...(env.probe ? { probe: this.probing(env.probe) } : {}),
        discard: (p) => p.dispose(),
      },
      {
        parallel: parallel !== null,
        maxInFlight: inFlight,
        maxPrewarm: Math.max(1, Math.floor(inFlight / 2)),
        finalizePerPump: 4,
        announcePumps: options.serial ? 3 : 0,
        onPick: options.onPick,
        backend: env.backend,
        // A program built in play draws its first draw there only where that compiles nothing more: FXC's backend (the
        // link has compiled everything; and it is the backend whose link may lie). Elsewhere a first draw is where
        // the driver compiles for good (Vulkan's pipelines, Mesa: seconds a program) and would block the frame —
        // which is the point of it behind the menu and the loading state (staged): those builds are not in play.
        probeInPlay: () => fxc || this.behindPlay(),
        onFail: (f) => this.failed(f),
      },
    );
    // Nothing is handed to the driver here: the first builds start with the first pump, once the renderer's render
    // targets and the level's exist (making one asks the GPU process a question, which would wait for every compile
    // queued ahead of it on a driver that compiles on the GPU process's own thread).
    // (The bloom and the shock pass are optional: without them the composite reads their targets as they were made, empty.)
    this.bloomDown = this.request("bloomDown", FULLSCREEN_VS, BLOOM_DOWN_FS, (p) => p.use().i("uSrc", TEX_UNIT.source), "boot", "optional", "bloom");
    this.bloomUp = this.request("bloomUp", FULLSCREEN_VS, BLOOM_UP_FS, (p) => p.use().i("uSrc", TEX_UNIT.source), "boot", "optional", "bloom");
    this.composite = this.request(
      "composite",
      FULLSCREEN_VS,
      COMPOSITE_FS,
      (p) => p.use().i("uScene", TEX_UNIT.scene).i("uBloom", TEX_UNIT.bloom).i("uShock", TEX_UNIT.shock).i("uAfterimage", TEX_UNIT.afterimage).i("uHeat", TEX_UNIT.heat),
      "boot",
      "required",
    );
    this.shock = this.request("shock", FULLSCREEN_VS, SHOCK_FS, () => {}, "boot", "optional", "shock waves and heat haze");
    this.sceneTrace = fxc ? this.request("scene-trace", FULLSCREEN_VS, SCENE_TRACE_FS, () => {}, "boot", "required") : null;
    this.sceneDepth = fxc ? this.request("scene-depth", FULLSCREEN_VS, SCENE_DEPTH_FS, (p) => p.use().i("uSceneDepth", TEX_UNIT.sceneTrace), "boot", "required") : null;
    this.assemble();
  }

  /**
   * The scene's and the entity looks' programs for the match's features: each program's variant (the whole program
   * where it reads no feature the match lacks), made if it is new; the variants no longer drawn with are set aside.
   */
  private assemble(): void {
    const live = new Set<ProgramBuild<Program>>();
    const pair = (p: PlannedProgram, vs: string, clearFs: string): WeatherPair<Program> => {
      const full = variantOf(p.label, vs, p.fs, this.features);
      const clear = variantOf(clearLabel(p.label), vs, clearFs, this.features);
      let made = this.pairs.get(full.label);
      if (!made) {
        made = this.pair(full.label, full.vs, full.fs, clear.vs, clear.fs, p.when, p.required ? "required" : "optional", p.effect, clear.label);
        this.pairs.set(full.label, made);
        this.assembled.set(full.label, made.full as ProgramBuild<Program>).set(clear.label, made.clear as ProgramBuild<Program>);
      }
      live.add(made.full as ProgramBuild<Program>).add(made.clear as ProgramBuild<Program>);
      return made;
    };
    const pass = (p: PlannedProgram): ProgramBuild<Program> => {
      const v = variantOf(p.label, ENTITY_VS, p.fs, this.features);
      let made = this.assembled.get(v.label);
      if (!made) {
        made = this.request(v.label, v.vs, v.fs, () => {}, p.when, p.required ? "required" : "optional", p.effect);
        this.assembled.set(v.label, made);
      }
      live.add(made);
      return made;
    };
    const scene = (label: string, fs: string, clearFs: string): WeatherPair<Program> => pair({ label, fs, when: "use", required: true, effect: undefined }, FULLSCREEN_VS, clearFs);
    this.scenes = this.fxc ? SCENE_PART_NAMES.map((name, k) => scene(`scene-${name}`, SCENE_PART_FS[k]!, SCENE_PART_CLEAR_FS[k]!)) : [scene("scene", SCENE_FS, SCENE_CLEAR_FS)];
    // (Both batches are required: tracers, flashes and blasts; smoke, dust and debris. They read no feature: made once.)
    this.glowParticles ??= this.pair("glowParticles", PARTICLE_VS, PARTICLE_FS, withoutWeather(PARTICLE_VS), withoutWeather(PARTICLE_FS), "use", "required");
    this.litParticles ??= this.pair("litParticles", LIT_PARTICLE_VS, LIT_PARTICLE_FS, withoutWeather(LIT_PARTICLE_VS), withoutWeather(LIT_PARTICLE_FS), "use", "required");
    this.entityPrograms.clear();
    this.entityPrePasses.clear();
    for (const look of entityPlan(this.fxc)) {
      this.entityPrograms.set(look.id, pair(look.own, ENTITY_VS, withoutWeather(look.own.fs)));
      if (look.passes.length > 0) this.entityPrePasses.set(look.id, look.passes.map(pass));
    }
    for (const b of this.assembled.values()) if (b.retired === live.has(b)) this.builds.retire(b, !live.has(b));
    this.weatherFree.counted(new Set([...this.scenes, ...this.entityPrograms.values(), this.glowParticles, this.litParticles]).size);
  }

  /**
   * What the world about to be drawn can show (render/shader-features.ts; client/shader-needs.ts says it; null:
   * everything). Where FXC compiles, the page's **first** world is drawn with the variants built without the rest —
   * asked for here, so they are built with its other programs, behind its loading state: a page opened on a match
   * builds only what that match needs. A later world that shows nothing more keeps them; one that shows more gets
   * the whole programs, and so does every world after it: a page that plays several kinds of match builds its
   * programs once more, not once for each (a rebuild is seconds of FXC behind the loading state). The main menu's
   * backdrop asks for everything, so the match the menu starts never waits for a variant of its own.
   * Every other backend builds each program whole, once, whatever is said here.
   */
  setFeatures(has: ReadonlySet<string> | null): void {
    if (!this.fxc) return;
    const now = this.features;
    const first = !this.featuresSaid;
    this.featuresSaid = true;
    if (first) this.apply(has === null ? null : new Set(has));
    else if (now !== null && (has === null || [...has].some((f) => !now.has(f)))) this.apply(null);
  }

  /**
   * The world in play shows feature `id` after all (its content did not say so): the programs that hold it are built
   * with it from now on — and until they are, what they draw waits, whole, as for any program still building.
   * False: they already hold it.
   */
  addFeature(id: string): boolean {
    if (!this.fxc || this.features === null || this.features.has(id)) return false;
    this.apply(new Set([...this.features, id]));
    return true;
  }

  private apply(features: ReadonlySet<string> | null): void {
    this.features = features;
    this.assemble();
    this.want();
  }

  /** The features the programs are built for (null: every one). */
  get featureSet(): ReadonlySet<string> | null {
    return this.features;
  }

  /**
   * The hooks have registered theirs: ask for what is built before the first frame — up front, every program that
   * would be pre-warmed (eager: the on-demand ones too; else those stay unbuilt until something draws one, which
   * nothing shipped does); else the core, the clear-weather scene and particles and the soldiers (the player is one),
   * and the frame itself asks for the rest it shows (its props, the weather's programs if it starts in weather).
   */
  start(): void {
    this.want();
  }

  /**
   * Ask for what must be built now, as the programs stand (at the start, and again when a match's features changed
   * them): see `start` — and, once the page plays, a staged page behind its menu pre-warms the rest, one about to
   * play a match waits for all of it, and a backend that builds in the background pre-warms it.
   */
  private want(): void {
    if (this.staged) {
      // The menu is the first screen: the required programs now; its own frame asks for what else it shows.
      if (this.finishing) this.builds.wantAll(false);
      else this.builds.wantRequired();
      if (this.booted) this.builds.prewarmAll();
      return;
    }
    if (this.upFront) {
      this.builds.wantAll(this.eager);
      return;
    }
    if (this.booted) {
      this.builds.prewarmAll();
      return;
    }
    for (const b of this.core) this.builds.want(b);
    for (const pair of [...this.scenes, this.litParticles, this.glowParticles, this.entityPrograms.get("soldier"), this.entityPrograms.get("soldier-shadow")]) {
      pair?.clear.get();
    }
    for (const pass of this.entityPrePasses.get("soldier") ?? []) pass.get();
  }

  request(label: string, vs: string, fs: string, assign: (p: Program) => void, when: ProgramWhen = "boot", need: ProgramNeed = "optional", effect = label): ProgramBuild<Program> {
    const build = this.builds.add(
      { label, vs, fs },
      (p) => {
        this.bindWorldSamplers(p);
        assign(p);
      },
      when !== "demand",
      need === "required",
    );
    this.effects.set(build, effect);
    if (when === "boot") this.core.push(build);
    if (this.booted && (!this.upFront || this.staged)) this.builds.prewarmAll();
    return build;
  }

  /**
   * A program and its weather-free copy (render/weather-free.ts), each built on demand ("use", or "demand": never
   * pre-warmed). Each is the other's alternative (weather-free.ts `pick`): a required pair stops the game only when
   * both failed.
   */
  private pair(label: string, vs: string, fs: string, clearVs: string, clearFs: string, when: "use" | "demand" = "use", need: ProgramNeed = "optional", effect = label, clearAs = clearLabel(label)): WeatherPair<Program> {
    const full = this.request(label, vs, fs, () => {}, when, need, effect);
    const clear = this.request(clearAs, clearVs, clearFs, () => {}, when, need, effect);
    full.alternative = clear;
    clear.alternative = full;
    this.clearCopies.add(clear);
    return { full, clear };
  }

  /** The probe, timed: a program is ready once it has drawn (its first draw may be where the driver compiles it for good). */
  private probing(probe: (p: Program) => void): (p: Program) => void {
    return (p) => {
      const t0 = performance.now();
      try {
        probe(p);
      } finally {
        const t1 = performance.now();
        p.timing.probeMs = t1 - t0;
        p.timing.readyAt = t1;
      }
    };
  }

  /** A build failed: one line in the console (the error screen has the fatal ones; the boot report lists them all, in full). */
  private failed(f: BuildFailure): void {
    const what = f.fatal ? "the game cannot draw without it" : f.required ? "its alternative draws instead" : "optional: its feature is skipped";
    const why = f.error.replace(/\s*\n\s*/g, " ").slice(0, FAILURE_LINE_CHARS);
    console.error(`[render] shader program "${f.label}" failed on ${this.backend || "this graphics backend"} (${what}): ${why}`);
    this.onFail();
  }

  /** The programs that failed to build or to draw, in registration order (the boot report's). */
  failures(): BuildFailure[] {
    return this.builds.failures();
  }

  /**
   * What is off for the player, in the player's words, in registration order and each once: the list the notice on
   * screen is built from (ui/skipped-notice.ts). A failed program whose alternative draws instead takes away less
   * than itself: a weather-free copy nothing (its full program draws the same picture), a full program its weather
   * (WEATHER_EFFECT). The programs that stopped the game are not here: the error screen has those.
   */
  skippedEffects(): string[] {
    const off = new Set<string>();
    for (const b of this.builds.all()) {
      // (A variant set aside is no program of the match in play: what it could not draw is not off.)
      if (!b.failed || b.retired) continue;
      const other = b.alternative;
      if (other && !other.failed) {
        if (!this.clearCopies.has(b)) off.add(WEATHER_EFFECT);
        continue;
      }
      if (!b.required) off.add(this.effects.get(b) ?? b.label);
    }
    return [...off];
  }

  /** True once the first whole frame is drawn — and, up front, every program is built. */
  get ready(): boolean {
    return this.booted && this.loaded;
  }

  /**
   * Is every program that must be built before the page shows its next screen built? Up front: all of them — staged,
   * before the menu: the ones wanted now (the required ones, and what its frame shows), the rest pre-warming behind
   * it; else nothing waits.
   */
  get loaded(): boolean {
    if (!this.upFront) return true;
    return this.staged && !this.finishing ? this.builds.waiting === 0 : this.builds.idle;
  }

  /**
   * A match is about to play: where builds block and the optional programs were left for the menu's time (staged),
   * every one not built yet is wanted now, and the page waits for them (`loaded`) — nothing is built during play.
   * Nothing to do otherwise.
   */
  requireAll(): void {
    if (!this.staged || this.finishing) return;
    this.finishing = true;
    this.builds.wantAll(false);
  }

  /** Programs the page waits for before its next screen shows: wanted now and not built (up front: every one not built). */
  get pending(): number {
    if (this.upFront && !(this.staged && !this.finishing)) {
      const p = this.builds.progress();
      return p.wanted - p.ready;
    }
    return this.builds.waiting;
  }

  get idle(): boolean {
    return this.builds.idle;
  }

  /** Asks for a program not built yet, ever: a frame that adds none was drawn whole. */
  get misses(): number {
    return this.builds.misses;
  }

  pump(): void {
    this.builds.pump(this.background());
  }

  /** Staged, and some program that is built ahead of play is not built yet: the page is behind its menu or its loading state, not in play. */
  private behindPlay(): boolean {
    return this.staged && this.builds.all().some((b) => b.prewarm && !b.retired && b.state !== "ready" && b.state !== "failed");
  }

  /**
   * May a build that is only pre-warming start this pump? Always, but staged behind the menu, where each one blocks
   * a frame: there none until the menu has come in, then one every PREWARM_EVERY pumps.
   */
  private background(): boolean {
    if (!this.staged || this.finishing) return true;
    if (performance.now() < this.prewarmFrom) return false;
    return ++this.pumps % PREWARM_EVERY === 0;
  }

  /**
   * The first whole frame is drawn: every program not built yet is pre-warmed in the background from now on (up front:
   * none is left — unless staged: the optional ones, behind the menu).
   */
  markBooted(): void {
    if (this.booted) return;
    this.booted = true;
    this.builds.markBooted();
    if (!this.upFront || this.staged) this.builds.prewarmAll();
    this.prewarmFrom = performance.now() + PREWARM_AFTER_MS;
  }

  progress(): { ready: number; wanted: number; total: number; building: string } {
    return this.builds.progress();
  }

  compiling(): { label: string; since: number }[] {
    return this.builds.inFlight();
  }

  /**
   * Every registered program's sources, in registration order (the shader bench: client/boot/shader-bench.ts),
   * whether the game can go on without it (`required`: ProgramNeed) and its name for the player (`effect`).
   */
  specs(): { label: string; vs: string; fs: string; required: boolean; effect: string }[] {
    return this.builds.all().map((b) => ({ label: b.spec.label, vs: b.spec.vs, fs: b.spec.fs, required: b.required, effect: this.effects.get(b) ?? b.label }));
  }

  timings(): ProgramTiming[] {
    // (Not the on-demand programs never asked for: they are built only if something draws with them. Nor a variant
    // set aside before it was built: no match in play draws with it.)
    return this.builds.all().filter((b) => (b.prewarm && !b.retired) || b.state !== "idle").map((b) =>
      b.handle
        ? { label: b.label, ...b.handle.timing, readyAt: b.ready ? b.handle.timing.readyAt : -1, failedAt: b.failedAt, firstFrame: b.firstFrame }
        : { label: b.label, submittedAt: -1, submitMs: 0, completedAt: -1, readyAt: -1, failedAt: b.failedAt, finalizeMs: 0, firstFrame: b.firstFrame },
    );
  }

  /** Are the core programs built? Asks for the missing ones. */
  coreReady(): boolean {
    let ok = true;
    for (const b of this.core) ok = this.check(b) && ok;
    return ok;
  }

  /**
   * Is every program the weather needs this frame built — the full scene and particles, the full look of every
   * entity in the frame and in its windows' views, the precipitation's (`precip`)? Asks for each missing one.
   */
  weatherReady(view: FrameView, precip: readonly ProgramBuild<Program>[]): boolean {
    let ok = true;
    for (const pair of this.scenes) ok = this.check(pair.full) && ok;
    ok = this.check(this.litParticles.full) && ok;
    ok = this.check(this.glowParticles.full) && ok;
    for (const e of view.entities) ok = this.check(this.entityPrograms.get(e.shader)?.full) && ok;
    for (const w of view.windows ?? []) if (w.view) for (const e of w.view.entities) ok = this.check(this.entityPrograms.get(e.shader)?.full) && ok;
    for (const b of precip) ok = this.check(b) && ok;
    return ok;
  }

  /** Nothing drawn yet (its core still building): ask for what the frame shows (the view's halfW × halfH), so it builds meanwhile. */
  discover(view: FrameView, halfW: number, halfH: number, weatherShows: boolean): void {
    for (const e of view.entities) {
      const pair = this.entityPrograms.get(e.shader);
      if (pair && entityOnScreen(e, view.camera, halfW, halfH)) {
        this.weatherFree.pick(pair, weatherShows);
        for (const pass of this.entityPrePasses.get(e.shader) ?? []) pass.get();
      }
    }
    if (view.lit.count > 0) this.weatherFree.pick(this.litParticles, weatherShows);
    if (view.glow.count > 0) this.weatherFree.pick(this.glowParticles, weatherShows);
  }

  /** Is `b` done with — built, or failed and given up (nothing waits for a failed program: its feature is skipped)? Asks for it if not. */
  private check(b: Check): boolean {
    if (!b || b.ready || b.failed) return true;
    b.get();
    return false;
  }
}
