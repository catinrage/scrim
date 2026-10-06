/**
 * The match's rules in the sim (sim/damage/ruled.ts, sim/damage/regen.ts; SimRules): every new rule's default is
 * today's behaviour; friendly fire's share and the damage scale; off-screen damage off — a shot at a target just inside
 * and just outside the attacker's screen, a grenade bursting off it; a mine, a satchel, a building's shell and a burn
 * still hurting —; health that comes back after a while unhurt,
 * at its rate, to its cap, broken by a blow, kept off by a bleed; the map's vehicles; the sandbox's tools; the radar.
 */
import { describe, expect, test } from "bun:test";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { applyDamage } from "../src/sim/damage/damage";
import { REGEN } from "../src/sim/damage/regen";
import { onAttackerScreen, struckDirectly } from "../src/sim/damage/ruled";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import { mapById } from "../src/maps";
import { parseMap } from "../src/sim/map-parser";
import { playerScreen } from "../src/sim/perception/screen";
import { playerView } from "../src/sim/perception/player";
import { blast } from "../src/sim/projectiles/blast";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES, type SimRules } from "../src/sim/state";
import { toolsOn } from "../src/sim/teams/modes";
import { BUTTON } from "../src/sim/command";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, runTicks, setRules } from "./sim-fixtures";

/** 80 × 9, open, walled round: room for a target well off a soldier's screen (19.3 m to its side). */
const LONG = parseMap({
  id: "test-long",
  name: "Long",
  map: ["H".repeat(80), ...Array.from({ length: 7 }, (_, y) => `H${y === 1 ? "A" : "."}${".".repeat(76)}${y === 5 ? "B" : "."}H`), "H".repeat(80)],
});

const sim = (rules: Partial<SimRules> = {}): Sim => new Sim(LONG, { seed: 5, rules: { botsAi: false, godMode: false, ...rules } });

describe("every new rule's default is today's game", () => {
  test("full friendly fire, off-screen damage on, no scale, no regeneration, vehicles, tools, the radar and the tags", () => {
    const { friendlyFireScale, offscreenDamage, damageScale, centreHitScale, regen, vehicles, tools, radar, nameTags } = DEFAULT_RULES;
    expect({ friendlyFireScale, offscreenDamage, damageScale, centreHitScale, regen, vehicles, tools, radar, nameTags }).toEqual({
      friendlyFireScale: 1,
      offscreenDamage: true,
      damageScale: 1,
      centreHitScale: 1,
      regen: false,
      vehicles: true,
      tools: true,
      radar: true,
      nameTags: true,
    });
  });

  test("a blow lands as it did: its points, at any distance", () => {
    const s = sim();
    const a = addAt(s, 2.5, 2.5);
    const far = addAt(s, 70.5, 6.5, { team: 1 });
    expect(applyDamage(s, far.id, blow({ attackerId: a.id, damage: 23 }))).toBe(23);
    expect(far.hp).toBe(77);
  });
});

describe("friendly fire's share and the damage scale", () => {
  test("a friend's blow lands at its share, an enemy's whole; the scale over both", () => {
    const s = sim({ friendlyFire: true, friendlyFireScale: 0.5 });
    const a = addAt(s, 2.5, 2.5);
    const friend = addAt(s, 4.5, 2.5);
    const foe = addAt(s, 6.5, 2.5, { team: 1 });
    expect(applyDamage(s, friend.id, blow({ attackerId: a.id, damage: 30 }))).toBe(15);
    expect(applyDamage(s, foe.id, blow({ attackerId: a.id, damage: 30 }))).toBe(30);
    // Its own blow is not a friend's.
    expect(applyDamage(s, a.id, blow({ attackerId: a.id, damage: 30 }))).toBe(30);
    setRules(s, { damageScale: 2 });
    expect(applyDamage(s, foe.id, blow({ attackerId: a.id, damage: 10 }))).toBe(20);
    expect(applyDamage(s, friend.id, blow({ attackerId: a.id, damage: 10 }))).toBe(10);
  });

  test("a round through the centre scales by the headshot's rule, the edge does not", () => {
    const s = sim({ centreHitScale: 2 });
    const a = addAt(s, 2.5, 2.5);
    const foe = addAt(s, 6.5, 2.5, { team: 1 });
    // ×1.25 for the centre, then ×2: 20 → 25 → 50; a graze ×0.75: 15.
    expect(applyDamage(s, foe.id, blow({ attackerId: a.id, damage: 20, offset: 0 }))).toBe(50);
    expect(applyDamage(s, foe.id, blow({ attackerId: a.id, damage: 20, offset: 0.9 }))).toBe(15);
  });
});

describe("off-screen damage off: nothing hurts what is outside its attacker's screen", () => {
  test("the screen is the interest's box: just inside it a blow lands, just outside it does nothing", () => {
    const s = sim({ offscreenDamage: false });
    const a = addAt(s, 2.5, 4.5);
    const box = playerScreen(s, a);
    const inside = addAt(s, box.x + box.halfWidth - 0.05, 4.5, { team: 1 });
    const outside = addAt(s, box.x + box.halfWidth + 0.05, 4.5, { team: 1 });
    expect(onAttackerScreen(s, a.id, inside.id, inside.x, inside.y)).toBe(true);
    expect(applyDamage(s, inside.id, blow({ attackerId: a.id, damage: 10 }))).toBe(10);
    expect(applyDamage(s, outside.id, blow({ attackerId: a.id, damage: 10 }))).toBe(0);
    expect(outside.hp).toBe(100);
    // The world's blow, and one's own, are never off a screen.
    expect(applyDamage(s, outside.id, blow({ attackerId: -1, damage: 10 }))).toBe(10);
  });

  test("a rifle's round at a target just inside the screen hurts it; at one just outside, it does not", () => {
    const shoot = (dx: number, offscreenDamage: boolean): number => {
      const s = sim({ offscreenDamage, infiniteAmmo: true });
      const a = addAt(s, 2.5, 4.5);
      arm(s, a, "carbine");
      const half = playerScreen(s, a).halfWidth;
      const t = addAt(s, a.x + half + dx, 4.5, { team: 1 });
      // Three seconds of fire, crouched: a few of the rounds find a body 19 m off (the seed's).
      const log = runTicks(s, 64 * 3, () => new Map([[a.id, cmd({ aimAngle: 0, aimDist: 8, buttons: BUTTON.Fire | BUTTON.Crouch })]]));
      return of(log, "hit").filter((h) => h.targetId === t.id).length;
    };
    expect(shoot(-0.5, false)).toBeGreaterThan(0);
    expect(shoot(0.5, false)).toBe(0);
    // With the rule on (the default), the same round hurts the target off the screen.
    expect(shoot(0.5, true)).toBeGreaterThan(0);
  });

  test("a grenade bursting at a target off its thrower's screen does nothing; on its screen, it hurts", () => {
    expect(burst("he", 50)).toBe(0);
    expect(burst("he", 10)).toBeGreaterThan(0);
  });

  test("what was set down earlier still hurts off its owner's screen: a mine, a satchel set off later, a building's mortar", () => {
    expect(burst("ap-mine", 50)).toBeGreaterThan(0);
    expect(burst("satchel", 50)).toBeGreaterThan(0);
    expect(burst("spotter-tube", 50)).toBeGreaterThan(0);
    expect([struckDirectly(blow({ source: "carbine" })), struckDirectly(blow({ source: "he" })), struckDirectly(blow({ source: "ap-mine" })), struckDirectly(blow({ source: "knife", pulse: true }))]).toEqual([true, true, false, false]);
  });

  test("a burn its attacker set still ticks off that attacker's screen", () => {
    const s = sim({ offscreenDamage: false });
    const a = addAt(s, 2.5, 4.5);
    const far = addAt(s, 60.5, 4.5, { team: 1 });
    applyStatus(s, far, "burning", 1, { source: "molotov", by: a.id });
    runTicks(s, 64);
    expect(far.hp).toBeLessThan(100);
  });
});

/** A blast of item `item`'s set off at (x, 4.5) by a soldier at (2.5, 4.5), off-screen damage off: what the body beside it lost. */
function burst(item: string, x: number): number {
  const s = sim({ offscreenDamage: false });
  const owner = addAt(s, 2.5, 4.5);
  const there = addAt(s, x + 1, 4.5, { team: 1 });
  blast(s, { id: 999, owner: owner.id, team: owner.team, item, x, y: 4.5, z: 0 }, HE_BLAST);
  return 100 - there.hp;
}

/** Run `seconds` of the sim; the heal events it made. */
const heals = (s: Sim, seconds: number) => of(runTicks(s, Math.round(seconds * 64)), "heal");

describe("health that comes back (regen)", () => {
  const hurt = (rules: Partial<SimRules>) => {
    const s = sim({ regen: true, regenDelay: 5, regenRate: 10, regenCap: 1, ...rules });
    const a = addAt(s, 2.5, 4.5);
    applyDamage(s, a.id, blow({ attackerId: -1, damage: 60 }));
    return { s, a };
  };

  test("nothing before the delay; then its rate, through the heal path, to full", () => {
    const { s, a } = hurt({});
    expect(heals(s, 4.9)).toEqual([]);
    expect(a.hp).toBe(40);
    const back = heals(s, 2.1);
    expect(back.every((h) => h.source === REGEN.source && h.targetId === a.id)).toBe(true);
    // 2 s past the delay, at 10 a second (whole points each quarter second): about 20 back.
    expect(a.hp).toBeGreaterThanOrEqual(55);
    expect(a.hp).toBeLessThanOrEqual(62);
    expect(statusOf(a, REGEN.status)).toBeDefined();
    heals(s, 10);
    expect(a.hp).toBe(100);
    expect(statusOf(a, REGEN.status)).toBeUndefined();
  });

  test("to its cap and no further", () => {
    const { s, a } = hurt({ regenCap: 0.5 });
    heals(s, 20);
    expect(a.hp).toBe(50);
  });

  test("a blow stops it at once and the wait begins again", () => {
    const { s, a } = hurt({});
    heals(s, 6);
    const before = a.hp;
    expect(before).toBeGreaterThan(40);
    applyDamage(s, a.id, blow({ attackerId: -1, damage: 5 }));
    const log = runTicks(s, 2);
    expect(of(log, "statusEnd").filter((e) => e.status === REGEN.status).map((e) => e.reason)).toEqual(["hurt"]);
    expect(heals(s, 4.5)).toEqual([]);
    expect(a.hp).toBe(before - 5);
  });

  test("a bleed counts as damage: nothing comes back while it lasts", () => {
    const { s, a } = hurt({ regenDelay: 1 });
    applyStatus(s, a, "bleeding", 1, { source: "knife", by: -1 });
    const log = runTicks(s, 64 * 8);
    expect(of(log, "heal").filter((h) => h.source === REGEN.source)).toEqual([]);
    expect(a.hp).toBeLessThan(40);
  });

  test("off by default: a hurt soldier stays hurt", () => {
    const s = sim();
    const a = addAt(s, 2.5, 4.5);
    applyDamage(s, a.id, blow({ attackerId: -1, damage: 60 }));
    expect(heals(s, 12)).toEqual([]);
    expect(a.hp).toBe(40);
  });
});

describe("the world's rules", () => {
  test("no vehicles: the map's are not there, and none is spawned", () => {
    const valley = parseMap(mapById("dust-valley"));
    const kinds = (s: Sim): number => s.state.entities.filter((e) => e.kind === "vehicle").length;
    const withThem = new Sim(valley, { seed: 1 });
    const without = new Sim(valley, { seed: 1, rules: { vehicles: false } });
    expect(kinds(withThem)).toBeGreaterThan(0);
    expect(kinds(without)).toBe(0);
    expect(without.dispatch({ type: "spawnVehicle", def: "pickup", x: 20, y: 20, angle: 0 })).toBe(-1);
  });

  test("the sandbox's tools: where the mode has them and the rules leave them on", () => {
    const tools = (mode: string, on: boolean): boolean => toolsOn({ mode: { id: mode, state: {} }, rules: { ...DEFAULT_RULES, tools: on } });
    expect([tools("sandbox", true), tools("sandbox", false), tools("strike", true), tools("strike-practice", true)]).toEqual([true, false, false, true]);
  });

  test("no radar: what a team sees beyond its player's eyes is not the player's to know", () => {
    const s = sim();
    const a = addAt(s, 2.5, 4.5);
    expect(playerView(s, a.id).shares).toBe(true);
    setRules(s, { radar: false });
    expect(playerView(s, a.id).shares).toBe(false);
  });
});
