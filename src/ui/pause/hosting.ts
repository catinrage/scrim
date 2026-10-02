/**
 * The addresses to give, in the pause menu of a game this page hosts
 * (docs/plan D21: players connect by address — no list of servers; M9): this
 * machine's addresses on its networks, each with the game's port, as a friend
 * types it under Join a server; a row copies its address; and one sentence
 * on what playing over the internet needs. The rows take the menu's focus
 * after its entries (ui/pause/model.ts), so every device reaches them.
 *
 * It shows what it is told and reports the pointer, like every part of the
 * kit; `copyText` is the page's way to the clipboard.
 */
import { el } from "../dom";
import { setFocusMark } from "../kit/button";
import { focusQuietly } from "../kit/nav";

/** What the block shows: the addresses to give, each with its port (the likeliest first), and the port. */
export interface HostingView {
  readonly addresses: readonly string[];
  readonly port: number;
}

/** The most addresses shown: a machine with more adapters than that has its likeliest first. */
export const ADDRESSES_SHOWN = 4;

/** The one sentence on the internet: the game's port carries a WebSocket (TCP) and the datagrams of each link's unreliable lane (UDP, the same number: net/lane.ts); a link whose datagrams do not get through plays on the WebSocket alone. */
export const internetNote = (port: number): string => `Over the internet, friends need your public address, and port ${port} (TCP and UDP) forwarded to this PC on your router. With TCP alone the game still plays.`;

export interface HostingHandlers {
  /** The pointer moved over address `index`. */
  point(index: number): void;
  /** A click on address `index`: copy it. */
  press(index: number): void;
}

export class HostingBlock {
  readonly root: HTMLElement;
  private readonly rows: HTMLButtonElement[];
  private readonly marks: HTMLElement[] = [];

  constructor(view: HostingView, handlers: HostingHandlers) {
    this.root = el("aside", "pause-host pause-rise");
    this.root.dataset.ui = "hosting";
    const head = el("div", "pause-host-head");
    head.append(el("span", "k-label k-label--gold", "§"), el("span", "k-label", "Hosting"), el("i", "pause-rule"));
    const addresses = view.addresses.slice(0, ADDRESSES_SHOWN);
    this.rows = addresses.map((address, i) => {
      const row = el("button", "pause-host-row");
      row.type = "button";
      row.tabIndex = -1;
      row.dataset.address = address;
      const mark = el("span", "pause-host-copy k-label", "Copy");
      this.marks.push(mark);
      row.append(el("span", "pause-host-address", address), mark);
      row.addEventListener("pointermove", () => handlers.point(i));
      row.addEventListener("click", () => handlers.press(i));
      return row;
    });
    this.root.append(head, el("p", "pause-host-title k-label k-label--dim", addresses.length === 1 ? "Give a friend this address" : "Give a friend one of these addresses"), ...this.rows, el("p", "pause-host-note", internetNote(view.port)));
  }

  /** How many addresses can take the focus. */
  get count(): number {
    return this.rows.length;
  }

  /** Light address `index` as the control in focus (-1: none of them); `grab`: it takes the keyboard's focus too. */
  setFocus(index: number, grab: boolean): void {
    this.rows.forEach((row, i) => setFocusMark(row, i === index));
    if (grab && index >= 0) focusQuietly(this.rows[index]);
  }

  /** Address `index` was copied (`ok`: the clipboard took it) — its row says so until another is; null: none says so. */
  copied(index: number | null, ok = true): void {
    this.marks.forEach((mark, i) => {
      const text = i === index ? (ok ? "Copied" : "Not copied") : "Copy";
      if (mark.textContent !== text) mark.textContent = text;
      mark.classList.toggle("is-done", i === index && ok);
    });
  }
}

/**
 * Put `text` on the clipboard: the page's own way, and where that is refused (a page that is not the one in front, a
 * browser that asks first) the older one, through a line of text selected for a moment. True when either took it.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // (Refused: the older way is tried.)
  }
  if (typeof document === "undefined") return false;
  const line = el("textarea", "pause-host-clip");
  line.value = text;
  line.setAttribute("readonly", "");
  document.body.append(line);
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  try {
    line.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    line.remove();
    before?.focus({ preventScroll: true });
  }
}
