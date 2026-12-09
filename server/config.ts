/**
 * A server's configuration (docs/plan D21: servers are self-hosted): a small
 * JSON file and the command line over it (`configOf`). Everything has a
 * default — `bun run server` with nothing else is Team Deathmatch on Dust
 * Yard, five a side, on port 4477 — and everything given is checked: a mode,
 * a map or a difficulty the game does not have, a number out of its range or
 * an option nobody knows is an error, said in one line, and the server does
 * not start on half of what was meant.
 *
 *   {
 *     "name": "Friday night",       shown to whoever joins
 *     "port": 4477, "host": "0.0.0.0",
 *     "mode": "tdm", "map": "dust-yard",   (map: the mode's own when absent)
 *     "bots": "5v5",                 seats a side; a player takes a bot's place
 *     "maxPlayers": 10,
 *     "difficulty": "normal",
 *     "limit": 25, "minutes": 10,    the mode's score and time limits
 *     "rules": { "friendlyFire": true },
 *     "adminToken": "…",             who may use the sandbox's tools; none: nobody
 *     "origins": ["https://play.example.com"],   pages that may connect, beside the desktop app and a local page
 *     "compress": true,
 *     "exact": false,                every field to the bit, at about twice the bytes (default: others' bodies at their precision)
 *     "time": 19.5, "weather": "rain",   the hour and the weather it opens in (the mode's own when absent)
 *     "idle": "pause",               with nobody playing the match waits ("run": it plays on)
 *     "password": "",                whoever joins must give it ("": nobody need) — the console's sv.password
 *     "cheats": false,               the sandbox's tools for everyone where the mode has them — sv.cheats
 *     "trustedProxy": "127.0.0.1",   a reverse proxy in front of it: its X-Forwarded-For is believed (bans, rcon)
 *     "udp": 4477,                   the datagram port (default: the same number as "port"; "off": none)
 *     "reconnectTime": 120,          seconds a dropped player's seat is kept for it to come back (0: none is)
 *     "restartAfter": 15, "logEvery": 60,
 *     "replays": "replays",          the folder its matches are recorded in ("off": none written)
 *     "replaysKeep": 20,             the newest kept there — sv.replays_keep
 *     "replaysPublic": false         a guest may fetch any of them, not only its own — sv.replays_public
 *   }
 *
 * The command line: `--port=4477 --mode=tdm --map=dust-yard --bots=5v5
 * --max-players=10 --name="Friday night"`, and `--config=FILE`, `--host=`,
 * `--difficulty=`, `--limit=`, `--minutes=`, `--seed=`, `--admin-token=`,
 * `--origin=` (once for each), `--compress`, `--exact`, `--idle=pause|run`,
 * `--time=`, `--weather=`, `--reconnect-time=`, `--log-every=`, `--replays=DIR|off`,
 * `--replays-keep=N`, `--replays-public`. (`--key value` works too.) The
 * admin token may come by the environment instead (`SCRIM_ADMIN_TOKEN`: the
 * command line of a process can be read by others on its machine).
 *
 * **The datagram lane** (docs/plan M8b; server/udp-host.ts): beside its
 * WebSocket port the server listens for datagrams on a UDP port — the same
 * number unless `--udp=PORT` names another; `--udp=off` and it has none, and
 * every client plays on the WebSocket alone (as one does whose datagrams do
 * not get through). `--udp-loss=0.05` drops that share of the datagrams on
 * purpose, each way, and `--bases=acknowledged` makes every state against
 * what its client said it holds (server/sending.ts): for trying, and for
 * measuring.
 *
 * Two options are for whoever starts the server as a child process:
 * `--stop-with-parent` — it ends when its standard input closes or says
 * `stop` (server/parent.ts) —, and `--hosted`: a game hosted from the desktop
 * app for its player (docs/plan D2), which ends with its host — the client
 * that runs it leaves, or the app goes — telling whoever else plays that the
 * host ended the game, and takes only a mode that can be played over a link.
 *
 * Pure: the file's text and the arguments in, the configuration or the
 * errors out.
 */
import { isSha256Hex } from "../src/core/integrity";
import { FIRST_PARTY_GAMES, firstPartyGame } from "../src/custom-games/catalog";
import { mapById, mapForMode, mapSuits, MAPS } from "../src/maps";
import { DEFAULT_PORT } from "../src/net/address";
import { DEFAULT_ORIGINS } from "../src/server/door";
import { HOLD_S } from "../src/server/holding";
import { BOT_DIFFICULTIES } from "../src/sim/content";
import type { MapDef } from "../src/sim/map-types";
import { isNoneWord } from "../src/sim/match-rules";
import { MAX_PLAYERS } from "../src/sim/recipe";
import type { RuleValues } from "../src/sim/match-rules";
import type { SimRules } from "../src/sim/state";
import { SCRIPTED_MODE } from "../src/sim/teams/mode-scripted";
import { modes } from "../src/sim/teams/modes";
import { WEATHER_KINDS, type WeatherKind } from "../src/sim/weather-mix";
import { readRules, ruleFlagKey, ruleSwitch, ruleUsage, switchWord } from "./rule-flags";

export interface ServerConfig {
  /** Its name, shown to whoever joins. */
  readonly name: string;
  readonly port: number;
  /** The address it listens on (every interface by default). */
  readonly host: string;
  /** The game mode (a MODES id). */
  readonly mode: string;
  /** The map (a MAPS id): the mode's own unless one is named. */
  readonly map: string;
  /** Seats a side, by team: bots until a player takes one's place. */
  readonly bots: readonly number[];
  /** Most clients at once. */
  readonly maxPlayers: number;
  /** How well the bots fight (a BOT_DIFFICULTIES id). */
  readonly difficulty: string;
  /** The mode's knobs over its own (a score limit, a time limit in seconds). */
  readonly modeOptions: Readonly<Record<string, number>>;
  /** Rules over the mode's (checked as a `setRules` action is): the match rules' (`matchRules`) and any other field given. */
  readonly rules: Partial<SimRules>;
  /** The match rules given (sim/match-rules/, by id: `--friendly-fire=1`, the file's `"rules"`): already in `rules` and `modeOptions`. */
  readonly matchRules: RuleValues;
  /** The match's seed (null: taken from the clock as the server starts). */
  readonly seed: number | null;
  /** The word that makes a client the match's operator ("": nobody is). */
  readonly adminToken: string;
  /** The pages a browser may connect from (server/door.ts `originAllowed`). */
  readonly origins: readonly string[];
  /** Deflate what is sent (the socket's own compression). */
  readonly compress: boolean;
  /**
   * Send every field to the bit. Default (false): what a client only watches — another's body, a thing in the world,
   * an event's place — travels at the precision its field declares (sim/field-precision.ts), which is what keeps a
   * client's share under its budget (docs/plan M8: 64 kbit/s at 5 v 5); its own soldier is to the bit either way.
   */
  readonly exact: boolean;
  /** The hour the match opens at (0..24); null: its mode's own, else golden hour. */
  readonly hour: number | null;
  /** The weather it opens in, already there (a preset: clear, rain …, with the preset's own wind); null: its mode's own, else clear. */
  readonly weather: WeatherKind | null;
  /**
   * A game hosted from the desktop app for its player (docs/plan D2): it ends with its host — when the client that
   * runs it leaves, when whoever started the process is gone — and whoever else plays is told the host ended the
   * game; and its mode must be one that can be played over a link (`GameModeDef.link`).
   */
  readonly hosted: boolean;
  /** It ends when its standard input closes or says `stop` (server/parent.ts): for whoever starts it as a child. A hosted one always does. */
  readonly stopWithParent: boolean;
  /**
   * What the match does while nobody plays it: "pause" — it waits, no tick is made, and it goes on with the first
   * player who is in it (the default: a server left running costs nothing, and nobody joins a fight already lost);
   * "run" — it plays on, the bots among themselves.
   */
  readonly idle: "pause" | "run";
  /** Seconds a match that is over, in a mode that does not begin again by itself, stands before it starts over. */
  readonly restartAfter: number;
  /** Seconds between two lines of the log on the ticks' time and the traffic (0: none). */
  readonly logEvery: number;
  /** The UDP port of the datagram lane (server/udp-host.ts): 0 — the same number as `port`; null — none. */
  readonly udp: number | null;
  /** The share of the lane's datagrams dropped on purpose, each way, 0..1 (the server's own conditioner). */
  readonly udpLoss: number;
  /** What a state sent as a datagram is made against (server/sending.ts `ServerOptions.bases`). */
  readonly bases: "expected" | "acknowledged";
  // appended (M9: the server's console — server/admin/, server/terminal.ts)
  /** Its standard input is its console (true), or never read as one (false); null: it is when that input is a terminal and the server no child that stops with its parent. */
  readonly console: boolean | null;
  /** The password whoever joins must give ("": none) — what its console's `sv.password` starts as. */
  readonly password: string;
  /** The sandbox's tools are everyone's, where the mode has them — what its console's `sv.cheats` starts as. */
  readonly cheats: boolean;
  /** A reverse proxy's address whose `X-Forwarded-For` is believed (server/forwarded.ts); "": none. */
  readonly trustedProxy: string;
  // appended (M8b: a seat that outlives its link — src/server/holding.ts)
  /**
   * Seconds a player's seat is kept once its link has dropped — what its console's `sv.reconnect_time` starts as: it
   * comes back as itself within that time (its soldier, its money, its side), its body its mode's meanwhile. 0: a link
   * that drops is a leave.
   */
  readonly reconnectTime: number;
  // appended (docs/plan D23: the server records its matches — server/replays.ts, server/taping.ts)
  /** The folder its matches' replays are written to, beside it unless a path is given ("": none — `--replays=off`). */
  readonly replays: string;
  /** How many of them the folder keeps, the newest (0: none are written) — what its console's `sv.replays_keep` starts as. */
  readonly replaysKeep: number;
  /** A guest may fetch any of them, not only those it played in — what `sv.replays_public` starts as. */
  readonly replaysPublic: boolean;
  // appended (M10 SC3: scripts — server/scripts.ts)
  /** The scripts it hosts (files: a bare name is looked for in addons/ beside it first), in their order. */
  readonly scripts: readonly string[];
  // appended (Dota-style self-contained Custom Game addon package — server/packages.ts)
  /** Folder addon package name or path (`--addon=NAME`, `"addon"` in server.json); "": none. */
  readonly addon: string;
  // appended (v0.5.0 Platform Architecture: first-party pure-scripted game package — `--game=ctf|tdm|dm|elimination|sandbox`)
  /** First-party scripted game id (`--game=ID`, `"game"` in server.json); "": none. */
  readonly game: string;
  // appended (LAN discovery beacon — server/lan-beacon.ts)
  /** Broadcast UDP LAN discovery beacons on the local network (default true; `--no-lan` disables). */
  readonly lan: boolean;
  // appended (Zero-VPS Networking: end-of-match map & mode vote — server/map-vote.ts)
  /** End-of-match map & mode vote (`sv.map_vote`): true on, false off, null auto (on for multi-match servers, off in unit tests). */
  readonly mapVote: boolean | null;
  // appended (client install integrity check — `sv.pure`)
  /** Require joining clients to carry a verified desktop install claim (`sv.pure`, default false). */
  readonly pure: boolean;
  /** Optional 64-char SHA-256 bundle hash required when `sv.pure` is enabled (`sv.pure_hash`). */
  readonly pureHash: string;
  // appended (persistent ban list — server/bans-file.ts)
  /** File path for persisted bans (`"bans.json"` by default; `""` when `"off"`). */
  readonly bans: string;
}

/** The longest a dropped player's seat may be kept (s). */
export const MAX_RECONNECT_S = 3600;

export const DEFAULT_CONFIG: ServerConfig = {
  name: "Scrim server",
  port: DEFAULT_PORT,
  host: "0.0.0.0",
  mode: "tdm",
  map: mapForMode("tdm").id,
  bots: [5, 5],
  maxPlayers: 10,
  difficulty: "normal",
  modeOptions: {},
  rules: {},
  matchRules: {},
  seed: null,
  adminToken: "",
  origins: DEFAULT_ORIGINS,
  compress: false,
  exact: false,
  hour: null,
  weather: null,
  hosted: false,
  stopWithParent: false,
  idle: "pause",
  restartAfter: 15,
  logEvery: 60,
  udp: 0,
  udpLoss: 0,
  bases: "expected",
  console: null,
  password: "",
  cheats: false,
  trustedProxy: "",
  reconnectTime: HOLD_S,
  replays: "replays",
  replaysKeep: 20,
  replaysPublic: false,
  scripts: [],
  addon: "",
  game: "",
  lan: true,
  mapVote: null,
  pure: false,
  pureHash: "",
  bans: "bans.json",
};

/** The options of the command line, by the configuration's key each sets. */
const FLAGS: Readonly<Record<string, string>> = {
  "--config": "config",
  "--name": "name",
  "--port": "port",
  "--host": "host",
  "--mode": "mode",
  "--map": "map",
  "--bots": "bots",
  "--max-players": "maxPlayers",
  "--difficulty": "difficulty",
  "--limit": "limit",
  "--minutes": "minutes",
  "--seed": "seed",
  "--admin-token": "adminToken",
  "--origin": "origin",
  "--compress": "compress",
  "--exact": "exact",
  "--idle": "idle",
  "--time": "time",
  "--weather": "weather",
  "--hosted": "hosted",
  "--stop-with-parent": "stopWithParent",
  "--restart-after": "restartAfter",
  "--reconnect-time": "reconnectTime",
  "--log-every": "logEvery",
  "--udp": "udp",
  "--udp-loss": "udpLoss",
  "--bases": "bases",
  "--console": "console",
  "--password": "password",
  "--cheats": "cheats",
  "--trusted-proxy": "trustedProxy",
  "--replays": "replays",
  "--replays-keep": "replaysKeep",
  "--replays-public": "replaysPublic",
  "--script": "script",
  "--addon": "addon",
  "--game": "game",
  "--lan": "lan",
  "--no-lan": "noLan",
  "--map-vote": "mapVote",
  "--no-map-vote": "noMapVote",
  "--pure": "pure",
  "--pure-hash": "pureHash",
  "--bans": "bans",
};
/** Those that are said without a value. */
const SWITCHES: ReadonlySet<string> = new Set(["--compress", "--exact", "--hosted", "--stop-with-parent", "--console", "--cheats", "--replays-public", "--no-lan", "--map-vote", "--no-map-vote", "--pure"]);

export const USAGE = `scrim-server [--config=FILE] [--port=${DEFAULT_PORT}] [--mode=tdm] [--map=dust-yard] [--bots=5v5] [--max-players=10] [--name="Scrim server"]
               [--difficulty=normal] [--limit=SCORE|none] [--minutes=M|none] [--seed=N] [--admin-token=WORD] [--origin=https://a.page]… [--compress] [--exact]
               [--time=HOUR] [--weather=clear|rain|…] [--host=0.0.0.0] [--idle=pause|run] [--restart-after=SECONDS] [--reconnect-time=SECONDS] [--log-every=SECONDS]
               [--udp=PORT|off] [--udp-loss=SHARE] [--bases=expected|acknowledged] [--password=WORD] [--cheats] [--console[=off]]
               [--trusted-proxy=ADDRESS] [--bans=FILE|off] [--replays=DIR|off] [--replays-keep=20] [--replays-public] [--game=ID] [--addon=PACKAGE] [--script=FILE]… [--no-lan] [--stop-with-parent] [--hosted]
               [--version] [--check-update] [--update]
(From the repository: bun run server, with the same options.) The admin token may be given as SCRIM_ADMIN_TOKEN in the
environment instead of on the command line.

Its console (server/README.md lists every command and variable): typed at its terminal (--console reads a pipe too;
--console=off never), by its operator in the game's console, or by rcon. server.cfg beside it runs as it starts.

${ruleUsage(DEFAULT_CONFIG.mode)}`;

export interface ParsedArgs {
  /** The options given, by the configuration's key (`origin`: every one given). */
  readonly values: Readonly<Record<string, string | readonly string[]>>;
  readonly errors: readonly string[];
  readonly help: boolean;
  readonly version: boolean;
  readonly checkUpdate: boolean;
  readonly update: boolean;
}

/** The command line as options (`--key=value`, `--key value`, a switch alone). */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const values: Record<string, string | string[]> = {};
  const errors: string[] = [];
  let help = false;
  let version = false;
  let checkUpdate = false;
  let update = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }
    if (arg === "--check-update") {
      checkUpdate = true;
      continue;
    }
    if (arg === "--update") {
      update = true;
      continue;
    }
    const eq = arg.indexOf("=");
    const flag = eq < 0 ? arg : arg.slice(0, eq);
    // An option of the server's own, or a match rule's (server/rule-flags.ts: `--friendly-fire=1`).
    const key = FLAGS[flag] ?? ruleFlagKey(flag);
    if (!key) {
      errors.push(`${arg}: not an option of the server`);
      continue;
    }
    let value: string;
    if (SWITCHES.has(flag)) value = eq < 0 ? "true" : arg.slice(eq + 1);
    // A rule's switch said alone is on; with a word after it (`--regen off`), that.
    else if (eq < 0 && ruleSwitch(flag)) value = i + 1 < argv.length && switchWord(argv[i + 1]!) ? argv[++i]! : "1";
    else if (eq >= 0) value = arg.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) value = argv[++i]!;
    else {
      errors.push(`${flag} needs a value: ${flag}=…`);
      continue;
    }
    if (key === "origin" || key === "script") ((values[key] ??= []) as string[]).push(value);
    else values[key] = value;
  }
  return { values, errors, help, version, checkUpdate, update };
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** A whole number from a file's value or an argument's text, within [lo, hi]; null for anything else. */
function whole(v: unknown, lo: number, hi: number): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}

/** A number ≥ 0 from a file's value or an argument's text; null for anything else. */
function amount(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A limit given as none — "none", "off", "inf", "∞" … (sim/match-rules `NONE_WORDS`) — which a limit of 0 also is (the clock or the score that never ends a match). */
const none = (v: unknown): boolean => typeof v === "string" && isNoneWord(v);

/** Seats a side from `"5v5"`, `"3"` or `[5, 5]`; null for anything else. */
export function parseBots(v: unknown): number[] | null {
  const list = typeof v === "string" && /^\d+(?:v\d+)*$/.test(v) ? v.split("v").map(Number) : Array.isArray(v) ? v : typeof v === "number" ? [v] : null;
  if (!list || list.length === 0 || !list.every((n) => Number.isInteger(n) && n >= 0)) return null;
  return list as number[];
}

export interface ConfigResult {
  readonly config: ServerConfig;
  /** What was wrong with what was given (none: the configuration is whole). */
  readonly errors: readonly string[];
}

/**
 * The configuration a file's content (parsed JSON; undefined: no file) and the command line's options make, the
 * options over the file over the defaults — and what was wrong with either.
 */
export function configOf(file: unknown, args: ParsedArgs["values"] = {}): ConfigResult {
  const errors: string[] = [];
  const from: Record<string, unknown> = {};
  if (file !== undefined) {
    if (!isRecord(file)) errors.push("the configuration file is not a JSON object");
    else {
      const known = new Set([...Object.keys(DEFAULT_CONFIG).filter((k) => k !== "matchRules"), "limit", "minutes", "time"]);
      for (const [key, value] of Object.entries(file)) {
        if (known.has(key)) from[key] = value;
        else errors.push(`"${key}": not an option of the server's configuration`);
      }
    }
  }
  // The command line over the file (its `--origin`s join the file's).
  for (const [key, value] of Object.entries(args)) if (key !== "config" && key !== "origin" && key !== "script") from[key] = value;
  const bad = (key: string, what: string): void => void errors.push(`${key}: ${JSON.stringify(from[key])} is not ${what}`);
  const d = DEFAULT_CONFIG;
  const text = (key: "name" | "host" | "adminToken" | "password" | "trustedProxy" | "pureHash"): string => {
    if (from[key] === undefined) return d[key];
    if (typeof from[key] === "string") return from[key] as string;
    bad(key, "text");
    return d[key];
  };
  const count = (key: "port" | "maxPlayers", lo: number, hi: number): number => {
    if (from[key] === undefined) return d[key];
    const n = whole(from[key], lo, hi);
    if (n === null) bad(key, `a whole number from ${lo} to ${hi}`);
    return n ?? d[key];
  };
  const seconds = (key: "restartAfter" | "logEvery" | "reconnectTime"): number => {
    if (from[key] === undefined) return d[key];
    const n = amount(from[key]);
    if (n === null) bad(key, "a number of seconds");
    return n ?? d[key];
  };

  let game = d.game;
  if (from.game !== undefined && from.game !== null && from.game !== "") {
    if (typeof from.game === "string" && firstPartyGame(from.game.trim())) {
      game = from.game.trim();
    } else {
      bad("game", `a first-party game (${Object.keys(FIRST_PARTY_GAMES).join(", ")})`);
    }
  }
  const gameBundle = game ? firstPartyGame(game) : undefined;
  let mode = gameBundle ? SCRIPTED_MODE : d.mode;
  if (from.mode !== undefined) {
    if (typeof from.mode === "string" && Object.hasOwn(modes(), from.mode)) mode = from.mode;
    else bad("mode", `a game mode (${Object.keys(modes()).join(", ")})`);
  }
  const def = modes()[mode]!;
  let addon = d.addon;
  if (from.addon !== undefined && from.addon !== null) {
    if (typeof from.addon === "string" && from.addon.trim() !== "" && from.addon.length <= 512 && !from.addon.includes("\0")) {
      addon = from.addon.trim();
    } else {
      bad("addon", "an addon package name or folder path");
    }
  }
  const scripts = scriptsOf(from.scripts, args.script, bad);
  let map: MapDef = gameBundle?.manifest.map ? mapById(gameBundle.manifest.map) : mapForMode(mode);
  if (from.map !== undefined) {
    const named = typeof from.map === "string" ? MAPS.find((m) => m.id === from.map) : undefined;
    if (!named) bad("map", `a map (${MAPS.map((m) => m.id).join(", ")})`);
    // A scripted-only map (modes: []) is selected explicitly by a custom game's server preset.
    else if (!mapSuits(named, mode, scripts.length > 0 || addon !== "" || game !== "")) errors.push(`map: ${def.name} is not played on "${named.id}"`);
    else map = mapById(named.id);
  }
  // Seats a side: one count a team in play (a count for every side, or one for all of them). Nobody saying: the
  // default's five a side for the default mode, another mode's own roster (or the first-party game's manifest).
  const teams = gameBundle?.manifest.teams?.length ?? def.teams.length;
  let bots: number[] =
    gameBundle?.manifest.bots && gameBundle.manifest.bots.length > 0
      ? [...gameBundle.manifest.bots]
      : mode === d.mode
        ? [...d.bots]
        : Array.from({ length: teams }, (_, t) => def.bots?.[t] ?? 0);
  if (from.bots !== undefined) {
    const given = parseBots(from.bots);
    if (!given) bad("bots", 'seats a side ("5v5", "6", [5, 5])');
    else if (given.length !== teams && given.length !== 1) errors.push(`bots: ${def.name} has ${teams} side${teams === 1 ? "" : "s"}, not ${given.length}`);
    else {
      const seats = Array.from({ length: teams }, (_, t) => given[given.length === 1 ? 0 : t]!);
      // (A match holds MAX_PLAYERS soldiers: its seats, people's and bots', are no more.)
      if (seats.reduce((a, n) => a + n, 0) > MAX_PLAYERS) errors.push(`bots: ${MAX_PLAYERS} seats in all at most, not ${seats.join("v")}`);
      else bots = seats;
    }
  }
  let difficulty = d.difficulty;
  if (from.difficulty !== undefined) {
    if (typeof from.difficulty === "string" && BOT_DIFFICULTIES.has(from.difficulty)) difficulty = from.difficulty;
    else bad("difficulty", `a difficulty (${BOT_DIFFICULTIES.all.map((x) => x.id).join(", ")})`);
  }
  const modeOptions: Record<string, number> = { ...(gameBundle?.manifest.modeOptions ?? {}) };
  if (from.modeOptions !== undefined) {
    if (isRecord(from.modeOptions) && Object.values(from.modeOptions).every((v) => typeof v === "number" && Number.isFinite(v))) Object.assign(modeOptions, from.modeOptions);
    else bad("modeOptions", "an object of numbers");
  }
  if (from.limit !== undefined) {
    const limit = none(from.limit) ? 0 : whole(from.limit, 0, 100_000);
    if (limit === null) bad("limit", "a score (a whole number; 0: none)");
    else modeOptions.scoreLimit = limit;
  }
  if (from.minutes !== undefined) {
    const minutes = none(from.minutes) ? 0 : amount(from.minutes);
    if (minutes === null) bad("minutes", "a number of minutes (0: no time limit)");
    else modeOptions.timeLimit = minutes * 60;
  }
  // The match rules: the file's "rules" (by id; another field of the sim's rules as before) under the command line's flags.
  const ruleMode = game && Object.hasOwn(modes(), game) ? game : mode;
  const read = readRules(ruleMode, from.rules, from);
  errors.push(...read.errors);
  const rules: Partial<SimRules> = { ...(gameBundle?.manifest.rules ?? {}), ...read.rules };
  Object.assign(modeOptions, read.modeOptions);
  let seed: number | null = d.seed;
  if (from.seed !== undefined && from.seed !== null) {
    seed = whole(from.seed, 0, 0xffffffff);
    if (seed === null) bad("seed", "a whole number from 0 to 4294967295");
  }
  let origins = [...d.origins];
  if (from.origins !== undefined) {
    if (Array.isArray(from.origins) && from.origins.every((x) => typeof x === "string")) origins = [...new Set([...origins, ...(from.origins as string[])])];
    else bad("origins", "a list of page origins");
  }
  const more = args.origin;
  if (Array.isArray(more)) origins = [...new Set([...origins, ...more])];
  const flag = (key: "compress" | "exact" | "hosted" | "stopWithParent" | "cheats" | "replaysPublic" | "lan" | "pure"): boolean => {
    const given = from[key];
    if (given === undefined || typeof given === "boolean") return given ?? d[key];
    if (given === "true" || given === "false") return given === "true";
    bad(key, "true or false");
    return d[key];
  };
  let lan = flag("lan");
  if (from.noLan !== undefined) {
    if (from.noLan === true || from.noLan === "true") lan = false;
    else if (from.noLan === false || from.noLan === "false") lan = true;
    else bad("noLan", "true or false");
  }
  const compress = flag("compress");
  const exact = flag("exact");
  const hosted = flag("hosted");
  // (A game hosted for friends is one more than one person can play: the host screen offers no other, and a server
  // started for it takes no other.)
  if (hosted && def.link !== true) errors.push(`mode: ${def.name} cannot be hosted yet: it is not made for more than one player`);
  let hour: number | null = d.hour;
  const time = from.time ?? from.hour;
  if (time !== undefined && time !== null) {
    const h = amount(time);
    if (h === null || h > 24) bad(from.time !== undefined ? "time" : "hour", "an hour (0 to 24)");
    else hour = h;
  }
  let weather: WeatherKind | null = d.weather;
  if (from.weather !== undefined && from.weather !== null) {
    if (typeof from.weather === "string" && (WEATHER_KINDS as readonly string[]).includes(from.weather)) weather = from.weather as WeatherKind;
    else bad("weather", `a weather (${WEATHER_KINDS.join(", ")})`);
  }
  let idle = d.idle;
  if (from.idle !== undefined) {
    if (from.idle === "pause" || from.idle === "run") idle = from.idle;
    else bad("idle", 'what an empty server does ("pause" or "run")');
  }
  // The datagram lane: a port of its own, the same number as the WebSocket's (0), or none.
  let udp: number | null = d.udp;
  if (from.udp !== undefined) {
    if (from.udp === "off" || from.udp === false || from.udp === null) udp = null;
    else {
      const port = whole(from.udp, 1, 65535);
      if (port === null) bad("udp", 'a port (1 to 65535) or "off"');
      else udp = port;
    }
  }
  let udpLoss = d.udpLoss;
  if (from.udpLoss !== undefined) {
    const share = amount(from.udpLoss);
    if (share === null || share > 1) bad("udpLoss", "a share (0 to 1)");
    else udpLoss = share;
  }
  let bases = d.bases;
  if (from.bases !== undefined) {
    if (from.bases === "expected" || from.bases === "acknowledged") bases = from.bases;
    else bad("bases", 'what a datagram\'s state is made against ("expected" or "acknowledged")');
  }
  // (Its console: asked for, refused, or — nothing said — its terminal's when it has one.)
  let reads: boolean | null = d.console;
  if (from.console !== undefined && from.console !== null) {
    if (from.console === true || from.console === "true" || from.console === "on") reads = true;
    else if (from.console === false || from.console === "false" || from.console === "off") reads = false;
    else bad("console", 'true or false ("off": never)');
  }
  if (reads === true && (hosted || flag("stopWithParent"))) errors.push("console: a server that stops with its parent has its input for that: it reads no console from it");
  // (A competitive game has no sandbox tools, for anyone: docs/plan D22.)
  const cheats = flag("cheats");
  if (cheats && def.tools === false) errors.push(`cheats: ${def.name} has no sandbox tools`);
  let mapVote: boolean | null = d.mapVote;
  if (from.noMapVote !== undefined && (from.noMapVote === true || from.noMapVote === "true" || from.noMapVote === "1")) {
    mapVote = false;
  } else if (from.mapVote !== undefined && from.mapVote !== null) {
    if (from.mapVote === true || from.mapVote === "true" || from.mapVote === "on" || from.mapVote === "1") mapVote = true;
    else if (from.mapVote === false || from.mapVote === "false" || from.mapVote === "off" || from.mapVote === "0") mapVote = false;
    else bad("mapVote", 'true or false ("on" or "off")');
  }
  const pure = flag("pure");
  const pureHashRaw = text("pureHash").trim().toLowerCase();
  if (pureHashRaw !== "" && !isSha256Hex(pureHashRaw)) bad("pureHash", "a 64-char SHA-256 hex digest or empty");
  const config: ServerConfig = {
    name: text("name").trim().slice(0, 64) || d.name,
    port: count("port", 0, 65535),
    host: text("host") || d.host,
    mode,
    map: map.id,
    bots,
    maxPlayers: count("maxPlayers", 1, MAX_PLAYERS),
    difficulty,
    modeOptions,
    rules,
    matchRules: read.values,
    seed,
    adminToken: text("adminToken"),
    origins,
    compress,
    exact,
    hour,
    weather,
    hosted,
    stopWithParent: flag("stopWithParent") || hosted,
    idle,
    restartAfter: seconds("restartAfter"),
    logEvery: seconds("logEvery"),
    udp,
    udpLoss,
    bases,
    console: reads,
    password: text("password").slice(0, 64),
    cheats,
    trustedProxy: text("trustedProxy").trim(),
    // (An hour at most: a seat is kept for a link that dropped, not for a player who went home.)
    reconnectTime: Math.min(MAX_RECONNECT_S, seconds("reconnectTime")),
    ...replaysOf(from, bad),
    replaysPublic: flag("replaysPublic"),
    scripts,
    addon,
    game,
    lan,
    mapVote,
    pure,
    pureHash: isSha256Hex(pureHashRaw) ? pureHashRaw : "",
    bans: bansOf(from, bad),
  };
  return { config, errors };
}

/** Where persistent bans are stored: a file path (`"bans.json"` by default), or `""` when `"off"`. */
function bansOf(from: Record<string, unknown>, bad: (key: string, what: string) => void): string {
  const raw = from.bans;
  if (raw === undefined) return DEFAULT_CONFIG.bans;
  if (raw === false || raw === "off" || raw === null) return "";
  if (typeof raw === "string" && raw.trim() !== "" && raw.length <= 1024 && !raw.includes("\0")) return raw.trim();
  bad("bans", 'a file path (or "off")');
  return DEFAULT_CONFIG.bans;
}

/** Where the replays go and how many stay: a folder (a name or a path; "off": none), and a count. */
function replaysOf(from: Record<string, unknown>, bad: (key: string, what: string) => void): Pick<ServerConfig, "replays" | "replaysKeep"> {
  const d = DEFAULT_CONFIG;
  let replays = d.replays;
  const dir = from.replays;
  if (dir === false || dir === "off" || dir === null) replays = "";
  else if (dir !== undefined) {
    if (typeof dir === "string" && dir.trim() !== "" && dir.length <= 1024 && !dir.includes("\0")) replays = dir.trim();
    else bad("replays", 'a folder (or "off")');
  }
  let replaysKeep = d.replaysKeep;
  if (from.replaysKeep !== undefined) {
    const n = whole(from.replaysKeep, 0, 1000);
    if (n === null) bad("replaysKeep", "a whole number from 0 to 1000");
    else replaysKeep = n;
  }
  return { replays, replaysKeep };
}

/** The scripts named: the file's list (`"scripts"`), then every `--script` (each once, in order). */
function scriptsOf(file: unknown, flags: string | readonly string[] | undefined, bad: (key: string, what: string) => void): string[] {
  const out: string[] = [];
  if (file !== undefined) {
    if (Array.isArray(file) && file.every((x) => typeof x === "string" && x !== "")) out.push(...(file as string[]));
    else bad("scripts", "a list of script files");
  }
  for (const f of typeof flags === "string" ? [flags] : (flags ?? [])) if (f !== "") out.push(f);
  return [...new Set(out)];
}
