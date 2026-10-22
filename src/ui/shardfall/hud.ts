/**
 * Shardfall's own HUD (css/shardfall.css): **the ability bar** at the bottom centre — the hero's crest and shield,
 * four tiles (key, glyph, a cooldown sweeping round, charge pips; the ultimate's tile with a pip a point) and the
 * shards (◆) it holds — and **the shard** under the match bar: when it falls, then each side's charge, and whether it
 * is being charged or fought over. Markup once; each frame writes only what changed.
 */
import { escapeHtml, fromHtml, part, show, Writer } from "../dom";
import { glyph } from "./icons";
import type { AbilityTile, BarModel, ShardModel } from "./model";

const MARKUP = /* html */ `
<section class="sf-hud kit" data-ui="sf-hud" aria-label="Abilities">
  <div class="sf-shard" data-ui="sf-shard" data-tone="calm" hidden>
    <div class="sf-shard-side sf-shard-ours"><i data-ui="sf-ours"></i></div>
    <div class="sf-shard-gem">${glyph("shard", 22)}</div>
    <div class="sf-shard-side sf-shard-theirs"><i data-ui="sf-theirs"></i></div>
    <p class="sf-shard-text" data-ui="sf-shard-text"></p>
  </div>
  <div class="sf-bar" data-ui="sf-bar" hidden>
    <div class="sf-crest">
      <span class="sf-crest-name" data-ui="sf-name"></span>
      <span class="sf-crest-role" data-ui="sf-role"></span>
      <span class="sf-crest-shield" data-ui="sf-shield"></span>
    </div>
    <ol class="sf-tiles" data-ui="sf-tiles"></ol>
    <div class="sf-gold"><b data-ui="sf-gold"></b><span>◆</span></div>
  </div>
</section>`;

/** A tile's markup, its numbers aside (written each frame). */
function tileHtml(t: AbilityTile, i: number): string {
  const pips = t.ult
    ? Array.from({ length: t.ult.cost }, () => "<i></i>").join("")
    : t.most > 1 ? Array.from({ length: t.most }, () => "<i></i>").join("") : "";
  return `<li class="sf-tile${t.ult ? " sf-ult" : ""}" data-slot="${i}" title="${escapeHtml(`${t.name} · ${t.detail}`)}">
    <span class="sf-tile-face">${glyph(t.icon, t.ult ? 30 : 26)}<b class="sf-tile-left"></b></span>
    <kbd>${t.key}</kbd>
    <span class="sf-pips">${pips}</span>
  </li>`;
}

export class ShardfallHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private hero = "";

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-shard", "sf-ours", "sf-theirs", "sf-shard-text", "sf-bar", "sf-name", "sf-role", "sf-shield", "sf-tiles", "sf-gold"]) this.p[name] = part(this.root, name);
  }

  render(bar: BarModel | null, shard: ShardModel | null): void {
    this.renderShard(shard);
    show(this.p["sf-bar"]!, bar !== null);
    if (!bar) return;
    const root = this.p["sf-bar"]!;
    if (bar.hero.id !== this.hero) {
      this.hero = bar.hero.id;
      root.style.setProperty("--hero", bar.hero.color);
      this.p["sf-tiles"]!.innerHTML = bar.tiles.map(tileHtml).join("");
      this.w.text(this.p["sf-name"]!, bar.hero.name);
      this.w.text(this.p["sf-role"]!, bar.hero.role);
    }
    this.w.data(root, "live", bar.live ? "1" : "0");
    this.w.text(this.p["sf-shield"]!, bar.shield > 0 ? `${bar.shield}` : "");
    this.w.text(this.p["sf-gold"]!, bar.gold.toLocaleString("en-US"));
    const tiles = this.p["sf-tiles"]!.children;
    bar.tiles.forEach((t, i) => {
      const li = tiles[i] as HTMLElement | undefined;
      if (!li) return;
      const cooling = !t.ult && t.left > 0;
      this.w.data(li, "ready", t.ready ? "1" : "0");
      this.w.data(li, "cooling", cooling && !t.ready ? "1" : "0");
      this.w.prop(li, "--sweep", cooling ? (1 - t.left / Math.max(0.01, t.total)).toFixed(3) : "1");
      this.w.text(li.querySelector<HTMLElement>(".sf-tile-left")!, cooling && !t.ready ? String(Math.ceil(t.left)) : "");
      const pips = li.querySelector(".sf-pips")!.children;
      const lit = t.ult ? t.ult.points : t.charges;
      for (let n = 0; n < pips.length; n++) this.w.data(pips[n] as HTMLElement, "on", n < lit ? "1" : "0");
    });
  }

  private renderShard(m: ShardModel | null): void {
    const el = this.p["sf-shard"]!;
    show(el, m !== null);
    if (!m) return;
    this.w.data(el, "tone", m.tone);
    this.w.prop(this.p["sf-ours"]!, "--fill", m.ours.toFixed(3));
    this.w.prop(this.p["sf-theirs"]!, "--fill", m.theirs.toFixed(3));
    this.w.text(this.p["sf-shard-text"]!, m.falls !== null && m.tone === "calm" ? `${m.text} ${Math.ceil(m.falls)}` : m.text);
  }

  dispose(): void {
    this.root.remove();
  }
}
