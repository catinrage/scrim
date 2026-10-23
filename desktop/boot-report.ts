/**
 * A test run of the app (`--boot-report=URL`, driven from WSL by desktop/boot-check.ts): watch the game's boot report
 * (window.__scrim.boot, src/client/boot/timeline.ts) and POST it to URL as JSON — `{ stage: "first-frame" }` at the
 * first frame, with the app's versions; `"all"` once every program is built; `"frames"`, how fast the window is
 * presented in the match and under its menus (desktop/frame-report.ts); `"shot"`, a screenshot of the window (PNG,
 * base64); `"gpu"`, what Chromium says of its GPU setup; then `"done"` — or `"timeout"`. A page that stopped on its
 * error screen (a shader program the game cannot draw without failed, the context was lost) posts `"fatal"` with the
 * screen's text and its screenshot, at once: the check need not wait for a timeout to say so. main.ts quits when it
 * returns.
 *
 * With `--boot-offscreen` the window is off the screen (window.ts): no frames, no screenshot — the boot alone. With
 * `--boot-offscreen=boot` it is on the screen only while its frames are counted.
 *
 * With `--boot-net` the page joined a server: in the place of the frames, what it says of that server is posted as
 * `"net"`, again and again, and the answers say when it is enough (desktop/net-report.ts) — then the screenshot.
 *
 * With `--boot-sound` the page plays a scripted minute of sound in the place of the frames, and what its meter kept
 * is posted as `"sound"` (desktop/sound-report.ts).
 */
import { app } from "electron";
import { frameReport, gpuSetup, type FrameReportOptions } from "./frame-report";
import type { Log } from "./log";
import type { GameWindow } from "./window";
import { NET_STATUS, netReport, netStatusOf } from "./net-report";
import { soundReport, type SoundOptions } from "./sound-report";

const POLL_MS = 250;
/** Between the last program built and the frames being counted: a few frames drawn with everything ready. */
const SETTLE_MS = 1000;

/**
 * The page's boot report and its clock's origin (epoch ms), and the error screen's text when it shows (`#fatal`,
 * src/ui/fatal-screen.ts); null before the game exists (and while no error shows).
 */
const READ_REPORT = "(() => { const r = window.__scrim && window.__scrim.boot; const f = document.getElementById('fatal'); const fatal = f && !f.hidden ? f.textContent : null; return r || fatal ? { timeOrigin: performance.timeOrigin, report: r || null, fatal } : null; })()";
/** This run counted in the page's localStorage: 1 on a fresh profile, 2 on the next launch if the settings persist. */
const COUNT_RUN =
  "(() => { try { const k = 'scrim:desktop:boot-checks'; const n = Number(localStorage.getItem(k) || 0) + 1; localStorage.setItem(k, String(n)); return n; } catch (e) { return -1; } })()";

interface Seen {
  readonly timeOrigin: number;
  /** null: the page stopped before the game existed (no WebGL2). */
  readonly report: { readonly firstFrameMs: number | null; readonly programs: { readonly allDoneMs: number | null } } | null;
  readonly fatal: string | null;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** When the app's main process was created (epoch ms, the clock the page's time origin uses). */
export function launchedAt(): number {
  return app.getAppMetrics().find((m) => m.type === "Browser")?.creationTime ?? performance.timeOrigin;
}

export interface BootReportOptions extends FrameReportOptions {
  /**
   * Count the window's frames and take its picture: true, or what brings the window onto the screen first (a run that
   * boots off it: `--boot-offscreen=boot`); false in a run whose window stays off the screen (`--boot-offscreen`).
   */
  readonly frames: boolean | (() => void);
  /** Give up after this long without every program built (ms). */
  readonly timeoutMs: number;
  /** The page joined a server (`--boot-net`): post what it says of it for this long (s) in the place of the frames; null: no. */
  readonly net: number | null;
  /** The page plays its scripted minute of sound in the place of the frames (`--boot-sound`), and how; null: no. */
  readonly sound: SoundOptions | null;
  // appended (M8b hardening: no debug interface in a production page — src/core/debug-gate.ts)
  /** The page has the debug harness (`window.__scrim`) the run reads it by: a check app's, or the dev server's. False: a release's. */
  readonly harness: boolean;
}

/** What a test run of a release says: its page has nothing for a check to read or drive. */
export const NO_HARNESS =
  "This app is a release: its page has no debug harness (window.__scrim), which a check reads the page by. Check a check app instead — `bun run desktop:build:check` packages one into release/check/Scrim-win32-x64, which the checks run by default.";

export async function runBootReport(win: GameWindow, target: string, info: Readonly<Record<string, unknown>>, o: BootReportOptions, log: Log): Promise<void> {
  const post = async (body: Record<string, unknown>): Promise<void> => {
    try {
      const res = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) log(`boot report "${String(body.stage)}": HTTP ${res.status}`);
    } catch (err) {
      log(`boot report "${String(body.stage)}" not sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  /** A post whose answer is heard (its JSON; null: none, or none that reads). */
  const ask = async (body: Record<string, unknown>): Promise<unknown> => {
    try {
      const res = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return res.ok ? await res.json().catch(() => null) : null;
    } catch {
      return null;
    }
  };
  /** The window's picture, as it is now. */
  const shot = async (): Promise<void> => {
    const image = await win.webContents.capturePage();
    await post({ stage: "shot", size: image.getSize(), png: image.toPNG().toString("base64") });
  };
  // A page time (ms since its navigation) as ms since the app's process was created.
  const launched = launchedAt();
  const sinceLaunch = (seen: Seen, ms: number | null): number | null => (ms === null ? null : Math.round(seen.timeOrigin + ms - launched));
  let lastError = "";
  const read = async (code: string): Promise<unknown> => {
    try {
      return await win.webContents.executeJavaScript(code);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message !== lastError) log(`boot report: the page did not answer: ${message}`);
      lastError = message;
      return null;
    }
  };
  if (!o.harness) {
    // (Nothing to wait for: a release's page never has the boot report a run reads.)
    await post({ stage: "fatal", ...info, fatal: NO_HARNESS, report: null });
    await post({ stage: "done" });
    return;
  }
  const t0 = Date.now();
  let first = false;
  let last: Seen | null = null;
  while (Date.now() - t0 < o.timeoutMs) {
    await sleep(POLL_MS);
    if (win.isDestroyed()) return;
    const seen = (await read(READ_REPORT)) as Seen | null;
    if (!seen) continue;
    last = seen;
    if (seen.fatal !== null) {
      // The error screen: what it says, the report that says why, how it looks, and what Chromium says of the GPU.
      const image = await win.webContents.capturePage();
      await post({ stage: "fatal", ...info, fatal: seen.fatal, report: seen.report });
      await post({ stage: "shot", size: image.getSize(), png: image.toPNG().toString("base64") });
      await post({ stage: "gpu", ...(await gpuSetup(log)) });
      await post({ stage: "done" });
      return;
    }
    if (!seen.report) continue;
    if (o.net !== null && !first) {
      // A server that is not there, or would not have the client: the page says why, and there is no match to wait for.
      const status = netStatusOf(await read(NET_STATUS));
      if (status?.screen === "failed") {
        await post({ stage: "net", at: Date.now(), status });
        await shot();
        await post({ stage: "gpu", ...(await gpuSetup(log)) });
        await post({ stage: "done" });
        return;
      }
    }
    if (!first && seen.report.firstFrameMs !== null) {
      first = true;
      const storageRuns = await read(COUNT_RUN);
      await post({
        stage: "first-frame",
        ...info,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        angle: app.commandLine.getSwitchValue("use-angle"),
        storageRuns,
        sinceLaunchMs: sinceLaunch(seen, seen.report.firstFrameMs),
        report: seen.report,
      });
    }
    if (first && seen.report.programs.allDoneMs !== null) {
      await post({ stage: "all", sinceLaunchMs: sinceLaunch(seen, seen.report.programs.allDoneMs), report: seen.report });
      if (o.sound !== null) {
        await post({ stage: "sound", sound: await soundReport(read, o.sound, () => win.isDestroyed()) });
        if (win.isDestroyed()) return;
        win.window.hide();
      } else if (o.net !== null) {
        await netReport(read, ask, o.net, () => win.isDestroyed(), shot);
        if (win.isDestroyed()) return;
        await shot();
        win.window.hide();
      } else if (o.frames) {
        if (typeof o.frames === "function") o.frames();
        await sleep(SETTLE_MS);
        if (win.isDestroyed()) return;
        await post({ stage: "frames", ...(await frameReport(win, read, o, log)) });
        if (win.isDestroyed()) return;
        const image = await win.webContents.capturePage();
        // Its frames counted and its picture taken, the window has nothing more to show.
        win.window.hide();
        await post({ stage: "shot", size: image.getSize(), png: image.toPNG().toString("base64") });
      }
      await post({ stage: "gpu", ...(await gpuSetup(log)) });
      await post({ stage: "done" });
      return;
    }
  }
  // Given up: what Chromium says of its GPU setup is the first place to look for why.
  await post({ stage: "gpu", ...(await gpuSetup(log)) });
  await post({ stage: "timeout", report: last?.report ?? null });
}
