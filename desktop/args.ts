/**
 * The desktop app's own command-line options (read by the Electron main process, desktop/main.ts). Everything else on
 * the command line — Chromium's switches, e.g. `--use-angle=d3d11` to try another backend — is left to Chromium.
 *
 *  - `--dev[=URL|PORT]` — the dev server (`bun run dev` in WSL; default DEV_URL) instead of the bundled build, in a
 *    profile of its own;
 *  - `--query=a=1&b=2` — game URL options (src/client/url-options.ts: `map=dust-yard`, `bots=2v3` …) on either page:
 *    with none the app opens on its main menu, with any — or `menu=0` — straight into the match (src/ui/shell/gate.ts);
 *  - `--profile=DIR` — where the app keeps its data (settings, window, logs, GPU caches) instead of the default
 *    %APPDATA%\Scrim (the dev build's: %APPDATA%\Scrim (dev));
 *  - `--gpu=vulkan|default|bare` — the GPU backend (desktop/gpu-config.ts), instead of the app's own choice: Vulkan,
 *    Chromium's own (D3D11 on Windows), or none of the app's GPU switches at all: the command line's are all there
 *    are (desktop/gpu-matrix.ts compares configurations with it);
 *  - `--boot-report=URL` — a test run: POST the boot report, the frame report and a screenshot to URL, then quit
 *    (desktop/boot-check.ts);
 *  - `--boot-timeout=SECONDS` — in a test run: how long the app waits for every program to be built before it gives
 *    up (default BOOT_TIMEOUT_S; FXC takes longer);
 *  - `--boot-offscreen[=boot]` — in a test run: the window opens off the screen, where nobody sees it, and no frames
 *    are counted (what the run times is the boot: the first frame, every program built); with `=boot` it comes onto
 *    the screen once every program is built, for as long as its frames are counted;
 *  - `--boot-trace[=CATEGORIES]` — in a test run: a Chromium trace of the frames counted in the match, written to
 *    boot-trace.json in the profile (categories separated by commas; default TRACE_CATEGORIES);
 *  - `--boot-net[=SECONDS]` — in a test run of a page that joins a server (`--query=join=ws://host:port`): instead
 *    of counting frames, what the page says of its server is posted a few times a second, for SECONDS (default
 *    NET_SECONDS) or until the answer says enough (desktop/net-report.ts; desktop/net-check.ts runs two such apps);
 *  - `--boot-sound[=old-rain]` — in a test run: instead of counting frames, the page plays a scripted minute of
 *    sound, muted, and what its meter kept of the buses and the master chain is posted (desktop/sound-report.ts;
 *    desktop/sound-check.ts runs one and judges it); `old-rain`: with the rain's texture at its first length, the
 *    fault that once silenced the app;
 *  - `--tools` — start Scrim Tools (the Custom Game Studio & Hammer Map Editor) in its own taskbar app,
 *    appending `tools=1` to the page URL, using `window-state-tools.json`, and sharing `%APPDATA%\Scrim\addons\`;
 *  - `--host-bind=ADDRESS` — a game hosted from the app (desktop/host.ts) listens on that address alone instead of
 *    every interface: `127.0.0.1` for a check on one machine (nothing else reaches it, and Windows' firewall does
 *    not ask about it).
 */
import { DEBUG_API } from "../src/core/debug-gate";
import { GPU_OVERRIDES } from "./gpu-config";
import { NET_SECONDS } from "./net-report";
import { LEGACY_APP_NAME } from "./legacy";
import { soundOptions, type SoundOptions } from "./sound-report";

/** The app's name: its window, its exe and install folder (windows.ts), its shortcut, its profile folder. */
export const APP_NAME = "Scrim";
/** Scrim Tools studio app name, window title, Windows AUMID, and launcher filenames. */
export const TOOLS_NAME = `${APP_NAME} Tools`;
export const TOOLS_TITLE = `${TOOLS_NAME} · Hammer`;
export const TOOLS_APP_ID = "scrim.tools";
export const TOOLS_WIN_LAUNCHER = `${APP_NAME}-Tools.cmd`;
export const TOOLS_LINUX_LAUNCHER = `${APP_NAME}-Tools`;
/** What follows the name for the dev build: its window, its shortcut, its profile folder. */
export const DEV_SUFFIX = " (dev)";
/**
 * The bundled build's origin: stable, so the game's settings (localStorage) persist between runs and rebuilds. It
 * changed once, with the app's name; settings-carry.ts brings the settings of the old one along.
 */
export const APP_SCHEME = "app";
export const APP_HOST = "scrim";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
/** The window's preload, bundled beside the main process in the packaged app (desktop/build.ts; desktop/preload.ts). */
export const PRELOAD_FILE = "preload.js";
/** The app's icon in its resources folder (desktop/build.ts puts it there: the window and the shortcuts use it). */
export const ICON_FILE = "scrim.ico";
/** The Linux app's window icon (Linux reads no .ico): one PNG (desktop/build.ts `--linux`). */
export const LINUX_ICON_FILE = "scrim.png";
/** The window icon the app on `platform` (process.platform) carries in its resources. */
export const iconFileFor = (platform: string): string => (platform === "win32" ? ICON_FILE : LINUX_ICON_FILE);
/** The dev server as the user runs it in WSL (`PORT=4433 bun run dev`); Windows reaches WSL's localhost. */
export const DEV_URL = "http://localhost:4433/";

/** How long a test run waits for every program to be built before it gives up (s), unless `--boot-timeout` says. */
export const BOOT_TIMEOUT_S = 300;
/** The trace `--boot-trace` records, in the profile. */
export const TRACE_FILE = "boot-trace.json";
/** What `--boot-trace` records by default: the GPU process, the display compositor, the page's compositor and each frame's stages. */
export const TRACE_CATEGORIES: readonly string[] = ["gpu", "viz", "cc", "benchmark"];

export interface DesktopOptions {
  /** The dev server's URL, or null for the bundled build. */
  readonly dev: string | null;
  /** Game URL options, without the `?`. */
  readonly query: string;
  readonly profile: string | null;
  readonly bootReport: string | null;
  /** How long a test run waits for every program to be built (s). */
  readonly bootTimeoutS: number;
  /**
   * A test run whose window opens off the screen: "always" — it times the boot and counts no frames —, or "boot": it
   * comes onto the screen for its frames to be counted. Null: on the screen from the start.
   */
  readonly bootOffscreen: "always" | "boot" | null;
  /** The categories of the Chromium trace a test run records, or null for none. */
  readonly bootTrace: readonly string[] | null;
  /** A test run of a page that joins a server: how long it posts what the page says of its server (s), or null: it does not. */
  readonly bootNet: number | null;
  /** A test run that plays the scripted minute of sound and posts what was metered (and how: `old-rain`), or null: it does not. */
  readonly bootSound: SoundOptions | null;
  /** `--gpu=NAME`: the GPU backend asked for (desktop/gpu-config.ts GPU_OVERRIDES), or null for the app's own choice. */
  readonly gpu: string | null;
  /** `--host-bind=ADDRESS`: the address a hosted game listens on, or null for every interface. */
  readonly hostBind: string | null;
  /** `--tools`: start Scrim Tools (Custom Game Studio & Hammer) in its own taskbar app and window state. */
  readonly tools: boolean;
  /** What was wrong with the options (the app says so and quits). */
  readonly errors: readonly string[];
}

/** Hosts accepted for `--dev` and `--boot-report`: loopback only, so a remote page can never receive `window.scrimDesktop`. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A loopback http(s) URL, normalised; a bare port (when `allowPort`) means localhost; null for anything else. */
function loopbackHttpUrl(raw: string, allowPort: boolean): string | null {
  if (allowPort && /^\d{1,5}$/.test(raw)) {
    const port = Number(raw);
    return port >= 1 && port <= 65535 ? `http://localhost:${port}/` : null;
  }
  try {
    const url = new URL(raw);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username !== "" || url.password !== "") return null;
    return LOOPBACK_HOSTS.has(url.hostname.toLowerCase()) ? url.toString() : null;
  } catch {
    return null;
  }
}

export interface ParseArgsOptions {
  /** Whether debug/check options (`--dev`, `--boot-report`) are accepted (default: `DEBUG_API`). */
  readonly debug?: boolean;
}

export function parseArgs(argv: readonly string[], options?: ParseArgsOptions): DesktopOptions {
  const debug = options?.debug ?? DEBUG_API;
  let dev: string | null = null;
  let query = "";
  let profile: string | null = null;
  let bootReport: string | null = null;
  let bootTimeoutS = BOOT_TIMEOUT_S;
  let bootOffscreen: "always" | "boot" | null = null;
  let bootTrace: readonly string[] | null = null;
  let bootNet: number | null = null;
  let bootSound: SoundOptions | null = null;
  let gpu: string | null = null;
  let hostBind: string | null = null;
  let tools = false;
  const errors: string[] = [];
  for (const arg of argv) {
    const eq = arg.indexOf("=");
    const name = eq < 0 ? arg : arg.slice(0, eq);
    const value = eq < 0 ? null : arg.slice(eq + 1);
    if (name === "--dev") {
      if (!debug) {
        errors.push("--dev is not available in a release build");
      } else {
        dev = value === null ? DEV_URL : loopbackHttpUrl(value, true);
        if (dev === null) errors.push(`--dev: "${value}" is not a loopback http(s) URL or a port`);
      }
    } else if (name === "--query") {
      query = (value ?? "").replace(/^\?/, "");
    } else if (name === "--profile") {
      profile = value || null;
      if (profile === null) errors.push("--profile needs a folder: --profile=C:\\path");
    } else if (name === "--boot-report") {
      if (!debug) {
        errors.push("--boot-report is not available in a release build");
      } else {
        bootReport = value === null ? null : loopbackHttpUrl(value, false);
        if (bootReport === null) errors.push(`--boot-report: "${value ?? ""}" is not a loopback http(s) URL`);
      }
    } else if (name === "--gpu") {
      gpu = value !== null && GPU_OVERRIDES.includes(value) ? value : null;
      if (gpu === null) errors.push(`--gpu: "${value ?? ""}" is not one of ${GPU_OVERRIDES.join(", ")}`);
    } else if (name === "--boot-timeout") {
      const seconds = Number(value ?? "");
      if (value && Number.isFinite(seconds) && seconds > 0) bootTimeoutS = seconds;
      else errors.push(`--boot-timeout: "${value ?? ""}" is not a number of seconds`);
    } else if (name === "--boot-offscreen") {
      if (value === null || value === "") bootOffscreen = "always";
      else if (value === "boot") bootOffscreen = "boot";
      else errors.push(`--boot-offscreen: "${value}" is not boot (or nothing)`);
    } else if (name === "--boot-trace") {
      const categories = (value ?? "").split(",").filter((c) => c.trim() !== "");
      bootTrace = categories.length > 0 ? categories : TRACE_CATEGORIES;
    } else if (name === "--host-bind") {
      // (An address, or a machine's name: nothing that could be read as another option of the server's.)
      hostBind = value !== null && /^[A-Za-z0-9][A-Za-z0-9.:-]{0,62}$/.test(value) ? value : null;
      if (hostBind === null) errors.push(`--host-bind: "${value ?? ""}" is not an address`);
    } else if (name === "--boot-net") {
      const seconds = value === null || value === "" ? NET_SECONDS : Number(value);
      if (Number.isFinite(seconds) && seconds > 0) bootNet = seconds;
      else errors.push(`--boot-net: "${value ?? ""}" is not a number of seconds`);
    } else if (name === "--boot-sound") {
      bootSound = soundOptions(value);
      if (bootSound === null) errors.push(`--boot-sound: "${value ?? ""}" is not old-rain (or nothing)`);
    } else if (name === "--tools") {
      if (value === null || value === "" || value === "1" || value === "true") tools = true;
      else if (value === "0" || value === "false") tools = false;
      else errors.push(`--tools: "${value}" is not true or false (or nothing)`);
    }
  }
  return { dev, query, profile, bootReport, bootTimeoutS, bootOffscreen, bootTrace, bootNet, bootSound, gpu, hostBind, tools, errors };
}

/** The page the window opens: the dev server or the bundled build, with the game's URL options. */
export function startUrl(opts: Pick<DesktopOptions, "dev" | "query"> & { readonly tools?: boolean }): string {
  let url = opts.dev ?? `${APP_ORIGIN}/`;
  const append = (part: string): void => {
    url = `${url}${url.includes("?") ? "&" : "?"}${part}`;
  };
  if (opts.query) append(opts.query);
  if (opts.tools && !/[?&]tools(?:=|&|$)/.test(url)) append("tools=1");
  return url;
}

/** Where the app keeps its data, and where the same data was kept before the app was renamed. */
export interface ProfilePlan {
  /**
   * The profile folder: `--profile`'s, else the app's own under %APPDATA% (`appData`) — the dev build keeps its own
   * beside the bundled build's, so the two can run at once without sharing (and locking) one profile.
   */
  readonly dir: string;
  /**
   * The folder the same profile had under the app's old name: it becomes `dir` on the first start under the new one
   * (profile-move.ts). Null for `--profile`: a folder of the user's own choosing has no other name.
   */
  readonly legacy: string | null;
}

export function profilePlan(opts: Pick<DesktopOptions, "dev" | "profile">, appData: string, join: (...parts: string[]) => string): ProfilePlan {
  if (opts.profile) return { dir: opts.profile, legacy: null };
  const suffix = opts.dev ? DEV_SUFFIX : "";
  return { dir: join(appData, `${APP_NAME}${suffix}`), legacy: join(appData, `${LEGACY_APP_NAME}${suffix}`) };
}
