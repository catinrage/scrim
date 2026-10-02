/**
 * The pause menu's model (docs/plan/milestones/shell.md SH.6): its entries —
 * Resume, Settings, Restart, Main menu, Quit — which of them has the focus,
 * and what each input does. Pure and immutable, as the main menu's is
 * (ui/shell/model.ts): `reducePause(state, action, entries)` answers the next
 * state and the effects to carry out — a sound, or the entry chosen. What an
 * entry does is the page's session's (client/session): the screen that shows
 * the menu carries it out (ui/game-ui.ts).
 */
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";

export type PauseEntryId = "resume" | "settings" | "restart" | "leave" | "quit";

export interface PauseEntry {
  readonly id: PauseEntryId;
  readonly label: string;
  /** One line under the list while it has the focus. */
  readonly blurb: string;
}

const ENTRIES: readonly PauseEntry[] = [
  { id: "resume", label: "Resume", blurb: "Back to the match." },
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
}

/** The menu's entries here: Restart where the match is the page's own, Main menu where the page has one, Quit where it can close the app. */
export const pauseEntries = (env: PauseEnv): PauseEntry[] => ENTRIES.filter((e) => (e.id !== "leave" || env.menu) && (e.id !== "quit" || env.quit) && (e.id !== "restart" || env.restart !== false));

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

export type PauseEffect = { readonly type: "sound"; readonly sound: UiSound } | { readonly type: "choose"; readonly entry: PauseEntryId };

export interface PauseStep {
  readonly state: PauseState;
  readonly effects: readonly PauseEffect[];
}

const same = (state: PauseState, ...effects: PauseEffect[]): PauseStep => ({ state, effects });

/** The entry chosen: Resume goes back (its sound says so), the others go on. */
const choose = (state: PauseState, entry: PauseEntry): PauseStep => same(state, { type: "sound", sound: entry.id === "resume" ? "back" : "confirm" }, { type: "choose", entry: entry.id });

/** The next state and what to carry out, for an action. */
export function reducePause(state: PauseState, action: PauseAction, entries: readonly PauseEntry[]): PauseStep {
  const n = entries.length;
  if (n === 0) return same(state);
  if (action.type !== "nav") {
    const entry = entries[action.row];
    if (!entry) return same(state);
    if (action.type === "press") return choose({ focus: action.row }, entry);
    return action.row === state.focus ? same(state) : { state: { focus: action.row }, effects: [{ type: "sound", sound: "move" }] };
  }
  switch (action.action) {
    case "up":
    case "down":
      if (n <= 1) return same(state);
      return { state: { focus: (state.focus + (action.action === "up" ? -1 : 1) + n) % n }, effects: [{ type: "sound", sound: "move" }] };
    case "accept":
      return choose(state, entries[Math.min(n - 1, Math.max(0, state.focus))]!);
    case "back": {
      // Escape, B: back to the match, whatever is in focus.
      const resume = entries.find((e) => e.id === "resume");
      return resume ? choose(state, resume) : same(state);
    }
    default:
      return same(state);
  }
}
