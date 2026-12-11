/**
 * The Tutorial's step card (the model is client/looks/mode-hud-tutorial.ts `ModeLesson`): the lesson in hand, at the
 * left of the screen, in the UI kit's print (ui/kit: its ink, bone and gold, Tektur condensed for its title, small
 * print, a cut corner) at the HUD's own scale.
 *
 * - **Its head**: the part of the course in gold small print, which lesson it is of how many.
 * - **The lesson**: its title in the display face, a line or two on why it matters, and under "To pass" exactly what
 *   passes it.
 * - **Its keys**: the caps of the keys the player has for each action now (ui/key-labels.ts: a key rebound is printed
 *   as rebound), and what they do.
 * - **How far it has come**: a gold bar and its count, or a list of things to use — each with what to do with it —
 *   struck off once used.
 * - **The course**: a tick per lesson — done, in hand (gold), to come.
 *
 * A new lesson comes in from the left, its title warming to gold as it lands. Markup comes from pure functions
 * (tested); the DOM is written only when a value changes. The mode's view holds it (ui/mode-hud.ts `ModeHudView`).
 */
import { BINDABLE, DEFAULT_BINDINGS, firstToken, tokenLabel, type BindableAction } from "../core/bindings";
import type { ModeHudModel } from "../client/looks/mode-huds";
import type { ModeLesson, ModeLessonKeys } from "../client/looks/mode-hud-tutorial";
import { escapeHtml, fromHtml, part, replay, show, Writer } from "./dom";
import { keyLabel, NO_KEY_LABELS, type KeyLabels } from "./key-labels";

const MARKUP = /* html */ `
<section class="kit lesson" data-ui="lesson" aria-label="Tutorial" role="status" hidden>
  <div class="ls-card" data-ui="ls-card"></div>
</section>`;

const two = (n: number): string => String(n).padStart(2, "0");

/** The cap an action's key prints: its first key's label, through what was rebound (ui/key-labels.ts: a dash when it has none). */
export function actionKey(labels: KeyLabels, action: string): string {
  if (!(BINDABLE as readonly string[]).includes(action)) return action;
  return keyLabel(tokenLabel(firstToken(DEFAULT_BINDINGS, action as BindableAction)), labels);
}

/** A row of keys: its caps, then what they do. */
function keysHtml(k: ModeLessonKeys, labels: KeyLabels): string {
  const caps = k.actions.map((a) => `<kbd class="k-key ls-cap">${escapeHtml(actionKey(labels, a))}</kbd>`).join("");
  return `<li class="ls-key"><span class="ls-caps">${caps}</span><span class="ls-key-label">${escapeHtml(k.label)}</span></li>`;
}

/** The card's markup for lesson `l`, its keys printed through `labels`. */
export function lessonHtml(l: ModeLesson, labels: KeyLabels = NO_KEY_LABELS): string {
  const head = `<p class="k-label ls-head"><span class="k-label--gold">${escapeHtml(l.chapter)}</span><span class="ls-count">${two(l.step)} / ${two(l.of)}</span></p>`;
  const body = `<h2 class="ls-title">${escapeHtml(l.title)}</h2><p class="ls-text">${escapeHtml(l.text)}</p>`;
  const pass = `<p class="ls-pass"><span class="k-label k-label--gold ls-pass-label">To pass</span><span class="ls-pass-text">${escapeHtml(l.pass)}</span></p>`;
  const keys = l.keys.length === 0 ? "" : `<ul class="ls-keys">${l.keys.map((k) => keysHtml(k, labels)).join("")}</ul>`;
  const items = l.items.length === 0 ? "" : `<ul class="ls-items">${l.items.map((i) => `<li class="ls-item${i.done ? " is-done" : ""}"><span class="ls-item-name">${escapeHtml(i.name)}</span><span class="ls-item-how">${escapeHtml(i.how)}</span></li>`).join("")}</ul>`;
  const progress = !l.progress
    ? ""
    : `<p class="ls-progress"><span class="ls-bar"><span class="ls-fill" style="transform: scaleX(${Math.min(1, Math.max(0, l.progress.share)).toFixed(3)})"></span></span><span class="ls-of">${escapeHtml(l.progress.text)}</span></p>`;
  const ticks = `<ol class="ls-steps">${l.steps.map((s) => `<li class="ls-step is-${escapeHtml(s.state)}"></li>`).join("")}</ol>`;
  return head + body + pass + keys + items + progress + ticks;
}

export class LessonCard {
  readonly root: HTMLElement;
  /** What was rebound, its caps printed through it (GameUi sets it as the player rebinds: ui/key-labels.ts). */
  keys: KeyLabels = NO_KEY_LABELS;
  private readonly card: HTMLElement;
  private readonly w = new Writer();
  private step = 0;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.card = part(this.root, "ls-card");
  }

  /** Show the lesson in hand (a mode without one, or none: nothing). */
  render(m: ModeHudModel | null): void {
    const l = m?.lesson;
    show(this.root, !!l);
    if (!l) {
      this.step = 0;
      return;
    }
    this.w.html(this.card, lessonHtml(l, this.keys));
    // A new lesson: the card comes in afresh (the first one too, as the match begins).
    if (l.step !== this.step) {
      this.step = l.step;
      replay(this.card, "is-new");
    }
  }
}
