/**
 * The sandbox panel's Give group (the roadmap's "give weapon" picker): every
 * item there is, by family — pistols, SMGs, rifles, shotguns, snipers, machine
 * guns, heavy weapons, melee, grenades, deployables, consumables, equipment, body
 * armour, and the Arcana (the unusual items, whatever their category) — each with its icon
 * and name. A click puts a fresh one in the player's hands
 * (the `give` action: into its category, what was there tossed aside, as a
 * pickup would), and "Refill ammo" restocks everything carried (`refill`).
 * What a click did shows when the match has answered — at once from one
 * stepped in the page, with its server's word from one elsewhere. The
 * list is built from ITEMS by tag and category, so every gun a family adds
 * shows up here by itself; test-only items stay out, and so does what the
 * match's mode leaves out (`ItemDef.notIn`: no armour in Strike's practice —
 * the server refuses it there too). `giveFamilies` is the
 * pure half (tests/ui-give.test.ts), `givePicker` its DOM.
 */
import { iconOf } from "../client/looks";
import { ITEMS } from "../sim/content";
import type { ItemDef } from "../sim/items/types";
import { TEST_PREFIX } from "../sim/registry";
import { offeredIn } from "../sim/items/offered";
import type { Request } from "../sim/actions";
import type { SimView } from "../sim/view";
import { el } from "./dom";
import type { Control } from "./form";
import { glyphSvg } from "./glyphs";

/** A family on the list: the items carrying one of its tags, or (failing every family's tags) of its category. */
export interface GiveFamilyDef {
  readonly label: string;
  readonly tags?: readonly string[];
  readonly category?: string;
  /** A set that cuts across the others (Arcana): its tags claim an item before any other family's do. */
  readonly over?: boolean;
}

/**
 * The families, in the list's order: an item joins the first whose tag it carries (an `over` family's before the
 * rest), else the one of its category.
 */
export const GIVE_FAMILIES: readonly GiveFamilyDef[] = [
  { label: "Pistols", tags: ["pistol"] },
  { label: "SMGs", tags: ["smg"] },
  { label: "Rifles", tags: ["rifle"] },
  { label: "Shotguns", tags: ["shotgun"] },
  { label: "Snipers", tags: ["sniper"] },
  { label: "Machine guns", tags: ["lmg"] },
  { label: "Heavy", category: "heavy" },
  { label: "Melee", category: "melee" },
  { label: "Grenades", category: "grenade" },
  { label: "Deployables", category: "deployable" },
  { label: "Consumables", category: "consumable" },
  // (What is worn, and the gear and tools held in the hands that are no weapon: the binoculars, handcuffs.)
  { label: "Equipment", category: "equipment", tags: ["gear", "tool"] },
  // Body armour (content/armour.ts): its slot's pieces.
  { label: "Armour", category: "armour", tags: ["armour"] },
  // The unusual items (docs/plan/milestones/arcana.md), by the tag every one of them carries: sandbox only.
  { label: "Arcana", tags: ["arcana"], over: true },
];

/** What the rest fall under (an item no family claims). */
export const OTHER_FAMILY = "Other";

export interface GiveItem {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
}

export interface GiveFamily {
  readonly label: string;
  readonly items: readonly GiveItem[];
}

/** The family an item joins (GIVE_FAMILIES' label, or OTHER_FAMILY). */
export function familyOf(def: ItemDef, families: readonly GiveFamilyDef[] = GIVE_FAMILIES): string {
  const carries = (f: GiveFamilyDef): boolean => f.tags?.some((t) => def.tags.includes(t)) ?? false;
  const byTag = families.find((f) => f.over === true && carries(f)) ?? families.find(carries);
  if (byTag) return byTag.label;
  return families.find((f) => f.category === def.category)?.label ?? OTHER_FAMILY;
}

/**
 * The items of `list` by family, in GIVE_FAMILIES' order then the list's; empty families left out, test-only and
 * mounted items too — and, in mode `mode`, what it leaves out (`ItemDef.notIn`: body armour in Strike).
 */
export function giveFamilies(list: readonly ItemDef[] = ITEMS.all, mode?: string): GiveFamily[] {
  const by = new Map<string, GiveItem[]>();
  for (const def of list) {
    // Test-only items, and the guns only a nest or a pit carries (tagged "mounted": sim/seats/).
    if (def.id.startsWith(TEST_PREFIX) || def.tags.includes("mounted") || !offeredIn(def, mode)) continue;
    const label = familyOf(def);
    let items = by.get(label);
    if (!items) by.set(label, (items = []));
    items.push({ id: def.id, name: def.name, icon: iconOf(def.id) });
  }
  const order = [...GIVE_FAMILIES.map((f) => f.label), OTHER_FAMILY];
  return order.filter((label) => by.has(label)).map((label) => ({ label, items: by.get(label)! }));
}

/** How long a refused click (a dead player) or a refill shows on its button (ms). */
const FLASH_MS = 600;

/**
 * The Give group for the sandbox panel: `sim()` is the game's sim (to read),
 * `me()` the player's soldier id, `request` the way to ask the sim and hear
 * its answer (a refused action flashes its button once the answer is there;
 * the item in hand is marked from the state that came with it). Its `sync()`
 * marks the item in hand (the panel calls it when it opens).
 */
export function givePicker(sim: () => SimView, me: () => number, request: Request): Control {
  const node = el("fieldset", "group give");
  node.dataset.ui = "give";
  node.append(el("legend", "group-title", "Give"));
  const refill = el("button", "text-button give-refill", "Refill ammo");
  refill.type = "button";
  refill.dataset.control = "refill-ammo";
  node.append(refill);
  const buttons = new Map<string, HTMLButtonElement>();
  for (const family of giveFamilies()) {
    const box = el("div", "give-family");
    box.dataset.family = family.label;
    box.append(el("span", "give-family-title", family.label));
    const grid = el("div", "give-grid");
    for (const item of family.items) {
      const b = el("button", "give-item");
      b.type = "button";
      b.dataset.control = `give-${item.id}`;
      // (What it is and how it is used: the panel's card, ui/give-tip.ts — never the browser's own title.)
      b.dataset.item = item.id;
      b.dataset.name = item.name;
      b.setAttribute("aria-describedby", "give-tip");
      b.innerHTML = glyphSvg(item.icon, "give-glyph");
      b.append(el("span", "give-name", item.name));
      buttons.set(item.id, b);
      grid.append(b);
    }
    box.append(grid);
    node.append(box);
  }
  const flash = (b: HTMLElement, cls: string): void => {
    b.classList.add(cls);
    setTimeout(() => b.classList.remove(cls), FLASH_MS);
  };
  const families = new Map<string, HTMLElement>();
  for (const box of node.querySelectorAll<HTMLElement>(".give-family")) families.set(box.dataset.family ?? "", box);
  const sync = (): void => {
    const s = sim().soldier(me());
    const hand = s?.alive ? s.items.find((it) => it.uid === s.hand)?.def : undefined;
    // What the match's mode leaves out is not offered (body armour in Strike's practice), and a family left empty goes.
    const mode = sim().state.mode.id;
    const shown = new Set(giveFamilies(ITEMS.all, mode).flatMap((f) => f.items.map((i) => i.id)));
    for (const [id, b] of buttons) {
      b.classList.toggle("is-held", id === hand);
      b.hidden = !shown.has(id);
    }
    for (const box of families.values()) box.hidden = ![...box.querySelectorAll<HTMLButtonElement>(".give-item")].some((b) => !b.hidden);
  };
  node.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || !node.contains(b)) return;
    if (b === refill) {
      request({ type: "refill", id: me() }, (done) => flash(b, done === false ? "is-refused" : "is-done"));
      return;
    }
    const id = b.dataset.control?.slice("give-".length);
    if (!id || !buttons.has(id) || b.hidden) return;
    request({ type: "give", id: me(), item: id }, (done) => {
      if (done === false) flash(b, "is-refused");
      sync();
    });
  });
  sync();
  return { node, key: "give", sync };
}
