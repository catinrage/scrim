/**
 * The way on from a match's end (docs/plan/milestones/shell.md SH.6: the
 * results screen): what the page's session offers under the result — play
 * again, watch the replay, the main menu; on a server elsewhere that records
 * its matches, download its replay — which of them has the focus, and what
 * each input does. Under a replay's own end: watch it again, a match like the
 * one it came from, the main menu (`resultOptions`). Pure and immutable, as
 * the kit's screens' models are; the result
 * itself is the mode's own (client/looks/mode-huds.ts `ModeBanner`), printed
 * by ui/mode-hud.ts in the kit's print.
 */
import type { NavAction } from "./kit/nav";
import type { UiSound } from "./kit/sounds";

/**
 * `again`: the match again (a replay: from its first tick); `watch`: the match that ended, as a replay; `play`: from a
 * replay, a match like the one it came from; `download`: a server's replay of the match, into the player's Replays.
 */
export type ResultChoice = "again" | "leave" | "watch" | "play" | "download";

export interface ResultOption {
  readonly id: ResultChoice;
  readonly label: string;
}

/** What a match's end offers where the page has a main menu. */
export const RESULT_OPTIONS: readonly ResultOption[] = [
  { id: "again", label: "Play again" },
  { id: "leave", label: "Main menu" },
];

/** … and on a server elsewhere: the next match is the server's to begin, so the way out alone. */
export const REMOTE_RESULT_OPTIONS: readonly ResultOption[] = RESULT_OPTIONS.filter((o) => o.id === "leave");

/** Where a match's end is shown. */
export interface ResultsEnv {
  /** The match is a server's elsewhere. */
  readonly remote: boolean;
  /** The match that ended can be watched again: its tape is this page's (client/session/replays.ts `can`). */
  readonly canWatch: boolean;
  /** What ended is a replay being watched — and (`canPlayAgain`) it came from a match this page played. */
  readonly watching: boolean;
  readonly canPlayAgain: boolean;
  /** The server elsewhere records it: its replay may be fetched — and how that stands, in words (null: not asked). */
  readonly canDownload: boolean;
  readonly downloaded: string | null;
}

/** What a match's end offers here, in order: the first is what Enter does. */
export function resultOptions(env: ResultsEnv): readonly ResultOption[] {
  const leave = RESULT_OPTIONS.filter((o) => o.id === "leave");
  if (env.remote) return env.canDownload ? [{ id: "download", label: env.downloaded ?? "Download the replay" }, ...leave] : REMOTE_RESULT_OPTIONS;
  if (env.watching) return [{ id: "again", label: "Watch again" }, ...(env.canPlayAgain ? [{ id: "play", label: "Play again" } as const] : []), ...leave];
  return [...RESULT_OPTIONS.filter((o) => o.id === "again"), ...(env.canWatch ? [{ id: "watch", label: "Watch the replay" } as const] : []), ...leave];
}

/** Are two offers the same (their choices and their words, in order)? */
export const sameOptions = (a: readonly ResultOption[], b: readonly ResultOption[]): boolean => a.length === b.length && a.every((o, i) => o.id === b[i]!.id && o.label === b[i]!.label);

export interface ResultsState {
  /** The option in focus. */
  readonly focus: number;
}

export const initialResults = (): ResultsState => ({ focus: 0 });

export type ResultsAction = { readonly type: "nav"; readonly action: NavAction } | { readonly type: "point"; readonly option: number } | { readonly type: "press"; readonly option: number };

export type ResultsEffect = { readonly type: "sound"; readonly sound: UiSound } | { readonly type: "choose"; readonly option: ResultChoice };

export interface ResultsStep {
  readonly state: ResultsState;
  readonly effects: readonly ResultsEffect[];
}

const same = (state: ResultsState, ...effects: ResultsEffect[]): ResultsStep => ({ state, effects });

/** The next state and what to carry out, for an action: the options stand in a row, so left and right (and up and down) move between them. */
export function reduceResults(state: ResultsState, action: ResultsAction, options: readonly ResultOption[] = RESULT_OPTIONS): ResultsStep {
  const n = options.length;
  if (n === 0) return same(state);
  const choose = (at: number): ResultsStep => {
    const option = options[at];
    // (Whatever starts a world sounds like one starting; the way out and a download, like a level back.)
    return option ? { state: { focus: at }, effects: [{ type: "sound", sound: option.id === "leave" || option.id === "download" ? "confirm" : "start" }, { type: "choose", option: option.id }] } : same(state);
  };
  if (action.type === "press") return choose(action.option);
  if (action.type === "point") return action.option === state.focus || !options[action.option] ? same(state) : { state: { focus: action.option }, effects: [{ type: "sound", sound: "move" }] };
  switch (action.action) {
    case "left":
    case "up":
    case "right":
    case "down": {
      const dir = action.action === "left" || action.action === "up" ? -1 : 1;
      const to = Math.min(n - 1, Math.max(0, state.focus + dir));
      return to === state.focus ? same(state, { type: "sound", sound: "deny" }) : { state: { focus: to }, effects: [{ type: "sound", sound: "move" }] };
    }
    case "accept":
      return choose(state.focus);
    default:
      // (Back leaves the results where they are: they go when play does.)
      return same(state);
  }
}
