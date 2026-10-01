/**
 * The desktop app under each GPU configuration, side by side, from WSL: one test run cold (a fresh profile) and one
 * warm per configuration (desktop/boot-run.ts), and a table of what each gave — the GPU and API, how Chromium
 * composites the window, the frame rate in the match and under the menus, the GPU's time per frame, the times to the
 * first frame and to every program built. The table goes to out/desktop/gpu-matrix.md, every run's report to
 * out/desktop/gpu-matrix.json.
 *
 *   SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64 bun desktop/gpu-matrix.ts [--only=NAME,NAME] [--warm] [--list]
 *                                                [--window=maximized|fullscreen|WxH] [--query=map=dust-yard]
 *
 * `--only` runs some of CONFIGS (by name), `--warm` skips the cold runs, `--list` names the configurations. Which app
 * and where it runs: as desktop/boot-check.ts (SCRIM_BOOT_APP_DIR, SCRIM_BOOT_PORT, SCRIM_BOOT_TIMEOUT), in a scratch
 * folder of its own (SCRIM_BOOT_SCRATCH, default scrim-gpu-matrix). A configuration that asks Windows for the
 * high-performance GPU has the per-user graphics preference set for the exe it runs (and for no other), and taken
 * away again after its runs.
 */
import { mkdir } from "node:fs/promises";
import { locateApp, runApp, scratchOf, stageApp, testWindow, unstageApp, type AppTarget, type Post } from "./boot-run";
import { clearGpuPreference, setGpuPreference } from "./gpu-preference";
import { matrixTable, problems, summarise, type MatrixRow, type RunSummary } from "./run-summary";
import { EXE_NAME } from "./windows";

interface Config {
  readonly name: string;
  /** Chromium's switches and the app's options for the run (`--gpu=bare`: none of the app's own GPU switches). */
  readonly args: readonly string[];
  /** Ask Windows for the high-performance GPU for the exe (the Graphics settings' per-app preference). */
  readonly highPerformance?: boolean;
  /** Seconds a run may take, when the default is too short (FXC builds for minutes). */
  readonly timeoutS?: number;
}

const VULKAN_FEATURES = "Vulkan,VulkanFromANGLE,DefaultANGLEVulkan";

export const CONFIGS: readonly Config[] = [
  { name: "app", args: [] },
  { name: "vulkan", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] },
  { name: "vulkan-no-frame-limit", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--disable-frame-rate-limit"] },
  { name: "vulkan-no-vsync", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--disable-gpu-vsync"] },
  { name: "vulkan-skia-vulkan", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--enable-features=Vulkan"] },
  { name: "vulkan-skia-shared", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--enable-features=Vulkan,VulkanFromANGLE"] },
  { name: "vulkan-skia-shared-default", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", `--enable-features=${VULKAN_FEATURES}`] },
  { name: "vulkan-features-only", args: ["--gpu=bare", "--ignore-gpu-blocklist", "--force_high_performance_gpu", `--enable-features=${VULKAN_FEATURES}`] },
  { name: "vulkan-graphite", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--enable-features=SkiaGraphite"] },
  { name: "vulkan-graphite-off", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--disable-features=SkiaGraphite"] },
  { name: "vulkan-no-gpu-sandbox", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--disable-gpu-sandbox"] },
  { name: "vulkan-in-process-gpu", args: ["--gpu=bare", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--in-process-gpu"] },
  { name: "gl", args: ["--gpu=bare", "--use-angle=gl", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] },
  { name: "gl-high-performance", args: ["--gpu=bare", "--use-angle=gl", "--ignore-gpu-blocklist", "--force_high_performance_gpu"], highPerformance: true },
  { name: "d3d11", args: ["--gpu=bare", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--force_high_performance_gpu"], timeoutS: 420 },
  { name: "d3d11on12", args: ["--gpu=bare", "--use-angle=d3d11on12", "--ignore-gpu-blocklist", "--force_high_performance_gpu"], timeoutS: 420 },
  { name: "chromium-default", args: ["--gpu=bare"], timeoutS: 420 },
];

const args = process.argv.slice(2);
const option = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option("only")?.split(",");
const window = option("window");
const query = option("query");
const port = Number(process.env.SCRIM_BOOT_PORT ?? 4467);
const timeoutS = Number(process.env.SCRIM_BOOT_TIMEOUT ?? 150);
const scratch = scratchOf(process.env.SCRIM_BOOT_SCRATCH ?? "scrim-gpu-matrix");
const TABLE = "out/desktop/gpu-matrix.md";
const REPORTS = "out/desktop/gpu-matrix.json";

function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

if (args.includes("--list")) {
  for (const c of CONFIGS) console.log(`${c.name.padEnd(28)} ${c.args.join(" ")}${c.highPerformance ? "  + the high-performance GPU preference for the exe" : ""}`);
  process.exit(0);
}
const configs = CONFIGS.filter((c) => !only || only.includes(c.name));
if (configs.length === 0) giveUp(`no configuration named ${only?.join(", ")}: --list names them`);
if (window !== undefined && !testWindow(window)) giveUp(`--window: "${window}" is not maximized, fullscreen or WIDTHxHEIGHT`);
const located = await locateApp(process.env.SCRIM_BOOT_APP_DIR, scratch);
if (typeof located === "string") giveUp(located);
const target: AppTarget = located;
await mkdir("out/desktop", { recursive: true });
await stageApp(target, scratch);
const exeWin = `${target.dir.win}\\${EXE_NAME}`;

const rows: MatrixRow[] = [];
const reports: { name: string; run: string; posts: readonly Post[]; log: readonly string[]; ended: string | null }[] = [];

async function runOnce(c: Config, cold: boolean): Promise<RunSummary | null> {
  const run = await runApp({
    app: target.dir,
    scratch,
    cold,
    port,
    timeoutS: c.timeoutS ?? timeoutS,
    args: [...c.args, ...(query ? [`--query=${query}`] : [])],
    window: window === undefined ? null : testWindow(window),
  });
  reports.push({ name: c.name, run: cold ? "cold" : "warm", posts: run.posts, log: run.log, ended: run.ended });
  const s = summarise(run.posts);
  const wrong = [...(run.ended ? [run.ended] : []), ...problems(run.posts)];
  console.log(
    `  ${cold ? "cold" : "warm"}: ${s.gpu || "no GPU named"}; composited ${s.compositing || "?"}; first frame ${s.firstFrameS ?? "—"} s, all built ${s.allBuiltS ?? "—"} s; ` +
      `${s.match?.fps ?? "—"} fps (p99 ${s.match?.p99Ms ?? "—"} ms), panel ${s.panel?.fps ?? "—"}, pause ${s.pause?.fps ?? "—"}; GPU ${s.gpuMs ?? "—"} ms at ${s.drawn || "?"}`,
  );
  for (const e of s.gpuErrors.slice(0, 3)) console.log(`    GPU process: ${e}`);
  for (const w of wrong) console.log(`    ${w}`);
  return run.posts.some((p) => p.stage === "first-frame") ? s : null;
}

try {
  for (const c of configs) {
    console.log(`${c.name}: ${c.args.join(" ") || "(the app's own switches)"}${c.highPerformance ? " + the high-performance GPU preference" : ""}`);
    if (c.highPerformance) await setGpuPreference(exeWin, "high-performance");
    try {
      const cold = args.includes("--warm") ? null : await runOnce(c, true);
      const warm = await runOnce(c, false);
      rows.push({ name: c.name, switches: [...c.args.filter((a) => a !== "--gpu=bare"), ...(c.highPerformance ? ["GpuPreference=2"] : [])].join(" "), cold, warm });
    } finally {
      if (c.highPerformance) await clearGpuPreference(exeWin);
    }
    await Bun.write(TABLE, `${matrixTable(rows)}\n`);
    await Bun.write(REPORTS, `${JSON.stringify(reports, null, 1)}\n`);
  }
} finally {
  const left = await unstageApp(target, scratch);
  if (left) console.log(left);
}
console.log(`\n${matrixTable(rows)}\n\n${TABLE}, ${REPORTS}`);
