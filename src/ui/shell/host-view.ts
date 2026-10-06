/**
 * Host a game, as the main menu prints it (ui/shell/view.ts; host.ts has the
 * draft and its rows): Play's own rows — the map, a row of seats a side, the
 * difficulty, the hour, the weather — the most players, the port on a line
 * to type on, and Host; beside them, in the margin, what the host should
 * know before the game is up: that Windows will ask about its firewall once,
 * and where the address to give is shown. What is wrong with the draft (a
 * port that is none) is said there, in the alarm's colour.
 *
 * Like every part of the menu it prints what it is told and reports the
 * pointer and what is typed; it decides nothing.
 */
import { el } from "../dom";
import { setFocusMark, slabButton } from "../kit/button";
import { KitInput } from "../kit/input";
import { focusQuietly, type NavAction } from "../kit/nav";
import { KitOption } from "../kit/option";
import { HOST_NOTES, type HostDraft, type HostRow } from "./host";
import { RULES_FIELD } from "./rules";
import { RulesColumn } from "./rules-view";

export interface HostPanelHandlers {
  /** The pointer moved over row `row` (the rows, then the port's line, then Host). */
  point(row: number): void;
  /** A click on a row's step back (−1) or on (1). */
  step(row: number, dir: 1 | -1): void;
  /** A click on Host (`row`: its place after the rows and the line). */
  press(row: number): void;
  /** What is typed on the port's line, as it stands. */
  type(text: string): void;
  /** A key of the line that is the menu's: up, down, accept, back. */
  key(action: NavAction): void;
}

export class HostPanel {
  /** The panel's parts, in order: the rows and the line, Host, the margin's notes. */
  readonly parts: HTMLElement[];
  private readonly rows: HTMLElement;
  private readonly port: KitInput;
  private readonly slab: HTMLButtonElement;
  private readonly error: HTMLElement;
  /** The margin's notes, and the rules that take their place there while open (rules-view.ts). */
  private readonly notes: HTMLElement;
  private readonly rules = new RulesColumn();
  private options: KitOption[] = [];
  private fields = "";

  constructor(private readonly handlers: HostPanelHandlers) {
    this.rows = el("div", "shell-rows shell-host-rows");
    this.port = new KitInput({ point: () => handlers.point(this.options.length), change: (text) => handlers.type(text), key: (action) => handlers.key(action) }, 5);
    this.port.root.classList.add("shell-host-port");
    this.slab = slabButton("Host");
    this.slab.classList.add("shell-start", "shell-host-start");
    this.slab.addEventListener("pointermove", () => handlers.point(this.options.length + 1));
    this.slab.addEventListener("click", () => handlers.press(this.options.length + 1));
    const lines = el("div", "shell-host-lines");
    lines.append(this.rows, this.port.root);
    // The margin: what was wrong with the draft, then what a host should know.
    const aside = el("aside", "shell-host-notes");
    this.error = el("p", "shell-host-error");
    this.error.hidden = true;
    aside.append(this.error);
    for (const note of HOST_NOTES) aside.append(el("p", "shell-host-note-title k-label k-label--gold", note.title), el("p", "shell-host-note", note.text));
    this.notes = aside;
    this.parts = [lines, this.slab, aside, this.rules.root];
  }

  /** A line of it has the keyboard: what is typed is its text. */
  get typing(): boolean {
    return this.port.typing;
  }

  /**
   * Print the draft: its rows, the port's line, Host — row `focus` in focus (the rows first, then the line, then
   * Host); `stepped`: the way the row in focus was just stepped; `grab`: what is in focus takes the keyboard too.
   */
  render(draft: HostDraft, rows: readonly HostRow[], focus: number, stepped: 1 | -1 | 0, grab: boolean): void {
    const fields = rows.map((r) => r.field).join(",");
    if (fields !== this.fields) {
      // Another game's rows (their number goes with its sides).
      this.fields = fields;
      this.options = rows.map((_, i) => new KitOption({ point: () => this.handlers.point(i), step: (dir) => this.handlers.step(i, dir) }));
      this.rules.place(this.rows, rows.map((r) => r.field), this.options);
    }
    rows.forEach((r, i) => {
      this.options[i]!.render(r, i === focus ? stepped : 0);
      this.options[i]!.setFocus(i === focus);
    });
    // The rules, open, stand in the margin in the notes' place (what is wrong with the draft is still said there).
    const open = draft.setup.rulesOpen === true;
    this.rules.update(open, this.options[rows.findIndex((r) => r.field === RULES_FIELD)]?.root ?? null, this.options[focus]?.root ?? null);
    this.notes.classList.toggle("is-behind", open);
    this.port.render({ label: "Port", text: draft.port, hint: "4477" });
    // (The line takes the keyboard with the focus whatever device moved it there, as Join a server's do.)
    this.port.setFocus(focus === rows.length, true);
    setFocusMark(this.slab, focus === rows.length + 1);
    if (grab && focus !== rows.length) focusQuietly(focus > rows.length ? this.slab : this.options[focus]?.root);
    if (this.error.textContent !== draft.error) this.error.textContent = draft.error;
    this.error.hidden = draft.error === "";
  }

  /** Another level is up: the line lets go of the keyboard. */
  letGo(): void {
    this.port.setFocus(false, false);
  }
}
