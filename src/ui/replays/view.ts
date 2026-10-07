/**
 * The Replays page's view (docs/plan D23; ui/css/replays.css): the DOM over
 * the menu's live scene, in the kit's print. It prints a state of the model
 * (model.ts) and reports what the pointer does; it decides nothing.
 *
 *   head    the way back, the section's number and name, on a rule
 *   count   how many there are, how many of them kept by hand
 *   rows    the tapes, newest first: what was played and where, how it ended;
 *           under it when, how long, who — and, on the one in focus, what can
 *           be done with it. More than fit scroll, the row in focus kept in view
 *   import  the way to bring a replay file in
 *   help    one line: what was last said, else how tapes are kept here
 *   foot    the keys of the device in hand
 *
 * The page's frame — its side of ink, its column, its head, its rows'
 * viewport, its help and its foot — is the settings page's own
 * (ui/css/settings.css): the two are pages of one manual.
 */
import { el, Writer } from "../dom";
import { keyHint, setFocusMark, textButton } from "../kit/button";
import { KitModal } from "../kit/modal";
import { focusQuietly, type NavDevice } from "../kit/nav";
import { actLabel, actsOf, EMPTY, helpOf, modalView, rowCount, tapeRow, type ListedTape, type ReplaysAction, type ReplaysData, type ReplaysState } from "./model";

export interface ReplaysViewHandlers {
  /** The pointer did something to the page. */
  act(action: ReplaysAction): void;
  /** The way back was clicked. */
  back(): void;
}

export interface ReplaysViewOptions {
  /** Where the way back leads ("Main"), and the section's number there ("§ 04"). */
  readonly back: string;
  readonly mark: string;
}

interface Built {
  readonly node: HTMLElement;
  readonly acts: HTMLButtonElement[];
}

/** The row in focus is kept this far (a share of a row) clear of the viewport's edges. */
const SCROLL_MARGIN = 0.35;
const two = (n: number): string => String(n).padStart(2, "0");

export class ReplaysView {
  readonly root: HTMLElement;
  private readonly count: HTMLElement;
  private readonly body: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly bring: HTMLButtonElement;
  private readonly help: HTMLElement;
  private readonly hints: HTMLElement;
  private readonly modal: KitModal;
  private readonly writer = new Writer();
  private built: Built[] = [];
  private listed = "";
  private device: NavDevice = "keys";
  private scroll = 0;
  private hinted = "";

  constructor(
    parent: HTMLElement,
    private readonly data: ReplaysData,
    opts: ReplaysViewOptions,
    private readonly handlers: ReplaysViewHandlers,
  ) {
    const root = (this.root = el("section", "kit settings replays"));
    root.dataset.ui = "replays";
    root.dataset.nav = this.device;
    root.setAttribute("aria-label", "Replays");
    root.hidden = true;
    const marks = el("div", "settings-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    root.append(el("div", "settings-scrim"), marks);

    const head = el("header", "settings-head settings-rise");
    const back = textButton(opts.back);
    back.classList.add("settings-back");
    back.setAttribute("aria-label", `Back to ${opts.back}`);
    back.addEventListener("click", () => this.handlers.back());
    head.append(back, el("span", "k-label k-label--gold", opts.mark), el("span", "k-label", "Replays"), el("i", "settings-rule"));

    this.count = el("p", "replays-count settings-rise k-label k-label--dim");

    const act = (action: ReplaysAction): void => this.handlers.act(action);
    this.body = el("div", "settings-body replays-body settings-rise");
    this.rows = el("div", "settings-rows replays-rows");
    this.rows.setAttribute("role", "listbox");
    this.bar = el("i", "settings-bar");
    this.empty = el("div", "replays-empty");
    this.empty.append(el("p", "replays-empty-title", EMPTY.title), el("p", "replays-empty-text", EMPTY.text));
    this.empty.hidden = true;
    this.body.append(this.rows, this.bar, this.empty);
    this.body.addEventListener("wheel", (e) => this.scrollTo(this.scroll + e.deltaY), { passive: true });
    // A moving pointer takes the focus (to a tape, and to the action of it under it); a click does it.
    const at = (target: EventTarget | null): { row: number; act?: number } | null => {
      const node = target instanceof Element ? target.closest<HTMLElement>(".replays-row") : null;
      const row = node ? this.built.findIndex((b) => b.node === node) : -1;
      if (row < 0) return null;
      const button = target instanceof Element ? target.closest<HTMLButtonElement>(".replays-act") : null;
      const which = button ? this.built[row]!.acts.indexOf(button) : -1;
      return which >= 0 ? { row, act: which } : { row };
    };
    this.rows.addEventListener("pointermove", (e) => {
      const hit = at(e.target);
      if (hit) act({ type: "point", ...hit });
    });
    this.rows.addEventListener("click", (e) => {
      const hit = at(e.target);
      if (hit) act({ type: "press", ...hit });
    });

    this.bring = textButton("Import a replay file");
    this.bring.classList.add("replays-import", "settings-rise");
    this.bring.dataset.action = "import";
    this.bring.hidden = !data.import;
    this.bring.addEventListener("pointermove", () => act({ type: "point", row: this.built.length }));
    this.bring.addEventListener("click", () => act({ type: "press", row: this.built.length }));

    this.help = el("p", "settings-help replays-help settings-rise");
    const col = el("div", "settings-col replays-col");
    col.append(head, this.count, this.body, this.bring, this.help);

    const foot = el("footer", "settings-foot settings-rise");
    this.hints = el("p", "settings-hints");
    foot.append(el("p", "settings-facts"), this.hints);

    this.modal = new KitModal({ point: (answer) => act({ type: "answer-point", answer }), press: (answer) => act({ type: "answer-press", answer }) });
    root.append(col, foot, this.modal.root);
    parent.append(root);
  }

  render(state: ReplaysState): void {
    const data = this.data;
    const tapes = state.tapes ?? [];
    const grab = this.device !== "pointer";
    this.build(tapes);
    const kept = tapes.filter((t) => t.header.kept).length;
    this.writer.text(this.count, state.tapes === null ? "" : tapes.length === 0 ? "None kept" : `${tapes.length} ${tapes.length === 1 ? "replay" : "replays"}${kept > 0 ? ` · ${kept} kept by hand` : ""} · newest first`);
    const none = state.tapes !== null && tapes.length === 0;
    if (this.empty.hidden === none) this.empty.hidden = !none;
    tapes.forEach((tape, i) => {
      const b = this.built[i]!;
      const on = i === state.focus;
      setFocusMark(b.node, on);
      b.node.setAttribute("aria-selected", String(on));
      // (What a tape's actions are called follows the tape: Keep, or Release.)
      const acts = actsOf(tape, data);
      b.acts.forEach((button, a) => {
        this.writer.text(button, actLabel(acts[a]!, tape, data));
        setFocusMark(button, on && a === state.act);
      });
    });
    const onImport = data.import && state.focus === tapes.length;
    setFocusMark(this.bring, onImport);
    const help = helpOf(state, data);
    this.writer.text(this.help, help.text);
    if (this.help.classList.contains("is-alarm") !== help.alarm) this.help.classList.toggle("is-alarm", help.alarm);
    if (this.root.classList.contains("is-busy") !== state.busy) this.root.classList.toggle("is-busy", state.busy);
    this.modal.render(modalView(state), grab);
    this.root.classList.toggle("is-asking", state.modal !== null);
    if (!state.modal) {
      const node = onImport ? this.bring : this.built[state.focus]?.node;
      if (grab) focusQuietly(node);
      if (!onImport) this.reveal(node);
    }
    this.printHints(state);
  }

  /** The device in hand: its ring and its keys. */
  setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.root.dataset.nav = device;
    this.hinted = "";
  }

  /** The page comes up; `still`: at once, nothing animated (the shot harness). */
  show(still: boolean): void {
    this.root.classList.toggle("is-still", still);
    this.root.hidden = false;
    this.root.dataset.state = "in";
  }

  hide(): void {
    this.root.hidden = true;
    this.root.dataset.state = "out";
  }

  get shown(): boolean {
    return !this.root.hidden;
  }

  dispose(): void {
    this.root.remove();
  }

  /** The tapes' rows, built when the list is another (a tape's own words do not change; what is lit does). */
  private build(tapes: readonly ListedTape[]): void {
    const key = tapes.map((t) => `${t.name}\u0001${t.header.kept ? 1 : 0}`).join("\u0000");
    if (key === this.listed) return;
    this.listed = key;
    this.built = tapes.map((tape, i) => {
      const row = tapeRow(tape);
      const node = el("div", "replays-row");
      node.tabIndex = -1;
      node.dataset.name = tape.name;
      node.setAttribute("role", "option");
      if (row.problem !== "") node.classList.add("is-foreign");
      const title = el("p", "replays-title-line");
      title.append(el("span", "replays-title", row.title));
      if (row.kept) title.append(el("span", "replays-kept k-label k-label--gold", "Kept"));
      const facts = el("p", "replays-facts");
      facts.append(...row.facts.filter((f) => f !== "").map((f) => el("span", "k-label", f)));
      const main = el("div", "replays-main");
      main.append(title, facts);
      const acts = actsOf(tape, this.data).map((a) => {
        const b = el("button", "replays-act k-label", actLabel(a, tape, this.data));
        b.type = "button";
        b.tabIndex = -1;
        b.dataset.action = a;
        return b;
      });
      const line = el("p", "replays-acts");
      line.append(...acts);
      const side = el("div", "replays-side");
      side.append(el("p", "replays-result", row.result), line);
      node.append(el("span", "replays-index k-label", two(i + 1)), main, side);
      return { node, acts };
    });
    this.rows.replaceChildren(...this.built.map((b) => b.node));
    this.scrollTo(this.scroll);
  }

  // ----------------------------------------------------------------- scroll
  /** Bring `node` into the viewport. */
  private reveal(node: HTMLElement | undefined): void {
    if (!node) return this.scrollTo(0);
    const view = Number(this.body.clientHeight) || 0;
    const top = Number(node.offsetTop) || 0;
    const height = Number(node.offsetHeight) || 0;
    const margin = height * SCROLL_MARGIN;
    if (top - margin < this.scroll) this.scrollTo(top - margin);
    else if (top + height + margin > this.scroll + view) this.scrollTo(top + height + margin - view);
    else this.scrollTo(this.scroll);
  }

  /** Turn the page to `to` px, within what there is; the bar at the edge says where it is. */
  private scrollTo(to: number): void {
    const view = Number(this.body.clientHeight) || 0;
    const all = Number(this.rows.scrollHeight) || 0;
    const most = Math.max(0, all - view);
    this.scroll = Math.min(most, Math.max(0, to));
    this.writer.prop(this.rows, "--scroll", `${(-this.scroll).toFixed(1)}px`);
    const over = most > 0;
    this.body.classList.toggle("is-over", over);
    this.body.classList.toggle("is-top", this.scroll <= 0.5);
    this.body.classList.toggle("is-end", this.scroll >= most - 0.5);
    if (!over) return;
    this.writer.prop(this.bar, "--bar-size", (view / all).toFixed(4));
    this.writer.prop(this.bar, "--bar-at", (this.scroll / all).toFixed(4));
  }

  // ------------------------------------------------------------------ hints
  /** The keys of the device in hand, for what is in focus. */
  private printHints(state: ReplaysState): void {
    const tapes = state.tapes ?? [];
    const tape = tapes[state.focus];
    const act = tape ? actLabel(actsOf(tape, this.data)[state.act] ?? "watch", tape, this.data) : "";
    const what = state.modal ? "modal" : tape ? `tape:${act}` : rowCount(state, this.data) > 0 ? "import" : "none";
    const key = `${this.device}:${what}`;
    if (key === this.hinted) return;
    this.hinted = key;
    const pad = this.device === "pad";
    const hints: HTMLElement[] = [];
    if (what === "modal") hints.push(keyHint(pad ? ["D-pad"] : ["left", "right"], "Select"), keyHint([pad ? "A" : "Enter"], "Confirm"), keyHint([pad ? "B" : "Esc"], "Cancel"));
    else {
      if (tapes.length > 0) hints.push(keyHint(pad ? ["D-pad"] : ["up", "down"], "Select"));
      if (tape) hints.push(keyHint(["left", "right"], "Action"), keyHint([pad ? "A" : "Enter"], act), keyHint([pad ? "X" : "Del"], "Delete"));
      else if (what === "import") hints.push(keyHint([pad ? "A" : "Enter"], "Import"));
      hints.push(keyHint([pad ? "B" : "Esc"], "Back"));
    }
    this.hints.replaceChildren(...hints);
  }
}
