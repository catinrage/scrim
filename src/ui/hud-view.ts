/**
 * The HUD's corners (PLAN §4 "HUD (sketch)"): health ✚ and armour ◈ with
 * their bars bottom-left, and the stance (a figure standing or crouched, and
 * its key: the crouch round); the key strip (a key per category: 1–4 always,
 * 5–7 while they hold something), magazine │ reserve, the weapon and the belts
 * (the grenade kinds) bottom-right; the reload bar, the heat bar (an item that
 * overheats: P3c) with the spin gauge beside it (an item that spins up: a minigun's barrels, a saw's revs) and
 * hints; the respawn prompt. It prints a HudModel (format.ts) and writes the DOM only when a value moves.
 */
import { iconOf } from "../client/looks";
import { el, escapeHtml, formatKeys, fromHtml, part, replay, show, Writer } from "./dom";
import { NO_KEY_LABELS, relabelKeys, type KeyLabels } from "./key-labels";
import { ammoHint, countText, type Belt, type HudModel, type Killer, type RespawnModel } from "./format";
import { glyphSvg } from "./glyphs";

/** Health at or below this pulses red. */
const LOW_HP = 30;

/**
 * The spin gauge: a tachometer's arc (three quarters of a turn, pathLength 1, filled as the item spins up) round a
 * rotor of six barrels that turns while it is at full spin (arms.css).
 */
const SPIN_GAUGE = /* html */ `<svg class="spin-dial" viewBox="0 0 24 24" aria-hidden="true">
  <path class="spin-track" d="M5.64 18.36A9 9 0 1 1 18.36 18.36"/>
  <path class="spin-fill" d="M5.64 18.36A9 9 0 1 1 18.36 18.36" pathLength="1"/>
  <g class="spin-rotor">${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${(12 + 3.6 * Math.cos((i * Math.PI) / 3)).toFixed(2)}" cy="${(12 + 3.6 * Math.sin((i * Math.PI) / 3)).toFixed(2)}" r="1.5"/>`).join("")}</g>
</svg>`;
const RING = 2 * Math.PI * 46;

/** The stance figure: standing, and crouched (knees bent, leaning in, head low); the HUD cross-fades them by `--crouch`. */
const STANCE_ICON = /* html */ `<svg class="stance-icon" viewBox="0 0 20 28" aria-hidden="true">
  <g class="stance-up"><circle cx="10" cy="4" r="2.6"/><path d="M7.3 7.6h5.4l0.6 8.2h-6.6z"/><path d="M7.4 15.6h2.4l-0.3 10.9h-2.4zM10.2 15.6h2.4l0.6 10.9h-2.4z"/></g>
  <g class="stance-down"><circle cx="11.4" cy="11" r="2.6"/><path d="M7.1 14.6l5.4-0.6l1.3 6.3l-6.3 0.6z"/><path d="M7.6 20.4l6.6-0.5l2.3 0.9l-0.3 5.7h-2.3l0.1-4l-6.3 0.3z"/><path d="M7.1 20.6h2.4l-0.7 5.9h-2.3z"/></g>
</svg>`;

const MARKUP = /* html */ `
<div class="hud" data-ui="hud">
  <section class="hud-vitals" data-ui="vitals" aria-label="Health and armour">
    <div class="vitals-row">
      <span class="vital vital--hp" data-ui="hp"><svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 2.5h5.6v6.7h6.7v5.6h-6.7v6.7H9.2v-6.7H2.5V9.2h6.7z"/></svg><span class="vital-value" data-ui="hp-value">100</span></span>
      <span class="vital vital--armour" data-ui="armour"><svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5L22.5 12L12 22.5L1.5 12ZM12 4.6L4.6 12L12 19.4L19.4 12Z"/><path d="M12 8L16 12L12 16L8 12Z"/></svg><span class="vital-value" data-ui="armour-value">0</span></span>
      <span class="stance" data-ui="stance" title="Stance">${STANCE_ICON}<kbd>C</kbd></span>
    </div>
    <span class="bar bar--hp" data-ui="hp-bar"><i></i></span>
    <span class="bar bar--armour" data-ui="armour-bar"><i></i></span>
  </section>
  <section class="hud-arms" data-ui="arms" aria-label="Weapon">
    <div class="hud-slots" data-ui="slots"></div>
    <div class="ammo" data-ui="ammo">
      <span class="ammo-mag" data-ui="mag">0</span><span class="ammo-rule" aria-hidden="true"></span><span class="ammo-reserve" data-ui="reserve">0</span>
    </div>
    <div class="weapon-line" data-ui="weapon-line"><span class="weapon-glyph" data-ui="weapon-glyph"></span><span class="weapon-name" data-ui="weapon">—</span><span class="weapon-mode" data-ui="weapon-mode"></span></div>
    <span class="bar bar--reload" data-ui="reload"><i></i></span>
    <div class="spin-heat" data-ui="spin-heat">
      <span class="spin-gauge" data-ui="spin">${SPIN_GAUGE}</span>
      <span class="bar bar--heat" data-ui="heat"><i></i></span>
    </div>
  </section>
  <p class="hud-hint" data-ui="hint" aria-live="polite"></p>
  <p class="hud-status" data-ui="status" data-hud-band aria-label="Sandbox rules in force"></p>
  <section class="respawn" data-ui="respawn" hidden aria-live="polite">
    <p class="eyebrow respawn-eyebrow">Down</p>
    <p class="respawn-by" data-ui="respawn-by"></p>
    <div class="respawn-dial">
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="dial-track" cx="50" cy="50" r="46"/><circle class="dial-fill" data-ui="respawn-ring" cx="50" cy="50" r="46" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${RING.toFixed(2)}"/></svg>
      <span class="respawn-count" data-ui="respawn-count">3.0</span>
    </div>
    <p class="respawn-skip" data-ui="respawn-skip"><kbd class="kbd-wide">Space</kbd> respawn now</p>
  </section>
  <p class="hud-keys" data-ui="keys" aria-hidden="true">
    <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move <kbd>Shift</kbd> walk <kbd>C</kbd> crouch <kbd>R</kbd> reload <kbd>Tab</kbd> score <kbd>Z</kbd> ping <span data-ui="keys-sandbox"><kbd>F1</kbd> sandbox </span><span data-ui="keys-brief" hidden><kbd>F2</kbd> guide </span><kbd>Esc</kbd> menu
  </p>
</div>`;

export interface HudExtras {
  /** A hint that outranks the ammo hint (a pickup in reach). */
  hint: string;
  /** How much of that hint shows (it is about the world: a flashbang's whiteout fades it; 1 when absent). */
  hintFade?: number;
  respawn: RespawnModel | null;
  killer: Killer | null;
}

export class HudView {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  /** The strip's keys by category index, and which categories they are (rebuilt when that changes). */
  private readonly keys = new Map<number, HTMLElement>();
  private stripFor = "";
  /** A box per belt carried (by category index), and each belt's chips (by item). */
  private readonly belts = new Map<number, HTMLElement>();
  private readonly chips = new Map<string, { node: HTMLElement; count: HTMLElement }>();
  private glyphFor: string | null = "";
  private lastHp = -1;
  private hintText = "";
  /** What the bindings print instead of a key's own label (ui/key-labels.ts). */
  private keyLabels: KeyLabels = NO_KEY_LABELS;

  /** The health block (the status row goes over it) and the arms block (the worn kit goes over its key strip). */
  get vitals(): HTMLElement {
    return this.p.vitals!;
  }

  get arms(): HTMLElement {
    return this.p.arms!;
  }

  /** The keys the bindings give the actions now: the hint and the key caps of the HUD are printed through them. */
  setKeyLabels(labels: KeyLabels): void {
    this.keyLabels = labels;
    relabelKeys(this.root, labels);
    // (The hint's caps are written afresh at the next render.)
    this.hintText = "\u0000";
  }

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["vitals", "stance", "hp", "hp-value", "armour", "armour-value", "hp-bar", "armour-bar", "slots", "mag", "reserve", "ammo", "weapon", "weapon-glyph", "weapon-line", "weapon-mode", "reload", "heat", "spin", "spin-heat", "arms", "hint", "respawn", "respawn-by", "respawn-ring", "respawn-count", "respawn-skip", "keys", "status"]) {
      this.p[name] = part(this.root, name);
    }
  }

  render(m: HudModel, x: HudExtras): void {
    const p = this.p;
    const w = this.w;
    this.root.classList.toggle("is-dead", !m.alive);
    w.text(p["hp-value"]!, String(m.hp));
    w.text(p["armour-value"]!, String(m.armour));
    p.hp!.classList.toggle("is-low", m.alive && m.hp <= LOW_HP);
    p.armour!.classList.toggle("is-empty", m.armour <= 0);
    w.prop(p.stance!, "--crouch", m.crouch.toFixed(2));
    p.stance!.classList.toggle("is-down", m.crouch >= 0.5);
    w.prop(p["hp-bar"]!, "--fill", m.hpFill.toFixed(3));
    w.prop(p["armour-bar"]!, "--fill", m.armourFill.toFixed(3));
    p["hp-bar"]!.classList.toggle("is-low", m.alive && m.hp <= LOW_HP);
    // Health coming back by itself (the rules' regeneration): a slow light along the bar, the cross breathing.
    p["hp-bar"]!.classList.toggle("is-mending", m.mending);
    p.hp!.classList.toggle("is-mending", m.mending);

    this.renderStrip(m);
    p.ammo!.classList.toggle("is-none", !m.hasAmmo);
    w.data(p.ammo!, "state", m.ammo);
    w.data(p.ammo!, "kind", m.regenerating ? "charges" : "rounds");
    // A gun's magazine; a belt's kind in hand, how many of it; a blade, a dash.
    const stack = m.belts.flatMap((b) => b.chips).find((c) => c.selected);
    w.text(p.mag!, m.hasAmmo ? String(m.mag) : stack ? countText(stack.count) : "—");
    w.text(p.reserve!, m.hasAmmo ? m.regenerating ? m.mag === 1 ? "charge" : "charges" : countText(m.reserve) : "");
    w.text(p.weapon!, m.weaponName);
    // A gun with modes says which it is in (the FAMAS's "Burst", the M4A1-S's "Bare").
    w.text(p["weapon-mode"]!, m.mode);
    p["weapon-mode"]!.classList.toggle("is-on", m.mode !== "");
    if (this.glyphFor !== m.weapon) {
      if (this.glyphFor) replay(p["weapon-line"]!, "is-drawn");
      this.glyphFor = m.weapon;
      p["weapon-glyph"]!.innerHTML = m.weapon ? glyphSvg(m.weapon) : "";
    }
    if (m.alive && this.lastHp >= 0 && m.hp < this.lastHp) replay(p.hp!, "is-hurt");
    this.lastHp = m.alive ? m.hp : -1;
    p.reload!.classList.toggle("is-on", m.reload >= 0);
    w.prop(p.reload!, "--fill", Math.max(0, m.reload).toFixed(3));
    // The heat of what overheats (the M134): shown only for one; red while it cools off an overheat.
    p.heat!.classList.toggle("is-on", m.heat >= 0);
    p.heat!.classList.toggle("is-hot", m.overheated);
    w.prop(p.heat!, "--fill", Math.max(0, m.heat).toFixed(3));
    // Beside it, how far what spins has spun up (any item that spins): the arc fills, and at full spin it burns hot
    // and its rotor turns — a minigun is ready to fire.
    p["spin-heat"]!.classList.toggle("is-on", m.heat >= 0 || m.spin >= 0);
    p.spin!.classList.toggle("is-on", m.spin >= 0);
    p.spin!.classList.toggle("is-full", m.spin >= 1);
    w.prop(p.spin!, "--spin", Math.max(0, m.spin).toFixed(3));
    this.renderBelts(m);

    const hint = x.hint || ammoHint(m);
    if (hint !== this.hintText) {
      this.hintText = hint;
      p.hint!.innerHTML = formatKeys(hint, this.keyLabels);
    }
    p.hint!.classList.toggle("is-visible", hint !== "" && m.alive);
    const fade = x.hint ? (x.hintFade ?? 1) : 1;
    w.prop(p.hint!, "opacity", fade < 1 ? fade.toFixed(2) : "");
    p.hint!.classList.toggle("is-urgent", m.ammo === "empty" || m.ammo === "dry");
    this.renderRespawn(x);
  }

  /** The sandbox rules in force (sandboxStatus), top centre. */
  set status(labels: readonly string[]) {
    this.w.html(this.p.status!, labels.map((l) => `<span class="status-chip">${escapeHtml(l)}</span>`).join(""));
  }

  /** The sandbox's panel is the player's to open (false: a guest of a server — its key is not on the reminder). */
  set sandboxKey(on: boolean) {
    const key = this.root.querySelector<HTMLElement>('[data-ui="keys-sandbox"]');
    if (key && key.hidden === on) key.hidden = !on;
  }

  /** The game in play has a brief to show again (ui/mode-brief.ts): its key is on the reminder. */
  set briefKey(on: boolean) {
    const key = this.root.querySelector<HTMLElement>('[data-ui="keys-brief"]');
    if (key && key.hidden === on) key.hidden = !on;
  }

  /** Fade the key reminder once the player has found their feet. */
  set keysVisible(on: boolean) {
    this.p.keys!.classList.toggle("is-faded", !on);
  }

  /** The key strip: a key per category shown (rebuilt only when which ones changes), lit in hand, dimmed empty. */
  private renderStrip(m: HudModel): void {
    const shown = m.strip.map((k) => k.index).join(",");
    if (shown !== this.stripFor) {
      this.stripFor = shown;
      const strip = this.p.slots!;
      strip.replaceChildren();
      this.keys.clear();
      for (const k of m.strip) {
        const slot = el("span", "slot");
        slot.dataset.slot = String(k.index);
        slot.append(el("kbd", "", k.key));
        strip.append(slot);
        this.keys.set(k.index, slot);
      }
      // (New caps: printed by the keys their actions have now.)
      relabelKeys(strip, this.keyLabels);
    }
    for (const k of m.strip) {
      const slot = this.keys.get(k.index)!;
      slot.classList.toggle("is-active", m.slot === k.index);
      slot.classList.toggle("is-empty", !k.owned);
    }
  }

  /** The belts: a row of chips per belt carried (after the reload bar, in category order), lit while in hand. */
  private renderBelts(m: HudModel): void {
    for (const [index, box] of this.belts) {
      if (m.belts.some((b) => b.index === index)) continue;
      box.remove();
      this.belts.delete(index);
      for (const key of [...this.chips.keys()]) if (key.startsWith(`${index}:`)) this.chips.delete(key);
    }
    for (const b of m.belts) {
      const box = this.beltBox(b);
      box.classList.toggle("is-active", m.slot === b.index);
      for (const g of b.chips) {
        const key = `${b.index}:${g.kind}`;
        let chip = this.chips.get(key);
        if (!chip) {
          const node = el("span", `chip chip--${g.kind}`);
          node.innerHTML = g.glyph ? glyphSvg(g.glyph, "chip-glyph") : "";
          node.append(el("span", "chip-label", g.label));
          const count = el("span", "chip-count");
          node.append(count);
          box.append(node);
          chip = { node, count };
          this.chips.set(key, chip);
        }
        chip.node.classList.toggle("is-selected", g.selected);
        chip.node.classList.toggle("is-empty", g.count <= 0);
        this.w.text(chip.count, countText(g.count));
      }
      // A kind no longer carried (dropped: sim/drop-hand.ts) leaves its belt.
      for (const [key, chip] of this.chips) {
        if (!key.startsWith(`${b.index}:`) || b.chips.some((g) => key === `${b.index}:${g.kind}`)) continue;
        chip.node.remove();
        this.chips.delete(key);
      }
    }
  }

  /** A belt's box, made at the end of the arms block the first time it is carried (belts come in category order). */
  private beltBox(b: Belt): HTMLElement {
    let box = this.belts.get(b.index);
    if (!box) {
      box = el("div", "hud-belt");
      box.dataset.belt = String(b.index);
      const after = [...this.belts.entries()].filter(([i]) => i > b.index).sort(([a], [c]) => a - c)[0]?.[1] ?? null;
      this.p.arms!.insertBefore(box, after);
      this.belts.set(b.index, box);
    }
    return box;
  }

  private renderRespawn(x: HudExtras): void {
    const p = this.p;
    const r = x.respawn;
    show(p.respawn!, !!r);
    if (!r) return;
    this.w.text(p["respawn-count"]!, r.seconds.toFixed(1));
    this.w.prop(p["respawn-ring"]!, "stroke-dashoffset", (RING * (1 - r.progress)).toFixed(2));
    p["respawn-skip"]!.classList.toggle("is-ready", r.canSkip);
    const k = x.killer;
    const color = k?.color ? ` style="--team:${k.color}"` : "";
    const by = k ? `<span class="respawn-name"${color}>${escapeHtml(k.name === "yourself" ? "Your own" : k.name)}</span>${glyphSvg(iconOf(k.source))}` : "";
    this.w.html(p["respawn-by"]!, by);
  }
}
