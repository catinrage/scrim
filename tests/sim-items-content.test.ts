/**
 * The item content (foundation §3.5, P3a.1): the categories, the ammunition
 * and today's eight items as definitions — every reference resolves, every
 * number is in range, the definitions are frozen, and the content hash leaves
 * test-only definitions out.
 */
import { describe, expect, test } from "bun:test";
import { AMMO, CATEGORIES, CONTENT_REGISTRIES, contentHash, ITEMS, PROJECTILES } from "../src/sim/content";
import { ARSENAL_ITEMS } from "../src/sim/content/arsenal";
import { PORTAL_ITEMS } from "../src/sim/content/portal";
import { EMPLACEMENT_ITEMS } from "../src/sim/content/emplacements";
import { EQUIPMENT_ITEMS } from "../src/sim/content/items-equipment";
import { MELEE_ITEMS } from "../src/sim/content/melee";
import { DEPLOYABLE_ITEMS } from "../src/sim/content/deployables";
import { LASER_ITEMS } from "../src/sim/content/laser";
import { DRONE_ITEMS } from "../src/sim/content/drones";
import { FIRE_GAS_ITEMS } from "../src/sim/content/fire-gas";
import { TASER_ITEMS } from "../src/sim/content/taser";
import { CRYO_ITEMS } from "../src/sim/content/cryo";
import { HEIST_ITEMS } from "../src/sim/content/heist";
import { NOISE_ITEMS } from "../src/sim/content/noise";
import { ARCANA_ITEMS } from "../src/sim/content/arcana";
import { BUILDING_ITEMS } from "../src/sim/content/buildings";
import { STRIKE_ITEMS } from "../src/sim/content/strike-bomb";
import { BINOCULAR_ITEMS } from "../src/sim/content/binoculars";
import { NIGHTFALL_CONTENT } from "../src/sim/content/nightfall";
import { ARMOUR_ITEMS } from "../src/sim/content/armour";
import { GARAND_ITEMS } from "../src/sim/content/arsenal/garand";
import { hasBehaviour } from "../src/sim/items/behaviours";
import type { ActionDef, ItemDef } from "../src/sim/items/types";
import type { WeaponId } from "../src/sim/types";
import { shipped, withTestDefs } from "./test-defs";

/** Today's eight, typed as today's union: tsc holds every id to it (the bots' tables and the legacy models still key by it). */
const TODAY: readonly WeaponId[] = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he", "flash", "smoke"];

const actions = (d: ItemDef): ActionDef[] => [d.fire, d.alt].filter((a): a is ActionDef => a !== undefined);
const finite = (n: number): boolean => Number.isFinite(n);

/** The content hash as this file loads, and then a test-only item: the hash must not see it. */
const HASH_BEFORE = contentHash();
const TEST_RIFLE: ItemDef = { ...ITEMS.get("carbine"), id: "test-content-rifle", name: "Test rifle" };
withTestDefs(ITEMS, TEST_RIFLE);

describe("the content registries", () => {
  test("are filled in one fixed order: categories, ammunition, items (later packages append theirs)", () => {
    expect(CONTENT_REGISTRIES.map((r) => r.what).slice(0, 3)).toEqual(["category", "ammo", "item"]);
    // Today's eight first, in the weapon table's order; then the Phase 3 arsenal, family by family; then the portal gun;
    // then the emplacements' mounted weapons; then Phase 6's equipment; then Phase 4's melee; then the deployables (Phase 5);
    // then the laser rifle; then Phase 7's drone kit; then fire and gas; then the taser; then the freeze grenade; then
    // Heist's tools; then Heist's noise maker; then Arcana, batch by batch.
    expect(ITEMS.all.filter((d) => !d.id.startsWith("test-")).map((d) => d.id)).toEqual([
      ...TODAY,
      ...ARSENAL_ITEMS.map((d) => d.id),
      ...PORTAL_ITEMS.map((d) => d.id),
      ...EMPLACEMENT_ITEMS.map((d) => d.id),
      ...EQUIPMENT_ITEMS.map((d) => d.id),
      ...MELEE_ITEMS.map((d) => d.id),
      ...DEPLOYABLE_ITEMS.map((d) => d.id),
      ...LASER_ITEMS.map((d) => d.id),
      ...DRONE_ITEMS.map((d) => d.id),
      ...FIRE_GAS_ITEMS.map((d) => d.id),
      ...TASER_ITEMS.map((d) => d.id),
      ...CRYO_ITEMS.map((d) => d.id),
      ...HEIST_ITEMS.map((d) => d.id),
      ...NOISE_ITEMS.map((d) => d.id),
      // Arcana's, batch by batch (content/arcana/: whatever is registered).
      ...ARCANA_ITEMS.map((d) => d.id),
      // The buildings' (content/buildings/: the builder's kit).
      ...BUILDING_ITEMS.map((d) => d.id),
      // Strike's (content/strike-bomb.ts: the defuse kit, the bomb).
      ...STRIKE_ITEMS.map((d) => d.id),
      // The owner's asks: the M1 Garand, then the binoculars.
      ...GARAND_ITEMS.map((d) => d.id),
      ...BINOCULAR_ITEMS.map((d) => d.id),
      // Nightfall's (content/nightfall.ts: the Hollow's claws).
      ...NIGHTFALL_CONTENT.items.map((d) => d.id),
      // The flashlight as an item (content/items-equipment.ts: the lamp on the shoulder strap), then the guards' duty one.
      "flashlight",
      "duty-flashlight",
      // Body armour (content/armour.ts: the eleven pieces).
      ...ARMOUR_ITEMS.map((d) => d.id),
      // The owner's asks: the high-power torch, the baton.
      "power-torch",
      "baton",
      "hammer",
      "sap",
    ]);
  });

  test("the categories: indices 0..9 in order, 0–3 today's slots, one key each", () => {
    expect(CATEGORIES.all.map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Keys 1–4 as they always were (the slots P3b's categories replaced: primary, sidearm, knife, grenades).
    expect(["primary", "secondary", "melee", "grenade"].map((id) => CATEGORIES.get(id).index)).toEqual([0, 1, 2, 3]);
    const keys = CATEGORIES.all.filter((c) => !c.worn).map((c) => c.key);
    // (Strike's bomb on 8: its own slot, after the worn equipment's index.)
    expect(keys).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    // (The worn ones have none: the equipment, and — appended — the body armour's slot.)
    expect(CATEGORIES.all.filter((c) => c.worn).map((c) => [c.id, c.key])).toEqual([["equipment", ""], ["armour", ""]]);
    // Zero leaves distinct kinds unlimited; positive integral capacities bound the category.
    for (const c of CATEGORIES.all) expect({ id: c.id, capacity: Number.isInteger(c.capacity) && c.capacity >= 0 }).toEqual({ id: c.id, capacity: true });
  });

  test("today's items sit in today's slots", () => {
    const slot = (id: string): number => CATEGORIES.get(ITEMS.get(id).category).index;
    expect(TODAY.map(slot)).toEqual([0, 0, 0, 1, 2, 3, 3, 3]);
  });

  test("every reference resolves: categories, ammunition, and what a throw or a launcher (or its ammunition) sends flying", () => {
    for (const d of shipped(ITEMS.all)) {
      expect({ id: d.id, category: CATEGORIES.has(d.category) }).toEqual({ id: d.id, category: true });
      for (const a of d.ammo?.types ?? []) expect({ id: d.id, ammo: a, known: AMMO.has(a) }).toEqual({ id: d.id, ammo: a, known: true });
      // What flies is a projectile definition (P4).
      for (const a of actions(d)) if (a.kind === "throw" || a.kind === "projectile") expect({ id: d.id, projectile: a.projectile, known: PROJECTILES.has(a.projectile) }).toEqual({ id: d.id, projectile: a.projectile, known: true });
    }
    for (const a of shipped(AMMO.all)) {
      if (a.projectile !== undefined) expect({ id: a.id, projectile: a.projectile, known: PROJECTILES.has(a.projectile) }).toEqual({ id: a.id, projectile: a.projectile, known: true });
    }
  });

  test("every number is finite and in range", () => {
    for (const d of shipped(ITEMS.all)) {
      const ok = {
        weight: finite(d.weight) && d.weight >= 0,
        runSpeed: finite(d.runSpeed) && d.runSpeed > 0,
        drawTime: finite(d.drawTime) && d.drawTime >= 0,
        stack: Number.isInteger(d.stack) && d.stack >= 1,
        ammo: !d.ammo || (d.ammo.types.length > 0 && d.ammo.magazine >= 1 && d.ammo.reserve >= 0),
        actions: actions(d).every((a) => !("trigger" in a) || (finite(a.trigger.rpm) && a.trigger.rpm > 0)),
        aimed: actions(d).every((a) => !("spread" in a) || (a.spread.base >= 0 && a.spread.max >= 0 && a.spread.recovery >= 0 && a.recoilJitter >= 0)),
      };
      expect({ id: d.id, ...ok }).toEqual({ id: d.id, weight: true, runSpeed: true, drawTime: true, stack: true, ammo: true, actions: true, aimed: true });
    }
    for (const a of shipped(AMMO.all)) expect({ id: a.id, penetration: a.penetration >= 0 && a.penetration <= 1 }).toEqual({ id: a.id, penetration: true });
  });

  test("every action of every item has a behaviour; today's are hitscan, melee, throw and zoom", () => {
    for (const d of shipped(ITEMS.all)) for (const a of actions(d)) expect({ id: d.id, kind: a.kind, runs: hasBehaviour(a.kind) }).toEqual({ id: d.id, kind: a.kind, runs: true });
    const kinds = new Set(TODAY.flatMap((id) => actions(ITEMS.get(id)).map((a) => a.kind)));
    expect([...kinds].sort()).toEqual(["hitscan", "melee", "throw", "zoom"]);
    // Today's eight hold or press; any trigger says how it fires: a burst its count and rate, a charge its time (P3c).
    for (const id of TODAY) for (const a of actions(ITEMS.get(id))) if ("trigger" in a) expect({ id, press: a.trigger.press }).toMatchObject({ id, press: expect.stringMatching(/^(hold|press)$/) });
    for (const d of shipped(ITEMS.all)) {
      for (const a of actions(d)) {
        if (!("trigger" in a)) continue;
        const t = a.trigger;
        const says =
          t.press === "hold" || t.press === "press" || (t.press === "burst" && (t.burst?.count ?? 0) >= 1 && (t.burst?.rpm ?? 0) > 0) || (t.press === "charge" && (t.charge?.time ?? 0) > 0);
        expect({ id: d.id, press: t.press, says }).toEqual({ id: d.id, press: t.press, says: true });
      }
    }
  });

  test("today's loadouts weigh under the 8 kg allowance, so weight will change no speed", () => {
    const kg = (id: string): number => ITEMS.get(id).weight;
    const kit = (primary: string | null): number =>
      (primary ? kg(primary) : 0) + kg("sidearm") + kg("knife") + kg("he") + kg("flash") + kg("smoke");
    for (const p of ["carbine", "scattergun", "longshot", null]) expect(kit(p)).toBeLessThanOrEqual(8);
  });

  test("definitions are frozen, all the way down", () => {
    const carbine = ITEMS.get("carbine");
    expect(Object.isFrozen(carbine)).toBe(true);
    expect(Object.isFrozen(carbine.fire)).toBe(true);
    expect(Object.isFrozen(carbine.ammo!.reload)).toBe(true);
    expect(() => {
      (carbine as { runSpeed: number }).runSpeed = 9;
    }).toThrow();
  });

  test("the content hash is stable, and a test-only item leaves it alone", () => {
    expect(ITEMS.has(TEST_RIFLE.id)).toBe(true);
    expect(contentHash()).toBe(HASH_BEFORE);
    expect(contentHash()).toBe(HASH_BEFORE);
  });
});
