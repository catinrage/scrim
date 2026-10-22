/** A navigation pointer for the free camera, separate from weapon crosshairs and hidden over menus. */
import { el } from "./dom";

export class SpectatorCursor {
  readonly root = el("div", "spectator-cursor");
  private x = -1;
  private y = -1;

  constructor(mount: HTMLElement) {
    this.root.hidden = true;
    this.root.dataset.ui = "free-camera-cursor";
    this.root.setAttribute("aria-hidden", "true");
    this.root.innerHTML = `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path class="spec-cursor-outline" d="M10 7l4-4 4 4M21 10l4 4-4 4M18 21l-4 4-4-4M7 18l-4-4 4-4"/>
      <path class="spec-cursor-arrows" d="M10 7l4-4 4 4M21 10l4 4-4 4M18 21l-4 4-4-4M7 18l-4-4 4-4"/>
      <circle cx="14" cy="14" r="2.5" class="spec-cursor-center"/>
    </svg>`;
    mount.append(this.root);
  }

  place(x: number, y: number, visible: boolean): void {
    this.root.hidden = !visible;
    if (!visible || (x === this.x && y === this.y)) return;
    this.x = x;
    this.y = y;
    this.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }
}
