/**
 * Bots answer a player's pings (sim/bot-orders.ts): "Go here" sends the nearest three of the pinger's side within
 * reach, "Need help" reaches further, "Enemy here" has two check the spot and patrol on, "Defend here" has two hold it,
 * watching outward. Nobody answers a bot's ping; a bot that spots an enemy first pings it for a side with a player.
 */
import { describe, expect, test } from "bun:test";
import type { PingCommand } from "../src/sim/command";
import { PINGS } from "../src/sim/content";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { FIELD, PHYS } from "./sim-yards";

const ping = (k: string, x: number, y: number, target = -1): PingCommand => ({ kind: PINGS.index(k), x, y, target });
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const pingOnce = (sim: Sim, s: Soldier, p: PingCommand) => runTicks(sim, 1, () => new Map([[s.id, cmd({ ping: p })]]));
const dist = (s: Soldier, x: number, y: number): number => Math.hypot(s.x - x, s.y - y);
const bot = (sim: Sim, x: number, y: number, team = 0): Soldier => addAt(sim, x, y, { team, isBot: true });
/** The open 60 × 40 field, bots on their own side only (nobody to fight). */
const field = (): Sim => new Sim(FIELD, { seed: 3 });

describe("bots answer a player's pings", () => {
  test("'Go here': the three of its side nearest the spot walk there and wait; the fourth, and the enemy's, do not", () => {
    const sim = field();
    const me = addAt(sim, 5.5, 5.5);
    const [a, b, c, d] = [bot(sim, 6.5, 6.5), bot(sim, 8.5, 8.5), bot(sim, 10.5, 10.5), bot(sim, 12.5, 12.5)];
    const enemy = bot(sim, 52.5, 34.5, 1);
    pingOnce(sim, me, ping("go", 30.5, 20.5));
    expect([a, b, c, d, enemy].map((s) => s.bot!.order?.what ?? null)).toEqual([null, "go", "go", "go", null]);
    // (The enemy's bot goes: its patrol would bring a fight to them.)
    sim.removeSoldier(enemy.id);
    runTicks(sim, ticks(9));
    for (const s of [b, c, d]) expect(dist(s, 30.5, 20.5)).toBeLessThan(2.4);
    expect(dist(a, 30.5, 20.5)).toBeGreaterThan(5);
    // Once their wait is over they patrol on.
    runTicks(sim, ticks(9));
    expect([b, c, d].map((s) => s.bot!.order)).toEqual([null, null, null]);
    expect(d.bot!.mode).toBe("patrol");
  });

  test("'Need help' brings bots from further off than 'Go here' reaches", () => {
    const sim = field();
    const me = addAt(sim, 3.5, 3.5);
    const far = bot(sim, 55.5, 35.5);
    pingOnce(sim, me, ping("go", 4.5, 4.5));
    expect(far.bot!.order).toBeNull();
    runTicks(sim, ticks(0.5));
    pingOnce(sim, me, ping("help", 4.5, 4.5));
    expect(far.bot!.order?.what).toBe("go");
    runTicks(sim, ticks(16));
    expect(dist(far, 4.5, 4.5)).toBeLessThan(2.4);
  });

  test("'Enemy here': two go and check the spot — they look round it — then patrol on", () => {
    const sim = field();
    const me = addAt(sim, 5.5, 20.5);
    const [a, b, c] = [bot(sim, 8.5, 20.5), bot(sim, 9.5, 18.5), bot(sim, 4.5, 30.5)];
    pingOnce(sim, me, ping("enemy", 20.5, 20.5));
    expect([a, b, c].map((s) => s.bot!.order?.what ?? null)).toEqual(["check", "check", null]);
    runTicks(sim, ticks(3));
    expect(dist(a, 20.5, 20.5)).toBeLessThan(2.4);
    const look = a.aim;
    runTicks(sim, ticks(0.3));
    expect(a.aim).not.toBeCloseTo(look, 2);
    runTicks(sim, ticks(3));
    expect([a.bot!.order, b.bot!.order]).toEqual([null, null]);
  });

  test("'Defend here': two hold it for its time, watching outward (on from the pinger)", () => {
    const sim = field();
    const me = addAt(sim, 5.5, 20.5);
    const [a, b] = [bot(sim, 7.5, 22.5), bot(sim, 7.5, 18.5)];
    pingOnce(sim, me, ping("defend", 25.5, 20.5));
    runTicks(sim, ticks(20));
    for (const s of [a, b]) {
      expect(s.bot!.order?.what).toBe("hold");
      expect(dist(s, 25.5, 20.5)).toBeLessThan(2.5);
      // Watching east (the way from the pinger to the spot), sweeping a little either side.
      expect(Math.abs(Math.atan2(Math.sin(s.aim), Math.cos(s.aim)))).toBeLessThan(0.9);
    }
  });

  test("nobody answers a bot's ping; a bot that spots an enemy first pings it for a side with a player, not for bots alone", () => {
    const run = (withPlayer: boolean) => {
      const sim = new Sim(PHYS, { seed: 2, rules: { botsAi: false } });
      if (withPlayer) addAt(sim, 2.5, 11.5, { team: 0 });
      const spotter = bot(sim, 12.5, 2.5);
      const mate = bot(sim, 4.5, 12.5);
      const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
      return { log: runTicks(sim, 2), sim, spotter, mate, enemy };
    };
    const lone = run(false);
    expect(of(lone.log, "ping")).toEqual([]);
    const { log, sim, spotter, mate, enemy } = run(true);
    expect(of(log, "ping")).toEqual([expect.objectContaining({ soldierId: spotter.id, kind: "spotted", target: enemy.id })]);
    expect(sim.state.pings[0]).toMatchObject({ by: spotter.id, kind: "spotted", target: enemy.id });
    expect(mate.bot!.order).toBeNull();
    // Not again while that ping is up, nor within its spacing.
    expect(of(runTicks(sim, ticks(3)), "ping")).toEqual([]);
  });
});
