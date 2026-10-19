import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DEFAULT_RULES } from "../src/sim/state";
import { WEAPONS } from "./weapons-view";
import {
  ammoHint,
  ammoState,
  clockText,
  countText,
  CROSSHAIR_MAX_GAP,
  CROSSHAIR_MIN_GAP,
  dayPart,
  heldWhileDown,
  hudModel,
  killedBy,
  sandboxStatus,
  reloadProgress,
  respawnModel,
  shownVitals,
  spreadPixels,
} from "../src/ui/format";
import { SIM_VITALS, type VitalsView } from "../src/client/shown-vitals";
import { ITEMS } from "../src/sim/content";
import { NO_ITEM } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import type { Soldier } from "../src/sim/state";
import { armWith } from "../src/sim/loadout";
import { addAt, cmd, emptySlot, hold, holdSlot, raise, rangeSim, slotItem } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

/** What a death does to the hands: the gun in them flies (sim/death.ts), and they hold nothing. */
function fling(s: Soldier): void {
  emptySlot(s, 0);
  s.hand = NO_ITEM;
}

const VIEW = { viewHeight: 15, height: 20.4 };

/** A heavy weapon (key 5) and a stack on the consumables' belt (key 7) that are only data. */
const HEAVY: ItemDef = { ...ITEMS.get("carbine"), id: "test-hud-heavy", name: "Test heavy gun", category: "heavy" };
const BANDAGE: ItemDef = { id: "test-hud-bandage", name: "Test bandage", category: "consumable", tags: ["bandage"], weight: 0.1, runSpeed: 5, drawTime: 0.3, stack: 3, droppable: false, aim: "chest" };
/** A gun that overheats, and one whose cell refills by itself (foundation P3c). */
const HOT: ItemDef = { ...ITEMS.get("carbine"), id: "test-hud-hot", name: "Test hot gun", heat: { perShot: 0.1, coolPerSecond: 0.2, lockAt: 1, unlockAt: 0.3 } };
const CELL: ItemDef = { ...ITEMS.get("carbine"), id: "test-hud-cell", name: "Test cell gun", ammo: { types: ["556"], magazine: 10, reserve: 0, reload: { kind: "none" }, regen: 1 } };
/** An item that spins and nothing else. */
const SPINNER: ItemDef = { ...ITEMS.get("carbine"), id: "test-hud-spin", name: "Test spinner", spin: { up: 0.5, down: 1, by: "alt" } };
withTestDefs(ITEMS, HEAVY, BANDAGE, HOT, CELL, SPINNER);

describe("HUD view model", () => {
  test("self-recharging magical weapons show charges and a recharge hint", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    sim.give(s.id, "stormcaller-staff");
    const item = s.items.find((it) => it.def === "stormcaller-staff")!;
    s.hand = item.uid;
    item.mag = 1;
    const m = hudModel(s, sim.rules);
    expect(m).toMatchObject({ regenerating: true, mag: 1, magSize: 3, reserve: 0 });
    expect(ammoHint(m)).toBe("Recharging automatically");
  });
  test("a fresh carbine: 30 │ 90, health 100, no armour, carbine selected, nothing to hint", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    const m = hudModel(s, sim.rules);
    expect(m).toMatchObject({ alive: true, hp: 100, armour: 0, hpFill: 1, armourFill: 0, weapon: "carbine", weaponName: "Carbine" });
    expect(m).toMatchObject({ hasAmmo: true, mag: 30, magSize: 30, reserve: 90, ammo: "ok", reload: -1, slot: 0, scoped: false });
    // Keys 1–4 on the strip, each holding something; one belt, the grenades (key 4), its kinds as chips.
    expect(m.strip).toEqual([
      { index: 0, key: "1", owned: true },
      { index: 1, key: "2", owned: true },
      { index: 2, key: "3", owned: true },
      { index: 3, key: "4", owned: true },
    ]);
    expect(m.belts.map((b) => b.index)).toEqual([3]);
    expect(m.belts[0]!.chips.map((g) => [g.kind, g.label, g.glyph, g.count, g.selected])).toEqual([
      ["he", "HE", "he", 1, false],
      ["flash", "Flash", "flash", 1, false],
      ["smoke", "Smoke", "smoke", 1, false],
    ]);
    expect([m.throws, m.nextKey]).toEqual([false, null]);
    expect(ammoHint(m)).toBe("");
  });

  test("while down, the fading arms block keeps the gun lost at death (not '0 | Knife')", () => {
    // Regression: dropOnDeath empties the slot, the hands hold nothing (they held the knife before P3b), and the
    // ammo block showed "0 / Knife" for the 0.4 s it takes to fade out.
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    slotItem(s, 0)!.mag = 12;
    const alive = hudModel(s, sim.rules);
    s.alive = false;
    s.hp = 0;
    fling(s);
    const dead = hudModel(s, sim.rules);
    expect(dead.weapon).toBeNull();
    expect(dead.slot).toBe(-1);
    const shown = heldWhileDown(dead, alive);
    expect(shown).toMatchObject({ alive: false, hp: 0, weapon: "carbine", weaponName: "Carbine", mag: 12, hasAmmo: true, slot: 0, reload: -1 });
    // Alive, or with nothing remembered, the model is shown as it is.
    expect(heldWhileDown(alive, null)).toBe(alive);
    expect(heldWhileDown(dead, null)).toBe(dead);
  });

  test("health and life as shown: a killing round in flight keeps the player up, gun in hand, at its health", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    s.hp = 40;
    const alive = hudModel(s, sim.rules);
    s.alive = false;
    s.hp = 0;
    fling(s);
    const inFlight: VitalsView = { hp: (v) => v.hp + 40, armour: (v) => v.armour, alive: () => true };
    const m = shownVitals(heldWhileDown(hudModel(s, sim.rules), alive), s, inFlight);
    expect(m).toMatchObject({ alive: true, hp: 40, hpFill: 0.4, weapon: "carbine" });
    // Nothing in flight: the model as it is.
    const dead = hudModel(s, sim.rules);
    expect(shownVitals(dead, s, SIM_VITALS)).toBe(dead);
  });

  test("infinite ammo shows ∞ for the reserve and every grenade", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const m = hudModel(addAt(sim, 5, 4), sim.rules);
    expect(countText(m.reserve)).toBe("∞");
    expect(m.belts.flatMap((b) => b.chips).every((g) => countText(g.count) === "∞")).toBe(true);
    expect(countText(12)).toBe("12");
  });

  test("ammo states: low at a quarter of the magazine, empty with rounds to load, dry without", () => {
    expect(ammoState(30, 30, 90, true)).toBe("ok");
    expect(ammoState(8, 30, 90, true)).toBe("ok");
    expect(ammoState(7, 30, 90, true)).toBe("low");
    // A launcher's single round, loaded, is a full magazine, not a low one.
    expect(ammoState(1, 1, 2, true)).toBe("ok");
    expect(ammoState(1, 5, 20, true)).toBe("low");
    expect(ammoState(0, 30, 90, true)).toBe("empty");
    expect(ammoState(0, 30, 0, true)).toBe("dry");
    expect(ammoState(0, 0, 0, false)).toBe("none");
  });

  test("hints: reload keycap when empty, a way out when dry, the throw keys with a grenade up", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    slotItem(s, 0)!.mag = 0;
    expect(ammoHint(hudModel(s, sim.rules))).toBe("[R] Reload");
    slotItem(s, 0)!.reserve = 0;
    expect(ammoHint(hudModel(s, sim.rules))).toContain("[Q]");
    holdSlot(s, 3);
    expect(ammoHint(hudModel(s, sim.rules))).toContain("[LMB]");
    s.alive = false;
    expect(ammoHint(hudModel(s, sim.rules))).toBe("");
  });

  test("keys 5–7 join the strip while they hold something, and every belt carried has its row of chips", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    sim.give(s.id, HEAVY.id);
    sim.give(s.id, BANDAGE.id);
    const m = hudModel(s, sim.rules);
    expect(m.strip.map((k) => `${k.key}:${k.owned}`)).toEqual(["1:true", "2:true", "3:true", "4:true", "5:true", "7:true"]);
    // The bandage is in hand (a give raises what it gives): its belt, key 7, lit; one of it; no magazine, not thrown.
    expect(m.belts.map((b) => [b.index, b.chips.map((c) => [c.kind, c.label, c.glyph, c.count, c.selected])])).toEqual([
      [3, [["he", "HE", "he", 1, false], ["flash", "Flash", "flash", 1, false], ["smoke", "Smoke", "smoke", 1, false]]],
      [6, [[BANDAGE.id, "Test bandage", null, 1, true]]],
    ]);
    expect(m).toMatchObject({ slot: 6, weapon: null, weaponName: "Test bandage", hasAmmo: false, throws: false, nextKey: "7" });
    // An empty key 1 stays on the strip, dimmed; nothing on 5 any more takes it off.
    emptySlot(s, 0);
    emptySlot(s, 4);
    expect(hudModel(s, sim.rules).strip.map((k) => `${k.key}:${k.owned}`)).toEqual(["1:false", "2:true", "3:true", "4:true", "7:true"]);
  });

  test("knife and grenades have no magazine; the selected grenade is marked", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    holdSlot(s, 2);
    expect(hudModel(s, sim.rules)).toMatchObject({ hasAmmo: false, ammo: "none", weaponName: "Knife" });
    raise(s, "flash");
    const m = hudModel(s, sim.rules);
    expect(m.weapon).toBe("flash");
    expect(m.belts[0]!.chips.find((g) => g.selected)?.kind).toBe("flash");
    expect([m.throws, m.nextKey, m.slot]).toEqual([true, "4", 3]);
  });

  test("the melee row appears for a second weapon, keeps fuel ammo, and disappears with just the knife", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5, 4);
    holdSlot(s, 2);
    expect(hudModel(s, sim.rules).nextKey).toBeNull();
    const saw = armWith(sim.state, s, "chainsaw");
    saw.mag = 17;
    const m = hudModel(s, sim.rules);
    expect(m).toMatchObject({ nextKey: "3", hasAmmo: true, mag: 17 });
    expect(m.belts.find(b => b.index === 2)?.chips.map(c => [c.kind, c.count, c.selected]))
      .toEqual([["knife", 1, false], ["chainsaw", 1, true]]);
    s.items = s.items.filter(it => it.uid !== saw.uid);
    holdSlot(s, 2);
    expect(hudModel(s, sim.rules).belts.some(b => b.index === 2)).toBe(false);
    expect(hudModel(s, sim.rules).nextKey).toBeNull();
  });

  test("the heat bar: only for what overheats, its heat as it is, and the overheat (with its hint); a cell's magazine shows", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    expect(hudModel(s, sim.rules)).toMatchObject({ heat: -1, overheated: false });
    const hot = armWith(sim.state, s, HOT.id);
    hot.heat = 0.4;
    expect(hudModel(s, sim.rules)).toMatchObject({ heat: 0.4, overheated: false });
    hot.locked = true;
    const m = hudModel(s, sim.rules);
    expect(m).toMatchObject({ overheated: true });
    expect(ammoHint(m)).toBe("Overheated — cooling");
    // A magazine that refills by itself (no reload) still shows its rounds.
    const cell = armWith(sim.state, s, CELL.id);
    cell.mag = 7;
    expect(hudModel(s, sim.rules)).toMatchObject({ hasAmmo: true, mag: 7, magSize: 10 });
  });

  test("the spin gauge: only for what spins up (any SpinDef: the M134, a test item), its spin as it is; kept while down", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5, 4);
    expect(hudModel(s, sim.rules).spin).toBe(-1);
    const gun = armWith(sim.state, s, "m134");
    expect(hudModel(s, sim.rules)).toMatchObject({ spin: 0, heat: 0 });
    // Alt spins it up without firing (0.7 s to full): the gauge climbs to 1 and holds there.
    const seen: number[] = [];
    for (let i = 0; i < 64; i++) {
      hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 1 / 64);
      seen.push(hudModel(s, sim.rules).spin);
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen[10]!).toBeGreaterThan(0);
    expect(seen[10]!).toBeLessThan(1);
    expect(seen.at(-1)).toBe(1);
    expect(hudModel(s, sim.rules).spin).toBe(gun.spin);
    // Let go, it runs down.
    hold(sim, s.id, cmd(), 0.3);
    const down = hudModel(s, sim.rules).spin;
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(1);
    // Any item that spins shows it, heat or not (a test item: a spin and nothing else).
    const spinner = armWith(sim.state, s, SPINNER.id);
    spinner.spin = 0.25;
    expect(hudModel(s, sim.rules)).toMatchObject({ spin: 0.25, heat: -1 });
    // Down, the gauge shows what the gun in hand showed last.
    const alive = hudModel(s, sim.rules);
    s.alive = false;
    fling(s);
    expect(heldWhileDown(hudModel(s, sim.rules), alive).spin).toBe(0.25);
  });

  test("reload progress climbs from 0 to 1 through the magazine stages", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    slotItem(s, 0)!.mag = 10;
    hold(sim, s.id, cmd({ buttons: BUTTON.Reload }), 1 / 64);
    const seen: number[] = [];
    for (let i = 0; i < 200 && s.reloadStage !== "idle"; i++) {
      seen.push(reloadProgress(s));
      hold(sim, s.id, cmd(), 1 / 64);
    }
    expect(seen.length).toBeGreaterThan(100);
    expect(seen[0]!).toBeLessThan(0.02);
    expect(seen.at(-1)!).toBeGreaterThan(0.97);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]! - 1e-9);
    expect(reloadProgress(s)).toBe(-1);
    expect(hudModel(s, sim.rules).mag).toBe(WEAPONS.carbine.magazine);
  });

  test("respawn: seconds left, Space only after the minimum time dead, the killer's name", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4, { name: "me" });
    const foe = addAt(sim, 9, 4, { team: 1, name: "Viper" });
    s.alive = false;
    s.respawnTimer = 3;
    s.lastHit = { attackerId: foe.id, source: "carbine", angle: 0, damage: 34, tick: 1, headshot: false };
    expect(respawnModel(s, DEFAULT_RULES.respawnDelay)).toEqual({ seconds: 3, canSkip: false, progress: 0 });
    s.respawnTimer = 2.44;
    expect(respawnModel(s, DEFAULT_RULES.respawnDelay)).toMatchObject({ seconds: 2.5, canSkip: true });
    const who = (id: number) => {
      const k = sim.soldier(id);
      return k ? { name: k.name, team: k.team } : null;
    };
    expect(killedBy(s, who)).toEqual({ name: "Viper", source: "carbine", team: 1 });
    s.lastHit = { ...s.lastHit, attackerId: s.id, source: "he" };
    expect(killedBy(s, () => null)).toEqual({ name: "yourself", source: "he", team: -1 });
    s.lastHit = { ...s.lastHit, attackerId: 4242, source: "world" };
    expect(killedBy(s, who)).toEqual({ name: "someone", source: "world", team: -1 });
  });
});

describe("crosshair size", () => {
  test("zero spread sits at the minimum gap; a wide cone at range is clamped", () => {
    expect(spreadPixels(0, 10, VIEW, 720, 1.2)).toBe(CROSSHAIR_MIN_GAP);
    expect(spreadPixels(0.5, 40, VIEW, 720, 1.2)).toBe(CROSSHAIR_MAX_GAP);
  });

  test("grows with the cone and the distance, shrinks as the view widens", () => {
    const a = spreadPixels(0.03, 8, VIEW, 720, 1.2);
    expect(spreadPixels(0.06, 8, VIEW, 720, 1.2)).toBeGreaterThan(a);
    expect(spreadPixels(0.03, 12, VIEW, 720, 1.2)).toBeGreaterThan(a);
    expect(spreadPixels(0.03, 8, { ...VIEW, viewHeight: 22 }, 720, 1.2)).toBeLessThan(a);
    // tan(0.03) × 8 m ≈ 0.24 m, ×1.06 perspective at chest height, × 48 px per tile.
    expect(a).toBeCloseTo(Math.tan(0.03) * 8 * (20.4 / 19.2) * 48, 3);
  });
});

describe("sandbox status chips", () => {
  test("nothing at the defaults; each rule that changes play shows", () => {
    const base = { slowMotion: 1, godMode: false, fogOfWar: true, botsAi: true, botsFire: true, infiniteAmmo: true };
    expect(sandboxStatus(base)).toEqual([]);
    expect(sandboxStatus({ ...base, slowMotion: 0.25, godMode: true })).toEqual(["¼× time", "God mode"]);
    expect(sandboxStatus({ ...base, slowMotion: 0.5, fogOfWar: false, infiniteAmmo: false })).toEqual(["½× time", "Counted ammo", "No fog of war"]);
    expect(sandboxStatus({ ...base, botsFire: false })).toEqual(["Bots hold fire"]);
    expect(sandboxStatus({ ...base, botsAi: false, botsFire: false })).toEqual(["Bots idle"]);
  });
});

describe("time of day labels", () => {
  test("clock text rounds to five minutes and wraps", () => {
    expect(clockText(18)).toBe("18:00");
    expect(clockText(6.5)).toBe("06:30");
    expect(clockText(23.999)).toBe("00:00");
    expect(clockText(-1)).toBe("23:00");
  });

  test("the sandbox presets name themselves", () => {
    expect(dayPart(12)).toBe("Noon");
    expect(dayPart(18)).toBe("Golden hour");
    expect(dayPart(0)).toBe("Night");
    expect(dayPart(6)).toBe("Dawn");
    expect(dayPart(20)).toBe("Dusk");
  });
});
