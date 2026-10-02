/**
 * The way on from a match's end (docs/plan/milestones/shell.md SH.6: the
 * results screen): what the page's session offers under the result — play
 * again, the main menu — which of them has the focus, and what each input
 * does. Pure and immutable, as the kit's screens' models are; the result
 * itself is the mode's own (client/looks/mode-huds.ts `ModeBanner`), printed
 * by ui/mode-hud.ts in the kit's print.
 */
import type { NavAction } from "./kit/nav";
import type { UiSound } from "./kit/sounds";

export type ResultChoice = "again" | "leave";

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
    return option ? { state: { focus: at }, effects: [{ type: "sound", sound: option.id === "again" ? "start" : "confirm" }, { type: "choose", option: option.id }] } : same(state);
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
