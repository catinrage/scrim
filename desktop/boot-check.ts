/**
 * Time the installed desktop app's boot on Windows, from WSL (`bun run desktop:check [--cold]`): serve a report route
 * on PORT (default 4466), start %USERPROFILE%\EchoStrike\EchoStrike.exe with a throwaway profile
 * (C:\Temp\echo-desktop-bench; --cold wipes it first: nothing in Chromium's GPU caches) and `--boot-report`
 * (desktop/boot-report.ts), and print what the app posts: the GPU (its renderer string), the time to the first frame,
 * every program built. Its screenshot goes to out/desktop/boot-shot.png, every report (in full) to
 * out/desktop/boot-report.json. The check fails (exit code 1) when a shader program failed to build or to draw, a GL
 * error was raised, or the app stopped on its error screen (the boot report's problems: defect K4) — and when the app
 * never reported.
 *
 *   bun desktop/boot-check.ts [--cold] [--dev[=URL|PORT]] [--query=map=dust-yard]
 *
 * The app quits by itself once done; at the end (or after BENCH_TIMEOUT s, default 360) whatever is left of the
 * processes started with the throwaway profile is stopped — no other Echo Strike window is touched.
 */
import { mkdir, rm } from "node:fs/promises";
import { bootProblems, type GlErrorReport, type ProgramFailureReport } from "../src/client/boot/timeline";
import { appProcesses, EXE_NAME, installDir, powershell } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
/** Options passed on to the app (desktop/args.ts): the dev server instead of the bundled build, game URL options. */
const appArgs = args.filter((a) => a === "--dev" || a.startsWith("--dev=") || a.startsWith("--query="));
const port = Number(process.env.PORT ?? 4466);
const timeoutS = Number(process.env.BENCH_TIMEOUT ?? 360);
const PROFILE_WIN = "C:\\Temp\\echo-desktop-bench";
const PROFILE_WSL = "/mnt/c/Temp/echo-desktop-bench";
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
    readonly firstFrame: number;
    readonly allDoneMs: number | null;
    readonly slowest: readonly ProgramRow[];
    readonly failed?: number;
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
  /** The error screen's text (stage "fatal"). */
  readonly fatal?: string;
}

const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);

const dir = await installDir();
const exe = `${dir.win}\\${EXE_NAME}`;
if (!(await Bun.file(`${dir.wsl}/${EXE_NAME}`).exists())) {
  console.error(`no ${exe}: run \`bun run desktop:build && bun run desktop:install\` first`);
  process.exit(1);
}
const stopApp = (): Promise<unknown> =>
  powershell(`${appProcesses(exe, "echo-desktop-bench")} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`).catch((err: unknown) =>
    console.log(`could not stop the app: ${err instanceof Error ? err.message : String(err)}`),
  );

const posts: Post[] = [];
/** What went wrong, a line each: the last report's problems (each report repeats the ones before it), a stop, no report. */
let problems: string[] = [];
let reported = false;
let finish: () => void = () => {};
const finished = new Promise<void>((resolve) => (finish = resolve));

function print(p: Post): void {
  const r = p.report;
  if (r) problems = bootProblems(r);
  if (p.stage === "fatal") {
    console.log(`the app stopped on its error screen:\n${(p.fatal ?? "").trim()}`);
    if (problems.length === 0) problems = ["the app stopped on its error screen"];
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
    problems = [...problems, "the app never built every program (timeout)"];
  }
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
if (cold) await rm(PROFILE_WSL, { recursive: true, force: true });
console.log(`${cold ? "cold start (a fresh profile)" : "start (the profile as the last run left it)"}: ${exe}`);
const app = Bun.spawn([`${dir.wsl}/${EXE_NAME}`, `--profile=${PROFILE_WIN}`, `--boot-report=http://localhost:${port}/report`, ...appArgs], {
  cwd: dir.wsl,
  stdout: "ignore",
  stderr: "ignore",
});
const timer = setTimeout(() => {
  console.log(`no report after ${timeoutS} s`);
  finish();
}, timeoutS * 1000);
await Promise.race([finished, app.exited.then(() => reported || console.log(`the app quit before it reported (exit ${app.exitCode}); see ${PROFILE_WIN}\\main.log`))]);
if (!reported) problems = [...problems, "the app never reported"];
clearTimeout(timer);
await Promise.race([app.exited, Bun.sleep(QUIT_GRACE_MS)]);
await stopApp();
server.stop(true);
await Bun.write(REPORTS, `${JSON.stringify(posts, null, 2)}\n`);
for (const line of problems) console.log(`PROBLEM: ${line}`);
if (problems.length > 0) process.exitCode = 1;
