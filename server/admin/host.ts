/**
 * What the server's console runs on (docs/plan M9; src/server/admin/defs.ts: the registry): the server as its
 * commands and variables see it — a dedicated server's (server/dedicated.ts `Dedicated` is one; a test may bring its
 * own). Who runs a line (`Caller`) and where its output goes (`Printer`) are said with each line.
 */
import type { ConsoleLine } from "../../src/net/protocol";
import type { MatchServer } from "../../src/server/match-server";
import type { SeatView } from "../../src/server/seat";
import type { ServerConfig } from "../config";
import type { ServerReplays } from "../replays";
import type { Sitting } from "../taping";
import type { Bans } from "./bans";
import type { ScriptHost } from "../../src/script/host/host";

/** The server's settings as they stand: what its `sv.*` variables read and set (its configuration's, as it started). */
export interface ServerSettings {
  name: string;
  password: string;
  maxPlayers: number;
  cheats: boolean;
  idle: "pause" | "run";
  restartAfter: number;
  // appended (M8b: a seat that outlives its link)
  /** Seconds a dropped player's seat is kept for it to come back (`sv.reconnect_time`; 0: none is). */
  reconnectTime: number;
  // appended (docs/plan D23: the server's replays)
  /** How many replays its folder keeps (`sv.replays_keep`; 0: none written). */
  replaysKeep: number;
  /** A guest may fetch any of them (`sv.replays_public`), not only those it played in. */
  replaysPublic: boolean;
  // appended (Zero-VPS Networking: end-of-match map & mode vote — server/map-vote.ts)
  /** Open a 15-second map & mode vote when a match ends (`sv.map_vote`). */
  mapVote: boolean;
  // appended (client install integrity check — `sv.pure`)
  /** Require a verified Scrim desktop install on join (`sv.pure`). */
  pure: boolean;
  /** Optional 64-char SHA-256 bundle hash required when `sv.pure` is on (`sv.pure_hash`). */
  pureHash: string;
}

/** Who runs a line: what the log calls it, whether it runs the server, and — a client's — its seat. */
export interface Caller {
  /** For the log: "the console", `"Ada" (client 3)`, `rcon from 127.0.0.1 ("Ada", client 3)`. */
  readonly who: string;
  /** It runs the server: every command and variable (its terminal, its operator's client, rcon with the token). */
  readonly operator: boolean;
  /** The client it is (null: the server's own terminal, a file). */
  readonly seat: SeatView | null;
}

/** The server's own terminal, and what it runs as it starts (server.cfg). */
export const TERMINAL: Caller = { who: "the console", operator: true, seat: null };

/** Where a line's output goes, as it is printed. */
export type Printer = (line: ConsoleLine) => void;

/** When a pause asked for begins: now, at Strike's next freeze, or not at all (the match is paused already). */
export type PauseWhen = "now" | "freeze" | "already";

export interface AdminHost {
  /** The match that runs: its sim — the server's own, written only by actions —, its clients. */
  readonly match: MatchServer;
  /** What the server was started with (its flags, its file). */
  readonly config: ServerConfig;
  /** Its settings as they stand (`sv.*`). */
  readonly settings: ServerSettings;
  /** The mode and the map the match is played with now (`changelevel` changes them). */
  readonly mode: string;
  readonly map: string;
  /** The addresses kept out (`ban`). */
  readonly bans: Bans;
  /** The ports it listens on, once it does (null: not known — a test's server; its configuration's then). */
  readonly listening: { readonly port: number; readonly udp: number | null } | null;
  /** Seats a side, by team: bots until a player takes one's place (`bot.quota`, `bot.add`, `bot.kick`). */
  readonly seats: readonly number[];
  /** A line of the server's log. */
  log(line: string): void;
  /** Where client `seat` came from: its address ("?": not known). */
  addressOf(seat: SeatView): string;
  /** The seats a side are these from now on (the bots in the match are brought to them by whoever calls). */
  setSeats(seats: readonly number[]): void;
  /** A setting changed (`sv.*`): the clients are told what the server says of itself, the match waits or goes on. */
  settingsChanged(): void;
  /** A match rule was set (`mp.*`, by its id): kept for the next match, on this map or another. */
  ruleSet(id: string, value: boolean | number): void;
  /** A new match on map `map`, of mode `mode`: null — done, everyone is joining it again — or why not, in a sentence. */
  changeLevel(map: string, mode: string): string | null;
  /** The match restarts in `seconds` of real time (0: at the next tick), every rule as it stands. */
  restartIn(seconds: number): void;
  /** Pause the match (`mp.pause_match`): when that is. */
  pauseMatch(): PauseWhen;
  /** The match goes on (`mp.unpause_match`): false — it was not paused, nor was a pause asked for. */
  unpauseMatch(): boolean;
  /** The server speaks to everyone (what it does to the match): their feed, and its log. */
  say(text: string): void;
  /** The server's console speaks in everyone's chat (`say`: "Console: …", server/chat.ts), and in its log. */
  chat(text: string): void;
  /** Stop the server, as its terminal's Ctrl-C does: false — this host cannot stop (a test's server). */
  quit(): boolean;
  /** The text of the file of commands `name` beside the server (`exec`), or null: there is none. */
  readFile(name: string): string | null;
  // appended (docs/plan D23: the server's replays — server/replays.ts, server/taping.ts)
  /** The replays the server keeps in its folder. */
  readonly replays: ServerReplays;
  /** The tape of the match that runs: its sitting's (what `replay.get` sends with nothing named). */
  readonly sitting: Sitting;
  /** Who client `seat` is, as the server's replays know their players: its address and its name. */
  playerKey(seat: SeatView): string;
  // appended (M10 SC3: the server's scripts — server/scripts.ts, server/admin/runs-scripts.ts)
  /** Its scripts' host (absent: a server that runs none — a test's). */
  readonly scripts?: ScriptHost;
  /** Load the script file `name` (a bare name: from addons/ first) into the match that runs and the next: what happened, in a sentence. */
  loadScript?(name: string): Promise<string>;
  /** Reload the script `name` (by id, file, or folder package name) from disk into the match that runs and the next. */
  reloadScript?(name: string): Promise<string>;
}

/** A line of output. */
export const line = (kind: ConsoleLine["kind"], text: string, name?: string): ConsoleLine => (name === undefined ? { kind, text } : { kind, text, name });

/** A line of the console's output as the log prints it: a row's name before its text, a heading's text, a warning and an error said so. */
export function printed(l: ConsoleLine): string {
  if (l.kind === "row") return l.name ? `${l.name.padEnd(22)} ${l.text}` : `${"".padEnd(22)} ${l.text}`;
  if (l.kind === "head") return `-- ${l.text}`;
  if (l.kind === "warn") return `warning: ${l.text}`;
  if (l.kind === "error") return `error: ${l.text}`;
  return l.text;
}
