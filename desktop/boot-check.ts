/**
 * Check the desktop app's boot and how it presents, on Windows, from WSL (`bun run desktop:check [--cold]`): one test
 * run (desktop/boot-run.ts) of the app with a throwaway profile (--cold wipes it first: nothing in Chromium's GPU
 * caches), and what it posted (desktop/boot-report.ts) in print — the GPU (its renderer string), the time to the
 * first frame, every program built, the frame rate in the match and under the menus beside the display's refresh
 * rate, the GPU's time per frame, how Chromium composites the window — and what the app logged. Its screenshot goes
 * to out/desktop/boot-shot.png, every report (in full, with Electron's GPU info and the text of chrome://gpu) to
 * out/desktop/boot-report.json.
 *
 * The check fails (exit 1) unless the app drew a first frame, built every program, and presents as fast as its GPU
 * draws: under PRESENT_SHARE of the display's refresh with the GPU idle most of each frame is a failure
 * (desktop/frames.ts) — the app is presenting through something slow —, and so is Chromium compositing the window
 * in software. It fails too when a shader program failed to build or to draw, a GL error was raised, or the app
 * stopped on its error screen (the boot report's problems: src/client/boot/timeline.ts `bootProblems`, defect K4).
 *
 *   bun desktop/boot-check.ts [--cold] [--window=maximized|fullscreen|WxH] [--dev[=URL|PORT]] [--query=map=dust-yard]
 *                             [--gpu=vulkan|default] [--boot-trace[=CATEGORIES]] [<Chromium switches>]
 *
 * The run is of a match (the app by itself opens on its main menu): `menu=0` joins its `--query` unless that names
 * the menu itself (boot-run.ts `matchArgs`). `--query=menu=1` boots the menu instead, to look at it: its frames under
 * a match's menus are then not there to count.
 *
 * Everything but `--cold` and `--window` goes to the app as it is: its own options (desktop/args.ts) and Chromium's
 * switches (`--use-angle=d3d11` runs it on another backend). `--boot-trace` records a Chromium trace of the frames
 * counted in the match (boot-trace.json in the profile). `--query=join=ws://host:port --boot-net=20` joins a server
 * instead and says how that goes for 20 s (no frames are counted; desktop/net-check.ts checks two apps in one match).
 *
 * Which app: the check app (`bun run desktop:build:check` packages it into release/check/Scrim-win32-x64: the debug
 * harness the check reads the page by is in its page — a release, the installed app, has none, and says so at once:
 * src/core/debug-gate.ts), or with SCRIM_BOOT_APP_DIR=<folder> another packaged app. The folder is named as Windows or
 * as WSL names it. One on WSL's own file system is first copied to the scratch folder,
 * and the copy is what runs (it is removed afterwards).
 *
 * The profile is the throwaway one whichever app runs, so a check never opens the profile the game is played with
 * (nor moves it: profile-move.ts). The run's window stays above the others and never takes the keyboard (window.ts).
 * The app quits by itself once done; at the end (or after SCRIM_BOOT_TIMEOUT s, default 360) whatever is left of the
 * processes started with the throwaway profile is stopped — no other Scrim window is touched. SCRIM_BOOT_SCRATCH
 * names the scratch folder under C:\Temp (default scrim-boot-check), SCRIM_BOOT_PORT the report's port (4466): two
 * checks at once need their own.
 */
import { mkdir } from "node:fs/promises";
import { locateApp, runApp, scratchOf, stageApp, testWindow, unstageApp, type Post } from "./boot-run";
import { frameLines, NO_FRAMES, problems, setupLines, summarise } from "./run-summary";
import { EXE_NAME } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
const window = args.find((a) => a.startsWith("--window="))?.slice("--window=".length);
/**
 * Everything else goes to the app as it is: its own options (desktop/args.ts: `--dev`, `--query=…`, `--gpu=…`,
 * `--boot-trace`) and Chromium's switches (`--use-angle=d3d11`).
 */
const appArgs = args.filter((a) => a !== "--cold" && a !== "--" && !a.startsWith("--window="));
const port = Number(process.env.SCRIM_BOOT_PORT ?? 4466);
const timeoutS = Number(process.env.SCRIM_BOOT_TIMEOUT ?? 360);
/** The folder under C:\Temp everything a check leaves on Windows is in (its name marks the check's processes). */
const scratch = scratchOf(process.env.SCRIM_BOOT_SCRATCH ?? "scrim-boot-check");
const SHOT = "out/desktop/boot-shot.png";
const REPORTS = "out/desktop/boot-report.json";

const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);

/** Say why there is nothing to check, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

/** The last line said of the server the page joined (a `--boot-net` run). */
let netLine = "";

function print(p: Post): void {
  const r = p.report;
  if (p.stage === "fatal") {
    console.log(`the app stopped on its error screen:\n${(p.fatal ?? "").trim()}`);
  } else if (p.stage === "first-frame" && r) {
    console.log(`renderer: ${r.gl.renderer} (${r.gl.vendor}), parallel compile ${r.gl.parallelCompile ? "on" : "off"}`);
    console.log(`app: ${p.mode === "dev" ? `the dev server (${p.url})` : "the bundled build"}, build ${p.build}, Electron ${p.electron} (Chromium ${p.chrome}), ANGLE backend "${p.angle}", ready ${secs(p.appReadyMs)} after its start`);
    console.log(`  switches: ${p.switches || "none"}`);
    console.log(`first frame: ${secs(r.firstFrameMs)} after the page's start, ${secs(p.sinceLaunchMs)} after the app's; ${r.programs.firstFrame} programs for it`);
    console.log(`  steps: ${[...r.steps].sort((a, b) => b.ms - a.ms).slice(0, 6).map((s) => `${s.name} ${secs(s.ms)}`).join(", ")}; long tasks ${r.longTasks.count}, ${secs(r.longTasks.totalMs)}, longest ${secs(r.longTasks.maxMs)}`);
    console.log(`localStorage: run #${p.storageRuns} in this profile`);
  } else if (p.stage === "all" && r) {
    const q = r.programs;
    console.log(`all programs built: ${q.ready}/${q.total} at ${secs(q.allDoneMs)} after the page's start, ${secs(p.sinceLaunchMs)} after the app's`);
    console.log(`  ${q.probed ?? 0} drew once as they were built, ${q.failed ?? 0} failed; built after the first frame (during play): ${q.afterFirstFrame ?? "?"}`);
    for (const s of q.slowest.slice(0, 8)) console.log(`  ${s.label.padEnd(30)} ${secs(s.ms).padStart(8)}${s.firstFrame ? "  first frame" : ""}`);
  } else if (p.stage === "frames") {
    for (const l of frameLines(summarise([p]))) console.log(l);
    if (p.trace) console.log(`  trace: ${p.trace}`);
  } else if (p.stage === "shot") {
    console.log(`screenshot: ${SHOT} (${p.size?.width}×${p.size?.height})`);
  } else if (p.stage === "gpu") {
    for (const l of setupLines(summarise([p]))) console.log(l);
  } else if (p.stage === "net") {
    // (A run with `--boot-net`, of a page that joined a server: said as it changes, not at every post.)
    const s = p.status as { readonly screen?: string; readonly server?: string | null; readonly mode?: string; readonly map?: string; readonly you?: number; readonly players?: readonly string[]; readonly failure?: { readonly title: string; readonly message: string } | null } | null | undefined;
    const line = !s ? "net: the page says nothing of its server" : s.failure ? `net: ${s.screen} — ${s.failure.title}: ${s.failure.message}` : `net: ${s.screen} on ${s.server ?? "no server"} (${s.mode} on ${s.map}), soldier ${s.you}; players ${(s.players ?? []).join(", ") || "none"}`;
    if (line !== netLine) console.log(line);
    netLine = line;
  } else if (p.stage === "timeout") {
    console.log(`the app gave up waiting: first frame ${secs(r?.firstFrameMs)}, ${r?.programs.ready ?? 0}/${r?.programs.total ?? 0} programs built`);
  }
}

if (window !== undefined && !testWindow(window)) giveUp(`--window: "${window}" is not maximized, fullscreen or WIDTHxHEIGHT`);
const target = await locateApp(process.env.SCRIM_BOOT_APP_DIR, scratch);
if (typeof target === "string") giveUp(target);
await mkdir("out/desktop", { recursive: true });
await stageApp(target, scratch);
if (target.copyOf) console.log(`${target.copyOf} is on WSL's file system: copied to ${scratch.appCopy.win}, where it runs from`);
console.log(`${cold ? "cold start (a fresh profile)" : "start (the profile as the last run left it)"}: ${target.dir.win}\\${EXE_NAME}${appArgs.length > 0 ? ` ${appArgs.join(" ")}` : ""}`);
const run = await runApp({
  app: target.dir,
  scratch,
  cold,
  port,
  timeoutS,
  args: appArgs,
  window: window === undefined ? null : testWindow(window),
  onPost: async (p) => {
    if (p.stage === "shot" && p.png) await Bun.write(SHOT, Buffer.from(p.png, "base64"));
    print(p);
  },
});
if (run.ended) console.log(run.ended);
const left = await unstageApp(target, scratch);
if (left) console.log(left);

console.log(`the app's log (${scratch.profile.win}\\main.log):${run.log.length === 0 ? " nothing" : ""}`);
for (const l of run.log) console.log(`  ${l}`);
await Bun.write(REPORTS, `${JSON.stringify(run.posts, null, 2)}\n`);
// A run asked to stay off the screen (`--boot-offscreen`) counts no frames: its boot alone is judged. Nor does one
// that says how its join goes instead (`--boot-net`); a join that failed is what is wrong with that one.
const bootOnly = appArgs.includes("--boot-offscreen") || appArgs.some((a) => a === "--boot-net" || a.startsWith("--boot-net="));
const refused = run.posts.findLast((p) => p.stage === "net")?.status as { readonly failure?: { readonly title: string } | null } | null | undefined;
const wrong = [...problems(run.posts).filter((w) => !bootOnly || w !== NO_FRAMES), ...(refused?.failure ? [`the join failed (${refused.failure.title})`] : [])];
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exitCode = 1;
} else console.log(`ok: a first frame, every program built, the window composited on the GPU${bootOnly ? " (off the screen: no frames counted)" : " and presented as fast as it draws"}`);
