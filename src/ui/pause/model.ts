/**
 * The pause menu's model (docs/plan/milestones/shell.md SH.6): its entries —
 * Resume, Team, Settings, Restart, Main menu, Quit — which of them has the focus,
 * and what each input does. Pure and immutable, as the main menu's is
 * (ui/shell/model.ts): `reducePause(state, action, entries)` answers the next
 * state and the effects to carry out — a sound, or the entry chosen. What an
 * entry does is the page's session's (client/session): the screen that shows
 * the menu carries it out (ui/game-ui.ts).
 *
 * In a game the page hosts, the addresses to give stand beside the list
 * (ui/pause/hosting.ts) and take the focus after its entries (`extras`): the
 * one in focus is copied, as a click on it does.
 */
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";

export type PauseEntryId = "resume" | "settings" | "restart" | "leave" | "quit" | "team";

export interface PauseEntry {
  readonly id: PauseEntryId;
  readonly label: string;
  /** One line under the list while it has the focus. */
  readonly blurb: string;
}

const ENTRIES: readonly PauseEntry[] = [
  { id: "resume", label: "Resume", blurb: "Back to the match." },
  // (CS's team menu: ui/team-menu.ts.)
  { id: "team", label: "Team", blurb: "Play for another side, or spectate: watch the whole match." },
  { id: "settings", label: "Settings", blurb: "Video, sound, the controls and your kit." },
  { id: "restart", label: "Restart", blurb: "The match again, from its first second." },
  { id: "leave", label: "Main menu", blurb: "Leave the match." },
  { id: "quit", label: "Quit", blurb: "Close Scrim." },
];

/** Where the pause menu is shown. */
export interface PauseEnv {
  /** The page has a main menu to go back to (its session's). */
  readonly menu: boolean;
  /** Inside the desktop app, its bridge there: the page can close its window. */
  readonly quit: boolean;
  /** The match is the page's own to start again (absent: it is); false: it is a server's elsewhere. */
  readonly restart?: boolean;
  // appended (the team menu: ui/team-menu.ts)
  /** The player may ask the match's server to put it elsewhere — another side, or watching (absent: it may not: a replay). */
  readonly team?: boolean;
  // appended (M9: hosted / live multiplayer pause menu polish)
  /** The match runs live on a server (hosted or remote) and does not freeze while the menu is open. */
  readonly live?: boolean;
}

/** The menu's entries here: Team where the player may change sides, Restart where the match is the page's own (or host/operator), Main menu where the page has one, Quit where it can close the app. */
export const pauseEntries = (env: PauseEnv): PauseEntry[] =>
  ENTRIES.filter((e) => (e.id !== "leave" || env.menu) && (e.id !== "quit" || env.quit) && (e.id !== "restart" || env.restart !== false) && (e.id !== "team" || env.team === true)).map((e) =>
    e.id === "restart" && env.live === true ? { id: "restart", label: "Restart match", blurb: "Restart the live match for everyone on the server." } : e,
  );

export interface PauseState {
  /** The entry in focus. */
  readonly focus: number;
}

export const initialPause = (): PauseState => ({ focus: 0 });

export type PauseAction =
  | { readonly type: "nav"; readonly action: NavAction }
  /** The pointer moved over entry `row`. */
  | { readonly type: "point"; readonly row: number }
  /** A click on entry `row`. */
  | { readonly type: "press"; readonly row: number };

export type PauseEffect =
  | { readonly type: "sound"; readonly sound: UiSound }
  | { readonly type: "choose"; readonly entry: PauseEntryId }
  /** Copy the address at `index` (of those beside the list: a game the page hosts). */
  | { readonly type: "copy"; readonly index: number };

export interface PauseStep {
  readonly state: PauseState;
  readonly effects: readonly PauseEffect[];
}

const same = (state: PauseState, ...effects: PauseEffect[]): PauseStep => ({ state, effects });

/** The entry chosen: Resume goes back (its sound says so), the others go on. */
const choose = (state: PauseState, entry: PauseEntry): PauseStep => same(state, { type: "sound", sound: entry.id === "resume" ? "back" : "confirm" }, { type: "choose", entry: entry.id });

/** The address at `index` beside the list is copied. */
const copy = (state: PauseState, index: number): PauseStep => same(state, { type: "sound", sound: "confirm" }, { type: "copy", index });

/**
 * The next state and what to carry out, for an action. `extras`: rows that take the focus after the entries — the
 * addresses of a game the page hosts — whose accept copies.
 */
export function reducePause(state: PauseState, action: PauseAction, entries: readonly PauseEntry[], extras = 0): PauseStep {
  const n = entries.length + extras;
  if (entries.length === 0) return same(state);
  if (action.type !== "nav") {
    if (!Number.isInteger(action.row) || action.row < 0 || action.row >= n) return same(state);
    const entry = entries[action.row];
    if (action.type === "press") return entry ? choose({ focus: action.row }, entry) : copy({ focus: action.row }, action.row - entries.length);
    return action.row === state.focus ? same(state) : { state: { focus: action.row }, effects: [{ type: "sound", sound: "move" }] };
  }
  switch (action.action) {
    case "up":
    case "down":
      if (n <= 1) return same(state);
      return { state: { focus: (state.focus + (action.action === "up" ? -1 : 1) + n) % n }, effects: [{ type: "sound", sound: "move" }] };
    case "accept": {
      const focus = Math.min(n - 1, Math.max(0, state.focus));
      const entry = entries[focus];
      return entry ? choose(state, entry) : copy(state, focus - entries.length);
    }
    case "back": {
      // Escape, B: back to the match, whatever is in focus.
      const resume = entries.find((e) => e.id === "resume");
      return resume ? choose(state, resume) : same(state);
    }
    default:
      return same(state);
  }
}
