/**
 * What the desktop app exposes to its page (docs/plan/milestones/shell.md
 * SH.7), as both sides read it: the app's preload writes it
 * (desktop/preload.ts), the page reads it (client/desktop-bridge.ts). Quit,
 * the window's mode — read it, ask for another, hear it change — and, since
 * a browser's tab cannot accept connections (docs/plan D2), hosting a game:
 * the page asks the app to start the server program with a setup, and to
 * stop it (desktop/host.ts). Nothing else.
 *
 * What the page may ask to host is a setup of plain values, each held to a
 * shape and a range here (`cleanHostSetup`: the preload checks it before it
 * crosses, the app again on its side): a page names no program, no path and
 * no option of its own.
 *
 * It imports nothing: the preload is this file and a few lines.
 */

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
}

/** What a setup's values are held to. */
export const HOST_LIMITS = {
  /** A registry's id: a mode, a map, a difficulty, a weather. */
  id: /^[a-z0-9][a-z0-9-]{0,31}$/,
  sides: 8,
  seats: 8,
  players: 16,
  /** (Ports under 1024 are the system's own.) */
  portMin: 1024,
  portMax: 65535,
  name: 40,
} as const;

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
  if (typeof r.hour !== "number" || !Number.isFinite(r.hour) || r.hour < 0 || r.hour > 24) return null;
  if (!whole(r.maxPlayers, 1, HOST_LIMITS.players) || !whole(r.port, HOST_LIMITS.portMin, HOST_LIMITS.portMax)) return null;
  return { mode: r.mode, map: r.map, bots: [...(bots as number[])], difficulty: r.difficulty, hour: r.hour, weather: r.weather, maxPlayers: r.maxPlayers, port: r.port, name: cleanHostName(r.name) };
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

/** The app's answer to "host this": the game is up — its port, the addresses to give, the word that makes this page its operator — or why not, in words the player can read. */
export type HostAnswer =
  | { readonly ok: true; readonly port: number; readonly addresses: readonly string[]; readonly token: string }
  | { readonly ok: false; readonly reason: HostFailure; readonly message: string };

/** `raw` as an answer (what crossed from the app is plain data: held to its shape all the same); null: it is none. */
export function cleanHostAnswer(raw: unknown): HostAnswer | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.ok === true) {
    if (!whole(r.port, 1, 65535) || !Array.isArray(r.addresses) || typeof r.token !== "string" || r.token === "") return null;
    return { ok: true, port: r.port, addresses: r.addresses.filter((a): a is string => typeof a === "string" && a !== "").slice(0, 16), token: r.token };
  }
  if (r.ok !== false || typeof r.reason !== "string" || typeof r.message !== "string") return null;
  const reason = (["setup", "missing", "port", "start", "busy"] as const).find((x) => x === r.reason);
  return reason ? { ok: false, reason, message: r.message } : null;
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
}
