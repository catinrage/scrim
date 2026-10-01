/**
 * Time the desktop app's boot on Windows, from WSL (`bun run desktop:check [--cold]`): serve a report route on
 * SCRIM_BOOT_PORT (default 4466), start the app with a throwaway profile (C:\Temp\scrim-boot-check\profile; --cold
 * wipes it first: nothing in Chromium's GPU caches) and `--boot-report` (desktop/boot-report.ts), and print what the
 * app posts — the GPU (its renderer string), the time to the first frame, every program built — and what it logged.
 * Its screenshot goes to out/desktop/boot-shot.png, every report (in full) to out/desktop/boot-report.json. The
 * check fails (exit 1) unless the app drew a first frame and built every program — and when a shader program failed
 * to build or to draw, a GL error was raised, or the app stopped on its error screen (the boot report's problems:
 * src/client/boot/timeline.ts `bootProblems`, defect K4).
 *
 *   bun desktop/boot-check.ts [--cold] [--dev[=URL|PORT]] [--query=map=dust-yard]
 *
 * Which app: the installed one (%USERPROFILE%\Scrim\Scrim.exe), or with SCRIM_BOOT_APP_DIR=<folder> a packaged app
 * that is not installed — `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64` right after `bun run desktop:build`. The
 * folder is named as Windows or as WSL names it. One on WSL's own file system is first copied to
 * C:\Temp\scrim-boot-check\app, and the copy is what runs (it is removed afterwards): Windows reaches WSL's files as
 * a network share, slow to start a 250 MB exe from and not where an installed app runs.
 *
 * The profile is the throwaway one whichever app runs, so a check never opens the profile the game is played with
 * (nor moves it: profile-move.ts). The app quits by itself once done; at the end (or after SCRIM_BOOT_TIMEOUT s,
 * default 360) whatever is left of the processes started with the throwaway profile is stopped — no other Scrim
 * window is touched.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { bootProblems, type GlErrorReport, type ProgramFailureReport } from "../src/client/boot/timeline";
import { appProcesses, bothPaths, EXE_NAME, installDir, onWindowsDrive, PACKAGED_DIR, powershell, type WinPath } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
/** Options passed on to the app (desktop/args.ts): the dev server instead of the bundled build, game URL options. */
const appArgs = args.filter((a) => a === "--dev" || a.startsWith("--dev=") || a.startsWith("--query="));
const port = Number(process.env.SCRIM_BOOT_PORT ?? 4466);
const timeoutS = Number(process.env.SCRIM_BOOT_TIMEOUT ?? 360);
/** What only a check's processes have on their command line: the folder everything a check leaves on Windows is in. */
const SCRATCH = "scrim-boot-check";
const PROFILE: WinPath = { win: `C:\\Temp\\${SCRATCH}\\profile`, wsl: `/mnt/c/Temp/${SCRATCH}/profile` };
const APP_COPY: WinPath = { win: `C:\\Temp\\${SCRATCH}\\app`, wsl: `/mnt/c/Temp/${SCRATCH}/app` };
/** The app's own log, in its profile. */
const APP_LOG = `${PROFILE.wsl}/main.log`;
const SHOT = "out/desktop/boot-shot.png";
const REPORTS = "out/desktop/boot-report.json";
/** How long the app may take to quit by itself once it has reported (ms). */
const QUIT_GRACE_MS = 10_000;

interface ProgramRow {
  readonly label: string;
  readonly ms: number;
  readonly firstFrame: boolean;
}

interface Report {
  readonly gl: { readonly renderer: string; readonly vendor: string; readonly parallelCompile: boolean };
  readonly firstFrameMs: number | null;
  readonly steps: readonly { readonly name: string; readonly startMs: number; readonly ms: number }[];
  readonly longTasks: { readonly count: number; readonly totalMs: number; readonly maxMs: number };
  readonly programs: {
    readonly total: number;
    readonly ready: number;
    readonly failed?: number;
    readonly firstFrame: number;
    readonly allDoneMs: number | null;
    readonly slowest: readonly ProgramRow[];
    /** Programs that drew once as they were built (the probe), and those built after the first frame (in play). */
    readonly probed?: number;
    readonly afterFirstFrame?: number;
  };
  readonly failures?: readonly ProgramFailureReport[];
  readonly glErrors?: readonly GlErrorReport[];
  readonly fatal?: string | null;
}

interface Post {
  readonly stage: string;
  readonly report?: Report | null;
  readonly sinceLaunchMs?: number | null;
  readonly appReadyMs?: number;
  readonly storageRuns?: number;
  readonly electron?: string;
  readonly chrome?: string;
  readonly angle?: string;
  readonly build?: string;
  readonly mode?: string;
  readonly url?: string;
  readonly png?: string;
  readonly size?: { readonly width: number; readonly height: number };
  /** The error screen's text (stage "fatal": the app stopped). */
  readonly fatal?: string;
}

const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The app's log as it is now (nothing before it has one). */
async function appLog(): Promise<Uint8Array> {
  const file = Bun.file(APP_LOG);
  return (await file.exists()) ? file.bytes() : new Uint8Array(0);
}

/** Say why there is nothing to check, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

/**
 * The app to check, and for one that must be copied to a Windows drive first, where it is copied from:
 * SCRIM_BOOT_APP_DIR's, else the installed one.
 */
async function locate(): Promise<{ readonly dir: WinPath; readonly copyOf: string | null }> {
  const given = process.env.SCRIM_BOOT_APP_DIR;
  if (!given) {
    const dir = await installDir();
    if (!existsSync(`${dir.wsl}/${EXE_NAME}`)) {
      giveUp(`no ${dir.win}\\${EXE_NAME}: run \`bun run desktop:build && bun run desktop:install\` first — or check the packaged app without installing it: SCRIM_BOOT_APP_DIR=${PACKAGED_DIR} bun run desktop:check`);
    }
    return { dir, copyOf: null };
  }
  const dir = await bothPaths(given);
  if (!existsSync(`${dir.wsl}/${EXE_NAME}`)) giveUp(`no ${EXE_NAME} in ${given} (SCRIM_BOOT_APP_DIR): \`bun run desktop:build\` packages ${PACKAGED_DIR}/`);
  return onWindowsDrive(dir.win) ? { dir, copyOf: null } : { dir: APP_COPY, copyOf: dir.wsl };
}

const target = await locate();
const exe = `${target.dir.win}\\${EXE_NAME}`;
const stopApp = (): Promise<unknown> =>
  powershell(`${appProcesses(exe, SCRATCH)} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`).catch((err: unknown) => console.log(`could not stop the app: ${reason(err)}`));

const posts: Post[] = [];
let reported = false;
let finish: () => void = () => {};
const finished = new Promise<void>((resolve) => (finish = resolve));

function print(p: Post): void {
  const r = p.report;
  if (p.stage === "fatal") {
    console.log(`the app stopped on its error screen:\n${(p.fatal ?? "").trim()}`);
  } else if (p.stage === "first-frame" && r) {
    console.log(`renderer: ${r.gl.renderer} (${r.gl.vendor}), parallel compile ${r.gl.parallelCompile ? "on" : "off"}`);
    console.log(`app: ${p.mode === "dev" ? `the dev server (${p.url})` : "the bundled build"}, build ${p.build}, Electron ${p.electron} (Chromium ${p.chrome}), ANGLE backend "${p.angle}", ready ${secs(p.appReadyMs)} after its start`);
    console.log(`first frame: ${secs(r.firstFrameMs)} after the page's start, ${secs(p.sinceLaunchMs)} after the app's; ${r.programs.firstFrame} programs for it`);
    console.log(`  steps: ${[...r.steps].sort((a, b) => b.ms - a.ms).slice(0, 6).map((s) => `${s.name} ${secs(s.ms)}`).join(", ")}; long tasks ${r.longTasks.count}, ${secs(r.longTasks.totalMs)}, longest ${secs(r.longTasks.maxMs)}`);
    console.log(`localStorage: run #${p.storageRuns} in this profile`);
  } else if (p.stage === "all" && r) {
    const q = r.programs;
    console.log(`all programs built: ${q.ready}/${q.total} at ${secs(q.allDoneMs)} after the page's start, ${secs(p.sinceLaunchMs)} after the app's`);
    console.log(`  ${q.probed ?? 0} drew once as they were built, ${q.failed ?? 0} failed; built after the first frame (during play): ${q.afterFirstFrame ?? "?"}`);
    for (const s of q.slowest.slice(0, 8)) console.log(`  ${s.label.padEnd(30)} ${secs(s.ms).padStart(8)}${s.firstFrame ? "  first frame" : ""}`);
  } else if (p.stage === "shot") {
    console.log(`screenshot: ${SHOT} (${p.size?.width}×${p.size?.height})`);
  } else if (p.stage === "timeout") {
    console.log(`the app gave up waiting: first frame ${secs(r?.firstFrameMs)}, ${r?.programs.ready ?? 0}/${r?.programs.total ?? 0} programs built`);
  }
}

/**
 * What is wrong with the run, as the app reported it ([] for a first frame, every program built, none failed and no
 * GL error): the app stopped on its error screen; no first frame; programs not built; and what its last boot report
 * says failed (each report repeats the ones before it).
 */
function problems(): string[] {
  const out: string[] = [];
  if (posts.some((p) => p.stage === "fatal")) out.push("the app stopped on its error screen");
  if (!posts.some((p) => p.stage === "first-frame")) out.push("no first frame");
  const all = posts.find((p) => p.stage === "all")?.report?.programs;
  if (!all) out.push("not every program was built");
  else if ((all.failed ?? 0) > 0 || all.ready < all.total) out.push(`${all.total - all.ready} of ${all.total} programs were not built`);
  const last = posts.findLast((p) => p.report)?.report;
  return [...out, ...bootProblems(last)];
}

const server = Bun.serve({
  port,
  hostname: "0.0.0.0",
  routes: {
    "/report": {
      POST: async (req) => {
        let body: Post;
        try {
          body = (await req.json()) as Post;
        } catch {
          return new Response("bad json", { status: 400 });
        }
        if (body.stage === "shot" && body.png) await Bun.write(SHOT, Buffer.from(body.png, "base64"));
        posts.push({ ...body, png: undefined });
        print(body);
        if (body.stage === "done" || body.stage === "timeout") {
          reported = true;
          finish();
        }
        return new Response("ok");
      },
    },
  },
  development: false,
});

await mkdir("out/desktop", { recursive: true });
await stopApp();
if (cold) await rm(PROFILE.wsl, { recursive: true, force: true });
if (target.copyOf) {
  await rm(APP_COPY.wsl, { recursive: true, force: true });
  await cp(target.copyOf, APP_COPY.wsl, { recursive: true });
  console.log(`${target.copyOf} is on WSL's file system: copied to ${APP_COPY.win}, where it runs from`);
}
// What the app's log holds before this run: what comes after it is this run's.
const logged = (await appLog()).length;
console.log(`${cold ? "cold start (a fresh profile)" : "start (the profile as the last run left it)"}: ${exe}`);
const app = Bun.spawn([`${target.dir.wsl}/${EXE_NAME}`, `--profile=${PROFILE.win}`, `--boot-report=http://localhost:${port}/report`, ...appArgs], {
  cwd: target.dir.wsl,
  stdout: "ignore",
  stderr: "ignore",
});
const timer = setTimeout(() => {
  console.log(`no report after ${timeoutS} s`);
  finish();
}, timeoutS * 1000);
await Promise.race([finished, app.exited.then(() => reported || console.log(`the app quit before it reported (exit ${app.exitCode})`))]);
clearTimeout(timer);
await Promise.race([app.exited, Bun.sleep(QUIT_GRACE_MS)]);
await stopApp();
server.stop(true);
if (target.copyOf) await rm(APP_COPY.wsl, { recursive: true, force: true }).catch((err: unknown) => console.log(`could not remove ${APP_COPY.win}: ${reason(err)}`));

// The log starts afresh once it has grown large: then all of it is this run's.
const log = await appLog();
const lines = new TextDecoder().decode(log.length >= logged ? log.subarray(logged) : log).split("\n").filter((l) => l.trim() !== "");
console.log(`the app's log (${PROFILE.win}\\main.log):${lines.length === 0 ? " nothing" : ""}`);
for (const l of lines) console.log(`  ${l}`);
await Bun.write(REPORTS, `${JSON.stringify(posts, null, 2)}\n`);
const wrong = problems();
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exitCode = 1;
} else console.log("ok: a first frame, and every program built");
