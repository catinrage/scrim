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
 * Without the extension a build blocks, so one is built a frame at most.
 *
 * Generic over the program type and the compiler (tests drive it with a fake).
 */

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
}

export type BuildState = "idle" | "queued" | "announced" | "building" | "ready";

/** How soon a queued build is wanted. */
const NOW = 0;
const PREWARM = 1;

export class ProgramBuild<P> {
  state: BuildState = "idle";
  /** The program once handed to the driver (drawable only once `ready`). */
  handle: P | null = null;
  /** Wanted by the first frame (the boot report's). */
  firstFrame = false;
  /** NOW or PREWARM while queued. */
  urgency = PREWARM;
  /** Order of wanting (first come, first built within an urgency). */
  seq = 0;
  /** When it was picked to build next (announced or handed to the driver), performance.now() ms; −1 before. */
  startedAt = -1;
  /** Pumps left before an announced build is handed to the driver. */
  wait = 0;

  constructor(
    private readonly owner: ProgramBuilds<P>,
    readonly spec: BuildSpec,
    private readonly onReady: (program: P) => void,
    /** Pre-warmed in the background after the first frame (false: built only when first asked for). */
    readonly prewarm = true,
  ) {}

  get label(): string {
    return this.spec.label;
  }

  get ready(): boolean {
    return this.state === "ready";
  }

  /** The program if it is ready; else null, and it is wanted now (built before anything pre-warming): a miss. */
  get(): P | null {
    if (this.state === "ready") return this.handle;
    this.owner.misses++;
    this.owner.want(this);
    return null;
  }

  /** @internal The build is done: hand the program over. */
  settle(program: P): void {
    this.handle = program;
    this.state = "ready";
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
}

export class ProgramBuilds<P> {
  private readonly builds: ProgramBuild<P>[] = [];
  private readonly queue: ProgramBuild<P>[] = [];
  private readonly building: ProgramBuild<P>[] = [];
  private seq = 0;
  /** The first frame has been drawn: what is wanted from now on is not the first frame's. */
  private booted = false;
  /** Asks for a program not built yet (ProgramBuild.get), ever: a frame that adds none was drawn whole. */
  misses = 0;

  constructor(
    private readonly compiler: ProgramCompiler<P>,
    private readonly options: BuildOptions,
  ) {}

  /** Register a program (nothing is built until it is wanted or pre-warmed). */
  add(spec: BuildSpec, onReady: (program: P) => void = () => {}, prewarm = true): ProgramBuild<P> {
    const build = new ProgramBuild(this, spec, onReady, prewarm);
    this.builds.push(build);
    return build;
  }

  /** Build `build` as soon as possible (before anything pre-warming). */
  want(build: ProgramBuild<P>): void {
    if (build.state === "ready" || build.urgency === NOW && build.state !== "idle") return;
    if (!this.booted) build.firstFrame = true;
    if (build.state === "idle") this.enqueue(build, NOW);
    else {
      // Pre-warming already: it jumps the queue (or, handed over, counts as wanted now).
      build.urgency = NOW;
      build.seq = this.seq++;
    }
  }

  /** Every program not asked for yet, built in the background (registration order; not the on-demand ones). */
  prewarmAll(): void {
    for (const b of this.builds) if (b.state === "idle" && b.prewarm) this.enqueue(b, PREWARM);
  }

  /** Every program, now (the shot harness: deterministic frames never wait for a build). */
  wantAll(): void {
    for (const b of this.builds) this.want(b);
  }

  /** The first frame is drawn: later wants are the background's in the report. */
  markBooted(): void {
    this.booted = true;
  }

  /** Poll, set up and start builds (once a frame). Throws when a program failed to build. */
  pump(): void {
    const { compiler, options } = this;
    if (!options.parallel) {
      // Each build blocks: one a frame.
      const next = this.next();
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
      const next = this.next();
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
    for (const b of this.builds) if (b.state !== "ready" && b.state !== "idle" && b.urgency === NOW) n++;
    return n;
  }

  /** How far the builds have come: ready / every program asked for so far (and the one being built). */
  progress(): { ready: number; wanted: number; total: number; building: string } {
    let ready = 0;
    let wanted = 0;
    for (const b of this.builds) {
      if (b.state === "ready") ready++;
      if (b.state !== "idle") wanted++;
    }
    return { ready, wanted, total: this.builds.length, building: this.building[0]?.label ?? this.queue[0]?.label ?? "" };
  }

  /** Every registered build (the boot report reads their programs' timings). */
  all(): readonly ProgramBuild<P>[] {
    return this.builds;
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

  /** The most urgent queued build (first wanted first). */
  private next(): ProgramBuild<P> | null {
    let best = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const b = this.queue[i]!;
      const cur = best >= 0 ? this.queue[best]! : null;
      if (!cur || b.urgency < cur.urgency || (b.urgency === cur.urgency && b.seq < cur.seq)) best = i;
    }
    return best >= 0 ? this.queue.splice(best, 1)[0]! : null;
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

  private finish(b: ProgramBuild<P>): void {
    this.compiler.finalize(b.handle!);
    b.settle(b.handle!);
  }
}
