/**
 * A soldier's recent past and the rewind over it (sim/history.ts, sim/items/worn-use.ts) — the Backstep Hourglass's
 * mechanics: the past is kept only by who carries something that needs it, sampled on a fixed beat, identical in two
 * sims given the same inputs; a rewind puts its wearer back where it stood 3 s ago with the health and armour it had
 * then, exactly, where there is room; statuses, ammunition and what the hands do are left alone; then it recharges.
 */
import { describe, expect, test } from "bun:test";
import { BACKSTEP, BACKSTEP_HOURGLASS, BACKSTEP_RECHARGE } from "../src/sim/content/arcana/space";
import { applyStatus, statusAmount } from "../src/sim/damage/status";
import { createHistory, HISTORY_EVERY, HISTORY_STRIDE, historyNeed, sampleAt, sampleBack, samples, type HistorySample } from "../src/sim/history";
import { held } from "../src/sim/items/inventory";
import { wornIn } from "../src/sim/items/toggle";
import { useReady } from "../src/sim/items/worn-use";
import { respawn } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { roomAt } from "../src/sim/world/blockers";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { addAt, cmd, hold, of, runTicks, type Logged } from "./sim-fixtures";
import { ticks, WARP_YARD } from "./warp-fixtures";
import { onAim } from "./grid-fixtures";

const GLASS = BACKSTEP_HOURGLASS.id;
/** The worn slot the hourglass takes (WORN_SLOTS' index: `Command.equip`). */
const ARM = 2;

const yard = (rules = {}): Sim => new Sim(WARP_YARD, { seed: 7, rules: { infiniteAmmo: false, botsAi: false, ...rules } });

/** A soldier of team 0 at (x, y) wearing the hourglass, charged. */
function wearer(sim: Sim, x = 3.5, y = 2.5): Soldier {
  const s = addAt(sim, x, y);
  sim.give(s.id, GLASS);
  return s;
}

/** `s` turns its hourglass (its slot's key, one tick). */
const turn = (sim: Sim, s: Soldier, base: Parameters<typeof cmd>[0] = {}): Logged[] => runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: s.aim, ...base, equip: ARM })]]));

const sample: HistorySample = { tick: 0, x: 0, y: 0, crouch: 0, hp: 0, armour: 0 };

describe("a soldier's recent past", () => {
  test("only who carries something that needs it keeps one; it goes when the item does", () => {
    const sim = yard();
    const plain = addAt(sim, 3.5, 8.5);
    const s = wearer(sim);
    expect([historyNeed(plain), historyNeed(s)]).toEqual([0, BACKSTEP.back]);
    runTicks(sim, ticks(1));
    expect(plain.history).toBeNull();
    expect(s.history).not.toBeNull();
    s.items = s.items.filter((it) => it.def !== GLASS);
    runTicks(sim, 1);
    expect(s.history).toBeNull();
  });

  test("a sample every beat, the last 3 s of them and one more: plain numbers, oldest first", () => {
    const sim = yard();
    const s = wearer(sim);
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    const h = s.history!;
    expect(h.every).toBe(HISTORY_EVERY);
    expect(samples(h)).toBe(64 / HISTORY_EVERY);
    expect(h.samples.every((v) => typeof v === "number" && Number.isFinite(v))).toBe(true);
    expect(h.tick).toBe(sim.state.tick - (sim.state.tick % HISTORY_EVERY));
    // The newest is where it stands (on a beat), the ones before it where it stood: moving east.
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), (HISTORY_EVERY - (sim.state.tick % HISTORY_EVERY)) * TICK_DT);
    expect(sampleAt(h, samples(h) - 1, sample)).toMatchObject({ tick: sim.state.tick, x: s.x, y: s.y, hp: s.hp, armour: s.armour });
    const xs = Array.from({ length: samples(h) }, (_, i) => sampleAt(h, i, sample).x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // It never grows past its span.
    hold(sim, s.id, cmd(), 4);
    expect(samples(h)).toBe(createHistory(BACKSTEP.back).size);
    expect(h.samples).toHaveLength(createHistory(BACKSTEP.back).size * HISTORY_STRIDE);
    expect(sampleAt(h, 0, sample).tick).toBe(h.tick - ticks(BACKSTEP.back));
  });

  test("read back: the newest sample at least so many seconds old, the oldest when none is", () => {
    const h = createHistory(3);
    for (let k = 0; k <= 20; k++) h.samples.push(k, 0, 0, 100, 0);
    h.tick = 80;
    // Samples at ticks 0, 4 … 80. At tick 82, one second back (64 ticks) is tick 18: the newest at or before it is 16.
    expect(sampleAt(h, sampleBack(h, 82, 1), sample).tick).toBe(16);
    expect(sampleAt(h, sampleBack(h, 80, 1), sample).tick).toBe(16);
    expect(sampleAt(h, sampleBack(h, 80, 0), sample).tick).toBe(80);
    expect(sampleAt(h, sampleBack(h, 83, 3), sample).tick).toBe(0);
    expect(sampleBack(createHistory(3), 10, 1)).toBe(-1);
  });

  test("deterministic: two sims given the same inputs keep the same past, and hash the same", () => {
    const run = (): { hash: number; past: number[] } => {
      const sim = yard({ botsAi: true });
      const s = wearer(sim);
      addAt(sim, 20.5, 8.5, { team: 1, isBot: true });
      runTicks(sim, ticks(2.5), (i) => new Map([[s.id, cmd({ moveX: Math.cos(i / 20), moveY: Math.sin(i / 13), aimAngle: i / 30 })]]));
      return { hash: sim.stateHash(), past: [...s.history!.samples] };
    };
    const a = run();
    const b = run();
    expect(a.past).toEqual(b.past);
    expect(a.hash).toBe(b.hash);
    expect(a.past.length).toBeGreaterThan(30 * HISTORY_STRIDE);
  });

  test("a death empties it: a new life has no past to go back to — nor one a new match brings back alive", () => {
    const sim = yard();
    const s = wearer(sim);
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    s.alive = false;
    s.respawnTimer = 60;
    runTicks(sim, 2);
    expect(samples(s.history!)).toBe(0);
    const t = wearer(sim, 3.5, 8.5);
    hold(sim, t.id, cmd({ moveX: 1, moveY: 0 }), 1);
    const past = t.history!;
    expect(samples(past)).toBeGreaterThan(10);
    respawn(sim, t);
    expect(samples(past)).toBe(0);
  });
});

describe("the rewind", () => {
  test("back where it stood 3 s ago with the health and armour it had then, exactly; its pace and facing kept", () => {
    const sim = yard();
    const s = wearer(sim, 3.5, 8.5);
    s.armour = 40;
    hold(sim, s.id, cmd(), 0.5);
    // Onto a beat, so "3 s ago" is a sample.
    runTicks(sim, (HISTORY_EVERY - (sim.state.tick % HISTORY_EVERY)) % HISTORY_EVERY);
    const then = { x: s.x, y: s.y, hp: s.hp, armour: s.armour, tick: sim.state.tick };
    // Three seconds of running east, hurt on the way.
    runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1, moveY: 0 })]]));
    s.hp = 37;
    s.armour = 5;
    runTicks(sim, ticks(2) - 1, () => new Map([[s.id, cmd({ moveX: 1, moveY: 0 })]]));
    const from = { x: s.x, y: s.y };
    expect(from.x - then.x).toBeGreaterThan(10);
    const v = { vx: s.vx, vy: s.vy };
    const log = turn(sim, s, { moveX: 1, moveY: 0, aimAngle: 0.7 });
    const [w] = of(log, "warp");
    expect(w).toMatchObject({ soldierId: s.id, how: "rewind", item: GLASS, x2: then.x, y2: then.y, hp: then.hp, armour: then.armour, sourceId: -1, otherId: -1 });
    expect(w!.back).toBeCloseTo(3, 9);
    expect({ hp: s.hp, armour: s.armour }).toEqual({ hp: then.hp, armour: then.armour });
    // Exactly there (the turn comes after the tick's step), running as fast as it ran.
    expect([s.x, s.y]).toEqual([then.x, then.y]);
    expect(s.vx).toBeCloseTo(v.vx, 9);
    expect(s.vx).toBeGreaterThan(3);
    expect(s.aim).toBeCloseTo(onAim(0.7), 9);
    // The way it came: from where it lands to its newest sample (the beat before it left), a point a beat.
    const path = w!.path!;
    expect(path.length).toBe((ticks(3) / HISTORY_EVERY) * 2);
    expect([path[0], path[1]]).toEqual([then.x, then.y]);
    expect(Math.abs(path[path.length - 2]! - from.x)).toBeLessThan(0.35);
  });

  test("health as it was: higher if it was hurt since, lower if it mended since", () => {
    const sim = yard();
    const s = wearer(sim);
    s.hp = 30;
    hold(sim, s.id, cmd(), 3.2);
    s.hp = 95;
    turn(sim, s);
    expect(s.hp).toBe(30);
  });

  test("statuses, ammunition and the hands are left as they are", () => {
    const sim = yard();
    const s = wearer(sim);
    hold(sim, s.id, cmd(), 1);
    applyStatus(sim, s, "bleeding", 2, { source: "world", by: -1 });
    const gun = held(s)!;
    gun.mag = 3;
    gun.reserve = 11;
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    const bleeding = statusAmount(s, "bleeding");
    expect(bleeding).toBeGreaterThan(0);
    const log = turn(sim, s);
    expect(of(log, "warp")).toHaveLength(1);
    expect(statusAmount(s, "bleeding")).toBeCloseTo(bleeding, 1);
    expect([gun.mag, gun.reserve]).toEqual([3, 11]);
    expect(held(s)).toBe(gun);
    expect(of(log, "statusEnd")).toEqual([]);
  });

  test("less than 3 s of past: back as far as it goes; none yet: nothing, and its charge kept", () => {
    const sim = yard();
    const s = wearer(sim);
    const at = { x: s.x, y: s.y };
    // Given this tick: no sample yet.
    const none = turn(sim, s);
    expect(of(none, "warp")).toEqual([]);
    expect(of(none, "warpFail")).toEqual([expect.objectContaining({ soldierId: s.id, how: "rewind", item: GLASS, reason: "empty" })]);
    expect(useReady(wornIn(s, ARM)!, BACKSTEP_HOURGLASS)).toBe(true);
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    const [w] = of(turn(sim, s), "warp");
    expect(w!.back).toBeLessThan(1.1);
    expect(Math.hypot(w!.x2 - at.x, w!.y2 - at.y)).toBeLessThan(0.4);
  });

  test("its past begins again where it came back to: a second turn cannot reach beyond the first", () => {
    const sim = yard();
    const s = wearer(sim);
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 3.2);
    turn(sim, s);
    const back = { x: s.x, y: s.y };
    wornIn(s, ARM)!.mag = BACKSTEP_RECHARGE;
    hold(sim, s.id, cmd({ moveX: 0, moveY: 1 }), 0.5);
    const [w] = of(turn(sim, s), "warp");
    expect(w!.back).toBeLessThan(0.6);
    expect(Math.hypot(w!.x2 - back.x, w!.y2 - back.y)).toBeLessThan(0.4);
  });

  test("the sand runs back in 12 s: a turn before it is full does nothing but say so", () => {
    const sim = yard();
    const s = wearer(sim);
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    expect(of(turn(sim, s), "warp")).toHaveLength(1);
    const glass = wornIn(s, ARM)!;
    expect(glass.mag).toBeLessThan(0.1);
    expect(glass.on).toBe(false);
    hold(sim, s.id, cmd(), BACKSTEP_RECHARGE - 1);
    const early = turn(sim, s);
    expect(of(early, "warp")).toEqual([]);
    expect(of(early, "warpFail").map((e) => e.reason)).toEqual(["charging"]);
    hold(sim, s.id, cmd(), 1);
    expect(useReady(glass, BACKSTEP_HOURGLASS)).toBe(true);
    expect(of(turn(sim, s), "warp")).toHaveLength(1);
  });

  test("its key works in the middle of a channel: the hands go on with what they were doing", () => {
    const sim = yard();
    const s = wearer(sim);
    sim.give(s.id, "gas-mask");
    hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 1);
    // The mask coming on (its channel), and the hourglass turned in the middle of it.
    runTicks(sim, 2, (i) => new Map([[s.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    expect(s.busy).not.toBeNull();
    expect(of(turn(sim, s), "warp")).toHaveLength(1);
    expect(s.busy).not.toBeNull();
    hold(sim, s.id, cmd(), 1.5);
    expect(s.items.find((it) => it.def === "gas-mask")!.on).toBe(true);
    // A mask's own key still waits for free hands.
    runTicks(sim, 2, (i) => new Map([[s.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    const before = of(runTicks(sim, 1, () => new Map([[s.id, cmd({ equip: 0 })]])), "busy").length;
    expect(before).toBe(0);
  });

  test("no room where it stood then (a hull parked there since): the next moment with room; none at all: nothing", () => {
    const sim = yard();
    const s = wearer(sim, 16.5, 2.5);
    hold(sim, s.id, cmd(), 0.5);
    // It walks south out of the spot, slowly; then a pickup is parked over where it stood.
    hold(sim, s.id, cmd({ moveX: 0, moveY: 1, buttons: 0 }), 1.2);
    hold(sim, s.id, cmd(), 1.2);
    sim.spawnVehicle("pickup", 16.5, 2.5, 0);
    const [w] = of(turn(sim, s), "warp");
    expect(w).toBeDefined();
    expect(w!.back).toBeLessThan(2.6);
    expect(roomAt(sim, w!.x2, w!.y2, s.radius - 1e-9)).toBe(true);
    expect(w!.y2).toBeGreaterThan(3.2);
    // Now boxed in for good: every moment of its past under a hull.
    const t = wearer(sim, 6.5, 8.5);
    hold(sim, t.id, cmd(), 3.2);
    const hull = sim.spawnVehicle("pickup", 6.5, 8.5, 0)!;
    expect(hull).not.toBeNull();
    const log = turn(sim, t);
    expect(of(log, "warp")).toEqual([]);
    expect(of(log, "warpFail").map((e) => e.reason)).toEqual(["no-room"]);
    expect(useReady(wornIn(t, ARM)!, BACKSTEP_HOURGLASS)).toBe(true);
  });

  test("a seat: its key is not read while it sits; back to where it sat, it stands", () => {
    const sim = emplacementSim({ rules: { botsAi: false } });
    const s = addAt(sim, NEST.x - 0.9, NEST.y, { team: 0 });
    sim.give(s.id, GLASS);
    pressUse(sim, s);
    const nest = emplacement(sim);
    expect(s.seat).toBe(nest.id);
    hold(sim, s.id, cmd(), 1);
    expect(of(turn(sim, s), "warp")).toEqual([]);
    const seatAt = { x: s.x, y: s.y };
    // Out of the seat and away for two seconds; then back to where it sat.
    pressUse(sim, s);
    expect(s.seat).toBe(-1);
    hold(sim, s.id, cmd({ moveX: -1, moveY: 0 }), 2);
    const [w] = of(turn(sim, s), "warp");
    expect(w).toBeDefined();
    expect(s.seat).toBe(-1);
    expect(nest.seats.every((id) => id === -1)).toBe(true);
    expect(Math.hypot(w!.x2 - seatAt.x, w!.y2 - seatAt.y)).toBeLessThan(0.5);
  });

  test("a bot that is rewound (a puppet's key) plans afresh and plays on", () => {
    const sim = yard({ botsAi: true, botsFire: false });
    const bot = addAt(sim, 3.5, 8.5, { isBot: true });
    sim.give(bot.id, GLASS);
    addAt(sim, 20.5, 2.5, { team: 1, isBot: true });
    runTicks(sim, ticks(3.2));
    const log = runTicks(sim, 1, () => new Map([[bot.id, cmd({ equip: ARM })]]));
    expect(of(log, "warp").length + of(log, "warpFail").length).toBe(1);
    runTicks(sim, ticks(3));
    expect(roomAt(sim, bot.x, bot.y, bot.radius - 1e-9)).toBe(true);
    expect(Number.isFinite(bot.x + bot.y + bot.aim + bot.hp)).toBe(true);
  });
});
