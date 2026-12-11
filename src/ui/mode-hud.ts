/**
 * The game mode's HUD (P6b): prints the generic mode-HUD model
 * (client/looks/mode-huds.ts `ModeHudModel`, which each mode's HUD fills) —
 * the bar at the top centre (the mode and its goal over score tiles in their
 * sides' colours with the clock in their middle, and a short leaderboard
 * under them) and the banner at the centre when a match ends (who won, how,
 * the podium, the next match's countdown — or, a heist's, its stars and its
 * score line by line). The sandbox has no model: both
 * stay hidden, and the overlay is as it was. Markup comes from pure
 * functions (tested); the DOM is written only when it changes.
 *
 * A mode whose model has an `objective` (Heist: ui/stealth-hud.ts prints it at
 * the top centre) shows no bar. A banner may ask for the UI kit's print
 * (`look`: at the centre, or as a caption under the scene — css/mode-kit.css);
 * the bar over such a result — the final score — is set in it too.
 *
 * Under the banner, the way on from a match's end (`offer`, `showActions`):
 * "Play again" and "Main menu", when the page's session offers them
 * (ui/game-ui.ts: its `results` layer; ui/results.ts keeps which has the
 * focus) — the kit's plates, the one in focus in gold. They stand outside the
 * banner's body, which is rewritten as its countdown runs.
 */
import type { ModeBanner, ModeDeal, ModeHudModel, ModeRoundMark, ModeScore } from "../client/looks/mode-huds";
import type { MapVoteState } from "../client/net/vote-inbox";
import { escapeHtml, fromHtml, part, show, styleColorAttr, Writer } from "./dom";
import { setFocusMark } from "./kit/button";
import { LessonCard } from "./lesson-card";
import type { KeyLabels } from "./key-labels";
import { MapVoteView } from "./results/map-vote";

/** m:ss, counting up to the next whole second (the clock reads 0:00 only when time is up). */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A colour for a `--team` custom property (none: the stylesheet's default). */
const team = (color: string | null): string => styleColorAttr("--team", color);

/** A score tile on the bar. */
function tile(s: ModeScore): string {
  const cls = `mode-tile${s.mine ? " is-mine" : ""}${s.lead ? " is-lead" : ""}`;
  const note = s.note ? `<span class="mode-tile-note">${escapeHtml(s.note)}</span>` : "";
  const name = `<span class="mode-tile-name">${escapeHtml(s.label)}${note}</span>`;
  const label = s.pips ? `<span class="mode-tile-side">${name}${pipsHtml(s.pips)}</span>` : name;
  return `<span class="${cls}"${team(s.color)}>${label}<span class="mode-tile-score">${escapeHtml(String(s.value))}</span></span>`;
}

/** The most pips a tile draws; a bigger side is said in figures. */
const PIPS = 12;

/** A side's pips: one a player, the standing lit (said in words for a reader). */
export function pipsHtml(p: NonNullable<ModeScore["pips"]>): string {
  const of = Math.max(0, Math.floor(p.of)), lit = Math.min(of, Math.max(0, Math.floor(p.lit)));
  const label = `${lit} of ${of} standing`;
  if (of > PIPS) return `<span class="mode-pips mode-pips--count" aria-label="${label}">${lit}/${of}</span>`;
  return `<span class="mode-pips" role="img" aria-label="${label}">${Array.from({ length: of }, (_, i) => `<i class="mode-pip${i < lit ? " is-lit" : ""}"></i>`).join("")}</span>`;
}

/** The card dealt, under the bar: its corner indices (the second turned, as a card's), its name and where. */
export function dealHtml(d: ModeDeal): string {
  const index = `<span class="mode-deal-rank">${escapeHtml(d.rank)}</span><span class="mode-deal-suit">${escapeHtml(d.suit)}</span>`;
  return (
    `<div class="mode-deal-card${d.red ? " is-red" : ""}"><span class="mode-deal-index">${index}</span>` +
    `<span class="mode-deal-face"><span class="mode-deal-name">${escapeHtml(d.name)}</span><span class="mode-deal-place">${escapeHtml(d.place)}</span></span>` +
    `<span class="mode-deal-index is-turned">${index}</span></div>`
  );
}

/** Under the card: what happens now, and the rule while there is time to read it. */
export function dealNotesHtml(d: ModeDeal): string {
  const status = d.status ? `<p class="mode-deal-status" data-tone="${escapeHtml(d.tone)}">${escapeHtml(d.status)}</p>` : "";
  const rule = d.rule ? `<p class="mode-deal-rule">${escapeHtml(d.rule)}</p>` : "";
  return status + rule;
}

/** A row of a leaderboard or the podium: place, name, score. */
function place(s: ModeScore): string {
  return `<li class="mode-place${s.mine ? " is-mine" : ""}"${team(s.color)}><span class="mode-rank">${escapeHtml(String(s.rank))}</span><span class="mode-place-name">${escapeHtml(s.label)}</span><span class="mode-place-score">${escapeHtml(String(s.value))}</span></li>`;
}

/** Round-history / win-reason strip under the score tiles (Strike). */
export function historyHtml(history: readonly ModeRoundMark[]): string {
  const items = history
    .map((r) => {
      const pip = `<li class="mode-history-pip${r.mine ? " is-mine" : ""}" data-reason="${escapeHtml(r.reason)}"${team(r.color)} title="${escapeHtml(r.label)}" aria-label="${escapeHtml(r.label)}">${escapeHtml(r.mark)}</li>`;
      return r.halfBreak ? `${pip}<li class="mode-history-half" aria-hidden="true"></li>` : pip;
    })
    .join("");
  return `<ol class="mode-history" aria-label="Round history">${items}</ol>`;
}

/** The bar's markup: caption, the tiles with the clock in their middle, round history, the leaderboard. */
export function barHtml(m: ModeHudModel): string {
  const half = Math.ceil(m.scores.length / 2);
  const clock = !m.clock
    ? `<span class="mode-clock mode-clock--none">·</span>`
    : Number.isFinite(m.clock.seconds)
      ? `<span class="mode-clock${m.clock.urgent ? " is-urgent" : ""}">${clockText(m.clock.seconds)}</span>`
      : // A clock that never runs out (no time limit): ∞.
        `<span class="mode-clock mode-clock--endless" title="No time limit" aria-label="No time limit">∞</span>`;
  const tiles = [...m.scores.slice(0, half).map(tile), clock, ...m.scores.slice(half).map(tile)].join("");
  const history = m.history && m.history.length > 0 ? historyHtml(m.history) : "";
  const board = m.board.length > 0 ? `<ol class="mode-board">${m.board.map(place).join("")}</ol>` : "";
  return `<p class="mode-caption">${escapeHtml(m.title)}<span class="mode-goal">${escapeHtml(m.goal)}</span></p><div class="mode-scores">${tiles}</div>${history}${board}`;
}

/** A five-pointed star in a 24 × 24 box (the rating's: filled when earned, an outline when not). */
const STAR = "M12 2.6l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.6l-5.9 3.2 1.2-6.6-4.8-4.6 6.6-.9z";

/** A rating's markup: `of` stars in a row, the first `earned` of them filled (said in words for a reader). */
export function ratingHtml(r: NonNullable<ModeBanner["rating"]>): string {
  const of = Math.max(0, Math.floor(r.of));
  const earned = Math.min(of, Math.max(0, Math.floor(r.earned)));
  const star = (i: number): string => `<svg class="mode-star${i < earned ? " is-earned" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg>`;
  return `<p class="mode-rating" role="img" aria-label="${earned} of ${of} stars">${Array.from({ length: of }, (_, i) => star(i)).join("")}</p>`;
}

/** A result's facts, line by line: what was counted, what it came to. */
function factsHtml(facts: NonNullable<ModeBanner["facts"]>): string {
  return `<dl class="mode-facts">${facts.map((f) => `<div class="mode-fact"><dt>${escapeHtml(f.label)}</dt><dd>${escapeHtml(f.value)}</dd></div>`).join("")}</dl>`;
}

/**
 * Is the match bar shown for model `m`: a mode with its own top line (its `objective`: ui/stealth-hud.ts; the Tutorial's
 * `lesson`: ui/lesson-card.ts) shows none; nor, under a result, does a bar with nothing on it but its title.
 */
export const showsBar = (m: ModeHudModel | null): boolean => !!m && !m.objective && !m.lesson && !(m.banner && m.scores.length === 0 && m.clock === null);

/** Something to do at a match's end: its id (the button's `data-action`) and what the button says. */
export interface ModeAction {
  readonly id: string;
  readonly label: string;
}

/** What the pointer does to the actions: over one, a click on one. */
export interface ModeActionHandlers {
  point(action: number): void;
  press(action: number): void;
}

/** The actions' markup: a row of the kit's plates. */
export function actionsHtml(actions: readonly ModeAction[]): string {
  return actions.map((a) => `<button class="k-plate mode-action" type="button" tabindex="-1" data-action="${escapeHtml(a.id)}">${escapeHtml(a.label)}</button>`).join("");
}

/** The banner's markup: eyebrow, the winner in its colour, its rating, how, its facts or the podium, the countdown or what to do now. */
export function bannerHtml(b: ModeBanner): string {
  const podium = b.podium.length > 0 ? `<ol class="mode-podium">${b.podium.map(place).join("")}</ol>` : "";
  const next = b.next !== null ? `<p class="mode-next">Next match in <span class="mode-next-count">${Math.ceil(b.next)}</span></p>` : "";
  const rating = b.rating ? ratingHtml(b.rating) : "";
  const facts = b.facts && b.facts.length > 0 ? factsHtml(b.facts) : "";
  const hint = b.hint ? `<p class="mode-next mode-hint">${escapeHtml(b.hint)}</p>` : "";
  return `<p class="eyebrow mode-eyebrow">${escapeHtml(b.eyebrow)}</p><h2 class="mode-title"${team(b.color)}>${escapeHtml(b.title)}</h2>${rating}<p class="mode-detail">${escapeHtml(b.detail)}</p>${facts}${podium}${next}${hint}`;
}

export class ModeHudView {
  readonly bar: HTMLElement;
  readonly banner: HTMLElement;
  /** The way on from the match's end, under the banner (empty unless `offer` was given some). */
  readonly actions: HTMLElement;
  /** End-of-match map & mode vote widget mounted inside the banner above the actions. */
  readonly mapVote: MapVoteView;
  private offered: readonly ModeAction[] = [];
  private handlers: ModeActionHandlers | null = null;
  /** The action in focus, and whether it waits for the keyboard's focus (asked for before the banner was up: nothing hidden takes it). */
  private focus = 0;
  private focusDue = false;
  private readonly w = new Writer();
  private readonly root: HTMLElement;
  /** The Tutorial's step card (ui/lesson-card.ts): the lesson in hand, under the banner. */
  readonly lesson: LessonCard;

  constructor(mount: HTMLElement) {
    this.root = mount;
    this.lesson = new LessonCard(mount);
    this.bar = fromHtml(
      `<section class="mode-bar" data-ui="mode-bar" data-hud-band aria-label="Match" hidden><div class="mode-bar-body" data-ui="mode-bar-body"></div><div class="mode-deal" data-ui="mode-deal" hidden><div data-ui="mode-deal-card"></div><div class="mode-deal-notes" data-ui="mode-deal-notes"></div></div></section>`,
    );
    this.banner = fromHtml(
      `<section class="mode-banner" data-ui="mode-banner" aria-live="polite" hidden><div class="mode-banner-body" data-ui="mode-banner-body"></div><nav class="mode-actions" data-ui="mode-actions" aria-label="What next" hidden></nav></section>`,
    );
    this.actions = part(this.banner, "mode-actions");
    this.mapVote = new MapVoteView(this.banner);
    this.banner.insertBefore(this.mapVote.root, this.actions);
    const at = (target: EventTarget | null): number => {
      const id = (target as HTMLElement | null)?.closest<HTMLElement>("[data-action]")?.dataset.action;
      return this.offered.findIndex((a) => a.id === id);
    };
    this.actions.addEventListener("click", (e) => {
      const i = at(e.target);
      if (i >= 0) this.handlers?.press(i);
    });
    this.actions.addEventListener("pointermove", (e) => {
      const i = at(e.target);
      if (i >= 0 && i !== this.focus) this.handlers?.point(i);
    });
    mount.append(this.bar, this.banner);
  }

  /** What the player may do at a match's end (in order), and who hears the pointer on them; shown by `showActions`. */
  offer(actions: readonly ModeAction[], handlers: ModeActionHandlers): void {
    this.offered = actions;
    this.handlers = handlers;
    this.actions.innerHTML = actionsHtml(actions);
  }

  /** Show the way on under the banner, or take it away; shown, the action in focus takes the keyboard's focus. */
  showActions(on: boolean): void {
    const shown = on && this.offered.length > 0;
    if (this.actions.hidden === !shown) return;
    this.actions.hidden = !shown;
    this.focusDue = shown;
    this.focusNow();
  }

  /** Light action `action` as the one in focus; `grab`: it takes the keyboard's focus too (not while the pointer leads). */
  setActionFocus(action: number, grab = true): void {
    this.focus = action;
    this.actions.querySelectorAll<HTMLElement>(".mode-action").forEach((b, i) => setFocusMark(b, i === action));
    this.focusDue = grab;
    this.focusNow();
  }

  /** The keyboard's focus to the action in focus, once it can take it: the actions shown and the banner up. */
  private focusNow(): void {
    if (!this.focusDue || this.banner.hidden || this.actions.hidden) return;
    this.focusDue = false;
    this.actions.querySelectorAll<HTMLElement>(".mode-action")[this.focus]?.focus({ preventScroll: true });
  }

  /** Render the end-of-match map & mode vote panel (null hides it). */
  renderVote(state: MapVoteState | null, onCast?: (choice: number) => void): void {
    this.mapVote.render(state, onCast);
  }

  /** What was rebound: the keys a lesson's card prints go through it (ui/key-labels.ts). */
  set keys(labels: KeyLabels) {
    this.lesson.keys = labels;
  }

  /** Show the mode's HUD now (null: none — the sandbox). */
  render(m: ModeHudModel | null): void {
    this.lesson.render(m);
    const bar = showsBar(m);
    show(this.bar, bar);
    this.root.classList.toggle("has-mode", !!m);
    const b = m?.banner ?? null;
    show(this.banner, !!b);
    this.focusNow();
    // The banner has the centre and the top: the sandbox's rule chips step aside while it is up (and under a board).
    this.root.classList.toggle("has-mode-banner", !!b && b.look !== "announcement");
    this.root.classList.toggle("has-mode-board", !!m && m.board.length > 0);
    this.root.classList.toggle("has-mode-deal", bar && !!m?.deal);
    // A caption leaves the scene to be seen: the rest of the HUD steps back (css/mode-kit.css).
    this.root.classList.toggle("has-mode-caption", b?.look === "caption");
    // Over a result set in the kit's print the bar is the final score, and wears the same print (css/mode-kit.css);
    // while the match is played it keeps the HUD's own.
    this.look(this.bar, b?.look === "announcement" ? undefined : b?.look);
    if (!m) return;
    if (bar) {
      this.w.html(part(this.bar, "mode-bar-body"), barHtml(m));
      if (m.dress) this.w.data(this.bar, "dress", m.dress);
      else if (this.bar.dataset.dress !== undefined) delete this.bar.dataset.dress;
      // The card is written only when a new one is dealt, so it is dealt once (css/mode-wildcard.css), not every second.
      const deal = part(this.bar, "mode-deal");
      show(deal, !!m.deal);
      if (m.deal) {
        this.w.html(part(deal, "mode-deal-card"), dealHtml(m.deal));
        this.w.html(part(deal, "mode-deal-notes"), dealNotesHtml(m.deal));
      }
    }
    if (b) {
      this.w.data(this.banner, "outcome", b.outcome);
      // The kit's print, at the centre or as a caption.
      this.look(this.banner, b.look);
      this.w.html(part(this.banner, "mode-banner-body"), bannerHtml(b));
    }
  }

  /**
   * `node` in the kit's print (`look`: how it is set; its tokens are the class's: ui/kit/tokens.css) — or, with none,
   * in the HUD's own: the attribute is then not there at all. css/mode-kit.css asks for `[data-look]`, which an empty
   * one would answer.
   */
  private look(node: HTMLElement, look: string | undefined): void {
    if (look) this.w.data(node, "look", look);
    else if (node.dataset.look !== undefined) delete node.dataset.look;
    node.classList.toggle("kit", !!look);
  }

  /** The banner is up (the centre is the mode's: the respawn prompt waits). */
  get bannerShown(): boolean {
    return !this.banner.hidden && this.banner.dataset.look !== "announcement";
  }

  /** The banner up is a caption under the scene, which is left to be seen (not a card at the centre). */
  get caption(): boolean {
    return !this.banner.hidden && this.banner.dataset.look === "caption";
  }
}
