/**
 * The settings page's model (shell.md SH.4): which tab is open, which row has
 * the focus on each, a key being waited for, a question being asked — and
 * what each input does to it. Pure and immutable, as the main menu's is
 * (ui/shell/model.ts): `reduce(state, action, data)` answers the next state
 * and the effects to carry out — a setting set, a list of them put back, a
 * sound, a volume's preview, the capture of a key begun or ended, the page
 * closed. No DOM: the view prints a state (view.ts), the screen carries the
 * effects out (screen.ts).
 *
 * The focus of a tab is a ring: the row of tabs itself (`TABS`), then the
 * tab's rows. On the tabs, left and right turn them; on a row, they change
 * its value — or, on an action's keys, move between its three slots.
 *
 * What it lists and what a setting holds are handed in (`SettingsData`: the
 * registry's tabs and rows, the host's values).
 */
import type { PreviewBus } from "../../audio/ui-bus";
import { bindId, type PageTab, type SettingDef, type SettingValue } from "../../client/config";
import { conflictsOf, fitsSlot, slotClass, slotsOf, SLOTS, tokenKind, tokenLabel, withoutToken, withSlot, type BindableAction, type Bindings } from "../../core/bindings";
import type { ModalView } from "../kit/modal";
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";
import { BINDS_ID, lineOf, readBinds, withoutBind, writeBinds } from "../../client/config/command-binds";
import { bindCount, draggedTo, pickable, resetIds, stepped, type SettingsRow } from "./rows";

/** The focus on the row of tabs itself. */
export const TABS = -1;

export interface SettingsTab {
  readonly id: PageTab;
  readonly title: string;
  readonly blurb: string;
}

/** What the page lists, and what its settings hold now. */
export interface SettingsData {
  readonly tabs: readonly SettingsTab[];
  /** The rows of tab `tab` (its index in `tabs`). */
  rows(tab: number): readonly SettingsRow[];
  get(id: string): SettingValue;
  /** Every action's keys as they stand. */
  bindings(): Bindings;
}

/** A question up: the tab's reset, or a key another action holds. */
export type ModalState =
  | { readonly kind: "reset"; readonly focus: number }
  | { readonly kind: "clash"; readonly row: number; readonly slot: number; readonly token: string; readonly others: readonly BindableAction[]; readonly focus: number };

export interface SettingsState {
  /** The open tab (its index). */
  readonly tab: number;
  /** The row in focus on each tab (`TABS`: the row of tabs): kept, so coming back finds it where it was. */
  readonly focus: readonly number[];
  /** On an action's keys: the slot in focus (0, 1: a key; 2: a gamepad's button). */
  readonly slot: number;
  /** A key is waited for: for this row's slot. */
  readonly capture: { readonly row: number; readonly slot: number } | null;
  readonly modal: ModalState | null;
}

export const initialSettings = (tabs: number): SettingsState => ({ tab: 0, focus: new Array<number>(tabs).fill(0), slot: 0, capture: null, modal: null });

export type SettingsAction =
  /** A device's action (ui/kit/nav.ts). */
  | { readonly type: "nav"; readonly action: NavAction }
  /** A click on a tab. */
  | { readonly type: "tab"; readonly tab: number }
  /** The pointer moved over a row (an action's keys: over a slot). */
  | { readonly type: "point"; readonly row: number; readonly slot?: number }
  /** A click on a row (a slot). */
  | { readonly type: "press"; readonly row: number; readonly slot?: number }
  /** A click on a row's step back (−1) or on (1). */
  | { readonly type: "step"; readonly row: number; readonly dir: 1 | -1 }
  /** A slider pressed on, or dragged to, this far along (0..1). */
  | { readonly type: "drag"; readonly row: number; readonly fraction: number }
  /** A line of text as it stands after a key, a paste or a cut. */
  | { readonly type: "type"; readonly row: number; readonly text: string }
  /** A right click on a slot: it is emptied. */
  | { readonly type: "clear"; readonly row: number; readonly slot: number }
  /** The key waited for was pressed (its token: core/bindings.ts), or the wait was given up. */
  | { readonly type: "captured"; readonly token: string }
  | { readonly type: "capture-cancel" }
  /** The pointer over an answer of the question up, a click on one. */
  | { readonly type: "answer-point"; readonly answer: number }
  | { readonly type: "answer-press"; readonly answer: number };

export type SettingsEffect =
  | { readonly type: "sound"; readonly sound: UiSound }
  | { readonly type: "set"; readonly id: string; readonly value: SettingValue }
  /** Back to their defaults. */
  | { readonly type: "reset"; readonly ids: readonly string[] }
  /** An audio level changed: a short sound at the level its bus has now. */
  | { readonly type: "preview"; readonly bus: PreviewBus }
  /** Start, or stop, waiting for a key. */
  | { readonly type: "capture"; readonly on: boolean }
  /** Run a local utility action row (e.g., export-bug-report). */
  | { readonly type: "action"; readonly id: string }
  /** The page asks to be closed. */
  | { readonly type: "close" };

export interface SettingsStep {
  readonly state: SettingsState;
  readonly effects: readonly SettingsEffect[];
}

/** The row in focus on the open tab. */
export const focusOf = (state: SettingsState): number => state.focus[state.tab] ?? 0;

/** The row in focus, or undefined on the row of tabs. */
export const rowOf = (state: SettingsState, data: SettingsData): SettingsRow | undefined => data.rows(state.tab)[focusOf(state)];

/** The one line the page prints for what is in focus: a setting's help, a tab's blurb. */
export function helpOf(state: SettingsState, data: SettingsData): string {
  const row = rowOf(state, data);
  if (!row) return data.tabs[state.tab]?.blurb ?? "";
  if (row.kind === "reset") return state.tab === data.tabs.findIndex((t) => t.id === "controls") ? "Every action back to the keys it had at first." : "Every setting on this tab back to what it was at first.";
  if (row.kind === "action") return row.help;
  return row.def.help;
}

/** The question up, as the kit prints it (null: none). */
export function modalView(state: SettingsState, data: SettingsData): ModalView | null {
  const m = state.modal;
  if (!m) return null;
  const tab = data.tabs[state.tab]?.title ?? "";
  if (m.kind === "reset") {
    return {
      note: tab,
      title: `Reset ${tab.toLowerCase()}?`,
      text: tab === "Controls" ? "Every action goes back to the keys it had at first." : "Every setting on this tab goes back to what it was at first.",
      answers: [
        { id: "confirm", label: "Reset" },
        { id: "cancel", label: "Keep them" },
      ],
      focus: m.focus,
    };
  }
  const row = data.rows(state.tab)[m.row];
  const mine = row && row.kind !== "reset" && row.kind !== "action" ? row.def.label : "";
  const theirs = m.others.map((a) => labelOf(data, a)).join(", ");
  return {
    note: "Key in use",
    title: `${tokenLabel(m.token)} is ${theirs}`,
    text: `Give it to ${mine} instead? ${theirs} ${m.others.length === 1 ? "loses" : "lose"} that key.`,
    answers: [
      { id: "confirm", label: "Replace" },
      { id: "cancel", label: "Cancel" },
    ],
    focus: m.focus,
    alarm: true,
  };
}

/** An action's name on the page. */
function labelOf(data: SettingsData, action: BindableAction): string {
  for (let t = 0; t < data.tabs.length; t++) for (const r of data.rows(t)) if (r.kind === "keys" && r.def.action === action) return r.def.label;
  return action;
}

const sound = (s: UiSound): SettingsEffect => ({ type: "sound", sound: s });
const same = (state: SettingsState, ...effects: SettingsEffect[]): SettingsStep => ({ state, effects });
const withFocus = (state: SettingsState, row: number): SettingsState => ({ ...state, focus: state.focus.map((f, t) => (t === state.tab ? row : f)) });

/** A setting's value changed by the player: set, and heard — a volume by its own preview, anything else by a tick. */
function changed(state: SettingsState, def: SettingDef, value: SettingValue): SettingsStep {
  const set: SettingsEffect = { type: "set", id: def.id, value };
  return same(state, set, def.preview ? { type: "preview", bus: def.preview } : sound("adjust"));
}

/** Move the focus by `dir`, round the ring of the tabs and the tab's rows. */
function move(state: SettingsState, dir: 1 | -1, data: SettingsData): SettingsStep {
  const n = data.rows(state.tab).length + 1;
  const at = focusOf(state) + 1;
  return { state: withFocus(state, ((at + dir + n) % n) - 1), effects: [sound("move")] };
}

/** Open tab `tab` (round the tabs); `onTabs`: the focus stays on the row of tabs. */
function turn(state: SettingsState, tab: number, data: SettingsData, onTabs: boolean): SettingsStep {
  const n = data.tabs.length;
  const to = ((tab % n) + n) % n;
  if (to === state.tab) return same(state);
  const next: SettingsState = { ...state, tab: to };
  return { state: onTabs ? withFocus(next, TABS) : next, effects: [sound("move")] };
}

/** Step the row in focus back or on: a field's value, or the slot in focus of an action's keys. */
function adjust(state: SettingsState, dir: 1 | -1, data: SettingsData): SettingsStep {
  if (focusOf(state) === TABS) return turn(state, state.tab + dir, data, true);
  const row = rowOf(state, data);
  // (A line of text or one-shot action has nothing to step: left and right do nothing.)
  if (!row || row.kind === "reset" || row.kind === "action" || row.kind === "text") return same(state);
  if (row.kind === "binds") {
    const n = bindCount(data.get(row.def.id));
    const slot = Math.min(n - 1, Math.max(0, Math.min(n - 1, state.slot) + dir));
    return n === 0 || slot === state.slot ? same(state, sound("deny")) : { state: { ...state, slot }, effects: [sound("move")] };
  }
  if (row.kind === "keys") {
    const slot = Math.min(SLOTS.length - 1, Math.max(0, state.slot + dir));
    return slot === state.slot ? same(state, sound("deny")) : { state: { ...state, slot }, effects: [sound("move")] };
  }
  const now = data.get(row.def.id);
  const next = stepped(row.def, now, dir);
  return next === now ? same(state, sound("deny")) : changed(state, row.def, next);
}

function accept(state: SettingsState, data: SettingsData): SettingsStep {
  if (focusOf(state) === TABS) return { state: withFocus(state, 0), effects: [sound("move")] };
  const row = rowOf(state, data);
  if (!row) return same(state);
  if (row.kind === "reset") return { state: { ...state, modal: { kind: "reset", focus: 1 } }, effects: [sound("confirm")] };
  if (row.kind === "action") return same(state, sound("confirm"), { type: "action", id: row.id });
  if (row.kind === "keys") return { state: { ...state, capture: { row: focusOf(state), slot: state.slot } }, effects: [sound("confirm"), { type: "capture", on: true }] };
  // (Enter on a line of text accepts what is typed: it is set as it is typed, so there is nothing more to do.)
  if (row.kind === "text") return same(state, sound("confirm"));
  // (A console bind is made in the console: here one is taken away — Del, or its ×.)
  if (row.kind === "binds") return same(state, sound("deny"));
  const def = row.def;
  const now = data.get(def.id);
  if (def.type === "toggle") return changed(state, def, now !== true);
  if (def.type !== "choice") return same(state);
  // A choice: a step on, and round to the first from the last.
  const values = pickable(def);
  const next = stepped(def, now, 1);
  const to = next !== now ? next : values[0];
  return to === undefined || to === now ? same(state, sound("deny")) : changed(state, def, to);
}

/** The row in focus back to its default. */
function reset(state: SettingsState, data: SettingsData): SettingsStep {
  const row = rowOf(state, data);
  if (!row || row.kind === "reset" || row.kind === "action" || row.def.apply === "window") return same(state);
  return data.get(row.def.id) === row.def.default ? same(state, sound("deny")) : changed(state, row.def, row.def.default);
}

/** Empty slot `slot` of the action's keys on row `row`. */
function clear(state: SettingsState, row: number, slot: number, data: SettingsData): SettingsStep {
  const r = data.rows(state.tab)[row];
  if (r?.kind === "binds") {
    const binds = readBinds(String(data.get(r.def.id)));
    const at = Math.min(slot, binds.length - 1);
    if (at < 0) return same(state, sound("deny"));
    const value = writeBinds(binds.filter((_, i) => i !== at));
    return { state: { ...state, slot: Math.max(0, Math.min(at, binds.length - 2)) }, effects: [{ type: "set", id: r.def.id, value }, sound("adjust")] };
  }
  if (!r || r.kind !== "keys") return same(state);
  const action = r.def.action as BindableAction;
  const bindings = data.bindings();
  const next = withSlot(bindings, action, slot, "");
  return next === bindings ? same(state, sound("deny")) : same(state, { type: "set", id: r.def.id, value: next[action] }, sound("adjust"));
}

/** The slot a key goes into: the one asked for when it is of its class, else the first of its own that is free. */
function slotFor(token: string, wanted: number, slots: readonly string[]): number {
  if (fitsSlot(token, wanted)) return wanted;
  if (slotClass(token) === "pad") return 2;
  return slots[0] === "" ? 0 : slots[1] === "" ? 1 : 0;
}

/** A key given to an action runs its console line no more (CS's way: a key is bound to one thing). */
function lineDropped(data: SettingsData, token: string): SettingsEffect[] {
  const binds = String(data.get(BINDS_ID));
  return lineOf(binds, token) === undefined ? [] : [{ type: "set", id: BINDS_ID, value: withoutBind(binds, token) }];
}

function captured(state: SettingsState, token: string, data: SettingsData): SettingsStep {
  const capture = state.capture;
  const row = capture ? data.rows(state.tab)[capture.row] : undefined;
  if (!capture || !row || row.kind !== "keys") return same({ ...state, capture: null }, { type: "capture", on: false });
  const action = row.def.action as BindableAction;
  const bindings = data.bindings();
  const slot = slotFor(token, capture.slot, slotsOf(bindings[action]));
  // A key nobody may bind (the app's own, the system's): refused, and the wait goes on.
  if (tokenKind(token) === null || !fitsSlot(token, slot)) return same(state, sound("deny"));
  const done: SettingsState = { ...state, capture: null, slot };
  const others = conflictsOf(bindings, action, token);
  if (others.length > 0) return { state: { ...done, modal: { kind: "clash", row: capture.row, slot, token, others, focus: 0 } }, effects: [{ type: "capture", on: false }, sound("deny")] };
  const next = withSlot(bindings, action, slot, token);
  return { state: done, effects: [{ type: "capture", on: false }, ...(next === bindings ? [] : [{ type: "set", id: row.def.id, value: next[action] } as SettingsEffect]), ...lineDropped(data, token), sound("confirm")] };
}

/** The question up is answered: `confirm`, or not. */
function answer(state: SettingsState, confirm: boolean, data: SettingsData): SettingsStep {
  const m = state.modal;
  const closed: SettingsState = { ...state, modal: null };
  if (!m || !confirm) return { state: closed, effects: [sound("back")] };
  if (m.kind === "reset") return { state: closed, effects: [{ type: "reset", ids: resetIds(data.rows(state.tab)) }, sound("confirm")] };
  const row = data.rows(state.tab)[m.row];
  if (!row || row.kind !== "keys") return { state: closed, effects: [] };
  const action = row.def.action as BindableAction;
  const before = data.bindings();
  // The key is taken from whoever held it, then given.
  const after = withSlot(withoutToken(before, action, m.token), action, m.slot, m.token);
  const sets: SettingsEffect[] = [...m.others, action].filter((a) => after[a] !== before[a]).map((a) => ({ type: "set", id: bindId(a), value: after[a] }));
  return { state: closed, effects: [...sets, ...lineDropped(data, m.token), sound("confirm")] };
}

function asked(state: SettingsState, action: SettingsAction, data: SettingsData): SettingsStep {
  const m = state.modal!;
  const focus = (to: number): SettingsStep => (to === m.focus || to < 0 || to > 1 ? same(state) : { state: { ...state, modal: { ...m, focus: to } }, effects: [sound("move")] });
  if (action.type === "answer-point") return focus(action.answer);
  if (action.type === "answer-press") return answer(state, action.answer === 0, data);
  if (action.type !== "nav") return same(state);
  switch (action.action) {
    case "left":
    case "up":
      return focus(0);
    case "right":
    case "down":
      return focus(1);
    case "accept":
      return answer(state, m.focus === 0, data);
    case "back":
      return answer(state, false, data);
    default:
      return same(state);
  }
}

/** The next state and what to carry out, for an action. */
export function reduce(state: SettingsState, action: SettingsAction, data: SettingsData): SettingsStep {
  if (state.modal) return asked(state, action, data);
  if (state.capture) {
    if (action.type === "captured") return captured(state, action.token, data);
    if (action.type === "capture-cancel" || (action.type === "nav" && action.action === "back")) return { state: { ...state, capture: null }, effects: [{ type: "capture", on: false }, sound("back")] };
    return same(state);
  }
  switch (action.type) {
    case "nav":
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
          return same(state, sound("back"), { type: "close" });
        case "prev":
          return turn(state, state.tab - 1, data, focusOf(state) === TABS);
        case "next":
          return turn(state, state.tab + 1, data, focusOf(state) === TABS);
        case "reset":
          return reset(state, data);
        case "clear":
          return clear(state, focusOf(state), state.slot, data);
      }
      return same(state);
    case "tab":
      return turn(state, action.tab, data, false);
    case "type": {
      const row = data.rows(state.tab)[action.row];
      if (!row || row.kind !== "text") return same(state);
      // Set as it is typed (the registry keeps it within what the line may hold): no sound a key would repeat.
      return action.text === data.get(row.def.id) ? same(state) : same(state, { type: "set", id: row.def.id, value: action.text });
    }
    case "point": {
      const n = data.rows(state.tab).length;
      if (!Number.isInteger(action.row) || action.row < 0 || action.row >= n) return same(state);
      const slot = action.slot ?? state.slot;
      if (action.row === focusOf(state) && slot === state.slot) return same(state);
      return { state: { ...withFocus(state, action.row), slot }, effects: [sound("move")] };
    }
    case "press":
    case "step":
    case "drag":
    case "clear": {
      const rows = data.rows(state.tab);
      const row = rows[action.row];
      if (!row) return same(state);
      // The pointer's row takes the focus without a tick of its own, then the click acts on it.
      const at: SettingsState = { ...withFocus(state, action.row), slot: "slot" in action && action.slot !== undefined ? action.slot : state.slot };
      if (action.type === "press") return row.kind === "field" && row.def.type === "range" ? same(at) : accept(at, data);
      if (action.type === "step") return adjust(at, action.dir, data);
      if (action.type === "clear") return clear(at, action.row, action.slot, data);
      if (row.kind !== "field" || row.def.type !== "range") return same(at);
      const now = data.get(row.def.id);
      const to = draggedTo(row.def, action.fraction);
      return to === undefined || to === now ? same(at) : changed(at, row.def, to);
    }
    default:
      return same(state);
  }
}
