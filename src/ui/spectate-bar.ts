/**
 * The spectator's bar (client/systems/spectate.ts): while the local player is down and watches, low in the middle of
 * the screen — whom its camera follows ("Spectating · Ada", her side) or "Free camera", the match's rule ("Team only"),
 * the one followed as CS shows them (health ✚, armour ◈ where its side is told it, the weapon in hand), and the keys
 * (next, previous, the free camera and back; in the free camera, move, faster, zoom; for one with no soldier, the team
 * menu's — the way to play: ui/team-menu.ts). Where the dead watch nobody
 * (the rule None) and wait for the next round, a single line says so — "Waiting for the next round" — over the
 * darkened screen; a respawn's own prompt says its time (ui/hud-view.ts). In a mode with respawns, once the respawn is
 * ready the key it shares with the free camera's (Space) says Respawn.
 *
 * The keys are printed by action (`spectateNext` …: core/bindings.ts), not by label: they share their keys with
 * play's, and are rebound apart from them. In the HUD's own print and icons (css/spectate.css).
 */
import { DEFAULT_BINDINGS, firstToken, tokenLabel, tokensOf, type BindableAction, type Bindings } from "../core/bindings";
import { escapeHtml, fromHtml, show, Writer } from "./dom";
import { glyphSvg } from "./glyphs";

/** The one followed, as the bar shows it. */
export interface FollowedModel {
  readonly name: string;
  /** Its side's name ("Raiders"; "" in a free-for-all). */
  readonly side: string;
  /** Its team's colour (its look's CSS), or null. */
  readonly color: string | null;
  readonly hp: number;
  /** 0..1. */
  readonly hpFill: number;
  /** Its armour, where its side's is the watcher's to know (null: not told). */
  readonly armour: number | null;
  /** What is in its hand: an icon (ICONS) and a name; null: nothing. */
  readonly weapon: string | null;
  readonly weaponName: string;
}

/** What the bar shows (null: nothing — the player is not down, or a replay's own bar has the screen). */
export interface SpectateModel {
  /** "follow": a player; "free": the free camera; "none": nobody to watch — it waits. */
  readonly mode: "follow" | "free" | "none";
  /** The match's rule, as the menu prints it ("Everyone", "Team only", "None"). */
  readonly rule: string;
  readonly followed: FollowedModel | null;
  /** There is another to go to (next and previous are said only then). */
  readonly more: boolean;
  /** The free camera is the player's to take (its key is said only then). */
  readonly canFree: boolean;
  /** The line of a wait with nobody to watch ("" when the respawn's prompt has the screen). */
  readonly waiting: string;
  /** The respawn is ready: its key brings the player back (and Space, where it shares it, is no longer the free camera's). */
  readonly respawn: boolean;
  // appended (M8b: one who watches a live match — client/systems/spectate.ts)
  /** A line over whom it follows: one who watches with no soldier — "Watching with Raiders", or when it plays. Absent: none. */
  readonly note?: string;
  // appended (the team menu: ui/team-menu.ts)
  /** The team menu's key is said ("Team"): one who watches with no soldier — a spectator, a late joiner — goes back to play by it. */
  readonly team?: boolean;
}

/** The label of `action`'s first key (or mouse button, or wheel step) — "—" with none. */
export function keyOf(bindings: Bindings, action: BindableAction): string {
  const token = firstToken(bindings, action);
  return token === "" ? "—" : tokenLabel(token);
}

const cap = (label: string): string => `<kbd>${escapeHtml(label)}</kbd>`;
const hint = (key: string, what: string): string => `<span class="spec-key">${cap(key)} ${escapeHtml(what)}</span>`;

const HP_ICON = `<svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 2.5h5.6v6.7h6.7v5.6h-6.7v6.7H9.2v-6.7H2.5V9.2h6.7z"/></svg>`;
const ARMOUR_ICON = `<svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5L22.5 12L12 22.5L1.5 12ZM12 4.6L4.6 12L12 19.4L19.4 12Z"/><path d="M12 8L16 12L12 16L8 12Z"/></svg>`;
/** Health at or below this shows red, as the HUD's own. */
const LOW_HP = 30;

/** Do actions `a` and `c` share a key? */
const shareKey = (b: Bindings, a: BindableAction, c: BindableAction): boolean => tokensOf(b[a]).some((t) => tokensOf(b[c]).includes(t));

/** The keys' line for `m`: the free camera's key says what it does now — or, the respawn ready on the same key, the respawn. */
function keysLine(m: SpectateModel, b: Bindings): string {
  const out: string[] = [];
  if (m.mode === "free") out.push(hint(`${keyOf(b, "up")} ${keyOf(b, "left")} ${keyOf(b, "down")} ${keyOf(b, "right")}`, "Move"), hint(keyOf(b, "spectateFast"), "Faster"), hint("Wheel", "Zoom"));
  else if (m.more) out.push(hint(keyOf(b, "spectateNext"), "Next"), hint(keyOf(b, "spectatePrev"), "Previous"));
  const camera = m.mode === "free" ? "Follow" : m.canFree ? "Free camera" : "";
  if (camera && !(m.respawn && shareKey(b, "spectateMode", "respawn"))) out.push(hint(keyOf(b, "spectateMode"), camera));
  if (m.respawn) out.push(hint(keyOf(b, "respawn"), "Respawn"));
  if (m.team) out.push(hint(keyOf(b, "teamMenu"), "Team"));
  return out.join("");
}

/** The one followed's vitals and weapon. */
function vitals(f: FollowedModel): string {
  const low = f.hp <= LOW_HP ? " is-low" : "";
  const armour = f.armour === null ? "" : `<span class="vital vital--armour${f.armour <= 0 ? " is-empty" : ""}">${ARMOUR_ICON}<span class="vital-value">${f.armour}</span></span>`;
  const arms = f.weapon ? `<span class="spec-arms">${glyphSvg(f.weapon, "glyph spec-glyph")}<span class="spec-weapon">${escapeHtml(f.weaponName)}</span></span>` : "";
  return (
    `<div class="spec-vitals"><span class="vital vital--hp${low}">${HP_ICON}<span class="vital-value">${f.hp}</span></span>${armour}${arms}</div>` +
    `<span class="bar bar--hp spec-bar${low}" style="--fill:${f.hpFill.toFixed(3)}"><i></i></span>`
  );
}

/** The bar's markup for `m` (bindings `b`). */
export function spectateMarkup(m: SpectateModel, b: Bindings = DEFAULT_BINDINGS): string {
  const rule = `<span class="spec-rule">${escapeHtml(m.rule)}</span>`;
  if (m.mode === "none") return `<p class="spec-wait">${escapeHtml(m.waiting)}</p>`;
  const keys = `<p class="spec-keys">${keysLine(m, b)}</p>`;
  const note = m.note ? `<p class="spec-note">${escapeHtml(m.note)}</p>` : "";
  if (m.mode === "free" || !m.followed) {
    return `${note}<p class="spec-head"><span class="spec-what">${m.mode === "free" ? "Free camera" : "Spectating"}</span>${rule}</p>${keys}`;
  }
  const f = m.followed;
  const color = f.color ? ` style="--team:${escapeHtml(f.color)}"` : "";
  const side = f.side ? `<span class="spec-side">${escapeHtml(f.side)}</span>` : "";
  return `${note}<p class="spec-head"><span class="spec-what">Spectating</span><b class="spec-name"${color}>${escapeHtml(f.name)}</b>${side}${rule}</p>${vitals(f)}${keys}`;
}

export class SpectateBar {
  readonly root: HTMLElement;
  bindings: Bindings = DEFAULT_BINDINGS;
  private readonly w = new Writer();

  constructor(mount: HTMLElement) {
    this.root = fromHtml(`<section class="spec" data-ui="spectate" aria-live="polite" hidden></section>`);
    mount.append(this.root);
  }

  /** Show `m` (null: the bar goes). */
  render(m: SpectateModel | null): void {
    show(this.root, m !== null && (m.mode !== "none" || m.waiting !== ""));
    if (!m) return;
    this.root.classList.toggle("is-waiting", m.mode === "none");
    this.w.html(this.root, spectateMarkup(m, this.bindings));
  }

  dispose(): void {
    this.root.remove();
  }
}
