/**
 * A game's brief over its match (the `brief` layer: ui/layers.ts): what the game is, how it is won, and a few notes on
 * how to play it (client/looks/mode-briefs.ts) — up by itself the first time the player plays the game, and by its
 * key (`brief`, F2) any time. A screen of the kit (ui/kit): a card at the centre over the held frame, the game's
 * name in the display face and its kind in small print at the left, its objective under a gold stroke, the notes
 * numbered at the right, each with its key caps; at its foot the key that shows it again, and one plate that
 * shuts it.
 *
 * Its devices are the match screens' (ui/match-screens.ts): accept and back shut it, as a click on its plate or on
 * the sheet round the card does. A note's keys print the keys the player has given their actions now.
 */
import type { ModeBrief } from "../client/looks/mode-briefs";
import { el } from "./dom";
import { keyCap, setFocusMark } from "./kit/button";
import { focusQuietly, type NavAction, type NavDevice } from "./kit/nav";
import { UNBOUND_LABEL } from "./key-labels";
import type { UiSound } from "./kit/sounds";

export interface BriefHost {
  /** It is done with: the match again. */
  close(): void;
  sound(sound: UiSound): void;
}

/** How a brief is shown: the label a key cap prints (an action's name: its key now; anything else as it is), and why it is up. */
export interface BriefShow {
  readonly key: (key: string) => string;
  /** Up by itself, the first time the game is played (else by its key). */
  readonly first: boolean;
}

/** The small print over its name: the first time, a welcome; asked for, what it is. */
export const briefEyebrow = (first: boolean): string => (first ? "New game · how to play" : "How to play");

export class BriefScreen {
  readonly root: HTMLElement;
  private readonly card: HTMLElement;
  private readonly plate: HTMLButtonElement;
  private device: NavDevice = "keys";
  /** The brief up (null: none). */
  private shownBrief: ModeBrief | null = null;

  constructor(parent: HTMLElement, private readonly host: BriefHost) {
    this.root = el("section", "kit mode-brief");
    this.root.dataset.ui = "brief";
    this.root.dataset.nav = this.device;
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.card = el("div", "brief-card");
    this.plate = el("button", "k-plate brief-done", "Got it");
    this.plate.type = "button";
    this.plate.tabIndex = -1;
    this.root.append(el("div", "brief-sheet"), this.card);
    // (A press anywhere on it is its own: never a shot in the world under it.)
    this.root.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.root.addEventListener("click", (e) => {
      if (e.target === this.plate || !this.card.contains(e.target as Node)) this.done();
    });
    parent.append(this.root);
  }

  /** The brief up (null: none): what a scenario and a test read. */
  get brief(): ModeBrief | null {
    return this.shownBrief;
  }

  /** `brief` comes up. */
  show(brief: ModeBrief, how: BriefShow): void {
    this.shownBrief = brief;
    this.card.replaceChildren(...this.build(brief, how));
    this.root.hidden = false;
    this.mark();
  }

  hide(): void {
    this.root.hidden = true;
    this.shownBrief = null;
  }

  setDevice(device: NavDevice): void {
    this.device = device;
    this.root.dataset.nav = device;
    if (!this.root.hidden) this.mark();
  }

  /** A device's action while it is up: accept and back shut it; the rest has nowhere to go. */
  act(action: NavAction): void {
    if (action === "accept" || action === "back") this.done();
  }

  private done(): void {
    if (this.root.hidden) return;
    this.host.sound("confirm");
    this.host.close();
  }

  /** Its one plate is the control in focus, ringed for the keys and a gamepad. */
  private mark(): void {
    setFocusMark(this.plate, true);
    if (this.device !== "pointer") focusQuietly(this.plate);
  }

  private build(b: ModeBrief, how: BriefShow): HTMLElement[] {
    const side = el("div", "brief-side");
    const goal = el("div", "brief-goal");
    goal.append(el("p", "k-label k-label--gold", "Objective"), el("p", "brief-goal-text", b.goal));
    side.append(
      el("p", "brief-eyebrow k-label k-label--gold", briefEyebrow(how.first)),
      el("h2", "brief-title", b.title),
      el("p", "brief-kind k-label", b.kind),
      el("p", "brief-about", b.about),
      goal,
    );
    const notes = el("div", "brief-notes");
    const list = el("ol", "brief-list");
    b.notes.forEach((n, i) => {
      const item = el("li", "brief-note");
      item.style.setProperty("--i", String(i));
      // (Its keys lead its line, in it: a note is one or two lines, however many keys it names.)
      const text = el("p", "brief-text");
      if (n.keys?.length) {
        const keys = el("span", "brief-keys");
        keys.append(...n.keys.map((k) => keyCap(how.key(k))));
        text.append(keys);
      }
      text.append(n.text);
      item.append(el("span", "brief-index k-label", String(i + 1).padStart(2, "0")), text);
      list.append(item);
    });
    notes.append(el("p", "brief-head k-label", "Field notes"), list);
    const foot = el("div", "brief-foot");
    const again = el("span", "k-hint brief-again");
    // (Its key, where it has one: unbound, the hint would only print a dash.)
    const key = how.key("brief");
    if (key !== UNBOUND_LABEL) again.append(keyCap(key), el("span", "k-label", "Shows this again"));
    foot.append(again, this.plate);
    return [side, notes, foot];
  }
}
