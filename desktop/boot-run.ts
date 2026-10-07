/**
 * One test run of the desktop app on Windows, from WSL (desktop/boot-check.ts runs one and judges it;
 * desktop/gpu-matrix.ts runs one per GPU configuration): serve the report route, start the app with a throwaway
 * profile and `--boot-report` (desktop/boot-report.ts), collect what it posts and what it logged, and stop whatever
 * is left of it.
 *
 * Everything a run leaves on Windows is under one scratch folder, C:\Temp\<scratch>: the profile, and the copy of an
 * app that had to be brought from WSL's file system. The folder's name is also what marks the run's processes (it is
 * on their command line, in the profile's path), so stopping them never touches another Scrim window — nor the run
 * of another scratch folder.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import type { GlErrorReport, ProgramFailureReport } from "../src/client/boot/timeline";
import type { FrameReport } from "./frame-report";
import type { SoundRun } from "./sound-report";
import type { WindowState } from "./window-state";
import { appProcesses, bothPaths, CHECK_PACKAGED_DIR, EXE_NAME, onWindowsDrive, PACKAGED_DIR, powershell, type WinPath } from "./windows";

/** How much sooner than the run's own timeout the app gives up waiting for its programs (s). */
const APP_GIVES_UP_S = 20;
/** How long the app may take to quit by itself once it has reported (ms). */
const QUIT_GRACE_MS = 10_000;

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export interface ProgramRow {
  readonly label: string;
  readonly ms: number;
  readonly firstFrame: boolean;
}

export interface Report {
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

/** What the app posts (desktop/boot-report.ts), stage by stage. */
export interface Post extends Partial<FrameReport> {
  readonly stage: string;
  readonly report?: Report | null;
  readonly sinceLaunchMs?: number | null;
  readonly appReadyMs?: number;
  readonly storageRuns?: number;
  readonly electron?: string;
  readonly chrome?: string;
  readonly angle?: string;
  readonly switches?: string;
  readonly build?: string;
  readonly mode?: string;
  readonly url?: string;
  readonly png?: string;
  readonly size?: { readonly width: number; readonly height: number };
  /** The error screen's text (stage "fatal": the app stopped). */
  readonly fatal?: string;
  /** The "gpu" stage: Electron's GPU info, its feature status, the text of chrome://gpu. */
  readonly info?: unknown;
  readonly features?: unknown;
  readonly page?: string;
  /** The "net" stage (desktop/net-report.ts): what the page says of the server it joined, and when (the app's clock, epoch ms). */
  readonly status?: Readonly<Record<string, unknown>> | null;
  readonly at?: number;
  /** The "sound" stage (desktop/sound-report.ts): what the page's meter kept of its scripted minute. */
  readonly sound?: SoundRun;
}

/** The folders of a scratch name: the throwaway profile, and where an app from WSL's file system is copied to. */
export interface Scratch {
  readonly name: string;
  readonly profile: WinPath;
  readonly appCopy: WinPath;
}

export function scratchOf(name: string): Scratch {
  const at = (leaf: string): WinPath => ({ win: `C:\\Temp\\${name}\\${leaf}`, wsl: `/mnt/c/Temp/${name}/${leaf}` });
  return { name, profile: at("profile"), appCopy: at("app") };
}

/**
 * Where a run's window opens, from `maximized`, `fullscreen` or `WIDTHxHEIGHT` (the window's saved state, as the app
 * reads it from its profile: desktop/window-state.ts); null for anything else.
 */
export function testWindow(raw: string): WindowState | null {
  const size = /^(\d+)x(\d+)$/.exec(raw);
  if (size) return { x: 40, y: 40, width: Number(size[1]), height: Number(size[2]), maximized: false, fullScreen: false };
  if (raw !== "maximized" && raw !== "fullscreen") return null;
  return { x: 40, y: 40, width: 1280, height: 720, maximized: raw === "maximized", fullScreen: raw === "fullscreen" };
}

/** The app a run starts, and for one that must be copied to a Windows drive first, where it is copied from. */
export interface AppTarget {
  readonly dir: WinPath;
  readonly copyOf: string | null;
}

/**
 * The app to run: the folder given (SCRIM_BOOT_APP_DIR: a packaged app that is not installed, named as Windows or as
 * WSL names it), else the check app (`bun run desktop:build:check`: CHECK_PACKAGED_DIR). One on WSL's own file system
 * runs from a copy in the scratch folder: Windows reaches WSL's files as a network share, slow to start a 250 MB exe
 * from and not where an installed app runs.
 * A string says why there is no app to run.
 */
export async function locateApp(given: string | undefined, scratch: Scratch): Promise<AppTarget | string> {
  // (By default the check app: a release — the installed one, release/Scrim-win32-x64 — has no debug harness for a
  // check to read its page by: src/core/debug-gate.ts.)
  if (!given) {
    if (existsSync(`${CHECK_PACKAGED_DIR}/${EXE_NAME}`)) given = CHECK_PACKAGED_DIR;
    else return `no ${CHECK_PACKAGED_DIR}/${EXE_NAME}: run \`bun run desktop:build:check\` first (a check app: the debug harness in its page — the installed app, a release, has none)`;
  }
  const dir = await bothPaths(given);
  if (!existsSync(`${dir.wsl}/${EXE_NAME}`)) return `no ${EXE_NAME} in ${given} (SCRIM_BOOT_APP_DIR): \`bun run desktop:build:check\` packages ${CHECK_PACKAGED_DIR}/ (\`bun run desktop:build\`, a release: ${PACKAGED_DIR}/)`;
  return onWindowsDrive(dir.win) ? { dir, copyOf: null } : { dir: scratch.appCopy, copyOf: dir.wsl };
}

/** Bring an app from WSL's file system to the scratch folder, where it runs from (nothing to do for one on a Windows drive). */
export async function stageApp(target: AppTarget, scratch: Scratch): Promise<void> {
  if (!target.copyOf) return;
  await rm(scratch.appCopy.wsl, { recursive: true, force: true });
  await cp(target.copyOf, scratch.appCopy.wsl, { recursive: true });
}

/** Remove the copy stageApp made; a string says why it is still there. */
export async function unstageApp(target: AppTarget, scratch: Scratch): Promise<string | null> {
  if (!target.copyOf) return null;
  return rm(scratch.appCopy.wsl, { recursive: true, force: true }).then(
    () => null,
    (err: unknown) => `could not remove ${scratch.appCopy.win}: ${reason(err)}`,
  );
}

export interface RunOptions {
  /** The app's folder, on a Windows drive. */
  readonly app: WinPath;
  readonly scratch: Scratch;
  /** Wipe the profile first: nothing in Chromium's GPU caches. */
  readonly cold: boolean;
  readonly port: number;
  readonly timeoutS: number;
  /** The app's options and Chromium's switches for this run. */
  readonly args: readonly string[];
  /** Where the window opens (written to the profile as the window's saved state), or null: where the profile says. */
  readonly window: WindowState | null;
  /**
   * Hears each post as it arrives (its screenshot's bytes still in it). What it gives back, when that is an object, is
   * the post's answer, as JSON (a "net" post's: desktop/net-report.ts); anything else, a plain "ok".
   */
  readonly onPost?: (post: Post) => unknown;
  /** Keep every post but the "net" ones (hundreds in a long run: whoever hears them keeps what it needs). */
  readonly dropNet?: boolean;
}

export interface RunResult {
  /** Every post, in order (without the screenshot's bytes). */
  readonly posts: readonly Post[];
  /** The app reported to the end ("done" or "timeout"). */
  readonly reported: boolean;
  /** What the app's main process logged during the run. */
  readonly log: readonly string[];
  /** Why the run ended early, if it did. */
  readonly ended: string | null;
}

/** Stop what is left of a scratch folder's runs of an app. */
export function stopRuns(exeWin: string, scratch: Scratch): Promise<string | null> {
  return powershell(`${appProcesses(exeWin, scratch.name)} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`).then(
    () => null,
    (err: unknown) => `could not stop the app: ${reason(err)}`,
  );
}

/**
 * The app's options for a test run, which is of a match (its frames are counted in one, under its menus): the game's
 * URL options say so — `menu=0` joins the run's `--query` unless it names the menu itself. (The app by itself opens on
 * its main menu: src/ui/shell/gate.ts.)
 */
export function matchArgs(args: readonly string[]): string[] {
  const at = args.findIndex((a) => a.startsWith("--query="));
  if (at < 0) return [...args, "--query=menu=0"];
  const query = args[at]!.slice("--query=".length).replace(/^\?/, "");
  if (new URLSearchParams(query).has("menu")) return [...args];
  return args.map((a, i) => (i === at ? `--query=${query === "" ? "" : `${query}&`}menu=0` : a));
}

export async function runApp(o: RunOptions): Promise<RunResult> {
  const exeWin = `${o.app.win}\\${EXE_NAME}`;
  const logFile = `${o.scratch.profile.wsl}/main.log`;
  const appLog = async (): Promise<Uint8Array> => {
    const file = Bun.file(logFile);
    return (await file.exists()) ? file.bytes() : new Uint8Array(0);
  };
  const posts: Post[] = [];
  let reported = false;
  let finish: () => void = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const server = Bun.serve({
    port: o.port,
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
          if (body.stage !== "net" || !o.dropNet) posts.push({ ...body, png: undefined });
          const answer: unknown = await o.onPost?.(body);
          if (body.stage === "done" || body.stage === "timeout") {
            reported = true;
            finish();
          }
          return answer !== null && typeof answer === "object" ? Response.json(answer) : new Response("ok");
        },
      },
    },
    development: false,
  });
  let ended: string | null = null;
  try {
    await stopRuns(exeWin, o.scratch);
    if (o.cold) await rm(o.scratch.profile.wsl, { recursive: true, force: true });
    if (o.window) {
      await mkdir(o.scratch.profile.wsl, { recursive: true });
      await Bun.write(`${o.scratch.profile.wsl}/window-state.json`, `${JSON.stringify(o.window, null, 2)}\n`);
    }
    // What the app's log holds before this run: what comes after it is this run's.
    const logged = (await appLog()).length;
    // The app gives up a little before this side does, so its last report (what it had got to) still arrives.
    const own = [`--profile=${o.scratch.profile.win}`, `--boot-report=http://localhost:${o.port}/report`, `--boot-timeout=${Math.max(1, o.timeoutS - APP_GIVES_UP_S)}`];
    const app = Bun.spawn([`${o.app.wsl}/${EXE_NAME}`, ...own, ...matchArgs(o.args)], {
      cwd: o.app.wsl,
      stdout: "ignore",
      stderr: "ignore",
    });
    const timer = setTimeout(() => {
      ended = `no report after ${o.timeoutS} s`;
      finish();
    }, o.timeoutS * 1000);
    await Promise.race([
      finished,
      app.exited.then(() => {
        if (!reported) ended = `the app quit before it reported (exit ${app.exitCode})`;
      }),
    ]);
    clearTimeout(timer);
    await Promise.race([app.exited, Bun.sleep(QUIT_GRACE_MS)]);
    const stuck = await stopRuns(exeWin, o.scratch);
    if (stuck) ended = ended ?? stuck;
    // The log starts afresh once it has grown large: then all of it is this run's.
    const log = await appLog();
    const text = new TextDecoder().decode(log.length >= logged ? log.subarray(logged) : log);
    return { posts, reported, log: text.split("\n").filter((l) => l.trim() !== ""), ended };
  } finally {
    await server.stop(true);
  }
}
