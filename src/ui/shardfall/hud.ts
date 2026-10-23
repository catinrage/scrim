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
    <div class="sf-tip" data-ui="sf-tip" hidden></div>
  </div>
</section>`;

/** What a tile's tooltip tells: its key and name, its cooldown (or its cost in points), what it does. */
function tipHtml(t: AbilityTile): string {
  const cost = t.ult ? `Ultimate · ${t.ult.cost} points` : `${t.total} s cooldown${t.most > 1 ? ` · ${t.most} charges` : ""}`;
  return `<p class="sf-tip-head"><kbd>${t.key}</kbd><b>${escapeHtml(t.name)}</b></p><p class="sf-tip-cost">${cost}</p><p class="sf-tip-detail">${escapeHtml(t.detail)}</p>`;
}

/** A tile's markup, its numbers aside (written each frame). */
function tileHtml(t: AbilityTile, i: number): string {
  const pips = t.ult
    ? Array.from({ length: t.ult.cost }, () => "<i></i>").join("")
    : t.most > 1 ? Array.from({ length: t.most }, () => "<i></i>").join("") : "";
  return `<li class="sf-tile${t.ult ? " sf-ult" : ""}" data-slot="${i}">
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
  /** The pointer, in the page (the HUD takes no pointer events: the aim goes through it); the tile it is over (-1). */
  private pointer = { x: -1, y: -1 };
  private tip = -1;
  private readonly move = (e: PointerEvent): void => { this.pointer = { x: e.clientX, y: e.clientY }; };

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-shard", "sf-ours", "sf-theirs", "sf-shard-text", "sf-bar", "sf-name", "sf-role", "sf-shield", "sf-tiles", "sf-gold", "sf-tip"]) this.p[name] = part(this.root, name);
    window.addEventListener("pointermove", this.move, { passive: true });
  }

  /** The tooltip of the tile under the pointer, or none. */
  private renderTip(bar: BarModel): void {
    const tiles = this.p["sf-tiles"]!.children, { x, y } = this.pointer;
    let over = -1;
    for (let i = 0; i < tiles.length; i++) {
      const r = tiles[i]!.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) over = i;
    }
    const tip = this.p["sf-tip"]!;
    if (over !== this.tip) {
      this.tip = over;
      const t = bar.tiles[over];
      tip.hidden = !t;
      if (t) {
        tip.innerHTML = tipHtml(t);
        const li = tiles[over] as HTMLElement;
        tip.style.left = `${li.offsetLeft + li.offsetWidth / 2}px`;
      }
    }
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
      this.tip = -2;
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
    this.renderTip(bar);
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
    window.removeEventListener("pointermove", this.move);
    this.root.remove();
  }
}
