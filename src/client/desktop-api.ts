/**
 * What the desktop app exposes to its page (docs/plan/milestones/shell.md
 * SH.7), as both sides read it: the app's preload writes it
 * (desktop/preload.ts), the page reads it (client/desktop-bridge.ts). Quit,
 * the window's mode — read it, ask for another, hear it change — and, since
 * a browser's tab cannot accept connections (docs/plan D2), hosting a game:
 * the page asks the app to start the server program with a setup, and to
 * stop it (desktop/host.ts) — the player's replays, kept as files in the
 * app's profile (desktop/replays.ts): listed, read, kept, removed, shown in
 * the file manager, one brought in by the app's own dialog — and a datagram
 * socket for the link the page has to a server (desktop/lane.ts): a page
 * cannot open one, and what may be lost travels far better on one
 * (net/lane.ts). Nothing else.
 *
 * What the page may ask to host is a setup of plain values, each held to a
 * shape and a range here (`cleanHostSetup`: the preload checks it before it
 * crosses, the app again on its side): a page names no program, no path and
 * no option of its own.
 *
 * It imports only the match-rule definitions (pure data, no runtime imports):
 * the preload stays self-contained and requires only `electron`.
 */
import { RULE_DEFS } from "../sim/match-rules/defs";
import type { AddonMeta } from "./addon-meta";
import { cleanIntegrityReport, type IntegrityReport } from "../core/integrity";
export { cleanIntegrityReport, type IntegrityReport };
export type { AddonMeta };

/** The window's modes: a framed window; the whole screen without a frame; the screen as the game's own. */
export const WINDOW_MODES = ["windowed", "borderless", "fullscreen"] as const;
export type WindowMode = (typeof WINDOW_MODES)[number];

export const isWindowMode = (v: unknown): v is WindowMode => typeof v === "string" && (WINDOW_MODES as readonly string[]).includes(v);

/** The global the preload writes in the page's world. */
export const BRIDGE_GLOBAL = "scrimDesktop";

/** A game to host, as the page asks for it (the host screen's setup: ui/shell/host.ts). */
export interface HostSetup {
  /** The game (a mode's id) and its map (a map's id). */
  readonly mode: string;
  readonly map: string;
  /** The seats a side, by team: bots until players take them. */
  readonly bots: readonly number[];
  /** How well the bots fight (a difficulty's id). */
  readonly difficulty: string;
  /** The hour it opens at (0..24), and its weather (a preset's name). */
  readonly hour: number;
  readonly weather: string;
  /** The most players at once, and the port it listens on. */
  readonly maxPlayers: number;
  readonly port: number;
  /** The game's name, as whoever joins is told it. */
  readonly name: string;
  // appended (a game played in more than one form: the host screen's "Match" row — ui/shell/host.ts)
  /** The rounds or points that win it, and its minutes, where the form picked says (absent: the mode's own). */
  readonly limit?: number;
  readonly minutes?: number;
  // appended (match rules: sim/match-rules/ — each the server's flag `--<name>=<value>`)
  /** The match rules that differ from the game's own, by their flags' names ("friendly-fire": true); absent: none. */
  readonly rules?: Readonly<Record<string, number | boolean>>;
  // appended (M10 SC3: scripts — the setup's Scripts row; each the server's `--script=<name>`, found in the profile's addons/)
  /** The scripts it runs: files of the profile's addons/ folder, by name; absent: none. */
  readonly scripts?: readonly string[];
  // appended (Dota-style Custom Game addon package — server's `--addon=<name>`)
  /** Folder addon package name in `addons/` to boot as a self-contained Custom Game; absent: none. */
  readonly addon?: string;
  /** True when `addon` supplies its own custom `.scrimmap.json` map (server uses the package map instead of `--map`). */
  readonly customMap?: boolean;
  // appended (Zero-VPS Networking: desktop UPnP IGD auto port-forwarding — desktop/upnp.ts)
  /** Attempt automatic UPnP port forwarding on the router when hosting (default true in UI). */
  readonly upnp?: boolean;
}

/** What a setup's values are held to. */
export const HOST_LIMITS = {
  /** A registry's id: a mode, a map, a difficulty, a weather. */
  id: /^[a-z0-9][a-z0-9-]{0,31}$/,
  sides: 8,
  /** Seats a side, and the most players: a match's most soldiers (sim/recipe.ts MAX_PLAYERS — this file imports nothing). The seats in all are no more than that either. */
  seats: 64,
  players: 64,
  /** (Ports under 1024 are the system's own.) */
  portMin: 1024,
  portMax: 65535,
  name: 40,
  /** A form's score limit, and its minutes. */
  limit: 1000,
  minutes: 240,
  /** A match rule's flag (the server's: `--friendly-fire`), and how many a setup may name. */
  rule: /^[a-z][a-z0-9-]{0,31}$/,
  rules: 64,
  /** How many scripts a setup may name. */
  scripts: 16,
} as const;

/** The exact match-rule flag names a hosted game may pass to the server (`sim/match-rules/defs.ts`). */
export const HOST_RULE_FLAGS: ReadonlySet<string> = new Set(
  RULE_DEFS.filter((d) => d.host).map((d) => d.id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)),
);

/** The port a hosted game listens on unless the host says another (net/address.ts `DEFAULT_PORT`: what a friend's game knocks at when the address names none). */
export const HOST_PORT = 4477;

const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const idOf = (v: unknown): v is string => typeof v === "string" && HOST_LIMITS.id.test(v);

/** A game's name as an argument and a line of print take it: no control characters, its spaces single, no longer than a name may be. */
export function cleanHostName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
  return out.replace(/\s+/g, " ").trim().slice(0, HOST_LIMITS.name).trim();
}

/** `raw` as a setup, every value of the shape and within the range a setup's is — or null: it is none (nothing of it is taken). */
export function cleanHostSetup(raw: unknown): HostSetup | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof HostSetup, unknown>>;
  const { bots } = r;
  if (!idOf(r.mode) || !idOf(r.map) || !idOf(r.difficulty) || !idOf(r.weather)) return null;
  if (!Array.isArray(bots) || bots.length < 1 || bots.length > HOST_LIMITS.sides || !bots.every((n) => whole(n, 0, HOST_LIMITS.seats))) return null;
  if ((bots as number[]).reduce((a, n) => a + n, 0) > HOST_LIMITS.players) return null;
  if (typeof r.hour !== "number" || !Number.isFinite(r.hour) || r.hour < 0 || r.hour > 24) return null;
  if (!whole(r.maxPlayers, 1, HOST_LIMITS.players) || !whole(r.port, HOST_LIMITS.portMin, HOST_LIMITS.portMax)) return null;
  // (A form's limits: a whole score, minutes in quarters — each absent, or within its range.)
  if (r.limit !== undefined && !whole(r.limit, 0, HOST_LIMITS.limit)) return null;
  if (r.minutes !== undefined && !(typeof r.minutes === "number" && whole(r.minutes * 4, 0, HOST_LIMITS.minutes * 4))) return null;
  const limits = { ...(r.limit !== undefined ? { limit: r.limit } : {}), ...(r.minutes !== undefined ? { minutes: r.minutes as number } : {}) };
  const rules = r.rules === undefined ? {} : cleanHostRules(r.rules);
  if (!rules) return null;
  // (Each a file's bare name, of a script's kind: nothing that leaves the addons/ folder, nothing read as an option.)
  const scripts = r.scripts === undefined ? [] : r.scripts;
  if (!Array.isArray(scripts) || scripts.length > HOST_LIMITS.scripts || !scripts.every(isAddonName)) return null;
  if (r.addon !== undefined && !isAddonPackageName(r.addon)) return null;
  if (r.customMap !== undefined && typeof r.customMap !== "boolean") return null;
  if (r.upnp !== undefined && typeof r.upnp !== "boolean") return null;
  return {
    mode: r.mode,
    map: r.map,
    bots: [...(bots as number[])],
    difficulty: r.difficulty,
    hour: r.hour,
    weather: r.weather,
    maxPlayers: r.maxPlayers,
    port: r.port,
    name: cleanHostName(r.name),
    ...limits,
    ...(Object.keys(rules).length > 0 ? { rules } : {}),
    ...(scripts.length > 0 ? { scripts: [...new Set(scripts as string[])] } : {}),
    ...(r.addon !== undefined ? { addon: r.addon } : {}),
    ...(r.customMap === true ? { customMap: true } : {}),
    ...(r.upnp !== undefined ? { upnp: r.upnp } : {}),
  };
}

/**
 * A setup's match rules, each an allowlisted match-rule flag (`HOST_RULE_FLAGS`) with a switch or a finite number —
 * nothing that could be read as another option of the server — or null: they are none.
 */
function cleanHostRules(raw: unknown): Record<string, number | boolean> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > HOST_LIMITS.rules) return null;
  const out: Record<string, number | boolean> = {};
  for (const [flag, v] of entries) {
    if (!HOST_RULE_FLAGS.has(flag) || !(typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)))) return null;
    out[flag] = v;
  }
  return out;
}

/** Why a game could not be hosted. */
export type HostFailure =
  /** What was asked for is no setup. */
  | "setup"
  /** The server program is not in this installation. */
  | "missing"
  /** The port is taken. */
  | "port"
  /** The server did not start (it stopped, or said nothing in time). */
  | "start"
  /** A game is being started already. */
  | "busy";

/** Outcome of automatic UPnP port forwarding when hosting a desktop game (`desktop/upnp.ts`). */
export type UpnpStatus = "mapped" | "unavailable" | "off";

const UPNP_STATUSES: readonly UpnpStatus[] = ["mapped", "unavailable", "off"];
const HOST_EXTERNAL_ADDR = /^[0-9a-fA-F:.]{2,45}$/;

/** The app's answer to "host this": the game is up — its port, the addresses to give, the word that makes this page its operator — or why not, in words the player can read. */
export type HostAnswer =
  | {
      readonly ok: true;
      readonly port: number;
      readonly addresses: readonly string[];
      readonly token: string;
      /** Public IP reported by UPnP IGD when port forwarding succeeded. */
      readonly externalAddress?: string;
      /** UPnP auto port-forwarding status for this hosted run. */
      readonly upnp?: UpnpStatus;
    }
  | { readonly ok: false; readonly reason: HostFailure; readonly message: string };

/** `raw` as an answer (what crossed from the app is plain data: held to its shape all the same); null: it is none. */
export function cleanHostAnswer(raw: unknown): HostAnswer | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.ok === true) {
    if (!whole(r.port, 1, 65535) || !Array.isArray(r.addresses) || typeof r.token !== "string" || r.token === "") return null;
    let externalAddress: string | undefined;
    if (r.externalAddress !== undefined) {
      if (typeof r.externalAddress !== "string" || !HOST_EXTERNAL_ADDR.test(r.externalAddress)) return null;
      externalAddress = r.externalAddress;
    }
    let upnp: UpnpStatus | undefined;
    if (r.upnp !== undefined) {
      if (typeof r.upnp !== "string" || !(UPNP_STATUSES as readonly string[]).includes(r.upnp)) return null;
      upnp = r.upnp as UpnpStatus;
    }
    return {
      ok: true,
      port: r.port,
      addresses: r.addresses.filter((a): a is string => typeof a === "string" && a !== "").slice(0, 16),
      token: r.token,
      ...(externalAddress !== undefined ? { externalAddress } : {}),
      ...(upnp !== undefined ? { upnp } : {}),
    };
  }
  if (r.ok !== false || typeof r.reason !== "string" || typeof r.message !== "string") return null;
  const reason = (["setup", "missing", "port", "start", "busy"] as const).find((x) => x === r.reason);
  return reason ? { ok: false, reason, message: r.message } : null;
}

/** A replay file as the app lists it: its name — one the app made —, its size, and its first line (its header: src/replay/header.ts). */
export interface ReplayFileInfo {
  readonly name: string;
  readonly size: number;
  readonly head: string;
}

/** What the app answers a file the player picked in its own dialog: the name it was kept under, why it was not, or null — none was picked. */
export type ReplayPicked = { readonly name: string } | { readonly refused: string } | null;

/**
 * What crosses the bridge for a replay, as the preload checks it before it does (the app checks again on its side,
 * with the file format's own words: src/replay/header.ts `isTapeName`, `TAPE_FILE_MOST` — the same, held equal by
 * tests/replays-store.test.ts): a name the app made — a date, a time, ids of lower-case letters, digits and hyphens,
 * the extension; no separator, no dot but the extension's — and bytes no larger than a replay is.
 */
export const REPLAY_NAME = /^[0-9]{8}-[0-9]{6}-[a-z0-9][a-z0-9-]{0,68}\.scrim-replay$/;
export const REPLAY_BYTES_MOST = 32 * 1024 * 1024;
export const isReplayName = (v: unknown): v is string => typeof v === "string" && v.length <= 100 && REPLAY_NAME.test(v);

/**
 * The app's folder of replays (its profile's `replays/`: desktop/replays.ts), as the page reaches it: files by the
 * names the app gave them — never a path, never a name of the page's own — and bytes no larger than a replay is.
 */
export interface ReplayBridge {
  /** The files kept (the newest, where there are very many). */
  list(): Promise<readonly ReplayFileInfo[]>;
  /** A file's bytes; null: there is none of that name. */
  read(name: string): Promise<Uint8Array | null>;
  /** Keep `bytes` — a replay file — under a name the app makes of its header: that name; null: it was not kept. */
  save(bytes: Uint8Array): Promise<string | null>;
  remove(name: string): Promise<boolean>;
  /** Show the file in the system's file manager. */
  reveal(name: string): Promise<boolean>;
  /** The app's own dialog: a replay file the player picks is copied into the folder. */
  pick(): Promise<ReplayPicked>;
}

/** The most bytes a datagram that crosses the bridge has (net/datagram.ts `DATAGRAM_MOST`: held equal by tests/desktop-lane.test.ts), and the least: its head and a number. */
export const LANE_BYTES_MOST = 1200;
export const LANE_BYTES_LEAST = 8;
/** The high half of a lane's datagram's first byte (net/datagram.ts): what is none is not sent. */
export const LANE_MARK = 0xa0;

/** Is `bytes` what may cross the bridge as a datagram: bytes, of a datagram's size, that say they are a lane's? */
export const isLaneDatagram = (bytes: unknown): bytes is Uint8Array => bytes instanceof Uint8Array && bytes.length >= LANE_BYTES_LEAST && bytes.length <= LANE_BYTES_MOST && (bytes[0]! & 0xf0) === LANE_MARK;

/**
 * The app's datagram socket for the page's link to a server (desktop/lane.ts), as the page reaches it. The page
 * names no address and no port: the socket goes to the server the page's own WebSocket went to — the app saw it —
 * and to the datagram port that server says it has, asked by the app. Bytes cross, a datagram's size at most, and
 * no more of them a second than a game sends.
 */
export interface LaneBridge {
  /** Open the socket to the server this page joined: true once datagrams can go (false: the page is on no server, or that server has no datagram port). */
  open(): Promise<boolean>;
  /** One datagram to that server (dropped: none is open, it is no datagram, too many). */
  send(bytes: Uint8Array): void;
  /** Hear what that server sends; returns the way to stop. */
  onDatagram(listener: (bytes: Uint8Array) => void): () => void;
  /** Let go of the socket. */
  close(): void;
}

/**
 * An entry of the profile's addons/ folder, as it crosses the bridge (M10 SC3/SC6): either a single-file script
 * (bare name ending in `.js`/`.mjs`/`.ts`/`.mts`) or a folder package (`addons/<name>/scrim.json`, bare folder name
 * without dots or separators) — never a path, never `..`, and its text no larger than a script is.
 */
export const ADDON_FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}\.(?:m?js|m?ts)$/;
export const ADDON_PACKAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9 _-]{0,62}$/;
export const ADDON_NAME = /^(?:[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}\.(?:m?js|m?ts)|[A-Za-z0-9_][A-Za-z0-9 _-]{0,62})$/;
export const ADDON_BYTES_MOST = 4_000_000;
export const isAddonFileName = (v: unknown): v is string => typeof v === "string" && ADDON_FILE_NAME.test(v) && !v.includes("..");
export const isAddonPackageName = (v: unknown): v is string => typeof v === "string" && ADDON_PACKAGE_NAME.test(v) && v === v.trim();
export const isAddonName = (v: unknown): v is string => isAddonFileName(v) || isAddonPackageName(v);

/** One compiled server script from a local folder addon package. */
export interface AddonScriptEntry {
  readonly file: string;
  readonly code: string;
}

/** Raw client-safe payloads read from a local folder addon package (`maps/*.scrimmap.json`, `data/*.json`, `ui/*`). */
export interface AddonPackagePayload {
  readonly mapJson?: string;
  readonly attributesJson?: string;
  readonly teamsJson?: string;
  readonly itemsJson?: string;
  readonly modelsJson?: string;
  readonly vfxJson?: string;
  /** Resolved Surface UI entry path (e.g. `"ui/index.html"`), when present. */
  readonly uiEntry?: string;
  /** Base64-encoded client-safe `ui/` files (TS already stripped to JS), keyed by normalized path. */
  readonly uiFiles?: Readonly<Record<string, string>>;
  /** UTF-8 custom post-processing GLSL sources under `shaders/*.frag`, keyed by normalized path. */
  readonly shaderFiles?: Readonly<Record<string, string>>;
}

/** Request to scaffold a new Dota-style Custom Game folder inside `%APPDATA%\Scrim\addons\`. */
export interface CreateAddonPackageRequest {
  readonly id: string;
  readonly title: string;
  readonly baseMode: string;
  readonly baseMap: string;
  readonly author?: string;
}

export type CreateAddonPackageResult =
  | { readonly ok: true; readonly id: string; readonly dir: string }
  | { readonly ok: false; readonly error: string };

/** Validate and sanitize a `CreateAddonPackageRequest` crossing the IPC bridge; null if malformed. */
export function cleanCreateAddonPackage(raw: unknown): CreateAddonPackageRequest | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof CreateAddonPackageRequest, unknown>>;
  if (!idOf(r.id) || !idOf(r.baseMode) || !idOf(r.baseMap)) return null;
  const title = cleanHostName(r.title);
  if (title === "") return null;
  const author = r.author !== undefined ? cleanHostName(r.author) : undefined;
  return {
    id: r.id,
    title,
    baseMode: r.baseMode,
    baseMap: r.baseMap,
    ...(author ? { author } : {}),
  };
}

/**
 * The profile's addons/ folder (desktop/addons.ts), as the page reaches it: its scripts and folder packages by name —
 * what single player hosts in the page (a TypeScript one comes with its types stripped) and the host setup's Scripts row lists.
 */
export interface AddonBridge {
  /** The scripts and folder packages there, by name. */
  list(): Promise<readonly string[]>;
  /** A script's or folder package entry's code as JS; null: there is none of that name, or it could not be read. */
  read(name: string): Promise<string | null>;
  /** All server scripts declared by a folder package (with TypeScript stripped); null if unavailable. */
  readScripts?(name: string): Promise<readonly AddonScriptEntry[] | null>;
  /** Parsed metadata for an addon (from `scrim.json` for folder packages, or header comments for single files). */
  meta?(name: string): Promise<AddonMeta | null>;
  /** Read a folder package's custom map and `data/*.json` payloads for local single-player hosting. */
  packageData?(name: string): Promise<AddonPackagePayload | null>;
  /** Scaffold a new Dota-style Custom Game folder package inside `addons/<id>/`. */
  createPackage?(req: CreateAddonPackageRequest): Promise<CreateAddonPackageResult>;
  /** Write a validated `.scrimmap.json` directly into an existing folder package's `maps/` file. */
  writePackageMap?(name: string, json: string): Promise<boolean>;
  /** Create (if missing) and open the profile's `addons/` folder in the OS file manager. */
  reveal?(): Promise<boolean>;
}

/** A live Scrim server discovered over UDP on the local network (desktop/lan-discover.ts). */
export interface LanServerInfo {
  /** Stable identifier (`${address}:${port}`). */
  readonly id: string;
  /** Sender IP address on the LAN. */
  readonly address: string;
  /** Server WebSocket port. */
  readonly port: number;
  readonly name: string;
  readonly mode: string;
  readonly map: string;
  readonly players: number;
  readonly maxPlayers: number;
  readonly version: string;
  readonly passworded: boolean;
}

/** Most discovered LAN servers forwarded across the bridge at once. */
export const LAN_SERVERS_MAX = 32;

const LAN_ADDR = /^[0-9a-fA-F:.]{2,45}$/;
const LAN_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/;

/** Validate and sanitize one `LanServerInfo` object crossing the bridge; null if malformed. */
export function cleanLanServer(raw: unknown): LanServerInfo | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof LanServerInfo, unknown>>;
  if (typeof r.address !== "string" || !LAN_ADDR.test(r.address)) return null;
  if (!whole(r.port, 1, 65535)) return null;
  if (!whole(r.maxPlayers, 1, HOST_LIMITS.players)) return null;
  if (!whole(r.players, 0, HOST_LIMITS.players)) return null;
  if (typeof r.mode !== "string" || !LAN_ID.test(r.mode)) return null;
  if (typeof r.map !== "string" || !LAN_ID.test(r.map)) return null;
  if (typeof r.version !== "string") return null;
  if (typeof r.passworded !== "boolean") return null;
  const name = cleanHostName(r.name) || "Scrim server";
  const version = cleanHostName(r.version).slice(0, 32) || "0.0.0";
  const id = `${r.address}:${r.port}`;
  return {
    id,
    address: r.address,
    port: r.port,
    name,
    mode: r.mode,
    map: r.map,
    players: r.players,
    maxPlayers: r.maxPlayers,
    version,
    passworded: r.passworded,
  };
}

/** Validate an array of LAN server entries crossing the bridge, dropping invalid entries and capping length. */
export function cleanLanServers(raw: unknown): LanServerInfo[] {
  if (!Array.isArray(raw)) return [];
  const out: LanServerInfo[] = [];
  for (const item of raw) {
    const clean = cleanLanServer(item);
    if (clean) out.push(clean);
    if (out.length >= LAN_SERVERS_MAX) break;
  }
  return out;
}

/**
 * UDP LAN server discovery (desktop/lan-discover.ts), as the page reaches it: starts listening on demand while the
 * Join screen is open, stops when it closes, and pushes live server updates. Absent in browser builds.
 */
export interface LanBridge {
  /** Start listening for LAN beacons and return currently known servers. */
  start(): Promise<readonly LanServerInfo[]>;
  /** Stop listening and release the UDP socket. */
  stop(): void;
  /** Subscribe to live LAN server list updates; returns an unsubscribe callback. */
  onServers(listener: (servers: readonly LanServerInfo[]) => void): () => void;
}

/** Maximum file payload size accepted by `ToolsBridge.writeProjectFile` (4 MB). */
export const TOOLS_FILE_BYTES_MOST = ADDON_BYTES_MOST;

const TOOLS_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}$/;
const TOOLS_MAP_FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}\.scrimmap\.json$/i;
const TOOLS_SCRIPT_FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}\.(?:m?ts|m?js)$/i;
const TOOLS_UI_TEXT_FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}\.(?:html|css|ts|js|svg|json)$/i;
const TOOLS_BOTS_RE = /^\d{1,2}(?:v\d{1,2}){0,7}$/;

/** Project files snapshot read for a Custom Game package in Scrim Tools (`--tools`). */
export interface ToolsPackageFiles {
  readonly id: string;
  readonly dir: string;
  readonly manifestJson: string;
  readonly mapPath?: string;
  readonly mapJson?: string;
  readonly attributesJson?: string;
  readonly teamsJson?: string;
  readonly itemsJson?: string;
  readonly modelsJson?: string;
  readonly vfxJson?: string;
  readonly scripts: readonly string[];
  /** Relative paths under `ui/` discovered in the package (e.g. `ui/index.html`, `ui/main.ts`). */
  readonly uiFiles?: readonly string[];
  /** UTF-8 text contents of editable `ui/` files for studio packing & inspection. */
  readonly uiSources?: Readonly<Record<string, string>>;
}

/** Request to boot a local test server + separate Scrim client window for a Custom Game package. */
export interface LaunchTestRequest {
  readonly addon: string;
  readonly mode?: string;
  readonly bots?: string;
}

export type LaunchTestResult =
  | { readonly ok: true; readonly port: number; readonly pid: number }
  | { readonly ok: false; readonly error: string };

/** Live status of the local test game launched from Scrim Tools. */
export interface TestGameStatus {
  readonly running: boolean;
  readonly addon?: string;
  readonly port?: number;
  readonly message?: string;
}

/** Result of writing an allowlisted project file via `ToolsBridge.writeProjectFile`. */
export interface WriteProjectFileResult {
  readonly ok: boolean;
  readonly error?: string;
}

/** Phases of the desktop click-to-update auto-updater (`desktop/updater.ts`). */
export const UPDATE_PHASES = [
  "idle",
  "checking",
  "available",
  "downloading",
  "verifying",
  "extracting",
  "ready",
  "installing",
  "error",
] as const;

export type DesktopUpdatePhase = (typeof UPDATE_PHASES)[number];

/** Live state pushed from the desktop auto-updater to the Main Menu footer. */
export interface DesktopUpdateState {
  readonly phase: DesktopUpdatePhase;
  readonly version?: string;
  readonly url?: string;
  readonly percent?: number;
  readonly message?: string;
  readonly canInstall: boolean;
}

/** Click-to-update desktop auto-updater bridge (`desktop/updater.ts`). */
export interface UpdaterBridge {
  state(): Promise<DesktopUpdateState>;
  download(): Promise<DesktopUpdateState>;
  install(): Promise<boolean>;
  onState(listener: (state: DesktopUpdateState) => void): () => void;
}

const UPDATE_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function cleanUpdateUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return undefined;
    if (u.hostname === "github.com" && u.pathname.startsWith("/catinrage/scrim/releases")) return u.toString();
    if (u.hostname === "itch.io" || u.hostname.endsWith(".itch.io")) return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

/** Validate and sanitize a `DesktopUpdateState` payload crossing from main to renderer; null if malformed. */
export function cleanDesktopUpdateState(raw: unknown): DesktopUpdateState | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof DesktopUpdateState, unknown>>;
  if (typeof r.phase !== "string" || !(UPDATE_PHASES as readonly string[]).includes(r.phase)) return null;
  if (typeof r.canInstall !== "boolean") return null;
  let version: string | undefined;
  if (r.version !== undefined) {
    if (typeof r.version !== "string" || r.version.length > 64 || !UPDATE_VERSION_RE.test(r.version)) return null;
    version = r.version;
  }
  const url = r.url !== undefined ? cleanUpdateUrl(r.url) : undefined;
  let percent: number | undefined;
  if (r.percent !== undefined) {
    if (typeof r.percent !== "number" || !Number.isFinite(r.percent)) return null;
    percent = Math.max(0, Math.min(100, Math.round(r.percent)));
  }
  let message: string | undefined;
  if (r.message !== undefined) {
    if (typeof r.message !== "string") return null;
    let out = "";
    for (const ch of r.message) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
    const cleaned = out.replace(/\s+/g, " ").trim().slice(0, 300).trim();
    if (cleaned !== "") message = cleaned;
  }
  return {
    phase: r.phase as DesktopUpdatePhase,
    ...(version !== undefined ? { version } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(percent !== undefined ? { percent } : {}),
    ...(message !== undefined ? { message } : {}),
    canInstall: r.canInstall,
  };
}

/**
 * Scrim Tools desktop bridge (only exposed when running in `--tools` mode):
 * safe project file I/O inside `%APPDATA%\Scrim\addons\<name>\` and spawning a local test server + `Scrim.exe` window.
 */
export interface ToolsBridge {
  readProject(name: string): Promise<ToolsPackageFiles | null>;
  writeProjectFile(name: string, relPath: string, content: string): Promise<WriteProjectFileResult>;
  revealProject(name: string): Promise<boolean>;
  launchTestGame(req: LaunchTestRequest): Promise<LaunchTestResult>;
  stopTestGame(): Promise<void>;
  onTestStatus(listener: (status: TestGameStatus) => void): () => void;
}

/**
 * Validate and normalize a relative project file path for `ToolsBridge.writeProjectFile`.
 * Strictly allowlists ONLY: `scrim.json`, `maps/*.scrimmap.json`, `data/attributes.json`, `data/teams.json`,
 * and `scripts/*.ts|js` (up to depth 4 under `scripts/`). Rejects `..`, absolute paths, drive letters, backslashes,
 * null bytes, and control characters.
 */
export function cleanToolsProjectPath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw === "" || raw !== raw.trim()) return null;
  if (raw.includes("\0") || raw.includes("\\") || raw.includes("..") || raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return null;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return null;
  }
  if (raw === "scrim.json" || raw === "data/attributes.json" || raw === "data/teams.json" || raw === "data/items.json" || raw === "data/models.json" || raw === "data/vfx.json") return raw;
  const parts = raw.split("/");
  if (parts.some((seg) => seg === "" || seg === "." || seg === ".." || seg.includes(".."))) return null;
  if (parts.length === 2 && parts[0] === "maps" && TOOLS_MAP_FILE_RE.test(parts[1]!)) return raw;
  if (parts.length >= 2 && parts.length <= 4 && parts[0] === "scripts") {
    for (let i = 1; i < parts.length - 1; i++) {
      if (!TOOLS_SEGMENT_RE.test(parts[i]!)) return null;
    }
    if (TOOLS_SCRIPT_FILE_RE.test(parts[parts.length - 1]!)) return raw;
  }
  if (parts.length >= 2 && parts.length <= 4 && parts[0] === "ui") {
    for (let i = 1; i < parts.length - 1; i++) {
      if (!TOOLS_SEGMENT_RE.test(parts[i]!)) return null;
    }
    const leaf = parts[parts.length - 1]!;
    if (!leaf.toLowerCase().endsWith(".d.ts") && TOOLS_UI_TEXT_FILE_RE.test(leaf)) return raw;
  }
  return null;
}

/** Validate and sanitize a `LaunchTestRequest` crossing the IPC bridge; null if invalid. */
export function cleanLaunchTestRequest(raw: unknown): LaunchTestRequest | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof LaunchTestRequest, unknown>>;
  if (!isAddonPackageName(r.addon)) return null;
  let mode: string | undefined;
  if (r.mode !== undefined && r.mode !== "") {
    if (!idOf(r.mode)) return null;
    mode = r.mode;
  }
  let bots: string | undefined;
  if (r.bots !== undefined && r.bots !== "") {
    if (typeof r.bots !== "string" || !TOOLS_BOTS_RE.test(r.bots)) return null;
    const nums = r.bots.split("v").map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > HOST_LIMITS.seats)) return null;
    if (nums.reduce((a, n) => a + n, 0) > HOST_LIMITS.players) return null;
    bots = r.bots;
  }
  return {
    addon: r.addon,
    ...(mode !== undefined ? { mode } : {}),
    ...(bots !== undefined ? { bots } : {}),
  };
}

/** Validate and sanitize a `TestGameStatus` payload crossing from main to renderer; null if malformed. */
export function cleanTestGameStatus(raw: unknown): TestGameStatus | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof TestGameStatus, unknown>>;
  if (typeof r.running !== "boolean") return null;
  let addon: string | undefined;
  if (r.addon !== undefined) {
    if (!isAddonPackageName(r.addon)) return null;
    addon = r.addon;
  }
  let port: number | undefined;
  if (r.port !== undefined) {
    if (!whole(r.port, 1, 65535)) return null;
    port = r.port;
  }
  let message: string | undefined;
  if (r.message !== undefined) {
    if (typeof r.message !== "string") return null;
    let out = "";
    for (const ch of r.message) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
    const cleaned = out.replace(/\s+/g, " ").trim().slice(0, 300).trim();
    if (cleaned !== "") message = cleaned;
  }
  return {
    running: r.running,
    ...(addon !== undefined ? { addon } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(message !== undefined ? { message } : {}),
  };
}

/** Validate and sanitize a `LaunchTestResult` crossing the bridge; null if malformed. */
export function cleanLaunchTestResult(raw: unknown): LaunchTestResult | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.ok === true) {
    if (!whole(r.port, 1, 65535) || typeof r.pid !== "number" || !Number.isInteger(r.pid) || r.pid < 0) return null;
    return { ok: true, port: r.port, pid: r.pid };
  }
  if (r.ok === false && typeof r.error === "string") return { ok: false, error: r.error.slice(0, 300) };
  return null;
}

/** Client-supplied snapshot passed to `DesktopBridge.exportBugReport` (bounded and sanitized on both sides). */
export interface BugReportClientContext {
  readonly settings?: Readonly<Record<string, string | number | boolean>>;
  readonly gpuFacts?: readonly string[];
}

/** Result of exporting a local zero-telemetry bug-report zip archive (`desktop/bug-report.ts`). */
export type BugReportResult =
  | { readonly ok: true; readonly path: string; readonly filename: string; readonly bytes: number }
  | { readonly ok: false; readonly error: string };

/** Validate and bound a `BugReportClientContext` crossing the IPC bridge. */
export function cleanBugReportContext(raw: unknown): BugReportClientContext {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const settings: Record<string, string | number | boolean> = {};
  if (r.settings && typeof r.settings === "object" && !Array.isArray(r.settings)) {
    let count = 0;
    for (const [k, v] of Object.entries(r.settings as Record<string, unknown>)) {
      if (count >= 256) break;
      if (k.length === 0 || k.length > 64) continue;
      if (typeof v === "boolean") {
        settings[k] = v;
        count++;
      } else if (typeof v === "number" && Number.isFinite(v)) {
        settings[k] = v;
        count++;
      } else if (typeof v === "string") {
        settings[k] = v.slice(0, 512);
        count++;
      }
    }
  }
  const gpuFacts: string[] = [];
  if (Array.isArray(r.gpuFacts)) {
    for (const item of r.gpuFacts) {
      if (gpuFacts.length >= 8) break;
      if (typeof item === "string" && item.trim() !== "") gpuFacts.push(item.slice(0, 200));
    }
  }
  return {
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
    ...(gpuFacts.length > 0 ? { gpuFacts } : {}),
  };
}

/** Validate and sanitize a `BugReportResult` crossing from main to renderer. */
export function cleanBugReportResult(raw: unknown): BugReportResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Could not export bug report." };
  const r = raw as Record<string, unknown>;
  if (r.ok === true && typeof r.path === "string" && r.path !== "" && typeof r.filename === "string" && r.filename !== "" && typeof r.bytes === "number" && Number.isFinite(r.bytes) && r.bytes >= 0) {
    return { ok: true, path: r.path.slice(0, 1024), filename: r.filename.slice(0, 128), bytes: Math.floor(r.bytes) };
  }
  if (r.ok === false && typeof r.error === "string" && r.error !== "") {
    return { ok: false, error: r.error.slice(0, 300) };
  }
  return { ok: false, error: "Could not export bug report." };
}

export interface DesktopBridge {
  /** Close the app. */
  quit(): void;
  /** The window's mode now. */
  windowMode(): Promise<WindowMode>;
  /** Ask for another; answers the mode the window is in after. */
  setWindowMode(mode: WindowMode): Promise<WindowMode>;
  /** Hear the mode change, whoever changed it (F11, the app's own); returns the way to stop. */
  onWindowMode(listener: (mode: WindowMode) => void): () => void;
  // appended (M9: a game hosted from the app — an app that cannot host has neither)
  /** Host a game: the app starts the server program with `setup` and answers once it listens, or with why it does not. */
  host?(setup: HostSetup): Promise<HostAnswer>;
  /** Stop the game this page hosts (nothing when it hosts none): its guests are told the host ended it. */
  stopHost?(): void;
  // appended (replays kept as files: docs/plan D23 — an app that keeps none has none)
  /** The app's folder of replays. */
  readonly replays?: ReplayBridge;
  // appended (M8b: a lane of its own — an app without the socket has none)
  /** The app's datagram socket for the page's link to a server. */
  readonly lane?: LaneBridge;
  // appended (M10 SC3: scripts — an app without the folder has none)
  /** The profile's addons/ folder. */
  readonly addons?: AddonBridge;
  // appended (UDP LAN server discovery — desktop/lan-discover.ts)
  /** Local-network UDP server discovery bridge; absent in browsers. */
  readonly lan?: LanBridge;
  /** Subscribe to live LAN server updates (shorthand for `lan.onServers`). */
  onLanServers?(listener: (servers: readonly LanServerInfo[]) => void): () => void;
  // appended (Scrim Tools desktop split — only exposed in `--tools` mode)
  /** Custom Game Studio project I/O and local test-game spawner; absent in player `Scrim.exe` and browser builds. */
  readonly tools?: ToolsBridge;
  // appended (client install integrity check — `resources/integrity.json`)
  /** Verify installed desktop files against `resources/integrity.json` (cached from boot). */
  verifyIntegrity?(): Promise<IntegrityReport | null>;
  // appended (local zero-telemetry opt-in bug report archive — `desktop/bug-report.ts`)
  /** Export a local bug-report zip under `<userData>/bug-reports/` and reveal it in the OS file manager. */
  exportBugReport?(ctx?: BugReportClientContext): Promise<BugReportResult>;
  // appended (click-to-update desktop auto-updater — `desktop/updater.ts`)
  /** Cryptographically verified GitHub Release click-to-update bridge; absent in browser builds. */
  readonly updater?: UpdaterBridge;
}
