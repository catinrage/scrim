/**
 * Which GPU backend the app runs on, and the Chromium switches that go with it (desktop/main.ts adds them before
 * Chromium reads its command line). Measured on the owner's laptop (RTX 3070 + Intel UHD, a 165 Hz panel; Electron 44,
 * Chromium 152) with `bun desktop/gpu-matrix.ts`:
 *
 *  - Vulkan (`use-angle=vulkan`): shaders build in seconds — Chromium's default on Windows, ANGLE on D3D11, compiles
 *    them through FXC, for minutes. But inside Chromium's GPU sandbox the Vulkan driver cannot connect a swapchain to
 *    the app's window (the window is the main process's: `eglCreateWindowSurface` fails with
 *    VK_ERROR_NATIVE_WINDOW_IN_USE_KHR), and Chromium then composites the page in software without a word: every WebGL
 *    frame is read back from the GPU, the menus over the game are blurred and blended on the CPU, and the game shows
 *    24–37 frames a second (4–13 under a menu) with the GPU idle. So Vulkan comes with `disable-gpu-sandbox`: the
 *    swapchain is made, the window is composited on the GPU and presented at the display's refresh rate (165 fps
 *    there, the menus too), and the game loads in half the time (every shader built and the first frame drawn 4–7 s
 *    after the app starts, against 12.6 s).
 *    The sandbox guards the GPU process against hostile web content; the app loads its own bundle (or the dev server),
 *    in a sandboxed page, so what it gives up is a second fence around code that is ours.
 *  - Chromium's default (D3D11, on the discrete GPU with `force_high_performance_gpu`: Chromium by itself takes the
 *    Intel one): the safe choice where Vulkan does not work — the path Chrome itself presents the game on, composited
 *    on the GPU through DirectComposition, in the sandbox. Its price is FXC: 50–110 s to a first frame there, the
 *    rest of the shaders for minutes more, and little saved by Chromium's shader cache on the next start (72 s); 95
 *    fps once built. The app falls back to it by itself: when Chromium reports that it composites in software or
 *    draws WebGL without the GPU (gpuTrouble), main.ts writes that down in the profile (GPU_FALLBACK_FILE) and starts
 *    the app again; a later build of the app tries Vulkan again.
 *
 * Not chosen: `in-process-gpu` (it gets Vulkan its swapchain too, with the GPU's work inside the main process);
 * OpenGL (`use-angle=gl`: the Intel GPU unless Windows is told otherwise, 40 s to a first frame even then, 75–88 fps);
 * a smaller opening in the sandbox (`disable-features=GpuAppContainer,GpuLPAC`), Chromium's Vulkan compositor
 * (`enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan`), Skia Graphite, `disable-gpu-vsync` and
 * `disable-frame-rate-limit` (each left the window composited in software); `use-angle=d3d11on12` (not a backend of
 * this Chromium: the GPU process exits).
 */

/** A Chromium switch: its name, and its value when it has one. */
export type Switch = readonly [name: string, value?: string];

/** What the app asks of the command line as Chromium has it so far. */
export interface CommandLine {
  has(name: string): boolean;
  value(name: string): string;
}

/** The backends the app chooses between by itself. */
export type GpuBackend = "vulkan" | "default";

/** The file in the profile that says Vulkan did not work on this machine. */
export const GPU_FALLBACK_FILE = "gpu-fallback.json";

/** What GPU_FALLBACK_FILE holds: the build that saw the trouble, and the trouble. */
export interface GpuFallback {
  readonly build: string;
  readonly trouble: string;
}

export interface GpuPlanInput {
  /** `--gpu=NAME` (desktop/args.ts): "vulkan" or "default" to insist on one, "bare" for no switches at all; null: the app chooses. */
  readonly override: string | null;
  readonly commandLine: CommandLine;
  /** What the profile remembers (parseFallback), or null. */
  readonly fallback: GpuFallback | null;
  /** This build of the app (a fallback is remembered for the build that saw the trouble). */
  readonly build: string;
  /** process.platform. */
  readonly platform: string;
}

export interface GpuPlan {
  /** The backend chosen; "custom" when the command line names one (`--use-angle=…`), "bare" for `--gpu=bare`. */
  readonly backend: GpuBackend | "custom" | "bare";
  /** The app chose it by itself: nobody asked for this backend (`--gpu`, `--use-angle`), so the app may leave it. */
  readonly own: boolean;
  readonly switches: readonly Switch[];
  /** Why this one (for the log). */
  readonly why: string;
}

/** The values of `--gpu` that name a backend. */
export const GPU_OVERRIDES: readonly string[] = ["vulkan", "default", "bare"];

/**
 * The switches of a backend. Both run on the discrete GPU of a laptop with two (`force_high_performance_gpu`) and are
 * not held back by Chromium's blocklist. Vulkan's GPU process runs outside the sandbox on Windows: see the top.
 */
function switchesFor(angle: string | null, platform: string): Switch[] {
  const out: Switch[] = [];
  if (angle !== null) out.push(["use-angle", angle]);
  out.push(["ignore-gpu-blocklist"], ["force_high_performance_gpu"]);
  if (angle === "vulkan" && platform === "win32") out.push(["disable-gpu-sandbox"]);
  return out;
}

/** The backend the app starts on and its switches; the command line's own `--use-angle` wins over everything but `--gpu=bare`. */
export function gpuPlan(i: GpuPlanInput): GpuPlan {
  if (i.override === "bare") return { backend: "bare", own: false, switches: [], why: "--gpu=bare: the command line's switches alone" };
  if (i.commandLine.has("use-angle")) {
    const angle = i.commandLine.value("use-angle");
    // The backend is named already: only what goes with it is added.
    return { backend: "custom", own: false, switches: switchesFor(angle, i.platform).filter(([name]) => name !== "use-angle"), why: `--use-angle=${angle} on the command line` };
  }
  if (i.override === "vulkan") return { backend: "vulkan", own: false, switches: switchesFor("vulkan", i.platform), why: "--gpu=vulkan" };
  if (i.override === "default") return { backend: "default", own: false, switches: switchesFor(null, i.platform), why: "--gpu=default: Chromium's own backend" };
  if (i.fallback && i.fallback.build === i.build) {
    return { backend: "default", own: true, switches: switchesFor(null, i.platform), why: `Chromium's own backend: Vulkan did not work here (${i.fallback.trouble})` };
  }
  // On Linux and macOS Chromium's own backend is ANGLE over OpenGL or Metal: shaders build fast without Vulkan (FXC is
  // Windows'), Vulkan is unavailable on macOS, and on Linux a Vulkan swapchain is up to the driver.
  if (i.platform === "linux" || i.platform === "darwin") {
    const why = i.platform === "darwin"
      ? "Chromium's own backend: Metal on macOS, its shaders quick to build"
      : "Chromium's own backend: OpenGL on Linux, its shaders quick to build";
    return { backend: "default", own: true, switches: switchesFor(null, i.platform), why };
  }
  return { backend: "vulkan", own: true, switches: switchesFor("vulkan", i.platform), why: "Vulkan: fast shader builds, composited on the GPU" };
}

/** The parts of Electron's `app.getGPUFeatureStatus()` the app reads. */
export interface GpuFeatures {
  readonly gpu_compositing?: string;
  readonly webgl?: string;
  readonly webgl2?: string;
}

/**
 * What is wrong with how Chromium uses the GPU, or null: the window composited in software, or WebGL drawn without
 * the GPU or read back from it for a software compositor. (A status Chromium does not report is not trouble.)
 */
export function gpuTrouble(f: GpuFeatures): string | null {
  const compositing = f.gpu_compositing;
  if (compositing !== undefined && !compositing.startsWith("enabled")) return `the window is composited in software (gpu_compositing: ${compositing})`;
  for (const [name, status] of [["webgl", f.webgl], ["webgl2", f.webgl2]] as const) {
    if (status !== undefined && status !== "enabled") return `WebGL is not drawn straight to the screen by the GPU (${name}: ${status})`;
  }
  return null;
}

/** GPU_FALLBACK_FILE's text for a trouble seen by a build. */
export function fallbackText(f: GpuFallback): string {
  return `${JSON.stringify({ build: f.build, trouble: f.trouble }, null, 2)}\n`;
}

/** What GPU_FALLBACK_FILE's text says, or null when it is not one (no file, a broken one). */
export function parseFallback(text: string | null): GpuFallback | null {
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return typeof r.build === "string" && typeof r.trouble === "string" ? { build: r.build, trouble: r.trouble } : null;
}

/**
 * How long after its start the app acts on trouble (ms): while it is still loading. Vulkan that cannot composite on a
 * machine shows at once (1.6 s after the start on the owner's laptop, with the sandbox left on); trouble that comes
 * later is something else — a driver reset, the GPU process going as the app quits — and is only logged: a game is
 * not restarted under its player, and one bad moment must not cost a machine its fast backend.
 */
export const FALL_BACK_WITHIN_MS = 20_000;

/**
 * What to do about trouble seen `sinceStartMs` after the app started on `plan`: "fall-back" — remember it and start
 * again, on Chromium's own backend —, or "nothing": no trouble, trouble that came late, a backend somebody asked for,
 * a backend there is no falling back from, or a test run (it reports what it sees).
 */
export function onTrouble(plan: Pick<GpuPlan, "backend" | "own">, trouble: string | null, sinceStartMs: number, testRun: boolean): "fall-back" | "nothing" {
  if (trouble === null || !plan.own || plan.backend !== "vulkan" || testRun) return "nothing";
  return sinceStartMs <= FALL_BACK_WITHIN_MS ? "fall-back" : "nothing";
}

/** A plan's switches as they would be typed (for the log and the boot report). */
export const switchText = (switches: readonly Switch[]): string => switches.map(([name, value]) => (value === undefined ? `--${name}` : `--${name}=${value}`)).join(" ");
