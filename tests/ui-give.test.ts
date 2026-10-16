/**
 * The sandbox's Give picker (ui/give-picker.ts): every item by family, built
 * from ITEMS (so a family's new guns show up by themselves), test-only items
 * left out; a click gives through `Sim.give`, and "Refill ammo" restocks
 * through `Sim.refill`.
 */
import { describe, expect, test } from "bun:test";
import { iconOf } from "../src/client/looks";
import { ITEMS } from "../src/sim/content";
import { ARSENAL_ITEMS } from "../src/sim/content/arsenal";
import { RIFLES } from "../src/sim/content/arsenal/rifles";
import { held } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { TEST_PREFIX } from "../src/sim/registry";
import { hudModel, modeLabel } from "../src/ui/format";
import { familyOf, giveFamilies, GIVE_FAMILIES, OTHER_FAMILY } from "../src/ui/give-picker";
import { addAt, belt, rangeSim, setBelt, slotItem, SLOT } from "./sim-fixtures";

describe("the Give picker's list", () => {
  test("every item there is, once, by family in the list's order; test-only and mounted items left out", () => {
    const families = giveFamilies();
    const listed = families.flatMap((f) => f.items.map((i) => i.id));
    const real = ITEMS.all.filter((d) => !d.id.startsWith(TEST_PREFIX) && !d.tags.includes("mounted")).map((d) => d.id);
    expect([...listed].sort()).toEqual([...real].sort());
    expect(new Set(listed).size).toBe(listed.length);
    const order = [...GIVE_FAMILIES.map((f) => f.label), OTHER_FAMILY];
    const labels = families.map((f) => f.label);
    expect(labels).toEqual(order.filter((l) => labels.includes(l)));
    for (const f of families) expect(f.items.length).toBeGreaterThan(0);
  });

  test("today's eight fall where a player looks for them", () => {
    const where = (id: string) => familyOf(ITEMS.get(id));
    expect(["carbine", "scattergun", "longshot", "sidearm", "knife", "he", "flash", "smoke"].map(where)).toEqual([
      "Rifles",
      "Shotguns",
      "Snipers",
      "Pistols",
      "Melee",
      "Grenades",
      "Grenades",
      "Grenades",
    ]);
  });

  test("the rifles are listed with the Rifles, in the arsenal's order after the Carbine, each with its own icon and name", () => {
    const rifles = giveFamilies().find((f) => f.label === "Rifles")!;
    // (The M1 Garand, appended to the registry after everything else, comes last.)
    expect(rifles.items.map((i) => i.id)).toEqual(["carbine", ...RIFLES.map((d) => d.id), "garand"]);
    for (const r of RIFLES) {
      const item = rifles.items.find((i) => i.id === r.id)!;
      expect(item).toEqual({ id: r.id, name: r.name, icon: iconOf(r.id) });
      expect(item.icon).toBe(r.id);
    }
  });

  test("it is built from the definitions: a new family's gun joins by its tags, an unknown kind goes to Other", () => {
    const base = ITEMS.get("carbine");
    const smg: ItemDef = { ...base, id: "x-smg", name: "X SMG", tags: ["smg", "automatic"] };
    const odd: ItemDef = { ...base, id: "x-odd", name: "X", tags: [], category: "no-such-category" };
    const hidden: ItemDef = { ...base, id: `${TEST_PREFIX}gun`, name: "Test" };
    const families = giveFamilies([smg, odd, hidden, ...ARSENAL_ITEMS]);
    // The new gun first (it was given first), then the arsenal's own SMGs.
    const smgs = ARSENAL_ITEMS.filter((d) => d.tags.includes("smg")).map((d) => d.id);
    expect(families.find((f) => f.label === "SMGs")?.items.map((i) => i.id)).toEqual(["x-smg", ...smgs]);
    expect(families.at(-1)).toEqual({ label: OTHER_FAMILY, items: [{ id: "x-odd", name: "X", icon: iconOf("x-odd") }] });
    expect(families.flatMap((f) => f.items).some((i) => i.id.startsWith(TEST_PREFIX))).toBe(false);
  });
});

describe("giving and refilling (the sandbox actions the picker calls)", () => {
  test("each rifle given goes into the hands, the gun it replaces tossed aside", () => {
    for (const r of RIFLES) {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 4.5);
      const before = slotItem(s, SLOT.primary)!.def;
      expect(sim.give(s.id, r.id)).toBe(true);
      expect(held(s)?.def).toBe(r.id);
      expect(held(s)).toMatchObject({ mag: r.ammo!.magazine, reserve: r.ammo!.reserve });
      expect(s.items.some((it) => it.def === before)).toBe(false);
    }
  });

  test("Refill ammo fills every magazine and reserve and puts a used-up grenade back; only for the living", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    sim.give(s.id, "ak47");
    const ak = held(s)!;
    ak.mag = 3;
    ak.reserve = 0;
    const pistol = slotItem(s, SLOT.sidearm)!;
    pistol.mag = 0;
    pistol.reserve = 5;
    setBelt(s, { he: 0, flash: 1, smoke: 0 });
    expect(sim.refill(s.id)).toBe(true);
    expect([ak.mag, ak.reserve]).toEqual([30, 90]);
    expect([pistol.mag, pistol.reserve]).toEqual([ITEMS.get(pistol.def).ammo!.magazine, ITEMS.get(pistol.def).ammo!.reserve]);
    expect(belt(s)).toEqual({ he: 1, flash: 1, smoke: 1 });
    // Never lowers what is there (a reserve over a fresh one's stays).
    ak.reserve = 200;
    sim.refill(s.id);
    expect(ak.reserve).toBe(200);
    s.alive = false;
    expect(sim.refill(s.id)).toBe(false);
    expect(sim.refill(999)).toBe(false);
  });

  test("a refill emits nothing and changes nothing but the stock", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const seen: string[] = [];
    sim.events.on("give", () => seen.push("give"));
    const hand = s.hand;
    sim.refill(s.id);
    expect(seen).toEqual([]);
    expect(s.hand).toBe(hand);
  });
});

describe("the HUD names a gun's mode", () => {
  test("the FAMAS on auto or in bursts, the M4A1-S bare or suppressed; nothing for a gun with one mode", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    sim.give(s.id, "famas");
    expect(hudModel(s, sim.rules).mode).toBe("Auto");
    held(s)!.mode = 1;
    expect(hudModel(s, sim.rules).mode).toBe("Burst");
    // Given bare (sim/items/modes.ts startMode), the can screwed on after.
    sim.give(s.id, "m4a1s");
    expect(modeLabel(s)).toBe("Suppressor off");
    held(s)!.mode = 0;
    expect(modeLabel(s)).toBe("Suppressor on");
    sim.give(s.id, "ak47");
    expect(hudModel(s, sim.rules).mode).toBe("");
  });
});

describe("the Give picker's layout (ui/css/give.css)", () => {
  /** The declarations of the first rule whose selector is exactly `selector`. */
  async function rule(selector: string): Promise<Record<string, string>> {
    const css = await Bun.file(new URL("../src/ui/css/give.css", import.meta.url)).text();
    const at = css.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
    expect(at).toBeGreaterThanOrEqual(0);
    const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
    return Object.fromEntries(body.split(";").flatMap((d) => (d.includes(":") ? [[d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]] : [])));
  }
  const rem = (v: string | undefined): number => Number(/^([\d.]+)rem$/.exec(v ?? "")?.[1] ?? Number.NaN);

  test("a family's title has clear space above it, parting it from the family before, and sits close over its own chips", async () => {
    const family = await rule(".give-family");
    const title = await rule(".give-family-title");
    const above = rem(family["margin-top"]);
    const below = rem(family.gap) + rem(title["padding-bottom"]);
    expect(above).toBeGreaterThan(0);
    expect(below).toBeGreaterThan(0);
    expect(above).toBeGreaterThanOrEqual(1.5 * below);
    // (A hairline under it, as the settings page heads a group.)
    expect(title["border-bottom"]).toContain("solid");
  });

  test("an item's name is never cut short: two lines where one is too short for it", async () => {
    const name = await rule(".give-name");
    expect(name["-webkit-line-clamp"]).toBe("2");
    expect(name["white-space"]).toBeUndefined();
    expect(name["text-overflow"]).toBeUndefined();
  });
});
