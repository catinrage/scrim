/**
 * The console's view (docs/plan/milestones/shell.md SH.5; ui/css/console.css):
 * a panel that drops from the top of the page, the live frame behind it, in
 * the kit's print. It prints a state of the model (model.ts) and the
 * scrollback's lines (client/console/log.ts), and reports what the pointer
 * does; it decides nothing.
 *
 *   head     "§ Console" on a rule; where the player is, and as what
 *   lines    the scrollback: what was typed in gold under the kit's chevron,
 *            answers, tables in two columns under their headings, a warning
 *            and an error each under its own mark, the game's log in small
 *            print — every line under a short word in the margin
 *   list     what the caret's word could be, printed under the last lines
 *            (which make room): a name, what it is, one line of help; the
 *            one the walk is on in gold under the kit's marker
 *   entry    the line being typed: gold, the ghost of the best match after it
 *   foot     what the line is about, in one line; the keys
 *
 * The line is a real text field (the caret, the selection, a paste are the
 * browser's); the view writes it only where the model's line differs from it.
 * The scrollback is text the pointer can select.
 */
import type { Candidate, LogLine } from "../../client/console";
import { el, Writer } from "../dom";
import { keyHint, setFocusMark } from "../kit/button";
import type { NavDevice } from "../kit/nav";
import { aboutOf, candidatesOf, cycleAt, ghostText, listShown, type ConsoleState } from "./model";

export interface ConsoleViewHandlers {
  /** The line or its caret changed in the text field. */
  edit(text: string, caret: number): void;
  /** A click on candidate `index` of the list. */
  pick(index: number): void;
  /** Text of the scrollback was selected with the pointer (it is copied). */
  selected(text: string): void;
}

/** Where the player is, for the head: the place and the game, and what the player is to the match. */
export interface ConsoleWhere {
  readonly place: string;
  readonly role: string;
}

/** Candidates the list shows at once: the rest are walked into view. */
export const LIST_ROWS = 6;
/** The scrollback's lines in the page at most (the log keeps more: client/console/log.ts). */
export const SHOWN_MAX = 300;

/** The short word in the margin of a line, by its kind (a note's is its own). */
const MARGIN: Readonly<Record<string, string>> = { warn: "Warn", error: "Error" };

export class ConsoleView {
  readonly root: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly scroll: HTMLElement;
  private readonly lines: HTMLElement;
  private readonly list: HTMLElement;
  private readonly options: HTMLElement;
  private readonly count: HTMLElement;
  private readonly ghost: { readonly pad: HTMLElement; readonly rest: HTMLElement };
  private readonly about: { readonly usage: HTMLElement; readonly help: HTMLElement };
  private readonly where: HTMLElement;
  private readonly role: HTMLElement;
  private readonly hints: HTMLElement;
  private readonly note: HTMLElement;
  private readonly writer = new Writer();
  private device: NavDevice = "keys";
  private hinted = "";
  /** The candidates printed, and the first of them in the list's window. */
  private printed: readonly Candidate[] = [];
  private first = 0;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    parent: HTMLElement,
    private readonly handlers: ConsoleViewHandlers,
  ) {
    const root = (this.root = el("div", "kit console"));
    root.id = "console";
    root.dataset.state = "closed";
    root.dataset.nav = this.device;
    const veil = el("div", "console-veil");
    const panel = el("section", "console-panel");
    panel.setAttribute("aria-label", "Console");
    const marks = el("div", "console-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    marks.append(el("i", "shell-scale"));

    const head = el("header", "console-head");
    this.where = el("span", "console-where k-label");
    this.role = el("span", "console-role k-label k-label--dim");
    this.note = el("span", "console-note k-label k-label--gold");
    head.append(el("span", "k-label k-label--gold", "§"), el("span", "k-label", "Console"), this.note, this.where, this.role, el("i", "console-rule"));

    const body = el("div", "console-body");
    this.scroll = el("div", "console-scroll");
    this.scroll.dataset.ui = "console-lines";
    this.lines = el("ol", "console-lines");
    this.scroll.append(this.lines);
    this.list = el("div", "console-list");
    this.list.hidden = true;
    this.count = el("span", "console-count k-label");
    this.options = el("ol", "console-options");
    this.list.append(this.count, this.options);
    body.append(this.scroll, this.list);

    const entry = el("div", "console-entry");
    const field = el("div", "console-field");
    const ghost = el("span", "console-ghost");
    ghost.setAttribute("aria-hidden", "true");
    this.ghost = { pad: el("span", "console-ghost-pad"), rest: el("span", "console-ghost-rest") };
    ghost.append(this.ghost.pad, this.ghost.rest);
    const input = (this.input = el("input", "console-input"));
    input.type = "text";
    input.spellcheck = false;
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("aria-label", "Console line");
    input.placeholder = "help lists the commands";
    field.append(ghost, input);
    entry.append(el("i", "console-prompt"), field);

    const foot = el("footer", "console-foot");
    const about = el("p", "console-about");
    this.about = { usage: el("span", "console-usage"), help: el("span", "console-help") };
    about.append(this.about.usage, this.about.help);
    this.hints = el("p", "console-hints");
    foot.append(about, this.hints);

    panel.append(el("div", "console-grain"), marks, head, body, entry, foot, el("i", "console-edge"));
    root.append(veil, panel);
    parent.append(root);

    const report = (): void => this.handlers.edit(input.value, caretOf(input));
    for (const type of ["input", "select", "click", "keyup"]) input.addEventListener(type, report);
    // A click anywhere on the panel that selects nothing goes to the line; on a candidate, it takes it.
    this.options.addEventListener("click", (e) => {
      const at = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-index]")?.dataset.index;
      if (at !== undefined) this.handlers.pick(Number(at));
    });
    this.scroll.addEventListener("pointerup", () => {
      const text = selectionIn(this.scroll);
      if (text !== "") this.handlers.selected(text);
    });
    this.printHints();
  }

  /** Print `state`: the panel up or away, the line, its ghost, the list, what the line is about. */
  render(state: ConsoleState): void {
    this.writer.data(this.root, "state", state.open ? "open" : "closed");
    this.root.inert = !state.open;
    const input = this.input;
    if (input.value !== state.text) input.value = state.text;
    if (state.open && caretOf(input) !== state.caret) setCaret(input, state.caret);
    const ghost = ghostText(state);
    this.writer.text(this.ghost.pad, ghost === "" ? "" : state.text);
    this.writer.text(this.ghost.rest, ghost);
    const about = aboutOf(state);
    this.writer.text(this.about.usage, about.usage);
    this.writer.text(this.about.help, about.help);
    this.printList(state);
  }

  /** Where the player is, and as what. */
  setWhere(where: ConsoleWhere): void {
    this.writer.text(this.where, where.place);
    this.writer.text(this.role, where.role);
  }

  /** The device in hand: its keys at the foot. */
  setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.root.dataset.nav = device;
    this.printHints();
  }

  /** The shot harness's page: nothing of it animates. */
  setStill(still: boolean): void {
    this.root.classList.toggle("is-still", still);
  }

  /** A short word in the head for a moment ("Copied"). */
  flash(text: string, ms = 1400): void {
    this.note.textContent = text;
    this.note.classList.add("is-on");
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => {
      this.noteTimer = null;
      this.note.classList.remove("is-on");
    }, ms);
  }

  // ------------------------------------------------------------------ lines
  /** The scrollback, printed afresh from `lines` (its newest `SHOWN_MAX`), at its end. */
  setLines(lines: readonly LogLine[]): void {
    this.lines.replaceChildren(...lines.slice(-SHOWN_MAX).map(lineNode));
    this.toEnd();
  }

  /** A line more at the end; the view stays at the end when it was there. */
  addLine(line: LogLine): void {
    const pinned = this.atEnd();
    this.lines.append(lineNode(line));
    while (this.lines.childNodes.length > SHOWN_MAX) this.lines.firstChild?.remove();
    if (pinned) this.toEnd();
  }

  /** Take every line out of the page (the console is away: the log keeps them). */
  dropLines(): void {
    this.lines.replaceChildren();
  }

  /** Turn the scrollback by `pages` of what shows (negative: toward the older lines). */
  page(pages: number): void {
    const view = Number(this.scroll.clientHeight) || 0;
    this.scroll.scrollTop = (Number(this.scroll.scrollTop) || 0) + pages * view * 0.85;
  }

  toEnd(): void {
    this.scroll.scrollTop = Number(this.scroll.scrollHeight) || 0;
  }

  focus(): void {
    this.input.focus({ preventScroll: true });
  }

  dispose(): void {
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    this.root.remove();
  }

  private atEnd(): boolean {
    const s = this.scroll;
    return (Number(s.scrollHeight) || 0) - (Number(s.scrollTop) || 0) - (Number(s.clientHeight) || 0) < 6;
  }

  // ------------------------------------------------------------------- list
  private printList(state: ConsoleState): void {
    const shown = listShown(state);
    // (The list takes room from the lines: they stay at their end as it comes and goes.)
    const pinned = this.atEnd();
    if (this.list.hidden === shown) this.list.hidden = !shown;
    if (!shown) {
      this.printed = [];
      if (pinned) this.toEnd();
      return;
    }
    const all = candidatesOf(state);
    const at = cycleAt(state);
    // The window follows the walk: the candidate it stands on is always in it.
    if (all !== this.printed) this.first = 0;
    if (at >= 0) this.first = Math.max(Math.min(this.first, at), at - LIST_ROWS + 1);
    this.first = Math.max(0, Math.min(this.first, all.length - LIST_ROWS));
    const typed = state.completion.typed.toLowerCase();
    const rows = all.slice(this.first, this.first + LIST_ROWS).map((c, i) => optionNode(c, this.first + i, this.first + i === at, state.cycle ? "" : typed));
    this.options.replaceChildren(...rows);
    this.printed = all;
    if (pinned) this.toEnd();
    this.writer.text(this.count, at >= 0 ? `${at + 1} of ${all.length}` : `${all.length} fit`);
  }

  private printHints(): void {
    if (this.hinted === this.device) return;
    this.hinted = this.device;
    if (this.device === "pad") this.hints.replaceChildren(keyHint(["B"], "Close"));
    else this.hints.replaceChildren(keyHint(["Tab"], "Complete"), keyHint(["up", "down"], "History"), keyHint(["Esc"], "Close"));
  }
}

/** Where the caret stands in `input` (its end, where the page does not say). */
function caretOf(input: HTMLInputElement): number {
  const at = input.selectionEnd;
  return typeof at === "number" ? at : input.value.length;
}

function setCaret(input: HTMLInputElement, at: number): void {
  if (typeof input.setSelectionRange === "function") input.setSelectionRange(at, at);
}

/** The text selected inside `node` ("": none, or none of it there). */
function selectionIn(node: HTMLElement): string {
  if (typeof window === "undefined" || typeof window.getSelection !== "function") return "";
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.anchorNode || !node.contains(s.anchorNode)) return "";
  return s.toString();
}

/** A line of the scrollback: its word in the margin, a row's name, its text. */
function lineNode(line: LogLine): HTMLElement {
  const li = el("li", `console-line is-${line.kind}`);
  li.append(el("span", "console-tag", line.kind === "note" ? line.tag : (MARGIN[line.kind] ?? "")));
  if (line.kind === "row") li.append(el("span", "console-name", line.tag));
  li.append(el("span", "console-text", line.text));
  return li;
}

/** A candidate of the list: its name — what is typed of it lit —, what it is, its help. */
function optionNode(c: Candidate, index: number, on: boolean, typed: string): HTMLElement {
  const li = el("li", "console-option");
  li.dataset.index = String(index);
  setFocusMark(li, on);
  const name = el("span", "console-option-name");
  if (typed !== "" && c.value.toLowerCase().startsWith(typed)) name.append(el("b", "", c.value.slice(0, typed.length)), c.value.slice(typed.length));
  else name.textContent = c.value;
  li.append(el("i", "console-option-mark"), name, el("span", "console-option-hint", c.hint), el("span", "console-option-help", c.help));
  return li;
}
