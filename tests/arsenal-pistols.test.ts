/**
 * The pistols (Phase 3: sim/content/arsenal/pistols.ts), as data: nine
 * secondaries with CS2's numbers (docs/ROADMAP.md, foundation §4 "Phase 3 —
 * guns"), their times to kill through the real damage path — by hit zone,
 * distance and armour, the balance table the family was tuned to —, the
 * armour-piercing rounds (`armourPierce`: CS's armour penetration) against a
 * soldier's kevlar, and what bots make of them (`ItemDef.bot`).
 */
import { describe, expect, test } from "bun:test";
import { armoury, hintsOf, weaponChoice } from "../src/sim/bot-arms";
import { AMMO, CATEGORIES, ITEMS } from "../src/sim/content";
import { PISTOLS } from "../src/sim/content/arsenal/pistols";
import { applyDamage, falloffDamage } from "../src/sim/damage/damage";
import { botPressOf } from "../src/sim/items/trigger";
import { fireOf } from "../src/sim/items/modes";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { LOAD } from "../src/sim/items/weight";
import { addAt, arm, rangeSim } from "./sim-fixtures";

const IDS = ["glock-18", "usp-s", "p2000", "p250", "five-seven", "tec-9", "cz75-auto", "deagle", "r8-revolver"];
const fireOfDef = (d: ItemDef): HitscanAction => d.fire as HitscanAction;

/** Shots of `a` from `dist` m through zone offset `offset` (0 centre .. 1 edge) to kill a soldier wearing `armour`. */
function shotsToKill(def: ItemDef, a: HitscanAction, dist: number, offset: number, armour: number): number {
  const sim = rangeSim();
  const s = addAt(sim, 10, 4.5);
  s.armour = armour;
  let n = 0;
  while (s.alive && n < 40) {
    applyDamage(sim, s.id, {
      attackerId: -1,
      source: def.id,
      damage: falloffDamage(a, dist),
      angle: 0,
      x: 0,
      y: 0,
      z: 1.2,
      distance: dist,
      type: a.damageType,
      penetration: AMMO.get(def.ammo!.types[0]!).penetration,
      byId: -1,
      fromAbove: false,
      offset,
      ...(a.armourPierce !== undefined ? { armourPierce: a.armourPierce } : {}),
    });
    n++;
  }
  return n;
}

/** Shots to kill at 5, 10, 20 and 30 m, through the centre, the body and a graze, bare and in kevlar. */
function table(def: ItemDef, a = fireOfDef(def)): Record<string, string> {
  const row = (offset: number, armour: number): string => [5, 10, 20, 30].map((d) => shotsToKill(def, a, d, offset, armour)).join("/");
  return { centre: row(0.1, 0), body: row(0.5, 0), graze: row(0.9, 0), kevlarCentre: row(0.1, 100), kevlarBody: row(0.5, 100), kevlarGraze: row(0.9, 100) };
}

describe("the pistols as data", () => {
  test("nine secondaries in the family's order, after today's eight", () => {
    expect(PISTOLS.map((d) => d.id)).toEqual(IDS);
    for (const d of PISTOLS) {
      expect({ id: d.id, category: d.category, droppable: d.droppable, pistol: d.tags.includes("pistol") }).toEqual({ id: d.id, category: "secondary", droppable: true, pistol: true });
      expect(ITEMS.get(d.id)).toBe(d);
      expect(CATEGORIES.get(d.category).key).toBe("2");
    }
    expect(ITEMS.all.map((d) => d.id).indexOf("glock-18")).toBeGreaterThan(ITEMS.all.map((d) => d.id).indexOf("smoke"));
  });

  test("CS2's magazines, calibres, rates and speeds", () => {
    const stats = PISTOLS.map((d) => {
      const f = fireOfDef(d);
      return [d.id, d.ammo!.types[0], d.ammo!.magazine, d.ammo!.reserve, f.damage, f.trigger.rpm, f.trigger.press, d.runSpeed];
    });
    expect(stats).toEqual([
      // CS2's 240, 230 and 220 units a second through the families' one conversion (content/arsenal/cs2.ts).
      ["glock-18", "9mm", 20, 120, 30, 400, "press", 4.88],
      ["usp-s", "45acp", 12, 24, 35, 352, "press", 4.88],
      ["p2000", "357sig", 13, 52, 35, 352, "press", 4.88],
      ["p250", "357sig", 13, 26, 38, 400, "press", 4.88],
      ["five-seven", "57", 20, 100, 32, 400, "press", 4.88],
      ["tec-9", "9mm", 18, 90, 33, 500, "press", 4.88],
      ["cz75-auto", "9mm", 12, 12, 31, 600, "hold", 4.88],
      ["deagle", "50ae", 7, 35, 86, 267, "press", 4.76],
      ["r8-revolver", "44mag", 8, 8, 86, 600, "charge", 4.64],
    ]);
    for (const d of PISTOLS) {
      const f = fireOfDef(d);
      expect({ id: d.id, reload: d.ammo!.reload.kind, draw: d.drawTime >= 0.4 && d.drawTime <= 0.6, falloff: f.falloff > 0.7 && f.falloff <= 1 }).toEqual({ id: d.id, reload: "mag", draw: true, falloff: true });
      // A learnable pattern: the first round on the crosshair, a jitter smaller than the pattern's steps.
      expect({ id: d.id, first: f.recoil[0], jitter: f.recoilJitter < Math.abs(f.recoil[1]!) }).toEqual({ id: d.id, first: 0, jitter: true });
    }
  });

  test("the times to kill: by zone, distance (5/10/20/30 m) and kevlar — the balance the family was tuned to", () => {
    const tables = Object.fromEntries(PISTOLS.map((d) => [d.id, table(d)]));
    expect(tables).toEqual({
      "glock-18": { centre: "3/4/5/5", body: "4/5/6/7", graze: "5/6/8/9", kevlarCentre: "6/7/9/10", kevlarBody: "8/9/11/13", kevlarGraze: "10/12/15/17" },
      "usp-s": { centre: "3/3/3/3", body: "3/3/3/3", graze: "4/4/4/4", kevlarCentre: "5/5/5/5", kevlarBody: "6/6/6/6", kevlarGraze: "8/8/8/8" },
      p2000: { centre: "3/3/3/4", body: "4/4/4/5", graze: "4/5/5/6", kevlarCentre: "5/5/6/7", kevlarBody: "6/7/8/8", kevlarGraze: "8/9/10/10" },
      p250: { centre: "3/3/4/4", body: "3/4/4/5", graze: "4/5/6/7", kevlarCentre: "4/4/5/7", kevlarBody: "5/5/7/8", kevlarGraze: "6/7/8/10" },
      "five-seven": { centre: "3/4/5/6", body: "4/5/6/8", graze: "5/6/8/10", kevlarCentre: "4/4/5/6", kevlarBody: "4/5/6/8", kevlarGraze: "5/6/8/10" },
      "tec-9": { centre: "3/4/4/5", body: "4/4/5/7", graze: "5/5/7/9", kevlarCentre: "4/4/5/6", kevlarBody: "4/5/6/7", kevlarGraze: "5/6/8/10" },
      "cz75-auto": { centre: "3/4/4/5", body: "4/4/5/7", graze: "5/6/7/9", kevlarCentre: "4/4/5/7", kevlarBody: "5/5/7/8", kevlarGraze: "6/7/9/10" },
      deagle: { centre: "1/1/2/2", body: "2/2/2/3", graze: "2/2/3/3", kevlarCentre: "1/2/2/2", kevlarBody: "2/2/2/3", kevlarGraze: "2/2/3/4" },
      "r8-revolver": { centre: "1/1/2/2", body: "2/2/2/2", graze: "2/2/2/2", kevlarCentre: "1/2/2/2", kevlarBody: "2/2/2/2", kevlarGraze: "2/2/2/2" },
    });
  });

  test("seconds to kill with body hits at 10 m: the CZ75-Auto and the Desert Eagle quickest, the R8 slow but sure", () => {
    const seconds = (d: ItemDef): number => {
      const f = fireOfDef(d);
      const cycle = 60 / f.trigger.rpm + (f.trigger.charge?.time ?? 0);
      return Math.round((shotsToKill(d, f, 10, 0.5, 0) - 1) * cycle * 1000) / 1000;
    };
    const ttk = Object.fromEntries(PISTOLS.map((d) => [d.id, seconds(d)]));
    expect(ttk).toEqual({ "glock-18": 0.6, "usp-s": 0.341, p2000: 0.511, p250: 0.45, "five-seven": 0.6, "tec-9": 0.36, "cz75-auto": 0.3, deagle: 0.225, "r8-revolver": 0.5 });
  });

  test("the R8's fanned rounds hit as hard as its aimed ones; only their cone differs", () => {
    const r8 = ITEMS.get("r8-revolver");
    const alt = r8.alt as HitscanAction;
    expect(table(r8, alt)).toEqual(table(r8));
    expect(alt.spread.base).toBeGreaterThan(10 * fireOfDef(r8).spread.base);
    expect(60 / alt.trigger.rpm).toBeLessThan(60 / fireOfDef(r8).trigger.rpm + fireOfDef(r8).trigger.charge!.time);
  });
});

describe("armour-piercing rounds", () => {
  /** The first hit of `id` at 5 m through the body on a soldier in full kevlar: hp and armour it took. */
  function firstHit(id: string): { hp: number; armour: number } {
    const sim = rangeSim();
    const s = addAt(sim, 10, 4.5);
    s.armour = 100;
    const def = ITEMS.get(id);
    const f = fireOfDef(def);
    applyDamage(sim, s.id, { attackerId: -1, source: id, damage: falloffDamage(f, 5), angle: 0, x: 0, y: 0, z: 1.2, type: "bullet", penetration: 0.1, byId: -1, fromAbove: false, offset: 0.5, ...(f.armourPierce !== undefined ? { armourPierce: f.armourPierce } : {}) });
    return { hp: 100 - s.hp, armour: 100 - s.armour };
  }

  test("kevlar keeps what a round does not pierce: half a Glock's, a tenth of a Five-SeveN's or a Tec-9's", () => {
    expect(firstHit("glock-18")).toEqual({ hp: 13, armour: 14 });
    expect(firstHit("five-seven")).toEqual({ hp: 26, armour: 2 });
    expect(firstHit("tec-9")).toEqual({ hp: 27, armour: 2 });
    expect(firstHit("deagle")).toEqual({ hp: 81, armour: 5 });
    // Today's guns say nothing: the kevlar takes half, as it always did.
    expect(firstHit("sidearm")).toEqual({ hp: 13, armour: 12 });
  });

  test("the 5.7 round beats a light vehicle's front armour; 9 mm only chips it", () => {
    expect(AMMO.get("57").penetration).toBeGreaterThanOrEqual(0.3);
    expect(AMMO.get("9mm").penetration).toBeLessThan(0.3);
  });
});

describe("bots and the pistols", () => {
  test("every pistol carries fighting hints: it likes closer than it opens fire from", () => {
    for (const d of PISTOLS) {
      const h = hintsOf(d);
      expect({ id: d.id, role: h.role, closer: h.range < h.fireRange, burst: h.burst[0] >= 1 && h.burst[0] <= h.burst[1] }).toEqual({ id: d.id, role: "fight", closer: true, burst: true });
    }
    // The long-range ones reach further than the spray pistols.
    expect(hintsOf(ITEMS.get("r8-revolver")).fireRange).toBeGreaterThan(hintsOf(ITEMS.get("tec-9")).fireRange);
    expect(hintsOf(ITEMS.get("usp-s")).fireRange).toBeGreaterThan(hintsOf(ITEMS.get("cz75-auto")).fireRange);
  });

  test("bots tap the semi-automatics and bursts, hold the CZ75-Auto and the R8's hammer (it goes off as it fills)", () => {
    const press = (id: string, mode = 0) => botPressOf((fireOf(ITEMS.get(id), { mode }) as HitscanAction).trigger);
    expect(IDS.map((id) => press(id))).toEqual(["tap", "tap", "tap", "tap", "tap", "tap", "hold", "tap", "hold"]);
    expect(press("glock-18", 1)).toBe("tap");
  });

  test("a bot with only a pistol fights with it at any distance it reaches, the knife up close aside", () => {
    for (const id of IDS) {
      const sim = rangeSim({ rules: { infiniteAmmo: true } });
      const bot = addAt(sim, 5, 4.5, { team: 1, isBot: true, primary: null });
      arm(sim, bot, "knife");
      const it = arm(sim, bot, id);
      arm(sim, bot, "knife");
      const arms = armoury(bot, sim.state.rules);
      expect({ id, guns: arms.guns.map((g) => g.def) }).toEqual({ id, guns: [id] });
      expect({ id, choice: weaponChoice(bot, arms, 12, 0.8) }).toEqual({ id, choice: it.uid });
    }
  });

  test("a pistol weighs little: a full kit with the heaviest (the Desert Eagle) and the Longshot stays within the allowance", () => {
    const kit = ["longshot", "deagle", "knife", "he", "flash", "smoke"].reduce((kg, id) => kg + ITEMS.get(id).weight, 0);
    expect(kit).toBeLessThanOrEqual(LOAD.allowance + 1e-9);
    for (const d of PISTOLS) expect(d.weight).toBeLessThanOrEqual(2);
  });
});
