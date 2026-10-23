/**
 * A test run's frame report (desktop/boot-report.ts posts it as `{ stage: "frames" }` once every program is built):
 * how fast the window is presented in the match, with the sandbox panel open and with the pause menu up (the DOM over
 * the game), the GPU's own time per frame, the display's refresh rate — and what Chromium says of its GPU setup
 * (`{ stage: "gpu" }`: Electron's GPU info, and the text of chrome://gpu). desktop/frames.ts has the statistics, the
 * page scripts and the rule the check fails by; desktop/boot-check.ts prints and judges.
 */
import { app, BrowserWindow, contentTracing, screen } from "electron";
import { fpsSeries, framesScript, frameStats, GPU_TIMER_READ, GPU_TIMER_START, keyScript, LAYER_SCRIPT, OVERLAY_KEYS, type FrameStats, type Overlay } from "./frames";
import type { Log } from "./log";
import type { GameWindow } from "./window";

/** How long frames are counted for (ms): in the match, and under each menu. */
const MATCH_MS = 3000;
const OVERLAY_MS = 1500;
/** How long the GPU's timer queries run for (ms): after the frames are counted, since the queries cost a little. */
const GPU_MS = 1000;
/** After a key: the game reads it on its next frame (ms). After a menu opens: its slide-in is over (ms). */
const KEY_MS = 150;
const OVERLAY_SETTLE_MS = 600;
/** How long chrome://gpu may take to fill its page (ms). */
const GPU_PAGE_MS = 8000;

/** Run a script in the game's page: its value, or null when the page did not answer. */
export type PageRead = (code: string) => Promise<unknown>;

export interface GpuFrame {
  readonly frames: number;
  readonly totalMs: number;
  readonly medianMs: number;
  readonly passes: Readonly<Record<string, number>>;
  /** The drawing buffer, the game's resolution scale, the sim ticks of the last frame, the page's pixel ratio. */
  readonly width: number;
  readonly height: number;
  readonly renderScale: number;
  readonly ticks: number;
  readonly dpr: number;
}

export interface FrameReport {
  /** The display the window is on, as Chromium sees it. */
  readonly display: { readonly refreshHz: number; readonly width: number; readonly height: number; readonly scale: number };
  readonly window: { readonly width: number; readonly height: number; readonly maximized: boolean; readonly fullScreen: boolean; readonly focused: boolean };
  readonly match: FrameStats | null;
  /** The match's frame rate in each half second, in order. */
  readonly matchSeries: readonly number[];
  /** Null without the game's timer queries (no EXT_disjoint_timer_query_webgl2 on this backend). */
  readonly gpu: GpuFrame | null;
  readonly panel: FrameStats | null;
  readonly pause: FrameStats | null;
  /** What could not be measured, and why. */
  readonly notes: readonly string[];
  /** The Chromium trace recorded while the match's frames were counted (`--boot-trace`), or null. */
  readonly trace: string | null;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Bring the game to the match ("none") or to a menu; whether it got there. */
async function toLayer(read: PageRead, want: "none" | Overlay): Promise<boolean> {
  for (let tries = 0; tries < 4; tries++) {
    const now = String(await read(LAYER_SCRIPT));
    if (now === want) return true;
    // From the match, the menu's own key; from a menu, the key that leaves it (Esc backs out of every other one).
    const key = now === "none" && want !== "none" ? OVERLAY_KEYS[want] : now === "panel" ? OVERLAY_KEYS.panel : OVERLAY_KEYS.pause;
    await read(keyScript(key));
    await sleep(KEY_MS);
  }
  return String(await read(LAYER_SCRIPT)) === want;
}

/** The times of the page's frames over `ms` milliseconds ([] when the page did not answer). */
async function frameTimes(read: PageRead, ms: number): Promise<number[]> {
  const stamps = await read(framesScript(ms));
  return Array.isArray(stamps) ? (stamps as number[]) : [];
}

export interface FrameReportOptions {
  /** Record a Chromium trace of these categories while the match's frames are counted, into this file. */
  readonly trace: { readonly categories: readonly string[]; readonly file: string } | null;
}

export async function frameReport(win: GameWindow, read: PageRead, o: FrameReportOptions, log: Log): Promise<FrameReport> {
  const notes: string[] = [];
  const display = screen.getDisplayMatching(win.window.getBounds());
  const size = win.window.getContentSize();
  if (!(await toLayer(read, "none"))) notes.push("the game did not leave its menus: the match's frames were counted under one");
  let trace: string | null = null;
  if (o.trace) {
    try {
      await contentTracing.startRecording({ included_categories: [...o.trace.categories] });
      trace = o.trace.file;
    } catch (err) {
      notes.push(`no trace: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const stamps = await frameTimes(read, MATCH_MS);
  const match = frameStats(stamps);
  if (trace) {
    try {
      trace = await contentTracing.stopRecording(trace);
    } catch (err) {
      notes.push(`the trace was not written: ${err instanceof Error ? err.message : String(err)}`);
      trace = null;
    }
  }
  let gpu: GpuFrame | null = null;
  if ((await read(GPU_TIMER_START)) === true) {
    await sleep(GPU_MS);
    gpu = (await read(GPU_TIMER_READ)) as GpuFrame | null;
    if (gpu && gpu.frames === 0) {
      notes.push("the GPU's timer queries returned nothing");
      gpu = null;
    }
  } else notes.push("no GPU timer queries on this backend");
  const under = async (overlay: Overlay): Promise<FrameStats | null> => {
    if (!(await toLayer(read, overlay))) {
      notes.push(`the ${overlay} menu did not open`);
      return null;
    }
    await sleep(OVERLAY_SETTLE_MS);
    const stats = frameStats(await frameTimes(read, OVERLAY_MS));
    if (!(await toLayer(read, "none"))) log(`frame report: the ${overlay} menu did not close`);
    return stats;
  };
  const panel = await under("panel");
  const pause = await under("pause");
  return {
    display: { refreshHz: display.displayFrequency, width: display.size.width, height: display.size.height, scale: display.scaleFactor },
    window: { width: size[0] ?? 0, height: size[1] ?? 0, maximized: win.window.isMaximized(), fullScreen: win.isFilled(), focused: win.window.isFocused() },
    match,
    matchSeries: fpsSeries(stamps),
    gpu,
    panel,
    pause,
    notes,
    trace,
  };
}

/**
 * In chrome://gpu: the page as lines of text once it is filled (its tables live in a shadow root), or "" until then —
 * a heading as `## Title`, a table's row as `key: value`, a list's item (a feature's status, a problem, a line of the
 * GPU process's log) as `* text`.
 */
const GPU_PAGE_TEXT =
  '(() => { const view = document.querySelector("info-view"); const root = view && view.shadowRoot; if (!root || !(root.textContent || "").includes("GL_RENDERER")) return ""; ' +
  'const lines = []; const flat = (el) => (el.textContent || "").trim().replace(/\\s+/g, " "); ' +
  'const walk = (node) => { for (const el of node.children) { const tag = el.tagName; if (tag === "STYLE" || tag === "SCRIPT" || tag === "BUTTON") continue; ' +
  'if (tag === "H3" || tag === "H4") lines.push("", "## " + flat(el)); else if (tag === "TR") lines.push([...el.children].map(flat).join(": ")); else if (tag === "LI") lines.push("* " + flat(el)); else walk(el); } }; ' +
  'walk(root); return lines.join("\\n"); })()';

/** The text of chrome://gpu, read in a window nobody sees; "" when the page did not fill. */
async function gpuPageText(log: Log): Promise<string> {
  const page = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  try {
    await page.loadURL("chrome://gpu");
    const until = Date.now() + GPU_PAGE_MS;
    while (Date.now() < until) {
      const text = String((await page.webContents.executeJavaScript(GPU_PAGE_TEXT)) ?? "");
      if (text) return text;
      await sleep(250);
    }
    log("frame report: chrome://gpu did not fill its page");
    return "";
  } catch (err) {
    log(`frame report: chrome://gpu not read: ${err instanceof Error ? err.message : String(err)}`);
    return "";
  } finally {
    if (!page.isDestroyed()) page.destroy();
  }
}

/** What Chromium says of its GPU setup: Electron's GPU info (every device, the driver, the compositing path) and chrome://gpu's text. */
export async function gpuSetup(log: Log): Promise<{ readonly info: unknown; readonly features: unknown; readonly page: string }> {
  const info = await app.getGPUInfo("complete").catch((err: unknown) => `no GPU info: ${err instanceof Error ? err.message : String(err)}`);
  return { info, features: app.getGPUFeatureStatus(), page: await gpuPageText(log) };
}
