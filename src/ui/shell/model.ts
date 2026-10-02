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
 *     └────back───────┴─────back───────┘
 *
 * What it lists is data handed in (`ShellData`): the main entries, the games
 * from the mode registry (games.ts), a setup's rows from the maps, the
 * difficulties and the weathers (setup.ts).
 */
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";
import { menuGames, type GameEntry } from "./games";
import { adjustSetup, baselineOf, defaultSetup, setupChoices, setupRows, type MatchSetup, type SetupBaseline, type SetupChoices, type SetupRow } from "./setup";

export type Level = "main" | "games" | "setup";
export const LEVELS: readonly Level[] = ["main", "games", "setup"];

/** What an entry of the main list does. */
export type MainAction = "play" | "settings" | "quit";

export interface MainEntry {
  readonly id: MainAction;
  readonly label: string;
  /** One line under the list while it has the focus. */
  readonly blurb: string;
  /** Only inside the desktop app (a browser's page cannot close itself). */
  readonly desktopOnly?: boolean;
}

/** The main list. Later entries come as they exist (shell.md: "Join a server", "Replays"). */
export const MAIN_ENTRIES: readonly MainEntry[] = [
  { id: "play", label: "Play", blurb: "Pick a game, set the ground and go." },
  { id: "settings", label: "Settings", blurb: "Sound, sight, the camera and your kit." },
  { id: "quit", label: "Quit", blurb: "Close Scrim.", desktopOnly: true },
];

/** The main list on this page: Quit only inside the desktop app. */
export const mainEntries = (desktop: boolean): MainEntry[] => MAIN_ENTRIES.filter((e) => desktop || !e.desktopOnly);

/** What the menu lists. */
export interface ShellData {
  readonly main: readonly MainEntry[];
  readonly games: readonly GameEntry[];
  readonly choices: SetupChoices;
  /** What a match opens with by itself: where a setup starts. */
  readonly baseline: SetupBaseline;
}

/** The game's own data: the registries', for a page inside the desktop app or not. */
export const shellData = (desktop: boolean, baseline: SetupBaseline = baselineOf()): ShellData => ({
  main: mainEntries(desktop),
  games: menuGames(),
  choices: setupChoices(),
  baseline,
});

export interface ShellState {
  readonly level: Level;
  /** The row in focus at each level: kept, so coming back finds it where it was. */
  readonly focus: Readonly<Record<Level, number>>;
  /** The match being set up (its `mode` is the game picked); null before a game is picked. */
  readonly setup: MatchSetup | null;
}

export const initialState = (): ShellState => ({ level: "main", focus: { main: 0, games: 0, setup: 0 }, setup: null });

export type ShellAction =
  /** A device's action (ui/kit/nav.ts). */
  | { readonly type: "nav"; readonly action: NavAction }
  /** The pointer moved over row `row`. */
  | { readonly type: "point"; readonly row: number }
  /** A click on row `row`. */
  | { readonly type: "press"; readonly row: number }
  /** A click on a setup row's step back (−1) or on (1). */
  | { readonly type: "step"; readonly row: number; readonly dir: 1 | -1 };

export type ShellEffect =
  | { readonly type: "sound"; readonly sound: UiSound }
  /** Open the settings page. */
  | { readonly type: "settings" }
  /** Close the app. */
  | { readonly type: "quit" }
  /** Start the match `setup` describes, of game `game`. */
  | { readonly type: "start"; readonly setup: MatchSetup; readonly game: GameEntry };

export interface Step {
  readonly state: ShellState;
  readonly effects: readonly ShellEffect[];
}

/** The game being set up (the setup's mode), or undefined. */
export const gameOf = (state: ShellState, data: ShellData): GameEntry | undefined => (state.setup ? data.games.find((g) => g.id === state.setup!.mode) : undefined);

/** The setup's rows as printed (empty before a game is picked). */
export function rowsOf(state: ShellState, data: ShellData): SetupRow[] {
  const game = gameOf(state, data);
  return state.setup && game ? setupRows(state.setup, game, data.choices) : [];
}

/** Rows that can take the focus at the state's level: the entries, the games, or the setup's rows and Start after them. */
export function rowCount(state: ShellState, data: ShellData): number {
  if (state.level === "main") return data.main.length;
  if (state.level === "games") return data.games.length;
  return rowsOf(state, data).length + 1;
}

/** The row in focus at the state's level. */
export const focusOf = (state: ShellState): number => state.focus[state.level];

/** Where the player is, as print: the level's number, its title, and the levels behind it (the last: where Back goes). */
export function sectionOf(state: ShellState, data: ShellData): { readonly mark: string; readonly title: string; readonly trail: readonly string[] } {
  if (state.level === "main") return { mark: "00", title: "Main", trail: [] };
  if (state.level === "games") return { mark: "01", title: "Play", trail: ["Main"] };
  return { mark: "02", title: gameOf(state, data)?.title ?? "Setup", trail: ["Main", "Play"] };
}

/** The one line under the list for what is in focus: an entry's or a game's blurb (none in a setup). */
export function blurbOf(state: ShellState, data: ShellData): string {
  if (state.level === "main") return data.main[focusOf(state)]?.blurb ?? "";
  if (state.level === "games") return data.games[focusOf(state)]?.blurb ?? "";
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

/** Step the setup row in focus back or on. */
function adjust(state: ShellState, dir: 1 | -1, data: ShellData): Step {
  if (state.level !== "setup" || !state.setup) return same(state);
  const row = rowsOf(state, data)[focusOf(state)];
  // On Start there is nothing to step.
  if (!row) return same(state);
  const setup = adjustSetup(state.setup, row.field, dir, data.choices);
  return setup === state.setup ? same(state, sound("deny")) : { state: { ...state, setup }, effects: [sound("adjust")] };
}

function accept(state: ShellState, data: ShellData): Step {
  const row = focusOf(state);
  if (state.level === "main") {
    const entry = data.main[row];
    if (!entry) return same(state);
    if (entry.id === "play") return data.games.length > 0 ? { state: { ...state, level: "games" }, effects: [sound("confirm")] } : same(state, sound("deny"));
    return same(state, sound("confirm"), { type: entry.id });
  }
  if (state.level === "games") {
    const game = data.games[row];
    if (!game) return same(state);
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
  return { state: { ...state, level: state.level === "setup" ? "games" : "main" }, effects: [sound("back")] };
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
  if (action.row < 0 || action.row >= rowCount(state, data)) return same(state);
  // The pointer's row takes the focus without a tick of its own, then the click acts on it.
  const at = withFocus(state, action.row);
  if (action.type === "point") return point(state, action.row, data);
  return action.type === "press" ? accept(at, data) : adjust(at, action.dir, data);
}
