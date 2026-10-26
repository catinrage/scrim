/**
 * The commander's bars (base war), in the UI kit's look (ui/kit/: ink, bone, the logo's gold, cut corners): along
 * the top the purse, the side's strength against the cap, its age and the enemy HQ's shield; along the foot the
 * build bar — a card per building it may put up, its key, its price, dimmed when the wallet cannot pay it —; down
 * the left the lanes, each with its three stances (the one it holds lit); down the right the card of what is
 * picked: a building's tier, its unit and when the next squad comes, its lane, its two branches a tier up (or the
 * age they wait on), the HQ's next age — or a unit's, with "Take control" (possession); a short word when an order is refused; and the keys.
 *
 * Built once; `render` writes only what changed. What the player presses goes to the handlers.
 */
import { AGE_NAMES, LANE_NAMES, STANCE_NAMES, type HudModel, type PickedCard, type UnitCard } from "../../client/commander/hud-model";
import { STANCES, spawnerWork, type Stance } from "../../client/commander/port";
import { el } from "../dom";
import { keyHint } from "../kit/button";
import { buildingGlyph, stanceGlyph, type BuildingMark } from "./glyphs";

export interface CommanderHandlers {
  build(def: string): void;
  stance(lane: number, stance: Stance): void;
  lane(building: number, lane: number): void;
  upgrade(building: number, branch: number): void;
  age(): void;
  /** Take control of unit `id` (possession). */
  take(unit: number): void;
  close(): void;
}

const money = (n: number): string => Math.floor(n).toLocaleString("en-US");

/** A glyph drawn once into a small canvas (`px` CSS px), in `color`. */
function glyphCanvas(px: number, draw: (g: CanvasRenderingContext2D, r: number) => void, color = "#ebe4d3"): HTMLCanvasElement {
  const c = document.createElement("canvas");
  const dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
  c.width = c.height = Math.round(px * dpr * 2);
  c.className = "cmd-glyph";
  const g = c.getContext("2d");
  if (g) {
    g.scale(dpr * 2, dpr * 2);
    g.translate(px / 2, px / 2);
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = px / 11;
    g.lineCap = "round";
    g.lineJoin = "round";
    draw(g, px / 2);
  }
  return c;
}

export class CommanderHud {
  readonly root: HTMLElement;
  private readonly wallet: HTMLElement;
  private readonly units: HTMLElement;
  private readonly unitsBar: HTMLElement;
  private readonly age: HTMLElement;
  private readonly shield: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly lanes: HTMLElement;
  private readonly card: HTMLElement;
  private readonly toast: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private written = new Map<HTMLElement, string>();
  private cardsKey = "";
  private lanesKey = "";
  private cardKey = "";
  /** The build bar's cards by def id, the stance buttons by lane. */
  private readonly cardNodes = new Map<string, HTMLElement>();
  private readonly stanceNodes = new Map<number, Map<Stance, HTMLElement>>();
  /** What each building's unit is (the view tells), for the card icons. */
  markOf: (def: string) => BuildingMark = () => "infantry";

  constructor(mount: HTMLElement, private readonly on: CommanderHandlers) {
    this.root = el("div", "kit cmd-hud");
    const top = el("div", "cmd-top");
    const purse = el("div", "cmd-purse");
    this.wallet = el("b", "cmd-money", "0");
    purse.append(el("span", "cmd-coin"), this.wallet);
    const strength = el("div", "cmd-stat");
    this.units = el("b", "", "0 / 200");
    this.unitsBar = el("i", "cmd-meter-fill");
    const meter = el("span", "cmd-meter");
    meter.append(this.unitsBar);
    strength.append(el("span", "k-label", "Units"), this.units, meter);
    const ageBox = el("div", "cmd-stat");
    this.age = el("b", "", "I");
    ageBox.append(el("span", "k-label", "Age"), this.age);
    const shieldBox = el("div", "cmd-stat");
    this.shield = el("b", "cmd-shield", "Shielded");
    shieldBox.append(el("span", "k-label", "Enemy HQ"), this.shield);
    top.append(purse, strength, ageBox, shieldBox);

    this.bar = el("div", "cmd-bar");
    this.lanes = el("div", "cmd-lanes");
    this.card = el("div", "cmd-card");
    this.card.hidden = true;
    this.toast = el("div", "cmd-toast");
    this.toast.setAttribute("role", "status");
    const keys = el("div", "cmd-keys");
    keys.append(keyHint(["Wheel"], "Zoom"), keyHint(["W", "A", "S", "D"], "Pan"), keyHint(["RMB"], "Drag"), keyHint(["Space"], "Overview"), keyHint(["Dbl-click", "F"], "Take a unit"), keyHint(["Esc"], "Cancel"));
    this.root.append(top, this.lanes, this.card, this.bar, this.toast, keys);
    mount.append(this.root);
  }

  private text(node: HTMLElement, s: string): void {
    if (this.written.get(node) === s) return;
    this.written.set(node, s);
    node.textContent = s;
  }

  render(m: HudModel): void {
    this.text(this.wallet, money(m.wallet));
    this.text(this.units, `${m.units} / ${m.cap}`);
    this.unitsBar.style.transform = `scaleX(${Math.min(1, m.units / Math.max(1, m.cap)).toFixed(3)})`;
    this.root.classList.toggle("is-capped", m.units >= m.cap);
    this.text(this.age, AGE_NAMES[m.age] ?? String(m.age));
    this.text(this.shield, m.enemyShield ? "Shielded" : "Open");
    this.shield.classList.toggle("is-open", !m.enemyShield);
    this.renderBar(m);
    this.renderLanes(m);
    if (m.picked || !m.unit) this.renderCard(m.picked, m);
    else this.renderUnit(m.unit);
  }

  private renderUnit(u: UnitCard): void {
    this.card.hidden = false;
    const key = ["unit", u.unit.id, u.takeable, u.squad, u.lane, Math.round(u.unit.health * 40)].join("|");
    if (key === this.cardKey) return;
    this.cardKey = key;
    const head = el("div", "cmd-card-head");
    head.append(el("span", "cmd-card-title", u.name), el("span", `k-label ${u.own ? "k-label--gold" : ""}`, u.own ? "Yours" : "Enemy"));
    const close = el("button", "cmd-card-close", "×");
    close.type = "button";
    close.addEventListener("click", () => this.on.close());
    head.append(close);
    const health = el("div", "cmd-health");
    const fill = el("i");
    fill.style.transform = `scaleX(${Math.max(0, Math.min(1, u.unit.health)).toFixed(3)})`;
    health.append(fill);
    const facts = [u.squad > 1 ? `One of a squad of ${u.squad}` : "On its own", u.lane ? `${u.lane} lane` : ""].filter(Boolean).join(" · ");
    const body: HTMLElement[] = [head, health, el("p", "cmd-card-blurb", facts)];
    if (u.own) {
      const go = el("button", "cmd-branch cmd-take");
      go.type = "button";
      go.disabled = !u.takeable;
      go.classList.toggle("is-locked", !u.takeable);
      go.append(el("span", "cmd-branch-name", u.takeable ? "Take control" : "Only units on foot can be taken"), el("span", "cmd-branch-price", u.takeable ? "F" : ""));
      go.addEventListener("click", () => this.on.take(u.unit.id));
      body.push(go);
    }
    this.card.replaceChildren(...body);
  }

  private renderBar(m: HudModel): void {
    const key = m.cards.map((c) => c.def.id).join(",");
    if (key !== this.cardsKey) {
      this.cardsKey = key;
      this.cardNodes.clear();
      this.bar.replaceChildren();
      let turrets = false;
      for (const c of m.cards) {
        const node = el("button", "cmd-build");
        // (The turrets after the spawners, a gap between them.)
        if (c.kind === "turret" && !turrets) node.classList.add("is-first-turret");
        turrets ||= c.kind === "turret";
        node.type = "button";
        const mark: BuildingMark = c.kind === "turret" ? "turret" : this.markOf(spawnerWork(c.def)?.unit ?? "");
        node.append(el("span", "k-key", c.key), glyphCanvas(26, (g, r) => buildingGlyph(g, mark, r * 1.1)), el("span", "cmd-build-name", c.def.name), el("span", "cmd-build-price", money(c.price)));
        node.title = c.def.blurb;
        node.addEventListener("click", () => this.on.build(c.def.id));
        this.cardNodes.set(c.def.id, node);
        this.bar.append(node);
      }
    }
    for (const c of m.cards) {
      const node = this.cardNodes.get(c.def.id);
      if (!node) continue;
      node.classList.toggle("is-short", !c.afford && c.needsAge === 0);
      node.classList.toggle("is-locked", c.needsAge > 0);
      const price = node.querySelector<HTMLElement>(".cmd-build-price");
      if (price) this.text(price, c.needsAge > 0 ? `Age ${AGE_NAMES[c.needsAge] ?? c.needsAge}` : money(c.price));
    }
  }

  private renderLanes(m: HudModel): void {
    const key = m.lanes.map((l) => l.index).join(",");
    if (key !== this.lanesKey) {
      this.lanesKey = key;
      this.stanceNodes.clear();
      this.lanes.replaceChildren(el("span", "k-label k-label--gold cmd-lanes-title", "Lanes"));
      for (const l of m.lanes) {
        const row = el("div", "cmd-lane");
        row.append(el("span", "cmd-lane-name", l.name));
        const buttons = new Map<Stance, HTMLElement>();
        for (const s of STANCES) {
          const b = el("button", "cmd-stance");
          b.type = "button";
          b.title = STANCE_NAMES[s];
          b.append(glyphCanvas(18, (g, r) => stanceGlyph(g, s, r * 1.15)), el("span", "cmd-stance-name", STANCE_NAMES[s]));
          b.addEventListener("click", () => this.on.stance(l.index, s));
          buttons.set(s, b);
          row.append(b);
        }
        this.stanceNodes.set(l.index, buttons);
        this.lanes.append(row);
      }
    }
    for (const l of m.lanes) for (const [s, b] of this.stanceNodes.get(l.index) ?? []) b.classList.toggle("is-on", s === l.stance);
  }

  private renderCard(p: PickedCard | null, m: HudModel): void {
    this.card.hidden = p === null;
    if (!p) {
      this.cardKey = "";
      return;
    }
    const b = p.building;
    // (Rebuilt when what it shows changes; the next squad's count-down written on its own.)
    const key = [b.id, b.def.id, p.own, p.lane, Math.round(b.health * 40), p.branches.map((x) => `${x.def.id}:${x.afford}:${x.needsAge}`).join(","), p.age ? `${p.age.next}:${Math.floor(p.age.toward)}:${m.wallet >= p.age.cost - p.age.toward}` : ""].join("|");
    if (key !== this.cardKey) {
      this.cardKey = key;
      this.buildCard(p, m);
    }
    const next = this.card.querySelector<HTMLElement>(".cmd-next");
    if (next) this.text(next, p.unit ? `Next squad in ${Math.max(0, Math.ceil(p.left))} s` : "");
  }

  private buildCard(p: PickedCard, m: HudModel): void {
    const b = p.building;
    const head = el("div", "cmd-card-head");
    head.append(el("span", "cmd-card-title", b.hq ? "Headquarters" : b.def.name), el("span", `k-label ${p.own ? "k-label--gold" : ""}`, p.own ? (p.tier > 0 ? `Tier ${p.tier}` : "Yours") : "Enemy"));
    const close = el("button", "cmd-card-close", "×");
    close.type = "button";
    close.addEventListener("click", () => this.on.close());
    head.append(close);
    const health = el("div", "cmd-health");
    const fill = el("i");
    fill.style.transform = `scaleX(${Math.max(0, Math.min(1, b.health)).toFixed(3)})`;
    health.append(fill);
    const body: HTMLElement[] = [head, health];
    if (!b.hq) body.push(el("p", "cmd-card-blurb", b.def.blurb));
    if (p.unit) body.push(el("p", "cmd-next", ""));
    if (p.own && p.lane >= 0) {
      const lanes = el("div", "cmd-choice");
      lanes.append(el("span", "k-label", "Lane"));
      LANE_NAMES.forEach((name, i) => {
        const x = el("button", `cmd-pill${i === p.lane ? " is-on" : ""}`, name);
        x.type = "button";
        x.addEventListener("click", () => this.on.lane(b.id, i));
        lanes.append(x);
      });
      body.push(lanes);
    }
    if (p.branches.length > 0) {
      const ups = el("div", "cmd-branches");
      ups.append(el("span", "k-label", p.own ? `Tier ${p.tier + 1} · pick one` : `Tier ${p.tier + 1} branches`));
      for (const br of p.branches) {
        const x = el("button", "cmd-branch");
        x.type = "button";
        const locked = br.needsAge > 0;
        x.classList.toggle("is-locked", locked);
        x.classList.toggle("is-short", !br.afford);
        x.disabled = !p.own;
        x.append(el("span", "cmd-branch-name", br.def.blurb || br.def.name), el("span", "cmd-branch-price", locked ? `Needs age ${AGE_NAMES[br.needsAge] ?? br.needsAge}` : money(br.price)));
        x.addEventListener("click", () => this.on.upgrade(b.id, br.index));
        ups.append(x);
      }
      body.push(ups);
    }
    if (p.age && p.own) {
      const a = p.age;
      const box = el("div", "cmd-age");
      if (a.next === 0) box.append(el("span", "k-label", "The last age"));
      else {
        const go = el("button", "cmd-branch cmd-age-buy");
        go.type = "button";
        go.classList.toggle("is-short", m.wallet < a.cost - a.toward);
        const left = Math.max(0, a.cost - a.toward);
        go.append(el("span", "cmd-branch-name", `Advance to age ${AGE_NAMES[a.next] ?? a.next}`), el("span", "cmd-branch-price", a.toward > 0 ? `${money(left)} to go` : money(a.cost)));
        go.addEventListener("click", () => this.on.age());
        const meter = el("span", "cmd-age-meter");
        const f = el("i");
        f.style.transform = `scaleX(${(a.cost > 0 ? a.toward / a.cost : 0).toFixed(3)})`;
        meter.append(f);
        box.append(el("span", "k-label", "The team chips in"), go, meter);
      }
      body.push(box);
    }
    this.card.replaceChildren(...body);
  }

  /** Shown or not (hidden while the player rides a unit: the soldier's own HUD is up). */
  show(on: boolean): void {
    this.root.hidden = !on;
  }

  /** A short word over the build bar (a refused order), for a few seconds. */
  say(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.remove("is-on");
    void this.toast.offsetWidth;
    this.toast.classList.add("is-on");
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.remove("is-on"), 2200);
  }

  /** The bar's card of `def` shows as the one being placed. */
  placing(def: string | null): void {
    for (const [id, node] of this.cardNodes) node.classList.toggle("is-placing", id === def);
  }

  dispose(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.root.remove();
  }
}
