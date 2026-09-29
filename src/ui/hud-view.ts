/**
 * The HUD's corners (PLAN §4 "HUD (sketch)"): health ✚ and armour ◈ with
 * their bars bottom-left, and the stance (a figure standing or crouched, and
 * its key: the crouch round); the slot strip, magazine │ reserve, the weapon and
 * the grenade kinds bottom-right; the reload bar and hints; the respawn prompt.
 * It prints a HudModel (format.ts) and writes the DOM only when a value moves.
 */
import { el, escapeHtml, formatKeys, fromHtml, part, replay, show, Writer } from "./dom";
import { ammoHint, countText, TEAM_CSS, type HudModel, type Killer, type RespawnModel } from "./format";
import { glyphSvg } from "./glyphs";

/** Health at or below this pulses red. */
const LOW_HP = 30;
const SLOT_KEYS = ["1", "2", "3", "4"] as const;
const RING = 2 * Math.PI * 46;

/** The stance figure: standing, and crouched (knees bent, leaning in, head low); the HUD cross-fades them by `--crouch`. */
const STANCE_ICON = /* html */ `<svg class="stance-icon" viewBox="0 0 20 28" aria-hidden="true">
  <g class="stance-up"><circle cx="10" cy="4" r="2.6"/><path d="M7.3 7.6h5.4l0.6 8.2h-6.6z"/><path d="M7.4 15.6h2.4l-0.3 10.9h-2.4zM10.2 15.6h2.4l0.6 10.9h-2.4z"/></g>
  <g class="stance-down"><circle cx="11.4" cy="11" r="2.6"/><path d="M7.1 14.6l5.4-0.6l1.3 6.3l-6.3 0.6z"/><path d="M7.6 20.4l6.6-0.5l2.3 0.9l-0.3 5.7h-2.3l0.1-4l-6.3 0.3z"/><path d="M7.1 20.6h2.4l-0.7 5.9h-2.3z"/></g>
</svg>`;

const MARKUP = /* html */ `
<div class="hud" data-ui="hud">
  <section class="hud-vitals" aria-label="Health and armour">
    <div class="vitals-row">
      <span class="vital vital--hp" data-ui="hp"><svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 2.5h5.6v6.7h6.7v5.6h-6.7v6.7H9.2v-6.7H2.5V9.2h6.7z"/></svg><span class="vital-value" data-ui="hp-value">100</span></span>
      <span class="vital vital--armour" data-ui="armour"><svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5L22.5 12L12 22.5L1.5 12ZM12 4.6L4.6 12L12 19.4L19.4 12Z"/><path d="M12 8L16 12L12 16L8 12Z"/></svg><span class="vital-value" data-ui="armour-value">0</span></span>
      <span class="stance" data-ui="stance" title="Stance: crouch with C">${STANCE_ICON}<kbd>C</kbd></span>
    </div>
    <span class="bar bar--hp" data-ui="hp-bar"><i></i></span>
    <span class="bar bar--armour" data-ui="armour-bar"><i></i></span>
  </section>
  <section class="hud-arms" aria-label="Weapon">
    <div class="hud-slots" data-ui="slots"></div>
    <div class="ammo" data-ui="ammo">
      <span class="ammo-mag" data-ui="mag">0</span><span class="ammo-rule" aria-hidden="true"></span><span class="ammo-reserve" data-ui="reserve">0</span>
    </div>
    <div class="weapon-line" data-ui="weapon-line"><span class="weapon-glyph" data-ui="weapon-glyph"></span><span class="weapon-name" data-ui="weapon">—</span></div>
    <span class="bar bar--reload" data-ui="reload"><i></i></span>
    <div class="hud-grenades" data-ui="grenades"></div>
  </section>
  <p class="hud-hint" data-ui="hint" aria-live="polite"></p>
  <p class="hud-status" data-ui="status" aria-label="Sandbox rules in force"></p>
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
    <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move <kbd>Shift</kbd> walk <kbd>C</kbd> crouch <kbd>R</kbd> reload <kbd>Tab</kbd> score <kbd>F1</kbd> sandbox <kbd>Esc</kbd> menu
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
  private readonly slots: HTMLElement[] = [];
  private readonly chips = new Map<string, { node: HTMLElement; count: HTMLElement }>();
  private glyphFor: string | null = "";
  private lastHp = -1;
  private hintText = "";

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["stance", "hp", "hp-value", "armour", "armour-value", "hp-bar", "armour-bar", "mag", "reserve", "ammo", "weapon", "weapon-glyph", "weapon-line", "reload", "grenades", "hint", "respawn", "respawn-by", "respawn-ring", "respawn-count", "respawn-skip", "keys", "status"]) {
      this.p[name] = part(this.root, name);
    }
    const strip = part(this.root, "slots");
    SLOT_KEYS.forEach((key, i) => {
      const slot = el("span", "slot");
      slot.dataset.slot = String(i);
      slot.append(el("kbd", "", key));
      strip.append(slot);
      this.slots.push(slot);
    });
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

    this.slots.forEach((slot, i) => {
      slot.classList.toggle("is-active", m.slot === i);
      slot.classList.toggle("is-empty", !m.owned[i]);
    });
    p.ammo!.classList.toggle("is-none", !m.hasAmmo);
    w.data(p.ammo!, "state", m.ammo);
    w.text(p.mag!, m.hasAmmo ? String(m.mag) : m.slot === 2 ? "—" : countText(m.grenades.find((g) => g.selected)?.count ?? 0));
    w.text(p.reserve!, m.hasAmmo ? countText(m.reserve) : "");
    w.text(p.weapon!, m.weaponName);
    if (this.glyphFor !== m.weapon) {
      if (this.glyphFor) replay(p["weapon-line"]!, "is-drawn");
      this.glyphFor = m.weapon;
      p["weapon-glyph"]!.innerHTML = m.weapon ? glyphSvg(m.weapon) : "";
    }
    if (m.alive && this.lastHp >= 0 && m.hp < this.lastHp) replay(p.hp!, "is-hurt");
    this.lastHp = m.alive ? m.hp : -1;
    p.reload!.classList.toggle("is-on", m.reload >= 0);
    w.prop(p.reload!, "--fill", Math.max(0, m.reload).toFixed(3));
    this.renderGrenades(m);

    const hint = x.hint || ammoHint(m);
    if (hint !== this.hintText) {
      this.hintText = hint;
      p.hint!.innerHTML = formatKeys(hint);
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

  /** Fade the key reminder once the player has found their feet. */
  set keysVisible(on: boolean) {
    this.p.keys!.classList.toggle("is-faded", !on);
  }

  private renderGrenades(m: HudModel): void {
    const box = this.p.grenades!;
    box.classList.toggle("is-active", m.slot === 3);
    for (const g of m.grenades) {
      let chip = this.chips.get(g.kind);
      if (!chip) {
        const node = el("span", `chip chip--${g.kind}`);
        node.innerHTML = glyphSvg(g.kind, "chip-glyph");
        node.append(el("span", "chip-label", g.label));
        const count = el("span", "chip-count");
        node.append(count);
        box.append(node);
        chip = { node, count };
        this.chips.set(g.kind, chip);
      }
      chip.node.classList.toggle("is-selected", g.selected);
      chip.node.classList.toggle("is-empty", g.count <= 0);
      this.w.text(chip.count, countText(g.count));
    }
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
    const color = k && k.team !== -1 ? ` style="--team:${TEAM_CSS[k.team]}"` : "";
    const by = k ? `<span class="respawn-name"${color}>${escapeHtml(k.name === "yourself" ? "Your own" : k.name)}</span>${glyphSvg(k.source)}` : "";
    this.w.html(p["respawn-by"]!, by);
  }
}
