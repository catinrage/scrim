/**
 * The kill feed, top right, CS2D-style: killer, the icon of what killed (its
 * look's, client/looks), victim, in their teams' colours (the team looks',
 * client/looks/team-looks.ts: any number of teams); rows the local player is
 * part of are framed in amber. Rows come
 * from UiEvents.feed (newest last) and fade out at the end of their life.
 */
import { iconOf } from "../client/looks";
import { el, escapeHtml } from "./dom";
import { glyphSvg } from "./glyphs";
import { FEED_LIFE, type FeedEntry } from "./ui-events";

/** The last second of a row's life is its fade. */
const FADE = 0.8;

export class KillFeed {
  readonly root: HTMLElement;
  private readonly rows = new Map<FeedEntry, HTMLElement>();

  constructor(mount: HTMLElement) {
    this.root = el("ol", "killfeed");
    this.root.setAttribute("aria-label", "Kill feed");
    mount.append(this.root);
  }

  /** `colorOf`: a team's colour (null: none — a dummy, a prop). */
  render(feed: readonly FeedEntry[], colorOf: (team: number) => string | null): void {
    for (const [entry, node] of this.rows) {
      if (!feed.includes(entry)) {
        node.remove();
        this.rows.delete(entry);
      }
    }
    for (const entry of feed) {
      let node = this.rows.get(entry);
      if (!node) {
        node = row(entry, colorOf);
        this.rows.set(entry, node);
        this.root.append(node);
      }
      const left = FEED_LIFE - entry.age;
      node.style.opacity = left < FADE ? Math.max(0, left / FADE).toFixed(2) : "";
    }
  }
}

/** A name in its team's colour; one with no team (a dummy) in the props' plain style. */
function name(text: string, color: string | null): string {
  const cls = color ? "feed-name" : "feed-name feed-name--prop";
  return `<span class="${cls}"${color ? ` style="--team:${color}"` : ""}>${escapeHtml(text)}</span>`;
}

function row(e: FeedEntry, colorOf: (team: number) => string | null): HTMLElement {
  const li = el("li", `feed-row${e.local ? " is-local" : ""}${e.self ? " is-self" : ""}`);
  const killer = e.self || !e.killer ? "" : name(e.killer, colorOf(e.killerTeam));
  li.innerHTML = `${killer}<span class="feed-weapon">${glyphSvg(iconOf(e.source))}</span>${name(e.victim, colorOf(e.victimTeam))}`;
  return li;
}
