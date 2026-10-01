/**
 * The damage model (foundation P2.1, sim/damage/): the damage types and
 * resistance profiles as content, the one path every blow takes
 * (`applyDamage`: hooks, resistance, a soldier's kevlar and god mode, an
 * entity kind's own `damage`), and the damage type on `hit` and `death`.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CONTENT_REGISTRIES, DAMAGE_TYPES, PROFILES } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { armourShare, resist } from "../src/sim/damage/profiles";
import type { DamageInfo } from "../src/sim/damage/types";
import { addTarget, blow, INERT, useDamageKinds } from "./damage-fixtures";
import { addAt, arm, cmd, DUMMY_RANGE, holdSlot, of, rangeSim, runTicks } from "./sim-fixtures";
import { addGrenade, dummies } from "./world-fixtures";
import { shipped, withTestDefs } from "./test-defs";

useDamageKinds();
withTestDefs(PROFILES, { id: "test-plated", scale: { gas: 0, explosive: 1.5 }, threshold: 5 });

describe("damage types and profiles (content)", () => {
  test("the thirteen kinds of damage (the blade appended by Phase 4's melee, shock by the taser, cold by the freeze grenade), registered after the items", () => {
    expect(DAMAGE_TYPES.all.filter((t) => !t.id.startsWith("test-")).map((t) => t.id)).toEqual([
      "bullet",
      "pellet",
      "explosive",
      "fire",
      "gas",
      "melee",
      "laser",
      "crush",
      "fall",
      "bleed",
      "blade",
      "shock",
      "cold",
    ]);
    expect(CONTENT_REGISTRIES.map((r) => r.what).slice(0, 5)).toEqual(["category", "ammo", "item", "damage type", "resistance profile"]);
  });

  test("a soldier's kevlar takes half of the types body armour stops, and nothing else; a dummy has none", () => {
    const soldier = PROFILES.get("soldier");
    for (const t of DAMAGE_TYPES.all) expect({ type: t.id, share: armourShare(soldier, t.id) }).toEqual({ type: t.id, share: t.armour ? 0.5 : 0 });
    expect(["bullet", "pellet", "explosive", "melee"].every((t) => armourShare(soldier, t) === 0.5)).toBe(true);
    expect(["fire", "gas", "bleed"].every((t) => armourShare(soldier, t) === 0)).toBe(true);
    expect(armourShare(PROFILES.get("dummy"), "bullet")).toBe(0);
  });

  test("every profile's armour names damage types that exist", () => {
    for (const p of shipped(PROFILES.all)) for (const t of p.armour?.types ?? []) expect({ profile: p.id, type: t, known: DAMAGE_TYPES.has(t) }).toEqual({ profile: p.id, type: t, known: true });
  });

  test("resistance: a profile that changes nothing hands back the very blow; scales round to whole points; the threshold", () => {
    const b = blow({ damage: 33 });
    expect(resist(PROFILES.get("soldier"), b)).toBe(b);
    expect(resist(PROFILES.get("dummy"), b)).toBe(b);
    const plated = PROFILES.get("test-plated");
    expect(resist(plated, blow({ damage: 33, type: "gas" })).damage).toBe(0);
    expect(resist(plated, blow({ damage: 33, type: "explosive" })).damage).toBe(50);
    expect(resist(plated, blow({ damage: 4, type: "bullet" })).damage).toBe(0);
    expect(resist(plated, blow({ damage: 5, type: "bullet" })).damage).toBe(5);
  });
});

describe("applyDamage: soldiers", () => {
  test("hp, the hit event with its damage type, lastHit; the damage dealt is returned", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { team: 1 });
    const log: DamageInfo[] = [];
    sim.events.on("hit", (e) => log.push(e as unknown as DamageInfo));
    expect(applyDamage(sim, s.id, blow({ attackerId: 7, source: "carbine", damage: 34 }))).toBe(34);
    expect(s.hp).toBe(66);
    expect(sim.log.filter((e) => e.type === "hit")).toEqual([expect.objectContaining({ targetId: s.id, targetKind: "soldier", damage: 34, hpLeft: 66, damageType: "bullet", source: "carbine" })]);
    expect(s.lastHit).toMatchObject({ attackerId: 7, source: "carbine", damage: 34 });
  });

  test("kevlar takes its share of armour-taking types only: a fire blow goes to hp whole", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    s.armour = 100;
    expect(applyDamage(sim, s.id, blow({ damage: 34, type: "bullet" }))).toBe(17);
    expect(s.armour).toBe(83);
    expect(applyDamage(sim, s.id, blow({ damage: 20, type: "fire" }))).toBe(20);
    expect(s.armour).toBe(83);
    expect(s.hp).toBe(100 - 17 - 20);
  });

  test("god mode spares humans (the hit still shows, at 0), not bots", () => {
    const sim = rangeSim({ rules: { godMode: true } });
    const human = addAt(sim, 10.5, 4.5);
    const bot = addAt(sim, 12.5, 4.5, { isBot: true });
    expect(applyDamage(sim, human.id, blow({ damage: 50 }))).toBe(0);
    expect(human.hp).toBe(100);
    expect(of(sim.log.map((e) => ({ ...e, at: 0 })), "hit")).toHaveLength(1);
    expect(applyDamage(sim, bot.id, blow({ damage: 50 }))).toBe(50);
  });

  test("a killing blow: the death event carries its damage type; a dead soldier takes nothing more", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyDamage(sim, s.id, blow({ damage: 150, type: "explosive", source: "he" }));
    expect(s.alive).toBe(false);
    expect(sim.log.find((e) => e.type === "death")).toMatchObject({ victimId: s.id, victimKind: "soldier", source: "he", damageType: "explosive" });
    const n = sim.log.length;
    expect(applyDamage(sim, s.id, blow({ damage: 10 }))).toBe(0);
    expect(sim.log.length).toBe(n);
  });

  test("an id that is nobody takes nothing", () => {
    const sim = rangeSim();
    expect(applyDamage(sim, 424242, blow())).toBe(0);
    expect(sim.log.filter((e) => e.type === "hit")).toHaveLength(0);
  });
});

describe("applyDamage: entities", () => {
  test("a dummy reports the whole blow and falls over at 0 (its kind's damage); lying down it is no body", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const d = dummies(sim)[0]!;
    expect(applyDamage(sim, d.id, blow({ damage: 30, type: "melee", source: "knife" }))).toBe(30);
    expect(d.hp).toBe(70);
    expect(applyDamage(sim, d.id, blow({ damage: 250 }))).toBe(250);
    expect(d.hp).toBe(0);
    expect(sim.log.filter((e) => e.type === "hit").map((e) => (e as { damageType?: string }).damageType)).toEqual(["melee", "bullet"]);
    expect(sim.log.find((e) => e.type === "death")).toMatchObject({ victimId: d.id, victimKind: "dummy", damageType: "bullet" });
    expect(applyDamage(sim, d.id, blow({ damage: 10 }))).toBe(0);
  });

  test("a kind's damage gets the blow after its body's profile; a kind without one takes nothing", () => {
    const sim = rangeSim();
    const plated = addTarget(sim, 20.5, 4.5, { profile: "test-plated" });
    expect(applyDamage(sim, plated.id, blow({ damage: 20, type: "gas" }))).toBe(0);
    expect(applyDamage(sim, plated.id, blow({ damage: 20, type: "explosive" }))).toBe(30);
    expect(plated.took).toEqual([0, 30]);
    const inert = sim.world.spawn(INERT, { x: 25.5, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1 });
    expect(applyDamage(sim, inert.id, blow({ damage: 20 }))).toBe(0);
  });
});

describe("the damage hooks", () => {
  test("may change a blow, in order (lower order first, then the order added)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const seen: string[] = [];
    sim.hooks.damage.add((_c, _id, b) => (seen.push("second"), { ...b, damage: b.damage - 1 }), 5);
    sim.hooks.damage.add((_c, _id, b) => (seen.push("first"), { ...b, damage: b.damage * 2 }));
    sim.hooks.damage.add((_c, _id, b) => (seen.push("third"), b), 5);
    expect(applyDamage(sim, s.id, blow({ damage: 10 }))).toBe(19);
    expect(seen).toEqual(["first", "second", "third"]);
  });

  test("may cancel it (no hit at all); removing the hook puts things back", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { team: 1 });
    const off = sim.hooks.damage.add((_c, id, b) => (id === s.id ? null : b));
    expect(applyDamage(sim, s.id, blow({ damage: 30 }))).toBe(0);
    expect(s.hp).toBe(100);
    expect(sim.log.filter((e) => e.type === "hit")).toHaveLength(0);
    off();
    expect(sim.hooks.damage.size).toBe(0);
    expect(applyDamage(sim, s.id, blow({ damage: 30 }))).toBe(30);
  });

  test("see every blow the game deals: a round, a blade, a blast", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const a = addAt(sim, 5.5, 4.5);
    const b = addAt(sim, 11.2, 4.5, { team: 1, aim: Math.PI });
    arm(sim, a, "carbine");
    const types: string[] = [];
    sim.hooks.damage.add((_c, _id, info) => (types.push(`${info.source}:${info.type}:${info.byId}`), info));
    runTicks(sim, 1, () => new Map([[a.id, cmd({ buttons: BUTTON.Fire })]]));
    b.x = 6.3;
    holdSlot(a, 2);
    a.drawTimer = 0;
    a.fireCooldown = 0;
    runTicks(sim, 1, () => new Map([[a.id, cmd({ buttons: 0 })]]));
    runTicks(sim, 1, () => new Map([[a.id, cmd({ buttons: BUTTON.Fire })]]));
    const g = addGrenade(sim, "he", 7.5, 6.5, { owner: b.id, team: 1 });
    runTicks(sim, 8);
    // The blast reaches both: the enemy and its thrower.
    expect(types).toEqual(["carbine:bullet:-1", "knife:melee:-1", `he:explosive:${g.id}`, `he:explosive:${g.id}`]);
  });
});
