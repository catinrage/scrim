/**
 * The kill feed, top right, CS2D-style: killer, + the assister (CS2's: who
 * helped, sim/assists.ts; a small flash icon before its name for a flash
 * assist), the icon of what killed (its look's, client/looks), victim, in
 * their teams' colours (the team looks', client/looks/team-looks.ts: any
 * number of teams); rows the local player is part of are framed in amber.
 * Rows come from UiEvents.feed (newest last) and fade out at the end of
 * their life. On a server a row may be a player coming into the match or
 * leaving it: its name in its team's colour, and the word — or the server
 * speaking to everyone (its console's `say`): its words, as they came.
 */
import { FLASH_ASSIST_ICON, iconOf } from "../client/looks";
import { el, escapeHtml, safeCssColor, styleColorAttr } from "./dom";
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
  const safe = safeCssColor(color);
  const cls = safe ? "feed-name" : "feed-name feed-name--prop";
  return `<span class="${cls}"${styleColorAttr("--team", safe)}>${escapeHtml(text)}</span>`;
}

/** "+ Assister" after the killer: its name in its team's colour, a small flash icon before it for a flash assist. */
function assist(e: FeedEntry, colorOf: (team: number) => string | null): string {
  if (!e.assister) return "";
  const flash = e.flashAssist ? `<span class="feed-flash" title="Flash assist">${glyphSvg(FLASH_ASSIST_ICON, "glyph glyph--flash")}</span>` : "";
  return `<span class="feed-assist"><span class="feed-plus">+</span>${flash}${name(e.assister, colorOf(e.assisterTeam))}</span>`;
}

/** A row's markup (pure, tested): killer + assister, the icon of what killed, victim — or who came, or went. */
export function rowHtml(e: FeedEntry, colorOf: (team: number) => string | null): string {
  // (The server's own words: escaped, whatever they hold.)
  if (e.said !== undefined) return `<span class="feed-name feed-name--server">${escapeHtml(e.victim)}</span><span class="feed-said">${escapeHtml(e.said)}</span>`;
  if (e.note) return `${name(e.victim, colorOf(e.victimTeam))}<span class="feed-note">${escapeHtml(e.note)}</span>`;
  const killer = e.self || !e.killer ? "" : `${name(e.killer, colorOf(e.killerTeam))}${assist(e, colorOf)}`;
  return `${killer}<span class="feed-weapon">${glyphSvg(iconOf(e.source))}</span>${name(e.victim, colorOf(e.victimTeam))}`;
}

function row(e: FeedEntry, colorOf: (team: number) => string | null): HTMLElement {
  const li = el("li", `feed-row${e.local ? " is-local" : ""}${e.self ? " is-self" : ""}${e.note ? " feed-row--note" : ""}${e.said !== undefined ? " feed-row--said" : ""}`);
  li.innerHTML = rowHtml(e, colorOf);
  return li;
}
