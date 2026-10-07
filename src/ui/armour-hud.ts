/**
 * Body armour on the HUD (sim/armour/; its look: ui/css/hud.css `.hud-armour`): on the vitals' line, under health and
 * armour, the piece worn — its icon (client/looks/armour/icons.ts) and its name in the HUD's small capitals —; while it
 * hides its wearer, what it says of that ("Cloaked", "Hidden") in a cool tag with a sheen running over it, so its
 * wearer knows it is on; in a blast vest, the hint to hold its key and, while it arms, a red bar filling to the moment
 * it goes off, the line shaking harder as it fills.
 *
 * `armourHud` is the pure half (tests/armour-hud.test.ts), `ArmourLine` its DOM, written only when a value moves.
 */
import { ITEMS } from "../sim/content";
import { glyphSvg } from "./glyphs";
import { iconOf } from "../client/looks";
import { cloakLabel } from "../sim/armour/conceal";
import { armingShare, vestOf } from "../sim/armour/vest";
import { armourItemOf } from "../sim/armour/worn";
import type { OwnSoldier } from "../sim/known";
import { el, formatKeys, show, Writer } from "./dom";
import { NO_KEY_LABELS, type KeyLabels } from "./key-labels";

/** What the line shows. */
export interface ArmourHudModel {
  /** The piece's name ("Plate carrier"). */
  readonly name: string;
  /** The piece (its item's id: its icon). */
  readonly item: string;
  /** What its cloak says now ("Cloaked"; "": it hides nothing, or cannot). */
  readonly state: string;
  /** A blast vest's: the key to hold ("[Y] Hold to detonate"; "": none). */
  readonly hint: string;
  /** How far a blast vest has armed, 0..1 (-1: not arming). */
  readonly arming: number;
}

/** The hint a blast vest prints, by the Detonate key's own label (the bindings print it as it is now). */
export const DETONATE_HINT = "[Y] Hold to detonate";

/** The line for living soldier `s` at tick `tick` (null: it wears no armour, or is down). */
export function armourHud(s: Pick<OwnSoldier, "alive" | "items" | "cloak" | "arming">, tick: number): ArmourHudModel | null {
  if (!s.alive) return null;
  const it = armourItemOf(s);
  if (!it) return null;
  const vest = vestOf(s);
  return { name: ITEMS.get(it.def).name, item: it.def, state: cloakLabel(s), hint: vest ? DETONATE_HINT : "", arming: vest && s.arming >= 0 ? armingShare(s, tick) : -1 };
}

/** The line itself, on the vitals' block. */
export class ArmourLine {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly name: HTMLElement;
  private readonly icon: HTMLElement;
  private iconFor = "";
  private readonly state: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly bar: HTMLElement;
  private hintFor = "\u0000";
  /** What the bindings print instead of a key's own label (ui/key-labels.ts). */
  keys: KeyLabels = NO_KEY_LABELS;

  constructor(mount: HTMLElement) {
    this.root = el("div", "hud-armour");
    this.root.dataset.ui = "armour-worn";
    this.root.setAttribute("aria-label", "Body armour");
    this.icon = el("span", "armour-glyph");
    this.icon.dataset.ui = "armour-glyph";
    this.name = el("span", "armour-name");
    this.name.dataset.ui = "armour-name";
    this.state = el("span", "armour-state");
    this.state.dataset.ui = "armour-state";
    this.hint = el("span", "armour-hint");
    this.hint.dataset.ui = "armour-hint";
    this.bar = el("span", "bar bar--arming");
    this.bar.dataset.ui = "armour-arming";
    this.bar.append(el("i"));
    this.root.append(this.icon, this.name, this.state, this.hint, this.bar);
    mount.append(this.root);
    show(this.root, false);
  }

  render(m: ArmourHudModel | null): void {
    show(this.root, m !== null);
    if (!m) return;
    if (this.iconFor !== m.item) {
      this.iconFor = m.item;
      this.icon.innerHTML = glyphSvg(iconOf(m.item));
    }
    this.w.text(this.name, m.name);
    this.w.text(this.state, m.state);
    show(this.state, m.state !== "");
    if (this.hintFor !== m.hint) {
      this.hintFor = m.hint;
      this.hint.innerHTML = formatKeys(m.hint, this.keys);
    }
    show(this.hint, m.hint !== "");
    show(this.bar, m.arming >= 0);
    this.root.classList.toggle("is-arming", m.arming >= 0);
    this.root.classList.toggle("is-hidden", m.state !== "");
    if (m.arming >= 0) {
      this.w.prop(this.bar, "--fill", m.arming.toFixed(3));
      this.w.prop(this.root, "--arming", m.arming.toFixed(3));
    }
  }

  /** The bindings changed: the hint is printed afresh. */
  relabel(keys: KeyLabels): void {
    this.keys = keys;
    this.hintFor = "\u0000";
  }
}
