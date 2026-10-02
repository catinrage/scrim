/**
 * The UI kit's confirm (overlays.css `.k-modal`): a question over the
 * screen, which steps back behind a sheet of ink — what is asked in the
 * display face, one line under it, and its answers as plates in a row, the
 * one in focus in gold. It shows what it is told (`render`; null: nothing is
 * asked) and reports the pointer: over an answer, a click on one. The screen
 * that asks keeps which answer has the focus, as it keeps every focus.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";
import { focusQuietly } from "./nav";

export interface ModalAnswer {
  readonly id: string;
  readonly label: string;
}

export interface ModalView {
  /** Small print over the question: "Controls". */
  readonly note: string;
  readonly title: string;
  readonly text: string;
  readonly answers: readonly ModalAnswer[];
  /** The answer in focus. */
  readonly focus: number;
  /** A warning (a key taken from another action): the stroke beside it is the alarm's. */
  readonly alarm?: boolean;
}

export interface ModalHandlers {
  point(answer: number): void;
  press(answer: number): void;
}

export class KitModal {
  readonly root: HTMLElement;
  private readonly note: HTMLElement;
  private readonly title: HTMLElement;
  private readonly text: HTMLElement;
  private readonly row: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  private labels = "";

  constructor(private readonly handlers: ModalHandlers) {
    this.root = el("div", "k-modal");
    this.root.hidden = true;
    this.root.setAttribute("role", "alertdialog");
    this.root.setAttribute("aria-modal", "true");
    const card = el("div", "k-modal-card");
    this.note = el("p", "k-modal-note k-label k-label--gold");
    this.title = el("h2", "k-modal-title");
    this.text = el("p", "k-modal-text");
    this.row = el("div", "k-modal-answers");
    card.append(this.note, this.title, this.text, this.row);
    this.root.append(card);
    this.row.addEventListener("pointermove", (e) => {
      const i = this.at(e.target);
      if (i >= 0) this.handlers.point(i);
    });
    this.row.addEventListener("click", (e) => {
      const i = this.at(e.target);
      if (i >= 0) this.handlers.press(i);
    });
  }

  /** Is a question up? */
  get open(): boolean {
    return !this.root.hidden;
  }

  /** Ask `view` (null: nothing — the sheet goes); `grab`: the answer in focus takes the keyboard's focus too. */
  render(view: ModalView | null, grab = true): void {
    if (this.root.hidden !== (view === null)) this.root.hidden = view === null;
    if (!view) return;
    this.root.classList.toggle("is-alarm", view.alarm === true);
    if (this.note.textContent !== view.note) this.note.textContent = view.note;
    if (this.title.textContent !== view.title) this.title.textContent = view.title;
    if (this.text.textContent !== view.text) this.text.textContent = view.text;
    const labels = view.answers.map((a) => a.label).join("\u0000");
    if (labels !== this.labels) {
      this.labels = labels;
      this.buttons = view.answers.map((a) => {
        const b = el("button", "k-plate", a.label);
        b.type = "button";
        b.tabIndex = -1;
        b.dataset.answer = a.id;
        return b;
      });
      this.row.replaceChildren(...this.buttons);
    }
    this.buttons.forEach((b, i) => setFocusMark(b, i === view.focus));
    if (grab) focusQuietly(this.buttons[view.focus]);
  }

  private at(target: EventTarget | null): number {
    const b = target instanceof Element ? target.closest<HTMLButtonElement>(".k-plate") : null;
    return b ? this.buttons.indexOf(b) : -1;
  }
}
