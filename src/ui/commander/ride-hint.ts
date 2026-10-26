/**
 * While the player rides one of its units (base war's possession), a small plate at the top of the screen: what it
 * rides, and the key back to the commander's view. The soldier's own HUD is up meanwhile; this is all that is left of
 * the commander's.
 */
import { el } from "../dom";
import { keyHint } from "../kit/button";

export class RideHint {
  private readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private shown = "";

  constructor(mount: HTMLElement) {
    this.root = el("div", "kit cmd-ride");
    this.name = el("span", "cmd-ride-name");
    this.root.append(el("span", "k-label k-label--gold", "Possessing"), this.name, keyHint(["B"], "Back to command"));
    this.root.hidden = true;
    mount.append(this.root);
  }

  /** Riding a unit called `name` (null: not riding). */
  set(name: string | null): void {
    this.root.hidden = name === null;
    if (name !== null && name !== this.shown) this.name.textContent = this.shown = name;
  }

  dispose(): void {
    this.root.remove();
  }
}
