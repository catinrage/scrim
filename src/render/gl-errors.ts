/**
 * GL errors, read (defect E1: nothing in the renderer ever did, so a program whose every draw failed went unnoticed
 * for a day). WebGL keeps the errors its calls raise until `getError()` is asked — a round trip to the GPU process,
 * so never per frame in play. They are read:
 *
 *  - once per program, as it is built: its first draw (render/program-probe.ts);
 *  - when the boot report is read (`?boot=1`, and the tools: tools/shot.ts, tools/fxc-bench.ts, desktop/boot-check.ts),
 *    which finds whatever any frame raised since the last read;
 *  - after every pass under `?gldebug=1` (RendererOptions.glDebug), which names the pass that raised it.
 *
 * What is read goes into the log the boot report carries (client/boot/timeline.ts `glErrors`): the tools fail on any.
 * A lost context is not an error of a call: reading throws `ContextLostError`, and the game stops on its own screen.
 */

const NO_ERROR = 0;
const CONTEXT_LOST_WEBGL = 0x9242;

/** WebGL's error codes (its own values, so no context is needed to name one). */
const NAMES: Readonly<Record<number, string>> = {
  0x0500: "INVALID_ENUM",
  0x0501: "INVALID_VALUE",
  0x0502: "INVALID_OPERATION",
  0x0505: "OUT_OF_MEMORY",
  0x0506: "INVALID_FRAMEBUFFER_OPERATION",
  [CONTEXT_LOST_WEBGL]: "CONTEXT_LOST_WEBGL",
};

/** A GL error's name ("INVALID_OPERATION"; its hex code when unknown). */
export function glErrorName(code: number): string {
  return NAMES[code] ?? `0x${code.toString(16)}`;
}

/** What the game's screen says once the context is gone (src/ui/fatal-screen.ts shows it; F5 reloads the page). */
export const CONTEXT_LOST_MESSAGE = "The graphics context was lost — press F5 to reload";

/**
 * The WebGL context is gone (the GPU was reset, its driver restarted, the browser took the context back): every call
 * is a no-op and every question answers null from now on. Not a shader that failed, and not a GL error of a pass.
 */
export class ContextLostError extends Error {
  constructor() {
    super(CONTEXT_LOST_MESSAGE);
    this.name = "ContextLostError";
  }
}

/** GL errors of one kind raised in one place: `where` a pass ("pass \"occlusion\""), a program's first draw, a frame. */
export interface GlErrorEntry {
  readonly where: string;
  /** The error's name (glErrorName). */
  readonly error: string;
  /** How many reads found it there. */
  count: number;
}

/** What the log reads of a context. */
export interface GlErrorSource {
  getError(): number;
  isContextLost(): boolean;
}

/** Error flags read at once at most: WebGL holds one per kind, and a context that keeps answering must not hang the page. */
const MAX_FLAGS = 8;
/** Distinct entries kept (a broken pass repeats: its count grows, the log does not). */
const MAX_ENTRIES = 32;

export class GlErrorLog {
  private readonly entries: GlErrorEntry[] = [];

  constructor(
    private readonly gl: GlErrorSource,
    /** Hears each new entry once (the console's line: the first is the first failing pass). */
    private readonly onNew: (entry: GlErrorEntry) => void = () => {},
  ) {}

  /** Every error raised since the last read, by name ([] when there was none). Throws ContextLostError on a lost context. */
  read(): string[] {
    const { gl } = this;
    if (gl.isContextLost()) throw new ContextLostError();
    const out: string[] = [];
    for (let i = 0; i < MAX_FLAGS; i++) {
      const code = gl.getError();
      if (code === NO_ERROR) break;
      if (code === CONTEXT_LOST_WEBGL) throw new ContextLostError();
      out.push(glErrorName(code));
    }
    return out;
  }

  /** Read them and log them as raised at `where`; true when there was none. */
  check(where: string): boolean {
    const raised = this.read();
    for (const error of raised) this.add(where, error);
    return raised.length === 0;
  }

  /** Log an error raised at `where` (once per place and kind; again: its count grows). */
  add(where: string, error: string): void {
    const known = this.entries.find((e) => e.where === where && e.error === error);
    if (known) {
      known.count++;
      return;
    }
    if (this.entries.length >= MAX_ENTRIES) return;
    const entry = { where, error, count: 1 };
    this.entries.push(entry);
    this.onNew(entry);
  }

  /** Everything logged so far, oldest first. */
  list(): readonly GlErrorEntry[] {
    return this.entries;
  }
}

/**
 * `?gldebug=1`: the GL errors read after every pass of a frame, each logged under the pass that raised it (off by
 * default: every read waits for the GPU process). The renderer calls `begin` as a pass starts and `end` after the last.
 */
export class PassErrors {
  private current = "";

  constructor(
    private readonly log: GlErrorLog,
    readonly enabled: boolean,
  ) {}

  /** A pass begins: the one before it is over and is checked (the frame's first: whatever was raised before it). */
  begin(pass: string): void {
    if (!this.enabled) return;
    const before = this.current;
    this.current = pass;
    this.log.check(before === "" ? `before pass "${pass}"` : `pass "${before}"`);
  }

  /** The pass under way is over (the frame's last): it is checked. */
  end(): void {
    if (!this.enabled || this.current === "") return;
    const pass = this.current;
    this.current = "";
    this.log.check(`pass "${pass}"`);
  }
}
