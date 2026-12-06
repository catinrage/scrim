/**
 * The pause menu's view (docs/plan/milestones/shell.md SH.6; ui/css/pause.css):
 * a page of the main menu's field manual over the frame the match paused on,
 * which the game's own post chain has taken out of focus and dimmed
 * (PostParams.hold) — no grey sheet. It prints a state of the model (model.ts)
 * with the kit's list and reports the pointer; it decides nothing.
 *
 *   section   "Paused", on a rule
 *   where     the game in small print, the place in the display face
 *   list      Resume · Settings · Restart · Main menu · Quit
 *   blurb     one line for the entry in focus
 *   hosting   in a game the page hosts: the addresses to give (ui/pause/hosting.ts), at the right
 *   foot      the keys of the device in hand
 */
import { el, Writer } from "../dom";
import { keyHint } from "../kit/button";
import { KitList } from "../kit/list";
import type { NavDevice } from "../kit/nav";
import { HostingBlock, type HostingView } from "./hosting";
import type { PauseAction, PauseEntry, PauseState } from "./model";

export interface PauseViewOptions {
  /** The map's name, and the game played on it. */
  readonly place: string;
  readonly game: string;
  /** The game is one the page hosts: the addresses to give (absent: it hosts none). */
  readonly hosting?: HostingView;
  /** The match is live on a server (hosted or remote): shows "Match live" instead of "Paused". */
  readonly live?: boolean;
}

const two = (n: number): string => String(n).padStart(2, "0");

export class PauseView {
  readonly root: HTMLElement;
  private readonly list: KitList;
  private readonly blurb: HTMLElement;
  private readonly hints: HTMLElement;
  /** The addresses to give, in a game the page hosts: they take the focus after the entries. */
  private readonly hosting: HostingBlock | null;
  private readonly writer = new Writer();
  private device: NavDevice = "keys";
  private hinted = "";

  constructor(
    parent: HTMLElement,
    private readonly entries: readonly PauseEntry[],
    opts: PauseViewOptions,
    act: (action: PauseAction) => void,
  ) {
    const heading = opts.live === true || opts.hosting !== undefined ? "Match live" : "Paused";
    const root = (this.root = el("section", "kit pause"));
    root.dataset.ui = "pause";
    root.dataset.nav = this.device;
    root.setAttribute("aria-label", heading);
    root.hidden = true;
    const marks = el("div", "pause-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    root.append(el("div", "pause-scrim"), marks);

    const section = el("div", "pause-section pause-rise");
    const headingEl = el("span", "k-label", heading);
    headingEl.dataset.ui = "pause-heading";
    section.append(el("span", "k-label k-label--gold", "§"), headingEl, el("i", "pause-rule"));
    const where = el("div", "pause-where pause-rise");
    const game = el("p", "pause-game k-label k-label--gold", opts.game);
    game.dataset.ui = "mode-name";
    const place = el("p", "pause-place", opts.place);
    place.dataset.ui = "map-name";
    where.append(game, place);

    this.list = new KitList("pause-list", { point: (row) => act({ type: "point", row }), press: (row) => act({ type: "press", row }) });
    this.list.setItems(entries.map((e, i) => ({ index: two(i + 1), label: e.label })));
    // (Each entry says what it is, for the scenarios and a reader: its action.)
    this.list.root.querySelectorAll<HTMLElement>(".k-entry").forEach((b, i) => (b.dataset.action = entries[i]!.id));
    this.list.root.classList.add("pause-rise");
    this.blurb = el("p", "pause-blurb pause-rise");
    const col = el("div", "pause-col");
    col.append(section, where, this.list.root, this.blurb);

    const n = entries.length;
    this.hosting = opts.hosting && (opts.hosting.addresses.length > 0 || opts.hosting.publicAddress !== undefined) ? new HostingBlock(opts.hosting, { point: (i) => act({ type: "point", row: n + i }), press: (i) => act({ type: "press", row: n + i }) }) : null;
    const foot = el("footer", "pause-foot pause-rise");
    this.hints = el("p", "pause-hints");
    foot.append(this.hints);
    root.append(col, ...(this.hosting ? [this.hosting.root] : []), foot);
    parent.append(root);
  }

  /** The rows that take the focus after the entries: the addresses of a game the page hosts. */
  get extras(): number {
    return this.hosting?.count ?? 0;
  }

  /** Address `index` beside the list was copied (`ok`: the clipboard took it): its row says so. */
  copied(index: number, ok: boolean): void {
    this.hosting?.copied(index, ok);
  }

  render(state: PauseState): void {
    const grab = !this.root.hidden && this.device !== "pointer";
    const n = this.entries.length;
    // The focus is on an entry, or — in a game the page hosts — on an address beside the list.
    const away = state.focus >= n;
    this.root.classList.toggle("is-away", away);
    this.list.setFocus(away ? -1 : state.focus, grab && !away);
    this.hosting?.setFocus(away ? state.focus - n : -1, grab);
    this.writer.text(this.blurb, away ? "Copy this address, and send it to a friend." : (this.entries[state.focus]?.blurb ?? ""));
    this.printHints(away);
  }

  setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.root.dataset.nav = device;
    this.printHints();
  }

  /** The menu comes up; `still`: at once, nothing animated (the shot harness). */
  show(still: boolean): void {
    this.root.classList.toggle("is-still", still);
    this.root.hidden = false;
    this.root.dataset.state = "in";
    // (What was copied the last time the menu was up is no longer said.)
    this.hosting?.copied(null);
  }

  hide(): void {
    this.root.hidden = true;
    this.root.dataset.state = "out";
  }

  get shown(): boolean {
    return !this.root.hidden;
  }

  private printHints(away = false): void {
    const key = `${this.device}:${away}`;
    if (this.hinted === key) return;
    this.hinted = key;
    const pad = this.device === "pad";
    this.hints.replaceChildren(keyHint(pad ? ["D-pad"] : ["up", "down"], "Select"), keyHint([pad ? "A" : "Enter"], away ? "Copy" : "Confirm"), keyHint([pad ? "B" : "Esc"], "Resume"));
  }
}
