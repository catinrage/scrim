/**
 * The Replays page's model (docs/plan D23; screen.ts is its glue, view.ts its
 * print): the tapes the player's store keeps (client/replays/store.ts),
 * newest first, which of them has the focus, which of its actions — watch,
 * keep, show its file or hand it out, delete — and the question asked before
 * one is deleted. Pure and immutable, as the kit's screens' models are:
 * `reduce(state, action, data)` answers the next state and the effects to
 * carry out; the store's own answers come back as actions (`listed`, `said`).
 *
 * The focus is a ring: the tapes, then the way to bring one in (where this
 * page has one). Up and down walk it; on a tape, left and right walk its
 * actions, and accept does the one in focus — Watch, unless another was
 * walked to; Delete (the keyboard's Delete, a gamepad's X) asks first.
 */
import { lengthText, type TapeHeader, type TapePlayer } from "../../replay/header";
import type { ModalView } from "../kit/modal";
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";

/** A tape as the page lists it (client/replays/store.ts `TapeEntry`). */
export interface ListedTape {
  readonly name: string;
  readonly size: number;
  readonly header: TapeHeader;
  /** Why it would not play here as it was recorded, in a sentence; null: it plays. */
  readonly problem: string | null;
}

/** What can be done with a tape. */
export type TapeAct = "watch" | "keep" | "file" | "delete";

/** What this page can do with tapes (client/replays/store.ts `can`), and how it keeps them. */
export interface ReplaysData {
  /** Show a tape's file in the file manager (the desktop app), hand it out as a download (a browser), bring one in. */
  readonly reveal: boolean;
  readonly export: boolean;
  readonly import: boolean;
  /** What is kept lasts no longer than the page (a browser that gave no storage). */
  readonly fleeting: boolean;
  /** How many are kept by themselves (the player's setting). */
  readonly bound: number;
}

export interface ReplaysState {
  /** The tapes, newest first; null: the store has not answered yet. */
  readonly tapes: readonly ListedTape[] | null;
  /** The row in focus: a tape, or — after the last — the way to bring one in. */
  readonly focus: number;
  /** On a tape: which of its actions has the focus (0: Watch). */
  readonly act: number;
  /** A tape is to be deleted: asked first; `focus`: the answer in focus. */
  readonly modal: { readonly name: string; readonly focus: number } | null;
  /** Something is asked of the store, and not answered yet: nothing else is asked meanwhile. */
  readonly busy: boolean;
  /** The line under the list, when something is to be said (why a tape would not open; what was done). */
  readonly said: { readonly text: string; readonly alarm: boolean } | null;
}

export const initialReplays = (): ReplaysState => ({ tapes: null, focus: 0, act: 0, modal: null, busy: false, said: null });

export type ReplaysAction =
  | { readonly type: "nav"; readonly action: NavAction }
  /** The pointer over a row (and, on a tape, over one of its actions). */
  | { readonly type: "point"; readonly row: number; readonly act?: number }
  /** A click on a row (on one of its actions: that one; else Watch). */
  | { readonly type: "press"; readonly row: number; readonly act?: number }
  | { readonly type: "answer-point"; readonly answer: number }
  | { readonly type: "answer-press"; readonly answer: number }
  /** The store's list (asked as the page opens, and after anything that changes it); `at`: the tape the focus goes to (one just brought in). */
  | { readonly type: "listed"; readonly tapes: readonly ListedTape[]; readonly at?: string }
  /** What was asked of the store is answered: a line to say of it ("": nothing), in the alarm's colour when it went wrong. */
  | { readonly type: "said"; readonly text: string; readonly alarm?: boolean };

export type ReplaysEffect =
  | { readonly type: "sound"; readonly sound: UiSound }
  /** Open the tape and play it. */
  | { readonly type: "watch"; readonly name: string }
  /** Keep it by hand, or let it be one of those kept by themselves again. */
  | { readonly type: "keep"; readonly name: string; readonly kept: boolean }
  | { readonly type: "reveal"; readonly name: string }
  | { readonly type: "export"; readonly name: string }
  | { readonly type: "remove"; readonly name: string }
  | { readonly type: "import" }
  /** The page asks to be closed. */
  | { readonly type: "close" };

export interface ReplaysStep {
  readonly state: ReplaysState;
  readonly effects: readonly ReplaysEffect[];
}

const tapesOf = (state: ReplaysState): readonly ListedTape[] => state.tapes ?? [];
/** Rows that can take the focus: the tapes, and the way to bring one in. */
export const rowCount = (state: ReplaysState, data: ReplaysData): number => tapesOf(state).length + (data.import ? 1 : 0);
/** The tape in focus, or undefined on the way to bring one in. */
export const tapeOf = (state: ReplaysState): ListedTape | undefined => tapesOf(state)[state.focus];

/** What can be done with a tape here, in the order its actions stand: a tape that would not play here is not watched. */
export function actsOf(tape: ListedTape, data: ReplaysData): TapeAct[] {
  const acts: TapeAct[] = tape.problem === null ? ["watch"] : [];
  acts.push("keep");
  if (data.reveal || data.export) acts.push("file");
  acts.push("delete");
  return acts;
}

/** An action in words, for tape `tape`. */
export function actLabel(act: TapeAct, tape: ListedTape, data: ReplaysData): string {
  if (act === "watch") return "Watch";
  if (act === "keep") return tape.header.kept ? "Release" : "Keep";
  if (act === "file") return data.reveal ? "Show file" : "Export";
  return "Delete";
}

const sound = (s: UiSound): ReplaysEffect => ({ type: "sound", sound: s });
const same = (state: ReplaysState, ...effects: ReplaysEffect[]): ReplaysStep => ({ state, effects });
const deny = (state: ReplaysState): ReplaysStep => same(state, sound("deny"));

/** The focus held to the rows there are, and the action to the tape's own. */
function held(state: ReplaysState, data: ReplaysData): ReplaysState {
  const n = rowCount(state, data);
  const focus = Math.max(0, Math.min(n - 1, state.focus));
  const tape = tapesOf(state)[focus];
  const act = tape ? Math.max(0, Math.min(actsOf(tape, data).length - 1, state.act)) : 0;
  return focus === state.focus && act === state.act ? state : { ...state, focus, act };
}

/** Do the action in focus of the row in focus. */
function accept(state: ReplaysState, data: ReplaysData): ReplaysStep {
  if (state.busy) return deny(state);
  const tape = tapeOf(state);
  if (!tape) return data.import && state.focus === tapesOf(state).length ? same({ ...state, busy: true, said: null }, sound("confirm"), { type: "import" }) : deny(state);
  const act = actsOf(tape, data)[state.act];
  if (act === "watch") return same({ ...state, busy: true, said: null }, sound("start"), { type: "watch", name: tape.name });
  if (act === "keep") return same({ ...state, busy: true, said: null }, sound("confirm"), { type: "keep", name: tape.name, kept: !tape.header.kept });
  if (act === "file") return same({ ...state, busy: true, said: null }, sound("confirm"), { type: data.reveal ? "reveal" : "export", name: tape.name });
  if (act === "delete") return ask(state, tape);
  return deny(state);
}

/** Ask before a tape is deleted: the focus on keeping it. */
const ask = (state: ReplaysState, tape: ListedTape): ReplaysStep => same({ ...state, modal: { name: tape.name, focus: 1 }, said: null }, sound("confirm"));

function answer(state: ReplaysState, at: number): ReplaysStep {
  const m = state.modal;
  if (!m) return same(state);
  if (at === 0) return same({ ...state, modal: null, busy: true }, sound("confirm"), { type: "remove", name: m.name });
  return same({ ...state, modal: null }, sound("back"));
}

function nav(state: ReplaysState, action: NavAction, data: ReplaysData): ReplaysStep {
  if (state.modal) {
    const m = state.modal;
    if (action === "left" || action === "right" || action === "up" || action === "down") {
      const to = action === "left" || action === "up" ? 0 : 1;
      return to === m.focus ? deny(state) : same({ ...state, modal: { ...m, focus: to } }, sound("move"));
    }
    if (action === "accept") return answer(state, m.focus);
    return action === "back" ? answer(state, 1) : same(state);
  }
  const n = rowCount(state, data);
  switch (action) {
    case "up":
    case "down": {
      if (n <= 1) return same(state);
      const focus = (state.focus + (action === "up" ? -1 : 1) + n) % n;
      // (Another row: Watch is in focus again, and what was said of the last one is no longer.)
      return same({ ...state, focus, act: 0, said: null }, sound("move"));
    }
    case "left":
    case "right": {
      const tape = tapeOf(state);
      if (!tape) return same(state);
      const to = state.act + (action === "left" ? -1 : 1);
      return to < 0 || to >= actsOf(tape, data).length ? deny(state) : same({ ...state, act: to }, sound("move"));
    }
    case "accept":
      return accept(state, data);
    case "clear": {
      const tape = tapeOf(state);
      return tape && !state.busy ? ask(state, tape) : deny(state);
    }
    case "back":
      return same(state, sound("back"), { type: "close" });
    default:
      return same(state);
  }
}

/** The next state and what to carry out, for an action. */
export function reduce(state: ReplaysState, action: ReplaysAction, data: ReplaysData): ReplaysStep {
  switch (action.type) {
    case "nav":
      return nav(state, action.action, data);
    case "listed": {
      // The tape that had the focus keeps it, wherever it stands now; one that is gone leaves it on its place.
      // (The action in focus stays where it was: Keep, done, is Release — a tape kept again may go by another name.)
      const want = action.at ?? tapeOf(state)?.name;
      const at = want === undefined ? -1 : action.tapes.findIndex((t) => t.name === want);
      return same(held({ ...state, tapes: action.tapes, focus: at >= 0 ? at : state.focus }, data));
    }
    case "said":
      return same({ ...state, busy: false, said: action.text === "" ? null : { text: action.text, alarm: action.alarm === true } }, ...(action.alarm ? [sound("deny")] : []));
    case "answer-point":
      return state.modal && (action.answer === 0 || action.answer === 1) && action.answer !== state.modal.focus ? same({ ...state, modal: { ...state.modal, focus: action.answer } }, sound("move")) : same(state);
    case "answer-press":
      return answer(state, action.answer);
    case "point":
    case "press": {
      if (state.modal || !Number.isInteger(action.row) || action.row < 0 || action.row >= rowCount(state, data)) return same(state);
      const tape = tapesOf(state)[action.row];
      const act = tape && action.act !== undefined && action.act >= 0 && action.act < actsOf(tape, data).length ? action.act : action.type === "press" ? 0 : action.row === state.focus ? state.act : 0;
      const moved = action.row !== state.focus || act !== state.act;
      const at: ReplaysState = moved ? { ...state, focus: action.row, act, said: action.row === state.focus ? state.said : null } : state;
      if (action.type === "point") return moved ? same(at, sound("move")) : same(state);
      return accept(at, data);
    }
  }
}

// ------------------------------------------------------------------ print

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const two = (n: number): string => String(n).padStart(2, "0");

/** When a tape began, as print, in the reader's own time: "2 Oct 2026 · 20:13". `offset`: minutes ahead of UTC (tests; default: the machine's). */
export function dateText(iso: string, offset?: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const shift = offset ?? -new Date(at).getTimezoneOffset();
  const d = new Date(at + shift * 60_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} · ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** Who was in it, as a line: the humans first, then how many bots — "Komeil, Sara and 8 bots", "10 bots". */
export function playersText(players: readonly TapePlayer[]): string {
  const humans = players.filter((p) => !p.bot).map((p) => p.name);
  const bots = players.length - humans.length;
  const shown = humans.slice(0, 3);
  const more = humans.length - shown.length;
  const parts = [...shown, ...(more > 0 ? [`${more} more`] : [])];
  const botText = bots > 0 ? `${bots} ${bots === 1 ? "bot" : "bots"}` : "";
  if (parts.length === 0) return botText === "" ? "Nobody" : botText;
  return botText === "" ? parts.join(", ") : `${parts.join(", ")} and ${botText}`;
}

/** A file's size as print: "836 KB", "1.2 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** A tape's row as print. */
export interface TapeRow {
  /** "Team Deathmatch — Dust Yard". */
  readonly title: string;
  /** How it ended: "Task Force won", "Left after 4:12". */
  readonly result: string;
  /** "2 Oct 2026 · 20:13", "4:12", "Komeil and 9 bots", "836 KB". */
  readonly facts: readonly string[];
  /** Kept by the player's own hand. */
  readonly kept: boolean;
  /** Why it would not play here ("": it plays). */
  readonly problem: string;
}

export function tapeRow(tape: ListedTape, offset?: number): TapeRow {
  const h = tape.header;
  return {
    title: `${h.modeName} — ${h.mapName}`,
    result: h.result,
    facts: [dateText(h.date, offset), lengthText(h.steps), playersText(h.players), sizeText(tape.size)],
    kept: h.kept,
    problem: tape.problem ?? "",
  };
}

/** What the page says where it has no tapes: how replays come to be. */
export const EMPTY = {
  title: "No replays yet",
  text: "Every match you play is recorded. When it ends — or when you leave it after half a minute — its replay is kept here, and you can watch it from any player's side, or from above.",
} as const;

/** The one line under the list: what was last said, else how tapes are kept here. */
export function helpOf(state: ReplaysState, data: ReplaysData): { readonly text: string; readonly alarm: boolean } {
  if (state.said) return state.said;
  if (state.tapes === null) return { text: "Reading the replays…", alarm: false };
  const tape = tapeOf(state);
  if (tape?.problem) return { text: `${tape.problem} It would not play as it was recorded.`, alarm: true };
  if (!tape && state.tapes.length > 0) return { text: data.reveal ? "Pick a replay file: a copy of it is kept here." : "Pick a replay file from this device.", alarm: false };
  if (data.fleeting) return { text: "This browser gave the game no storage: replays last until the page is closed. Export the ones you want.", alarm: false };
  const kept = data.bound > 0 ? `The last ${data.bound} matches are kept by themselves (Settings › Game); a replay you Keep stays until you delete it.` : "No replays are kept by themselves (Settings › Game › Replays kept); record in the console keeps one.";
  return { text: kept, alarm: false };
}

/** The question asked before a tape is deleted, as the kit prints it (null: none is asked). */
export function modalView(state: ReplaysState, offset?: number): ModalView | null {
  const m = state.modal;
  if (!m) return null;
  const tape = tapesOf(state).find((t) => t.name === m.name);
  const row = tape ? tapeRow(tape, offset) : null;
  return {
    note: "Replays",
    title: "Delete this replay?",
    text: row ? `${row.title}, ${row.facts[0]}. Its file is removed for good.` : "Its file is removed for good.",
    answers: [
      { id: "confirm", label: "Delete" },
      { id: "cancel", label: "Keep it" },
    ],
    focus: m.focus,
    alarm: true,
  };
}
