/**
 * The main menu's state machine (docs/plan/milestones/shell.md SH.2): pure and
 * immutable, so tests drive every click and key without a browser.
 *
 * Seven levels:
 *   main   — Play, Tutorial, Join a server, Host a game, Replays, Settings, Quit
 *   games  — Play: three tabs (Modes · Scenarios · Custom), blurb and facts
 *   setup  — the picked game's options (map, bots, difficulty, time, weather, rules) and Start
 *   join   — Join a server: address, name, password, Connect, and last joined addresses
 *   hosts  — Host a game: the same three tabs, filtered to linkable (multiplayer) games
 *   host   — the picked game's host options (map, seats, difficulty, time, weather, players, port) and Host
 *
 * Settings and Replays are pages over the menu (pages.ts); Tutorial launches directly.
 */
import type { AddonMeta } from "../../client/addon-meta";
import type { HostSetup, LanServerInfo } from "../../client/desktop-api";
import { serverUrl, shownAddress } from "../../net/address";
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";
import { menuGames, PLAY_TABS, tutorialGame, type GameCategory, type GameEntry } from "./games";
import { adjustHost, defaultHost, hostGames, hostRows, hostSetup, typePort, type HostDraft, type HostRow } from "./host";
import { adjustSetup, baselineOf, defaultSetup, setupChoices, setupRows, type MatchSetup, type SetupBaseline, type SetupChoices, type SetupRow } from "./setup";

export type Level = "main" | "games" | "setup" | "join" | "hosts" | "host";
export const LEVELS: readonly Level[] = ["main", "games", "setup", "join", "hosts", "host"];

/** What an entry of the main list does. */
export type MainAction = "play" | "tutorial" | "join" | "host" | "replays" | "settings" | "quit";

export interface MainEntry {
  readonly id: MainAction;
  readonly label: string;
  /** One line under the list while it has the focus. */
  readonly blurb: string;
  /** Only inside the desktop app (a browser's page cannot close itself). */
  readonly desktopOnly?: boolean;
  /** Only where the page can host a game (the desktop app starts the server for it: a browser's tab cannot accept connections). */
  readonly hostOnly?: boolean;
  /** Only where the page keeps the player's replays (client/replays). */
  readonly replaysOnly?: boolean;
  /** Only when the Tutorial mode is registered. */
  readonly tutorialOnly?: boolean;
}

/** The main list. */
export const MAIN_ENTRIES: readonly MainEntry[] = [
  { id: "play", label: "Play", blurb: "Pick a game mode, scenario, or custom game." },
  { id: "tutorial", label: "Tutorial", blurb: "Learn the game step by step across 14 guided lessons.", tutorialOnly: true },
  { id: "join", label: "Join a server", blurb: "Play on a server, by its address." },
  { id: "host", label: "Host a game", blurb: "Start a game on this PC and give friends your address.", hostOnly: true },
  { id: "replays", label: "Replays", blurb: "Watch a match again: every one you play is kept.", replaysOnly: true },
  { id: "settings", label: "Settings", blurb: "Sound, sight, the camera and your kit." },
  { id: "quit", label: "Quit", blurb: "Close Scrim.", desktopOnly: true },
];

/** The main list on this page: Quit only in desktop app, Host only where hosting is available, Replays only where kept, Tutorial when registered. */
export const mainEntries = (desktop: boolean, host = false, replays = false, tutorial = true): MainEntry[] =>
  MAIN_ENTRIES.filter((e) => (desktop || !e.desktopOnly) && (host || !e.hostOnly) && (replays || !e.replaysOnly) && (tutorial || !e.tutorialOnly));

/** What the menu lists. */
export interface ShellData {
  readonly main: readonly MainEntry[];
  readonly games: readonly GameEntry[];
  /** Direct-launch Tutorial entry shown on the Main Menu; absent if unregistered. */
  readonly tutorial?: GameEntry;
  readonly choices: SetupChoices;
  /** What a match opens with by itself: where a setup starts. */
  readonly baseline: SetupBaseline;
  /** The servers last connected to (socket addresses: net/address.ts), newest first; absent: none. */
  readonly recent?: readonly string[];
  /** The name the player goes by on a server; absent: none kept yet. */
  readonly name?: string;
  /** The games that can be hosted (those of `games` whose mode can be played over a link); absent or empty: this page hosts none. */
  readonly hosts?: readonly GameEntry[];
  /** True inside the desktop app when the `addons/` folder can be opened in the OS file manager. */
  readonly canOpenAddons?: boolean;
  /** True when UDP LAN server discovery is available (desktop app); false/absent in browsers. */
  readonly canLan?: boolean;
  /** Live Scrim servers discovered over UDP on the local network; absent: none. */
  readonly lan?: readonly LanServerInfo[];
}

/**
 * What the page remembers of joining servers (client/join/recent.ts), as the menu lists it. `name` is read as it is
 * now each time (whoever gives it may make it a getter: the player's name is a setting, changed on the settings page
 * while the menu stands).
 */
export interface JoinMemory {
  readonly recent: readonly string[];
  readonly name: string;
}

/**
 * The game's own data: the registries', for a page inside the desktop app or not; `join`: what the page remembers of
 * servers; `host`: the page can host a game; `replays`: it keeps the player's replays; `scripts`/`addons`: user scripts
 * in `%APPDATA%\Scrim\addons\`.
 */
export function shellData(
  desktop: boolean,
  baseline: SetupBaseline = baselineOf(),
  join?: JoinMemory,
  host = false,
  replays = false,
  scripts: readonly string[] = [],
  addons: readonly AddonMeta[] = [],
  canOpenAddons = false,
): ShellData {
  const games = menuGames(undefined, undefined, addons);
  const tutorial = tutorialGame();
  const hosts = host ? hostGames(games) : [];
  const data: ShellData = {
    main: mainEntries(desktop, hosts.length > 0, replays, tutorial !== undefined),
    games,
    ...(tutorial ? { tutorial } : {}),
    // (The scripts there are to play with: the desktop app's addons/ — client/addons.ts; none, no Scripts row.)
    choices: scripts.length > 0 ? { ...setupChoices(), scripts: [...scripts] } : setupChoices(),
    baseline,
    ...(join ? { recent: join.recent } : {}),
    ...(hosts.length > 0 ? { hosts } : {}),
    ...(canOpenAddons ? { canOpenAddons: true } : {}),
  };
  // (The name as it is when it is asked for, not as it was when the menu opened.)
  if (join) Object.defineProperty(data, "name", { get: () => join.name, enumerable: true });
  return data;
}

/** What is typed under Join a server. */
export interface JoinDraft {
  /** The server's address, as typed. */
  readonly address: string;
  /** The player's name, as typed (null: not touched — the one the page remembers). */
  readonly name: string | null;
  /** What was wrong with it when Connect was last pressed ("": nothing). */
  readonly error: string;
  // appended (M9: a server's password — `sv.password`)
  /** The server's password, as typed ("" or absent: none: a server without one asks for nothing). Never remembered. */
  readonly password?: string;
}

/** The rows of Join a server, in the order the focus walks them: the three lines, Connect, then the addresses remembered. */
export const JOIN_ROW = { address: 0, name: 1, password: 2, connect: 3, recent: 4 } as const;

/** Under the lines while nothing is wrong: what goes on the first. */
export const JOIN_HINT = "A server's address: its name or number, and its port when it is not the usual one.";

/**
 * Under Join a server on a page that cannot host (a browser's tab cannot accept connections): how a server is
 * started by hand.
 */
export const JOIN_HOST_HELP = "To host a game yourself, start the server program (scrim-server) on a PC your friends can reach and give them its address — or use Host a game in the desktop app.";

/** What Join a server says of hosting: how to start a server by hand, where the page cannot host one itself; "" where it can. */
export const joinHelp = (data: ShellData): string => ((data.hosts ?? []).length > 0 ? "" : JOIN_HOST_HELP);

export interface ShellState {
  readonly level: Level;
  /** The row in focus at each level: kept, so coming back finds it where it was. */
  readonly focus: Readonly<Record<Level, number>>;
  /** The match being set up (its `mode` is the game picked); null before a game is picked. */
  readonly setup: MatchSetup | null;
  /** What is typed under Join a server (absent: nothing yet). */
  readonly join?: JoinDraft;
  /** The game being set up to host (absent: none yet). */
  readonly host?: HostDraft;
  /** Active Play tab (`Modes`, `Scenarios`, `Custom`); defaults to `"mode"`. */
  readonly playTab?: GameCategory;
  /** Active Host tab (`Modes`, `Scenarios`, `Custom`); defaults to `"mode"`. */
  readonly hostTab?: GameCategory;
  /** Search query filtering Play → Custom. */
  readonly playQuery?: string;
  /** Zero-based page index in Play → Custom (10 items per page). */
  readonly playPage?: number;
  /** Search query filtering Host → Custom. */
  readonly hostQuery?: string;
  /** Zero-based page index in Host → Custom (10 items per page). */
  readonly hostPage?: number;
}

export const initialState = (): ShellState => ({ level: "main", focus: { main: 0, games: 0, setup: 0, join: 0, hosts: 0, host: 0 }, setup: null, playTab: "mode", hostTab: "mode" });

const NO_DRAFT: JoinDraft = { address: "", name: null, error: "" };
/** What is typed under Join a server (nothing, before anything was). */
export const draftOf = (state: ShellState): JoinDraft => state.join ?? NO_DRAFT;
/** The name the player joins under: what is typed, else the one the page remembers. */
export const joinName = (state: ShellState, data: ShellData): string => draftOf(state).name ?? data.name ?? "";
/** The addresses remembered, as they are shown and connected to. */
export const recentOf = (data: ShellData): readonly string[] => data.recent ?? [];
/** Discovered LAN servers currently listed under Join a server. */
export const lanOf = (data: ShellData): readonly LanServerInfo[] => data.lan ?? [];
/** WebSocket URL for a discovered LAN server. */
export const lanServerAddress = (server: Pick<LanServerInfo, "address" | "port">): string =>
  `ws://${server.address.includes(":") ? `[${server.address}]` : server.address}:${server.port}`;
/** The games that can be hosted on this page (none: it hosts none). */
export const hostsOf = (data: ShellData): readonly GameEntry[] => data.hosts ?? [];
/** The active Play tab. */
export const playTabOf = (state: ShellState): GameCategory => state.playTab ?? "mode";
/** The active Host tab. */
export const hostTabOf = (state: ShellState): GameCategory => state.hostTab ?? "mode";
/** Custom games shown per page in Play → Custom and Host → Custom. */
export const CUSTOM_PAGE_SIZE = 10;

export interface CustomPageInfo {
  readonly items: readonly GameEntry[];
  readonly page: number;
  readonly pageCount: number;
  readonly total: number;
  readonly startIndex: number;
  readonly query: string;
}

/** Current search query for Play → Custom (`games`) or Host → Custom (`hosts`). */
export const customQueryOf = (state: ShellState, which: "games" | "hosts"): string =>
  (which === "games" ? state.playQuery : state.hostQuery) ?? "";

function matchesCustomQuery(g: GameEntry, needle: string): boolean {
  if (g.title.toLowerCase().includes(needle)) return true;
  if (g.id.toLowerCase().includes(needle)) return true;
  if (g.blurb.toLowerCase().includes(needle)) return true;
  if (g.mark && g.mark.toLowerCase().includes(needle)) return true;
  return g.facts.some((f) => f.toLowerCase().includes(needle));
}

/** Filtered & paginated slice for the active tab of Play (`games`) or Host (`hosts`). */
export function customPageInfo(state: ShellState, data: ShellData, which: "games" | "hosts"): CustomPageInfo {
  const tab = which === "games" ? playTabOf(state) : hostTabOf(state);
  const pool = which === "games" ? data.games : hostsOf(data);
  const inTab = pool.filter((g) => (g.category ?? "mode") === tab);
  if (tab !== "custom") {
    return { items: inTab, page: 0, pageCount: 1, total: inTab.length, startIndex: 0, query: "" };
  }
  const query = customQueryOf(state, which);
  const needle = query.trim().toLowerCase();
  const filtered = needle === "" ? inTab : inTab.filter((g) => matchesCustomQuery(g, needle));
  const pageCount = Math.max(1, Math.ceil(filtered.length / CUSTOM_PAGE_SIZE));
  const rawPage = which === "games" ? (state.playPage ?? 0) : (state.hostPage ?? 0);
  const page = Math.max(0, Math.min(pageCount - 1, rawPage));
  const startIndex = page * CUSTOM_PAGE_SIZE;
  return {
    items: filtered.slice(startIndex, startIndex + CUSTOM_PAGE_SIZE),
    page,
    pageCount,
    total: filtered.length,
    startIndex,
    query,
  };
}

/** The Play games visible on the active tab (and current page when on Custom). */
export function visibleGames(state: ShellState, data: ShellData): readonly GameEntry[] {
  return customPageInfo(state, data, "games").items;
}
/** The Host games visible on the active tab (and current page when on Custom). */
export function visibleHosts(state: ShellState, data: ShellData): readonly GameEntry[] {
  return customPageInfo(state, data, "hosts").items;
}
/** The game being set up to host (the draft's mode), or undefined. */
export const hostGameOf = (state: ShellState, data: ShellData): GameEntry | undefined => (state.host ? hostsOf(data).find((g) => g.id === state.host!.setup.mode) : undefined);
/** The rows of the game being set up to host (empty before one is picked): the port's line and Host come after them. */
export function hostRowsOf(state: ShellState, data: ShellData): HostRow[] {
  const game = hostGameOf(state, data);
  return state.host && game ? hostRows(state.host, game, data.choices) : [];
}

export type ShellAction =
  /** A device's action (ui/kit/nav.ts). */
  | { readonly type: "nav"; readonly action: NavAction }
  /** The pointer moved over row `row`. */
  | { readonly type: "point"; readonly row: number }
  /** A click on row `row`. */
  | { readonly type: "press"; readonly row: number }
  /** A click on a setup row's step back (−1) or on (1). */
  | { readonly type: "step"; readonly row: number; readonly dir: 1 | -1 }
  /** Switch tab in Play (`games`) or Host (`hosts`). */
  | { readonly type: "tab"; readonly tab: GameCategory }
  /** Filter custom games in Play → Custom or Host → Custom. */
  | { readonly type: "search"; readonly text: string }
  /** Step page (−1 / +1) in Play → Custom or Host → Custom. */
  | { readonly type: "page"; readonly dir: 1 | -1 }
  /** Open the profile's `addons/` folder in the OS file manager. */
  | { readonly type: "openAddons" }
  /** Open the in-game visual Map Editor (M12). */
  | { readonly type: "openEditor" }
  /** Scaffold a new Dota-style Custom Game package and open its map in Scrim Hammer. */
  | { readonly type: "newCustomGame" }
  /** Something was typed on a line — Join a server's address, name or password, Host a game's port: the line's text as it stands. */
  | { readonly type: "type"; readonly field: "address" | "name" | "password" | "port"; readonly text: string };

export type ShellEffect =
  | { readonly type: "sound"; readonly sound: UiSound }
  /** Open the settings page. */
  | { readonly type: "settings" }
  /** Open the Replays page. */
  | { readonly type: "replays" }
  /** Close the app. */
  | { readonly type: "quit" }
  /** Open the profile's `addons/` folder in the OS file manager. */
  | { readonly type: "openAddons" }
  /** Open the in-game visual Map Editor (M12). */
  | { readonly type: "openEditor" }
  /** Scaffold a new Dota-style Custom Game package and open its map in Scrim Hammer. */
  | { readonly type: "newCustomGame" }
  /** Refresh local custom scripts from the profile's `addons/` folder. */
  | { readonly type: "refreshAddons" }
  /** Start the match `setup` describes, of game `game`. */
  | { readonly type: "start"; readonly setup: MatchSetup; readonly game: GameEntry }
  /** Join the server at `address` (a socket's address: net/address.ts) as `name` — with `password`, when one was typed. */
  | { readonly type: "join"; readonly address: string; readonly name: string; readonly password?: string }
  /** Host game `game` with `setup` (what the app is asked to host: src/client/desktop-api.ts), and join it as its host; `draft`: the choices it was made from. */
  | { readonly type: "host"; readonly setup: HostSetup; readonly game: GameEntry; readonly draft: HostDraft };

export interface Step {
  readonly state: ShellState;
  readonly effects: readonly ShellEffect[];
}

/** The game being set up (the setup's mode), or undefined. */
export const gameOf = (state: ShellState, data: ShellData): GameEntry | undefined => (state.setup ? data.games.find((g) => g.id === state.setup!.mode) : undefined);

/** The setup's rows as printed (empty before a game is picked). */
export function rowsOf(state: ShellState, data: ShellData): SetupRow[] {
  const game = gameOf(state, data);
  return state.setup && game ? setupRows(state.setup, game, data.choices, data.baseline) : [];
}

/** Rows that can take the focus at the state's level: the entries, the visible tab's games, or the setup's rows and Start after them. */
export function rowCount(state: ShellState, data: ShellData): number {
  if (state.level === "main") return data.main.length;
  if (state.level === "games") return visibleGames(state, data).length;
  if (state.level === "join") return JOIN_ROW.recent + recentOf(data).length + lanOf(data).length;
  if (state.level === "hosts") return visibleHosts(state, data).length;
  // (Host a game: its rows, the port's line, then Host.)
  if (state.level === "host") return hostRowsOf(state, data).length + 2;
  return rowsOf(state, data).length + 1;
}

/** The row in focus at the state's level. */
export const focusOf = (state: ShellState): number => state.focus[state.level] ?? 0;

/** Where the player is, as print: the level's number, its title, and the levels behind it (the last: where Back goes). */
export function sectionOf(state: ShellState, data: ShellData): { readonly mark: string; readonly title: string; readonly trail: readonly string[] } {
  if (state.level === "main") return { mark: "00", title: "Main", trail: [] };
  if (state.level === "games") return { mark: "01", title: "Play", trail: ["Main"] };
  // (Its number is its entry's in the main list, as the settings page's is.)
  if (state.level === "join") return { mark: String(data.main.findIndex((e) => e.id === "join") + 1).padStart(2, "0"), title: "Join a server", trail: ["Main"] };
  if (state.level === "hosts" || state.level === "host") {
    const mark = String(data.main.findIndex((e) => e.id === "host") + 1).padStart(2, "0");
    return state.level === "hosts" ? { mark, title: "Host a game", trail: ["Main"] } : { mark, title: `Host · ${hostGameOf(state, data)?.title ?? "Setup"}`, trail: ["Main", "Host a game"] };
  }
  return { mark: "02", title: gameOf(state, data)?.title ?? "Setup", trail: ["Main", "Play"] };
}

/** The one line under the list for what is in focus: an entry's or a game's blurb (none in a setup). */
export function blurbOf(state: ShellState, data: ShellData): string {
  if (state.level === "main") return data.main[focusOf(state)]?.blurb ?? "";
  if (state.level === "games") {
    const info = customPageInfo(state, data, "games");
    const hit = info.items[focusOf(state)];
    if (hit) return hit.blurb;
    return info.query.trim() !== "" ? `No custom games match "${info.query.trim()}".` : "Drop addon packages or scripts into your addons folder to play community games.";
  }
  if (state.level === "join") return draftOf(state).error || JOIN_HINT;
  if (state.level === "hosts") {
    const info = customPageInfo(state, data, "hosts");
    const hit = info.items[focusOf(state)];
    if (hit) return hit.blurb;
    return info.query.trim() !== "" ? `No custom games match "${info.query.trim()}".` : "Drop addon packages or scripts into your addons folder to host community games.";
  }
  return "";
}

const sound = (s: UiSound): ShellEffect => ({ type: "sound", sound: s });
const same = (state: ShellState, ...effects: ShellEffect[]): Step => ({ state, effects });
const withFocus = (state: ShellState, row: number): Step["state"] => ({ ...state, focus: { ...state.focus, [state.level]: row } });

/** Switch active tab in `games` or `hosts` (`tab`). */
function selectTab(state: ShellState, tab: GameCategory): Step {
  if (state.level === "games") {
    if (playTabOf(state) === tab) return same(state);
    const next: ShellState = { ...state, playTab: tab, focus: { ...state.focus, games: 0 } };
    return { state: next, effects: [sound("move"), ...(tab === "custom" ? [{ type: "refreshAddons" } as const] : [])] };
  }
  if (state.level === "hosts") {
    if (hostTabOf(state) === tab) return same(state);
    const next: ShellState = { ...state, hostTab: tab, focus: { ...state.focus, hosts: 0 } };
    return { state: next, effects: [sound("move"), ...(tab === "custom" ? [{ type: "refreshAddons" } as const] : [])] };
  }
  return same(state);
}

/** Cycle the active tab in `games` or `hosts` by `dir` (−1 or +1). */
function stepTab(state: ShellState, dir: 1 | -1): Step {
  if (state.level !== "games" && state.level !== "hosts") return same(state);
  const current = state.level === "games" ? playTabOf(state) : hostTabOf(state);
  const at = PLAY_TABS.findIndex((t) => t.id === current);
  const next = PLAY_TABS[((at < 0 ? 0 : at) + dir + PLAY_TABS.length) % PLAY_TABS.length]!.id;
  return selectTab(state, next);
}

/** Move the focus by `dir`, round the level's rows. */
function move(state: ShellState, dir: 1 | -1, data: ShellData): Step {
  const n = rowCount(state, data);
  if (n <= 1) return same(state);
  return { state: withFocus(state, (focusOf(state) + dir + n) % n), effects: [sound("move")] };
}

/** Step the row in focus of the game being set up to host (nothing on the port's line or on Host). */
function adjustHosted(state: ShellState, dir: 1 | -1, data: ShellData): Step {
  const row = hostRowsOf(state, data)[focusOf(state)];
  if (!state.host || !row) return same(state);
  const host = adjustHost(state.host, row.field, dir, data.choices, hostGameOf(state, data));
  return host === state.host ? same(state, sound("deny")) : { state: { ...state, host }, effects: [sound("adjust")] };
}

/** Host pressed (or Enter on the port's line): the app is asked to host what the draft says — which must name a port. */
function host(state: ShellState, data: ShellData): Step {
  const game = hostGameOf(state, data);
  if (!state.host || !game) return same(state);
  const made = hostSetup(state.host, data.name ?? "", game);
  // (What is wrong is said beside the rows — the rules, open there, close to say it —, and the focus goes to the line it is about.)
  if (made.error !== undefined) {
    const told: ShellState = { ...state, host: { ...state.host, setup: { ...state.host.setup, rulesOpen: false }, error: made.error } };
    return { state: withFocus(told, hostRowsOf(told, data).length), effects: [sound("deny")] };
  }
  return { state: { ...state, host: { ...state.host, error: "" } }, effects: [sound("start"), { type: "host", setup: made.setup, game, draft: state.host }] };
}

/** Step the setup row in focus back or on (or switch tabs on `games`/`hosts`). */
function adjust(state: ShellState, dir: 1 | -1, data: ShellData): Step {
  if (state.level === "games" || state.level === "hosts") return stepTab(state, dir);
  if (state.level === "host") return adjustHosted(state, dir, data);
  if (state.level !== "setup" || !state.setup) return same(state);
  const row = rowsOf(state, data)[focusOf(state)];
  // On Start there is nothing to step.
  if (!row) return same(state);
  const setup = adjustSetup(state.setup, row.field, dir, data.choices, gameOf(state, data), data.baseline);
  return setup === state.setup ? same(state, sound("deny")) : { state: { ...state, setup }, effects: [sound("adjust")] };
}

/** Connect: to `address` when one is given (a remembered row's), else to what is typed — which must be an address. */
function connect(state: ShellState, data: ShellData, address?: string): Step {
  const draft = draftOf(state);
  const typed = address ?? draft.address;
  const url = serverUrl(typed);
  if (!url) {
    const error = typed.trim() === "" ? "Type the server's address first." : `"${typed.trim()}" is not an address. Try a name or a number, and a port after a colon: 192.168.1.20:4500.`;
    return { state: { ...withFocus(state, JOIN_ROW.address), join: { ...draft, error } }, effects: [sound("deny")] };
  }
  // (What was connected to stands on the line: a failure brings the player back to it.)
  const next: ShellState = { ...state, join: { ...draft, address: address ? shownAddress(url) : draft.address, error: "" } };
  const password = draft.password ?? "";
  return { state: next, effects: [sound("start"), { type: "join", address: url, name: joinName(state, data), ...(password !== "" ? { password } : {}) }] };
}

function accept(state: ShellState, data: ShellData): Step {
  const row = focusOf(state);
  if (state.level === "main") {
    const entry = data.main[row];
    if (!entry) return same(state);
    if (entry.id === "play") {
      if (data.games.length === 0) return same(state, sound("deny"));
      const next: ShellState = { ...state, level: "games" };
      const effects: ShellEffect[] = [sound("confirm"), ...(playTabOf(next) === "custom" ? [{ type: "refreshAddons" } as const] : [])];
      return { state: next, effects };
    }
    if (entry.id === "tutorial") {
      if (!data.tutorial) return same(state, sound("deny"));
      return same(state, sound("start"), { type: "start", setup: defaultSetup(data.tutorial, data.baseline), game: data.tutorial });
    }
    if (entry.id === "join") return { state: { ...state, level: "join" }, effects: [sound("confirm")] };
    if (entry.id === "host") {
      if (hostsOf(data).length === 0) return same(state, sound("deny"));
      const next: ShellState = { ...state, level: "hosts" };
      const effects: ShellEffect[] = [sound("confirm"), ...(hostTabOf(next) === "custom" ? [{ type: "refreshAddons" } as const] : [])];
      return { state: next, effects };
    }
    return same(state, sound("confirm"), { type: entry.id });
  }
  if (state.level === "hosts") {
    const game = visibleHosts(state, data)[row];
    if (!game) return same(state);
    // The same game again: its draft as the player left it. Another: its own, with Host in focus (Enter again hosts).
    const kept = state.host?.setup.mode === game.id;
    const draft = kept ? state.host! : defaultHost(game, data.baseline);
    const next: ShellState = { ...state, level: "host", host: draft };
    return { state: kept ? next : withFocus(next, hostRows(draft, game, data.choices).length + 1), effects: [sound("confirm")] };
  }
  if (state.level === "host") {
    // A row: Enter steps it on, as its right arrow does. The port's line and Host: the game is hosted.
    return row < hostRowsOf(state, data).length ? adjustHosted(state, 1, data) : host(state, data);
  }
  if (state.level === "join") {
    // A remembered address or discovered LAN server connects at once; the lines and Connect, to what is typed.
    const recents = recentOf(data);
    if (row >= JOIN_ROW.recent && row < JOIN_ROW.recent + recents.length) return connect(state, data, recents[row - JOIN_ROW.recent]);
    const lanIdx = row - JOIN_ROW.recent - recents.length;
    const lan = lanIdx >= 0 ? lanOf(data)[lanIdx] : undefined;
    return connect(state, data, lan ? lanServerAddress(lan) : undefined);
  }
  if (state.level === "games") {
    const game = visibleGames(state, data)[row];
    if (!game) return same(state);
    // A game with nothing to set up starts at once.
    if (game.direct) return same(state, sound("start"), { type: "start", setup: defaultSetup(game, data.baseline), game });
    // The same game again: its setup as the player left it. Another: its own, with Start in focus (Enter again plays).
    const kept = state.setup?.mode === game.id;
    const setup = kept ? state.setup! : defaultSetup(game, data.baseline);
    const next: ShellState = { ...state, level: "setup", setup };
    const start = setupRows(setup, game, data.choices).length;
    return { state: kept ? next : withFocus(next, start), effects: [sound("confirm")] };
  }
  const game = gameOf(state, data);
  if (!state.setup || !game) return same(state);
  if (row >= rowsOf(state, data).length) return same(state, sound("start"), { type: "start", setup: state.setup, game });
  // A row: Enter steps it on, as its right arrow does.
  return adjust(state, 1, data);
}

function back(state: ShellState): Step {
  if (state.level === "main") return same(state);
  return { state: { ...state, level: state.level === "setup" ? "games" : state.level === "host" ? "hosts" : "main" }, effects: [sound("back")] };
}

/** Something was typed on a line: the draft holds it, and what was wrong before is no longer said. */
function typed(state: ShellState, field: "address" | "name" | "password" | "port", text: string): Step {
  if (field === "port") {
    if (state.level !== "host" || !state.host) return same(state);
    const host = typePort(state.host, text);
    return host === state.host ? same(state) : { state: { ...state, host }, effects: [] };
  }
  if (state.level !== "join") return same(state);
  const draft = draftOf(state);
  if ((draft[field] ?? "") === text && draft.error === "") return same(state);
  return { state: { ...state, join: { ...draft, [field]: text, error: "" } }, effects: [] };
}

/** Put the focus on `row` (the pointer's): nothing for a row that is not there, or the one in focus. */
function point(state: ShellState, row: number, data: ShellData): Step {
  if (!Number.isInteger(row) || row < 0 || row >= rowCount(state, data) || row === focusOf(state)) return same(state);
  return { state: withFocus(state, row), effects: [sound("move")] };
}

/** Update the Custom tab search filter (`games` or `hosts`), resetting to page 0 and row 0. */
function setCustomSearch(state: ShellState, text: string): Step {
  if (state.level === "games") {
    if (playTabOf(state) !== "custom") return same(state);
    if ((state.playQuery ?? "") === text && (state.playPage ?? 0) === 0) return same(state);
    return { state: { ...state, playQuery: text, playPage: 0, focus: { ...state.focus, games: 0 } }, effects: [] };
  }
  if (state.level === "hosts") {
    if (hostTabOf(state) !== "custom") return same(state);
    if ((state.hostQuery ?? "") === text && (state.hostPage ?? 0) === 0) return same(state);
    return { state: { ...state, hostQuery: text, hostPage: 0, focus: { ...state.focus, hosts: 0 } }, effects: [] };
  }
  return same(state);
}

/** Step the Custom tab page by `dir` (−1 / +1), clamping within `[0, pageCount - 1]`. */
function stepCustomPage(state: ShellState, dir: 1 | -1, data: ShellData): Step {
  if (state.level !== "games" && state.level !== "hosts") return same(state);
  const which = state.level;
  const tab = which === "games" ? playTabOf(state) : hostTabOf(state);
  if (tab !== "custom") return same(state);
  const info = customPageInfo(state, data, which);
  const nextPage = Math.max(0, Math.min(info.pageCount - 1, info.page + dir));
  if (nextPage === info.page) return same(state, sound("deny"));
  const next: ShellState =
    which === "games"
      ? { ...state, playPage: nextPage, focus: { ...state.focus, games: 0 } }
      : { ...state, hostPage: nextPage, focus: { ...state.focus, hosts: 0 } };
  return { state: next, effects: [sound("move")] };
}

/** The next state and what to carry out, for an action. */
export function reduce(state: ShellState, action: ShellAction, data: ShellData): Step {
  if (action.type === "tab") return selectTab(state, action.tab);
  if (action.type === "search") return setCustomSearch(state, action.text);
  if (action.type === "page") return stepCustomPage(state, action.dir, data);
  if (action.type === "openAddons") return same(state, sound("confirm"), { type: "openAddons" });
  if (action.type === "openEditor") return same(state, sound("confirm"), { type: "openEditor" });
  if (action.type === "newCustomGame") return same(state, sound("confirm"), { type: "newCustomGame" });
  if (action.type === "nav") {
    switch (action.action) {
      case "up":
        return move(state, -1, data);
      case "down":
        return move(state, 1, data);
      case "left":
        return adjust(state, -1, data);
      case "right":
        return adjust(state, 1, data);
      case "prev":
        return stepTab(state, -1);
      case "next":
        return stepTab(state, 1);
      case "accept":
        return accept(state, data);
      case "back":
        return back(state);
      default:
        return same(state);
    }
  }
  if (action.type === "type") return typed(state, action.field, action.text);
  if (action.row < 0 || action.row >= rowCount(state, data)) return same(state);
  // The pointer's row takes the focus without a tick of its own, then the click acts on it.
  const at = withFocus(state, action.row);
  if (action.type === "point") return point(state, action.row, data);
  // (A click on a line to type on is the caret's: it takes the focus, and connects nothing.)
  if (action.type === "press" && state.level === "join" && action.row < JOIN_ROW.connect) return point(state, action.row, data);
  if (action.type === "press" && state.level === "host" && action.row === hostRowsOf(state, data).length) return point(state, action.row, data);
  return action.type === "press" ? accept(at, data) : adjust(at, action.dir, data);
}
