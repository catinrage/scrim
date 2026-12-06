/**
 * The link's notice (client/systems/link-notice.ts; client/net/link-trouble.ts has the words): one line at the top
 * middle of the match, as CS prints its "connection problem" —
 *
 *   ● CONNECTION PROBLEM · 3 s                      the server has gone quiet (amber)
 *   ● CONNECTION LOST · reconnecting 12 s           the link dropped and is being come back on (red)
 *
 * — and nothing while the link is up. Print on a pool of shade, not a card: the match stays in view under it.
 */
import { linkLine, type LinkTrouble } from "../client/net/link-trouble";
import { el, show } from "./dom";

export class LinkNoticeView {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly action: HTMLButtonElement;
  /** What it last printed ("": nothing — it is away). */
  private said = "";

  constructor(mount: HTMLElement, onReconnect?: () => void) {
    this.root = el("div", "link-notice");
    this.root.setAttribute("role", "status");
    this.root.setAttribute("data-ui", "link-notice");
    this.root.hidden = true;
    this.root.append(el("span", "link-notice-dot"));
    this.title = el("span", "link-notice-title");
    this.detail = el("span", "link-notice-detail");
    this.action = el("button", "link-notice-btn", "Reconnect now");
    this.action.type = "button";
    this.action.dataset.action = "reconnect";
    this.action.hidden = true;
    if (onReconnect) this.action.addEventListener("click", () => onReconnect());
    this.root.append(this.title, this.detail, this.action);
    mount.append(this.root);
  }

  /** Show `t` (null: the link is up, and the notice goes). The page is written only when what it says changes. */
  render(t: LinkTrouble | null, canReconnect = false): void {
    const line = t ? linkLine(t) : null;
    const showBtn = t?.phase === "lost" && canReconnect;
    const said = t && line ? `${t.phase}|${line.title}|${line.detail}|${showBtn ? 1 : 0}` : "";
    if (said === this.said) return;
    this.said = said;
    show(this.root, line !== null);
    if (!t || !line) return;
    this.root.dataset.phase = t.phase;
    this.title.textContent = line.title;
    this.detail.textContent = line.detail;
    show(this.action, showBtn);
  }

  dispose(): void {
    this.root.remove();
  }
}
