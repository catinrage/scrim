/**
 * Shardfall's hero pick (css/shardfall.css): the screen before the first round. Ten cards in four rows by role, each
 * in its hero's colour; the hero under the pointer (or the one picked) told whole on the right — its innate, its four
 * abilities with their keys, how to play against it; the team along the bottom with what each has picked, and the
 * clock. A card is a button: pressing it asks for that hero (the script answers by the team's picks). In a game of
 * one person, once that person has picked, "Start now" ends the pick (`!skip`).
 */
import { escapeHtml, fromHtml, part, safeCssColor, show, styleColorAttr, Writer } from "../dom";
import { glyph } from "./icons";
import type { SelectModel } from "./model";
import { heroById, type HeroDef } from "../../sim/content/shardfall";

const MARKUP = /* html */ `
<section class="sf-select kit" data-ui="sf-select" aria-label="Choose your hero" hidden>
  <header class="sf-select-head">
    <p class="sf-eyebrow">Shardfall · round 1</p>
    <h2>Choose your hero</h2>
    <button class="sf-skip" data-ui="sf-skip" type="button" hidden>Start now</button>
    <p class="sf-select-clock" data-ui="sf-select-clock"></p>
  </header>
  <div class="sf-select-body">
    <div class="sf-roles" data-ui="sf-roles"></div>
    <article class="sf-detail" data-ui="sf-detail"></article>
  </div>
  <ol class="sf-team" data-ui="sf-team"></ol>
</section>`;

function detailHtml(h: HeroDef, mine: boolean): string {
  const abilities = h.abilities.map((a) => `<li>
      <span class="sf-ab-glyph">${glyph(a.icon, 26)}</span>
      <div><p class="sf-ab-name"><kbd>${escapeHtml(a.slot.toUpperCase())}</kbd>${escapeHtml(a.name)}${a.slot === "x" ? `<em>${a.cooldown} points</em>` : `<em>${a.cooldown} s${a.charges ? ` · ${a.charges} charges` : ""}</em>`}</p>
      <p class="sf-ab-detail">${escapeHtml(a.detail)}</p></div>
    </li>`).join("");
  return `<p class="sf-eyebrow">${escapeHtml(h.role)} · ${h.hp} health${mine ? " · <b>picked</b>" : ""}</p>
    <h3>${escapeHtml(h.name)}</h3>
    <p class="sf-detail-title">${escapeHtml(h.title)} · <span>${escapeHtml(h.gun.name)}</span></p>
    <div class="sf-innate"><p class="sf-ab-name"><kbd>◇</kbd>${escapeHtml(h.innate.name)}<em>innate</em></p><p class="sf-ab-detail">${escapeHtml(h.innate.detail)}</p></div>
    <ol class="sf-abilities">${abilities}</ol>
    <p class="sf-counter"><b>Against ${escapeHtml(h.name)}:</b> ${escapeHtml(h.counter)}</p>`;
}

export class ShardfallSelect {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  /** The hero under the pointer ("": none — the one picked is told). */
  private hover = "";
  private shown = "";

  constructor(mount: HTMLElement, pick: (hero: string) => void, skip: () => void) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-select-clock", "sf-skip", "sf-roles", "sf-detail", "sf-team"]) this.p[name] = part(this.root, name);
    this.p["sf-skip"]!.addEventListener("click", skip);
    const roles = this.p["sf-roles"]!;
    roles.addEventListener("click", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-hero]");
      if (card && card.dataset.state !== "taken") pick(card.dataset.hero!);
    });
    roles.addEventListener("pointerover", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-hero]");
      this.hover = card?.dataset.hero ?? "";
    });
    roles.addEventListener("pointerleave", () => (this.hover = ""));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  render(m: SelectModel | null): void {
    if (this.root.hidden !== (m === null)) this.root.hidden = m === null;
    if (!m) return;
    // A pick with no clock to speak of (the demo's) shows none.
    this.w.text(this.p["sf-select-clock"]!, m.left > 600 ? "" : `${Math.ceil(m.left)}`);
    show(this.p["sf-skip"]!, m.skip);
    this.w.html(this.p["sf-roles"]!, m.roles.map((r) => `<div class="sf-role">
        <p class="sf-role-name">${glyph(r.id, 16)}${escapeHtml(r.name)}<span>${escapeHtml(r.detail)}</span></p>
        <div class="sf-cards">${r.cards.map((c) => `<button class="sf-card" data-hero="${escapeHtml(c.hero.id)}" data-state="${escapeHtml(c.state)}"${styleColorAttr("--hero", c.hero.color)}>
            <span class="sf-card-glyph">${glyph(c.hero.abilities[3].icon, 30)}</span>
            <span class="sf-card-name">${escapeHtml(c.hero.name)}</span>
            <span class="sf-card-by">${c.state === "taken" ? escapeHtml(c.by) : c.state === "mine" ? "You" : ""}</span>
          </button>`).join("")}</div>
      </div>`).join(""));
    const tell = heroById(this.hover) ?? m.mine ?? m.roles[0]!.cards[0]!.hero;
    const key = `${tell.id}:${m.mine?.id ?? ""}`;
    if (key !== this.shown) {
      this.shown = key;
      const safeColor = safeCssColor(tell.color);
      if (safeColor) this.p["sf-detail"]!.style.setProperty("--hero", safeColor);
      this.p["sf-detail"]!.innerHTML = detailHtml(tell, m.mine?.id === tell.id);
    }
    this.w.html(this.p["sf-team"]!, m.team.map((t) => {
      const h = heroById(t.hero);
      return `<li data-me="${t.me ? 1 : 0}"${styleColorAttr("--hero", h?.color ?? "#6b6157")}><span>${h ? glyph(h.abilities[3].icon, 18) : glyph("shard", 18)}</span><b>${escapeHtml(h?.name ?? "Choosing…")}</b><em>${escapeHtml(t.name)}</em></li>`;
    }).join(""));
  }

  dispose(): void {
    this.root.remove();
  }
}
