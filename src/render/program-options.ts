/**
 * What the renderer's programs are asked for and built with (render/renderer-programs.ts): how a render hook
 * registers a program of its own (`ProgramRegistry`), when one is built and what its failure means (`ProgramWhen`,
 * `ProgramNeed`), the renderer's options, and what the programs are built on (`ProgramEnv`).
 */
import type { Program, GL } from "./gl";
import type { ProgramBuild } from "./program-builds";
import type { ProbeHint } from "./program-probe";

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
  request(
    label: string,
    vs: string,
    fs: string,
    assign: (p: Program) => void,
    when?: ProgramWhen,
    need?: ProgramNeed,
    effect?: string,
    probe?: ProbeHint,
  ): ProgramBuild<Program>;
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
  readonly probe: ((p: Program, hint?: ProbeHint) => void) | null;
}
