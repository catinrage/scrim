/**
 * The laser rifle in the sim (content/laser.ts; sim/items/beam.ts): the beam — a line every tick while Fire is held,
 * a unit of the cell and a little heat a tick —, stopped by walls, the first body and a raised shield's plate, on
 * through portals; its pulses (damage per pulse, the time to kill, no more from flicking it); the burn after
 * sustained contact; heat, the overheat and its lockout; the cell's reload; its wander on the move; bots with it
 * (they fight, and let it cool before it locks); determinism.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, CATEGORIES, ITEMS } from "../src/sim/content";
import { LASER_ITEMS, LASER_RIFLE } from "../src/sim/content/laser";
import { statusAmount } from "../src/sim/damage/status";
import { pulseTicks } from "../src/sim/items/beam";
import { held } from "../src/sim/items/inventory";
import type { BeamAction } from "../src/sim/items/types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, seconds, type Logged } from "./sim-fixtures";
import { ARENA, ROOMS } from "./sim-yards";
import { PORTAL_YARD, yardPair } from "./portal-fixtures";

const BEAM = LASER_RIFLE.fire as BeamAction;
const HEAT = LASER_RIFLE.heat!;
const E = 0;
const N = -Math.PI / 2;
const ticks = (s: number): number => Math.round(s / TICK_DT);
const FIRE_UP = cmd({ buttons: BUTTON.Fire, aimAngle: N });
const IDLE_UP = cmd({ aimAngle: N });

/** A shooter on the range with the laser drawn, aiming `aim`. */
function shooter(aim = N, rules = {}): { sim: Sim; s: Soldier } {
  const sim = rangeSim({ rules });
  const s = addAt(sim, 5.5, 4.5, { aim });
  arm(sim, s, LASER_RIFLE.id);
  s.drawTimer = 0;
  return { sim, s };
}

/** A shooter and a target `dist` m east of it on the range's firing line; the target unarmoured unless said. */
function duel(dist: number, armour = 0): { sim: Sim; s: Soldier; foe: Soldier } {
  const { sim, s } = shooter(E);
  const foe = addAt(sim, 5.5 + dist, 4.5, { team: 1, aim: Math.PI });
  foe.armour = armour;
  return { sim, s, foe };
}

/** Both held still: the shooter on Fire at the foe, the foe idle. */
const beamOn = (s: Soldier, foe: Soldier, buttons = BUTTON.Fire) => () =>
  new Map([
    [s.id, cmd({ buttons, aimAngle: Math.atan2(foe.y - s.y, foe.x - s.x), aimDist: Math.hypot(foe.x - s.x, foe.y - s.y) })],
    [foe.id, cmd({ aimAngle: Math.PI })],
  ]);

const beams = (log: readonly Logged[], id: number) => of(log, "beam").filter((e) => e.soldierId === id);

describe("the laser rifle's numbers", () => {
  test("a heavy item (key 5) with an energy cell, a beam, heat and bot hints; dropped and picked up like a gun", () => {
    expect(LASER_ITEMS).toEqual([LASER_RIFLE]);
    expect(ITEMS.get("laser-rifle")).toBe(LASER_RIFLE);
    expect(CATEGORIES.get(LASER_RIFLE.category).key).toBe("5");
    expect({ droppable: LASER_RIFLE.droppable, aim: LASER_RIFLE.aim, stack: LASER_RIFLE.stack }).toEqual({ droppable: true, aim: "chest", stack: 1 });
    expect(AMMO.get(LASER_RIFLE.ammo!.types[0]!).name).toBe("Energy cell");
    expect(BEAM).toMatchObject({ kind: "beam", damageType: "laser", range: 40 });
    // 6 a pulse, 16 pulses a second: 96 a second on whatever it is on.
    expect(pulseTicks(BEAM)).toBe(4);
    expect(BEAM.damage * (1 / BEAM.pulse)).toBe(384);
    expect(LASER_RIFLE.bot).toMatchObject({ role: "fight" });
    expect(LASER_RIFLE.bot!.range).toBeLessThan(LASER_RIFLE.bot!.fireRange);
    expect(LASER_RIFLE.bot!.fireRange).toBeLessThanOrEqual(BEAM.range);
  });
});

describe("the beam", () => {
  test("held, a line every tick from the muzzle — a unit of the cell and a little heat each; let go, nothing", () => {
    const { sim, s } = shooter();
    const it = held(s)!;
    const log = hold(sim, s.id, FIRE_UP, 1);
    const b = beams(log, s.id);
    expect(b).toHaveLength(64);
    // Straight up at the range's north wall (its face on y = 1), from the muzzle 0.55 m out, at chest height.
    expect(b.every((e) => e.end === "wall" && e.hop === 0 && e.item === "laser-rifle")).toBe(true);
    expect(b[0]!.y0).toBeCloseTo(4.5 - 0.55, 6);
    expect(b[0]!.y1).toBeCloseTo(1, 6);
    expect(b[0]).toMatchObject({ ny: 1, surface: "stone" });
    expect(it.mag).toBe(320 - 64);
    expect(it.heat).toBeCloseTo(64 * HEAT.perShot - 0, 6);
    // No shot, no bullet, no casing: a beam is its own event.
    expect(of(log, "shot")).toEqual([]);
    expect(of(log, "bullet")).toEqual([]);
    expect(beams(hold(sim, s.id, IDLE_UP, 0.5), s.id)).toEqual([]);
  });

  test("held on a body it kills in a quarter of a second: 24 a pulse, 16 pulses a second — the first the tick it touches", () => {
    const { sim, s, foe } = duel(10);
    const log = runTicks(sim, ticks(1.5), beamOn(s, foe));
    const hits = of(log, "hit").filter((e) => e.targetId === foe.id && e.source === "laser-rifle");
    expect(hits[0]!.at).toBe(1);
    expect(hits.slice(0, 5).map((e) => e.damage)).toEqual([24, 24, 24, 24, 24]);
    expect(hits.slice(0, 5).map((e) => e.at)).toEqual([1, 5, 9, 13, 17]);
    expect(hits[0]).toMatchObject({ damageType: "laser", attackerId: s.id });
    const death = of(log, "death").find((e) => e.victimId === foe.id)!;
    // 100 hp: 5 pulses (4 intervals, 0.25 s) of the beam, before its burn has set.
    expect(seconds(death.at - 1)).toBeGreaterThan(0.2);
    expect(seconds(death.at - 1)).toBeLessThanOrEqual(0.26);
    expect(death.source).toBe("laser-rifle");
  });

  test("through 100 kevlar about 0.3 s: a quarter of each pulse is the vest's (18 to health, 6 to the vest)", () => {
    const { sim, s, foe } = duel(10, 100);
    const log = runTicks(sim, ticks(2), beamOn(s, foe));
    const first = of(log, "hit").find((e) => e.targetId === foe.id)!;
    expect({ hp: first.damage, vest: first.armourDamage }).toEqual({ hp: 18, vest: 6 });
    const death = of(log, "death").find((e) => e.victimId === foe.id)!;
    expect(seconds(death.at - 1)).toBeGreaterThan(0.28);
    expect(seconds(death.at - 1)).toBeLessThanOrEqual(0.33);
  });

  test("walls stop it: no pulse reaches a body behind one", () => {
    const sim = new Sim(ROOMS, { seed: 3, rules: { infiniteAmmo: false } });
    const s = addAt(sim, 5.5, 2.5, { aim: E });
    arm(sim, s, LASER_RIFLE.id);
    s.drawTimer = 0;
    const foe = addAt(sim, 15.5, 2.5, { team: 1, aim: Math.PI });
    const log = runTicks(sim, ticks(1), beamOn(s, foe));
    expect(of(log, "hit")).toEqual([]);
    const b = beams(log, s.id);
    expect(b.length).toBe(64);
    // The wall between the rooms (x = 10): its west face.
    expect(b.every((e) => e.end === "wall" && Math.abs(e.x1 - 10) < 1e-6 && e.nx === -1)).toBe(true);
  });

  test("the first body stops it: the one behind takes nothing", () => {
    const { sim, s, foe } = duel(8);
    const behind = addAt(sim, 5.5 + 14, 4.5, { team: 1, aim: Math.PI });
    // Four pulses (96): the foe still stands, so nothing gets past it.
    const log = runTicks(sim, ticks(0.2), beamOn(s, foe));
    const hit = new Set(of(log, "hit").map((e) => e.targetId));
    expect([...hit]).toEqual([foe.id]);
    expect(behind.hp).toBe(100);
    const b = beams(log, s.id);
    expect(b.every((e) => e.end === "body" && e.targetId === foe.id)).toBe(true);
    // It ends where it enters the body (its near edge).
    expect(b[0]!.x1).toBeCloseTo(foe.x - foe.radius, 3);
  });

  test("flicking it on and off a body deals no more than holding it on: the pulses keep time", () => {
    const steady = duel(10);
    const onFor = of(runTicks(steady.sim, ticks(0.5), beamOn(steady.s, steady.foe)), "hit").reduce((n, e) => n + e.damage, 0);
    const flick = duel(10);
    const off = cmd({ buttons: BUTTON.Fire, aimAngle: 0.5 });
    const log = runTicks(flick.sim, ticks(0.5), (i) => (i % 3 === 2 ? new Map([[flick.s.id, off]]) : beamOn(flick.s, flick.foe)()));
    const flicked = of(log, "hit").reduce((n, e) => n + e.damage, 0);
    expect(flicked).toBeGreaterThan(0);
    expect(flicked).toBeLessThanOrEqual(onFor);
  });

  test("it runs out in the air at 40 m ('range')", () => {
    const sim = new Sim(ARENA, { seed: 5, rules: { infiniteAmmo: false } });
    const s = addAt(sim, 2.5, 1.5, { aim: E });
    arm(sim, s, LASER_RIFLE.id);
    s.drawTimer = 0;
    // Along the arena's open north row (30 m long): it meets the east wall before its range.
    const b = beams(hold(sim, s.id, cmd({ buttons: BUTTON.Fire, aimAngle: E }), TICK_DT), s.id);
    expect(b[0]!.end).toBe("wall");
    expect(b[0]!.x1).toBeCloseTo(29, 6);
  });
});

describe("burns", () => {
  test("held on the same body 0.35 s it sets it burning, and keeps it burning while it stays on", () => {
    const { sim, s, foe } = duel(10, 100);
    foe.hp = 1000; // lives long enough under the beam to catch fire
    const early = runTicks(sim, ticks(0.3), beamOn(s, foe));
    expect(statusAmount(foe, "burning")).toBe(0);
    expect(of(early, "status").filter((e) => e.status === "burning")).toEqual([]);
    const later = runTicks(sim, ticks(0.2), beamOn(s, foe));
    const doses = of(later, "status").filter((e) => e.status === "burning" && e.targetId === foe.id);
    expect(doses.length).toBeGreaterThan(0);
    expect(doses[0]).toMatchObject({ source: "laser-rifle", by: s.id, amount: 1 });
    expect(statusAmount(foe, "burning")).toBe(1);
    expect(beams(later, s.id).some((e) => e.burning)).toBe(true);
  });

  test("the burn outlasts the beam a moment (1.2 s), then goes out; a brush of the beam never sets it", () => {
    const { sim, s, foe } = duel(10, 100);
    foe.hp = 1000; // lives long enough under the beam to catch fire
    runTicks(sim, ticks(0.5), beamOn(s, foe));
    runTicks(sim, ticks(0.8), () => new Map([[s.id, cmd({ aimAngle: E })]]));
    expect(statusAmount(foe, "burning")).toBe(1);
    runTicks(sim, ticks(0.6), () => new Map([[s.id, cmd({ aimAngle: E })]]));
    expect(statusAmount(foe, "burning")).toBe(0);
    // Brushed on and off (two ticks on, three off): never 0.35 s of contact.
    const brush = duel(10, 100);
    brush.foe.hp = 1000;
    const off = cmd({ buttons: BUTTON.Fire, aimAngle: 0.6 });
    runTicks(brush.sim, ticks(1), (i) => (i % 5 < 2 ? beamOn(brush.s, brush.foe)() : new Map([[brush.s.id, off]])));
    expect(statusAmount(brush.foe, "burning")).toBe(0);
  });
});

describe("heat and the cell", () => {
  test("held on, it overheats after 3.5 s (224 ticks): it locks — no beam, held or not — and frees at 0.25, 2.3 s later", () => {
    const { sim, s } = shooter();
    const log = hold(sim, s.id, FIRE_UP, 4);
    const lock = of(log, "overheat").find((e) => e.locked)!;
    expect(lock.item).toBe("laser-rifle");
    // (224 heats of 1/224 in floating point: the 224th or the 225th locks it.)
    expect(beams(log, s.id).filter((e) => e.at <= lock.at).length).toBeGreaterThanOrEqual(224);
    expect(beams(log, s.id).filter((e) => e.at <= lock.at).length).toBeLessThanOrEqual(225);
    expect(beams(log, s.id).filter((e) => e.at > lock.at)).toEqual([]);
    expect(held(s)!.locked).toBe(true);
    const cool = hold(sim, s.id, FIRE_UP, 2.6);
    const free = of(cool, "overheat").find((e) => !e.locked)!;
    expect(seconds(free.at - lock.at)).toBeCloseTo((1 - HEAT.unlockAt) / HEAT.coolPerSecond, 1);
    // Freed, and Fire still held: the beam comes back.
    expect(beams(cool, s.id).length).toBeGreaterThan(0);
  });

  test("bursts with rests as long as themselves never lock it", () => {
    const { sim, s } = shooter();
    let locked = false;
    for (let i = 0; i < 8; i++) {
      locked ||= of(hold(sim, s.id, FIRE_UP, 1), "overheat").some((e) => e.locked);
      hold(sim, s.id, IDLE_UP, 1);
    }
    expect(locked).toBe(false);
    expect(held(s)!.heat).toBeLessThan(0.6);
  });

  test("the cell: a unit a tick; empty, it clicks and the reload swaps the cell in 2.6 s from the spares", () => {
    const { sim, s } = shooter();
    const it = held(s)!;
    it.mag = 10;
    const log = hold(sim, s.id, FIRE_UP, 0.5);
    expect(beams(log, s.id)).toHaveLength(10);
    expect(of(log, "dryfire")).toHaveLength(1);
    expect(of(log, "reload").map((e) => e.stage)[0]).toBe("start");
    hold(sim, s.id, IDLE_UP, 2.6);
    expect({ mag: it.mag, reserve: it.reserve }).toEqual({ mag: 320, reserve: 960 - 320 });
    expect(beams(hold(sim, s.id, FIRE_UP, 0.25), s.id)).toHaveLength(16);
  });
});

describe("where it goes", () => {
  test("standing still it goes exactly where it is aimed; at a run it wanders a little either side (crouched less)", () => {
    const still = shooter(E);
    const b0 = beams(hold(still.sim, still.s.id, cmd({ buttons: BUTTON.Fire, aimAngle: E }), 0.5), still.s.id);
    expect(b0.every((e) => Math.abs(e.y1 - 4.5) < 1e-9)).toBe(true);
    const run = shooter(E);
    const log = hold(run.sim, run.s.id, cmd({ buttons: BUTTON.Fire, aimAngle: E, moveX: 0, moveY: 1 }), 1);
    const off = beams(log, run.s.id).map((e) => Math.atan2(e.y1 - e.y0, e.x1 - e.x0));
    const most = Math.max(...off.map(Math.abs));
    expect(most).toBeGreaterThan(0.005);
    expect(most).toBeLessThanOrEqual(BEAM.wander! + 1e-9);
    // Smooth from tick to tick: no jitter.
    for (let i = 1; i < off.length; i++) expect(Math.abs(off[i]! - off[i - 1]!)).toBeLessThan(0.01);
  });

  test("a riot shield's plate up in front stops it and melts: blocks, no hit on its bearer", () => {
    const { sim, s, foe } = duel(8);
    // The shield in hand (a primary), the P2000 with it.
    arm(sim, foe, "p2000");
    sim.give(foe.id, "riot-shield");
    foe.drawTimer = 0;
    const log = runTicks(sim, ticks(0.5), beamOn(s, foe));
    expect(of(log, "hit").filter((e) => e.targetId === foe.id)).toEqual([]);
    const blocks = of(log, "block");
    expect(blocks.length).toBe(8);
    expect(blocks[0]).toMatchObject({ soldierId: foe.id, source: "laser-rifle", damageType: "laser", damage: 24 });
    expect(beams(log, s.id).every((e) => e.end === "body" && e.targetId === foe.id)).toBe(true);
  });

  test("into a linked portal it goes on out of the other end, into the body standing there", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });
    const s = addAt(sim, 8, 9, { aim: N, team: 0 });
    const target = addAt(sim, 21, 11, { aim: E, team: 1 });
    target.armour = 0;
    const [a, b] = yardPair(sim, s.id);
    arm(sim, s, LASER_RIFLE.id);
    s.drawTimer = 0;
    const log = hold(sim, s.id, cmd({ aimAngle: N, aimDist: 8, buttons: BUTTON.Fire }), 1 / 64);
    const bs = beams(log, s.id);
    expect(bs.map((e) => [e.hop, e.end])).toEqual([
      [0, "portal"],
      [1, "body"],
    ]);
    expect(bs[0]!.y1).toBeCloseTo(5, 9);
    expect(bs[1]!.x0).toBeCloseTo(24, 3);
    expect(bs[1]!.targetId).toBe(target.id);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: target.id, source: "laser-rifle", damage: 24 });
    expect([a.id, b.id].length).toBe(2);
  });
});

describe("bots", () => {
  /** The arena with a bot's screen wide enough to see across it; humans spared. */
  const arena = (): Sim => new Sim(ARENA, { seed: 5, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false } });

  test("a bot fights with it: it keeps it in hand, holds the beam on a foe 12 m off, and burns it", () => {
    const sim = arena();
    const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: LASER_RIFLE.id, aim: 0 });
    const foe = addAt(sim, 15.5, 2.5, { team: 0, name: "target", aim: Math.PI });
    const log = runTicks(sim, ticks(4), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)?.def).toBe(LASER_RIFLE.id);
    const on = beams(log, bot.id).filter((e) => e.targetId === foe.id);
    expect(on.length).toBeGreaterThan(20);
    expect(of(log, "hit").filter((e) => e.attackerId === bot.id && e.targetId === foe.id).length).toBeGreaterThan(5);
  });

  test("a bot lets it cool before it locks: a long fight, and it never overheats", () => {
    const sim = arena();
    const bot = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: LASER_RIFLE.id, aim: 0 });
    const foe = addAt(sim, 15.5, 2.5, { team: 0, name: "target", aim: Math.PI });
    const log = runTicks(sim, ticks(15), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    const fired = beams(log, bot.id).length;
    // It kept at it — more than twice what would lock the rifle held on — and never let it lock.
    expect(fired).toBeGreaterThan(2 * 224);
    expect(of(log, "overheat").filter((e) => e.soldierId === bot.id && e.locked)).toEqual([]);
    expect(held(bot)!.heat).toBeLessThan(LASER_RIFLE.bot!.cool!.from + 0.02);
  });

  test("bots hear a beam humming within 20 m; the block between them muffles it", () => {
    const sim = arena();
    // In the open, 11 m behind the bot's back: out of its sight, and heard.
    const bot = addAt(sim, 12.5, 2.5, { team: 1, isBot: true, name: "bot", aim: 0 });
    const s = addAt(sim, 1.5, 2.5, { team: 0, aim: N });
    arm(sim, s, LASER_RIFLE.id);
    s.drawTimer = 0;
    expect(bot.bot!.mode).toBe("patrol");
    expect(bot.bot!.memory.heard).toBeNull();
    hold(sim, s.id, FIRE_UP, 0.3);
    expect(bot.bot!.memory.heard).toMatchObject({ kind: "beam" });
    // Either side of the block in the middle, 11 m apart: six metres of wall leave a hum a fifth of its reach.
    const walled = arena();
    const behind = addAt(walled, 21.5, 6.5, { team: 1, isBot: true, name: "bot", aim: 0 });
    const s1 = addAt(walled, 10.5, 6.5, { team: 0, aim: N });
    arm(walled, s1, LASER_RIFLE.id);
    s1.drawTimer = 0;
    hold(walled, s1.id, FIRE_UP, 0.3);
    expect(behind.bot!.memory.heard).toBeNull();
    // Past its reach, nobody hears it.
    const far = arena();
    const deaf = addAt(far, 26.5, 10.5, { team: 1, isBot: true, name: "bot", aim: 0 });
    const s2 = addAt(far, 2.5, 1.5, { team: 0, aim: N });
    arm(far, s2, LASER_RIFLE.id);
    s2.drawTimer = 0;
    hold(far, s2.id, FIRE_UP, 0.3);
    expect(deaf.bot!.mode).not.toBe("search");
  });
});

describe("determinism", () => {
  test("the same commands, the same beams, pulses and burns: tick by tick", () => {
    const run = (): string => {
      const sim = new Sim(ARENA, { seed: 11, rules: { botViewHalfWidth: 30, botViewHalfHeight: 12 } });
      addAt(sim, 3.5, 2.5, { team: 1, isBot: true, name: "bot", primary: LASER_RIFLE.id, aim: 0 });
      const me = addAt(sim, 15.5, 6.5, { team: 0, name: "me", aim: Math.PI });
      arm(sim, me, LASER_RIFLE.id);
      me.drawTimer = 0;
      const log = runTicks(sim, ticks(6), (i) => new Map([[me.id, cmd({ buttons: i % 90 < 50 ? BUTTON.Fire : 0, aimAngle: Math.PI + Math.sin(i * 0.05) * 0.4, moveX: Math.cos(i * 0.02), moveY: 0 })]]));
      return JSON.stringify(of(log, "beam").map((e) => [e.at, e.soldierId, e.x1, e.y1, e.end, e.pulse, e.burning])) + sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
