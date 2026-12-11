/**
 * The bridge between the app and its page, the app's side (docs/plan/milestones/shell.md SH.7): what the preload
 * (desktop/preload.ts) asks over IPC is answered here — quit, the window's mode read and set, a game hosted and
 * stopped (desktop/host.ts starts the server program), the player's replays kept as files (desktop/replays.ts), the
 * datagram socket of the page's link to a server opened, written to and let go (desktop/lane.ts) — and a change of
 * the mode is sent to the page. Nothing else crosses: the page stays sandboxed, its context isolated, with no Node.
 *
 * Only the game's own page is answered: a message from any other frame or page that found its way into the window is
 * dropped and logged. A mode that is not one is refused; so is a game to host that is no setup (each value held to
 * its shape and range once more here: src/client/desktop-api.ts `cleanHostSetup`) — the page names no program, no
 * path and no option of its own. A replay is reached by the name the app gave its file, and by no other word: what
 * is not such a name (src/replay/header.ts `isTapeName`: no separator, nothing that leaves the folder) is refused
 * before the folder is asked, and what is kept is a replay's size at most. A datagram is bytes of a datagram's size
 * that say they are a lane's (src/client/desktop-api.ts `isLaneDatagram`), and goes where the app knows the page's
 * server to be: the page names no address.
 *
 * No Electron in here: the IPC, an event's sender and the window are what this needs of them (`BridgeIpc`,
 * `SenderEvent`, `SenderWindow`), so it is tested without the app.
 */
import {
  cleanBugReportContext,
  cleanCreateAddonPackage,
  cleanHostSetup,
  cleanLaunchTestRequest,
  cleanToolsProjectPath,
  isAddonName,
  isAddonPackageName,
  isLaneDatagram,
  isWindowMode,
  TOOLS_FILE_BYTES_MOST,
  type AddonPackagePayload,
  type AddonScriptEntry,
  type BugReportClientContext,
  type BugReportResult,
  type CreateAddonPackageRequest,
  type CreateAddonPackageResult,
  type DesktopUpdateState,
  type HostAnswer,
  type HostSetup,
  type IntegrityReport,
  type LanServerInfo,
  type LaunchTestRequest,
  type LaunchTestResult,
  type ReplayFileInfo,
  type ReplayPicked,
  type ToolsPackageFiles,
  type WindowMode,
  type WriteProjectFileResult,
} from "../src/client/desktop-api";
import type { AddonMeta } from "../src/client/addon-meta";
import type { AddonFolder } from "./addons";
import { isTapeName, TAPE_FILE_MOST } from "../src/replay/header";
import { CHANNEL } from "./channels";
import type { Log } from "./log";
import { urlForLog } from "./log-url";

export { CHANNEL };

/** Who sent a message: the frame's own address, and whether it is its page's main frame. */
export interface BridgeSender {
  readonly url: string;
  readonly main: boolean;
}

/** What says who sent an IPC event (Electron's own, as far as this reads it). */
export interface SenderEvent {
  /** The frame that sent it; null once it has navigated away or is gone. */
  readonly senderFrame: { readonly url: string } | null;
  readonly sender: unknown;
}

/** The window an event must come from: its page, and that page's main frame. */
export interface SenderWindow {
  isDestroyed(): boolean;
  readonly webContents: { readonly mainFrame: unknown };
}

/**
 * Who sent `event`, for the window `win`: its address, and whether it is the main frame of that window's own page —
 * not a frame inside it, not another page's, not a frame that has gone, not a window that is gone.
 */
export function senderOf(event: SenderEvent, win: SenderWindow): BridgeSender {
  const frame = event.senderFrame;
  const mine = !win.isDestroyed() && event.sender === win.webContents;
  return { url: frame?.url ?? "", main: mine && frame !== null && frame === win.webContents.mainFrame };
}

/** What the bridge needs of Electron's IPC, with each event already read down to its sender. */
export interface BridgeIpc {
  on(channel: string, listener: (sender: BridgeSender, ...args: unknown[]) => void): void;
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void;
  /** Take a channel's listener and handler out again. */
  remove(channel: string): void;
}

export interface BridgeOptions {
  /** The origin of the game's page (`app://scrim`, or the dev server's): no other is answered. */
  readonly origin: string;
  /** The window's mode: read, asked for. */
  mode(): WindowMode;
  setMode(mode: WindowMode): WindowMode;
  quit(): void;
  readonly log: Log;
  /** The clock (ms) the changes of mode are spaced by (the process's by default). */
  now?(): number;
  /** Host a game with a setup that is one (desktop/host.ts), and stop the one that is up. Absent: this app hosts none. */
  host?(setup: HostSetup): Promise<HostAnswer>;
  stopHost?(): void;
  /** The player's replays (desktop/replays.ts): files in the profile, by the names the app gave them. Absent: this app keeps none. */
  readonly replays?: ReplayKeeper;
  /** The datagram socket of the page's link to a server (desktop/lane.ts). Absent: this app has none. */
  readonly lane?: LaneKeeper;
  // appended (M10 SC3: scripts)
  /** The profile's addons/ folder (desktop/addons.ts): scripts, full Dota-style packages, metadata, scaffolder, reveal. Absent: this app has none. */
  readonly addons?: Pick<AddonFolder, "list" | "read"> & {
    readScripts?(name: string): readonly AddonScriptEntry[] | null;
    meta?(name: string): AddonMeta | null;
    packageData?(name: string): AddonPackagePayload | null;
    createPackage?(req: CreateAddonPackageRequest): CreateAddonPackageResult;
    writePackageMap?(name: string, json: string): boolean;
    reveal?(): Promise<boolean> | boolean;
  };
  // appended (UDP LAN server discovery — desktop/lan-discover.ts)
  /** Local-network UDP server discovery listener. Absent: this app discovers none. */
  readonly lan?: LanKeeper;
  // appended (client install integrity check — desktop/integrity.ts)
  /** Verify installed files against `resources/integrity.json`. Absent: unverified. */
  verifyIntegrity?(): Promise<IntegrityReport>;
  // appended (local opt-in bug report archive — desktop/bug-report.ts)
  /** Export a local bug report zip and reveal it in the file manager. Absent: unavailable. */
  exportBugReport?(ctx: BugReportClientContext): Promise<BugReportResult>;
  // appended (Scrim Tools desktop split — active only in `--tools` mode)
  /** Custom Game Studio project I/O and local test-game spawner. Absent in player `Scrim.exe`. */
  readonly tools?: ToolsKeeper;
  // appended (click-to-update desktop auto-updater — desktop/updater.ts)
  /** Desktop auto-updater controller. Absent in tests or Tools mode. */
  readonly updater?: UpdaterKeeper;
}

/** Desktop click-to-update auto-updater, as the bridge asks it (`desktop/updater.ts`). */
export interface UpdaterKeeper {
  state(): DesktopUpdateState;
  download(): Promise<DesktopUpdateState>;
  install(): Promise<boolean>;
}

/** Scrim Tools project I/O & local test-game spawner, as the bridge asks it (only wired in `--tools` mode). */
export interface ToolsKeeper {
  readProject(name: string): ToolsPackageFiles | null | Promise<ToolsPackageFiles | null>;
  writeProjectFile(name: string, relPath: string, content: string): WriteProjectFileResult | Promise<WriteProjectFileResult>;
  revealProject(name: string): boolean | Promise<boolean>;
  launchTestGame(req: LaunchTestRequest): Promise<LaunchTestResult>;
  stopTestGame(): Promise<void> | void;
}

/** On-demand UDP LAN server discovery, as the bridge asks it (desktop/lan-discover.ts). */
export interface LanKeeper {
  start(): Promise<readonly LanServerInfo[]> | readonly LanServerInfo[];
  stop(): void;
}

/** The page's datagram socket, as the bridge asks it (desktop/lane.ts `LaneRelay`): every datagram it is handed has been held to a datagram's shape. */
export interface LaneKeeper {
  open(): Promise<boolean>;
  send(bytes: Uint8Array): void;
  close(): void;
}

/** The folder of replays, as the bridge asks it: every name it is handed has been held to the app's own pattern, every buffer to a replay's size. */
export interface ReplayKeeper {
  list(): readonly ReplayFileInfo[];
  read(name: string): Uint8Array | null;
  save(bytes: Uint8Array): string | null;
  remove(name: string): boolean;
  /** Show the file in the system's file manager: false when there is none of that name. */
  reveal(name: string): boolean;
  /** The app's own dialog: the file the player picks is copied in. */
  pick(): Promise<ReplayPicked>;
}

/** The window's mode changes at most this often (ms): a page that asks faster is answered the mode as it is. */
export const MODE_GAP_MS = 250;
/** A game is asked for at most this often (ms): a page that asks faster is told to wait, and no server is started for it. */
export const HOST_GAP_MS = 1000;
/** The dialog that picks a replay opens at most this often (ms), and one at a time. */
export const PICK_GAP_MS = 1000;
/** The datagram socket is asked for at most this often (ms): each asking asks the server for its port. */
export const LANE_GAP_MS = 500;
/** Minimum gap between local test-game launches from Scrim Tools (ms). */
export const TOOLS_LAUNCH_GAP_MS = 500;
/** Minimum gap between local bug-report exports (ms). */
export const BUG_REPORT_GAP_MS = 2000;
/** Minimum gap between OS file-manager reveal requests (ms). */
export const REVEAL_GAP_MS = 1000;
/** Minimum gap between addon package scaffold requests (ms). */
export const CREATE_GAP_MS = 500;
/** Minimum gap between desktop auto-updater download/install triggers (ms). */
export const UPDATE_GAP_MS = 2000;
/** Lines of the log one kind of message may write in a run: a page that repeats itself fills no disk. */
const LOG_CAP = 16;

const ALLOWED_ORIGIN_PROTOCOLS = new Set(["app:", "http:", "https:"]);
const EXTERNAL_URL_MAX = 2048;

/** The origin of an address ("" for one that is none or uses an unsupported scheme like data:/file:/javascript:). */
export function originOf(url: string): string {
  try {
    const u = new URL(url);
    if (!ALLOWED_ORIGIN_PROTOCOLS.has(u.protocol) || u.host === "") return "";
    // (A custom scheme's `origin` reads "null" in some runtimes: scheme and host say it everywhere.)
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

/** Validate an external URL before passing it to `shell.openExternal`: strictly http(s), bounded, no controls or embedded credentials. */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > EXTERNAL_URL_MAX) return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const u = new URL(raw);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.hostname === "") return null;
    if (u.username !== "" || u.password !== "") return null;
    return u.href;
  } catch {
    return null;
  }
}

/**
 * Answer the preload's calls. Returns the way to stop (the window closed).
 *
 * What a page can make the app do is bounded: quit once, change the mode at most every `MODE_GAP_MS`, have one game
 * hosted at a time — asked for at most every `HOST_GAP_MS`, from a setup whose every value is in its range —, and
 * write a handful of lines to the log — never its own words (a refused value is logged by its type alone).
 */
export function serveBridge(ipc: BridgeIpc, o: BridgeOptions): () => void {
  const origin = originOf(o.origin);
  const now = o.now ?? (() => Date.now());
  /** How many lines each kind of message has logged. */
  const logged = new Map<string, number>();
  const log = (kind: string, line: string): void => {
    const n = logged.get(kind) ?? 0;
    if (n >= LOG_CAP) return;
    logged.set(kind, n + 1);
    o.log(n + 1 === LOG_CAP ? `${line} (no more of these are logged)` : line);
  };
  const greeted = new Set<string>();
  let read = false;
  let quitting = false;
  let changedAt = Number.NEGATIVE_INFINITY;
  /** Is the sender the game's own page (its origin, its main frame)? */
  const ours = (sender: BridgeSender): boolean => sender.main && origin !== "" && originOf(sender.url) === origin;
  /** As `ours`; anything else is logged (once per channel and origin) and dropped. */
  const refused = new Set<string>();
  const trusted = (sender: BridgeSender, channel: string): boolean => {
    if (ours(sender)) return true;
    const key = `${channel} ${sender.main ? "" : "frame "}${originOf(sender.url)}`;
    if (!refused.has(key) && refused.size < LOG_CAP * 2) {
      refused.add(key);
      log("refused", `bridge: "${channel}" from ${sender.main ? "" : "a frame of "}${originOf(sender.url) || "an unknown page"} refused`);
    }
    return false;
  };
  // The preload says it is in a page: logged for the game's own (each address once) — another page's has nothing to say.
  ipc.on(CHANNEL.hello, (sender) => {
    if (!ours(sender) || greeted.has(sender.url) || greeted.size >= LOG_CAP) return;
    greeted.add(sender.url);
    o.log(`bridge: the preload is in the page (${urlForLog(sender.url)})`);
  });
  ipc.on(CHANNEL.quit, (sender) => {
    if (!trusted(sender, CHANNEL.quit) || quitting) return;
    quitting = true;
    o.log("bridge: the page asked to quit");
    o.quit();
  });
  ipc.handle(CHANNEL.mode, (sender) => {
    if (!trusted(sender, CHANNEL.mode)) return null;
    const mode = o.mode();
    if (!read) {
      read = true;
      o.log(`bridge: the page read the window's mode: ${mode}`);
    }
    return mode;
  });
  ipc.handle(CHANNEL.setMode, (sender, mode) => {
    if (!trusted(sender, CHANNEL.setMode)) return null;
    if (!isWindowMode(mode)) {
      log("bad mode", `bridge: the page asked for a window mode that is none (a ${mode === null ? "null" : typeof mode})`);
      return o.mode();
    }
    const before = o.mode();
    if (mode === before) return before;
    const at = now();
    if (at - changedAt < MODE_GAP_MS) return before;
    changedAt = at;
    const after = o.setMode(mode);
    log("mode", `bridge: the page asked for the window ${mode}: it is ${after}`);
    return after;
  });
  let hostedAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.host, (sender, raw): HostAnswer | Promise<HostAnswer> | null => {
    if (!trusted(sender, CHANNEL.host)) return null;
    const setup = cleanHostSetup(raw);
    if (!setup) {
      log("bad host", `bridge: the page asked to host a game that is no setup (a ${raw === null ? "null" : typeof raw})`);
      return { ok: false, reason: "setup", message: "That is not a game the app can host." };
    }
    if (!o.host) return { ok: false, reason: "missing", message: "This app cannot host a game." };
    const at = now();
    if (at - hostedAt < HOST_GAP_MS) return { ok: false, reason: "busy", message: "A game was asked for a moment ago: wait a second." };
    hostedAt = at;
    log("host", `bridge: the page asked to host ${setup.mode} on ${setup.map}, port ${setup.port}`);
    return o.host(setup);
  });
  ipc.on(CHANNEL.stopHost, (sender) => {
    if (!trusted(sender, CHANNEL.stopHost)) return;
    o.stopHost?.();
  });
  // The player's replays. A name is one the app made, or nothing is done; bytes are a replay's size at most; what
  // goes wrong on the way (a disk that is full, a file gone meanwhile) is an answer — null, false — never thrown at
  // the page.
  const replays = o.replays;
  const quietly = <T>(what: string, fallback: T, fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      log(`replays ${what}`, `bridge: replays: ${what} failed (${err instanceof Error ? err.name : typeof err})`);
      return fallback;
    }
  };
  // The profile's addons/ (desktop/addons.ts): only a bare name of an addon's shape is read.
  const addons = o.addons;
  ipc.handle(CHANNEL.addons, (sender): readonly string[] => (trusted(sender, CHANNEL.addons) && addons ? quietly("addons", [], () => addons.list()) : []));
  ipc.handle(CHANNEL.addonRead, (sender, name): string | null => (trusted(sender, CHANNEL.addonRead) && addons && isAddonName(name) ? quietly("addon", null, () => addons.read(name)) : null));
  ipc.handle(CHANNEL.addonReadScripts, (sender, name): readonly AddonScriptEntry[] | null => (trusted(sender, CHANNEL.addonReadScripts) && addons?.readScripts && isAddonName(name) ? quietly("addonReadScripts", null, () => addons.readScripts!(name)) : null));
  ipc.handle(CHANNEL.addonMeta, (sender, name): AddonMeta | null => (trusted(sender, CHANNEL.addonMeta) && addons?.meta && isAddonName(name) ? quietly("addonMeta", null, () => addons.meta!(name)) : null));
  ipc.handle(CHANNEL.addonPackageData, (sender, name): AddonPackagePayload | null => (trusted(sender, CHANNEL.addonPackageData) && addons?.packageData && isAddonName(name) ? quietly("addonPackageData", null, () => addons.packageData!(name)) : null));
  let createdAddonAt = Number.NEGATIVE_INFINITY;
  let revealedAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.addonCreatePackage, (sender, raw): CreateAddonPackageResult => {
    if (!trusted(sender, CHANNEL.addonCreatePackage) || !addons?.createPackage) return { ok: false, error: "Package creation is unavailable." };
    const clean = cleanCreateAddonPackage(raw);
    if (!clean) return { ok: false, error: "Invalid package options." };
    const at = now();
    if (at - createdAddonAt < CREATE_GAP_MS) return { ok: false, error: "A package was just created: wait a moment." };
    createdAddonAt = at;
    return quietly("addonCreatePackage", { ok: false, error: "Could not create package." }, () => addons.createPackage!(clean));
  });
  ipc.handle(CHANNEL.addonWriteMap, (sender, name, json): boolean => {
    if (!trusted(sender, CHANNEL.addonWriteMap) || !addons?.writePackageMap || !isAddonPackageName(name) || typeof json !== "string" || json.length === 0 || json.length > 4_000_000) return false;
    return quietly("addonWriteMap", false, () => addons.writePackageMap!(name, json));
  });
  ipc.handle(CHANNEL.addonReveal, async (sender): Promise<boolean> => {
    if (!trusted(sender, CHANNEL.addonReveal) || !addons?.reveal) return false;
    const at = now();
    if (at - revealedAt < REVEAL_GAP_MS) return false;
    revealedAt = at;
    try {
      return (await addons.reveal()) === true;
    } catch (err) {
      log("addons reveal", `bridge: addons: reveal failed (${err instanceof Error ? err.name : typeof err})`);
      return false;
    }
  });
  ipc.handle(CHANNEL.replays, (sender): readonly ReplayFileInfo[] => (trusted(sender, CHANNEL.replays) && replays ? quietly("list", [], () => replays.list()) : []));
  ipc.handle(CHANNEL.replayRead, (sender, name): Uint8Array | null => (trusted(sender, CHANNEL.replayRead) && replays && isTapeName(name) ? quietly("read", null, () => replays.read(name)) : null));
  ipc.handle(CHANNEL.replaySave, (sender, bytes): string | null => {
    if (!trusted(sender, CHANNEL.replaySave) || !replays) return null;
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > TAPE_FILE_MOST) {
      log("bad replay", `bridge: the page asked to keep a replay that is none (a ${bytes === null ? "null" : typeof bytes})`);
      return null;
    }
    const name = quietly("save", null, () => replays.save(bytes));
    log("replay", name === null ? `bridge: a replay of ${bytes.length} bytes was not kept (it is none, or the folder is full)` : `bridge: a replay kept: ${name} (${bytes.length} bytes)`);
    return name;
  });
  ipc.handle(CHANNEL.replayRemove, (sender, name): boolean => trusted(sender, CHANNEL.replayRemove) && replays !== undefined && isTapeName(name) && quietly("remove", false, () => replays.remove(name)));
  ipc.handle(CHANNEL.replayReveal, (sender, name): boolean => trusted(sender, CHANNEL.replayReveal) && replays !== undefined && isTapeName(name) && quietly("reveal", false, () => replays.reveal(name)));
  let picking = false;
  let pickedAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.replayPick, async (sender): Promise<ReplayPicked> => {
    if (!trusted(sender, CHANNEL.replayPick) || !replays) return null;
    const at = now();
    // (One dialog at a time, and no stream of them: a page cannot bury its player under dialogs.)
    if (picking || at - pickedAt < PICK_GAP_MS) return null;
    picking = true;
    pickedAt = at;
    try {
      return await replays.pick();
    } catch (err) {
      log("replays pick", `bridge: replays: pick failed (${err instanceof Error ? err.name : typeof err})`);
      return null;
    } finally {
      picking = false;
    }
  });
  // The datagram socket of the page's link to a server (desktop/lane.ts): where it goes is the app's to know. A
  // datagram is 64 a second's business: nothing of it is logged but the first that is none.
  const lane = o.lane;
  let laneAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.laneOpen, async (sender): Promise<boolean> => {
    if (!trusted(sender, CHANNEL.laneOpen) || !lane) return false;
    const at = now();
    if (at - laneAt < LANE_GAP_MS) return false;
    laneAt = at;
    try {
      return (await lane.open()) === true;
    } catch (err) {
      log("lane open", `bridge: lane: open failed (${err instanceof Error ? err.name : typeof err})`);
      return false;
    }
  });
  ipc.on(CHANNEL.laneSend, (sender, bytes) => {
    if (!lane || !ours(sender)) return;
    if (!isLaneDatagram(bytes)) return log("bad datagram", `bridge: the page sent a datagram that is none (a ${bytes === null ? "null" : typeof bytes})`);
    lane.send(bytes);
  });
  ipc.on(CHANNEL.laneClose, (sender) => {
    if (lane && ours(sender)) lane.close();
  });
  // UDP LAN server discovery (desktop/lan-discover.ts): started on demand when the Join screen opens, stopped when it leaves.
  const lan = o.lan;
  ipc.handle(CHANNEL.lanStart, async (sender): Promise<readonly LanServerInfo[]> => {
    if (!trusted(sender, CHANNEL.lanStart) || !lan) return [];
    try {
      return await lan.start();
    } catch (err) {
      log("lan start", `bridge: lan: start failed (${err instanceof Error ? err.name : typeof err})`);
      return [];
    }
  });
  ipc.on(CHANNEL.lanStop, (sender) => {
    if (lan && ours(sender)) lan.stop();
  });
  // Scrim Tools project I/O & local test-game spawner (only wired in `--tools` mode; refused in player Scrim.exe).
  const tools = o.tools;
  let launchedTestAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.toolsReadProject, async (sender, name): Promise<ToolsPackageFiles | null> => {
    if (!trusted(sender, CHANNEL.toolsReadProject) || !tools || !isAddonPackageName(name)) return null;
    try {
      return await tools.readProject(name);
    } catch (err) {
      log("tools readProject", `bridge: tools: readProject failed (${err instanceof Error ? err.name : typeof err})`);
      return null;
    }
  });
  ipc.handle(CHANNEL.toolsWriteFile, async (sender, name, relPath, content): Promise<WriteProjectFileResult> => {
    if (!trusted(sender, CHANNEL.toolsWriteFile) || !tools) return { ok: false, error: "Scrim Tools file writing is unavailable." };
    const cleanRel = cleanToolsProjectPath(relPath);
    if (!isAddonPackageName(name) || !cleanRel || typeof content !== "string" || content.length > TOOLS_FILE_BYTES_MOST) {
      return { ok: false, error: "Invalid project file request." };
    }
    try {
      return await tools.writeProjectFile(name, cleanRel, content);
    } catch (err) {
      log("tools writeProjectFile", `bridge: tools: writeProjectFile failed (${err instanceof Error ? err.name : typeof err})`);
      return { ok: false, error: "Could not write project file." };
    }
  });
  ipc.handle(CHANNEL.toolsRevealProject, async (sender, name): Promise<boolean> => {
    if (!trusted(sender, CHANNEL.toolsRevealProject) || !tools || !isAddonPackageName(name)) return false;
    const at = now();
    if (at - revealedAt < REVEAL_GAP_MS) return false;
    revealedAt = at;
    try {
      return (await tools.revealProject(name)) === true;
    } catch (err) {
      log("tools revealProject", `bridge: tools: revealProject failed (${err instanceof Error ? err.name : typeof err})`);
      return false;
    }
  });
  ipc.handle(CHANNEL.toolsLaunchTest, async (sender, raw): Promise<LaunchTestResult> => {
    if (!trusted(sender, CHANNEL.toolsLaunchTest) || !tools) return { ok: false, error: "Test game launching is only available in Scrim Tools." };
    const clean = cleanLaunchTestRequest(raw);
    if (!clean) {
      log("bad toolsLaunch", `bridge: the page asked to launch a test game with invalid options (a ${raw === null ? "null" : typeof raw})`);
      return { ok: false, error: "Invalid test launch options." };
    }
    const at = now();
    if (at - launchedTestAt < TOOLS_LAUNCH_GAP_MS) return { ok: false, error: "A test game was launched a moment ago: wait a second." };
    launchedTestAt = at;
    log("tools launch", `bridge: tools launching test game for ${clean.addon}`);
    try {
      return await tools.launchTestGame(clean);
    } catch (err) {
      log("tools launch err", `bridge: tools: launchTestGame failed (${err instanceof Error ? err.name : typeof err})`);
      return { ok: false, error: "Could not launch test game." };
    }
  });
  ipc.handle(CHANNEL.toolsStopTest, async (sender): Promise<void> => {
    if (!trusted(sender, CHANNEL.toolsStopTest) || !tools) return;
    try {
      await tools.stopTestGame();
    } catch (err) {
      log("tools stop err", `bridge: tools: stopTestGame failed (${err instanceof Error ? err.name : typeof err})`);
    }
  });
  ipc.handle(CHANNEL.verifyIntegrity, async (sender): Promise<IntegrityReport | null> => {
    if (!trusted(sender, CHANNEL.verifyIntegrity) || !o.verifyIntegrity) return null;
    try {
      return await o.verifyIntegrity();
    } catch (err) {
      log("integrity err", `bridge: verifyIntegrity failed (${err instanceof Error ? err.name : typeof err})`);
      return null;
    }
  });
  let bugReportAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.exportBugReport, async (sender, raw): Promise<BugReportResult> => {
    if (!trusted(sender, CHANNEL.exportBugReport) || !o.exportBugReport) return { ok: false, error: "Bug report export is unavailable." };
    const at = now();
    if (at - bugReportAt < BUG_REPORT_GAP_MS) return { ok: false, error: "A bug report was just exported: wait a moment." };
    bugReportAt = at;
    try {
      const result = await o.exportBugReport(cleanBugReportContext(raw));
      if (result.ok) log("bug report", `bridge: exported bug report ${result.filename} (${result.bytes} bytes)`);
      else log("bug report err", `bridge: exportBugReport failed (${result.error})`);
      return result;
    } catch (err) {
      log("bug report err", `bridge: exportBugReport failed (${err instanceof Error ? err.name : typeof err})`);
      return { ok: false, error: "Could not export bug report." };
    }
  });
  const updater = o.updater;
  ipc.handle(CHANNEL.updateState, (sender): DesktopUpdateState | null => {
    if (!trusted(sender, CHANNEL.updateState)) return null;
    if (!updater) return { phase: "idle", canInstall: false };
    try {
      return updater.state();
    } catch (err) {
      log("update state err", `bridge: updateState failed (${err instanceof Error ? err.name : typeof err})`);
      return { phase: "idle", canInstall: false };
    }
  });
  let updateDownloadAt = Number.NEGATIVE_INFINITY;
  let updateInstallAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.updateDownload, async (sender): Promise<DesktopUpdateState | null> => {
    if (!trusted(sender, CHANNEL.updateDownload)) return null;
    if (!updater) return { phase: "error", message: "Updater is unavailable.", canInstall: false };
    const at = now();
    if (at - updateDownloadAt < UPDATE_GAP_MS) return updater.state();
    updateDownloadAt = at;
    log("update download", "bridge: the page asked to download an update");
    try {
      return await updater.download();
    } catch (err) {
      log("update download err", `bridge: updateDownload failed (${err instanceof Error ? err.name : typeof err})`);
      return { phase: "error", message: "Update download failed.", canInstall: false };
    }
  });
  ipc.handle(CHANNEL.updateInstall, async (sender): Promise<boolean> => {
    if (!trusted(sender, CHANNEL.updateInstall) || !updater) return false;
    const at = now();
    if (at - updateInstallAt < UPDATE_GAP_MS) return false;
    updateInstallAt = at;
    log("update install", "bridge: the page asked to install the staged update");
    try {
      return (await updater.install()) === true;
    } catch (err) {
      log("update install err", `bridge: updateInstall failed (${err instanceof Error ? err.name : typeof err})`);
      return false;
    }
  });
  return () => {
    lane?.close();
    lan?.stop();
    void tools?.stopTestGame();
    for (const channel of [
      CHANNEL.hello,
      CHANNEL.quit,
      CHANNEL.mode,
      CHANNEL.setMode,
      CHANNEL.host,
      CHANNEL.stopHost,
      CHANNEL.replays,
      CHANNEL.replayRead,
      CHANNEL.replaySave,
      CHANNEL.replayRemove,
      CHANNEL.replayReveal,
      CHANNEL.replayPick,
      CHANNEL.laneOpen,
      CHANNEL.laneSend,
      CHANNEL.laneClose,
      CHANNEL.addons,
      CHANNEL.addonRead,
      CHANNEL.addonReadScripts,
      CHANNEL.addonMeta,
      CHANNEL.addonPackageData,
      CHANNEL.addonCreatePackage,
      CHANNEL.addonWriteMap,
      CHANNEL.addonReveal,
      CHANNEL.lanStart,
      CHANNEL.lanStop,
      CHANNEL.toolsReadProject,
      CHANNEL.toolsWriteFile,
      CHANNEL.toolsRevealProject,
      CHANNEL.toolsLaunchTest,
      CHANNEL.toolsStopTest,
      CHANNEL.verifyIntegrity,
      CHANNEL.exportBugReport,
      CHANNEL.updateState,
      CHANNEL.updateDownload,
      CHANNEL.updateInstall,
    ]) ipc.remove(channel);
  };
}
