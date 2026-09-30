/**
 * Bots and emplacements (docs/tracks/emplacements.md): a bot out of a fight near a free nest of its side goes to man
 * it (now and then); a bot at an M2 holds its sector — it fires at an enemy inside the arc (one it sees, or one its
 * team sees), not at one outside it, keeps the barrel from locking with bursts and pauses, and leaves when flanked or
 * bored; a bot at a mortar shells what its team has spotted, with the same dispersion, never onto its friends; all
 * deterministic, and nothing on a map without emplacements (the golden master holds that).
 */
import { describe, expect, test } from "bun:test";
import { OPERATOR } from "../src/sim/bot-operator";
import { ITEMS } from "../src/sim/content";
import { dispersionAt } from "../src/sim/items/dispersion";
import type { ProjectileAction } from "../src/sim/items/types";
import { takeSeat } from "../src/sim/seats/seats";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { emplacement, emplacementSim, LONG_PIT, mortarSim, NEST } from "./emplacement-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";

/** A bot of team `team` at (x, y). */
const bot = (sim: Sim, x: number, y: number, team = 0, aim = 0): Soldier => addAt(sim, x, y, { team, isBot: true, aim });

/** Sit `s` at the first gun of definition `def` at once. */
function seat(sim: Sim, s: Soldier, def = "mg-nest"): void {
  expect(takeSeat(sim, s, emplacement(sim, def), 0)).toBe(true);
}

/** Enemies that cannot be hurt (a damage hook cancels their blows): what a gunner can fire at for as long as a test likes. */
function unhurt(sim: Sim, ...who: Soldier[]): void {
  sim.hooks.damage.add((_ctx, target, info) => (who.some((s) => s.id === target) ? null : info));
}

describe("bots man guns", () => {
  test("a bot near a free nest of its side goes to man it now and then (the same way every run)", () => {
    const run = (seed: number): boolean => {
      const sim = emplacementSim({ seed });
      const b = bot(sim, NEST.x - 4, NEST.y + 3);
      runTicks(sim, 64 * 12);
      return b.seat >= 0;
    };
    const manned = [1, 2, 3, 4, 5, 6, 7, 8].map(run);
    expect(manned.some(Boolean)).toBe(true);
    expect(manned.every(Boolean)).toBe(false);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(run)).toEqual(manned);
  });

  test("never an enemy's nest", () => {
    const sim = emplacementSim({ seed: 3 });
    const b = bot(sim, NEST.x - 4, NEST.y + 3, 1);
    runTicks(sim, 64 * 12);
    expect(b.seat).toBe(-1);
  });
});

describe("a bot at an M2", () => {
  test("fires at an enemy inside its arc and kills it", () => {
    const sim = emplacementSim();
    const b = bot(sim, NEST.x - 1, NEST.y);
    seat(sim, b);
    const enemy = addAt(sim, NEST.x + 13, NEST.y + 1.5, { team: 1 });
    const log = runTicks(sim, 64 * 3);
    expect(of(log, "shot").filter((s) => s.soldierId === b.id && s.weapon === "m2").length).toBeGreaterThan(0);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: enemy.id, killerId: b.id, source: "m2" })]);
    expect(b.seat).toBeGreaterThan(0);
  });

  test("fires at what its team sees in its arc, beyond its own screen", () => {
    const sim = emplacementSim();
    const b = bot(sim, NEST.x - 1, NEST.y);
    seat(sim, b);
    // Far down the range (off the bot's own screen), seen by a teammate standing near it.
    const enemy = addAt(sim, NEST.x + 40, NEST.y + 1, { team: 1 });
    // (A teammate who is no bot: it only looks, and its eyes are the team's.)
    addAt(sim, NEST.x + 33, NEST.y + 2, { team: 0, aim: 0 });
    const log = runTicks(sim, 64 * 5);
    expect(of(log, "shot").filter((s) => s.soldierId === b.id).length).toBeGreaterThan(0);
    expect(of(log, "death").some((d) => d.victimId === enemy.id && d.killerId === b.id)).toBe(true);
  });

  test("an enemy outside its arc it does not fire at; close by, it leaves the gun (flanked)", () => {
    const sim = emplacementSim();
    const b = bot(sim, NEST.x - 1, NEST.y);
    seat(sim, b);
    // South of the nest, 90° off its facing: out of the arc, 9 m away.
    addAt(sim, NEST.x, NEST.y + 9, { team: 1 });
    const log = runTicks(sim, 64 * 3);
    expect(of(log, "shot").filter((s) => s.weapon === "m2")).toHaveLength(0);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: b.id, taken: false, reason: "left" })]);
    expect(b.bot!.manCooldown).toBeGreaterThan(0);
  });

  test("it keeps the barrel from locking: bursts and pauses, ducking to let it cool", () => {
    const sim = emplacementSim({ rules: { infiniteAmmo: true } });
    const b = bot(sim, NEST.x - 1, NEST.y);
    seat(sim, b);
    const enemy = addAt(sim, NEST.x + 14, NEST.y, { team: 1 });
    unhurt(sim, enemy);
    const log = runTicks(sim, 64 * 25);
    const shots = of(log, "shot").filter((s) => s.soldierId === b.id).length;
    expect(shots).toBeGreaterThan(60);
    expect(of(log, "overheat").filter((o) => o.locked)).toHaveLength(0);
    // It went down behind the bags to cool at least once.
    expect(of(log, "stance").some((s) => s.soldierId === b.id && s.crouch)).toBe(true);
  });

  test("with nothing to shoot at for long, it gives the gun up", () => {
    const sim = emplacementSim();
    const b = bot(sim, NEST.x - 1, NEST.y);
    seat(sim, b);
    runTicks(sim, Math.round(64 * (OPERATOR.idle + 1)));
    expect(b.seat).toBe(-1);
  });
});

describe("a bot at a mortar", () => {
  const FIRE = ITEMS.get("m252").fire as ProjectileAction;

  test("shells an enemy its team has spotted, with the same dispersion as anyone", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const b = bot(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    seat(sim, b, "mortar-pit");
    const enemy = addAt(sim, 90.5, 12.5, { team: 1 });
    unhurt(sim, enemy);
    // A teammate sees it, from far enough off that the shells would not land on it.
    bot(sim, 78.5, 12.5, 0, 0);
    const log = runTicks(sim, 64 * 20);
    const booms = of(log, "explode");
    expect(of(log, "launch").filter((l) => l.soldierId === b.id).length).toBeGreaterThan(2);
    expect(booms.length).toBeGreaterThan(1);
    const radius = dispersionAt(FIRE.dispersion!, 90.5 - LONG_PIT.x);
    for (const e of booms) expect(Math.hypot(e.x - enemy.x, e.y - enemy.y)).toBeLessThan(radius + 1);
  });

  test("not onto its friends: a teammate by the enemy holds its fire", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const b = bot(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    seat(sim, b, "mortar-pit");
    addAt(sim, 90.5, 12.5, { team: 1 });
    bot(sim, 88.5, 12.5, 0, 0);
    const log = runTicks(sim, 64 * 8);
    expect(of(log, "launch").filter((l) => l.soldierId === b.id)).toHaveLength(0);
  });

  test("nobody known in its reach: it gives the tube up after a while", () => {
    const sim = mortarSim();
    const b = bot(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    seat(sim, b, "mortar-pit");
    runTicks(sim, Math.round(64 * (OPERATOR.idle + 1)));
    expect(b.seat).toBe(-1);
  });
});

describe("determinism", () => {
  test("bots manning, firing and leaving: the same every run", () => {
    const run = (): number => {
      const sim = emplacementSim({ seed: 9, rules: { infiniteAmmo: true } });
      bot(sim, NEST.x - 4, NEST.y + 3);
      bot(sim, NEST.x - 6, NEST.y - 2);
      addAt(sim, 45.5, 10.5, { team: 1, isBot: true });
      addAt(sim, 50.5, 3.5, { team: 1, isBot: true });
      runTicks(sim, 64 * 30);
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
