/**
 * The flamethrower (ROADMAP Phase 4; content/fire-gas.ts, sim/items/stream.ts): Fire held pours a stream of burning
 * fuel sixteen pulses a second, a unit of fuel each; it comes down where the aim point is on the floor, between its
 * nearest and its range, bowed up over the straight line; it is stopped by walls and bodies (friends pass it with
 * friendly fire off); whoever it reaches takes fire and burns; where it comes down it leaves burning patches, never
 * within a patch's radius of its own, that burn out; dry, it sputters and a long refill fills the tank; bots take it
 * up close in; and it is deterministic.
 */
import { describe, expect, test } from "bun:test";
import { AREAS, ITEMS } from "../src/sim/content";
import { BUTTON, type Command } from "../src/sim/command";
import { statusAmount, statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { fuelPerPulse } from "../src/sim/items/stream";
import { arcAt, landOf, streamZ } from "../src/sim/items/stream-arc";
import type { StreamAction } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { areas } from "./world-fixtures";

/** An open yard (x 1–28, y 1–6) south of a 2.2 m wall (row 7), a corridor beyond it (y 8–9). */
const YARD = parseMap({
  id: "test-flamethrower-yard",
  name: "Flamethrower yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA...........................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H############################H",
    "H...........................BH",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const DEF = ITEMS.get("flamethrower");
const STREAM = DEF.fire as StreamAction;
const make = (rules: Partial<SimRules> = {}, seed = 3): Sim => new Sim(YARD, { seed, rules: { botsAi: false, infiniteAmmo: false, friendlyFire: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** `s` holds Fire aimed along `aim` at a point `dist` m out for `seconds`: the log. */
function pour(sim: Sim, s: Soldier, aim: number, dist: number, seconds: number, extra: Partial<Command> = {}): Logged[] {
  return runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire, ...extra })]]));
}

/** A soldier with the flamethrower up and ready. */
function thrower(sim: Sim, x: number, y: number, team = 0): Soldier {
  const s = addAt(sim, x, y, { team });
  arm(sim, s, "flamethrower");
  return s;
}

describe("the flamethrower's stream", () => {
  test("held, it pours sixteen pulses a second, a unit of fuel each, and announces each (shot and stream)", () => {
    expect(60 / STREAM.trigger.rpm).toBeCloseTo(STREAM.pulse, 9);
    expect(fuelPerPulse(STREAM)).toBe(1);
    const sim = make();
    const s = thrower(sim, 3.5, 3.5);
    const tank = held(s)!;
    expect(tank.mag).toBe(160);
    const log = pour(sim, s, 0, 8, 1);
    const pulses = of(log, "stream");
    expect(pulses.length).toBeGreaterThanOrEqual(15);
    expect(pulses.length).toBeLessThanOrEqual(17);
    expect(of(log, "shot").filter((e) => e.weapon === "flamethrower")).toHaveLength(pulses.length);
    expect(tank.mag).toBe(160 - pulses.length);
    expect(pulses.at(-1)!.fuel).toBe(tank.mag);
    // Let go, it stops.
    expect(of(runTicks(sim, ticks(0.5)), "stream")).toHaveLength(0);
  });

  test("it comes down where the aim point is on the floor — no nearer than its nearest, no farther than its range", () => {
    for (const [dist, want] of [[6, 6], [1, 0.55 + STREAM.near!], [30, 0.55 + STREAM.range]] as const) {
      const sim = make();
      const s = thrower(sim, 3.5, 3.5);
      const e = of(pour(sim, s, 0, dist, 0.2), "stream")[0]!;
      expect(e.end).toBe("ground");
      expect(e.ex - s.x).toBeCloseTo(want, 1);
      expect(e.ez).toBeCloseTo(0, 6);
      expect(e.land).toBeCloseTo(landOf(STREAM, dist - 0.55), 9);
    }
  });

  test("it arcs: bowed up over the straight line from the nozzle to where it comes down, less when it comes down near", () => {
    const z0 = 1.3;
    const full = STREAM.range;
    expect(streamZ(z0, 0, full, arcAt(STREAM, full))).toBeCloseTo(z0, 9);
    expect(streamZ(z0, full, full, arcAt(STREAM, full))).toBeCloseTo(0, 9);
    expect(streamZ(z0, full / 2, full, arcAt(STREAM, full)) - z0 / 2).toBeCloseTo(STREAM.arc!, 9);
    expect(arcAt(STREAM, 4)).toBeLessThan(arcAt(STREAM, full));
    // Its highest point is above the nozzle: it rises a little, then falls.
    const peak = Math.max(...Array.from({ length: 40 }, (_, i) => streamZ(z0, (full * i) / 40, full, arcAt(STREAM, full))));
    expect(peak).toBeGreaterThan(z0);
  });

  test("whoever it reaches burns: fire every pulse and a burning dose, credited to its wielder; past its range, nobody", () => {
    const sim = make();
    const s = thrower(sim, 3.5, 3.5);
    const near = addAt(sim, 9.5, 3.5, { team: 1 });
    const far = addAt(sim, 17.5, 4.5, { team: 1 });
    const log = pour(sim, s, 0, 6, 1);
    const burns = of(log, "hit").filter((h) => h.targetId === near.id);
    expect(burns.length).toBeGreaterThanOrEqual(12);
    expect(burns.every((h) => h.damageType === "fire" && h.attackerId === s.id && h.source === "flamethrower")).toBe(true);
    expect(statusAmount(near, "burning")).toBeCloseTo(STREAM.dose!, 6);
    expect(statusOf(near, "burning")!.by).toBe(s.id);
    // Three a pulse and the burning's 24 a second: most of a soldier in a second.
    expect(100 - near.hp).toBeGreaterThan(55);
    expect(far.hp).toBe(100);
    expect(statusOf(far, "burning")).toBeUndefined();
  });

  test("it is stopped by walls: a body past the wall takes nothing, and its patch lies at the wall's foot on this side", () => {
    const sim = make();
    const s = thrower(sim, 10.5, 5.2);
    const past = addAt(sim, 10.5, 8.5, { team: 1 });
    const log = pour(sim, s, Math.PI / 2, 6, 1);
    const pulses = of(log, "stream");
    expect(pulses.every((e) => e.end === "wall" && e.ey <= 7 + 1e-6)).toBe(true);
    expect(past.hp).toBe(100);
    const patches = areas(sim).filter((a) => a.def === STREAM.patch);
    expect(patches.length).toBeGreaterThanOrEqual(1);
    for (const p of patches) expect(p.originY).toBeLessThan(7);
  });

  test("a body stops it; a friend does not with friendly fire off (it passes him, as a round does), and takes nothing", () => {
    const sim = make();
    const s = thrower(sim, 3.5, 3.5);
    const friend = addAt(sim, 6.5, 3.5, { team: 0 });
    const foe = addAt(sim, 9.5, 3.5, { team: 1 });
    pour(sim, s, 0, 8, 0.5);
    expect(friend.hp).toBe(100);
    expect(statusOf(friend, "burning")).toBeUndefined();
    expect(foe.hp).toBeLessThan(100);
    // Friendly fire on: the friend in front takes it, and shields the foe behind him.
    const ff = make({ friendlyFire: true });
    const s2 = thrower(ff, 3.5, 3.5);
    const friend2 = addAt(ff, 6.5, 3.5, { team: 0 });
    const foe2 = addAt(ff, 9.5, 3.5, { team: 1 });
    pour(ff, s2, 0, 8, 0.5);
    expect(friend2.hp).toBeLessThan(100);
    expect(foe2.hp).toBe(100);
  });

  test("where it comes down it leaves burning patches, never within a patch's radius of its own, that burn out", () => {
    const sim = make();
    const s = thrower(sim, 3.5, 3.5);
    const radius = AREAS.get(STREAM.patch).radius;
    // Held on one spot: one patch there.
    const still = pour(sim, s, 0, 7, 1);
    expect(of(still, "area").filter((e) => e.def === STREAM.patch && e.item === "flamethrower" && e.owner === s.id)).toHaveLength(1);
    expect(of(still, "stream").filter((e) => e.patch)).toHaveLength(1);
    // Swept across: a row of them, each at least its radius from the others of its own.
    runTicks(sim, ticks(0.25), (i) => new Map([[s.id, cmd({ aimAngle: -0.9 + (1.8 * i) / ticks(0.25), aimDist: 7, buttons: BUTTON.Fire })]]));
    const lit = areas(sim).filter((a) => a.def === STREAM.patch && a.owner === s.id);
    expect(lit.length).toBeGreaterThanOrEqual(4);
    for (const a of lit) for (const b of lit) if (a !== b) expect(Math.hypot(a.originX - b.originX, a.originY - b.originY)).toBeGreaterThanOrEqual(radius - 1e-9);
    // Standing in one burns.
    const walker = addAt(sim, lit[0]!.originX, lit[0]!.originY, { team: 1 });
    runTicks(sim, ticks(0.6));
    expect(statusOf(walker, "burning")).toBeDefined();
    // They burn out.
    runTicks(sim, ticks(AREAS.get(STREAM.patch).duration + 1));
    expect(areas(sim).filter((a) => a.def === STREAM.patch)).toHaveLength(0);
  });

  test("dry, it sputters and the long refill fills the tank from the spare", () => {
    const sim = make();
    const s = thrower(sim, 3.5, 3.5);
    const tank = held(s)!;
    tank.mag = 2;
    const log = pour(sim, s, 0, 7, 0.5);
    expect(of(log, "stream")).toHaveLength(2);
    expect(of(log, "dryfire").length).toBeGreaterThanOrEqual(1);
    expect(of(log, "reload").some((e) => e.stage === "start")).toBe(true);
    runTicks(sim, ticks(6));
    expect(tank.mag).toBe(160);
    expect(tank.reserve).toBe(0);
  });
});

describe("bots and the flamethrower", () => {
  test("a bot takes it up over its rifle close in, and pours it on its foe", () => {
    const sim = make({ botsAi: true, botsFire: true });
    const bot = addAt(sim, 4.5, 3.5, { team: 0, isBot: true });
    sim.give(bot.id, "flamethrower");
    // Nobody about: it patrols with its rifle up.
    runTicks(sim, ticks(1.5));
    expect(held(bot)?.def).toBe("carbine");
    // Then a foe 5 m in front of it.
    bot.aim = Math.atan2(3.5 - bot.y, 14 - bot.x);
    const foe = addAt(sim, bot.x + Math.cos(bot.aim) * 5, bot.y + Math.sin(bot.aim) * 5, { team: 1 });
    const log = runTicks(sim, ticks(4), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(of(log, "switch").some((e) => e.soldierId === bot.id && e.to === "flamethrower")).toBe(true);
    expect(of(log, "stream").filter((e) => e.soldierId === bot.id).length).toBeGreaterThan(8);
    expect(of(log, "hit").filter((e) => e.targetId === foe.id && e.source === "flamethrower").length).toBeGreaterThan(8);
  });

  test("far off, it keeps its rifle", () => {
    const sim = make({ botsAi: true, botsFire: true });
    const bot = addAt(sim, 3.5, 3.5, { team: 0, isBot: true });
    sim.give(bot.id, "flamethrower");
    const foe = addAt(sim, 22.5, 3.5, { team: 1 });
    runTicks(sim, ticks(1.5), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)?.def).not.toBe("flamethrower");
  });
});

describe("the flamethrower is deterministic", () => {
  test("the same pours on the same seed: the same state, tick for tick", () => {
    const play = (): string[] => {
      const sim = make({ windX: 1 }, 17);
      const s = thrower(sim, 3.5, 3.5);
      addAt(sim, 9.5, 4.5, { team: 1 });
      const hashes: string[] = [];
      for (let i = 0; i < ticks(3); i++) {
        sim.step(new Map([[s.id, cmd({ aimAngle: Math.sin(i * 0.05) * 0.6, aimDist: 5 + (i % 40) * 0.1, buttons: i % 90 < 70 ? BUTTON.Fire : 0 })]]));
        hashes.push(String(sim.stateHash()));
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
});
