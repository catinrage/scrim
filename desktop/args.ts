/**
 * The desktop app's own command-line options (read by the Electron main process, desktop/main.ts). Everything else on
 * the command line — Chromium's switches, e.g. `--use-angle=d3d11` to try another backend — is left to Chromium.
 *
 *  - `--dev[=URL|PORT]` — the dev server (`bun run dev` in WSL; default DEV_URL) instead of the bundled build, in a
 *    profile of its own;
 *  - `--query=a=1&b=2` — game URL options (src/client/url-options.ts: `map=dust-yard`, `bots=2v3` …) on either page;
 *  - `--profile=DIR` — where the app keeps its data (settings, window, logs, GPU caches) instead of the default
 *    %APPDATA%\Echo Strike (the dev build's: %APPDATA%\Echo Strike (dev));
 *  - `--boot-report=URL` — a test run: POST the boot report and a screenshot to URL, then quit (desktop/boot-check.ts).
 */
export const APP_NAME = "Echo Strike";
/** The bundled build's origin: stable, so the game's settings (localStorage) persist between runs and rebuilds. */
export const APP_SCHEME = "app";
export const APP_HOST = "echo-strike";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
/** The app's icon in its resources folder (desktop/build.ts puts it there: the window and the shortcuts use it). */
export const ICON_FILE = "echo-strike.ico";
/** The dev server as the user runs it in WSL (`PORT=4433 bun run dev`); Windows reaches WSL's localhost. */
export const DEV_URL = "http://localhost:4433/";

export interface DesktopOptions {
  /** The dev server's URL, or null for the bundled build. */
  readonly dev: string | null;
  /** Game URL options, without the `?`. */
  readonly query: string;
  readonly profile: string | null;
  readonly bootReport: string | null;
  /** What was wrong with the options (the app says so and quits). */
  readonly errors: readonly string[];
}

/** An http(s) URL, normalised; a bare port means localhost; null for anything else. */
function httpUrl(raw: string): string | null {
  if (/^\d{1,5}$/.test(raw)) return `http://localhost:${raw}/`;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseArgs(argv: readonly string[]): DesktopOptions {
  let dev: string | null = null;
  let query = "";
  let profile: string | null = null;
  let bootReport: string | null = null;
  const errors: string[] = [];
  for (const arg of argv) {
    const eq = arg.indexOf("=");
    const name = eq < 0 ? arg : arg.slice(0, eq);
    const value = eq < 0 ? null : arg.slice(eq + 1);
    if (name === "--dev") {
      dev = value === null ? DEV_URL : httpUrl(value);
      if (dev === null) errors.push(`--dev: "${value}" is not an http(s) URL or a port`);
    } else if (name === "--query") {
      query = (value ?? "").replace(/^\?/, "");
    } else if (name === "--profile") {
      profile = value || null;
      if (profile === null) errors.push("--profile needs a folder: --profile=C:\\path");
    } else if (name === "--boot-report") {
      bootReport = value === null ? null : httpUrl(value);
      if (bootReport === null) errors.push(`--boot-report: "${value ?? ""}" is not an http(s) URL`);
    }
  }
  return { dev, query, profile, bootReport, errors };
}

/** The page the window opens: the dev server or the bundled build, with the game's URL options. */
export function startUrl(opts: Pick<DesktopOptions, "dev" | "query">): string {
  const base = opts.dev ?? `${APP_ORIGIN}/`;
  if (!opts.query) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${opts.query}`;
}

/**
 * The profile folder to use instead of Electron's default (%APPDATA%\Echo Strike), or null for the default: the dev
 * build keeps its own beside it, so the two can run at once without sharing (and locking) one profile.
 */
export function profileDir(opts: Pick<DesktopOptions, "dev" | "profile">, appData: string, join: (...parts: string[]) => string): string | null {
  if (opts.profile) return opts.profile;
  if (opts.dev) return join(appData, `${APP_NAME} (dev)`);
  return null;
}
