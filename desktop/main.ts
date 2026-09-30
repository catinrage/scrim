/**
 * Echo Strike's desktop app: the Electron main process (desktop/build.ts bundles it into the packaged app).
 *
 * Why: in Chrome on Windows, WebGL runs on ANGLE's D3D11 backend, whose shaders compile through FXC — a cold load
 * takes about a minute to the first frame. On ANGLE's Vulkan backend it takes seconds. So this is Chromium with ANGLE
 * on Vulkan (the discrete GPU), one window (window.ts), and the game:
 *
 *  - by default the bundled build (`bun run build`, packaged in the app) on app://echo-strike/ (bundle.ts): the stable
 *    build, changed only by rebuilding the app, on an origin that never changes, so its settings persist;
 *  - with `--dev`, the dev server (`bun run dev` in WSL), in a profile of its own (args.ts has every option).
 *
 * The profile (%APPDATA%\Echo Strike) holds the game's settings (localStorage), the window's place
 * (window-state.json), this process's log (main.log) and Chromium's GPU caches.
 */
import { app, dialog, Menu, protocol } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_HOST, APP_NAME, APP_SCHEME, ICON_FILE, parseArgs, profileDir, startUrl } from "./args";
import { launchedAt, runBootReport } from "./boot-report";
import { bundleHandler } from "./bundle";
import { fileLog } from "./log";
import { createGameWindow } from "./window";

/** Which build this is: desktop/build.ts writes in the game's commit and the time it was packaged. */
const BUILD = process.env.ECHO_STRIKE_BUILD ?? "unpackaged";
/** Chromium's GPU program caches, in memory and on disk (6 MB by default): room for every program the game builds. */
const GPU_CACHE_KB = 256 * 1024;

const opts = parseArgs(process.argv.slice(1));
const dev = opts.dev !== null;
const profile = profileDir(opts, app.getPath("appData"), join);
if (profile) app.setPath("userData", profile);
const userData = app.getPath("userData");
const log = fileLog(join(userData, "main.log"));
const url = startUrl(opts);
log(`start ${APP_NAME} ${BUILD} (Electron ${process.versions.electron}, Chromium ${process.versions.chrome}): ${url}; profile ${userData}`);

// WebGL on ANGLE's Vulkan backend, unless the command line names a backend itself (`--use-angle=d3d11` to compare).
if (!app.commandLine.hasSwitch("use-angle")) app.commandLine.appendSwitch("use-angle", "vulkan");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("force_high_performance_gpu");
app.commandLine.appendSwitch("gpu-program-cache-size-kb", String(GPU_CACHE_KB));
app.commandLine.appendSwitch("gpu-disk-cache-size-kb", String(GPU_CACHE_KB));
if (opts.bootReport) {
  // A test run draws whatever covers its window (one started from WSL may open behind others).
  for (const s of ["disable-backgrounding-occluded-windows", "disable-renderer-backgrounding", "disable-background-timer-throttling"]) app.commandLine.appendSwitch(s);
}
// A GPU process that crashed (a driver reset) must not leave WebGL blocked for the game until the app restarts.
app.disableDomainBlockingFor3DAPIs();
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true } }]);
app.on("child-process-gone", (_event, d) => log(`${d.type} process gone: ${d.reason} (exit ${d.exitCode})${d.name ? ` ${d.name}` : ""}`));

function start(): void {
  Menu.setApplicationMenu(null);
  // The packaged app's own folder (resources\app.asar; Bun's bundle has no runtime __dirname).
  protocol.handle(APP_SCHEME, bundleHandler(join(app.getAppPath(), "game"), APP_HOST, log));
  const icon = join(process.resourcesPath, ICON_FILE);
  const win = createGameWindow({
    title: dev ? `${APP_NAME} (dev)` : APP_NAME,
    icon: existsSync(icon) ? icon : undefined,
    url,
    stateFile: join(userData, "window-state.json"),
    log,
    retry: dev,
    alwaysRender: opts.bootReport !== null,
  });
  app.on("second-instance", () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  if (opts.bootReport) {
    const info = { build: BUILD, mode: dev ? "dev" : "bundle", url, appReadyMs: Math.round(Date.now() - launchedAt()) };
    runBootReport(win, opts.bootReport, info, log)
      .catch((err: unknown) => log(`boot report failed: ${message(err)}`))
      .finally(() => app.quit());
  }
}

const message = (err: unknown): string => (err instanceof Error ? (err.stack ?? err.message) : String(err));

/** Say what went wrong (the log, and a dialog: there is no console) and quit. */
function fail(what: string): void {
  log(what);
  dialog.showErrorBox(APP_NAME, what);
  app.quit();
}

if (opts.errors.length > 0) {
  void app.whenReady().then(() => fail(`${opts.errors.join("\n")}\n\nOptions: --dev[=URL|PORT], --query=…, --profile=DIR, --boot-report=URL`));
} else if (!app.requestSingleInstanceLock()) {
  // This profile's app is already open (the shortcut clicked twice): that window comes to the front instead.
  app.quit();
} else {
  app
    .whenReady()
    .then(start)
    .catch((err: unknown) => fail(`The app could not start: ${message(err)}`));
}
