/**
 * The mode callout (the Arsenal polish): when the local soldier's gun changes mode — a fire selector moved, a can
 * screwed off or on (the sim's `toggle` event, what "mode") — the new mode's name flashes up under the crosshair,
 * where the eyes are, with the gun's icon in that mode: "BURST", "AUTO", "SUPPRESSOR OFF". It says what the HUD's
 * chip then says (format.ts `modeName`: the mode's label), a moment larger. Generic: any item with modes.
 */
import { lookOf, type IconId } from "../client/looks";
import { ITEMS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { el, replay } from "./dom";
import { modeName } from "./format";
import { glyphSvg } from "./glyphs";

/** What the callout shows. */
export interface ModeCalloutModel {
  readonly label: string;
  /** The item's icon in that mode (null: it has no look). */
  readonly icon: IconId | null;
}

/** The callout for a `toggle` event, if it is a mode change of `localId`'s (null: someone else's, or not a mode). */
export function modeCalloutOf(e: SimEventMap["toggle"], localId: number): ModeCalloutModel | null {
  if (e.what !== "mode" || e.soldierId !== localId) return null;
  const def = ITEMS.find(e.item);
  if (!def?.modes || def.modes.length < 2) return null;
  const label = modeName(def, e.mode);
  return label ? { label, icon: lookOf(e.item, e.mode)?.icon ?? null } : null;
}

/** Subscribe to the sim's `toggle` event (its `events.on`). */
type On = <K extends "toggle">(type: K, fn: (e: SimEventMap[K]) => void) => () => void;

export class ModeCallout {
  readonly root: HTMLElement;
  private readonly glyph: HTMLElement;
  private readonly label: HTMLElement;
  private readonly off: () => void;
  /** The last callout shown (scenarios, tests). */
  last: ModeCalloutModel | null = null;

  constructor(mount: HTMLElement, on: On, localId: () => number) {
    this.root = el("div", "mode-callout");
    this.root.setAttribute("aria-live", "polite");
    this.glyph = el("span", "mode-callout-glyph");
    this.label = el("span", "mode-callout-label");
    this.root.append(this.glyph, this.label);
    mount.append(this.root);
    this.off = on("toggle", (e) => {
      const m = modeCalloutOf(e, localId());
      if (m) this.show(m);
    });
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }

  private show(m: ModeCalloutModel): void {
    this.last = m;
    this.label.textContent = m.label;
    this.glyph.innerHTML = m.icon ? glyphSvg(m.icon, "mode-callout-icon") : "";
    replay(this.root, "is-on");
  }
}
