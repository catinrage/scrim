/**
 * The Stormcaller Staff (Arcana, batch 2: sim/content/arcana/elements.ts; client/looks/arcana/elements.ts): a heavy
 * weapon whose Fire is a bolt of lightning — a beam of one tick a press — that strikes the first body in its line and
 * arcs on to up to three more: chain targeting (sim/damage/chain.ts, a beam's `chain`): the nearest body not yet
 * struck within 4 m, a clear line between them, further across wet ground, each arc weaker, each a brief stun.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { lightningPath, MAX_POINTS, strokeOf, type PathPoint } from "../src/client/lightning-path";
import { ICONS, lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { createPost } from "../src/client/post";
import { lightningSystem } from "../src/client/systems/arcana/lightning";
import { BUTTON } from "../src/sim/command";
import { AMMO, CATEGORIES, ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { arcReach } from "../src/sim/damage/chain";
import { applyStatus, isHeld, statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { shieldOf } from "../src/sim/melee/shield-plate";
import type { BeamAction, ChainDef } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, dummies } from "./world-fixtures";

const STAFF = "stormcaller-staff";
const POOL = "tide-pool";
const E = 0;

/**
 * A yard (x 1–30, y 1–9): open sand, a 2.2 m wall standing in it (x 12, y 4–6), a low block (x 20, y 2) and a
 * training dummy (x 26, y 8).
 */
const YARD_DEF: MapDef = {
  id: "test-storm-yard",
  name: "Storm yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.............................H",
    "H...................n..........H",
    "H..............................H",
    "H...........#..................H",
    "H...........#..................H",
    "H...........#..................H",
    "H..............................H",
    "H.........................D....H",
    "H.............................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const action = (): BeamAction => ITEMS.get(STAFF).fire as BeamAction;
const chainDef = (): ChainDef => action().chain!;

/** A caster at (x, y) facing east with the staff drawn, its charges full. */
function caster(sim: Sim, x: number, y: number): Soldier {
  const s = addAt(sim, x, y, { team: 0, aim: E });
  arm(sim, s, STAFF);
  s.drawTimer = 0;
  return s;
}

/** A foe standing at (x, y), unarmoured (a current goes round kevlar anyway), facing west. */
function foe(sim: Sim, x: number, y: number, team: 0 | 1 = 1): Soldier {
  const f = addAt(sim, x, y, { team, aim: Math.PI });
  f.armour = 0;
  return f;
}

/** One bolt from `s` along `aim` (a press, then let go), and `after` s on. */
function bolt(sim: Sim, s: Soldier, aim = E, after = 0.05, dist = 6): Logged[] {
  const c = { aimAngle: aim, aimDist: dist };
  return [...runTicks(sim, 1, () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(after), () => new Map([[s.id, cmd(c)]]))];
}

const lost = (f: Soldier): number => 100 - f.hp;

describe("the Stormcaller Staff's numbers", () => {
  test("a heavy Arcana weapon: a bolt a press — 60 of shock within 28 m and a brief stun — that chains three times within 4 m", () => {
    const item = ITEMS.get(STAFF);
    expect(item).toMatchObject({ name: "Stormcaller Staff", category: "heavy", droppable: true });
    expect(CATEGORIES.get(item.category).key).toBe("5");
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot?.role).toBe("fight");
    expect(action()).toMatchObject({ kind: "beam", trigger: { press: "press", rpm: 45 }, range: 28, damage: 60, damageType: "shock", stun: 0.75, report: 45 });
    expect(action().pulse).toBe(TICK_DT);
    expect(chainDef()).toEqual({ jumps: 3, range: 4, wet: 1.75, keep: 0.6, stun: 0.75 });
    expect(item.ammo).toMatchObject({ magazine: 3, reserve: 0, reload: { kind: "none" }, regen: 0.4 });
    expect(AMMO.get(item.ammo!.types[0]!)).toMatchObject({ name: "Storm charge" });
    // The laser's beam has none of it: it is as it was.
    const laser = ITEMS.get("laser-rifle").fire as BeamAction;
    expect([laser.chain, laser.stun, laser.report]).toEqual([undefined, undefined, undefined]);
  });
});

describe("the bolt", () => {
  test("it strikes the first body in its line: 60 of shock — kevlar or not —, a 0.75 s stun, one charge spent, a beam of one tick", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const f = addAt(sim, 9.5, 8.5, { team: 1, aim: Math.PI });
    f.armour = 100;
    const armour = f.armour;
    const log = bolt(sim, s);
    const beams = of(log, "beam");
    expect(beams).toHaveLength(1);
    expect(beams[0]).toMatchObject({ soldierId: s.id, item: STAFF, end: "body", targetId: f.id, pulse: true, hop: 0 });
    expect(of(log, "hit").find((h) => h.targetId === f.id)).toMatchObject({ damage: 60, damageType: "shock", source: STAFF, attackerId: s.id });
    expect({ hp: f.hp, armour: f.armour }).toEqual({ hp: 40, armour });
    expect(isHeld(f)).toBe(true);
    expect(statusOf(f, "stunned")).toMatchObject({ source: STAFF, by: s.id });
    expect(held(s)!.mag).toBe(2);
    // Nobody near it: no arc.
    expect(of(log, "arc")).toEqual([]);
    // The stun is brief: 0.75 s, then numb — the next bolt hurts it and does not hold it.
    runTicks(sim, ticks(0.8));
    expect(isHeld(f)).toBe(false);
    expect(statusOf(f, "numb")).toBeDefined();
  });

  test("it stops on a wall and on the floor, and strikes nothing past its 28 m", () => {
    const sim = make();
    const s = caster(sim, 3.5, 5.5);
    const behind = foe(sim, 15.5, 5.5);
    const log = bolt(sim, s);
    expect(of(log, "beam")[0]).toMatchObject({ end: "wall", targetId: -1, pulse: false });
    expect(of(log, "beam")[0]!.x1).toBeCloseTo(12, 1);
    expect(lost(behind)).toBe(0);
    expect(of(log, "arc")).toEqual([]);
    const far = make();
    const t = caster(far, 1.5, 3.5);
    const out = foe(far, 30.4, 3.5);
    const fired = bolt(far, t);
    expect(of(fired, "beam")[0]).toMatchObject({ targetId: -1 });
    expect(lost(out)).toBe(0);
  });

  test("three charges, 1.33 s between bolts; one gathers every 2.5 s it rests", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const press = (i: number) => new Map([[s.id, cmd({ aimAngle: E, aimDist: 6, buttons: i % 2 === 0 ? BUTTON.Fire : 0 })]]);
    const log = runTicks(sim, ticks(1.2), press);
    expect(of(log, "beam")).toHaveLength(1);
    const more = runTicks(sim, ticks(2.2), press);
    expect(of(more, "beam")).toHaveLength(2);
    expect(held(s)!.mag).toBe(0);
    // Dry: a pull clicks; rested 2.5 s, one charge is back.
    const dry = runTicks(sim, ticks(1.4), press);
    expect(of(dry, "beam")).toEqual([]);
    runTicks(sim, ticks(2.6));
    expect(held(s)!.mag).toBe(1);
    expect(of(bolt(sim, s), "beam")).toHaveLength(1);
  });
});

describe("chain targeting", () => {
  test("it arcs to three more, each from the last struck to the nearest not yet struck: 60, 36, 22, 13 — and no further", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const row = [8.5, 11.5, 14.5, 17.5, 20.5].map((x) => foe(sim, x, 8.5));
    const log = bolt(sim, s);
    const arcs = of(log, "arc");
    expect(arcs.map((a) => [a.fromId, a.targetId, a.jump, a.damage])).toEqual([
      [row[0]!.id, row[1]!.id, 1, 36],
      [row[1]!.id, row[2]!.id, 2, 22],
      [row[2]!.id, row[3]!.id, 3, 13],
    ]);
    expect(row.map(lost)).toEqual([60, 36, 22, 13, 0]);
    // Every arc is the staff's and its wielder's: the hits say so (the kill feed's icon).
    for (const f of row.slice(0, 4)) expect(of(log, "hit").find((h) => h.targetId === f.id)).toMatchObject({ source: STAFF, attackerId: s.id, damageType: "shock" });
    // Each arc goes in at the near side of the body, at its chest, from the last one's.
    expect(arcs[0]!.x0).toBe(row[0]!.x);
    expect(arcs[0]!.x1).toBeCloseTo(row[1]!.x - row[1]!.radius, 9);
    expect(arcs[0]!.z1).toBeGreaterThan(0.9);
    expect(arcs.every((a) => a.wet === 0 && !a.blocked && a.targetKind === "soldier" && a.item === STAFF && a.soldierId === s.id)).toBe(true);
  });

  test("the nearest first, never back to one it has struck, never its wielder", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const first = foe(sim, 6.5, 8.5);
    // Two near the first: one 2 m north of it, one 3 m east. The wielder stands 3 m west of it — nearer than either.
    const north = foe(sim, 6.5, 6.5);
    const east = foe(sim, 9.5, 8.5);
    const log = bolt(sim, s);
    const arcs = of(log, "arc");
    expect(arcs.map((a) => [a.fromId, a.targetId])).toEqual([
      [first.id, north.id],
      [north.id, east.id],
    ]);
    expect(s.hp).toBe(100);
    expect([first, north, east].map(lost)).toEqual([60, 36, 22]);
  });

  test("its range: 4 m from edge to edge, no more", () => {
    const reach = (gap: number): number => {
      const sim = make();
      const s = caster(sim, 3.5, 8.5);
      const first = foe(sim, 8.5, 8.5);
      const next = foe(sim, 8.5 + first.radius * 2 + gap, 8.5);
      bolt(sim, s);
      return lost(next);
    };
    expect(reach(3.9)).toBe(36);
    expect(reach(4.1)).toBe(0);
  });

  test("each arc needs line of sight: a wall between two bodies stops it, low cover does not", () => {
    const sim = make();
    const s = caster(sim, 3.5, 3.5);
    // The first stands north-west of the wall (x 12, y 4–6); the second right behind the wall from it, 2.2 m off.
    const first = foe(sim, 11.3, 4.5);
    const walled = foe(sim, 13.5, 4.5);
    const log = bolt(sim, s, Math.atan2(4.5 - 3.5, 11.3 - 3.5), 0.05, 7.8);
    expect(lost(first)).toBe(60);
    expect(lost(walled)).toBe(0);
    expect(of(log, "arc")).toEqual([]);
    // Over the low block (x 20, y 2): two bodies either side of it, 2 m apart.
    const low = make();
    const t = caster(low, 12.5, 2.5);
    const near = foe(low, 19.5, 2.5);
    const over = foe(low, 21.6, 2.5);
    const arcs = of(bolt(low, t, E, 0.05, 7), "arc");
    expect(lost(near)).toBe(60);
    expect(arcs.map((a) => a.targetId)).toEqual([over.id]);
    expect(lost(over)).toBe(36);
  });

  test("friends are spared unless friendly fire is on; a dummy is struck as a body is", () => {
    const run = (ff: boolean): number[] => {
      const sim = make({ friendlyFire: ff });
      const s = caster(sim, 3.5, 8.5);
      const first = foe(sim, 8.5, 8.5);
      const friend = foe(sim, 10.5, 8.5, 0);
      const beyond = foe(sim, 12.5, 8.5);
      bolt(sim, s);
      return [first, friend, beyond].map(lost);
    };
    expect(run(false)).toEqual([60, 0, 36]);
    expect(run(true)).toEqual([60, 36, 22]);
    // The yard's dummy (x 26.5, y 8.5), a foe 2 m west of it: the bolt strikes the foe and arcs to the dummy.
    const sim = make();
    const s = caster(sim, 18.5, 8.5);
    const f = foe(sim, 24.3, 8.5);
    const log = bolt(sim, s);
    const d = dummies(sim)[0]!;
    expect(lost(f)).toBe(60);
    expect(of(log, "arc").map((a) => [a.targetId, a.targetKind, a.damage, a.hold])).toEqual([[d.id, "dummy", 36, 0]]);
  });

  test("its arcs stun briefly; a body that resists the stun still takes the current", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const first = foe(sim, 8.5, 8.5);
    const second = foe(sim, 10.5, 8.5);
    const numb = foe(sim, 12.5, 8.5);
    applyStatus(sim, numb, "numb", 1, { source: "world", by: -1 });
    const log = bolt(sim, s);
    expect(of(log, "arc").map((a) => [a.targetId, a.hold])).toEqual([
      [second.id, 0.75],
      [numb.id, 0],
    ]);
    expect([first, second, numb].map(isHeld)).toEqual([true, true, false]);
    expect(lost(numb)).toBe(22);
    // Held on their knees for 0.75 s, then up again.
    runTicks(sim, ticks(0.65));
    expect(isHeld(second)).toBe(true);
    runTicks(sim, ticks(0.15));
    expect(isHeld(second)).toBe(false);
  });

  test("a raised riot shield facing an arc takes it: nothing reaches its bearer, and the chain ends on the plate", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const first = foe(sim, 8.5, 8.5);
    // The bearer, 2 m east of the first and facing it (west), his plate in front; a third 2 m beyond him.
    const bearer = foe(sim, 10.5, 8.5);
    arm(sim, bearer, "p2000");
    sim.give(bearer.id, "riot-shield");
    bearer.drawTimer = 0;
    shieldOf(bearer)!.mode = 0;
    const beyond = foe(sim, 12.5, 8.5);
    const c = { aimAngle: E, aimDist: 6 };
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })], [bearer.id, cmd({ aimAngle: Math.PI })]]));
    expect(lost(first)).toBe(60);
    expect(of(log, "arc").map((a) => [a.targetId, a.blocked, a.damage, a.hold])).toEqual([[bearer.id, true, 0, 0]]);
    expect([lost(bearer), isHeld(bearer), lost(beyond)]).toEqual([0, false, 0]);
  });

  test("the same bolt twice is the same chain (no dice)", () => {
    const play = (): string => {
      const sim = make({}, 11);
      const s = caster(sim, 3.5, 8.5);
      for (const [x, y] of [[8.5, 8.5], [10.2, 7.1], [10.4, 9.8], [12.5, 8.2], [13.1, 6.4]] as const) foe(sim, x, y);
      return JSON.stringify(of(bolt(sim, s), "arc").map((a) => [a.targetId, a.damage]));
    };
    expect(play()).toBe(play());
    expect(JSON.parse(play())).toHaveLength(3);
  });
});

describe("the elements together", () => {
  test("wet ground carries an arc further: 7 m across a pool of water, where 4 m is all it jumps dry", () => {
    const reach = (pool: boolean, gap: number): number => {
      const sim = make();
      const s = caster(sim, 3.5, 8.5);
      const first = foe(sim, 15.5, 8.5);
      const next = foe(sim, 15.5 + first.radius * 2 + gap, 8.5);
      if (pool) addCloud(sim, { def: POOL, x: 18.5, y: 8.5, age: 1, owner: -1 });
      const log = bolt(sim, s, E, 0.05, 12);
      const arc = of(log, "arc")[0];
      if (arc) expect(arc.wet).toBe(pool ? 1 : 0);
      void next;
      return of(log, "hit").filter((h) => h.targetId !== first.id).length;
    };
    expect(reach(false, 5.5)).toBe(0);
    expect(reach(true, 5.5)).toBe(1);
    // Rain does the same in the open (the weather's wet ground).
    const rain = make({ wet: 1 });
    const s = caster(rain, 3.5, 8.5);
    const first = foe(rain, 15.5, 8.5);
    const next = foe(rain, 21.6, 8.5);
    bolt(rain, s, E, 0.05, 12);
    expect([lost(first), lost(next)]).toEqual([60, 36]);
  });

  test("the water has to lie all the way: one body in the pool and one well out of it, the arc reaches no further than dry", () => {
    const sim = make();
    const c = chainDef();
    addCloud(sim, { def: POOL, x: 10.5, y: 8.5, age: 1 });
    // Both in the pool; one in and one out; both out.
    expect(arcReach(sim, c, 8.5, 8.5, 12.5, 8.5)).toEqual({ reach: 7, wet: 1 });
    expect(arcReach(sim, c, 12.5, 8.5, 18.5, 8.5)).toEqual({ reach: 4, wet: 0 });
    expect(arcReach(sim, c, 18.5, 8.5, 22.5, 8.5)).toEqual({ reach: 4, wet: 0 });
    // A pool half drained (6 s into its last 12): half the bonus.
    const half = make();
    addCloud(half, { def: POOL, x: 10.5, y: 8.5, age: 14 });
    const r = arcReach(half, c, 9.5, 8.5, 11.5, 8.5);
    expect(r.wet).toBeCloseTo(0.5, 9);
    expect(r.reach).toBeCloseTo(4 * 1.375, 9);
  });

  test("a soaked body takes double: the bolt kills it outright, and an arc into one bites twice as deep", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const first = foe(sim, 8.5, 8.5);
    const second = foe(sim, 10.5, 8.5);
    const third = foe(sim, 12.5, 8.5);
    applyStatus(sim, first, "soaked", 1, { source: "world", by: -1 });
    applyStatus(sim, third, "soaked", 1, { source: "world", by: -1 });
    const log = bolt(sim, s);
    expect(first.alive).toBe(false);
    expect(of(log, "death").find((d) => d.victimId === first.id)).toMatchObject({ killerId: s.id, source: STAFF });
    // The chain goes on from the fallen: 36 into the dry one, 22 × 2 into the soaked one.
    expect([lost(second), lost(third)]).toEqual([36, 44]);
    expect(of(log, "arc").map((a) => a.damage)).toEqual([36, 44]);
  });

  test("a Tide Orb's pool and a bolt: everyone standing in the water is struck from one end of it to the other", () => {
    const sim = make();
    const s = caster(sim, 3.5, 8.5);
    const pool = addCloud(sim, { def: POOL, x: 17.5, y: 8.5, age: 1, owner: s.id, team: 0 });
    const inPool = [14.6, 17.5, 20.4].map((x) => foe(sim, x, 8.5));
    // Standing in it they are soaked within half a second (the pool is the wielder's: its foes').
    runTicks(sim, ticks(0.6));
    for (const f of inPool) expect(statusOf(f, "soaked")?.amount).toBe(1);
    expect(pool.dead).toBeFalsy();
    const log = bolt(sim, s, E, 0.05, 11);
    // 2.9 m apart, further than nothing dry would stop — and each takes double: 120, 72, 44.
    expect(inPool.map((f) => f.alive)).toEqual([false, true, true]);
    expect(of(log, "arc").map((a) => [a.targetId, a.damage, a.wet])).toEqual([
      [inPool[1]!.id, 72, 1],
      [inPool[2]!.id, 44, 1],
    ]);
  });
});

describe("bots and the storm", () => {
  test("they hear every bolt 45 m off, through walls as they hear a blast — and one stunned by an arc gets up and fights on", () => {
    const sim = new Sim(YARD, { seed: 3, rules: { botsAi: true, botsFire: false } });
    const s = caster(sim, 3.5, 8.5);
    const bot = addAt(sim, 26.5, 2.5, { team: 1, isBot: true, aim: 0 });
    // It faces away, behind nothing: it has not seen the caster.
    runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: Math.PI / 2 })]]));
    const before = bot.bot!.memory.heard?.at ?? -1;
    bolt(sim, s, Math.PI / 2, 0.05);
    expect(bot.bot!.memory.heard?.at ?? -1).toBeGreaterThan(before);
    // Stunned, then up again: nothing throws while it is held, and it moves afterwards.
    applyStatus(sim, bot, "stunned", 1, { source: STAFF, by: s.id, hold: 0.75 });
    runTicks(sim, ticks(0.5));
    expect(isHeld(bot)).toBe(true);
    runTicks(sim, ticks(3));
    expect(isHeld(bot)).toBe(false);
    expect(Number.isFinite(bot.x + bot.y)).toBe(true);
  });
});

// ------------------------------------------------------------------ its looks

const BEAM = { soldierId: -1, item: STAFF, x0: 5, y0: 5, z0: 1.2, x1: 14, y1: 5.5, z1: 1.1, hop: 0, end: "body", targetId: 7, nx: 0, ny: 0, nz: 0, surface: "flesh", pulse: true, burning: false } as const;
const ARC = { soldierId: -1, item: STAFF, fromId: 7, targetId: 8, targetKind: "soldier", x0: 14, y0: 5.5, z0: 1.1, x1: 16.5, y1: 7, z1: 1.1, jump: 1, damage: 36, hold: 0.75, wet: 0, blocked: false } as const;

function setup() {
  const h = harness({ map: YARD_DEF, players: false, glow: 4000, lit: 4000 });
  const systems = [lightningSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 120) for (const s of systems) s.update?.(h.ctx, h.frame(1 / 120));
  };
  return { h, build, run };
}

describe("the Stormcaller Staff's looks", () => {
  test("a look of its own: the staff's model and icon, held as a rifle; its bolt is lightning, not a beam's steady line", () => {
    const look = lookOf(STAFF)!;
    expect(look).toMatchObject({ model: STAFF, hold: "rifle", fire: "beam", icon: STAFF, reload: "none" });
    expect(look.elements!.lightning).toMatchObject({ strokes: 3, time: 0.34, reach: 13 });
    expect(look.beam).toBeUndefined();
    expect(look.sound.beam).toBeUndefined();
    expect(ICONS.has(STAFF)).toBe(true);
    const model = MODELS.get(STAFF);
    expect(model.parts.length).toBeLessThanOrEqual(32);
    // The bolt leaves its head, well past the hands.
    expect(model.anchors!.muzzle).toBeGreaterThan(0.7);
    expect(lookOf("laser-rifle")!.elements).toBeUndefined();
  });

  test("the channel: jagged from where it leaves to where it lands, forking, and the same for the same seed", () => {
    const L = lookOf(STAFF)!.elements!.lightning!;
    const a: PathPoint[] = [];
    const b: PathPoint[] = [];
    const n = lightningPath(a, 5, 5, 1.2, 17, 6, 1.1, L, 1234);
    expect(lightningPath(b, 5, 5, 1.2, 17, 6, 1.1, L, 1234)).toBe(n);
    expect(JSON.stringify(a.slice(0, n))).toBe(JSON.stringify(b.slice(0, n)));
    // About a piece every 0.4 m of its 12 m: its channel's points in order, each from the one before.
    const pieces = Math.ceil(Math.hypot(12, 1) / L.piece);
    expect(n).toBeGreaterThan(pieces + 1);
    expect(n).toBeLessThanOrEqual(MAX_POINTS);
    expect([a[0]!.x, a[0]!.y, a[0]!.z]).toEqual([5, 5, 1.2]);
    expect(a[pieces]!.x).toBeCloseTo(17, 9);
    expect(a[pieces]!.y).toBeCloseTo(6, 9);
    for (let i = 1; i <= pieces; i++) expect({ i, from: a[i]!.from, width: a[i]!.width }).toEqual({ i, from: i - 1, width: 1 });
    // It strays off the straight line (a jagged channel, not a ruler's), by no more than a metre and a half.
    const off = (p: PathPoint): number => Math.abs((p.x - 5) * 1 - (p.y - 5) * 12) / Math.hypot(12, 1);
    const strays = a.slice(0, pieces + 1).map(off);
    expect(Math.max(...strays)).toBeGreaterThan(0.12);
    expect(Math.max(...strays)).toBeLessThan(1.5);
    // Its forks: thinner, each rooted on the channel or on its own fork, thinning to its tip.
    const forks = a.slice(pieces + 1, n);
    expect(forks.length).toBeGreaterThanOrEqual(4);
    for (const p of forks) expect(p.width).toBeLessThan(0.7);
    expect(forks.some((p) => p.from <= pieces)).toBe(true);
    for (const p of a.slice(0, n)) expect([p.x, p.y, p.z].every(Number.isFinite) && p.z > 0).toBe(true);
    // Another seed, another path; a short arc has no room for a fork.
    lightningPath(b, 5, 5, 1.2, 17, 6, 1.1, L, 99);
    expect(b[3]!.y).not.toBe(a[3]!.y);
    const short = lightningPath(b, 5, 5, 1.1, 6.2, 5, 1.1, L, 7);
    expect(short).toBeGreaterThanOrEqual(Math.ceil(1.2 / L.piece) + 1);
    expect(short).toBeLessThanOrEqual(Math.ceil(1.2 / L.piece) + 1 + 6);
  });

  test("it flickers: three strokes in a third of a second, each dimmer than the last and dying fast, then nothing", () => {
    expect(strokeOf(0, 0.34, 3)).toEqual({ stroke: 0, bright: 1 });
    const late = strokeOf(0.1, 0.34, 3);
    expect(late.stroke).toBe(0);
    expect(late.bright).toBeLessThan(0.1);
    const second = strokeOf(0.34 / 3 + 1e-6, 0.34, 3);
    expect(second.stroke).toBe(1);
    expect(second.bright).toBeGreaterThan(0.6);
    expect(second.bright).toBeLessThan(1);
    expect(strokeOf(0.34 * (2 / 3) + 1e-6, 0.34, 3).bright).toBeLessThan(second.bright);
    expect(strokeOf(0.34, 0.34, 3).bright).toBe(0);
    expect(strokeOf(-0.1, 0.34, 3).bright).toBe(0);
  });

  test("a bolt lights the scene for an instant: its channel drawn, a line light along it and one where it lands; gone in a third of a second", () => {
    const { h, build, run } = setup();
    h.ctx.settings.timeOfDay = 0;
    const dark = build();
    expect(dark.lights).toHaveLength(0);
    const sparks0 = h.ctx.glow.count;
    h.emit("beam", BEAM);
    const L = lookOf(STAFF)!.elements!.lightning!;
    // Sparks thrown where it lands (and their glow).
    expect(h.ctx.glow.count - sparks0).toBe(L.sparks + 1);
    const lit = build();
    // Its channel: a core and a glow a piece (23 of them and its forks'), drawn this frame only.
    expect(lit.lit.count).toBeGreaterThan(23);
    expect(lit.glow.count - h.ctx.glow.count).toBe(lit.lit.count);
    expect(lit.lights).toHaveLength(2);
    for (const l of lit.lights) {
      expect(l.color[2]).toBeGreaterThan(l.color[0]);
      expect(l.color[2]).toBeGreaterThanOrEqual(2);
      expect(l.shadowRow).toBeGreaterThanOrEqual(0);
    }
    expect(Math.max(...lit.lights.map((l) => l.color[2]))).toBeCloseTo(L.light[2], 9);
    // The line light reaches 13 m round the channel (its 9 m and a bit: its half length more from its middle); the
    // one where it lands, half of that.
    expect(Math.max(...lit.lights.map((l) => l.radius))).toBeCloseTo(13 + Math.hypot(9, 0.5, 0.1) / 2, 6);
    expect(Math.min(...lit.lights.map((l) => l.radius))).toBeCloseTo(13 * 0.5, 9);
    // No eye in this harness: no flash over the picture. Half way through its first stroke it has all but died.
    expect(lit.post.flash[3]).toBe(0);
    // (The builder's view is its own, written anew each frame: what this one said is kept here.)
    const bright = lit.lights[0]!.color[2];
    run(0.06);
    expect(build().lights[0]!.color[2]).toBeLessThan(bright * 0.35);
    run(0.3);
    const gone = build();
    expect(gone.lights).toHaveLength(0);
    expect(gone.lit.count).toBe(0);
    // Under the sun it cannot outshine it: a third of its light.
    h.ctx.settings.timeOfDay = 12;
    h.emit("beam", BEAM);
    expect(Math.max(...build().lights.map((l) => l.color[2]))).toBeCloseTo(L.light[2] * 0.35, 9);
  });

  test("an arc is the same, thinner; a laser's beam is no lightning", () => {
    const { h, build } = setup();
    h.emit("arc", ARC);
    const L = lookOf(STAFF)!.elements!.lightning!;
    const view = build();
    // One light, along it (a bolt's lands with one more).
    expect(view.lights).toHaveLength(1);
    expect(view.lights[0]!.radius).toBeCloseTo(13 * (0.55 + 0.45 * L.arc) + Math.hypot(2.5, 1.5) / 2, 6);
    expect(view.lit.count).toBeGreaterThanOrEqual(Math.ceil(Math.hypot(2.5, 1.5) / L.piece));
    const other = setup();
    other.h.emit("beam", { ...BEAM, item: "laser-rifle" });
    expect(other.build().lights).toHaveLength(0);
  });

  test("the local eye near a bolt sees the picture flash white-blue", () => {
    const h = harness({ map: YARD_DEF, glow: 4000, lit: 4000 });
    const system = lightningSystem();
    system.attach?.(h.ctx);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const builder = new FrameBuilder(createPost());
    h.emit("beam", { ...BEAM, x0: me.x + 1, y0: me.y, x1: me.x + 4, y1: me.y });
    const view = builder.build(h.ctx, h.frame(0), [system]);
    expect(view.post.flash[3]).toBeCloseTo(0.06, 6);
    expect(view.post.flash[2]).toBeGreaterThan(view.post.flash[0]);
  });

  test("its thunder: a crack and a roll where it leaves, a snap where it lands, a higher crack each arc", () => {
    const world: CueWorld = { localId: -1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    const cues: Cue[] = [];
    cuesFor({ type: "beam", ...BEAM }, world, cues);
    expect(cues.map((c) => [c.name, c.variant, c.x, c.echo])).toEqual([
      ["thunder", "bolt", 5, true],
      ["thunder", "strike", 14, false],
    ]);
    cues.length = 0;
    // A bolt that runs out in the air lands nowhere; one through a portal thunders once, where it left the staff.
    cuesFor({ type: "beam", ...BEAM, end: "range", targetId: -1, pulse: false }, world, cues);
    cuesFor({ type: "beam", ...BEAM, hop: 1 }, world, cues);
    expect(cues.map((c) => c.variant)).toEqual(["bolt", "strike"]);
    cues.length = 0;
    cuesFor({ type: "beam", ...BEAM, item: "laser-rifle" }, world, cues);
    expect(cues).toEqual([]);
    cuesFor({ type: "arc", ...ARC, jump: 2 }, world, cues);
    expect(cues.map((c) => [c.name, c.variant, c.amount, c.x])).toEqual([["thunder", "arc", 2, 16.5]]);
    for (const variant of ["bolt", "strike", "arc"]) expect({ variant, problems: soundProblems("thunder", { variant, gain: 1, amount: 2 }) }).toEqual({ variant, problems: [] });
    // The bolt: its crack at once, struck twice, and its thunder rolling on for a second and more.
    const bolt = heard("thunder", { variant: "bolt", gain: 1 });
    expect(bolt.filter((x) => x.at === 0).length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...bolt.map((x) => x.at + x.decay))).toBeGreaterThan(1.2);
    expect(bolt.some((x) => x.freq < 200 && x.decay > 0.4)).toBe(true);
    // Where it lands and an arc are short.
    expect(Math.max(...heard("thunder", { variant: "arc", gain: 1, amount: 1 }).map((x) => x.at + x.decay))).toBeLessThan(0.6);
  });
});
