/**
 * Shardfall's own HUD (css/shardfall.css): **the ability bar** at the bottom centre — the hero's crest and shield,
 * four tiles (key, glyph, a cooldown sweeping round, charge pips; the ultimate's tile with a pip a point) and the
 * shards (◆) it holds — and **the shard** under the match bar: when it falls, then each side's charge, and whether it
 * is being charged or fought over. Markup once; each frame writes only what changed.
 */
import { escapeHtml, fromHtml, part, safeCssColor, show, Writer } from "../dom";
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
  return `<p class="sf-tip-head"><kbd>${escapeHtml(t.key)}</kbd><b>${escapeHtml(t.name)}</b></p><p class="sf-tip-cost">${escapeHtml(cost)}</p><p class="sf-tip-detail">${escapeHtml(t.detail)}</p>`;
}

/** A tile's markup, its numbers aside (written each frame). */
function tileHtml(t: AbilityTile, i: number): string {
  const pips = t.ult
    ? Array.from({ length: t.ult.cost }, () => "<i></i>").join("")
    : t.most > 1 ? Array.from({ length: t.most }, () => "<i></i>").join("") : "";
  return `<li class="sf-tile${t.ult ? " sf-ult" : ""}" data-slot="${i}">
    <span class="sf-tile-face">${glyph(t.icon, t.ult ? 30 : 26)}<b class="sf-tile-left"></b></span>
    <kbd>${escapeHtml(t.key)}</kbd>
    <span class="sf-pips">${pips}</span>
  </li>`;
}

interface TileRef {
  readonly el: HTMLElement;
  readonly left: HTMLElement;
  readonly pips: HTMLCollection;
}

interface TileRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly midX: number;
}

export class ShardfallHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private hero = "";
  /** The pointer, in the page (the HUD takes no pointer events: the aim goes through it); the tile it is over (-1). */
  private readonly pointer = { x: -1, y: -1 };
  private pointerDirty = false;
  private rectsDirty = true;
  private barShown = false;
  private tip = -1;
  private tileRefs: TileRef[] = [];
  private tileRects: TileRect[] = [];
  private readonly observer: ResizeObserver | null = null;
  private readonly move = (e: PointerEvent): void => {
    if (this.pointer.x === e.clientX && this.pointer.y === e.clientY) return;
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    this.pointerDirty = true;
  };
  private readonly onResize = (): void => {
    this.rectsDirty = true;
  };

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-shard", "sf-ours", "sf-theirs", "sf-shard-text", "sf-bar", "sf-name", "sf-role", "sf-shield", "sf-tiles", "sf-gold", "sf-tip"]) this.p[name] = part(this.root, name);
    window.addEventListener("pointermove", this.move, { passive: true });
    window.addEventListener("resize", this.onResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(this.onResize);
      this.observer.observe(this.p["sf-bar"]!);
    }
  }

  /** Cache tile bounding boxes once on layout/hero change so steady frames never force synchronous layout. */
  private measureTiles(): void {
    this.rectsDirty = false;
    const rects: TileRect[] = [];
    for (let i = 0; i < this.tileRefs.length; i++) {
      const li = this.tileRefs[i]!.el;
      const r = li.getBoundingClientRect();
      rects.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, midX: li.offsetLeft + li.offsetWidth / 2 });
    }
    this.tileRects = rects;
  }

  /** The tooltip of the tile under the pointer, or none (hit-tests cached rects; no per-frame DOM reads). */
  private renderTip(bar: BarModel): void {
    if (!this.pointerDirty && !this.rectsDirty && this.tip >= -1) return;
    this.pointerDirty = false;
    const { x, y } = this.pointer;
    let over = -1;
    if (x >= 0 || y >= 0) {
      if (this.rectsDirty) this.measureTiles();
      for (let i = 0; i < this.tileRects.length; i++) {
        const r = this.tileRects[i]!;
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) over = i;
      }
    }
    const tip = this.p["sf-tip"]!;
    if (over !== this.tip) {
      this.tip = over;
      const t = bar.tiles[over];
      show(tip, !!t);
      if (t) {
        tip.innerHTML = tipHtml(t);
        tip.style.left = `${this.tileRects[over]!.midX}px`;
      }
    }
  }

  render(bar: BarModel | null, shard: ShardModel | null): void {
    this.renderShard(shard);
    const visible = bar !== null;
    show(this.p["sf-bar"]!, visible);
    if (!bar) {
      this.barShown = false;
      return;
    }
    if (!this.barShown) {
      this.barShown = true;
      this.rectsDirty = true;
    }
    const root = this.p["sf-bar"]!;
    const heroChanged = bar.hero.id !== this.hero;
    // Measure before DOM writes when layout changed under the same hero (avoids write->read reflow).
    if (!heroChanged && this.rectsDirty && (this.pointer.x >= 0 || this.pointer.y >= 0)) this.measureTiles();
    if (heroChanged) {
      this.hero = bar.hero.id;
      const safeHeroColor = safeCssColor(bar.hero.color);
      if (safeHeroColor) root.style.setProperty("--hero", safeHeroColor);
      const list = this.p["sf-tiles"]!;
      list.innerHTML = bar.tiles.map(tileHtml).join("");
      this.tileRefs = Array.from(list.children, (node) => {
        const el = node as HTMLElement;
        return { el, left: el.querySelector<HTMLElement>(".sf-tile-left")!, pips: el.querySelector(".sf-pips")!.children };
      });
      this.tileRects = [];
      this.rectsDirty = true;
      this.pointerDirty = true;
      this.tip = -2;
      this.w.text(this.p["sf-name"]!, bar.hero.name);
      this.w.text(this.p["sf-role"]!, bar.hero.role);
    }
    this.w.data(root, "live", bar.live ? "1" : "0");
    this.w.text(this.p["sf-shield"]!, bar.shield > 0 ? `${bar.shield}` : "");
    this.w.text(this.p["sf-gold"]!, bar.gold.toLocaleString("en-US"));
    for (let i = 0; i < bar.tiles.length; i++) {
      const ref = this.tileRefs[i];
      if (!ref) continue;
      const t = bar.tiles[i]!;
      const cooling = !t.ult && t.left > 0;
      this.w.data(ref.el, "ready", t.ready ? "1" : "0");
      this.w.data(ref.el, "cooling", cooling && !t.ready ? "1" : "0");
      this.w.prop(ref.el, "--sweep", cooling ? (1 - t.left / Math.max(0.01, t.total)).toFixed(3) : "1");
      this.w.text(ref.left, cooling && !t.ready ? String(Math.ceil(t.left)) : "");
      const lit = t.ult ? t.ult.points : t.charges;
      for (let n = 0; n < ref.pips.length; n++) this.w.data(ref.pips[n] as HTMLElement, "on", n < lit ? "1" : "0");
    }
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
    window.removeEventListener("resize", this.onResize);
    this.observer?.disconnect();
    this.root.remove();
  }
}
