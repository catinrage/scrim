/**
 * The watch line (client/systems/dead-view.ts): while the local player is down in a mode whose dead watch their side,
 * one line low in the middle of the screen — whom its camera follows, and the buttons that go to the next team mate
 * and the one before. In the HUD's own print (css/strike.css `.dead-view`).
 */
import { escapeHtml, formatKeys, fromHtml, show, Writer } from "./dom";
import type { KeyLabels } from "./key-labels";

/** Whom the dead player watches. */
export interface WatchModel {
  readonly name: string;
  /** Its team's colour (its look's CSS), or null. */
  readonly color: string | null;
  /** There is another to go to (the buttons are said only then). */
  readonly more: boolean;
}

/** The line's markup. */
export function watchLine(w: WatchModel, labels: KeyLabels | null = null): string {
  const color = w.color ? ` style="--team:${escapeHtml(w.color)}"` : "";
  const keys = w.more ? formatKeys("[LMB] Next · [RMB] Previous", labels) : "";
  return `Watching <b class="dead-view-name"${color}>${escapeHtml(w.name)}</b>${keys}`;
}

export class DeadViewLine {
  readonly root: HTMLElement;
  keys: KeyLabels | null = null;
  private readonly w = new Writer();

  constructor(mount: HTMLElement) {
    this.root = fromHtml(`<p class="dead-view" data-ui="dead-view" aria-live="polite" hidden></p>`);
    mount.append(this.root);
  }

  /** Show whom is watched (null: nobody — the line goes). */
  render(watch: WatchModel | null): void {
    show(this.root, watch !== null);
    if (watch) this.w.html(this.root, watchLine(watch, this.keys));
  }

  dispose(): void {
    this.root.remove();
  }
}
