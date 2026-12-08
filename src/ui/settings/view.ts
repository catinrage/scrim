/**
 * The settings page's view (shell.md SH.4; ui/css/settings.css): the DOM over
 * the live scene, in the kit's print. It prints a state of the model
 * (model.ts) with the kit's parts (ui/kit: tabs, fields, key slots, the
 * confirm) and reports what the pointer does; it decides nothing.
 *
 *   head    the way back, the section's number and name, on a rule
 *   tabs    Video · Audio · Controls · Game · Accessibility
 *   rows    the open tab's settings, each on a line, under their headings;
 *           more than fit scroll, the row in focus kept in view
 *   help    one line for what is in focus
 *   foot    on Video, the GPU in small print; the keys of the device in hand
 *
 * A tab's rows are built the first time it is opened and kept: only what a
 * state changes is written.
 */
import type { Bindings } from "../../core/bindings";
import { el, Writer } from "../dom";
import { keyHint, setFocusMark, textButton } from "../kit/button";
import { KitField } from "../kit/field";
import { KitInput } from "../kit/input";
import { KitKeys } from "../kit/keys";
import { KitModal } from "../kit/modal";
import { focusQuietly, type NavDevice } from "../kit/nav";
import { KitTabs } from "../kit/tabs";
import { focusOf, helpOf, modalView, TABS, type SettingsAction, type SettingsData, type SettingsState } from "./model";
import { bindViews, fieldKind, fieldView, slotViews, type SettingsRow } from "./rows";
import { BindList } from "./bind-list";

export interface SettingsViewHandlers {
  /** The pointer did something to the page. */
  act(action: SettingsAction): void;
  /** The way back was clicked. */
  back(): void;
}

export interface SettingsViewOptions {
  /** Where the way back leads: "Main", "Paused". */
  readonly back: string;
  /** The section's number in the screen it belongs to: "§ 03". */
  readonly mark: string;
}

/** A row as it is built: its element, and how it is printed. */
interface Built {
  readonly row: SettingsRow;
  readonly node: HTMLElement;
  /** The heading over it (its group's, where the group changes). */
  readonly heading: HTMLElement | null;
  readonly field?: KitField;
  readonly input?: KitInput;
  readonly keys?: KitKeys;
  readonly binds?: BindList;
  readonly label?: HTMLElement;
  readonly actionButton?: HTMLButtonElement;
  readonly actionStatus?: HTMLElement;
  readonly actionLink?: HTMLAnchorElement;
}

/** The row in focus is kept this far (px share of a row) clear of the viewport's edges. */
const SCROLL_MARGIN = 0.6;

const two = (n: number): string => String(n).padStart(2, "0");

export class SettingsView {
  readonly root: HTMLElement;
  private readonly tabs: KitTabs;
  private readonly body: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly help: HTMLElement;
  private readonly facts: HTMLElement;
  private readonly hints: HTMLElement;
  private readonly modal: KitModal;
  private readonly built = new Map<number, Built[]>();
  private readonly writer = new Writer();
  private device: NavDevice = "keys";
  private tab = -1;
  private scroll = 0;
  private hinted = "";

  constructor(
    parent: HTMLElement,
    private readonly data: SettingsData,
    opts: SettingsViewOptions,
    private readonly handlers: SettingsViewHandlers,
  ) {
    const root = (this.root = el("section", "kit settings"));
    root.dataset.ui = "settings";
    root.dataset.nav = this.device;
    root.setAttribute("aria-label", "Settings");
    root.hidden = true;
    const marks = el("div", "settings-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    root.append(el("div", "settings-scrim"), marks);

    const head = el("header", "settings-head settings-rise");
    const back = textButton(opts.back);
    back.classList.add("settings-back");
    back.setAttribute("aria-label", `Back to ${opts.back}`);
    back.addEventListener("click", () => this.handlers.back());
    head.append(back, el("span", "k-label k-label--gold", opts.mark), el("span", "k-label", "Settings"), el("i", "settings-rule"));

    const act = (action: SettingsAction): void => this.handlers.act(action);
    this.tabs = new KitTabs({ press: (tab) => act({ type: "tab", tab }) });
    this.tabs.setTabs(data.tabs.map((t, i) => ({ index: two(i + 1), label: t.title })));
    this.tabs.root.classList.add("settings-tabs", "settings-rise");

    this.body = el("div", "settings-body settings-rise");
    this.rows = el("div", "settings-rows");
    this.bar = el("i", "settings-bar");
    this.body.append(this.rows, this.bar);
    // The wheel turns the page for the pointer; the keyboard's and the gamepad's focus brings its row into view itself.
    this.body.addEventListener("wheel", (e) => this.scrollBy(e.deltaY), { passive: true });

    this.help = el("p", "settings-help settings-rise");
    const col = el("div", "settings-col");
    col.append(head, this.tabs.root, this.body, this.help);

    // The foot, as the menu's: small print at the left (on Video: what draws the picture), the keys at the right.
    const foot = el("footer", "settings-foot settings-rise");
    this.facts = el("p", "settings-facts");
    this.hints = el("p", "settings-hints");
    foot.append(this.facts, this.hints);

    this.modal = new KitModal({ point: (answer) => act({ type: "answer-point", answer }), press: (answer) => act({ type: "answer-press", answer }) });
    root.append(col, foot, this.modal.root);
    parent.append(root);
  }

  /** Print `state`; `stepped`: the way the row in focus was just stepped (its value slides in from there). */
  render(state: SettingsState, stepped: 1 | -1 | 0 = 0): void {
    const data = this.data;
    const focus = focusOf(state);
    const grab = this.device !== "pointer";
    if (state.tab !== this.tab) this.open(state.tab);
    this.tabs.setActive(state.tab, focus === TABS);
    const built = this.rowsOf(state.tab);
    let bindings: Bindings | null = null;
    built.forEach((b, i) => {
      const on = i === focus;
      if (b.field && b.row.kind === "field") {
        b.field.render(fieldView(b.row.def, data.get(b.row.def.id), data.get), on ? stepped : 0);
        b.field.setFocus(on);
      } else if (b.input && b.row.kind === "text") {
        // A line takes the keyboard with the focus, whatever device moved it there; what it holds is set as it is typed.
        b.input.render({ label: b.row.def.label, text: String(data.get(b.row.def.id)), hint: String(b.row.def.default) });
        b.input.setFocus(on, !state.modal);
        b.node.classList.toggle("is-changed", data.get(b.row.def.id) !== b.row.def.default);
      } else if (b.keys && b.row.kind === "keys") {
        bindings ??= data.bindings();
        const capturing = state.capture?.row === i;
        b.keys.render(slotViews(b.row.def, bindings, on ? (capturing ? state.capture!.slot : state.slot) : -1, capturing));
        setFocusMark(b.node, on);
        b.node.classList.toggle("is-changed", data.get(b.row.def.id) !== b.row.def.default);
        b.node.classList.toggle("is-capture", capturing);
      } else if (b.binds && b.row.kind === "binds") {
        const value = data.get(b.row.def.id);
        b.binds.render(bindViews(value, on ? state.slot : -1));
        setFocusMark(b.node, on);
        b.node.classList.toggle("is-changed", value !== b.row.def.default);
      } else if (b.actionButton) {
        setFocusMark(b.actionButton, on);
      } else setFocusMark(b.node, on);
    });
    this.writer.text(this.help, helpOf(state, data));
    this.modal.render(modalView(state, data), grab);
    this.root.classList.toggle("is-asking", state.modal !== null);
    if (grab && !state.modal) {
      const at = built[focus];
      focusQuietly(focus === TABS ? this.tabs.root : (at?.keys?.slot(state.slot) ?? at?.actionButton ?? at?.node));
      this.reveal(at?.node, at?.heading);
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

  /** Set inline feedback text (and optional external follow-up link) beside a one-shot action row. */
  setActionStatus(id: string, text: string, alarm = false, link?: { readonly label: string; readonly href: string }, tooltip?: string): void {
    for (const rows of this.built.values()) {
      for (const b of rows) {
        if (b.row.kind === "action" && b.row.id === id && b.actionStatus) {
          b.actionStatus.textContent = text;
          b.actionStatus.title = tooltip ?? text;
          b.actionStatus.classList.toggle("is-alarm", alarm);
          if (b.actionLink) {
            if (link) {
              b.actionLink.textContent = link.label;
              b.actionLink.href = link.href;
              b.actionLink.hidden = false;
            } else {
              b.actionLink.textContent = "";
              b.actionLink.hidden = true;
            }
          }
        }
      }
    }
  }

  /** The small print at the foot of the Video tab: the GPU, its backend, what is drawn (ui/settings/gpu.ts). */
  setFacts(lines: readonly string[]): void {
    const text = lines.join("|");
    if (this.facts.dataset.facts === text) return;
    this.facts.dataset.facts = text;
    this.facts.replaceChildren(...lines.map((l) => el("span", "k-label", l)));
  }

  /** The page comes up; `still`: at once, nothing animated (the shot harness). */
  show(still: boolean): void {
    this.root.classList.toggle("is-still", still);
    this.root.hidden = false;
    this.root.dataset.state = "in";
    this.tabs.place();
  }

  hide(): void {
    this.root.hidden = true;
    this.root.dataset.state = "out";
  }

  get shown(): boolean {
    return !this.root.hidden;
  }

  /** A line of the tab shown has the keyboard: what is typed is the line's, not the page's keys nor the game's. */
  get typing(): boolean {
    return this.tab >= 0 && this.rowsOf(this.tab).some((b) => b.input?.typing === true);
  }

  dispose(): void {
    this.root.remove();
  }

  /** The open tab's rows in the viewport, from the top. */
  private open(tab: number): void {
    this.tab = tab;
    this.root.dataset.tab = this.data.tabs[tab]?.id ?? "";
    const built = this.rowsOf(tab);
    this.rows.replaceChildren(...built.flatMap((b) => (b.heading ? [b.heading, b.node] : [b.node])));
    this.facts.classList.toggle("is-off", this.data.tabs[tab]?.id !== "video");
    this.scrollTo(0);
  }

  private rowsOf(tab: number): Built[] {
    let built = this.built.get(tab);
    if (!built) {
      let group = "";
      built = this.data.rows(tab).map((row, i) => {
        const at = row.kind === "reset" ? "" : row.kind === "action" ? row.group : row.def.group;
        const heading = at !== "" && at !== group ? el("p", "settings-group k-label k-label--gold", at) : null;
        group = at;
        return this.build(row, i, heading);
      });
      this.built.set(tab, built);
    }
    return built;
  }

  private build(row: SettingsRow, i: number, heading: HTMLElement | null): Built {
    const act = (action: SettingsAction): void => this.handlers.act(action);
    if (row.kind === "field") {
      const field = new KitField(fieldKind(row.def), {
        point: () => act({ type: "point", row: i }),
        step: (dir) => act({ type: "step", row: i, dir }),
        press: () => act({ type: "press", row: i }),
        drag: (fraction) => act({ type: "drag", row: i, fraction }),
      });
      field.root.dataset.setting = row.def.id;
      return { row, node: field.root, heading, field };
    }
    if (row.kind === "text") {
      const input = new KitInput(
        { point: () => act({ type: "point", row: i }), change: (text) => act({ type: "type", row: i, text }), key: (action) => act({ type: "nav", action }) },
        row.def.maxLength,
      );
      input.root.classList.add("settings-line");
      input.root.dataset.setting = row.def.id;
      return { row, node: input.root, heading, input };
    }
    if (row.kind === "keys") {
      const node = el("div", "k-field k-field--keys");
      node.dataset.setting = row.def.id;
      node.tabIndex = -1;
      const head = el("span", "k-field-label k-label");
      head.append(el("span", "", row.def.label));
      const keys = new KitKeys(3, {
        point: (slot) => act({ type: "point", row: i, slot }),
        press: (slot) => act({ type: "press", row: i, slot }),
        clear: (slot) => act({ type: "clear", row: i, slot }),
      });
      node.append(head, keys.root);
      node.addEventListener("pointermove", (e) => {
        // (Over a slot, the slot says so itself.)
        if (!(e.target instanceof Element && e.target.closest(".k-slot"))) act({ type: "point", row: i });
      });
      return { row, node, heading, keys };
    }
    if (row.kind === "binds") {
      const binds = new BindList(row.def.label, { point: (slot) => act({ type: "point", row: i, slot }), remove: (slot) => act({ type: "clear", row: i, slot }) });
      binds.root.dataset.setting = row.def.id;
      return { row, node: binds.root, heading, binds };
    }
    if (row.kind === "action") {
      const node = el("div", "settings-action-row");
      const btn = el("button", "k-text settings-action", row.label);
      (btn as HTMLButtonElement).type = "button";
      btn.tabIndex = -1;
      btn.dataset.action = row.id;
      btn.addEventListener("pointermove", () => act({ type: "point", row: i }));
      btn.addEventListener("click", () => act({ type: "press", row: i }));
      const status = el("span", "settings-action-status k-label");
      const link = el("a", "settings-action-link k-label") as HTMLAnchorElement;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.hidden = true;
      node.append(btn, status, link);
      return { row, node, heading, actionButton: btn as HTMLButtonElement, actionStatus: status, actionLink: link };
    }
    const node = el("button", "k-text settings-reset", row.label);
    (node as HTMLButtonElement).type = "button";
    node.tabIndex = -1;
    node.dataset.action = "reset";
    node.addEventListener("pointermove", () => act({ type: "point", row: i }));
    node.addEventListener("click", () => act({ type: "press", row: i }));
    return { row, node, heading };
  }

  // ----------------------------------------------------------------- scroll
  /** Bring `node` (and the heading over it) into the viewport. */
  private reveal(node: HTMLElement | undefined, heading: HTMLElement | null | undefined): void {
    if (!node) return this.scrollTo(0);
    const view = Number(this.body.clientHeight) || 0;
    const top = Number((heading ?? node).offsetTop) || 0;
    const bottom = (Number(node.offsetTop) || 0) + (Number(node.offsetHeight) || 0);
    const margin = (Number(node.offsetHeight) || 0) * SCROLL_MARGIN;
    // (Turned by the keyboard or the gamepad, the page stops with a whole row at its top: never one cut through its print.)
    if (top - margin < this.scroll) this.scrollTo(this.rowEdge(top - margin, -1));
    else if (bottom + margin > this.scroll + view) this.scrollTo(this.rowEdge(bottom + margin - view, 1));
    else this.scrollTo(this.scroll);
  }

  /** The top of the row (or heading) nearest `to`, at or past it the way the page is turned (`dir`); `to` itself where there is none. */
  private rowEdge(to: number, dir: 1 | -1): number {
    let best = dir > 0 ? Number.POSITIVE_INFINITY : 0;
    for (const b of this.rowsOf(this.tab)) {
      for (const node of [b.heading, b.node]) {
        if (!node) continue;
        const at = Number(node.offsetTop) || 0;
        if (dir > 0 ? at >= to - 0.5 && at < best : at <= to + 0.5 && at > best) best = at;
      }
    }
    return Number.isFinite(best) ? best : to;
  }

  private scrollBy(delta: number): void {
    this.scrollTo(this.scroll + delta);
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
  private printHints(state: SettingsState): void {
    const row = this.data.rows(state.tab)[focusOf(state)];
    const what = state.capture ? "capture" : state.modal ? "modal" : !row ? "tabs" : row.kind === "field" ? "field" : row.kind;
    const key = `${this.device}:${what}`;
    if (key === this.hinted) return;
    this.hinted = key;
    const pad = this.device === "pad";
    const hints: HTMLElement[] = [];
    if (what === "capture") hints.push(keyHint([], "Press a key, a button or the wheel"), keyHint(["Esc"], "Cancel"));
    else if (what === "modal") hints.push(keyHint(pad ? ["D-pad"] : ["left", "right"], "Select"), keyHint([pad ? "A" : "Enter"], "Confirm"), keyHint([pad ? "B" : "Esc"], "Cancel"));
    else {
      hints.push(keyHint(pad ? ["D-pad"] : ["up", "down"], "Select"));
      if (what === "field" || what === "tabs") hints.push(keyHint(pad && what === "field" ? ["D-pad"] : ["left", "right"], what === "tabs" ? "Tab" : "Change"));
      if (what === "keys") hints.push(keyHint([pad ? "A" : "Enter"], "Rebind"), keyHint([pad ? "X" : "Del"], "Clear"));
      if (what === "binds") hints.push(keyHint(pad ? ["D-pad"] : ["left", "right"], "Select"), keyHint([pad ? "X" : "Del"], "Remove"));
      if (what === "reset") hints.push(keyHint([pad ? "A" : "Enter"], "Reset"));
      if (what === "action") hints.push(keyHint([pad ? "A" : "Enter"], "Run"));
      if (what === "text") hints.push(keyHint([], "Type"));
      if (what === "field" || what === "keys" || what === "binds") hints.push(keyHint([pad ? "Y" : "R"], what === "binds" ? "Remove all" : "Default"));
      hints.push(keyHint([pad ? "B" : "Esc"], "Back"));
    }
    this.hints.replaceChildren(...hints);
    // The keys that turn the tabs stand at the tabs themselves.
    if (pad) this.tabs.setKeys("LB", "RB");
    else this.tabs.setKeys("Q", "E");
  }
}
