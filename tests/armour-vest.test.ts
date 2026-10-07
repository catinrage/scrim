/**
 * The blast vest (sim/armour/vest.ts; a bot's: sim/bot-vest.ts): the Detonate key held 0.6 s arms it — let go
 * sooner, taken off or dead meanwhile, nothing —, then 350 at its heart out to 8 m, by the one line rule, credited to
 * its wearer, who dies.
 */
import { describe, expect, test } from "bun:test";
import { BLAST_VEST_BLAST } from "../src/sim/content/armour";
import { BUTTON, DROP_GEAR_ANY } from "../src/sim/command";
import { lampOff } from "./armour-fixtures";
import { applyDamage } from "../src/sim/damage/damage";
import { parseMap } from "../src/sim/map-parser";
import { armingShare } from "../src/sim/armour/vest";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

/**
 * 22 × 6, walled: a tall wall down x = 13 from wall to wall. The wearer stands at (10.5, 3.5); west of it the open, east
 * of the wall the other side.
 */
const YARD = parseMap({
  id: "test-vest-yard",
  name: "Vest yard",
  map: ["HHHHHHHHHHHHHHHHHHHHHH", "H............H.......H", "H.A..........H.......H", "H............H.......H", "H............H.....B.H", "HHHHHHHHHHHHHHHHHHHHHH"],
  legend: {},
});

const HOLD_TICKS = Math.ceil(0.6 * 64 - 1e-9);

function yard(rules = {}): { sim: Sim; wearer: Soldier } {
  const sim = new Sim(YARD, { seed: 3, rules: { botsAi: false, infiniteAmmo: false, ...rules } });
  const wearer = addAt(sim, 10.5, 3.5, { team: 0 });
  sim.give(wearer.id, "blast-vest");
  return { sim, wearer };
}

/** `ticks` with `s`'s Detonate key held (or not). */
const hold = (sim: Sim, s: Soldier, ticks: number, held = true): Logged[] => runTicks(sim, ticks, () => new Map([[s.id, cmd({ aimAngle: s.aim, buttons: held ? BUTTON.Detonate : 0 })]]));

describe("arming", () => {
  test("held 0.6 s, from the tick it was pressed: armed, said, then it goes off — not a tick sooner", () => {
    const { sim, wearer } = yard();
    const first = hold(sim, wearer, 1);
    expect(of(first, "vest")).toMatchObject([{ soldierId: wearer.id, item: "blast-vest", what: "arming", time: 0.6 }]);
    expect(wearer.arming).toBe(sim.state.tick);
    const pressed = wearer.arming;
    const waiting = hold(sim, wearer, HOLD_TICKS - 1);
    expect([of(waiting, "vest"), of(waiting, "explode"), wearer.alive]).toEqual([[], [], true]);
    expect(armingShare(wearer, sim.state.tick)).toBeCloseTo(((HOLD_TICKS - 1) / 64) / 0.6, 9);
    const boom = hold(sim, wearer, 1);
    expect(sim.state.tick - pressed).toBe(HOLD_TICKS);
    expect(of(boom, "vest").map((e) => e.what)).toEqual(["detonate"]);
    expect(of(boom, "explode")).toMatchObject([{ ownerId: wearer.id, item: "blast-vest", radius: 8, x: 10.5, y: 3.5 }]);
    // The wearer dies, its own kill; the vest is gone with it.
    expect(wearer.alive).toBe(false);
    expect(of(boom, "death")).toMatchObject([{ victimId: wearer.id, killerId: wearer.id, source: "blast-vest", damageType: "explosive" }]);
    expect(wearer.items.some((it) => it.def === "blast-vest")).toBe(false);
  });

  test("let go first: cancelled, nothing goes off; pressed again, armed from that tick", () => {
    const { sim, wearer } = yard();
    hold(sim, wearer, 20);
    const off = hold(sim, wearer, 1, false);
    expect(of(off, "vest")).toMatchObject([{ what: "cancel", why: "released" }]);
    expect(wearer.arming).toBe(-1);
    const later = hold(sim, wearer, HOLD_TICKS);
    expect(of(later, "explode")).toEqual([]);
    expect(of(hold(sim, wearer, 1), "explode")).toHaveLength(1);
  });

  test("a key held before the vest was on arms nothing: a press does", () => {
    const sim = new Sim(YARD, { seed: 3, rules: { botsAi: false } });
    const s = addAt(sim, 10.5, 3.5);
    hold(sim, s, 2);
    sim.give(s.id, "blast-vest");
    expect(of(hold(sim, s, HOLD_TICKS + 2), "vest")).toEqual([]);
  });

  test("dying while arming sets nothing off; nor does a vest taken off", () => {
    const { sim, wearer } = yard();
    hold(sim, wearer, 10);
    applyDamage(sim, wearer.id, blow({ damage: 200 }));
    expect(sim.log.filter((e) => e.type === "vest").at(-1)).toMatchObject({ what: "cancel", why: "died" });
    expect(of(hold(sim, wearer, HOLD_TICKS), "explode")).toEqual([]);
    const other = yard();
    lampOff(other.sim, other.wearer);
    hold(other.sim, other.wearer, 10);
    const off = runTicks(other.sim, 1, () => new Map([[other.wearer.id, cmd({ buttons: BUTTON.Detonate, dropGear: DROP_GEAR_ANY })]]));
    expect(of(off, "vest")).toMatchObject([{ what: "cancel", why: "off" }]);
    expect(of(hold(other.sim, other.wearer, HOLD_TICKS), "explode")).toEqual([]);
    expect(other.wearer.alive).toBe(true);
  });

  test("no vest, no arming: the key does nothing", () => {
    const sim = new Sim(YARD, { seed: 3 });
    const s = addAt(sim, 10.5, 3.5);
    s.items = s.items.filter((it) => it.def !== "blast-vest");
    expect(of(hold(sim, s, HOLD_TICKS + 2), "vest")).toEqual([]);
  });
});

describe("the blast", () => {
  test("350 at its heart, falling off to 8 m; held to the line rule — a tall wall between keeps it off; credited to the wearer", () => {
    expect(BLAST_VEST_BLAST).toMatchObject({ damage: 350, radius: 8 });
    const { sim, wearer } = yard();
    const open = addAt(sim, 6.5, 3.5, { team: 1 });
    const behind = addAt(sim, 14.5, 3.5, { team: 1 });
    const far = addAt(sim, 2.0, 1.5, { team: 1 });
    hold(sim, wearer, HOLD_TICKS);
    const log = hold(sim, wearer, 1);
    expect([open.alive, behind.alive, behind.hp]).toEqual([false, true, 100]);
    expect(of(log, "death").find((e) => e.victimId === open.id)).toMatchObject({ killerId: wearer.id, source: "blast-vest" });
    // Past 8 m: nothing.
    expect(far.hp).toBe(100);
    expect(wearer.kills).toBeGreaterThanOrEqual(1);
  });

  test("god mode spares nobody it is worn by: the wearer dies all the same", () => {
    const { sim, wearer } = yard({ godMode: true });
    hold(sim, wearer, HOLD_TICKS + 1);
    expect(wearer.alive).toBe(false);
  });
});

describe("a bot in a blast vest", () => {
  /** A bot in a vest at (10.5, 3.5) facing west, and enemies at the spots given; `seconds` of play. */
  function bots(enemies: readonly (readonly [number, number])[], hp = 100, seconds = 2.5): { log: Logged[]; bot: Soldier } {
    const sim = new Sim(YARD, { seed: 3, rules: { botsAi: true, godMode: true } });
    const bot = addAt(sim, 10.5, 3.5, { team: 0, isBot: true, aim: Math.PI });
    sim.give(bot.id, "blast-vest");
    bot.hp = hp;
    for (const [x, y] of enemies) addAt(sim, x, y, { team: 1, aim: 0 });
    return { log: runTicks(sim, Math.round(seconds * 64)), bot };
  }

  test("two enemies it sees within 4 m: it reacts, holds the key and goes off", () => {
    const { log, bot } = bots([
      [7.5, 3.5],
      [8.0, 2.5],
    ]);
    expect(of(log, "vest").map((e) => e.what)).toEqual(["arming", "detonate"]);
    expect(of(log, "explode")).toMatchObject([{ ownerId: bot.id, item: "blast-vest" }]);
    expect(bot.alive).toBe(false);
  });

  test("one enemy: only with its own health under 30 %; none near: never", () => {
    expect(of(bots([[7.5, 3.5]]).log, "vest")).toEqual([]);
    expect(of(bots([[7.5, 3.5]], 25).log, "vest").map((e) => e.what)).toEqual(["arming", "detonate"]);
    expect(of(bots([[2.5, 1.5]], 25).log, "vest")).toEqual([]);
  });
});
