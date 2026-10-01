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
 * (`look`: at the centre, or as a caption under the scene) and name the keys
 * that act on it (`keys`): each is a key cap that can be clicked too.
 */
import type { ModeBanner, ModeHudModel, ModeScore } from "../client/looks/mode-huds";
import { escapeHtml, fromHtml, part, show, Writer } from "./dom";

/** m:ss, counting up to the next whole second (the clock reads 0:00 only when time is up). */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A colour for a `--team` custom property (none: the stylesheet's default). */
const team = (color: string | null): string => (color ? ` style="--team:${escapeHtml(color)}"` : "");

/** A score tile on the bar. */
function tile(s: ModeScore): string {
  const cls = `mode-tile${s.mine ? " is-mine" : ""}${s.lead ? " is-lead" : ""}`;
  const note = s.note ? `<span class="mode-tile-note">${escapeHtml(s.note)}</span>` : "";
  return `<span class="${cls}"${team(s.color)}><span class="mode-tile-name">${escapeHtml(s.label)}${note}</span><span class="mode-tile-score">${s.value}</span></span>`;
}

/** A row of a leaderboard or the podium: place, name, score. */
function place(s: ModeScore): string {
  return `<li class="mode-place${s.mine ? " is-mine" : ""}"${team(s.color)}><span class="mode-rank">${s.rank}</span><span class="mode-place-name">${escapeHtml(s.label)}</span><span class="mode-place-score">${s.value}</span></li>`;
}

/** The bar's markup: caption, the tiles with the clock in their middle, the leaderboard. */
export function barHtml(m: ModeHudModel): string {
  const half = Math.ceil(m.scores.length / 2);
  const clock = m.clock ? `<span class="mode-clock${m.clock.urgent ? " is-urgent" : ""}">${clockText(m.clock.seconds)}</span>` : `<span class="mode-clock mode-clock--none">·</span>`;
  const tiles = [...m.scores.slice(0, half).map(tile), clock, ...m.scores.slice(half).map(tile)].join("");
  const board = m.board.length > 0 ? `<ol class="mode-board">${m.board.map(place).join("")}</ol>` : "";
  return `<p class="mode-caption">${escapeHtml(m.title)}<span class="mode-goal">${escapeHtml(m.goal)}</span></p><div class="mode-scores">${tiles}</div>${board}`;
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

/** What a banner's key does: `again` starts the match again (the first key of a banner that offers it), `menu` opens the menu. */
export type BannerAct = "again" | "menu";

/** The keys that act on a banner: a key cap and what it does, each a button (the pointer may press it too). */
export function keysHtml(b: ModeBanner): string {
  if (!b.keys || b.keys.length === 0) return "";
  const key = ([cap, what]: readonly [string, string], i: number): string => {
    const act: BannerAct = b.again && i === 0 ? "again" : "menu";
    return `<button type="button" class="mode-key" data-act="${act}" tabindex="-1"><span class="k-key">${escapeHtml(cap)}</span><span class="k-label">${escapeHtml(what)}</span></button>`;
  };
  return `<p class="mode-keys">${b.keys.map(key).join("")}</p>`;
}

/** The banner's markup: eyebrow, the winner in its colour, its rating, how, its facts or the podium, the countdown or what to do now. */
export function bannerHtml(b: ModeBanner): string {
  const podium = b.podium.length > 0 ? `<ol class="mode-podium">${b.podium.map(place).join("")}</ol>` : "";
  const next = b.next !== null ? `<p class="mode-next">Next match in <span class="mode-next-count">${Math.ceil(b.next)}</span></p>` : "";
  const rating = b.rating ? ratingHtml(b.rating) : "";
  const facts = b.facts && b.facts.length > 0 ? factsHtml(b.facts) : "";
  const hint = b.hint ? `<p class="mode-next mode-hint">${escapeHtml(b.hint)}</p>` : "";
  return `<p class="eyebrow mode-eyebrow">${escapeHtml(b.eyebrow)}</p><h2 class="mode-title"${team(b.color)}>${escapeHtml(b.title)}</h2>${rating}<p class="mode-detail">${escapeHtml(b.detail)}</p>${facts}${podium}${next}${hint}${keysHtml(b)}`;
}

/** Is the match bar shown for model `m`: a mode with its own top line (its `objective`: ui/stealth-hud.ts) shows none. */
export const showsBar = (m: ModeHudModel | null): boolean => !!m && !m.objective;

/** What a banner's keys do (the game's: ui/game-ui.ts). */
export interface BannerActions {
  again(): void;
  menu(): void;
}

export class ModeHudView {
  readonly bar: HTMLElement;
  readonly banner: HTMLElement;
  private readonly w = new Writer();
  private readonly root: HTMLElement;

  /** The banner up offers another go (`ModeBanner.again`): confirm, or a click on its key, takes it. */
  offersAgain = false;

  constructor(
    mount: HTMLElement,
    private readonly actions: BannerActions | null = null,
  ) {
    this.root = mount;
    this.bar = fromHtml(`<section class="mode-bar" data-ui="mode-bar" aria-label="Match" hidden></section>`);
    this.banner = fromHtml(`<section class="mode-banner" data-ui="mode-banner" aria-live="polite" hidden><div class="mode-banner-body" data-ui="mode-banner-body"></div></section>`);
    mount.append(this.bar, this.banner);
    this.banner.addEventListener("click", this.onClick);
  }

  dispose(): void {
    this.banner.removeEventListener("click", this.onClick);
  }

  /** Show the mode's HUD now (null: none — the sandbox). */
  render(m: ModeHudModel | null): void {
    const bar = showsBar(m);
    show(this.bar, bar);
    this.root.classList.toggle("has-mode", !!m);
    const b = m?.banner ?? null;
    show(this.banner, !!b);
    this.offersAgain = !!b?.again;
    // The banner has the centre and the top: the sandbox's rule chips step aside while it is up (and under a board).
    this.root.classList.toggle("has-mode-banner", !!b);
    this.root.classList.toggle("has-mode-board", !!m && m.board.length > 0);
    // A caption leaves the scene to be seen: the rest of the HUD steps back (css/mode-kit.css).
    this.root.classList.toggle("has-mode-caption", b?.look === "caption");
    if (!m) return;
    if (bar) this.w.html(this.bar, barHtml(m));
    if (b) {
      this.w.data(this.banner, "outcome", b.outcome);
      // The kit's print (its tokens are the class's: ui/kit/tokens.css), at the centre or as a caption.
      this.w.data(this.banner, "look", b.look ?? "");
      this.banner.classList.toggle("kit", !!b.look);
      this.w.html(part(this.banner, "mode-banner-body"), bannerHtml(b));
    }
  }

  /** The banner is up (the centre is the mode's: the respawn prompt waits). */
  get bannerShown(): boolean {
    return !this.banner.hidden;
  }

  /** A click on one of the banner's keys does what the key does. */
  private readonly onClick = (e: Event): void => {
    const key = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-act]");
    if (!key || !this.actions) return;
    if (key.dataset.act === "again") this.actions.again();
    else this.actions.menu();
  };
}
