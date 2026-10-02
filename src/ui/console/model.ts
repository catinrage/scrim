/**
 * The console's model (docs/plan/milestones/shell.md SH.5): whether it is up,
 * the line being typed and its caret, what the caret's word could be
 * (client/console/complete.ts), and the walk through those candidates that
 * Tab begins. Pure and immutable, as the kit's screens' models are:
 * `reduce(state, action, deps)` answers the next state and what to carry out
 * — a line to run, a sound. No DOM: the view prints a state (view.ts), the
 * glue hears the devices and carries the effects out (console.ts).
 *
 * **Tab** completes: the one candidate, whole; with several, first what they
 * all share — then it walks them, one a press (Shift: back), each written
 * into the line in turn while the list shows where the walk is. Typing ends
 * the walk with the line as it stands. **The arrows** walk the history.
 * **→ at the line's end** takes the ghost: the rest of the best candidate.
 */
import { ghostOf, putWord, sharedStart, type Candidate, type Completion } from "../../client/console";
import type { UiSound } from "../kit/sounds";

/** A walk through the candidates: the completion it began from, the line as it was typed, and the candidate written into it now. */
export interface Cycle {
  readonly from: Completion;
  readonly line: string;
  readonly at: number;
}

export interface ConsoleState {
  readonly open: boolean;
  /** The line being typed, and where its caret stands. */
  readonly text: string;
  readonly caret: number;
  /** What the caret's word could be, as of the last edit. */
  readonly completion: Completion;
  /** The walk Tab began; null: none. */
  readonly cycle: Cycle | null;
}

/** Nothing to complete. */
export const NO_COMPLETION: Completion = { start: 0, end: 0, index: 0, typed: "", candidates: [], leading: 0, usage: "", help: "" };

export const initialConsole = (): ConsoleState => ({ open: false, text: "", caret: 0, completion: NO_COMPLETION, cycle: null });

export type ConsoleAction =
  | { readonly type: "open" }
  | { readonly type: "close" }
  /** The input changed, or its caret moved: the line as it stands. */
  | { readonly type: "edit"; readonly text: string; readonly caret: number }
  /** Tab (1) or Shift+Tab (−1). */
  | { readonly type: "tab"; readonly dir: 1 | -1 }
  /** → at the line's end: take the ghost. */
  | { readonly type: "ghost" }
  /** A click on candidate `index` of the list. */
  | { readonly type: "pick"; readonly index: number }
  /** ↑ (−1: an older line) or ↓ (1: a newer one). */
  | { readonly type: "history"; readonly dir: 1 | -1 }
  /** Enter. */
  | { readonly type: "submit" }
  /** What could be completed may have changed (another match runs): look again. */
  | { readonly type: "refresh" };

export type ConsoleEffect = { readonly type: "sound"; readonly sound: UiSound } | { readonly type: "run"; readonly line: string };

export interface ConsoleStep {
  readonly state: ConsoleState;
  readonly effects: readonly ConsoleEffect[];
}

/** What the model asks of the console's core (client/console/core.ts). */
export interface ModelDeps {
  /** What the word at the caret could be; `all`: every name too, though nothing is typed. */
  complete(line: string, caret: number, all?: boolean): Completion;
  /** A step through the history from the line shown: the line to show, or null. */
  history(dir: 1 | -1, shown: string): string | null;
}

const same = (state: ConsoleState, ...effects: ConsoleEffect[]): ConsoleStep => ({ state, effects });
const sound = (s: UiSound): ConsoleEffect => ({ type: "sound", sound: s });

/** The line with `text` typed and the caret at `caret`: what could stand at the caret, no walk. */
const typed = (state: ConsoleState, text: string, caret: number, deps: ModelDeps): ConsoleState => ({ ...state, text, caret, completion: deps.complete(text, caret), cycle: null });

/** The candidates the list shows: the walk's while one is under way, else the completion's. */
export const candidatesOf = (state: ConsoleState): readonly Candidate[] => (state.cycle ?? { from: state.completion }).from.candidates;

/** The candidate the walk stands on (−1: no walk). */
export const cycleAt = (state: ConsoleState): number => state.cycle?.at ?? -1;

/** Is the list up: more than one thing could stand at the caret. */
export const listShown = (state: ConsoleState): boolean => state.open && candidatesOf(state).length > 1;

/** The ghost: the rest of the best candidate, shown after the caret while it stands at the line's end (never during a walk). */
export function ghostText(state: ConsoleState): string {
  if (state.cycle || state.caret !== state.text.length) return "";
  return ghostOf(state.completion);
}

/**
 * The line under the input: what the line is about. While a walk stands on a name, that name — a command with its
 * arguments, a variable with what it is now — and its help; on an argument, the command's own usage and what the
 * candidate is. Else what the line's first word names.
 */
export function aboutOf(state: ConsoleState): { readonly usage: string; readonly help: string } {
  const from = state.cycle?.from;
  const walked = from?.candidates[state.cycle!.at];
  if (!from || !walked) return { usage: state.completion.usage, help: state.completion.help };
  const said = [walked.hint, walked.help].filter((t) => t !== "");
  if (from.index === 0) return { usage: [walked.value, walked.hint].filter((t) => t !== "").join("  "), help: walked.help };
  return { usage: from.usage, help: said.length > 0 ? said.join("  ·  ") : from.help };
}

/** Write candidate `at` of the walk into the line it began from. */
function walkTo(state: ConsoleState, cycle: Cycle, at: number): ConsoleState {
  const n = cycle.from.candidates.length;
  const index = ((at % n) + n) % n;
  const put = putWord(cycle.line, cycle.from, cycle.from.candidates[index]!.value, false);
  return { ...state, text: put.line, caret: put.caret, cycle: { ...cycle, at: index } };
}

function tab(state: ConsoleState, dir: 1 | -1, deps: ModelDeps): ConsoleStep {
  if (state.cycle) return { state: walkTo(state, state.cycle, state.cycle.at + dir), effects: [sound("move")] };
  // Nothing typed and nothing offered: Tab asks for every name.
  const c = state.completion.candidates.length === 0 && state.text.trim() === "" ? deps.complete(state.text, state.caret, true) : state.completion;
  const n = c.candidates.length;
  if (n === 0) return same(state, sound("deny"));
  if (n === 1) {
    const put = putWord(state.text, c, c.candidates[0]!.value, true);
    return { state: typed(state, put.line, put.caret, deps), effects: [sound("adjust")] };
  }
  // What they all share, when that is more than is typed; then the walk.
  const shared = sharedStart(c);
  if (shared.length > c.typed.length) {
    const put = putWord(state.text, c, shared, false, true);
    return { state: typed(state, put.line, put.caret, deps), effects: [sound("adjust")] };
  }
  return { state: walkTo({ ...state, completion: c }, { from: c, line: state.text, at: 0 }, dir === 1 ? 0 : n - 1), effects: [sound("move")] };
}

/** The next state and what to carry out, for an action. */
export function reduce(state: ConsoleState, action: ConsoleAction, deps: ModelDeps): ConsoleStep {
  switch (action.type) {
    case "open":
      return state.open ? same(state) : { state: { ...typed(state, state.text, state.text.length, deps), open: true }, effects: [sound("confirm")] };
    case "close":
      return state.open ? { state: { ...state, open: false, cycle: null }, effects: [sound("back")] } : same(state);
    case "edit":
      if (action.text === state.text && action.caret === state.caret) return same(state);
      // (The caret moved within a walk's own line: the walk goes on.)
      if (state.cycle && action.text === state.text) return same({ ...state, caret: action.caret });
      return same(typed(state, action.text, Math.max(0, Math.min(action.text.length, action.caret)), deps));
    case "refresh":
      return same(state.cycle ? state : { ...state, completion: deps.complete(state.text, state.caret) });
    case "tab":
      return tab(state, action.dir, deps);
    case "ghost": {
      const best = state.completion.candidates[0];
      if (ghostText(state) === "" || !best) return same(state);
      const put = putWord(state.text, state.completion, best.value, false);
      return { state: typed(state, put.line, put.caret, deps), effects: [sound("adjust")] };
    }
    case "pick": {
      const from = state.cycle ? state.cycle.from : state.completion;
      const line = state.cycle ? state.cycle.line : state.text;
      const picked = from.candidates[action.index];
      if (!picked) return same(state);
      const put = putWord(line, from, picked.value, true);
      return { state: typed(state, put.line, put.caret, deps), effects: [sound("adjust")] };
    }
    case "history": {
      const line = deps.history(action.dir, state.text);
      if (line === null) return same(state, sound("deny"));
      // (A line from the history is not one being typed: nothing is offered for it until it is edited.)
      return { state: { ...state, text: line, caret: line.length, completion: NO_COMPLETION, cycle: null }, effects: [sound("move")] };
    }
    case "submit": {
      const line = state.text.trim();
      const cleared: ConsoleState = { ...state, text: "", caret: 0, completion: NO_COMPLETION, cycle: null };
      return line === "" ? same(cleared) : { state: cleared, effects: [{ type: "run", line }] };
    }
  }
}
