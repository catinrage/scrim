/**
 * Shardfall's demo panel (css/shardfall.css; its mode only, "shardfall-demo": examples/shardfall/demo.ts): Dota's demo
 * hero at the right edge. Your hero, any of the ten at a click; bots called in by hero — an ally or an enemy where you
 * aim — and sent away; the switches (no cooldowns, money without end, invincible, idle bots), each lit while on; and
 * the one-shot tools (refresh, heal, bring back the fallen, the shard). Every button is a `!demo` command; the panel
 * folds to its tab. While the pointer is on it the game's controls are held, so a click does not fire the gun.
 */
import { escapeHtml, fromHtml, part, styleColorAttr, Writer } from "../dom";
import { glyph } from "./icons";
import type { DemoFlags } from "./model";
import { HEROES } from "../../sim/content/shardfall";

const SWITCHES: readonly [keyof DemoFlags, string, string][] = [
  ["nocd", "No cooldowns", "Abilities and the ultimate cost nothing"],
  ["gold", "Infinite shards", "Buy anything, any time"],
  ["god", "Invincible", "You take no damage"],
  ["idle", "Bots idle", "Bots stand still and hold fire"],
];
const TOOLS: readonly [string, string][] = [["refresh", "Refresh abilities"], ["heal", "Heal everyone"], ["respawn", "Bring back the fallen"], ["shard", "Drop the shard"]];

const heroButtons = (act: string): string => HEROES.map((h) => `<button type="button" class="sf-demo-hero" data-act="${escapeHtml(act)}" data-hero="${escapeHtml(h.id)}"${styleColorAttr("--hero", h.color)} title="${escapeHtml(h.name)}">${glyph(h.abilities[3].icon, 18)}<span>${escapeHtml(h.name)}</span></button>`).join("");

const MARKUP = /* html */ `
<aside class="sf-demo kit" data-ui="sf-demo" aria-label="Demo" hidden>
  <button type="button" class="sf-demo-tab" data-ui="sf-demo-tab">Demo</button>
  <div class="sf-demo-body">
    <p class="sf-eyebrow">Shardfall · demo</p>
    <h3>Your hero</h3>
    <div class="sf-demo-heroes" data-ui="sf-demo-mine">${heroButtons("hero")}</div>
    <h3>Call a bot</h3>
    <div class="sf-demo-row">
      <select data-ui="sf-demo-bot" aria-label="Bot hero"><option value="">Any hero</option>${HEROES.map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.name)}</option>`).join("")}</select>
      <button type="button" class="sf-demo-btn" data-act="ally" data-tone="ally">+ Ally</button>
      <button type="button" class="sf-demo-btn" data-act="enemy" data-tone="enemy">+ Enemy</button>
    </div>
    <div class="sf-demo-row">
      <button type="button" class="sf-demo-btn" data-act="clear" data-arg="ally">Clear allies</button>
      <button type="button" class="sf-demo-btn" data-act="clear" data-arg="enemy">Clear enemies</button>
    </div>
    <p class="sf-demo-note">Bots come in where you aim.</p>
    <h3>Switches</h3>
    <div class="sf-demo-switches">${SWITCHES.map(([id, name, detail]) => `<button type="button" class="sf-demo-switch" data-act="${id}" data-on="0"><b>${name}</b><em>${detail}</em><i></i></button>`).join("")}</div>
    <h3>Tools</h3>
    <div class="sf-demo-tools">${TOOLS.map(([id, name]) => `<button type="button" class="sf-demo-btn" data-act="${id}">${name}</button>`).join("")}</div>
  </div>
</aside>`;

export interface DemoModel {
  readonly flags: DemoFlags;
  /** The hero played (""), to light its button. */
  readonly hero: string;
}

export class ShardfallDemo {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};

  constructor(mount: HTMLElement, act: (command: string) => void, hover: (on: boolean) => void) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-demo-tab", "sf-demo-mine", "sf-demo-bot"]) this.p[name] = part(this.root, name);
    this.root.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (!b) return;
      const what = b.dataset.act!, bot = (this.p["sf-demo-bot"] as HTMLSelectElement).value;
      const arg = what === "hero" ? b.dataset.hero! : what === "ally" || what === "enemy" ? bot : b.dataset.arg ?? "";
      act(`!demo ${what}${arg ? ` ${arg}` : ""}`);
    });
    this.p["sf-demo-tab"]!.addEventListener("click", () => this.root.classList.toggle("is-folded"));
    this.root.addEventListener("pointerenter", () => hover(true));
    this.root.addEventListener("pointerleave", () => hover(false));
  }

  render(m: DemoModel | null): void {
    if (this.root.hidden !== (m === null)) this.root.hidden = m === null;
    if (!m) return;
    for (const b of this.root.querySelectorAll<HTMLElement>(".sf-demo-switch")) this.w.data(b, "on", m.flags[b.dataset.act as keyof DemoFlags] ? "1" : "0");
    for (const b of this.p["sf-demo-mine"]!.children) this.w.data(b as HTMLElement, "mine", (b as HTMLElement).dataset.hero === m.hero ? "1" : "0");
  }

  dispose(): void {
    this.root.remove();
  }
}
