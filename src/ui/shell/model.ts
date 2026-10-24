/**
 * The main menu's model (shell.md SH.2): where the player is — the main
 * list, the games, a game's setup — which row has the focus at each level,
 * and the match being set up; and what each input does to it. Pure and
 * immutable: `reduce(state, action, data)` returns the next state and the
 * effects to carry out (a sound, the settings page, quitting, starting the
 * match). No DOM: the view prints a state (view.ts), the shell carries the
 * effects out (shell.ts).
 *
 *   main ──Play──► games ──a game──► setup ──Start──► (the match's address)
 *     ▲               │                │
 *     ├────back───────┴─────back───────┘
 *     ├──Join a server──► join ──Connect──► (a server's match)
 *     ├──Replays──► (the Replays page, over the menu: ui/replays)
 *     └──Host a game──► hosts ──a game──► host ──Host──► (a game of this machine's, joined as its host)
 *
 * What it lists is data handed in (`ShellData`): the main entries, the games
 * from the mode registry (games.ts), a setup's rows from the maps, the
 * difficulties and the weathers (setup.ts), and for Join a server the last
 * few addresses the page connected to and the name the player goes by
 * (client/join/recent.ts).
 *
 * **Join a server** (docs/plan M8a): two lines to type on — the server's
 * address, the player's name —, Connect, and under it the addresses
 * remembered, each a row that connects at once. What is typed is checked
 * before anything is asked of the session: an address that is none is said
 * under the lines, and nothing starts.
 *
 * **Host a game** (docs/plan D2, M9; host.ts has its draft and its rows):
 * only where the page can host — inside the desktop app —, the games that
 * can be played over a link, then Play's own setup with the most players
 * and the port, a line to type on.
 */
import { serverUrl, shownAddress } from "../../net/address";
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";
import type { HostSetup } from "../../client/desktop-api";
import { DEMO } from "../../core/demo-gate";
import { menuGames, type GameEntry } from "./games";
import { adjustHost, defaultHost, hostGames, hostRows, hostSetup, typePort, type HostDraft, type HostRow } from "./host";
import { adjustSetup, baselineOf, defaultSetup, setupChoices, setupRows, type MatchSetup, type SetupBaseline, type SetupChoices, type SetupRow } from "./setup";

export type Level = "main" | "games" | "setup" | "join" | "hosts" | "host";
export const LEVELS: readonly Level[] = ["main", "games", "setup", "join", "hosts", "host"];

/** What an entry of the main list does. */
export type MainAction = "play" | "join" | "host" | "replays" | "settings" | "quit";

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
  // appended (the itch.io demo: core/demo-gate.ts)
  /** Not in the demo, which is played alone against bots. */
  readonly fullOnly?: boolean;
}

/** The main list. Later entries come as they exist (shell.md: "Replays"). */
export const MAIN_ENTRIES: readonly MainEntry[] = [
  { id: "play", label: "Play", blurb: "Pick a game, set the ground and go." },
  { id: "join", label: "Join a server", blurb: "Play on a server, by its address.", fullOnly: true },
  { id: "host", label: "Host a game", blurb: "Start a game on this PC and give friends your address.", hostOnly: true, fullOnly: true },
  { id: "replays", label: "Replays", blurb: "Watch a match again: every one you play is kept.", replaysOnly: true, fullOnly: true },
  { id: "settings", label: "Settings", blurb: "Sound, sight, the camera and your kit." },
  { id: "quit", label: "Quit", blurb: "Close Scrim.", desktopOnly: true },
];

/** The main list on this page: Quit only inside the desktop app, Host a game only where the page can host one, Replays only where it keeps them; in the demo, none of the three nor Join. */
export const mainEntries = (desktop: boolean, host = false, replays = false, demo = DEMO): MainEntry[] =>
  MAIN_ENTRIES.filter((e) => (desktop || !e.desktopOnly) && (host || !e.hostOnly) && (replays || !e.replaysOnly) && (!demo || !e.fullOnly));

/** What the menu lists. */
export interface ShellData {
  readonly main: readonly MainEntry[];
  readonly games: readonly GameEntry[];
  readonly choices: SetupChoices;
  /** What a match opens with by itself: where a setup starts. */
  readonly baseline: SetupBaseline;
  /** The servers last connected to (socket addresses: net/address.ts), newest first; absent: none. */
  readonly recent?: readonly string[];
  /** The name the player goes by on a server; absent: none kept yet. */
  readonly name?: string;
  /** The games that can be hosted (those of `games` whose mode can be played over a link); absent or empty: this page hosts none. */
  readonly hosts?: readonly GameEntry[];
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
 * servers; `host`: the page can host a game (the desktop app starts the server for it); `replays`: it keeps the
 * player's replays.
 */
export function shellData(desktop: boolean, baseline: SetupBaseline = baselineOf(), join?: JoinMemory, host = false, replays = false, scripts: readonly string[] = []): ShellData {
  const games = menuGames();
  const hosts = host ? hostGames(games) : [];
  const data: ShellData = {
    main: mainEntries(desktop, hosts.length > 0, replays),
    games,
    // (The scripts there are to play with: the desktop app's addons/ — client/addons.ts; none, no Scripts row.)
    choices: scripts.length > 0 ? { ...setupChoices(), scripts: [...scripts] } : setupChoices(),
    baseline,
    ...(join ? { recent: join.recent } : {}),
    ...(hosts.length > 0 ? { hosts } : {}),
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
}

export const initialState = (): ShellState => ({ level: "main", focus: { main: 0, games: 0, setup: 0, join: 0, hosts: 0, host: 0 }, setup: null });

const NO_DRAFT: JoinDraft = { address: "", name: null, error: "" };
/** What is typed under Join a server (nothing, before anything was). */
export const draftOf = (state: ShellState): JoinDraft => state.join ?? NO_DRAFT;
/** The name the player joins under: what is typed, else the one the page remembers. */
export const joinName = (state: ShellState, data: ShellData): string => draftOf(state).name ?? data.name ?? "";
/** The addresses remembered, as they are shown and connected to. */
export const recentOf = (data: ShellData): readonly string[] => data.recent ?? [];
/** The games that can be hosted on this page (none: it hosts none). */
export const hostsOf = (data: ShellData): readonly GameEntry[] => data.hosts ?? [];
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

/** Rows that can take the focus at the state's level: the entries, the games, or the setup's rows and Start after them. */
export function rowCount(state: ShellState, data: ShellData): number {
  if (state.level === "main") return data.main.length;
  if (state.level === "games") return data.games.length;
  if (state.level === "join") return JOIN_ROW.recent + recentOf(data).length;
  if (state.level === "hosts") return hostsOf(data).length;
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
  if (state.level === "games") return data.games[focusOf(state)]?.blurb ?? "";
  if (state.level === "join") return draftOf(state).error || JOIN_HINT;
  if (state.level === "hosts") return hostsOf(data)[focusOf(state)]?.blurb ?? "";
  return "";
}

const sound = (s: UiSound): ShellEffect => ({ type: "sound", sound: s });
const same = (state: ShellState, ...effects: ShellEffect[]): Step => ({ state, effects });
const withFocus = (state: ShellState, row: number): ShellState => ({ ...state, focus: { ...state.focus, [state.level]: row } });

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

/** Step the setup row in focus back or on. */
function adjust(state: ShellState, dir: 1 | -1, data: ShellData): Step {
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
    if (entry.id === "play") return data.games.length > 0 ? { state: { ...state, level: "games" }, effects: [sound("confirm")] } : same(state, sound("deny"));
    if (entry.id === "join") return { state: { ...state, level: "join" }, effects: [sound("confirm")] };
    if (entry.id === "host") return hostsOf(data).length > 0 ? { state: { ...state, level: "hosts" }, effects: [sound("confirm")] } : same(state, sound("deny"));
    return same(state, sound("confirm"), { type: entry.id });
  }
  if (state.level === "hosts") {
    const game = hostsOf(data)[row];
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
    // A remembered address connects at once; the lines and Connect, to what is typed.
    const recent = recentOf(data)[row - JOIN_ROW.recent];
    return connect(state, data, recent);
  }
  if (state.level === "games") {
    const game = data.games[row];
    if (!game) return same(state);
    // A game with nothing to set up (the Tutorial) starts at once.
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

/** The next state and what to carry out, for an action. */
export function reduce(state: ShellState, action: ShellAction, data: ShellData): Step {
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
      case "accept":
        return accept(state, data);
      case "back":
        return back(state);
      default:
        // (The tabs' and the values' own actions: nothing here has either.)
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
