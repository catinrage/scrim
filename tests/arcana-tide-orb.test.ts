/**
 * The Tide Orb (Arcana, batch 2: sim/content/arcana/elements.ts; client/looks/arcana/elements.ts): a grenade that
 * bursts where it lands, soaks whoever it reaches and leaves a pool of water — wet ground as rain makes it, a fire it
 * reaches going out, whoever stands in it soaked again. Soaked (a status): every shock taken is doubled — through a
 * status's `scale` in the damage path —, a fire on its bearer is put out, and it wears off.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { waterStamps } from "../src/client/frost-stamps";
import { ICONS, lookOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { statusLookOf } from "../src/client/looks/status-looks";
import { createPost } from "../src/client/post";
import { groundStampsSystem } from "../src/client/systems/arcana/ground-stamps";
import { waterFxSystem } from "../src/client/systems/arcana/water-fx";
import { wetBodiesSystem, wetOn } from "../src/client/systems/arcana/wet-bodies";
import { areasSystem } from "../src/client/systems/areas";
import type { MeltStamp } from "../src/render/frame";
import { FROST_FADE, frostLeft, stampValue, waterLeft, waterStored, WATER_DEEP } from "../src/render/melt-layout";
import { wetness } from "../src/sim/areas/apply";
import type { AreaEntity } from "../src/sim/areas/area";
import { wetAt } from "../src/sim/areas/ground";
import { BUTTON, type Command } from "../src/sim/command";
import { AREAS, ITEMS, PROJECTILES, STATUSES } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { TASER } from "../src/sim/content/taser";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, damageScale, isHeld, statusOf } from "../src/sim/damage/status";
import type { DamageInfo } from "../src/sim/damage/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { addCloud, areas } from "./world-fixtures";

const ORB = "tide-orb";
const POOL = "tide-pool";
const SOAKED = "soaked";

/** An open yard (x 1–24, y 1–6) south of a 2.2 m wall (row 7), a corridor beyond the wall (y 8–9). */
const YARD_DEF: MapDef = {
  id: "test-tide-yard",
  name: "Tide yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.......................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H########################H",
    "H.......................BH",
    "H........................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

/** A fire the water does not put out (a test's own): what is left of the wet ground under it is the damp. */
const STUBBORN_FIRE = "test-tide-fire";
withTestDefs(AREAS, { ...AREAS.get("fire"), id: STUBBORN_FIRE, smotheredBy: [] });

const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, infiniteAmmo: true, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const poolOf = (sim: Sim): AreaEntity | undefined => areas(sim).find((a) => a.def === POOL);
const soak = (s: Soldier): number => statusOf(s, SOAKED)?.amount ?? 0;

/** A blow of `damage` of `type` on `target` from nobody, where it stands. */
const blow = (target: Soldier, type: string, damage: number): DamageInfo => ({ attackerId: -1, source: "world", damage, angle: 0, x: target.x, y: target.y, z: 1, type, penetration: 0, byId: -1, fromAbove: false });

/** `s` throws `item` along `aim` at a point `dist` m out: the pin held 0.3 s, then let go. The throw's log. */
function throwAt(sim: Sim, s: Soldier, item: string, aim: number, dist: number): Logged[] {
  arm(sim, s, item);
  const c: Partial<Command> = { aimAngle: aim, aimDist: dist };
  const log = runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]]));
  return [...log, ...runTicks(sim, 1, () => new Map([[s.id, cmd(c)]]))];
}

describe("the Tide Orb's numbers", () => {
  test("an Arcana grenade that bursts at its first contact, soaks within 3 m and leaves a pool that wets its ground", () => {
    const item = ITEMS.get(ORB);
    expect(item).toMatchObject({ name: "Tide Orb", category: "grenade", fire: { kind: "throw", projectile: ORB } });
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(PROJECTILES.get(ORB)).toMatchObject({ motion: "bounce", fuse: -1, trigger: "impact", payload: { kind: "burst", status: SOAKED, hold: 10, radius: 3, area: POOL } });
    const pool = AREAS.get(POOL);
    expect(pool).toMatchObject({ radius: 3.4, duration: 20, swell: 0.6, fade: 12, pool: true, wet: 1, apply: { status: SOAKED, dose: 1, every: 0.5, who: "all" } });
    expect(pool.smothers).toEqual([{ area: "fire", rate: 2.5 }, { area: "fire-patch", rate: 5 }]);
    // Water is not ice: its ground keeps its grip.
    expect(pool.grip).toBeUndefined();
    expect(STATUSES.get(SOAKED)).toMatchObject({ stack: "max", maxAmount: 1, hold: 8, decay: 0.25, scale: { shock: 2 }, cleanses: "water" });
    // It hurts nobody by itself, holds nobody and slows nobody.
    expect(STATUSES.get(SOAKED).damage).toBeUndefined();
    expect(STATUSES.get(SOAKED).mods).toBeUndefined();
    expect(STATUSES.get(SOAKED).holds).toBeUndefined();
  });
});

describe("thrown, it bursts where it lands", () => {
  test("whoever stands within 3 m is soaked for 10 s — the thrower's foes, never past a wall — and its pool runs out", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const near = addAt(sim, 12.5, 3.5, { team: 1 });
    const edge = addAt(sim, 11.5, 5.9, { team: 1 });
    const far = addAt(sim, 15.5, 3.5, { team: 1 });
    const walled = addAt(sim, 11.5, 8.5, { team: 1 });
    const friend = addAt(sim, 10.5, 2.5, { team: 0 });
    const thrown = of(throwAt(sim, s, ORB, 0, 8), "throw")[0]!;
    const log = runTicks(sim, ticks(1.2));
    const burst = of(log, "burst")[0]!;
    expect(burst).toMatchObject({ grenadeId: thrown.grenadeId, ownerId: s.id, status: SOAKED, hold: 10, radius: 3, item: ORB, took: 2 });
    expect(Math.hypot(burst.x - (s.x + 8), burst.y - s.y)).toBeLessThan(0.6);
    expect(soak(near)).toBe(1);
    expect(soak(edge)).toBe(1);
    expect(soak(far)).toBe(0);
    expect(soak(walled)).toBe(0);
    // Friendly fire off: a friend is spared, as by a blast.
    expect(soak(friend)).toBe(0);
    expect(statusOf(near, SOAKED)).toMatchObject({ source: ORB, by: s.id });
    // Nobody is hurt, nobody is held.
    for (const b of [near, edge, far, walled, friend]) expect({ hp: b.hp, held: isHeld(b) }).toEqual({ hp: 100, held: false });
    const started = of(log, "area").find((e) => e.def === POOL)!;
    expect(started).toMatchObject({ owner: s.id, item: ORB, radius: 3.4, duration: 20 });
    expect(of(log, "entityEnd").find((e) => e.entityId === thrown.grenadeId)?.reason).toBe("went-off");
  });

  test("with friendly fire on it soaks friends too, and its thrower always", () => {
    const sim = make({ friendlyFire: true });
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const friend = addAt(sim, 5.5, 4.5, { team: 0 });
    throwAt(sim, s, ORB, 0, 1.5);
    runTicks(sim, ticks(0.8));
    expect(soak(friend)).toBe(1);
    expect(soak(s)).toBe(1);
    const alone = make();
    const t = addAt(alone, 3.5, 3.5, { team: 0 });
    throwAt(alone, t, ORB, 0, 1.5);
    runTicks(alone, ticks(0.8));
    expect(soak(t)).toBe(1);
  });
});

describe("the pool it leaves", () => {
  test("its ground is wet as rain makes it: whole while it stands, drying as it drains, dry when it is gone", () => {
    const sim = make();
    expect(wetAt(sim, 10.5, 3.5)).toBe(0);
    const pool = addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    expect(wetAt(sim, 10.5, 3.5)).toBe(1);
    expect(wetAt(sim, 13.5, 3.5)).toBe(1);
    expect(wetAt(sim, 14.2, 3.5)).toBe(0);
    // Never past the wall: the corridor beyond it stays dry.
    expect(wetAt(sim, 10.5, 8.5)).toBe(0);
    runTicks(sim, ticks(13));
    const draining = wetAt(sim, 10.5, 3.5);
    expect(draining).toBeGreaterThan(0.4);
    expect(draining).toBeLessThan(0.6);
    const log = runTicks(sim, ticks(6.2));
    expect(of(log, "areaEnd").find((e) => e.areaId === pool.id)?.reason).toBe("expired");
    expect(wetAt(sim, 10.5, 3.5)).toBe(0);
  });

  test("whoever stands in it is soaked again and again; out of it, it wears off: 8 s, then drying over 4", () => {
    const sim = make();
    addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1, owner: -1 });
    const s = addAt(sim, 11.5, 3.5, { team: 1 });
    const out = addAt(sim, 20.5, 3.5, { team: 1 });
    runTicks(sim, ticks(0.6));
    expect(soak(s)).toBe(1);
    expect(soak(out)).toBe(0);
    // Out of the water: held 8 s, then a quarter a second.
    s.x = 20.5;
    s.y = 5.5;
    runTicks(sim, ticks(7.5));
    expect(soak(s)).toBe(1);
    runTicks(sim, ticks(2.5));
    const drying = soak(s);
    expect(drying).toBeGreaterThan(0.4);
    expect(drying).toBeLessThan(0.6);
    const log = runTicks(sim, ticks(2.2));
    expect(soak(s)).toBe(0);
    expect(of(log, "statusEnd").find((e) => e.targetId === s.id && e.status === SOAKED)?.reason).toBe("faded");
  });

  test("a Molotov's pool it reaches goes out in under half a second, a patch sooner; a fire it does not reach burns on", () => {
    const sim = make();
    addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    const fire = addCloud(sim, { def: "fire", x: 11.5, y: 3.5, age: 1 });
    const patch = addCloud(sim, { def: "fire-patch", x: 9.5, y: 4.5, age: 0.3 });
    const apart = addCloud(sim, { def: "fire", x: 20.5, y: 3.5, age: 1 });
    const log = runTicks(sim, ticks(0.5));
    const ended = of(log, "areaEnd");
    expect(ended.find((e) => e.areaId === fire.id)?.reason).toBe("smothered");
    expect(ended.find((e) => e.areaId === patch.id)?.reason).toBe("smothered");
    expect(ended.find((e) => e.areaId === patch.id)!.at).toBeLessThanOrEqual(ended.find((e) => e.areaId === fire.id)!.at);
    expect(ended.find((e) => e.areaId === apart.id)).toBeUndefined();
    expect(apart.strength).toBe(1);
  });

  test("a fire lit on it is damped by its wet ground, as by rain", () => {
    const sim = make();
    addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    const fire = addCloud(sim, { def: STUBBORN_FIRE, x: 11.5, y: 3.5, age: 1 });
    const dry = addCloud(sim, { def: STUBBORN_FIRE, x: 20.5, y: 3.5, age: 1 });
    expect(wetness(sim, fire)).toBe(1);
    expect(wetness(sim, dry)).toBe(0);
    runTicks(sim, ticks(1));
    // It ages 1 + 1.5 × the wet as fast, and burns at most 40 % strong.
    expect(fire.age).toBeCloseTo(1 + 2.5, 1);
    expect(dry.age).toBeCloseTo(2, 1);
    expect(fire.strength).toBeCloseTo(0.4, 2);
    expect(dry.strength).toBe(1);
  });
});

describe("soaked", () => {
  test("every shock it takes is doubled, whoever deals it; a bullet, a blade and a fire are as they were", () => {
    const sim = make();
    const dry = addAt(sim, 5.5, 3.5, { team: 1 });
    const wet = addAt(sim, 8.5, 3.5, { team: 1 });
    dry.armour = wet.armour = 0;
    applyStatus(sim, wet, SOAKED, 1, { source: "world", by: -1 });
    expect(damageScale(dry, "shock")).toBe(1);
    expect(damageScale(wet, "shock")).toBe(2);
    expect(damageScale(wet, "bullet")).toBe(1);
    expect(applyDamage(sim, dry.id, blow(dry, "shock", 12))).toBe(12);
    expect(applyDamage(sim, wet.id, blow(wet, "shock", 12))).toBe(24);
    for (const type of ["bullet", "melee", "fire", "explosive", "cold"]) {
      const before = { dry: dry.hp, wet: wet.hp };
      applyDamage(sim, dry.id, blow(dry, type, 7));
      applyDamage(sim, wet.id, blow(wet, type, 7));
      expect({ type, lost: before.wet - wet.hp }).toEqual({ type, lost: before.dry - dry.hp });
    }
  });

  test("as it dries the shock falls back: half soaked, half as much again; dry, as it was", () => {
    const sim = make();
    const s = addAt(sim, 8.5, 3.5, { team: 1 });
    s.armour = 0;
    applyStatus(sim, s, SOAKED, 1, { source: "world", by: -1, hold: 0 });
    runTicks(sim, ticks(2));
    expect(soak(s)).toBeCloseTo(0.5, 1);
    expect(damageScale(s, "shock")).toBeCloseTo(1.5, 1);
    expect(applyDamage(sim, s.id, blow(s, "shock", 20))).toBe(Math.round(20 * (1 + soak(s))));
    runTicks(sim, ticks(2.1));
    expect(soak(s)).toBe(0);
    expect(damageScale(s, "shock")).toBe(1);
    expect(applyDamage(sim, s.id, blow(s, "shock", 20))).toBe(20);
  });

  test("a taser's probes put 10 into a soaked body where they put 5 into a dry one, and stun it the same 3 s", () => {
    const shot = (soaked: boolean): { hp: number; hit: number; hold: number } => {
      const sim = make();
      const s = addAt(sim, 5.5, 3.5, { team: 0, aim: 0 });
      const foe = addAt(sim, 9.5, 3.5, { team: 1, aim: Math.PI });
      foe.armour = 0;
      if (soaked) applyStatus(sim, foe, SOAKED, 1, { source: "world", by: -1 });
      arm(sim, s, TASER.id);
      s.drawTimer = 0;
      const aimed = { aimAngle: 0, aimDist: 4 };
      const log = [...runTicks(sim, 1, () => new Map([[s.id, cmd({ ...aimed, buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(0.4), () => new Map([[s.id, cmd(aimed)]]))];
      return { hp: foe.hp, hit: of(log, "hit").find((h) => h.targetId === foe.id)!.damage, hold: of(log, "tase")[0]!.hold };
    };
    expect(shot(false)).toEqual({ hp: 95, hit: 5, hold: 3 });
    expect(shot(true)).toEqual({ hp: 90, hit: 10, hold: 3 });
  });

  test("a dose of it puts out a fire on its bearer: a burning soldier who reaches the water stops burning", () => {
    const sim = make();
    addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    const s = addAt(sim, 11.5, 3.5, { team: 1 });
    const dry = addAt(sim, 20.5, 3.5, { team: 1 });
    for (const b of [s, dry]) applyStatus(sim, b, "burning", 5, { source: "world", by: -1, hold: 6 });
    const log = runTicks(sim, ticks(0.6));
    expect(statusOf(s, "burning")).toBeUndefined();
    expect(of(log, "statusEnd").find((e) => e.targetId === s.id && e.status === "burning")?.reason).toBe("cleansed");
    expect(soak(s)).toBe(1);
    expect(statusOf(dry, "burning")).toBeDefined();
  });

  test("a status with no scale leaves every blow as it was (the same object through the damage path)", () => {
    const sim = make();
    const s = addAt(sim, 8.5, 3.5, { team: 1 });
    s.armour = 0;
    applyStatus(sim, s, "chilled", 1, { source: "world", by: -1 });
    applyStatus(sim, s, "bleeding", 2, { source: "world", by: -1 });
    for (const type of ["shock", "bullet", "fire"]) expect(damageScale(s, type)).toBe(1);
    expect(applyDamage(sim, s.id, blow(s, "shock", 9))).toBe(9);
  });

  test("bots soaked or standing in a pool fight on: nothing throws, and they still move and shoot", () => {
    const sim = new Sim(YARD, { seed: 9, rules: { botsAi: true, infiniteAmmo: true } });
    const a = addAt(sim, 4.5, 3.5, { team: 0, isBot: true });
    const b = addAt(sim, 16.5, 3.5, { team: 1, isBot: true });
    addCloud(sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    addCloud(sim, { def: POOL, x: 15.5, y: 3.5, age: 1 });
    applyStatus(sim, a, SOAKED, 1, { source: "world", by: -1 });
    const log = runTicks(sim, ticks(1));
    expect(soak(b)).toBe(1);
    expect(of(log, "shot").length).toBeGreaterThan(0);
    // The fight runs its course in and round the water: one of them falls and comes back, and nothing breaks.
    const rest = runTicks(sim, ticks(8));
    expect(of(rest, "death").length).toBeGreaterThan(0);
    expect(Number.isFinite(a.x + a.y + b.x + b.y)).toBe(true);
  });
});

// ------------------------------------------------------------------ its looks

function setup() {
  const h = harness({ map: YARD_DEF, players: false, glow: 4000, lit: 4000 });
  const systems = [areasSystem(), groundStampsSystem(), waterFxSystem(), wetBodiesSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.ctx.sim.step(new Map());
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  return { h, build, run };
}

describe("the Tide Orb's looks", () => {
  test("a look of its own: the orb's model and icon, a gush where it lands, water as its sound; its pool and a chip for the soaked", () => {
    const look = lookOf(ORB)!;
    expect(look).toMatchObject({ model: ORB, hold: "grenade", fire: "throw", icon: ORB, sound: { burst: "water", bounce: "solid" } });
    expect(look.elements!.gush).toBeDefined();
    expect(look.grenade!.burst).toBeUndefined();
    expect(areaLookOf(POOL)).toMatchObject({ style: "none", water: { reach: 1 } });
    expect(areaLookOf(POOL).ice).toBeUndefined();
    const soaked = statusLookOf(SOAKED)!;
    expect(soaked).toMatchObject({ label: "Soaked", hud: true, body: { kind: "wet" } });
    expect(ICONS.has(soaked.icon)).toBe(true);
    // The freeze grenade's burst stays the frost's; no other look is water.
    expect(lookOf("freeze-grenade")!.sound.burst).toBe("frost");
    expect(areaLookOf("frost").water).toBeUndefined();
  });

  test("its water is stamped onto the ground: standing at its fullest, shallower as it drains, never past the wall", () => {
    const sim = make();
    const pool = addCloud(sim, { def: POOL, x: 10.5, y: 5.6, age: 2 });
    const stamps: MeltStamp[] = [];
    expect(waterStamps(pool, 1, stamps)).toBe(stamps.length);
    expect(stamps.length).toBeGreaterThan(18);
    for (const st of stamps) {
      expect(st.melt).toBe(WATER_DEEP);
      expect(Math.hypot(st.x - pool.x, st.y - pool.y) + st.r).toBeLessThanOrEqual(3.4 + 1e-9);
      expect(st.y + st.r).toBeLessThan(8);
    }
    // In the map: water is stored below zero (the map keeps the deepest), frost above — one is never the other.
    const at = (x: number, y: number, clock = 0): number => Math.max(...stamps.map((st) => waterLeft(-stampValue(0, st.melt, Math.hypot(x - st.x, y - st.y), st.r), clock)));
    expect(at(10.5, 4.5)).toBe(WATER_DEEP);
    expect(frostLeft(waterStored(0, WATER_DEEP), 0)).toBe(0);
    // Left alone it drains and dries on the frost clock: standing, then wet, then gone.
    expect(at(10.5, 4.5, 1)).toBeCloseTo(1, 9);
    expect(at(10.5, 4.5, 2)).toBe(0);
    // Half drained (6 s into its last 12), it is stamped half as deep.
    pool.age = 14;
    const half: MeltStamp[] = [];
    waterStamps(pool, 1, half);
    expect(half[0]!.melt).toBeCloseTo(WATER_DEEP / 2, 9);
  });

  test("the frame carries its water while it lies, and says so until the ground has dried", () => {
    const { h, build, run } = setup();
    expect(build().melt).toMatchObject({ frostAny: false, water: [] });
    addCloud(h.ctx.sim, { def: POOL, x: 10.5, y: 3.5 });
    run(1);
    const view = build();
    expect(view.melt!.frostAny).toBe(true);
    expect(view.melt!.water!.length).toBeGreaterThan(20);
    expect(view.melt!.frost).toEqual([]);
    h.ctx.sim.dispatch({ type: "debug", op: "areas.clear", args: [POOL] });
    run(FROST_FADE * WATER_DEEP - 0.5);
    expect(build().melt).toMatchObject({ frostAny: true, water: [], frostWipe: false });
    run(1);
    expect(build().melt).toMatchObject({ frostAny: false, frostWipe: true });
  });

  test("where it lands it gushes — a column, a crown of drops, a ring of spray, a mist — and sounds its slap and its drops", () => {
    const { h } = setup();
    const lit0 = h.ctx.lit.count;
    h.emit("burst", { grenadeId: 9999, ownerId: -1, x: 12.5, y: 3.5, z: 0, radius: 3, status: SOAKED, hold: 10, took: 0, item: ORB });
    const L = lookOf(ORB)!.elements!.gush!;
    expect(h.ctx.lit.count - lit0).toBe(9 + L.drops + L.puffs + L.mist);
    // A burst of something else gushes nothing.
    const lit1 = h.ctx.lit.count;
    h.emit("burst", { grenadeId: 9998, ownerId: -1, x: 12.5, y: 3.5, z: 0, radius: 2, status: "frozen", hold: 2, took: 0, item: "freeze-grenade" });
    expect(h.ctx.lit.count).toBe(lit1);
    const world: CueWorld = { localId: -1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    const cues: Cue[] = [];
    cuesFor({ type: "burst", grenadeId: 1, ownerId: -1, x: 12.5, y: 3.5, z: 0, radius: 3, status: SOAKED, hold: 10, took: 0, item: ORB }, world, cues);
    expect(cues.map((c) => [c.name, c.variant, c.weapon])).toEqual([["water", "burst", ORB]]);
    expect(soundProblems("water", { variant: "burst", gain: 1 })).toEqual([]);
    const sources = heard("water", { variant: "burst", gain: 1 });
    // The slap at once, then its drops coming down for a second.
    expect(sources.filter((x) => x.at === 0).length).toBeGreaterThanOrEqual(3);
    expect(sources.length).toBeGreaterThan(30);
    expect(Math.max(...sources.map((x) => x.at))).toBeGreaterThan(0.8);
  });

  test("a fire put out hisses, and steams where the water lies; one that burns out by itself is silent", () => {
    const world: CueWorld = { localId: -1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    const cues: Cue[] = [];
    cuesFor({ type: "areaEnd", areaId: 1, def: "fire", reason: "smothered", x: 5, y: 5 }, world, cues);
    expect(cues.map((c) => [c.name, c.variant])).toEqual([["water", "quench"]]);
    cues.length = 0;
    cuesFor({ type: "areaEnd", areaId: 1, def: "fire", reason: "expired", x: 5, y: 5 }, world, cues);
    cuesFor({ type: "areaEnd", areaId: 2, def: "smoke", reason: "smothered", x: 5, y: 5 }, world, cues);
    expect(cues).toEqual([]);
    expect(soundProblems("water", { variant: "quench", gain: 1 })).toEqual([]);
    // In the world: a Molotov's pool the water reaches boils off steam while it lasts, and a last burst as it goes out.
    const { h, run } = setup();
    addCloud(h.ctx.sim, { def: POOL, x: 10.5, y: 3.5, age: 1 });
    run(0.2);
    const calm = h.ctx.lit.count;
    addCloud(h.ctx.sim, { def: "fire", x: 11.5, y: 3.5, age: 1 });
    run(0.5);
    expect(areas(h.ctx.sim).some((a) => a.def === "fire")).toBe(false);
    expect(h.ctx.lit.count - calm).toBeGreaterThan(12);
  });

  test("the soaked show it: drops off the body, glints on it, a damp patch under it — none on the dry", () => {
    const { h, build, run } = setup();
    const wet = addAt(h.ctx.sim, 8.5, 3.5, { team: 0 });
    const dry = addAt(h.ctx.sim, 14.5, 3.5, { team: 0 });
    run(0.1);
    const lit0 = h.ctx.lit.count;
    expect(build().melt!.water).toEqual([]);
    expect(wetOn(wet)).toBeUndefined();
    applyStatus(h.ctx.sim, wet, SOAKED, 1, { source: "world", by: -1 });
    expect(wetOn(wet)).toMatchObject({ amount: 1, look: { kind: "wet" } });
    expect(wetOn(dry)).toBeUndefined();
    run(0.5);
    // About 22 drops a second off it (some have fallen and gone already).
    expect(h.ctx.lit.count - lit0).toBeGreaterThan(4);
    const view = build();
    expect(view.melt!.water).toHaveLength(1);
    expect(view.melt!.water![0]).toMatchObject({ x: wet.x, y: wet.y, melt: 0.7 });
    expect(view.melt!.frostAny).toBe(true);
    // Half dry, half the print; dead, none.
    statusOf(wet, SOAKED)!.amount = 0.5;
    expect(build().melt!.water![0]!.melt).toBeCloseTo(0.35, 9);
    wet.alive = false;
    expect(build().melt!.water).toEqual([]);
  });
});
