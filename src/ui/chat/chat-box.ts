/**
 * The chat box, bottom left over the vitals (CS's; ui/css/chat.css): the recent lines — each its marks (*DEAD*,
 * *SPEC*, (Team)), its speaker's name in its side's colour, its words — fading once they have stood a while; and,
 * opened (`open`: I to everyone, U to the side), the line being typed, with the history behind it. The model is
 * ui/chat/chat-model.ts; the lines come from the match's server (client/net/chat-inbox.ts).
 *
 * **While a line is typed the game gets no key**, as under the console (ui/console/console.ts): the game's devices are
 * held (`Input.hold`), and the keys are heard here first — in the capture phase, at the window — and stop here. The
 * line is a real text field (typing, the caret, a paste are the browser's); Enter sends it, Escape lets it go. The key
 * that opened the box, still held, types nothing: its repeats are dropped until a key is pressed afresh.
 */
import type { ChatInbox } from "../../client/net/chat-inbox";
import type { ListenTarget } from "../../core/scope";
import { CHAT_TEXT_MOST } from "../../net/protocol";
import { el, safeCssColor } from "../dom";
import { cancelChat, editChat, linePrefix, lineText, openChat, shownLines, SHUT, submitChat, type ChatMode, type ChatState, type HeldLine } from "./chat-model";

export interface ChatBoxOptions {
  /** The lines that come, and the way to say one. */
  readonly inbox: ChatInbox;
  /** A side's colour on the HUD (null: none). */
  readonly colorOf: (side: number) => string | null;
  /** Hold the game's devices while a line is typed (core/input.ts `Input.hold`): the way to let go. Absent: nothing to hold. */
  readonly hold?: () => () => void;
  /** What the keys are heard on (the window). */
  readonly target?: ListenTarget | null;
}

export class ChatBox {
  readonly root: HTMLElement;
  private readonly list: HTMLOListElement;
  private readonly entry: HTMLElement;
  private readonly to: HTMLElement;
  readonly input: HTMLInputElement;
  private state: ChatState = SHUT;
  /** The lines held, the newest last, with when each came (s of the box's clock). */
  private readonly held: HeldLine[] = [];
  private readonly rows = new Map<HeldLine, HTMLElement>();
  /** The inbox's count of lines at the last look. */
  private seen = 0;
  /** Seconds of real time the box has run. */
  private time = 0;
  /** Lets go of the devices held while a line is typed. */
  private release: (() => void) | null = null;
  /** A key has been pressed afresh since the box opened (until then a held key's repeats type nothing). */
  private fresh = false;
  private readonly target: ListenTarget | null;

  constructor(
    mount: HTMLElement,
    private readonly o: ChatBoxOptions,
  ) {
    this.root = el("section", "chat");
    this.root.setAttribute("aria-label", "Chat");
    this.list = el("ol", "chat-lines");
    this.list.setAttribute("aria-live", "polite");
    this.entry = el("div", "chat-entry");
    this.to = el("span", "chat-to");
    this.input = el("input", "chat-input");
    this.input.type = "text";
    this.input.maxLength = CHAT_TEXT_MOST;
    this.input.spellcheck = false;
    this.input.autocomplete = "off";
    this.input.setAttribute("aria-label", "Chat message");
    this.input.addEventListener("input", this.onInput);
    this.entry.append(this.to, this.input);
    this.entry.hidden = true;
    this.root.append(this.list, this.entry);
    mount.append(this.root);
    this.target = o.target === undefined ? (typeof window === "undefined" ? null : window) : o.target;
    this.target?.addEventListener("keydown", this.onKeyDown as EventListener, true);
  }

  /** To whom the line being typed goes (null: the box is shut). */
  get mode(): ChatMode | null {
    return this.state.open;
  }

  get draft(): string {
    return this.state.draft;
  }

  /** Open the box to `mode`: the devices are held, the line has the keyboard. */
  open(mode: ChatMode): void {
    const was = this.state.open;
    this.state = openChat(this.state, mode);
    if (!was) {
      this.release = this.o.hold?.() ?? null;
      this.fresh = false;
    }
    this.input.value = this.state.draft;
    this.paint();
    this.input.focus({ preventScroll: true });
  }

  /** Put `text` in the line, as typed (a scenario's hand). */
  type(text: string): void {
    this.state = editChat(this.state, text);
    this.input.value = this.state.draft;
  }

  /** Enter: what was typed is said, and the box shuts. */
  send(): void {
    const { state, say } = submitChat(this.state);
    if (say) this.o.inbox.say(say.text, say.team);
    this.shut(state);
  }

  /** Escape (or a menu over the match): the line is let go, and the box shuts. */
  cancel(): void {
    if (this.state.open) this.shut(cancelChat());
  }

  /** Once a frame: the new lines taken, the clock moved on `dt` seconds of real time, the lines drawn. */
  update(dt: number): void {
    this.time += dt;
    const inbox = this.o.inbox;
    if (inbox.count !== this.seen) {
      for (const line of inbox.since(this.seen)) this.held.push({ line, at: this.time });
      this.seen = inbox.count;
      if (this.held.length > inbox.lines.length) this.held.splice(0, this.held.length - inbox.lines.length);
    }
    this.draw();
  }

  /** The lines drawn now, as plain text (the debug harness's). */
  shownText(): string[] {
    return shownLines(this.held, this.time, this.state.open !== null).map((l) => lineText(l.held.line));
  }

  dispose(): void {
    this.cancel();
    this.target?.removeEventListener("keydown", this.onKeyDown as EventListener, true);
    this.root.remove();
  }

  private shut(state: ChatState): void {
    this.state = state;
    this.release?.();
    this.release = null;
    this.input.value = "";
    this.input.blur();
    if (typeof document !== "undefined") document.getElementById("view")?.focus({ preventScroll: true });
    this.paint();
  }

  /** The box's own look: open or shut, to whom. */
  private paint(): void {
    const open = this.state.open;
    this.root.classList.toggle("is-open", open !== null);
    this.root.classList.toggle("is-team", open === "team");
    this.entry.hidden = open === null;
    this.to.textContent = open === "team" ? "Team" : "All";
    this.draw();
  }

  private draw(): void {
    const shown = shownLines(this.held, this.time, this.state.open !== null);
    const keep = new Set(shown.map((l) => l.held));
    for (const [held, node] of this.rows) {
      if (keep.has(held)) continue;
      node.remove();
      this.rows.delete(held);
    }
    for (const { held, opacity } of shown) {
      let node = this.rows.get(held);
      if (!node) {
        node = this.row(held);
        this.rows.set(held, node);
        this.list.append(node);
      }
      node.style.opacity = opacity < 1 ? opacity.toFixed(2) : "";
    }
  }

  /** A line's row: its marks, its speaker in its side's colour, its words — every piece as text. */
  private row(held: HeldLine): HTMLElement {
    const l = held.line;
    const li = el("li", `chat-line chat-line--${l.from}${l.team ? " is-team" : ""}${l.dead || l.spec ? " is-dead" : ""}`);
    if (l.from === "notice") {
      li.append(el("span", "chat-text", l.text));
      return li;
    }
    const prefix = linePrefix(l);
    if (prefix) li.append(el("span", "chat-mark", prefix.trimEnd()));
    const name = el("span", "chat-name", l.name);
    const color = l.from === "player" ? safeCssColor(this.o.colorOf(l.side)) : null;
    if (color) name.style.setProperty("--team", color);
    li.append(name, el("span", "chat-colon", ":"), el("span", "chat-text", l.text));
    return li;
  }

  private onInput = (): void => {
    this.state = editChat(this.state, this.input.value);
    if (this.input.value !== this.state.draft) this.input.value = this.state.draft;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.state.open) return;
    // The box's key: nobody else on the page hears it (the console's own key is heard before this, and is the console's).
    e.stopImmediatePropagation();
    // (The key that opened the box, still held, types nothing.)
    if (e.repeat && !this.fresh) return void e.preventDefault();
    this.fresh = true;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === "Escape") {
      e.preventDefault();
      this.cancel();
    } else if (e.code === "Enter" || e.code === "NumpadEnter") {
      e.preventDefault();
      this.send();
    } else if (e.code === "Tab") e.preventDefault();
    // Whatever is typed is typed into the line, wherever the focus had gone.
    else if (typeof document !== "undefined" && document.activeElement !== this.input) this.input.focus({ preventScroll: true });
  };
}
