/**
 * The desktop app's bridge, as the page sees it (docs/plan/milestones/shell.md
 * SH.7; desktop/preload.ts exposes it as `window.scrimDesktop`, the page
 * still sandboxed and isolated; client/desktop-api.ts is its shape): quit,
 * the window's mode — read it, ask for another, hear it change —, hosting a
 * game (the app starts the server program: desktop/host.ts), the datagram
 * socket of the page's link to a server (`laneSocket`: desktop/lane.ts) and
 * nothing else.
 *
 * In a browser there is no bridge: `desktopBridge()` is null, the menus offer
 * no Quit and no Host a game, the settings page shows no window row, a link
 * to a server has both its lanes on its WebSocket, and nothing here does
 * anything.
 */
import type { DatagramSocket } from "../net/lane";
import {
  BRIDGE_GLOBAL,
  cleanBugReportContext,
  cleanBugReportResult,
  cleanDesktopUpdateState,
  cleanHostAnswer,
  cleanLanServers,
  cleanLaunchTestResult,
  cleanTestGameStatus,
  isLaneDatagram,
  isWindowMode,
  type BugReportClientContext,
  type BugReportResult,
  type DesktopBridge,
  type DesktopUpdatePhase,
  type DesktopUpdateState,
  type HostAnswer,
  type HostSetup,
  type LanBridge,
  type LanServerInfo,
  type LaunchTestRequest,
  type LaunchTestResult,
  type TestGameStatus,
  type ToolsBridge,
  type ToolsPackageFiles,
  type UpdaterBridge,
  type WindowMode,
} from "./desktop-api";
import type { WindowPort } from "./config/apply";

export {
  BRIDGE_GLOBAL,
  type BugReportClientContext,
  type BugReportResult,
  type DesktopBridge,
  type DesktopUpdatePhase,
  type DesktopUpdateState,
  type LanBridge,
  type LanServerInfo,
  type LaunchTestRequest,
  type LaunchTestResult,
  type TestGameStatus,
  type ToolsBridge,
  type ToolsPackageFiles,
  type UpdaterBridge,
  type WindowMode,
};

/** The bridge, when the page runs inside the desktop app and what is exposed has the shape this reads; else null. */
export function desktopBridge(host: object = globalThis): DesktopBridge | null {
  const b = (host as Record<string, unknown>)[BRIDGE_GLOBAL] as Partial<Record<keyof DesktopBridge, unknown>> | undefined;
  if (!b || typeof b.quit !== "function" || typeof b.windowMode !== "function" || typeof b.setWindowMode !== "function" || typeof b.onWindowMode !== "function") return null;
  return b as unknown as DesktopBridge;
}

/** Can the page close the app (the menus' Quit shows)? Only through the bridge: a browser's page cannot close itself. */
export const canQuit = (bridge: DesktopBridge | null = desktopBridge()): boolean => bridge !== null;

/** Close the app (nothing where there is no bridge). */
export function quitApp(bridge: DesktopBridge | null = desktopBridge()): void {
  bridge?.quit();
}

/** Can the page host a game (the menu's Host a game shows)? Only inside a desktop app that starts the server for it: a browser's tab cannot accept connections. */
export const canHost = (bridge: DesktopBridge | null = desktopBridge()): boolean => bridge !== null && typeof bridge.host === "function" && typeof bridge.stopHost === "function";

/** What a page that cannot host is answered. */
const NO_HOST: HostAnswer = { ok: false, reason: "missing", message: "This game cannot host: only the desktop app can." };

/** Ask the app to host `setup`: its answer, held to an answer's shape (a bridge that fails, or answers anything else, is "it did not start"). */
export async function hostGame(setup: HostSetup, bridge: DesktopBridge | null = desktopBridge()): Promise<HostAnswer> {
  if (!bridge || !canHost(bridge)) return NO_HOST;
  try {
    return cleanHostAnswer(await bridge.host!(setup)) ?? { ok: false, reason: "start", message: "The app did not say whether the game started." };
  } catch (err) {
    return { ok: false, reason: "start", message: `The app could not start the game (${err instanceof Error ? err.message : String(err)}).` };
  }
}

/** Stop the game this page hosts (nothing where there is no bridge, or it hosts none). */
export function stopHosting(bridge: DesktopBridge | null = desktopBridge()): void {
  try {
    bridge?.stopHost?.();
  } catch {
    // (An app that is going has nobody to stop.)
  }
}

/** Can this page export a local bug report zip? Only inside the desktop app when the bridge exposes `exportBugReport`. */
export const canExportBugReport = (bridge: DesktopBridge | null = desktopBridge()): boolean =>
  bridge !== null && typeof bridge.exportBugReport === "function";

/** Ask the desktop app to write a local sanitized bug-report zip and reveal it in the file manager. */
export async function exportBugReport(ctx: BugReportClientContext = {}, bridge: DesktopBridge | null = desktopBridge()): Promise<BugReportResult> {
  if (!bridge || !canExportBugReport(bridge)) return { ok: false, error: "Bug report export is only available in the desktop app." };
  try {
    return cleanBugReportResult(await bridge.exportBugReport!(cleanBugReportContext(ctx)));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Can this page discover LAN servers over UDP? Only inside the desktop app with its LAN bridge. */
export const canDiscoverLan = (bridge: DesktopBridge | null = desktopBridge()): boolean => {
  const lan = bridge?.lan;
  return lan !== undefined && typeof lan.start === "function" && typeof lan.stop === "function" && typeof lan.onServers === "function";
};

/**
 * The app's UDP LAN server discovery bridge (desktop/lan-discover.ts), with sanitized payloads and error guards;
 * null in browser builds where UDP is unavailable.
 */
export function lanDiscovery(bridge: DesktopBridge | null = desktopBridge()): LanBridge | null {
  if (!canDiscoverLan(bridge)) return null;
  const lan = bridge!.lan!;
  return {
    async start(): Promise<readonly LanServerInfo[]> {
      try {
        return cleanLanServers(await lan.start());
      } catch {
        return [];
      }
    },
    stop(): void {
      try {
        lan.stop();
      } catch {
        // Ignore if app is closing.
      }
    },
    onServers(listener: (servers: readonly LanServerInfo[]) => void): () => void {
      try {
        return lan.onServers((raw) => listener(cleanLanServers(raw)));
      } catch {
        return () => {};
      }
    },
  };
}

/** Can this page use Scrim Tools desktop APIs (project I/O & test game spawner)? Only in `--tools` mode. */
export const canUseTools = (bridge: DesktopBridge | null = desktopBridge()): boolean => {
  const t = bridge?.tools;
  return (
    t !== undefined &&
    typeof t.readProject === "function" &&
    typeof t.writeProjectFile === "function" &&
    typeof t.revealProject === "function" &&
    typeof t.launchTestGame === "function" &&
    typeof t.stopTestGame === "function" &&
    typeof t.onTestStatus === "function"
  );
};

/**
 * The Scrim Tools bridge (`desktop/tools-launch.ts`, `desktop/addons.ts`) with sanitized results and error guards;
 * null in the player `Scrim.exe` client and browser builds.
 */
export function toolsBridge(bridge: DesktopBridge | null = desktopBridge()): ToolsBridge | null {
  if (!canUseTools(bridge)) return null;
  const tools = bridge!.tools!;
  return {
    async readProject(name: string): Promise<ToolsPackageFiles | null> {
      try {
        return await tools.readProject(name);
      } catch {
        return null;
      }
    },
    async writeProjectFile(name: string, relPath: string, content: string): Promise<{ readonly ok: boolean; readonly error?: string }> {
      try {
        const res = await tools.writeProjectFile(name, relPath, content);
        return res && typeof res.ok === "boolean" ? res : { ok: false, error: "Could not write project file." };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async revealProject(name: string): Promise<boolean> {
      try {
        return (await tools.revealProject(name)) === true;
      } catch {
        return false;
      }
    },
    async launchTestGame(req: LaunchTestRequest): Promise<LaunchTestResult> {
      try {
        return cleanLaunchTestResult(await tools.launchTestGame(req)) ?? { ok: false, error: "Could not launch test game." };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async stopTestGame(): Promise<void> {
      try {
        await tools.stopTestGame();
      } catch {
        // Ignore if app is closing.
      }
    },
    onTestStatus(listener: (status: TestGameStatus) => void): () => void {
      try {
        return tools.onTestStatus((raw) => {
          const clean = cleanTestGameStatus(raw);
          if (clean) listener(clean);
        });
      } catch {
        return () => {};
      }
    },
  };
}

/** Can this page use the desktop click-to-update auto-updater? Only inside the desktop app with its updater bridge. */
export const canUseUpdater = (bridge: DesktopBridge | null = desktopBridge()): boolean => {
  const u = bridge?.updater;
  return (
    u !== undefined &&
    typeof u.state === "function" &&
    typeof u.download === "function" &&
    typeof u.install === "function" &&
    typeof u.onState === "function"
  );
};

/**
 * The desktop click-to-update auto-updater bridge (`desktop/updater.ts`) with sanitized payloads and error guards;
 * null in browser builds.
 */
export function desktopUpdater(bridge: DesktopBridge | null = desktopBridge()): UpdaterBridge | null {
  if (!canUseUpdater(bridge)) return null;
  const u = bridge!.updater!;
  const fallbackIdle: DesktopUpdateState = { phase: "idle", canInstall: false };
  return {
    async state(): Promise<DesktopUpdateState> {
      try {
        return cleanDesktopUpdateState(await u.state()) ?? fallbackIdle;
      } catch {
        return fallbackIdle;
      }
    },
    async download(): Promise<DesktopUpdateState> {
      try {
        return cleanDesktopUpdateState(await u.download()) ?? { phase: "error", message: "Update download failed.", canInstall: false };
      } catch (err) {
        return { phase: "error", message: err instanceof Error ? err.message : String(err), canInstall: false };
      }
    },
    async install(): Promise<boolean> {
      try {
        return (await u.install()) === true;
      } catch {
        return false;
      }
    },
    onState(listener: (state: DesktopUpdateState) => void): () => void {
      try {
        return u.onState((raw) => {
          const clean = cleanDesktopUpdateState(raw);
          if (clean) listener(clean);
        });
      } catch {
        return () => {};
      }
    },
  };
}

/** Datagrams kept while the app opens its socket (the lane's first probes). */
const LANE_WAITING_MOST = 8;

/**
 * The app's datagram socket as a link's lane takes one (net/lane.ts `DatagramSocket`; client/join/join.ts
 * `JoinEnv.datagrams`), or null: no bridge, or an app without the socket. The page names no address — the app sends
 * to the server the page's WebSocket went to, at the port that server tells the app — so the port the lane is
 * offered is not passed on. A bridge that fails is a lane with no socket: the link stays on its WebSocket.
 */
export function laneSocket(bridge: DesktopBridge | null = desktopBridge()): DatagramSocket | null {
  const lane = bridge?.lane;
  if (!lane || typeof lane.open !== "function" || typeof lane.send !== "function" || typeof lane.onDatagram !== "function" || typeof lane.close !== "function") return null;
  let ready = false;
  let closed = false;
  let off: (() => void) | null = null;
  const waiting: Uint8Array[] = [];
  return {
    open() {
      if (closed) return;
      let asked: Promise<boolean>;
      try {
        asked = Promise.resolve(lane.open());
      } catch {
        return;
      }
      void asked.then(
        (ok) => {
          if (closed || ok !== true) return;
          ready = true;
          for (const bytes of waiting.splice(0)) lane.send(bytes);
        },
        () => {},
      );
    },
    send(bytes) {
      if (closed) return;
      if (ready) lane.send(bytes);
      else if (waiting.length < LANE_WAITING_MOST) waiting.push(bytes);
    },
    receive(handler) {
      off?.();
      // (What the bridge hands over is held to a datagram's shape here too: the page trusts what it reads, not who wrote it.)
      off = lane.onDatagram((bytes) => {
        if (!closed && isLaneDatagram(bytes)) handler(bytes);
      });
    },
    close() {
      if (closed) return;
      closed = true;
      waiting.length = 0;
      off?.();
      off = null;
      try {
        lane.close();
      } catch {
        // (An app that is going has nothing to close.)
      }
    },
  };
}

/**
 * The app's window, for the settings (client/config/apply.ts `WindowPort`): its mode as the app last said — asked for
 * once at the start, then heard as it changes —, and the way to ask for another. `changed` hears every change with
 * what it was (the settings page shows it at once).
 */
export class DesktopWindow implements WindowPort {
  mode: WindowMode | null = null;
  private readonly off: () => void;

  constructor(
    private readonly bridge: DesktopBridge,
    private readonly changed: (mode: WindowMode, before: WindowMode | null) => void = () => {},
  ) {
    this.off = bridge.onWindowMode((mode) => this.heard(mode));
    void bridge.windowMode().then(
      (mode) => this.heard(mode),
      () => {},
    );
  }

  setMode(mode: string): void {
    if (!isWindowMode(mode)) return;
    void this.bridge.setWindowMode(mode).then(
      (now) => this.heard(now),
      () => {},
    );
  }

  dispose(): void {
    this.off();
  }

  private heard(mode: unknown): void {
    if (!isWindowMode(mode) || mode === this.mode) return;
    const before = this.mode;
    this.mode = mode;
    this.changed(mode, before);
  }
}
