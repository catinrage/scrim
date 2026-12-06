/**
 * End-of-match map & mode vote panel on the Results screen (Zero-VPS Networking).
 *
 * Renders 3–4 curated map/mode candidates (plus "Replay current") with `[1]–[4]` hotkey
 * badges, live vote tallies, countdown timer, own-pick highlight, and winner banner.
 * Pure HTML builder (`mapVoteHtml`) + minimal diffing DOM view (`MapVoteView`).
 */
import type { MapVoteState } from "../../client/net/vote-inbox";
import { escapeHtml, fromHtml, show, Writer } from "../dom";

/** Render the vote panel's inner markup for `state`. */
export function mapVoteHtml(state: MapVoteState): string {
  const totalVotes = state.tallies.reduce((sum, n) => sum + n, 0);
  const done = state.winner !== undefined;
  const winner = done ? state.candidates[state.winner!] : undefined;
  const title = done && winner ? `Next: ${winner.mapName} · ${winner.modeName}` : "Vote next map";
  const meta = done
    ? "Loading next match…"
    : `${Math.max(0, Math.ceil(state.left))} s${state.voters > 0 ? ` · ${totalVotes}/${state.voters} voted` : ""}`;
  const cards = state.candidates
    .map((c, i) => {
      const votes = state.tallies[i] ?? 0;
      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      const mine = state.yours === i;
      const won = state.winner === i;
      const cls = `map-vote-card${mine ? " is-mine" : ""}${won ? " is-winner" : ""}${done && !won ? " is-muted" : ""}`;
      const badge = c.replay ? `<span class="map-vote-tag">Replay current</span>` : "";
      return (
        `<button class="${cls}" type="button" tabindex="-1" data-vote="${i}"${done ? " disabled" : ""}>` +
        `<span class="map-vote-fill" style="width:${pct}%"></span>` +
        `<span class="map-vote-key">${i + 1}</span>` +
        `<span class="map-vote-info">` +
        `<span class="map-vote-map">${escapeHtml(c.mapName)}${badge}</span>` +
        `<span class="map-vote-mode">${escapeHtml(c.modeName)}</span>` +
        `</span>` +
        `<span class="map-vote-count">${votes}</span>` +
        `</button>`
      );
    })
    .join("");
  const hint = done ? "" : `<p class="map-vote-hint">Click or press 1–${state.candidates.length} to vote</p>`;
  return (
    `<div class="map-vote-head"><span class="map-vote-title">${escapeHtml(title)}</span><span class="map-vote-meta">${escapeHtml(meta)}</span></div>` +
    `<div class="map-vote-list" role="group" aria-label="Map vote">${cards}</div>` +
    hint
  );
}

/** Parse a keyboard digit event (`1`–`4`) into a 0-based candidate index, or -1 if not a vote key. */
export function voteHotkeyIndex(e: { readonly key: string; readonly ctrlKey?: boolean; readonly altKey?: boolean; readonly metaKey?: boolean }, count: number): number {
  if (e.ctrlKey || e.altKey || e.metaKey) return -1;
  if (e.key.length !== 1) return -1;
  const code = e.key.charCodeAt(0) - 0x31; // '1' => 0
  return code >= 0 && code < count ? code : -1;
}

export class MapVoteView {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private onCast: ((choice: number) => void) | null = null;
  private lastKey = "";

  constructor(mount: HTMLElement) {
    this.root = fromHtml(`<section class="map-vote" data-ui="map-vote" aria-label="Next map vote" hidden></section>`);
    this.root.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-vote]");
      if (!btn || btn.hasAttribute("disabled")) return;
      const choice = Number(btn.dataset.vote);
      if (Number.isInteger(choice) && choice >= 0) this.onCast?.(choice);
    });
    mount.append(this.root);
  }

  /** Render `state` (null hides the vote panel). Writes DOM only when state changes. */
  render(state: MapVoteState | null, onCast?: (choice: number) => void): void {
    this.onCast = onCast ?? null;
    if (!state) {
      if (this.lastKey !== "") {
        this.lastKey = "";
        show(this.root, false);
      }
      return;
    }
    const key = `${state.id}|${state.left}|${state.yours}|${state.voters}|${state.winner ?? ""}|${state.tallies.join(",")}|${state.candidates.length}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    show(this.root, true);
    this.w.html(this.root, mapVoteHtml(state));
  }

  dispose(): void {
    this.root.remove();
  }
}
