/**
 * The mode callout (the Arsenal polish): when the local soldier's gun changes mode — a fire selector moved, a can
 * screwed off or on (the sim's `toggle` event, what "mode") — the new mode's name flashes up under the crosshair,
 * where the eyes are, with the gun's icon in that mode: "BURST", "AUTO", "SUPPRESSOR OFF", a riot shield's "SHIELD
 * UP" and "SHIELD ASIDE". It says what the HUD's chip then says (format.ts `modeName`: the mode's label), a moment
 * larger. Generic: any item with modes. A trigger pulled while a shield's stance keeps the pistol quiet (up in front)
 * flashes the stance again (`stoppedCalloutOf`): that is why nothing fired. A jump of the local soldier's that could not
 * happen (the sim's `warpFail`: no room where it would land …) says so here too, with its item's icon (`refusedCalloutOf`);
 * so does a call it could not make (the sim's `callRefused`: a point out of its sight or its reach — `uncalledCalloutOf`).
 */
import { lookOf, type IconId } from "../client/looks";
import { BUTTON } from "../sim/command";
import { ITEMS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { held } from "../sim/items/inventory";
import { el, replay } from "./dom";
import { modeName } from "./format";
import { glyphSvg } from "./glyphs";
import type { OwnSoldier } from "../sim/known";

/** What the callout shows. */
export interface ModeCalloutModel {
  readonly label: string;
  /** The item's icon in that mode (null: it has no look). */
  readonly icon: IconId | null;
  /** A beam's colour in that mode (a laser's: CSS), the icon drawn in it; absent: the HUD's own. */
  readonly tint?: string;
}

/** The CSS colour of a beam's glow (HDR linear RGB): its hue at full brightness. */
function tintOf(c: readonly [number, number, number]): string {
  const top = Math.max(c[0], c[1], c[2], 1e-6);
  const ch = (v: number): number => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v / top)), 1 / 2.2));
  return `rgb(${ch(c[0])}, ${ch(c[1])}, ${ch(c[2])})`;
}

/** The callout for a `toggle` event, if it is a mode change of `localId`'s (null: someone else's, or not a mode). */
export function modeCalloutOf(e: SimEventMap["toggle"], localId: number): ModeCalloutModel | null {
  if (e.what !== "mode" || e.soldierId !== localId) return null;
  const def = ITEMS.find(e.item);
  if (!def?.modes || def.modes.length < 2) return null;
  const label = modeName(def, e.mode);
  if (!label) return null;
  const look = lookOf(e.item, e.mode);
  const beam = look?.beam;
  return { label, icon: look?.icon ?? null, ...(beam ? { tint: tintOf(beam.color) } : {}) };
}

/**
 * The callout for soldier `s` pulling the trigger (Fire down now, `wasDown` before) while the shield in its hand
 * stands where its pistol cannot fire (its stance's `stopsFire`): the stance's name again (null: nothing to say).
 */
export function stoppedCalloutOf(s: OwnSoldier, wasDown: boolean): ModeCalloutModel | null {
  if (wasDown || (s.buttons & BUTTON.Fire) === 0 || !s.alive || s.busy !== null) return null;
  const it = held(s);
  const def = it ? ITEMS.get(it.def) : undefined;
  if (!it || !def?.shield || !def.modes?.[it.mode]?.plate?.stopsFire) return null;
  return { label: modeName(def, it.mode), icon: lookOf(it.def, it.mode)?.icon ?? null };
}

/** What a jump that could not happen says, by its reason (sim/warp.ts; a reason not listed says nothing: it shows). */
const REFUSED: Readonly<Record<string, string>> = {
  "no-room": "No room there",
  seated: "Not from a seat",
  empty: "Nothing to go back to",
  charging: "Not ready yet",
};

/** The callout for a `warpFail` of `localId`'s (null: someone else's, or a reason that needs no words). */
export function refusedCalloutOf(e: SimEventMap["warpFail"], localId: number): ModeCalloutModel | null {
  const label = REFUSED[e.reason];
  if (e.soldierId !== localId || label === undefined) return null;
  return { label, icon: lookOf(e.item)?.icon ?? null };
}

/** What a call that could not be made says, by its reason (sim/items/call.ts; a raise's: sim/items/raise.ts). */
const UNCALLED: Readonly<Record<string, string>> = {
  unseen: "Out of sight",
  range: "Out of reach",
  body: "No body there",
  blocked: "Something stands on it",
};

/** The callout for a `callRefused` of `localId`'s (null: someone else's, or a reason that needs no words). */
export function uncalledCalloutOf(e: SimEventMap["callRefused"], localId: number): ModeCalloutModel | null {
  const label = UNCALLED[e.reason];
  if (e.soldierId !== localId || label === undefined) return null;
  return { label, icon: lookOf(e.item)?.icon ?? null };
}

/** Subscribe to the sim's `toggle`, `warpFail` and `callRefused` events (its `events.on`). */
type On = <K extends "toggle" | "warpFail" | "callRefused">(type: K, fn: (e: SimEventMap[K]) => void) => () => void;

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
    const offs = [
      on("toggle", (e) => {
        const m = modeCalloutOf(e, localId());
        if (m) this.show(m);
      }),
      on("warpFail", (e) => {
        const m = refusedCalloutOf(e, localId());
        if (m) this.show(m);
      }),
      on("callRefused", (e) => {
        const m = uncalledCalloutOf(e, localId());
        if (m) this.show(m);
      }),
    ];
    this.off = () => offs.forEach((off) => off());
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }

  /** Once a frame with the local soldier: a trigger pulled behind a shield up in front flashes its stance. */
  watch(s: OwnSoldier): void {
    const m = stoppedCalloutOf(s, this.fireWasDown);
    this.fireWasDown = (s.buttons & BUTTON.Fire) !== 0;
    if (m) this.show(m);
  }

  private fireWasDown = false;

  /** Words of a script's (ui/script-words.ts), flashed as a mode's name is: no icon. */
  say(label: string): void {
    this.show({ label, icon: null });
  }

  private show(m: ModeCalloutModel): void {
    this.last = m;
    this.label.textContent = m.label;
    this.glyph.innerHTML = m.icon ? glyphSvg(m.icon, "mode-callout-icon") : "";
    for (const [name, value] of [["--callout-tint", m.tint], ["--callout-glow", m.tint?.replace("rgb(", "rgba(").replace(")", ", 0.45)")]] as const) {
      if (value) this.glyph.style.setProperty(name, value);
      else this.glyph.style.removeProperty(name);
    }
    replay(this.root, "is-on");
  }
}
