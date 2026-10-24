/**
 * The sandbox panel's way in, as the HUD shows it: its key on the reminder ("F1 sandbox"), only where the panel is the
 * player's to open — not for a guest of a server, a viewer, or a mode without the sandbox's tools (Strike's match:
 * docs/plan D22) — and in the demo (core/demo-gate.ts) a handle on the right edge, where the panel's drawer comes out,
 * that says what it is and which key opens it ("F1 Cheats") and opens it when clicked. The handle shows while nothing
 * is up over the match; its key cap follows the bindings as every cap of the HUD does (ui/key-labels.ts).
 */
import { DEMO } from "../core/demo-gate";
import { el } from "./dom";
import type { HudView } from "./hud-view";
import type { Layer } from "./layers";

export class PanelHandle {
  /** The handle (null: none, the key alone — every build but the demo). */
  readonly root: HTMLButtonElement | null;
  /** The panel is the player's to open now, and nothing is up over the match. */
  private tools = true;
  private clear = true;

  constructor(parent: HTMLElement, private readonly hud: HudView, open: () => void, demo = DEMO) {
    this.root = demo ? el("button", "kit cheats-tab") : null;
    if (!this.root) return;
    this.root.type = "button";
    this.root.tabIndex = -1;
    this.root.title = "Open the sandbox panel";
    this.root.hidden = true;
    this.root.append(el("kbd", "", "F1"), el("span", "cheats-tab-label", "Cheats"));
    // (A press on it is the handle's: never a shot in the world under it.)
    this.root.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.root.addEventListener("click", () => {
      if (this.tools && this.clear) open();
    });
    parent.append(this.root);
  }

  /** Once a frame: whether the panel is the player's to open (`tools`), and what is up. Returns `tools`. */
  update(tools: boolean, layer: Layer): boolean {
    if (tools !== this.tools) this.hud.sandboxKey = this.tools = tools;
    this.clear = layer === "none";
    if (this.root && this.root.hidden === (tools && this.clear)) this.root.hidden = !(tools && this.clear);
    return tools;
  }
}
