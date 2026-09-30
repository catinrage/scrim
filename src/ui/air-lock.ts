/**
 * The ring round a drone the local player's aim has taken (docs/tracks/drone.md; client/air-aim.ts): four ticks closing
 * on it, "DRONE" and how far up and out it is — so the player knows its rounds go up to it, not to the ground under it.
 */
import { fromHtml, part, Writer } from "./dom";

const MARKUP = `
<div class="air-lock" aria-hidden="true" hidden>
  <span class="air-lock-ring"></span>
  <span class="air-lock-label"><span class="air-lock-tag">Drone</span> <span data-ui="dist">0</span> m</span>
</div>`;

export class AirLockView {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly dist: HTMLElement;
  private shown = false;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.dist = part(this.root, "dist");
  }

  /** Ring the drone at screen point `at` (CSS px), `dist` m from the shooter; null: hide it. */
  render(at: { x: number; y: number } | null, dist: number): void {
    if (!at) {
      if (this.shown) {
        this.root.hidden = true;
        this.shown = false;
      }
      return;
    }
    if (!this.shown) {
      this.root.hidden = false;
      this.shown = true;
    }
    this.root.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    this.w.text(this.dist, String(Math.round(dist)));
  }

  dispose(): void {
    this.root.remove();
  }
}
