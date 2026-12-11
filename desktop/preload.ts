/**
 * The preload of the game's window (docs/plan/milestones/shell.md SH.7; desktop/build.ts bundles it beside the main
 * process, desktop/window.ts names it): it runs before the page, in a world of its own — the page stays sandboxed,
 * its context isolated, with no Node — and writes one object into the page's world (`window.scrimDesktop`,
 * src/client/desktop-api.ts): quit, the window's mode — read it, ask for another, hear it change —, hosting a
 * game: a setup of plain values to start the server with, and the word to stop it —, the player's replays, files
 * in the app's profile known by the names the app gave them, and the datagram socket of the page's link to a server:
 * bytes out and in, to the server the app saw the page join. Nothing else.
 *
 * Every call is a message to the app (desktop/bridge.ts answers); the page is handed no Electron object, only plain
 * values and its own listener's results. It is given to the game's own page alone (the app names that page's origin
 * on the page's command line: desktop/window.ts).
 */
import { contextBridge, ipcRenderer } from "electron";
import {
  BRIDGE_GLOBAL,
  cleanBugReportContext,
  cleanBugReportResult,
  cleanCreateAddonPackage,
  cleanDesktopUpdateState,
  cleanHostSetup,
  cleanIntegrityReport,
  cleanLanServers,
  cleanLaunchTestRequest,
  cleanTestGameStatus,
  cleanToolsProjectPath,
  isAddonName,
  isAddonPackageName,
  isLaneDatagram,
  isReplayName,
  isWindowMode,
  REPLAY_BYTES_MOST,
  TOOLS_FILE_BYTES_MOST,
  type AddonMeta,
  type AddonPackagePayload,
  type AddonScriptEntry,
  type CreateAddonPackageResult,
  type DesktopBridge,
  type DesktopUpdateState,
  type HostAnswer,
  type LanServerInfo,
  type LaunchTestResult,
  type ReplayFileInfo,
  type ReplayPicked,
  type ToolsBridge,
  type ToolsPackageFiles,
  type WindowMode,
  type WriteProjectFileResult,
} from "../src/client/desktop-api";
import { CHANNEL, ORIGIN_ARG, TOOLS_ARG } from "./channels";

/** The origin of the game's own page, as the app says it on this page's command line (`ORIGIN_ARG`); "": not said. */
const gameOrigin = process.argv.find((a) => a.startsWith(ORIGIN_ARG))?.slice(ORIGIN_ARG.length) ?? "";
/** True only when this Electron window was launched in Scrim Tools mode (`--tools`). */
const toolsMode = process.argv.includes(TOOLS_ARG);

const toolsBridgeApi: ToolsBridge = {
  readProject: (name) => (isAddonPackageName(name) ? (ipcRenderer.invoke(CHANNEL.toolsReadProject, name) as Promise<ToolsPackageFiles | null>) : Promise.resolve(null)),
  writeProjectFile: (name, relPath, content) => {
    const cleanRel = cleanToolsProjectPath(relPath);
    if (!isAddonPackageName(name) || !cleanRel || typeof content !== "string" || content.length > TOOLS_FILE_BYTES_MOST) {
      return Promise.resolve<WriteProjectFileResult>({ ok: false, error: "Invalid project file request." });
    }
    return ipcRenderer.invoke(CHANNEL.toolsWriteFile, name, cleanRel, content) as Promise<WriteProjectFileResult>;
  },
  revealProject: (name) => (isAddonPackageName(name) ? (ipcRenderer.invoke(CHANNEL.toolsRevealProject, name) as Promise<boolean>) : Promise.resolve(false)),
  launchTestGame: (req) => {
    const clean = cleanLaunchTestRequest(req);
    if (!clean) return Promise.resolve<LaunchTestResult>({ ok: false, error: "Invalid test launch options." });
    return ipcRenderer.invoke(CHANNEL.toolsLaunchTest, clean) as Promise<LaunchTestResult>;
  },
  stopTestGame: () => (ipcRenderer.invoke(CHANNEL.toolsStopTest) as Promise<unknown>).then(() => undefined),
  onTestStatus(listener) {
    const heard = (_event: unknown, status: unknown): void => {
      const clean = cleanTestGameStatus(status);
      if (clean) listener(clean);
    };
    ipcRenderer.on(CHANNEL.toolsTestStatus, heard);
    return () => {
      ipcRenderer.removeListener(CHANNEL.toolsTestStatus, heard);
    };
  },
};

const bridge: DesktopBridge = {
  quit: () => {
    ipcRenderer.send(CHANNEL.quit);
  },
  windowMode: () => ipcRenderer.invoke(CHANNEL.mode) as Promise<WindowMode>,
  // (Only a mode crosses: what is not one is answered the mode as it is.)
  setWindowMode: (mode) => (isWindowMode(mode) ? ipcRenderer.invoke(CHANNEL.setMode, mode) : ipcRenderer.invoke(CHANNEL.mode)) as Promise<WindowMode>,
  onWindowMode(listener) {
    const heard = (_event: unknown, mode: unknown): void => {
      if (isWindowMode(mode)) listener(mode);
    };
    ipcRenderer.on(CHANNEL.changed, heard);
    // (Nothing of Electron's goes back to the page: the way to stop answers nothing.)
    return () => {
      ipcRenderer.removeListener(CHANNEL.changed, heard);
    };
  },
  // (Only a setup crosses, as plain values held to their ranges: what is not one is answered here.)
  host: (setup) => {
    const clean = cleanHostSetup(setup);
    if (!clean) return Promise.resolve<HostAnswer>({ ok: false, reason: "setup", message: "That is not a game the app can host." });
    return ipcRenderer.invoke(CHANNEL.host, clean) as Promise<HostAnswer>;
  },
  stopHost: () => {
    ipcRenderer.send(CHANNEL.stopHost);
  },
  // The player's replays (desktop/replays.ts). Only a name the app made crosses, and bytes no larger than a replay is:
  // what is neither is answered here.
  replays: {
    list: () => ipcRenderer.invoke(CHANNEL.replays) as Promise<readonly ReplayFileInfo[]>,
    read: (name) => (isReplayName(name) ? (ipcRenderer.invoke(CHANNEL.replayRead, name) as Promise<Uint8Array | null>) : Promise.resolve(null)),
    save: (bytes) => (bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= REPLAY_BYTES_MOST ? (ipcRenderer.invoke(CHANNEL.replaySave, bytes) as Promise<string | null>) : Promise.resolve(null)),
    remove: (name) => (isReplayName(name) ? (ipcRenderer.invoke(CHANNEL.replayRemove, name) as Promise<boolean>) : Promise.resolve(false)),
    reveal: (name) => (isReplayName(name) ? (ipcRenderer.invoke(CHANNEL.replayReveal, name) as Promise<boolean>) : Promise.resolve(false)),
    pick: () => ipcRenderer.invoke(CHANNEL.replayPick) as Promise<ReplayPicked>,
  },
  // The datagram socket of the page's link (desktop/lane.ts). Only a datagram crosses — bytes of a datagram's size
  // that say they are a lane's — and no address: where they go is the app's to know.
  lane: {
    open: () => (ipcRenderer.invoke(CHANNEL.laneOpen) as Promise<unknown>).then((ok) => ok === true),
    send: (bytes) => {
      if (isLaneDatagram(bytes)) ipcRenderer.send(CHANNEL.laneSend, bytes);
    },
    onDatagram(listener) {
      const heard = (_event: unknown, bytes: unknown): void => {
        if (isLaneDatagram(bytes)) listener(bytes);
      };
      ipcRenderer.on(CHANNEL.laneData, heard);
      return () => {
        ipcRenderer.removeListener(CHANNEL.laneData, heard);
      };
    },
    close: () => {
      ipcRenderer.send(CHANNEL.laneClose);
    },
  },
  // The profile's addons/ (desktop/addons.ts): only an addon's bare name crosses — what is none is answered here.
  addons: {
    list: () => ipcRenderer.invoke(CHANNEL.addons) as Promise<readonly string[]>,
    read: (name) => (isAddonName(name) ? (ipcRenderer.invoke(CHANNEL.addonRead, name) as Promise<string | null>) : Promise.resolve(null)),
    readScripts: (name) => (isAddonName(name) ? (ipcRenderer.invoke(CHANNEL.addonReadScripts, name) as Promise<readonly AddonScriptEntry[] | null>) : Promise.resolve(null)),
    meta: (name) => (isAddonName(name) ? (ipcRenderer.invoke(CHANNEL.addonMeta, name) as Promise<AddonMeta | null>) : Promise.resolve(null)),
    packageData: (name) => (isAddonName(name) ? (ipcRenderer.invoke(CHANNEL.addonPackageData, name) as Promise<AddonPackagePayload | null>) : Promise.resolve(null)),
    createPackage: (req) => {
      const clean = cleanCreateAddonPackage(req);
      if (!clean) return Promise.resolve<CreateAddonPackageResult>({ ok: false, error: "Invalid package options." });
      return ipcRenderer.invoke(CHANNEL.addonCreatePackage, clean) as Promise<CreateAddonPackageResult>;
    },
    writePackageMap: (name, json) => (isAddonPackageName(name) && typeof json === "string" && json.length > 0 && json.length <= 4_000_000 ? (ipcRenderer.invoke(CHANNEL.addonWriteMap, name, json) as Promise<boolean>) : Promise.resolve(false)),
    reveal: () => ipcRenderer.invoke(CHANNEL.addonReveal) as Promise<boolean>,
  },
  // UDP LAN server discovery (desktop/lan-discover.ts): started on demand while the Join screen is open.
  lan: {
    start: () => (ipcRenderer.invoke(CHANNEL.lanStart) as Promise<unknown>).then((list) => cleanLanServers(list)),
    stop: () => {
      ipcRenderer.send(CHANNEL.lanStop);
    },
    onServers(listener) {
      const heard = (_event: unknown, servers: unknown): void => {
        listener(cleanLanServers(servers));
      };
      ipcRenderer.on(CHANNEL.lanServers, heard);
      return () => {
        ipcRenderer.removeListener(CHANNEL.lanServers, heard);
      };
    },
  },
  onLanServers(listener: (servers: readonly LanServerInfo[]) => void) {
    const heard = (_event: unknown, servers: unknown): void => {
      listener(cleanLanServers(servers));
    };
    ipcRenderer.on(CHANNEL.lanServers, heard);
    return () => {
      ipcRenderer.removeListener(CHANNEL.lanServers, heard);
    };
  },
  ...(toolsMode ? { tools: toolsBridgeApi } : {}),
  verifyIntegrity: () => (ipcRenderer.invoke(CHANNEL.verifyIntegrity) as Promise<unknown>).then(cleanIntegrityReport),
  exportBugReport: (ctx) => (ipcRenderer.invoke(CHANNEL.exportBugReport, cleanBugReportContext(ctx)) as Promise<unknown>).then(cleanBugReportResult),
  updater: {
    state: () =>
      (ipcRenderer.invoke(CHANNEL.updateState) as Promise<unknown>).then(
        (s) => cleanDesktopUpdateState(s) ?? ({ phase: "idle", canInstall: false } satisfies DesktopUpdateState),
      ),
    download: () =>
      (ipcRenderer.invoke(CHANNEL.updateDownload) as Promise<unknown>).then(
        (s) => cleanDesktopUpdateState(s) ?? ({ phase: "error", message: "Updater unavailable.", canInstall: false } satisfies DesktopUpdateState),
      ),
    install: () => (ipcRenderer.invoke(CHANNEL.updateInstall) as Promise<unknown>).then((ok) => ok === true),
    onState(listener) {
      const heard = (_event: unknown, state: unknown): void => {
        const clean = cleanDesktopUpdateState(state);
        if (clean) listener(clean);
      };
      ipcRenderer.on(CHANNEL.updateProgress, heard);
      return () => {
        ipcRenderer.removeListener(CHANNEL.updateProgress, heard);
      };
    },
  },
};

// Only the game's own top-level page gets the bridge: subframes (including sandboxed Surface custom UI iframes)
// and other pages shown meanwhile (load-failure messages, legacy settings carry-over) get nothing.
if (window === window.top && gameOrigin !== "" && `${location.protocol}//${location.host}` === gameOrigin) {
  contextBridge.exposeInMainWorld(BRIDGE_GLOBAL, bridge);
  ipcRenderer.send(CHANNEL.hello);
}
