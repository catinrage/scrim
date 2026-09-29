/**
 * The kill feed, top right, CS2D-style: killer, the icon of what killed (its
 * look's, client/looks), victim, in team colours; rows the local player is
 * part of are framed in amber. Rows come
 * from UiEvents.feed (newest last) and fade out at the end of their life.
 */
import { iconOf } from "../client/looks";
import { el, escapeHtml } from "./dom";
import { TEAM_CSS } from "./format";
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

  render(feed: readonly FeedEntry[]): void {
    for (const [entry, node] of this.rows) {
      if (!feed.includes(entry)) {
        node.remove();
        this.rows.delete(entry);
      }
    }
    for (const entry of feed) {
      let node = this.rows.get(entry);
      if (!node) {
        node = row(entry);
        this.rows.set(entry, node);
        this.root.append(node);
      }
      const left = FEED_LIFE - entry.age;
      node.style.opacity = left < FADE ? Math.max(0, left / FADE).toFixed(2) : "";
    }
  }
}

function name(text: string, team: number): string {
  const color = team === 0 || team === 1 ? ` style="--team:${TEAM_CSS[team]}"` : "";
  const cls = team === 0 || team === 1 ? "feed-name" : "feed-name feed-name--prop";
  return `<span class="${cls}"${color}>${escapeHtml(text)}</span>`;
}

function row(e: FeedEntry): HTMLElement {
  const li = el("li", `feed-row${e.local ? " is-local" : ""}${e.self ? " is-self" : ""}`);
  const killer = e.self || !e.killer ? "" : name(e.killer, e.killerTeam);
  li.innerHTML = `${killer}<span class="feed-weapon">${glyphSvg(iconOf(e.source))}</span>${name(e.victim, e.victimTeam)}`;
  return li;
}
