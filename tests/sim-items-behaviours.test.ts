/**
 * Behaviours run definitions (foundation §3.5, P3a.2–3): the hand code reads
 * an item's actions and never its id, so an item that is only data — here
 * test-only ones — fires, swings and moves by its own numbers; bots work
 * each trigger as its behaviour says; a soldier's hands are a Wielder.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { behaviourOf } from "../src/sim/items/behaviours";
import { categoryIndex, type ItemInstance } from "../src/sim/items/inventory";
import { grenadeItem, grenadeKind, weaponId } from "../src/sim/items/legacy";
import type { ActionDef, HitscanAction, ItemDef, MeleeAction, ReloadDef, ZoomAction } from "../src/sim/items/types";
import { MUZZLE_DISTANCE, wielderOf, type Wielder } from "../src/sim/items/wielder";
import { MAG_STAGES, reloadOf, SHELL_PUMP, SHELL_START, stageDuration, startReload } from "../src/sim/items/reload";
import type { Sim } from "../src/sim/sim";
import { maxSpeed } from "../src/sim/soldiers";
import type { Soldier } from "../src/sim/state";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";
import { zoned } from "./damage-fixtures";
import { addAt, arm, cmd, DUMMY_RANGE, hold, holdSlot, of, rangeSim, slotItem } from "./sim-fixtures";

/** A gun that exists only as data: 900 rpm, 20 a round, ten in the magazine, 20 m, dead straight. */
const SMG: ItemDef = {
  id: "test-behaviours-smg",
  name: "Test SMG",
  category: "primary",
  tags: ["smg", "automatic"],
  weight: 2.5,
  runSpeed: 5.2,
  drawTime: 0.5,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["9mm"], magazine: 10, reserve: 0, reload: { kind: "mag", time: 2 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 900 },
    damage: 20,
    damageType: "bullet",
    pellets: 1,
    range: 20,
    falloff: 1,
    falloffStart: 0,
    spread: { base: 0, moving: 0, perShot: 0, max: 0, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 2,
  },
};

/** A blade that reaches further than the knife: 1.6 m past the body's edge. */
const MACHETE: ItemDef = {
  id: "test-behaviours-machete",
  name: "Test machete",
  category: "melee",
  tags: ["blade"],
  weight: 0.8,
  runSpeed: 5,
  drawTime: 0.4,
  stack: 1,
  droppable: false,
  aim: "chest",
  fire: { kind: "melee", trigger: { press: "hold", rpm: 60 }, damage: 50, damageType: "melee", reach: 1.6, arc: 0.7, height: 1.1, heavy: true },
};

/** A gun whose magazine goes in without working a bolt: its reload names its own stages. */
const NO_BOLT: ItemDef = {
  ...SMG,
  id: "test-behaviours-nobolt",
  name: "Test gun without a bolt",
  ammo: { types: ["9mm"], magazine: 10, reserve: 30, reload: { kind: "mag", time: 2, stages: [["start", 0.5], ["magOut", 0.25], ["magIn", 0.25]] } },
};

for (const d of [SMG, MACHETE, NO_BOLT]) if (!ITEMS.has(d.id)) ITEMS.add(d);

/** Put an item that is not one of today's weapons in its category and raise it (an item instance: no cast since P3b). */
function holdItem(sim: Sim, s: Soldier, id: string, mag: number): ItemInstance {
  const it = arm(sim, s, id);
  it.mag = mag;
  it.reserve = 0;
  return it;
}

describe("the behaviours", () => {
  test("bots hold what fires while held and tap the rest", () => {
    const press = (id: string, on: "fire" | "alt"): string => {
      const a = ITEMS.get(id)[on] as ActionDef;
      return behaviourOf(a).botPress(a);
    };
    expect(["carbine", "scattergun", "longshot", "sidearm", "knife", "he"].map((id) => press(id, "fire"))).toEqual(["hold", "hold", "tap", "tap", "hold", "tap"]);
    expect(press("longshot", "alt")).toBe("tap");
    expect(press("knife", "alt")).toBe("hold");
  });

  test("an action no behaviour runs yet is refused by name", () => {
    const beam: ActionDef = { kind: "beam", trigger: { press: "hold", rpm: 1920 }, range: 40, damage: 4, pulse: 1 / 32, damageType: "laser", heatPerPulse: 0.01, burn: 0.1 };
    expect(() => behaviourOf(beam)).toThrow(/beam/);
  });

  test("a gun that is only data fires at its own rate, damage and magazine, and runs at its own speed", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const s = addAt(sim, 3.5, 4.5);
    holdItem(sim, s, SMG.id, 10);
    expect(maxSpeed(s, false)).toBe(5.2);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1);
    const shots = of(log, "shot");
    expect(shots).toHaveLength(10);
    expect(shots.every((e) => e.weapon === SMG.id)).toBe(true);
    expect(shots.map((e) => e.tracer)).toEqual([true, false, true, false, true, false, true, false, true, false]);
    // 900 rpm: 4.27 ticks a round.
    const gaps = shots.slice(1).map((e, i) => e.at - shots[i]!.at);
    expect(new Set(gaps)).toEqual(new Set([4, 5]));
    // Four or five rounds knock the 10 m dummy (100 hp) down (by the zones they strike); the rest pass over it and end on the floor at 20 m.
    const hits = of(log, "hit");
    expect(hits.length).toBeGreaterThanOrEqual(4);
    expect(hits.length).toBeLessThanOrEqual(5);
    expect(hits.reduce((sum, h) => sum + h.damage, 0)).toBeGreaterThanOrEqual(100);
    for (const h of hits) {
      expect(h).toMatchObject({ targetKind: "dummy", z: AIM_HEIGHT });
      // Its own damage, in the body zone the round struck (sim/damage/profiles.ts).
      expect(h.damage).toBe(zoned(20, h.zone));
    }
    expect(hits.every((h) => h.source === SMG.id)).toBe(true);
    expect(of(log, "death")).toHaveLength(1);
    expect(of(log, "bullet").slice(5).map((e) => [e.end, Math.round(e.x1 - e.x0 + MUZZLE_DISTANCE)])).toEqual(Array(5).fill(["floor", 20]));
    expect(slotItem(s, 0)!.mag).toBe(0);
  });

  test("a blade that is only data swings with its own reach, damage and rate", () => {
    // The 10 m dummy's centre is 1.8 m ahead: beyond the knife (1.1 m past its 0.3 m edge), within the machete.
    const knife = rangeSim({ map: DUMMY_RANGE });
    const k = addAt(knife, 12.5 - 1.8, 4.5);
    holdSlot(k, 2);
    const cut = hold(knife, k.id, cmd({ buttons: BUTTON.Fire }), 0.5);
    expect(of(cut, "melee").length).toBeGreaterThan(0);
    expect(of(cut, "hit")).toHaveLength(0);

    const sim = rangeSim({ map: DUMMY_RANGE });
    const s = addAt(sim, 12.5 - 1.8, 4.5);
    holdItem(sim, s, MACHETE.id, 0);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1.5);
    // 60 swings a minute: one now, one a second later.
    expect(of(log, "melee").map((e) => e.heavy)).toEqual([true, true]);
    expect(of(log, "hit").map((e) => [e.source as string, e.damage])).toEqual([
      [MACHETE.id, 50],
      [MACHETE.id, 50],
    ]);
  });
});

describe("the bridges to today's unions", () => {
  test("pass today's items and test-only ones, and refuse the rest by name", () => {
    expect(weaponId(ITEMS.get("carbine"))).toBe("carbine");
    expect(weaponId(SMG) as string).toBe(SMG.id);
    expect(() => weaponId({ ...SMG, id: "ak47" })).toThrow(/ak47/);
    expect(grenadeKind("smoke")).toBe("smoke");
    expect(() => grenadeKind("rpg-rocket")).toThrow(/rpg-rocket/);
    expect(grenadeItem("flash")).toBe("flash");
    expect(grenadeItem("test-behaviours-nade") as string).toBe("test-behaviours-nade");
    expect(() => grenadeItem("molotov")).toThrow(/molotov/);
  });

  test("an item's key is its category's index: today's four slots, and the categories after them", () => {
    expect(["carbine", "sidearm", "knife", "he", "flash", "smoke"].map((id) => categoryIndex(id))).toEqual([0, 1, 2, 3, 3, 3]);
    expect(categoryIndex(SMG.id)).toBe(0);
    expect(categoryIndex(MACHETE.id)).toBe(2);
  });
});

describe("reloads from the definition", () => {
  test("a magazine's stages default to MAG_STAGES, a shell's start and pump to SHELL_START and SHELL_PUMP; an item may name its own", () => {
    const carbine = reloadOf(ITEMS.get("carbine"));
    expect(MAG_STAGES.map(([stage]) => stageDuration(carbine, stage))).toEqual(MAG_STAGES.map(([, share]) => share * 2.4));
    const shells = reloadOf(ITEMS.get("scattergun"));
    expect([stageDuration(shells, "start"), stageDuration(shells, "shell"), stageDuration(shells, "bolt")]).toEqual([SHELL_START, 0.5, SHELL_PUMP]);
    const tube: ReloadDef = { kind: "shell", perShell: 0.4, start: 0.5, pump: 0.2 };
    expect([stageDuration(tube, "start"), stageDuration(tube, "shell"), stageDuration(tube, "bolt")]).toEqual([0.5, 0.4, 0.2]);
    expect(stageDuration(reloadOf(ITEMS.get("knife")), "start")).toBe(0);
  });

  test("a magazine that names its own stages reloads through them, and only them", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    holdItem(sim, s, NO_BOLT.id, 0);
    slotItem(s, 0)!.reserve = 30;
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Reload }), 2.5);
    const stages = of(log, "reload");
    expect(stages.map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "done"]);
    const at = stages.map((e) => e.at - stages[0]!.at);
    // 2 s × 0.5, 0.25, 0.25: 1 s, 0.5 s and 0.5 s.
    expect(at).toEqual([0, 64, 96, 128]);
    expect(slotItem(s, 0)).toMatchObject({ mag: 10, reserve: 20 });
  });
});

describe("wielders", () => {
  test("a soldier's own hands: the soldier itself as the hand state, its place and aim, a chest-high muzzle", () => {
    const sim = rangeSim();
    const a = addAt(sim, 3.5, 4.5, { aim: 0.3 });
    a.aimDist = 7;
    const w = wielderOf(a);
    expect(w.hands).toBe(a);
    expect(w.soldier).toBe(a);
    // No vertical aim given: chest to chest (sim/shot-line.ts); a command's aimZ is the wielder's.
    expect(w).toMatchObject({ id: a.id, jitterId: a.id, team: 0, x: 3.5, y: 4.5, aim: 0.3, aimDist: 7, muzzleZ: AIM_HEIGHT, aimZ: null, reach: MUZZLE_DISTANCE });
    hold(sim, a.id, cmd({ aimAngle: 0.3, aimDist: 7, aimZ: 3 }), TICK_DT);
    expect(wielderOf(a).aimZ).toBe(3);
  });

  test("what a mount's hands do says so (mountId); a soldier's own hands' events carry none", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const s = addAt(sim, 3.5, 4.5);
    const press = { held: true, pressed: true, cycling: false };
    const mount: Wielder = { ...wielderOf(s), mountId: 42 };
    const carbine = ITEMS.get("carbine");
    const longshot = ITEMS.get("longshot");
    const knife = ITEMS.get("knife");
    sim.log.length = 0;
    behaviourOf(carbine.fire!).use(sim, mount, slotItem(s, 0), carbine, carbine.fire as HitscanAction, press);
    behaviourOf(longshot.alt!).use(sim, mount, slotItem(s, 0), longshot, longshot.alt as ZoomAction, press);
    startReload(sim, mount, carbine);
    // The same hands, the round's cycle over; a blade swung at the west wall, half a metre away.
    s.fireCooldown = 0;
    behaviourOf(knife.fire!).use(sim, { ...mount, x: 1.5, aim: Math.PI }, slotItem(s, 2), knife, knife.fire as MeleeAction, press);
    const fromHands = sim.log.filter((e) => ["shot", "bullet", "impact", "scope", "reload", "melee"].includes(e.type));
    expect(new Set(fromHands.map((e) => e.type))).toEqual(new Set(["shot", "bullet", "scope", "reload", "melee", "impact"]));
    for (const e of fromHands) expect({ type: e.type, mountId: (e as { mountId?: number }).mountId }).toEqual({ type: e.type, mountId: 42 });
    // The blow is the gunner's: hits and deaths name the soldier, as every blow does.
    expect(sim.log.find((e) => e.type === "hit")).toMatchObject({ attackerId: s.id });

    const own = rangeSim({ map: DUMMY_RANGE });
    const o = addAt(own, 3.5, 4.5);
    const log = hold(own, o.id, cmd({ buttons: BUTTON.Fire }), 0.5);
    expect(of(log, "shot").length).toBeGreaterThan(0);
    for (const e of log) expect({ type: e.type, has: "mountId" in e }).toEqual({ type: e.type, has: false });
  });

  test("wielderOf fills one scratch object: the next call reuses it (never keep one)", () => {
    const sim = rangeSim();
    const a = addAt(sim, 3.5, 4.5);
    const b = addAt(sim, 8.5, 4.5, { team: 1 });
    const first = wielderOf(a);
    const second = wielderOf(b);
    expect(second).toBe(first);
    expect(first.id).toBe(b.id);
  });
});
