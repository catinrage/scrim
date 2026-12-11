/**
 * Scrim's desktop app: the Electron main process (desktop/build.ts bundles it into the packaged app).
 *
 * Why: in Chrome on Windows, WebGL runs on ANGLE's D3D11 backend, whose shaders compile through FXC — a cold load
 * takes about a minute to the first frame. On ANGLE's Vulkan backend it takes seconds. So this is Chromium with ANGLE
 * on Vulkan (the discrete GPU; gpu-config.ts has the switches that takes, and gpu-watch.ts the way back to Chromium's
 * own backend on a machine where Vulkan does not work), one window (window.ts) whose page — sandboxed, with no Node —
 * reaches the app through a small bridge alone (preload.ts, bridge.ts: quit, the window's mode, a game hosted for
 * friends — the app starts the server program beside it as a child: host.ts —, and the datagram socket of the page's
 * link to a server, which the app holds and pins to that server: lane.ts), and the game:
 *
 *  - by default the bundled build (`bun run build`, packaged in the app) on app://scrim/ (bundle.ts): the stable
 *    build, changed only by rebuilding the app, on an origin that does not change, so its settings persist;
 *  - with `--dev`, the dev server (`bun run dev` in WSL), in a profile of its own (args.ts has every option).
 *
 * The profile (%APPDATA%\Scrim; the dev build's: %APPDATA%\Scrim (dev)) holds the game's settings (localStorage), the
 * window's place (window-state.json), this process's log (main.log), the player's replays (replays\: replays.ts) and
 * Chromium's GPU caches.
 *
 * The app had another name once (legacy.ts). What a player kept under it comes along the first time this one
 * starts: the profile folder is moved to its new name before anything opens it (profile-move.ts), and the settings
 * of the bundled build's old origin are carried to the new one before the game loads (settings-carry.ts).
 */
import { app, dialog, Menu, protocol } from "electron";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { serverProgramFor } from "../server/program";
import { APP_VERSION, BUILD as PACKAGED, buildLabel } from "../src/core/build-info";
import { DEBUG_API } from "../src/core/debug-gate";
import { DEV } from "../src/core/dev-gate";
import { APP_HOST, APP_NAME, APP_ORIGIN, APP_SCHEME, DEV_SUFFIX, iconFileFor, parseArgs, PRELOAD_FILE, profilePlan, startUrl, TOOLS_APP_ID, TOOLS_TITLE, TRACE_FILE } from "./args";
import { launchedAt, runBootReport } from "./boot-report";
import { bundleHandler, withPageHeaders } from "./bundle";
import { exportLocalBugReport } from "./bug-report";
import { GPU_FALLBACK_FILE, gpuPlan, parseFallback, switchText } from "./gpu-config";
import { GameHost } from "./host";
import { createUpnpForwarder } from "./upnp";
import { startChild, startGuiChild } from "./host-child";
import { watchGpu } from "./gpu-watch";
import { LaneRelay } from "./lane";
import { verifyInstallIntegrity } from "./integrity";
import { LanDiscover } from "./lan-discover";
import { askUdpPort, connectUdp, resolveHost } from "./lane-socket";
import { LEGACY_HOST } from "./legacy";
import { fileLog } from "./log";
import { urlForLog } from "./log-url";
import { moveProfile, NODE_FS } from "./profile-move";
import { NODE_REPLAY_FS } from "./replay-fs";
import { AddonFolder, nodeAddonFs } from "./addons";
import * as nodeFs from "node:fs";
import { ReplayFolder, REPLAYS_DIR } from "./replays";
import { CARRIED_FILE, carryOverSettings, carryState, withSettingsPage } from "./settings-carry";
import { ToolsLauncher } from "./tools-launch";
import { DesktopUpdater } from "./updater";
import { BACKGROUND, bringOnScreen, createGameWindow, type GameWindow } from "./window";

/** Which build this is: the number of the game's build it was packaged round (core/build-info.ts; desktop/stage.ts stamps it in). */
const BUILD = PACKAGED ? buildLabel(PACKAGED, true) : "unpackaged";
/** Chromium's GPU program caches, in memory and on disk (6 MB by default): room for every program the game builds. */
const GPU_CACHE_KB = 256 * 1024;

/** A file's text, or null when there is none to read. */
function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

const opts = parseArgs(process.argv.slice(1), { debug: DEBUG_API });
const dev = opts.dev !== null;
const tools = opts.tools;
if (tools && process.platform === "win32") app.setAppUserModelId(TOOLS_APP_ID);
// The profile, brought from the folder it had under the app's old name the first time — before anything creates or
// opens it: the log just below is the first to, Electron the next.
const plan = profilePlan(opts, app.getPath("appData"), join);
const moved = plan.legacy ? moveProfile(plan.legacy, plan.dir, NODE_FS) : null;
const profileDir = moved?.dir ?? plan.dir;
// Scrim Tools keeps its own Chromium userData folder (`tools-profile`) so Scrim and Scrim Tools can run
// side-by-side without colliding on single-instance or GPU-cache locks, while sharing `%APPDATA%\Scrim\addons\`.
const userData = tools && !opts.profile ? join(profileDir, "tools-profile") : profileDir;
// Whether the bundled build's settings are still to be looked for on its old origin (the dev server's origin never
// changed): asked now, while the profile holds only what earlier runs left in it.
const carry = dev || tools ? "done" : carryState(userData, existsSync, join);
app.setPath("userData", userData);
const logFile = join(userData, "main.log");
const log = fileLog(logFile);
const url = startUrl(opts);
log(`start ${tools ? TOOLS_TITLE : APP_NAME} ${BUILD} (Electron ${process.versions.electron}, Chromium ${process.versions.chrome}): ${urlForLog(url)}; profile ${userData}`);
if (moved?.note) log(moved.note);

// The GPU backend (gpu-config.ts): Vulkan, unless the profile remembers that it did not work on this machine, or the
// command line asks for another. A test run starts on what a fresh profile would.
const fallbackFile = join(profileDir, GPU_FALLBACK_FILE);
const gpu = gpuPlan({
  override: opts.gpu,
  commandLine: { has: (name) => app.commandLine.hasSwitch(name), value: (name) => app.commandLine.getSwitchValue(name) },
  fallback: opts.bootReport ? null : parseFallback(readText(fallbackFile)),
  build: BUILD,
  platform: process.platform,
});
for (const [name, value] of gpu.switches) app.commandLine.appendSwitch(name, value);
log(`GPU: ${gpu.why}; switches: ${switchText(gpu.switches) || "none"}`);
app.commandLine.appendSwitch("gpu-program-cache-size-kb", String(GPU_CACHE_KB));
app.commandLine.appendSwitch("gpu-disk-cache-size-kb", String(GPU_CACHE_KB));
if (opts.bootReport) {
  // A test run draws whatever covers its window (one started from WSL may open behind others).
  for (const s of ["disable-backgrounding-occluded-windows", "disable-renderer-backgrounding", "disable-background-timer-throttling"]) app.commandLine.appendSwitch(s);
  // One that plays its minute of sound plays it to nobody, and needs no key pressed to start it.
  if (opts.bootSound) {
    app.commandLine.appendSwitch("mute-audio");
  }
}
// Desktop players launched the app intentionally: allow menu music and game audio without waiting for a web gesture.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
// A GPU process that crashed (a driver reset) must not leave WebGL blocked for the game until the app restarts.
app.disableDomainBlockingFor3DAPIs();
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true, stream: true } }]);
app.on("child-process-gone", (_event, d) => log(`${d.type} process gone: ${d.reason} (exit ${d.exitCode})${d.name ? ` ${d.name}` : ""}`));

const message = (err: unknown): string => (err instanceof Error ? (err.stack ?? err.message) : String(err));

/**
 * A game hosted for friends (host.ts): the server program beside the app's own files (resources\scrim-server.exe;
 * resources/scrim-server on Linux: desktop/build.ts puts it there), started as a child with a fresh admin token for each run — made here, handed to
 * the page that hosts, and written nowhere.
 */
const serverProgram = join(process.resourcesPath, serverProgramFor(process.platform));
const gameHost = new GameHost({
  program: serverProgram,
  exists: existsSync,
  spawn: (program, args, env) => startChild(program, args, env, profileDir),
  token: () => randomBytes(24).toString("base64url"),
  later: (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
  log,
  ...(opts.hostBind ? { bind: opts.hostBind } : {}),
  ...(!opts.bootReport && !opts.hostBind ? { upnp: createUpnpForwarder(log) } : {}),
});
let activeToolsLauncher: ToolsLauncher | null = null;
// (The app going is the game going: its server is asked to end — and ends by itself when the app's end of its input closes.)
app.on("before-quit", () => {
  void gameHost.stop();
  void activeToolsLauncher?.stop();
});

/** Write down in the profile that the old origin's settings were looked for: it is done once (settings-carry.ts). */
function recordCarried(what: string): void {
  try {
    writeFileSync(join(userData, CARRIED_FILE), `${new Date().toISOString()} ${what}\n`);
  } catch (err) {
    log(`${CARRIED_FILE} not written: ${message(err)}`);
  }
}

/** In the game's window, before the game loads: the settings of the bundled build's old origin, carried to this one. */
async function carrySettings(win: GameWindow): Promise<void> {
  const from = `${APP_SCHEME}://${LEGACY_HOST}`;
  const page = { load: (to: string) => win.webContents.loadURL(to), run: (code: string): Promise<unknown> => win.webContents.executeJavaScript(code) };
  const { found, written } = await carryOverSettings(page, from, APP_ORIGIN);
  const what = `${written} of ${found} settings carried over from ${from} to ${APP_ORIGIN}`;
  recordCarried(what);
  log(what);
}

function start(): void {
  Menu.setApplicationMenu(null);
  // The packaged app's own folder (resources\app.asar; Bun's bundle has no runtime __dirname).
  const bundle = bundleHandler(join(app.getAppPath(), "game"), APP_HOST, log);
  // (Every response of the scheme carries the page's content security policy: src/client/page-policy.ts.)
  protocol.handle(APP_SCHEME, withPageHeaders(carry === "due" ? withSettingsPage(BACKGROUND, bundle) : bundle));
  if (carry === "none") recordCarried("a new profile: no settings to carry over");
  const icon = join(process.resourcesPath, iconFileFor(process.platform));
  // Verify packaged install files (`resources/integrity.json`) once asynchronously at startup; log any mismatch.
  const integrityPromise = app.isPackaged
    ? verifyInstallIntegrity(process.resourcesPath).then((report) => {
        if (report.ok) log(`integrity verified (${report.build}, bundle ${report.bundleHash.slice(0, 12)})`);
        else log(`WARNING: ${report.reason ?? "install integrity verification failed"}`);
        return report;
      })
    : Promise.resolve({ ok: false, verified: false, build: BUILD, bundleHash: "", missing: [], mismatched: [], reason: "Unpackaged dev session." });
  const desktopUpdater =
    !opts.bootReport && !tools
      ? new DesktopUpdater({
          currentVersion: PACKAGED?.version ?? APP_VERSION,
          isPackaged: app.isPackaged,
          dev: dev || DEV,
          debugApi: DEBUG_API,
          platform: process.platform,
          arch: process.arch,
          installDir: dirname(process.execPath),
          userDataDir: userData,
          pid: process.pid,
          onQuit: () => app.quit(),
          log,
        })
      : undefined;
  desktopUpdater?.cleanupStaleUpdates();
  // Done once the window is the game's alone: at once, unless the settings are carried over in it first.
  let carried: Promise<void> = Promise.resolve();
  const replayFolder = new ReplayFolder(join(profileDir, REPLAYS_DIR), NODE_REPLAY_FS, join);
  const win = createGameWindow({
    title: tools ? TOOLS_TITLE : dev ? `${APP_NAME}${DEV_SUFFIX}` : APP_NAME,
    icon: existsSync(icon) ? icon : undefined,
    url,
    // (Beside this file in the packaged app: desktop/build.ts bundles both.)
    preload: join(app.getAppPath(), PRELOAD_FILE),
    stateFile: join(profileDir, tools ? "window-state-tools.json" : "window-state.json"),
    log,
    retry: dev,
    devTools: dev || DEBUG_API,
    testRun: opts.bootReport === null ? false : opts.bootOffscreen ? "offscreen" : true,
    before: carry === "due" ? (w) => (carried = carrySettings(w)) : undefined,
    host: gameHost,
    // The player's replays: files in the profile, beside its settings (replays.ts).
    replays: replayFolder,
    // The scripts & custom game packages: shared `%APPDATA%\Scrim\addons\` so Scrim Tools edits appear immediately in Scrim.
    addons: new AddonFolder(join(profileDir, "addons"), nodeAddonFs(nodeFs), join),
    // The datagram socket of the page's link to a server (lane.ts): the app's, pinned to the server the page joined.
    lane: (deliver) => new LaneRelay({ resolve: resolveHost, connect: connectUdp, udpPort: askUdpPort, deliver, now: () => performance.now(), log }),
    // On-demand UDP LAN server discovery (lan-discover.ts): binds only while the Join screen is open.
    lan: (deliver) => new LanDiscover({ deliver, log }),
    verifyIntegrity: () => integrityPromise,
    exportBugReport: async (client) => {
      const integrity = await integrityPromise.catch(() => null);
      let gpuFeatures: ReturnType<typeof app.getGPUFeatureStatus> | null = null;
      try {
        gpuFeatures = app.getGPUFeatureStatus();
      } catch {
        gpuFeatures = null;
      }
      return exportLocalBugReport({
        userDataDir: userData,
        logFile,
        replays: replayFolder,
        version: PACKAGED?.version ?? app.getVersion(),
        commit: PACKAGED?.commit ?? "dev",
        built: PACKAGED?.built ?? "",
        buildLabel: BUILD,
        packaged: app.isPackaged,
        toolsMode: tools,
        gpuPlan: gpu,
        gpuFallback: parseFallback(readText(fallbackFile)),
        gpuFeatures,
        integrity,
        client,
      });
    },
    ...(desktopUpdater ? { updater: desktopUpdater } : {}),
    // Scrim Tools studio mode (`--tools`): project I/O and local test-game spawner (server + live Scrim.exe window).
    ...(tools
      ? {
          toolsMode: true,
          toolsLauncher: (deliver) => {
            const launcher = new ToolsLauncher({
              serverProgram,
              ...(dev ? { devServer: { program: "bun", args: ["run", join(process.cwd(), "server", "main.ts")] } } : {}),
              clientProgram: process.execPath,
              devUrl: opts.dev,
              ...(!app.isPackaged ? { clientPrefixArgs: [app.getAppPath()] } : {}),
              clientProfile: join(profileDir, "test-profile"),
              exists: existsSync,
              spawnServer: (program, args, env) => startChild(program, args, env, profileDir),
              spawnClient: (program, args, env) => startGuiChild(program, args, env, profileDir),
              token: () => randomBytes(24).toString("base64url"),
              later: (fn, ms) => {
                const timer = setTimeout(fn, ms);
                return () => clearTimeout(timer);
              },
              onStatus: deliver,
              log,
            });
            activeToolsLauncher = launcher;
            return launcher;
          },
        }
      : {}),
  });
  watchGpu({ plan: gpu, fallbackFile, build: BUILD, testRun: opts.bootReport !== null, startedAt: launchedAt(), log });
  app.on("second-instance", () => {
    if (win.isDestroyed()) return;
    if (win.window.isMinimized()) win.window.restore();
    win.window.focus();
  });
  const reportTo = opts.bootReport;
  if (reportTo) {
    const switches = [switchText(gpu.switches), ...process.argv.slice(1).filter((a) => a.startsWith("--"))].filter((s) => s !== "").join(" ");
    const info = { build: BUILD, mode: dev ? "dev" : "bundle", url, appReadyMs: Math.round(Date.now() - launchedAt()), switches };
    // The report asks the game's page: not while other pages pass through the window (an answer lost with its page
    // would never come). The window logs what went wrong with them.
    carried
      .catch(() => undefined)
      .then(() => {
        const trace = opts.bootTrace ? { categories: opts.bootTrace, file: join(userData, TRACE_FILE) } : null;
        const frames = opts.bootOffscreen === "always" ? false : opts.bootOffscreen === "boot" ? () => bringOnScreen(win) : true;
        // (The dev server's page has the debug harness; the bundled one, in a check app alone: src/core/debug-gate.ts.)
        const harness = dev || DEBUG_API;
        return runBootReport(win, reportTo, info, { trace, frames, net: opts.bootNet, sound: opts.bootSound, timeoutMs: opts.bootTimeoutS * 1000, harness }, log);
      })
      .catch((err: unknown) => log(`boot report failed: ${message(err)}`))
      .finally(() => app.quit());
  }
}

/** Say what went wrong (the log, and a dialog: there is no console) and quit. */
function fail(what: string): void {
  log(what);
  dialog.showErrorBox(APP_NAME, what);
  app.quit();
}

if (opts.errors.length > 0) {
  const options = DEBUG_API
    ? "--dev[=URL|PORT], --tools, --query=…, --profile=DIR, --gpu=vulkan|default, --host-bind=ADDRESS, --boot-report=URL"
    : "--tools, --query=…, --profile=DIR, --gpu=vulkan|default, --host-bind=ADDRESS";
  void app.whenReady().then(() => fail(`${opts.errors.join("\n")}\n\nOptions: ${options}`));
} else if (!app.requestSingleInstanceLock()) {
  // This profile's app is already open (the shortcut clicked twice): that window comes to the front instead.
  app.quit();
} else {
  app
    .whenReady()
    .then(start)
    .catch((err: unknown) => fail(`The app could not start: ${message(err)}`));
}
