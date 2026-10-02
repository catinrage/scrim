/**
 * The renderer's shader program builds (load performance). Every program is registered once, with its sources, and
 * built only when it is wanted:
 *
 *  - **now**: what the frame being drawn asks for (as the page loads: the first frame's programs; later, a feature used
 *    before its program was ready), built before anything else;
 *  - **pre-warm**: every other program, queued right after the first frame and built in the background, so each is
 *    ready before it is first needed.
 *
 * Only a few are handed to the driver at a time (`maxInFlight`, fewer while only pre-warming): under ANGLE's D3D11
 * backend every program is compiled by FXC on the CPU, a core and hundreds of MB each, and handing over fifty at once
 * took the whole machine. With KHR_parallel_shader_compile the driver builds in the background and the page only asks
 * whether it is done (COMPLETION_STATUS, non-blocking); a program is set up (`finalize`: its link status, the Frame
 * block, its samplers: calls that would wait for the build) only once the driver says it is complete, a few a frame.
 * Without the extension a build blocks, so one is built a pump at most — behind the loading bar: where a build blocks,
 * the renderer asks for every program before the first frame (render/renderer-programs.ts, defect E3) — or, when the
 * page's first screen is its main menu, for the required ones before it and the rest behind it, a build every few
 * pumps (`pump(false)` holds the background's builds back; `wantRequired`).
 *
 * A build can fail (defects E1, E2): its shaders do not compile, it does not link, or its first draw — made here once,
 * as it is built (`probe`: render/program-probe.ts; in play only where that draw costs nothing: `probeInPlay`) —
 * raises a GL error although the link said it was fine. A failed
 * build is a state, `failed`: the program is given up, never asked for again, and whoever draws with it draws
 * without (`get()` is null and no miss: the feature is skipped). Only a `required` build with no alternative left —
 * a program the game cannot draw a frame without — stops the game: `pump` throws a `ProgramFailedError`, which names
 * the program and the backend.
 *
 * Generic over the program type and the compiler (tests drive it with a fake).
 */
import { ContextLostError } from "./gl-errors";

export interface BuildSpec {
  readonly label: string;
  readonly vs: string;
  readonly fs: string;
}

/** What a build needs from the GL side. */
export interface ProgramCompiler<P> {
  /** Hand the sources to the driver (compile + link, non-blocking with the extension). */
  start(spec: BuildSpec): P;
  /** Has the driver finished? (Non-blocking; always true without the extension.) */
  isComplete(program: P): boolean;
  /** Check it and set it up (throws when it failed to build); blocks while it is still building. */
  finalize(program: P): void;
  /**
   * Draw once with the program, set up (its samplers bound), and read the GL errors: throws when the draw raised
   * one. Once per program, here, never per frame. (Optional: a compiler without one trusts the link.)
   */
  probe?(program: P, spec: BuildSpec): void;
  /** Free a program that failed (it will never draw). */
  discard?(program: P): void;
}

export type BuildState = "idle" | "queued" | "announced" | "building" | "ready" | "failed";

/** How soon a queued build is wanted. */
const NOW = 0;
const PREWARM = 1;

/** A build that failed, as `BuildOptions.onFail` hears it and the boot report lists it. */
export interface BuildFailure {
  readonly label: string;
  /** Why: the compile or link log, or the GL error of its first draw. */
  readonly error: string;
  /** The game cannot draw a frame without it (or its alternative). */
  readonly required: boolean;
  /** This failure stops the game (required, and no alternative left). */
  readonly fatal: boolean;
}

/**
 * A program the game cannot draw a frame without failed to build, or to draw. Names the program and the backend
 * (the GPU and driver it was built on).
 */
export class ProgramFailedError extends Error {
  constructor(
    readonly label: string,
    readonly backend: string,
    /** The compile or link log, or the GL error of its first draw. */
    readonly detail: string,
  ) {
    super(`The shader program "${label}" failed on ${backend || "this graphics backend"}:\n${detail}`);
    this.name = "ProgramFailedError";
  }
}

export class ProgramBuild<P> {
  state: BuildState = "idle";
  /**
   * The program once handed to the driver. It draws only once `ready`: draw with `program` or `get()`, never with
   * this (a failed build keeps it for its timings, freed).
   */
  handle: P | null = null;
  /** Wanted by the first frame (the boot report's). */
  firstFrame = false;
  /** NOW or PREWARM while queued. */
  urgency = PREWARM;
  /** Order of wanting (first come, first built within an urgency). */
  seq = 0;
  /** When it was picked to build next (announced or handed to the driver), performance.now() ms; −1 before. */
  startedAt = -1;
  /** When it failed (performance.now() ms); −1 unless `failed`. */
  failedAt = -1;
  /** Why it failed ("" unless `failed`). */
  error = "";
  /** Pumps left before an announced build is handed to the driver. */
  wait = 0;
  /**
   * A program that draws the same thing when this one cannot (a weather-free copy and its full program:
   * render/weather-free.ts): a required build is fatal only once its alternative has failed too.
   */
  alternative: ProgramBuild<P> | null = null;
  /**
   * Set aside (`ProgramBuilds.retire`): a variant of a program the match in play does not draw with
   * (render/shader-features.ts). It is built only if something asks for it, and its failure stops nothing.
   */
  retired = false;

  constructor(
    private readonly owner: ProgramBuilds<P>,
    readonly spec: BuildSpec,
    private readonly onReady: (program: P) => void,
    /** Pre-warmed in the background after the first frame (false: built only when first asked for). */
    readonly prewarm = true,
    /** The game cannot draw a frame without it (or its alternative): its failure stops the game. */
    readonly required = false,
  ) {}

  get label(): string {
    return this.spec.label;
  }

  get ready(): boolean {
    return this.state === "ready";
  }

  /** It failed to build or to draw and was given up: nothing waits for it, its feature is skipped. */
  get failed(): boolean {
    return this.state === "failed";
  }

  /** The program if it is ready, else null — without asking for it (`get` asks). */
  get program(): P | null {
    return this.state === "ready" ? this.handle : null;
  }

  /**
   * The program if it is ready; else null, and it is wanted now (built before anything pre-warming): a miss. A failed
   * build is null for good and no miss: a frame drawn without it is whole.
   */
  get(): P | null {
    if (this.state === "ready") return this.handle;
    if (this.state === "failed") return null;
    this.owner.misses++;
    this.owner.want(this);
    return null;
  }

  /** @internal The program is linked: set it up (its samplers), before its first draw. */
  setup(program: P): void {
    this.onReady(program);
  }
}

export interface BuildOptions {
  /** Is the driver building in the background (KHR_parallel_shader_compile)? */
  readonly parallel: boolean;
  /** Programs handed to the driver at once while something is wanted now. */
  readonly maxInFlight: number;
  /** … and while only pre-warming (the game is running: keep it light). */
  readonly maxPrewarm: number;
  /** Programs set up per pump at most (each setup is a few round trips to the GPU process). */
  readonly finalizePerPump: number;
  /**
   * Pumps between picking a build and handing it to the driver (default 0): the boot report's serial mode (`?boot=serial`)
   * shows which program is next and lets that frame reach the screen first, so a program the driver chokes on is
   * named on screen even if the browser hangs on it.
   */
  readonly announcePumps?: number;
  /** Called as a build is picked (the boot overlay refreshes). */
  readonly onPick?: (label: string) => void;
  /** The GPU and driver the programs are built on: a `ProgramFailedError` names it. */
  readonly backend?: string;
  /**
   * May a program built after the first frame (pre-warmed, or first asked for in play) be probed? Default true. False
   * where a program's first draw is where the driver compiles it for good (a pipeline, a variant): the probe would
   * block a frame of play there, so only what is built before the first frame — behind the loading bar — is probed.
   * A function is asked as each program is built (a page whose builds go on behind its menu is not in play yet).
   */
  readonly probeInPlay?: boolean | (() => boolean);
  /** Called once as a build fails (the console's line). */
  readonly onFail?: (failure: BuildFailure) => void;
}

export class ProgramBuilds<P> {
  private readonly builds: ProgramBuild<P>[] = [];
  private readonly queue: ProgramBuild<P>[] = [];
  private readonly building: ProgramBuild<P>[] = [];
  private seq = 0;
  /** The first frame has been drawn: what is wanted from now on is not the first frame's. */
  private booted = false;
  /** The required build whose failure stops the game (the first), or null. */
  private fatal: ProgramBuild<P> | null = null;
  /** Asks for a program not built yet (ProgramBuild.get), ever: a frame that adds none was drawn whole. */
  misses = 0;

  constructor(
    private readonly compiler: ProgramCompiler<P>,
    private readonly options: BuildOptions,
  ) {}

  /** Register a program (nothing is built until it is wanted or pre-warmed). */
  add(spec: BuildSpec, onReady: (program: P) => void = () => {}, prewarm = true, required = false): ProgramBuild<P> {
    const build = new ProgramBuild(this, spec, onReady, prewarm, required);
    this.builds.push(build);
    return build;
  }

  /** Build `build` as soon as possible (before anything pre-warming). */
  want(build: ProgramBuild<P>): void {
    if (build.state === "ready" || build.state === "failed" || (build.urgency === NOW && build.state !== "idle")) return;
    if (!this.booted) build.firstFrame = true;
    if (build.state === "idle") this.enqueue(build, NOW);
    else {
      // Pre-warming already: it jumps the queue (or, handed over, counts as wanted now).
      build.urgency = NOW;
      build.seq = this.seq++;
    }
  }

  /** Every program not asked for yet, built in the background (registration order; not the on-demand ones, nor a retired one). */
  prewarmAll(): void {
    for (const b of this.builds) if (b.state === "idle" && b.prewarm && !b.retired) this.enqueue(b, PREWARM);
  }

  /**
   * Set `build` aside (`on`), or take it back: a retired build is not pre-warmed, not wanted with the rest
   * (`wantAll`, `wantRequired`) and never fatal; one still waiting in the queue leaves it (one the driver already has
   * is finished: its program is kept for the day it is drawn with again).
   */
  retire(build: ProgramBuild<P>, on: boolean): void {
    build.retired = on;
    // (Back in use, and it had failed while it was set aside: what that means is decided now.)
    if (!on && build.state === "failed" && this.failureOf(build).fatal) this.fatal ??= build;
    if (!on || build.state !== "queued") return;
    const at = this.queue.indexOf(build);
    if (at >= 0) this.queue.splice(at, 1);
    build.state = "idle";
    build.urgency = PREWARM;
  }

  /**
   * Every program, now (the shot harness: deterministic frames never wait for a build) — or, `onDemand` false, every
   * program but the on-demand ones (a backend whose builds block: everything that would be pre-warmed is built before
   * the first frame instead).
   */
  wantAll(onDemand = true): void {
    for (const b of this.builds) if ((onDemand || b.prewarm) && !b.retired) this.want(b);
  }

  /** Every program the game cannot draw a frame without (and its alternative), now: the least a first screen needs. */
  wantRequired(): void {
    for (const b of this.builds) if (b.required && !b.retired) this.want(b);
  }

  /** The first frame is drawn: later wants are the background's in the report. */
  markBooted(): void {
    this.booted = true;
  }

  /**
   * Poll, set up and start builds (once a frame). `background` false: nothing that is only pre-warming is started
   * this pump (what a frame wants now still is) — how a caller spaces the builds that block out behind a menu.
   * Throws a `ProgramFailedError` when a program the game cannot draw without has failed (now or before), and a
   * `ContextLostError` when the context is gone.
   */
  pump(background = true): void {
    this.advance(background);
    const fatal = this.fatal;
    if (fatal) throw new ProgramFailedError(fatal.label, this.options.backend ?? "", fatal.error);
  }

  private advance(background: boolean): void {
    const { compiler, options } = this;
    if (!options.parallel) {
      // Each build blocks: one a pump.
      const next = this.next(background);
      if (!next) return;
      this.startBuild(next);
      this.finish(next);
      return;
    }
    let finalized = 0;
    for (let i = 0; i < this.building.length && finalized < options.finalizePerPump; ) {
      const b = this.building[i]!;
      if (b.state === "building" && compiler.isComplete(b.handle!)) {
        this.building.splice(i, 1);
        this.finish(b);
        finalized++;
      } else i++;
    }
    // An announced build goes to the driver once its frames have passed.
    for (const b of this.building) {
      if (b.state === "announced" && --b.wait <= 0) this.submit(b);
    }
    for (;;) {
      const urgent = this.queue.some((b) => b.urgency === NOW) || this.building.some((b) => b.urgency === NOW);
      const limit = urgent ? options.maxInFlight : options.maxPrewarm;
      if (this.building.length >= limit) break;
      const next = this.next(background);
      if (!next) break;
      this.building.push(next);
      this.startBuild(next);
    }
  }

  /** The builds picked and not ready yet, with when each was picked (the boot overlay's "compiling …"). */
  inFlight(): { label: string; since: number }[] {
    return this.building.map((b) => ({ label: b.label, since: b.startedAt }));
  }

  /** Programs wanted now and not ready yet (queued or building). */
  get waiting(): number {
    let n = 0;
    for (const b of this.builds) if (b.state !== "ready" && b.state !== "failed" && b.state !== "idle" && b.urgency === NOW) n++;
    return n;
  }

  /**
   * How far the builds have come: done with (ready, or failed and given up) / every program asked for so far (and
   * the one being built).
   */
  progress(): { ready: number; wanted: number; total: number; building: string } {
    let ready = 0;
    let wanted = 0;
    for (const b of this.builds) {
      if (b.state === "ready" || b.state === "failed") ready++;
      if (b.state !== "idle") wanted++;
    }
    return { ready, wanted, total: this.builds.length, building: this.building[0]?.label ?? this.queue[0]?.label ?? "" };
  }

  /** Every registered build (the boot report reads their programs' timings). */
  all(): readonly ProgramBuild<P>[] {
    return this.builds;
  }

  /** The builds that failed, in registration order (the boot report's). */
  failures(): BuildFailure[] {
    return this.builds.filter((b) => b.state === "failed").map((b) => this.failureOf(b));
  }

  get idle(): boolean {
    return this.queue.length === 0 && this.building.length === 0;
  }

  private enqueue(build: ProgramBuild<P>, urgency: number): void {
    build.state = "queued";
    build.urgency = urgency;
    build.seq = this.seq++;
    this.queue.push(build);
  }

  /** The most urgent queued build (first wanted first), taken off the queue; `background` false: only one wanted now. */
  private next(background = true): ProgramBuild<P> | null {
    let best = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const b = this.queue[i]!;
      const cur = best >= 0 ? this.queue[best]! : null;
      if (!cur || b.urgency < cur.urgency || (b.urgency === cur.urgency && b.seq < cur.seq)) best = i;
    }
    if (best < 0 || (!background && this.queue[best]!.urgency !== NOW)) return null;
    return this.queue.splice(best, 1)[0]!;
  }

  private startBuild(b: ProgramBuild<P>): void {
    b.startedAt = performance.now();
    this.options.onPick?.(b.label);
    const pumps = this.options.announcePumps ?? 0;
    if (pumps > 0 && this.options.parallel) {
      b.state = "announced";
      b.wait = pumps;
      return;
    }
    this.submit(b);
  }

  private submit(b: ProgramBuild<P>): void {
    b.handle = this.compiler.start(b.spec);
    b.state = "building";
  }

  /** The driver is done with it: check it, set it up, draw with it once — then it is ready, or it failed. */
  private finish(b: ProgramBuild<P>): void {
    const program = b.handle!;
    try {
      this.compiler.finalize(program);
      b.setup(program);
      if (!this.booted || this.probesInPlay()) this.compiler.probe?.(program, b.spec);
    } catch (err) {
      // A lost context fails every call: not this program's failure (the game stops on the loss itself).
      if (err instanceof ContextLostError) throw err;
      this.fail(b, err instanceof Error ? err.message : String(err));
      return;
    }
    b.state = "ready";
  }

  private probesInPlay(): boolean {
    const may = this.options.probeInPlay;
    return typeof may === "function" ? may() : may !== false;
  }

  private fail(b: ProgramBuild<P>, error: string): void {
    b.state = "failed";
    b.error = error;
    b.failedAt = performance.now();
    if (b.handle !== null) this.compiler.discard?.(b.handle);
    const failure = this.failureOf(b);
    if (failure.fatal) this.fatal ??= b;
    this.options.onFail?.(failure);
  }

  private failureOf(b: ProgramBuild<P>): BuildFailure {
    // (A retired build is no program of the match in play: the variant it draws with stops the game, or does not.)
    const fatal = b.required && !b.retired && (b.alternative === null || b.alternative.state === "failed");
    return { label: b.label, error: b.error, required: b.required, fatal };
  }
}
